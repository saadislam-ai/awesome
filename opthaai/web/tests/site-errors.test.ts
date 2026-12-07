/**
 * Offline and network failures (src/features/analyzer/loadError.ts,
 * store.ts friendlyError and addSample, lib/inference.ts): every failed
 * download of the analysis engine, the WebAssembly runtime, a model or a
 * sample image says that the device seems offline or the connection failed,
 * that nothing was uploaded and that images stay on the device, and asks to
 * connect and try again; it never asks to reload the page (that would clear
 * the results). A genuine crash of the engine keeps its own message, and the
 * first model download can be cancelled.
 *
 * By Dr. Saad Islam
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  DOWNLOAD_CANCELLED_TEXT,
  DOWNLOAD_FAILURE_TEXT,
  downloadFailureKind,
  isMissingFileError,
  MANIFEST_ERROR_TEXT,
  mayBeSiteUpdate,
  needsReload,
  SAMPLE_DOWNLOAD_FAILURE_TEXT,
  sampleServerErrorText,
  SITE_UPDATED_TEXT,
  siteWasUpdated,
} from '../src/features/analyzer/loadError.ts'
import { AnalyzerStore, friendlyError } from '../src/features/analyzer/store.ts'
import {
  AnalysisCancelledError,
  ENGINE_CRASH_MESSAGE,
  EngineCrashError,
  EngineLoadError,
  InferenceClient,
  type DecodedImageHandle,
} from '../src/lib/inference.ts'
import type { WorkerRequest, WorkerResponse } from '../src/lib/inference-protocol.ts'
import type { Manifest, SampleSpec } from '../src/lib/manifest.ts'
import { DOWNLOAD_CONNECTION_FAILED } from '../src/lib/runtime.ts'

/** En and em dash, built from char codes so this file has none. */
const LONG_DASH = new RegExp(String.fromCharCode(0x5b, 0x2013, 0x2014, 0x5d))

/** What every connection message must say. */
function expectConnectionAdvice(message: string): void {
  expect(message).toMatch(/offline|connection failed/i)
  expect(message).toMatch(/Nothing was uploaded/)
  expect(message).toMatch(/images stay on your device/)
  expect(message).toMatch(/Try again|select the sample again/)
  expect(message).not.toMatch(/reload/i)
  expect(message).not.toMatch(LONG_DASH)
  expect(message).not.toMatch(/fetch|HTTP|wasm|backend/i)
}

const ORT_IMPORT_FAILED =
  'no available backend found. ERR: [wasm] TypeError: Failed to fetch dynamically imported module: https://opthaai.com/ort/ort-wasm-simd-threaded.mjs?v=1.31.1'

describe('downloadFailureKind', () => {
  it('recognises failed downloads as browsers report them', () => {
    const network = [
      new TypeError('Failed to fetch'),
      new TypeError('NetworkError when attempting to fetch resource.'),
      new TypeError('Load failed'),
      new TypeError('network error'),
      new Error('The network connection was lost.'),
      new TypeError('Failed to fetch dynamically imported module: https://opthaai.com/assets/Analyze.js'),
      new TypeError('error loading dynamically imported module'),
      new TypeError('Importing a module script failed.'),
      new Error('net::ERR_INTERNET_DISCONNECTED'),
      new Error(`${DOWNLOAD_CONNECTION_FAILED} the fundus model (network error)`),
      new Error(ORT_IMPORT_FAILED),
      new EngineLoadError(),
    ]
    for (const e of network) {
      expect(downloadFailureKind(e, true), e.message).toBe('network')
      expect(downloadFailureKind(e, false), e.message).toBe('offline')
    }
  })

  it('treats any failure as offline while the browser reports no connection, except a cancel or a crash', () => {
    expect(downloadFailureKind(new Error('Something else'), false)).toBe('offline')
    expect(downloadFailureKind(new AnalysisCancelledError(), false)).toBeNull()
    expect(downloadFailureKind(new EngineCrashError(), false)).toBeNull()
  })

  it('does not call other failures a connection problem', () => {
    for (const e of [
      new Error('Could not download the fundus model (HTTP 503)'),
      new Error('Invalid model manifest: schema must be a number'),
      new Error("no available backend found. ERR: [wasm] RuntimeError: Aborted(NetworkError: Failed to execute 'compile')."),
      new Error('Model output "logits" is missing'),
      new EngineCrashError(),
      new AnalysisCancelledError(),
    ]) {
      expect(downloadFailureKind(e, true), e.message).toBeNull()
    }
  })
})

