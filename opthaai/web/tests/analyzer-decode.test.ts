/**
 * Analyzer store with decoding in the worker: decode failures are explained
 * accurately and are not offered "Try again", the image card gets the file's
 * own size, and the JSON report gives the original size (plus the analysed
 * size when the image was reduced). Answering the image type prompt asks the
 * page to bring the card back into view; changing the type of a finished
 * result does not.
 *
 * By Dr. Saad Islam
 */
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { checkFileBytes, type FileCheck } from '../src/features/analyzer/files.ts'
import type { AnalyzerItem } from '../src/features/analyzer/model.ts'
import { buildReport, reportSizes } from '../src/features/analyzer/report.ts'
import { AnalyzerStore, friendlyError } from '../src/features/analyzer/store.ts'
import { DECODE_MESSAGES, ImageDecodeError } from '../src/lib/decode.ts'
import type { DecodedImageHandle, InferenceClient } from '../src/lib/inference.ts'
import type { GateResult, ModelResult, TaskResult } from '../src/lib/inference-protocol.ts'
import { band } from '../src/lib/math.ts'

/** En and em dash (the site never uses them), built from char codes so this file has none. */
const LONG_DASH = new RegExp(String.fromCharCode(0x5b, 0x2013, 0x2014, 0x5d))

const DAMAGED = 'This file could not be read as an image. It may be damaged.'
const jpegHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70])
const ok = (format: 'jpeg' | 'avif' | 'webp'): FileCheck => ({ ok: true, format })

describe('friendlyError for files that cannot be decoded', () => {
  it('says a damaged JPG is damaged, without "Try again" and without asking for a JPG', () => {
    const e = friendlyError(new ImageDecodeError(DECODE_MESSAGES.unreadable, 'unreadable'), ok('jpeg'))
    expect(e).toEqual({ message: DAMAGED, retryable: false, resetEngine: false })
    expect(e.message).not.toMatch(/use a JPG/)
    // Also without a header check.
    expect(friendlyError(new ImageDecodeError(DECODE_MESSAGES.unreadable, 'unreadable'))).toEqual({
      message: DAMAGED,
      retryable: false,
      resetEngine: false,
    })
  })

  it('explains unsupported types separately from damaged files', () => {
    const tiff = checkFileBytes('scan.jpg', 'image/jpeg', 1000, new Uint8Array([0x49, 0x49, 0x2a, 0x00]))
    const t = friendlyError(new ImageDecodeError(DECODE_MESSAGES.unreadable, 'unreadable'), tiff)
    expect(t.retryable).toBe(false)
    expect(t.message).toMatch(/TIFF/)

    const avif = friendlyError(new ImageDecodeError(DECODE_MESSAGES.unreadable, 'unreadable'), ok('avif'))
    expect(avif.retryable).toBe(false)
    expect(avif.message).toMatch(/AVIF/)
    expect(avif.message).toMatch(/may not support/)

    const heic = friendlyError(new ImageDecodeError(DECODE_MESSAGES['unsupported-format'], 'unsupported-format'))
    expect(heic).toMatchObject({ retryable: false })
    expect(heic.message).toMatch(/HEIC/)

    const big = friendlyError(new ImageDecodeError(DECODE_MESSAGES['too-large'], 'too-large'))
    expect(big.retryable).toBe(false)
  })

  it('lets the user try again after running out of memory, without resetting the engine', () => {
    const e = friendlyError(new ImageDecodeError(DECODE_MESSAGES['out-of-memory'], 'out-of-memory'))
    expect(e).toMatchObject({ retryable: true, resetEngine: false })
    expect(e.message).toMatch(/memory/)
  })

  it('leaves other errors as before', () => {
    expect(friendlyError(new Error('Could not download the fundus model (HTTP 503)'))).toMatchObject({ retryable: true })
    for (const m of Object.values(DECODE_MESSAGES)) expect(m).not.toMatch(LONG_DASH)
  })
})

// ---------------------------------------------------------------------------
// Store flow with a fake inference client
// ---------------------------------------------------------------------------

const th = { screen: 0.3, high: 0.7 }
const task = (key: string, index: number, p: number): TaskResult => ({
  key,
  index,
  name: key.toUpperCase(),
  experimental: false,
  logit: 0,
  p,
  band: band(p, th),
  thresholds: th,
})

const gate: GateResult = {
  labels: ['fundus', 'oct', 'other'],
  probs: [0.9, 0.05, 0.05],
  top: { label: 'fundus', p: 0.9 },
  suggested: 'fundus',
  minConfidence: 0.6,
  timing: { loadMs: 0, preprocessMs: 0, inferenceMs: 0, totalMs: 0 },
}

function modelResult(width: number, height: number): ModelResult {
  const tasks = [task('dr', 0, 0.2), task('abnormal', 1, 0.25)]
  return {
    kind: 'fundus',
    manifestVersion: '2026.12.0',
    stub: false,
    tasks,
    abnormal: tasks[1],
    cam: null,
    grade: null,
    canvas: { data: new Uint8ClampedArray(4), width: 1, height: 1 },
    box: null,
    original: { width, height },
    quality: { metrics: { brightness: 100, contrast: 30, sharpness: 10, coverage: 0.7 }, warnings: [] },
    timing: { loadMs: 1, preprocessMs: 1, inferenceMs: 1, totalMs: 3 },
  }
}