describe('friendlyError for downloads, crashes and cancels', () => {
  it('explains a first analysis offline (the engine script could not load) without asking to reload', () => {
    const e = friendlyError(new EngineLoadError(), undefined, false)
    expect(e).toEqual({ message: DOWNLOAD_FAILURE_TEXT.offline, retryable: true, resetEngine: false })
    expectConnectionAdvice(e.message)
    expect(e.message).toMatch(/You appear to be offline/)
  })

  it('explains a connection that failed during a model or runtime download', () => {
    const model = friendlyError(new Error(`${DOWNLOAD_CONNECTION_FAILED} the fundus model (Failed to fetch)`), undefined, true)
    expect(model).toEqual({ message: DOWNLOAD_FAILURE_TEXT.network, retryable: true, resetEngine: false })
    expectConnectionAdvice(model.message)
    // onnxruntime keeps the failed backend start in the worker: replace the worker.
    const runtime = friendlyError(new Error(ORT_IMPORT_FAILED), undefined, true)
    expect(runtime).toEqual({ message: DOWNLOAD_FAILURE_TEXT.network, retryable: true, resetEngine: true })
    expect(friendlyError(new Error(ORT_IMPORT_FAILED), undefined, false).message).toBe(DOWNLOAD_FAILURE_TEXT.offline)
  })

  it('keeps the crash message for a genuine crash, online or offline', () => {
    for (const online of [true, false]) {
      expect(friendlyError(new EngineCrashError(), undefined, online)).toEqual({
        message: ENGINE_CRASH_MESSAGE,
        retryable: true,
        resetEngine: true,
      })
    }
    // A crash that is really the device running out of memory says so.
    expect(friendlyError(new EngineCrashError('Uncaught RuntimeError: memory access out of bounds'), undefined, false).message).toMatch(
      /ran out of memory/,
    )
  })

  it('reports a cancelled download with Try again', () => {
    const e = friendlyError(new AnalysisCancelledError(), undefined, false)
    expect(e).toEqual({ message: DOWNLOAD_CANCELLED_TEXT, retryable: true, resetEngine: false })
    expect(e.message).toMatch(/Nothing was uploaded/)
    expect(e.message).toMatch(/Try again/)
    expect(e.message).not.toMatch(/reload/i)
  })

  it('leaves server errors and engine start failures online as they were', () => {
    expect(friendlyError(new Error('Could not download the fundus model (HTTP 503)'), undefined, true).message).toBe(
      'The AI model could not be downloaded (HTTP 503). Check your internet connection and try again.',
    )
    const aborted = friendlyError(
      new Error("no available backend found. ERR: [wasm] RuntimeError: Aborted(NetworkError: Failed to execute 'compile')."),
      undefined,
      true,
    )
    expect(aborted).toMatchObject({ retryable: true, resetEngine: true })
    expect(aborted.message).toMatch(/AI engine could not be started/)
  })

  it('words every message without dashes and the manifest messages without technical terms', () => {
    const all = [
      ...Object.values(DOWNLOAD_FAILURE_TEXT),
      ...Object.values(SAMPLE_DOWNLOAD_FAILURE_TEXT),
      DOWNLOAD_CANCELLED_TEXT,
      sampleServerErrorText(404),
      ...Object.values(MANIFEST_ERROR_TEXT),
    ]
    for (const m of all) expect(m).not.toMatch(LONG_DASH)
    for (const m of [...Object.values(DOWNLOAD_FAILURE_TEXT), ...Object.values(SAMPLE_DOWNLOAD_FAILURE_TEXT)]) {
      expectConnectionAdvice(m)
    }
    for (const m of [MANIFEST_ERROR_TEXT.offline, MANIFEST_ERROR_TEXT.network]) {
      expect(m).toMatch(/Nothing was uploaded: your images stay on your device/)
      expect(m).not.toMatch(/reload/i)
    }
  })
})

// ---------------------------------------------------------------------------
// The inference client: worker that cannot load versus worker that crashed
// ---------------------------------------------------------------------------

class SilentWorker {
  onmessage: ((e: MessageEvent<WorkerResponse>) => void) | null = null
  onerror: ((e: Event) => void) | null = null
  onmessageerror: (() => void) | null = null
  sent: WorkerRequest[] = []
  terminated = false
  postMessage(msg: WorkerRequest): void {
    this.sent.push(msg)
  }
  terminate(): void {
    this.terminated = true
  }
  reply(id: number, result: unknown): void {
    this.onmessage?.({ data: { type: 'result', id, result } } as MessageEvent<WorkerResponse>)
  }
}

const manifest = { version: '2026.12.0' } as Manifest

describe('InferenceClient worker failures', () => {
  it('rejects with EngineLoadError when the worker script cannot be downloaded', async () => {
    const w = new SilentWorker()
    const client = new InferenceClient(() => w as unknown as Worker)
    const p = client.init(manifest)
    // A module worker whose script failed to load fires a bare error event.
    w.onerror?.(new Event('error'))
    await expect(p).rejects.toBeInstanceOf(EngineLoadError)
    expect(w.terminated).toBe(true)
    expect(friendlyError(await p.catch((e: unknown) => e), undefined, false).message).toBe(DOWNLOAD_FAILURE_TEXT.offline)
  })

  it('rejects with EngineCrashError when a running worker fails', async () => {
    const w = new SilentWorker()
    const client = new InferenceClient(() => w as unknown as Worker)
    const init = client.init(manifest)
    w.reply(w.sent[0].id, { crossOriginIsolated: true, threads: 4, manifestVersion: '2026.12.0', workerDecode: true })
    await init
    const run = client.preload('gate')
    w.onerror?.(new Event('error'))
    const err = await run.catch((e: unknown) => e)
    expect(err).toBeInstanceOf(EngineCrashError)
    expect((err as Error).message).toBe(ENGINE_CRASH_MESSAGE)
  })

  it('cancels pending requests with AnalysisCancelledError on terminate', async () => {
    const w = new SilentWorker()
    const client = new InferenceClient(() => w as unknown as Worker)
    const p = client.init(manifest)
    client.terminate()
    await expect(p).rejects.toBeInstanceOf(AnalysisCancelledError)
  })
})

// ---------------------------------------------------------------------------
// The store: sample images offline, and cancelling the first download
// ---------------------------------------------------------------------------

const sample: SampleSpec = { file: 'samples/fundus_test.jpg', modality: 'fundus', caption: 'Test', credit: 'Test' }
const manifestJson = readFileSync(new URL('./fixtures/manifest-full-schema.json', import.meta.url), 'utf8')

describe('AnalyzerStore sample images', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('explains a sample that cannot be downloaded offline, without raw browser text', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    const store = new AnalyzerStore(() => ({}) as InferenceClient)
    expect(await store.addSample(sample)).toBe(false)
    const [r] = store.getSnapshot().rejected
    expect(r.message).toBe(SAMPLE_DOWNLOAD_FAILURE_TEXT.offline)
    expect(r.message).not.toMatch(/Failed to fetch/)
    expect(store.getSnapshot().items).toHaveLength(0)
  })

  it('explains a dropped connection and an HTTP error', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    const store = new AnalyzerStore(() => ({}) as InferenceClient)
    await store.addSample(sample)
    expect(store.getSnapshot().rejected[0].message).toBe(SAMPLE_DOWNLOAD_FAILURE_TEXT.network)
    vi.stubGlobal('fetch', async () => new Response('missing', { status: 404 }))
    await store.addSample(sample)
    expect(store.getSnapshot().rejected[0].message).toBe(sampleServerErrorText(404))
  })
})