function fakeClient(decode: (file: Blob) => Promise<DecodedImageHandle>, gateResult: GateResult = gate) {
  const released: string[] = []
  const client = {
    init: async () => ({ crossOriginIsolated: true, threads: 4, manifestVersion: '2026.12.0', workerDecode: true }),
    onProgress: () => () => undefined,
    decode,
    runGate: async () => gateResult,
    runModel: async (_kind: string, h: DecodedImageHandle) => modelResult(h.width, h.height),
    releaseImage: (h: { id: string }) => released.push(h.id),
    terminate: vi.fn(),
  }
  return { client: client as unknown as InferenceClient, released }
}

async function settle(store: AnalyzerStore): Promise<AnalyzerItem> {
  await vi.waitFor(
    () => {
      const it = store.getSnapshot().items[0]
      if (!it || (it.status !== 'done' && it.status !== 'error')) throw new Error('still working')
    },
    { timeout: 5000, interval: 5 },
  )
  return store.getSnapshot().items[0]
}

describe('AnalyzerStore with decoding in the worker', () => {
  beforeAll(() => {
    const manifest = readFileSync(new URL('./fixtures/manifest-full-schema.json', import.meta.url), 'utf8')
    vi.stubGlobal('fetch', async () => new Response(manifest, { status: 200, headers: { 'content-type': 'application/json' } }))
  })
  afterAll(() => {
    vi.unstubAllGlobals()
  })

  it('shows a damaged JPG as not retryable with an accurate message', async () => {
    const { client, released } = fakeClient(async () => {
      throw new ImageDecodeError(DECODE_MESSAGES.unreadable, 'unreadable')
    })
    const store = new AnalyzerStore(() => client)
    await store.addFiles([new File([jpegHeader], 'eye.jpg', { type: 'image/jpeg' })], 'file')
    const item = await settle(store)
    expect(item.status).toBe('error')
    expect(item.error).toBe(DAMAGED)
    expect(item.retryable).toBe(false)
    expect(released).toEqual([])
  })

  it('keeps the original size for the card and the report of a reduced photo', async () => {
    const handle: DecodedImageHandle = {
      id: 'img-1',
      width: 9459,
      height: 7094,
      naturalWidth: 12000,
      naturalHeight: 9000,
      downscaled: true,
      transparencyLost: false,
    }
    const { client, released } = fakeClient(async () => handle)
    const store = new AnalyzerStore(() => client)
    await store.addFiles([new File([jpegHeader], 'huge.jpg', { type: 'image/jpeg' })], 'file')
    const item = await settle(store)
    expect(item.status).toBe('done')
    expect(item.dims).toEqual({
      width: 9459,
      height: 7094,
      naturalWidth: 12000,
      naturalHeight: 9000,
      downscaled: true,
      transparencyLost: false,
    })
    expect(released).toEqual(['img-1'])

    const report = buildReport([item], null, new Date(Date.UTC(2026, 11, 7)))
    expect(report.images[0].image_size).toEqual({ width: 12000, height: 9000 })
    expect(report.images[0].analyzed_size).toEqual({ width: 9459, height: 7094 })
    expect(report.images[0].reduced_for_analysis).toBe(true)
    expect(report.author).toBe('By Dr. Saad Islam')
  })

  it('brings the card back into view when the reader answers the image type prompt, not when a result changes type', async () => {
    const unsure: GateResult = { ...gate, probs: [0.39, 0.03, 0.58], top: { label: 'other', p: 0.58 }, suggested: null }
    const handle: DecodedImageHandle = {
      id: 'img-2',
      width: 160,
      height: 106,
      naturalWidth: 160,
      naturalHeight: 106,
      downscaled: false,
      transparencyLost: false,
    }
    const { client } = fakeClient(async () => handle, unsure)
    const store = new AnalyzerStore(() => client)
    await store.addFiles([new File([jpegHeader], 'unclear.jpg', { type: 'image/jpeg' })], 'file')
    await vi.waitFor(() => expect(store.getSnapshot().items[0].status).toBe('needs-modality'), { timeout: 5000, interval: 5 })
    const id = store.getSnapshot().items[0].id
    const added = store.getSnapshot().scrollRequest
    expect(added?.id).toBe(id)

    // "Auto" leaves the prompt as it is: nothing to scroll to.
    store.setChoice(id, 'auto')
    expect(store.getSnapshot().scrollRequest).toBe(added)

    store.setChoice(id, 'fundus')
    const answered = store.getSnapshot().scrollRequest
    expect(answered).toEqual({ id, seq: (added?.seq ?? 0) + 1, at: expect.any(Number) })
    expect((await settle(store)).status).toBe('done')

    // The override on a finished card re-analyzes it where it is.
    store.setChoice(id, 'oct')
    expect(store.getSnapshot().items[0].status).not.toBe('done')
    expect((await settle(store)).status).toBe('done')
    expect(store.getSnapshot().scrollRequest).toBe(answered)
  })
})

describe('reportSizes', () => {
  const dims = (w: number, h: number, nw: number, nh: number) => ({
    width: w,
    height: h,
    naturalWidth: nw,
    naturalHeight: nh,
    downscaled: w !== nw || h !== nh,
    transparencyLost: false,
  })
  it('reports the same size twice for an image analysed at full resolution', () => {
    expect(reportSizes({ dims: dims(4000, 3000, 4000, 3000), result: modelResult(4000, 3000) })).toEqual({
      image_size: { width: 4000, height: 3000 },
      analyzed_size: { width: 4000, height: 3000 },
      reduced_for_analysis: false,
    })
  })
  it('falls back to the analysed size when the item has no dims', () => {
    expect(reportSizes({ dims: null, result: modelResult(640, 480) })).toEqual({
      image_size: { width: 640, height: 480 },
      analyzed_size: { width: 640, height: 480 },
      reduced_for_analysis: false,
    })
  })
})