describe('AnalyzerStore.cancelDownloads', () => {
  beforeAll(() => {
    vi.stubGlobal('fetch', async () => new Response(manifestJson, { status: 200, headers: { 'content-type': 'application/json' } }))
    return () => vi.unstubAllGlobals()
  })

  it('stops the download, marks the waiting images and lets Try again start over', async () => {
    let gateCalls = 0
    let pending: ((e: unknown) => void) | null = null
    const terminate = vi.fn(() => {
      pending?.(new AnalysisCancelledError())
      pending = null
    })
    const handle: DecodedImageHandle = {
      id: 'img-1',
      width: 10,
      height: 10,
      naturalWidth: 10,
      naturalHeight: 10,
      downscaled: false,
      transparencyLost: false,
    }
    const client = {
      init: async () => ({ crossOriginIsolated: true, threads: 4, manifestVersion: '2026.12.0', workerDecode: true }),
      onProgress: () => () => undefined,
      decode: async () => handle,
      // The image type check waits for its model download until cancelled.
      runGate: () => {
        gateCalls++
        return new Promise((_resolve, reject) => {
          pending = reject
        })
      },
      runModel: async () => {
        throw new Error('not reached')
      },
      releaseImage: vi.fn(),
      terminate,
    } as unknown as InferenceClient
    const store = new AnalyzerStore(() => client)
    const file = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70])], 'eye.jpg', { type: 'image/jpeg' })
    await store.addFiles([file(), file()], 'file')
    await vi.waitFor(() => expect(gateCalls).toBe(1), { timeout: 5000, interval: 5 })

    store.cancelDownloads()
    expect(terminate).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => {
      const items = store.getSnapshot().items
      expect(items.map((i) => i.status)).toEqual(['error', 'error'])
    })
    for (const it of store.getSnapshot().items) {
      expect(it.error).toBe(DOWNLOAD_CANCELLED_TEXT)
      expect(it.retryable).toBe(true)
    }
    expect(store.getSnapshot().downloads).toEqual({})
    expect(store.getSnapshot().announcement.text).toMatch(/Download cancelled/)
    // The second image was not started.
    await new Promise((r) => setTimeout(r, 20))
    expect(gateCalls).toBe(1)

    store.retry(store.getSnapshot().items[0].id)
    await vi.waitFor(() => expect(gateCalls).toBe(2), { timeout: 5000, interval: 5 })
    expect(store.getSnapshot().items[0].status).toBe('gating')
  })
})

// ---------------------------------------------------------------------------
// A page opened before the site was deployed again
// ---------------------------------------------------------------------------

describe('a page opened before the site was updated', () => {
  const doc = (src: string | null) => ({
    querySelector: () => (src ? ({ getAttribute: () => src } as unknown as Element) : null),
  }) as unknown as Pick<Document, 'querySelector'>
  const page = (html: string, status = 200) => vi.fn(async () => new Response(html, { status })) as unknown as typeof fetch

  it('tells a new deployment from the same one by the entry script of the start page', async () => {
    const entry = '/assets/index-abc123.js'
    expect(await siteWasUpdated(page(`<script type="module" src="/assets/index-def456.js"></script>`), doc(entry))).toBe(true)
    expect(await siteWasUpdated(page(`<script type="module" crossorigin src="${entry}"></script>`), doc(entry))).toBe(false)
    // Cannot tell: no entry script (dev server), an error page, an unexpected page, or no connection.
    expect(await siteWasUpdated(page('<script></script>'), doc(null))).toBe(false)
    expect(await siteWasUpdated(page('Not found', 404), doc(entry))).toBe(false)
    expect(await siteWasUpdated(page('plain text'), doc(entry))).toBe(false)
    const offline = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    expect(await siteWasUpdated(offline, doc(entry))).toBe(false)
    // The start page is fetched without the cache.
    const f = page(`<script type="module" src="${entry}"></script>`)
    await siteWasUpdated(f, doc(entry), '/')
    expect(f).toHaveBeenCalledWith('/', { cache: 'no-store' })
  })

  it('asks for the update check only online, after a failed engine start, download or a missing file', () => {
    expect(mayBeSiteUpdate(new EngineLoadError(), true)).toBe(true)
    expect(mayBeSiteUpdate(new Error('Could not download the fundus model (HTTP 404)'), true)).toBe(true)
    expect(mayBeSiteUpdate(new Error(`${DOWNLOAD_CONNECTION_FAILED} the fundus model (Failed to fetch)`), true)).toBe(true)
    expect(mayBeSiteUpdate(new EngineLoadError(), false)).toBe(false)
    expect(mayBeSiteUpdate(new Error('Could not download the fundus model (HTTP 503)'), true)).toBe(false)
    expect(mayBeSiteUpdate(new EngineCrashError(), true)).toBe(false)
    expect(isMissingFileError(new Error('Could not download the fundus model (HTTP 410)'))).toBe(true)
    expect(isMissingFileError(new Error('Could not download the fundus model (HTTP 500)'))).toBe(false)
  })

  it('never blames the connection for a missing model file, and asks to save results before a reload', () => {
    const missing = friendlyError(new Error('Could not download the fundus model (HTTP 404)'), undefined, true)
    expect(missing.message).toMatch(/could not be found on the site \(HTTP 404\)/)
    expect(missing.message).toMatch(/may have been updated since this page was opened/)
    expect(missing.message).toMatch(/save or print any results you want to keep/)
    expect(missing.message).not.toMatch(/internet connection/)
    expect(SITE_UPDATED_TEXT).toMatch(/Nothing was uploaded: your images stay on your device/)
    expect(SITE_UPDATED_TEXT).toMatch(/Save or print any results you want to keep/)
    expect(SITE_UPDATED_TEXT).toMatch(/reload the page/)
    for (const m of [SITE_UPDATED_TEXT, missing.message]) expect(m).not.toMatch(LONG_DASH)
    expect(needsReload(SITE_UPDATED_TEXT)).toBe(true)
    expect(needsReload(DOWNLOAD_FAILURE_TEXT.network)).toBe(false)
    expect(needsReload(null)).toBe(false)
    // The missing-file message asks to reload, so the card offers Reload page as well as Try again.
    expect(missing.retryable).toBe(true)
    expect(needsReload(missing.message)).toBe(true)
    expect(needsReload(friendlyError(new Error('Could not download the oct model (HTTP 410)'), undefined, true).message)).toBe(true)
    expect(needsReload(friendlyError(new Error('Could not download the fundus model (HTTP 503)'), undefined, true).message)).toBe(false)
  })

  it('shows Reload page next to Try again on a card whose model file was not found', async () => {
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const ImageCard = ((await import(/* @vite-ignore */ '../src/features/analyzer/ImageCard.tsx' as string)) as Record<string, unknown>).ImageCard as Parameters<typeof createElement>[0]
    const missing = friendlyError(new Error('Could not download the fundus model (HTTP 404)'), undefined, true)
    const render = (error: string, retryable: boolean) =>
      renderToStaticMarkup(
        createElement(ImageCard, {
          item: {
            id: 'x', file: new Blob(['x']), name: 'eye.jpg', size: 1, source: 'file', sample: null, hint: null, previewUrl: 'blob:x',
            status: 'error', activeKind: null, dims: null, gate: null, choice: 'auto', result: null, resultSource: null,
            error, retryable, addedAt: 0, completedAt: null,
          },
          manifest: null,
          index: 0,
          total: 1,
        } as never),
      )
    const html = render(missing.message, missing.retryable)
    expect(html).toContain('data-testid="reload-page"')
    expect(html).toContain('Try again')
    // A connection failure: Try again only.
    const net = render(DOWNLOAD_FAILURE_TEXT.network, true)
    expect(net).not.toContain('data-testid="reload-page"')
    expect(net).toContain('Try again')
    // The site was updated: Reload page only.
    const updated = render(SITE_UPDATED_TEXT, false)
    expect(updated).toContain('data-testid="reload-page"')
    expect(updated).not.toContain('Try again')
  })
})
