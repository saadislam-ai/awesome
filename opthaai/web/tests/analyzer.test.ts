/**
 * Unit tests for the analyzer's pure modules: file sniffing and friendly
 * errors, modality resolution, the JSON report, browser support checks,
 * engine error mapping and next-step advice.
 * By Dr. Saad Islam
 */
import { readFileSync } from 'node:fs'
import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { compareBorderline, eyesPhrase, frequencyWords, overallOutcomes, sharedScale } from '../src/components/content/modelCard.ts'
import { checkFileBytes, formatFromName, shortName, sniffFormat } from '../src/features/analyzer/files.ts'
import { resolveModality, type AnalyzerItem } from '../src/features/analyzer/model.ts'
import { buildReport, reportFileName } from '../src/features/analyzer/report.ts'
import type { GateResult, ModelResult, TaskResult } from '../src/lib/inference-protocol.ts'
import { MAX_FILE_BYTES } from '../src/lib/decode.ts'
import { validateManifest, type ModelSpec } from '../src/lib/manifest.ts'
import { band } from '../src/lib/math.ts'
import { summarizeResult } from '../src/lib/results.ts'
import { checkBrowserSupport } from '../src/lib/support.ts'
import {
  borderlineConditionText,
  ATTENTION_TITLE,
  BORDERLINE_UNCERTAIN,
  borderlineNote,
  CHECK_WHEN,
  CONDITION_TITLE,
  imageLimitFor,
  lowerFirst,
  nameWithExperimental,
  LOW_ATTENTION_TITLE,
  MILD_DR_NOTE,
  NEXT_STEP,
  nextStepFor,
  OVERALL_MESSAGE,
  overallMessageFor,
  resultAnnouncement,
  overallFrequencyText,
  urgencyWords,
  raisedByText,
  warningSigns,
} from '../src/features/analyzer/advice.ts'
import { CHILDREN_LINE } from '../src/features/analyzer/copy.ts'
import { ALL_CONDITIONS, conditionContent } from '../src/content/conditions.ts'
import { friendlyError } from '../src/features/analyzer/store.ts'

function bytes(...parts: Array<number[] | string>): Uint8Array {
  const out: number[] = []
  for (const p of parts) {
    if (typeof p === 'string') for (const ch of p) out.push(ch.charCodeAt(0))
    else out.push(...p)
  }
  return Uint8Array.from(out)
}

function dicomHeader(): Uint8Array {
  const b = new Uint8Array(132)
  b.set(bytes('DICM'), 128)
  return b
}

describe('sniffFormat', () => {
  it('recognises the supported formats by their magic numbers', () => {
    expect(sniffFormat(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg')
    expect(sniffFormat(bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a]))).toBe('png')
    expect(sniffFormat(bytes('GIF89a'))).toBe('gif')
    expect(sniffFormat(bytes('BM', new Array(20).fill(0)))).toBe('bmp')
    expect(sniffFormat(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '))).toBe('webp')
    expect(sniffFormat(bytes([0, 0, 0, 0x1c], 'ftypavif'))).toBe('avif')
  })
  it('recognises formats that need an explanation', () => {
    expect(sniffFormat(bytes([0x49, 0x49, 0x2a, 0x00]))).toBe('tiff')
    expect(sniffFormat(bytes([0x4d, 0x4d, 0x00, 0x2a]))).toBe('tiff')
    expect(sniffFormat(dicomHeader())).toBe('dicom')
    expect(sniffFormat(bytes([0, 0, 0, 0x18], 'ftypheic'))).toBe('heic')
    expect(sniffFormat(bytes('%PDF-1.7'))).toBe('pdf')
    expect(sniffFormat(bytes('<svg xmlns="http://www.w3.org/2000/svg">'))).toBe('svg')
    expect(sniffFormat(bytes('hello world'))).toBe('unknown')
  })
  it('falls back to the name and MIME type', () => {
    expect(formatFromName('scan.DCM', '')).toBe('dicom')
    expect(formatFromName('x', 'application/dicom')).toBe('dicom')
    expect(formatFromName('fundus.tif', '')).toBe('tiff')
    expect(formatFromName('photo.HEIC', '')).toBe('heic')
    expect(formatFromName('notes.txt', 'text/plain')).toBe('unknown')
  })
})

describe('checkFileBytes', () => {
  const jpeg = bytes([0xff, 0xd8, 0xff, 0xe1])
  it('accepts a JPEG even when the extension is wrong', () => {
    expect(checkFileBytes('image.tif', 'image/tiff', 1000, jpeg)).toEqual({ ok: true, format: 'jpeg' })
  })
  it('explains TIFF and DICOM files with export instructions', () => {
    const tiff = checkFileBytes('scan.tiff', 'image/tiff', 1000, bytes([0x49, 0x49, 0x2a, 0x00]))
    expect(tiff.ok).toBe(false)
    if (!tiff.ok) {
      expect(tiff.problem).toBe('tiff')
      expect(tiff.message).toMatch(/JPG or PNG/)
    }
    const dcm = checkFileBytes('IM0001', '', 5000, dicomHeader())
    expect(dcm.ok).toBe(false)
    if (!dcm.ok) {
      expect(dcm.problem).toBe('dicom')
      expect(dcm.message).toMatch(/export/i)
    }
    // DICOM without the preamble: recognised by extension.
    const dcm2 = checkFileBytes('scan.dcm', '', 5000, bytes('random'))
    expect(!dcm2.ok && dcm2.problem).toBe('dicom')
  })
  it('rejects empty and very large files', () => {
    const empty = checkFileBytes('a.jpg', 'image/jpeg', 0, new Uint8Array())
    expect(!empty.ok && empty.problem).toBe('empty')
    const big = checkFileBytes('a.jpg', 'image/jpeg', MAX_FILE_BYTES + 1, jpeg)
    expect(!big.ok && big.problem).toBe('too_large')
    if (!big.ok) expect(big.message).toMatch(/too large/)
  })
  it('rejects other files with a generic message', () => {
    const txt = checkFileBytes('notes.txt', 'text/plain', 10, bytes('hello'))
    expect(!txt.ok && txt.problem).toBe('unsupported')
    const vid = checkFileBytes('clip.mp4', 'video/mp4', 10, bytes([0, 0, 0, 0x18], 'ftypisom'))
    expect(!vid.ok && vid.problem).toBe('video')
  })
  it('never uses long dashes in messages', () => {
    const problems = ['empty', 'too_large', 'tiff', 'dicom', 'heic', 'pdf', 'svg', 'video', 'unsupported'] as const
    for (const p of problems) {
      const r = checkFileBytes(`x.${p}`, p === 'video' ? 'video/mp4' : '', p === 'empty' ? 0 : p === 'too_large' ? MAX_FILE_BYTES * 2 : 10, new Uint8Array())
      if (!r.ok) expect(r.message).not.toMatch(/[\u2013\u2014]/)
    }
  })
  it('shortens long names but keeps the extension', () => {
    const s = shortName('a'.repeat(80) + '.jpeg', 30)
    expect(s.length).toBeLessThanOrEqual(30)
    expect(s.endsWith('.jpeg')).toBe(true)
  })
})

function gate(probs: [number, number, number], minConfidence = 0.6): GateResult {
  const labels = ['fundus', 'oct', 'other'] as GateResult['labels']
  const ti = probs.indexOf(Math.max(...probs))
  const top = { label: labels[ti], p: probs[ti] }
  return {
    labels,
    probs,
    top,
    suggested: top.label !== 'other' && top.p >= minConfidence ? (top.label as 'fundus' | 'oct') : null,
    minConfidence,
    timing: { loadMs: 0, preprocessMs: 0, inferenceMs: 0, totalMs: 0 },
  }
}

describe('resolveModality', () => {
  it('prefers the user choice, then a confident gate, then the sample hint', () => {
    expect(resolveModality({ choice: 'oct', gate: gate([0.9, 0.05, 0.05]), hint: null })).toEqual({ kind: 'oct', source: 'user' })
    expect(resolveModality({ choice: 'auto', gate: gate([0.9, 0.05, 0.05]), hint: 'oct' })).toEqual({ kind: 'fundus', source: 'auto' })
    expect(resolveModality({ choice: 'auto', gate: gate([0.34, 0.33, 0.33]), hint: 'oct' })).toEqual({ kind: 'oct', source: 'sample' })
  })
  it('asks the user when the gate is unsure or says "other"', () => {
    expect(resolveModality({ choice: 'auto', gate: gate([0.34, 0.33, 0.33]), hint: null })).toBeNull()
    expect(resolveModality({ choice: 'auto', gate: gate([0.1, 0.1, 0.8]), hint: null })).toBeNull()
    expect(resolveModality({ choice: 'auto', gate: null, hint: null })).toBeNull()
  })
})

describe('buildReport', () => {
  const th = { screen: 0.3, high: 0.7 }
  const task = (key: string, index: number, p: number, experimental = false): TaskResult => ({
    key,
    index,
    name: key.toUpperCase(),
    experimental,
    logit: 0,
    p,
    band: band(p, th),
    thresholds: th,
  })
  const tasks = [task('dr', 0, 0.45), task('glaucoma', 1, 0.123456), task('abnormal', 2, 0.8)]
  const result: ModelResult = {
    kind: 'fundus',
    manifestVersion: 'test',
    stub: false,
    tasks,
    abnormal: tasks[2],
    cam: null,
    grade: { labels: ['No DR', 'Mild', 'Moderate', 'Severe', 'PDR'], probs: [0.1, 0.2, 0.5, 0.1, 0.1], top: 2 },
    canvas: { data: new Uint8ClampedArray(4), width: 1, height: 1 },
    box: null,
    original: { width: 100, height: 80 },
    quality: { metrics: { brightness: 100, contrast: 30, sharpness: 10, coverage: 0.7 }, warnings: [{ code: 'blurry', message: 'Blurry' }] },
    timing: { loadMs: 10.4, preprocessMs: 20.6, inferenceMs: 30, totalMs: 61 },
  }
  const item = (status: AnalyzerItem['status']): AnalyzerItem => ({
    id: 'a',
    file: new Blob(['x']),
    name: 'eye.jpg',
    size: 1,
    source: 'file',
    sample: null,
    hint: null,
    previewUrl: 'blob:x',
    status,
    activeKind: null,
    dims: null,
    gate: gate([0.9, 0.05, 0.05]),
    choice: 'auto',
    result: status === 'done' ? result : null,
    resultSource: 'auto',
    error: null,
    retryable: true,
    addedAt: 0,
    completedAt: Date.UTC(2026, 11, 7, 10, 0, 0),
  })
  const manifest = {
    version: '2026.12.0',
    stub: false,
    models: {
      fundus: { tasks: [{ key: 'dr', metrics: { auc: 0.95 } }, { key: 'glaucoma', metrics: null }] },
      oct: { tasks: [] },
    },
  } as unknown as Parameters<typeof buildReport>[1]

  it('includes only completed results, sorted by probability, without image data', () => {
    const r = buildReport([item('done'), item('needs-modality')], manifest, new Date(Date.UTC(2026, 11, 7, 12)))
    expect(r.author).toBe('By Dr. Saad Islam')
    expect(r.models).toEqual({ manifest_version: '2026.12.0', demo_models: false })
    expect(r.images).toHaveLength(1)
    const img = r.images[0]
    expect(img.modality).toBe('fundus')
    expect(img.overall).toEqual({
      key: 'abnormal',
      name: 'ABNORMAL',
      probability: 0.8,
      band: 'likely',
      experimental: false,
      experimental_reason: null,
    })
    expect(img.conditions.map((c) => c.key)).toEqual(['dr', 'glaucoma'])
    expect(img.conditions[1].probability).toBe(0.1235)
    expect(img.conditions[0].test_auc).toBe(0.95)
    expect(img.conditions[1].test_auc).toBeNull()
    expect(img.conditions[0]).not.toHaveProperty('validation_auc')
    expect(img.dr_severity?.most_likely).toBe('Moderate')
    // DR (45%) is Possible here, so the grade is shown on the result.
    expect(img.dr_severity?.shown_on_result).toBe(true)
    expect(img.dr_severity?.note).toMatch(/unreliable for other eye diseases/)
    expect(img.image_type_check?.confident).toBe(true)
    expect(img.quality_warnings).toEqual(['Blurry'])
    expect(img.timing_ms).toEqual({ model_load: 10, preprocess: 21, inference: 30, total: 61 })
    // The overall result: its rule, the borderline DR (Possible) that did not raise it, and the children limit.
    expect(img.overall_band).toBe('likely')
    expect(img.overall_result).toEqual({
      band: 'likely',
      rule: 'abnormal band, raised to likely when any condition is likely',
      any_abnormality_band: 'likely',
      raised_by: [],
      borderline: [{ key: 'dr', name: 'DR', probability: 0.45, band: 'possible', experimental: false }],
      message: 'Features suggesting an eye condition were found',
      children: CHILDREN_LINE,
    })
    // The next step of the card: the Likely advice (DR needs a check within weeks, which it already asks for).
    expect(img.next_step).toEqual({
      title: NEXT_STEP.likely.title,
      level: 'soon',
      when: 'by an eye care professional in the coming days to weeks',
      condition: null,
    })
    expect(r.children).toBe(CHILDREN_LINE)
    expect(CHILDREN_LINE).toMatch(/not for children/i)
    const json = JSON.stringify(r)
    expect(json).not.toMatch(/blob:|data:image/)
    expect(json).not.toMatch(/[\u2013\u2014]/)
  })
  it('marks an experimental summary score and condition with the manifest reason', () => {
    const expTasks = [task('dr', 0, 0.1), task('glaucoma', 1, 0.5, true), task('abnormal', 2, 0.2, true)]
    const expItem = { ...item('done'), result: { ...result, tasks: expTasks, abnormal: expTasks[2] } }
    const expManifest = {
      version: '2026.12.0',
      stub: false,
      models: {
        fundus: {
          tasks: [
            { key: 'dr', metrics: { auc: 0.95 } },
            { key: 'glaucoma', experimental: true, experimental_reason: 'misses more cases on RFMiD images (sensitivity 63 percent)', metrics: null },
            { key: 'abnormal', experimental: true, experimental_reason: 'misses more cases on ODIR-5K images (sensitivity 78 percent)', metrics: null },
          ],
        },
        oct: { tasks: [] },
      },
    } as unknown as Parameters<typeof buildReport>[1]
    const img = buildReport([expItem], expManifest).images[0]
    expect(img.overall).toMatchObject({ experimental: true, experimental_reason: 'Misses more cases on ODIR-5K images (sensitivity 78 percent)' })
    expect(img.conditions.find((c) => c.key === 'glaucoma')).toMatchObject({ experimental: true, experimental_reason: 'Misses more cases on RFMiD images (sensitivity 63 percent)' })
    expect(img.conditions.find((c) => c.key === 'dr')).toMatchObject({ experimental: false, experimental_reason: null })
    // DR is Low: the grade stays in the report, but it is not shown on the result.
    expect(img.dr_severity?.shown_on_result).toBe(false)
    // Abnormal Low and the experimental glaucoma only Possible: Low, with glaucoma as a borderline finding.
    expect(img.overall_band).toBe('low')
    expect(img.overall_result.borderline.map((b) => [b.key, b.experimental])).toEqual([['glaucoma', true]])
    expect(img.overall_result.raised_by).toEqual([])
    // A Likely condition raises it, and the report says which.
    const raisedTasks = [task('dr', 0, 0.9), task('glaucoma', 1, 0.5, true), task('abnormal', 2, 0.2, true)]
    const raised = buildReport([{ ...item('done'), result: { ...result, tasks: raisedTasks, abnormal: raisedTasks[2] } }], expManifest).images[0]
    expect(raised.overall_band).toBe('likely')
    expect(raised.overall_result).toMatchObject({ band: 'likely', any_abnormality_band: 'low' })
    expect(raised.overall_result.raised_by.map((b) => b.key)).toEqual(['dr'])
  })
  it('carries the next step of the card, so the report never reads softer than the card', () => {
    const withTasks = (ts: TaskResult[], grade: ModelResult['grade'] = null) => {
      const abnormal = ts.find((t) => t.key === 'abnormal') ?? null
      return buildReport([{ ...item('done'), result: { ...result, tasks: ts, abnormal, grade } }], manifest).images[0]
    }
    // Low with a borderline optic disc swelling: the overall band stays Low, the next step is urgent and names it.
    const disc = withTasks([task('abnormal', 2, 0.1), task('disc_edema', 0, 0.4), task('dr', 1, 0.05)])
    expect(disc.overall_band).toBe('low')
    expect(disc.next_step).toEqual({ title: 'See a doctor today or tomorrow', level: 'urgent', when: 'by a doctor today or tomorrow', condition: 'disc_edema' })
    expect(disc.overall_result.message).toBe(LOW_ATTENTION_TITLE)
    expect(disc.overall_result.message).not.toBe(OVERALL_MESSAGE.low.title)
    // The same as the card (advice.ts nextStepFor) for this result.
    const card = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 2, 0.1), task('disc_edema', 0, 0.4), task('dr', 1, 0.05)] }))
    expect(disc.next_step.title).toBe(card.title)
    expect(disc.next_step.level).toBe(card.level)
    // Low with a borderline finding that needs no quicker check: the routine advice, no condition.
    const cataract = withTasks([task('abnormal', 2, 0.1), task('cataract', 0, 0.4)])
    expect(cataract.next_step).toEqual({ title: NEXT_STEP.low.title, level: 'routine', when: 'at your next routine eye exam', condition: null })
    expect(cataract.overall_result.message).toBe(OVERALL_MESSAGE.low.title)
    // A flagged DR whose most likely grade is severe: within days (the DR grade of the result is used, as on the card).
    const severe = { labels: ['No DR', 'Mild', 'Moderate', 'Severe', 'PDR'], probs: [0.05, 0.05, 0.1, 0.7, 0.1], top: 3 }
    const dr = withTasks([task('abnormal', 2, 0.8), task('dr', 0, 0.8)], severe)
    expect(dr.next_step).toMatchObject({ level: 'prompt', condition: 'dr', title: 'See an eye care professional within days' })
    expect(dr.next_step.when).toMatch(/within days, and no later than about two weeks$/)
    for (const img of [disc, cataract, dr]) expect(['routine', 'soon', 'prompt', 'urgent', 'emergency']).toContain(img.next_step.level)
  })
  it('names the file with the date and time', () => {
    expect(reportFileName(new Date(2026, 11, 7, 9, 5))).toBe('opthaai-results-2026-12-07-0905.json')
  })
})

describe('browser support and engine errors', () => {
  it('detects missing WebAssembly, SIMD, workers and image decoding', () => {
    expect(checkBrowserSupport({})).toEqual({ ok: false, missing: ['webassembly', 'worker', 'image-decoding'] })
    const noSimd = checkBrowserSupport({ WebAssembly: { validate: () => false }, Worker: function W() {}, createImageBitmap: () => null })
    expect(noSimd).toEqual({ ok: false, missing: ['wasm-simd'] })
    const ok = checkBrowserSupport({ WebAssembly, Worker: class W {}, createImageBitmap: () => null })
    expect(ok).toEqual({ ok: true, missing: [] })
  })
  it('maps engine errors to friendly messages without raw runtime text', () => {
    const simd = friendlyError(
      new Error('no available backend found. ERR: [wasm] Error: WebAssembly SIMD is not supported in the current environment.'),
    )
    expect(simd).toMatchObject({ retryable: false, resetEngine: true })
    expect(simd.message).toMatch(/Chrome, Edge, Firefox or Safari/)
    const aborted = friendlyError(
      new Error("no available backend found. ERR: [wasm] RuntimeError: Aborted(NetworkError: Failed to execute 'compile'). Build with -sASSERTIONS for more info."),
    )
    expect(aborted).toMatchObject({ retryable: true, resetEngine: true })
    expect(aborted.message).not.toMatch(/Aborted|ASSERTIONS|backend/)
    const http = friendlyError(new Error('Could not download the fundus model (HTTP 503)'))
    expect(http).toMatchObject({ retryable: true, resetEngine: false })
    expect(http.message).toBe('The AI model could not be downloaded (HTTP 503). Check your internet connection and try again.')
  })
})

/** The warning signs of a condition, as the conditions guide gives them today. */
function guideSigns(kind: 'fundus' | 'oct', key: string): string {
  return warningSigns(conditionContent(kind, key)?.urgency.text ?? '').join(' ')
}

describe('next step advice', () => {
  const task = (key: string, p: number, experimental = false): TaskResult => ({
    key,
    index: 0,
    name: key === 'retinal_detachment' ? 'Retinal detachment' : key,
    experimental,
    logit: 0,
    p,
    band: band(p, { screen: 0.3, high: 0.7 }),
    thresholds: { screen: 0.3, high: 0.7 },
  })
  it('uses the urgency of a flagged condition that needs care within days or sooner', () => {
    const s = summarizeResult({ tasks: [task('abnormal', 0.1), task('retinal_detachment', 0.95), task('dr', 0.5)] })
    const step = nextStepFor('fundus', s)
    expect(step.band).toBe('likely')
    expect(step.condition?.level).toBe('emergency')
    expect(step.condition?.href).toBe('/conditions#retinal_detachment')
    expect(step.title).toBe('Seek emergency eye care today')
    expect(step.body).toMatch(/Retinal detachment/)
  })
  it('keeps the band advice when it is already as urgent as the condition', () => {
    const cataract = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.5), task('cataract', 0.5)] }))
    expect(cataract.condition).toBeNull()
    expect(cataract.title).toBe(NEXT_STEP.possible.title)
    const drLikely = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.9), task('dr', 0.9)] }))
    expect(drLikely.condition).toBeNull()
    expect(drLikely.title).toBe(NEXT_STEP.likely.title)
  })
  it('never advises waiting for a routine exam for a borderline condition that needs a check within weeks on a Low result', () => {
    const s = summarizeResult({ tasks: [task('abnormal', 0.1), task('dr', 0.4)] })
    expect(s.overallBand).toBe('low')
    const dr = nextStepFor('fundus', s)
    expect(dr.band).toBe('low')
    expect(dr.condition?.key).toBe('dr')
    expect(dr.condition?.level).toBe('soon')
    expect(dr.title).toBe('Get checked within a few weeks')
    expect(dr.title).not.toBe(NEXT_STEP.low.title)
    expect(dr.body).toMatch(/^Borderline finding: dr, 40% \(Possible\)\. The overall result is Low, but this condition reached its own Possible cut-off, so its own advice applies\./)
    expect(dr.body).toMatch(/within a few weeks/)
    expect(dr.body).not.toMatch(/routine eye exam/)
    expect(dr.body.endsWith(MILD_DR_NOTE)).toBe(true)
    // Its own warning sign is already in the body: not repeated.
    expect(dr.warnings).toEqual([])
    // Several borderline findings: the one that counts sets the advice, the others are named.
    const two = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.1), task('glaucoma', 0.6, true), task('dr', 0.35)] }))
    expect(two.condition?.key).toBe('dr')
    expect(two.body).toContain('Also mention the other borderline finding (glaucoma (experimental)) at that visit.')
    expect(two.warnings.map((w) => w.key)).toEqual(['glaucoma'])
  })
  it('never gives the routine Low advice for a borderline optic disc swelling', () => {
    for (const abnormal of [0.01, 0.1, 0.29]) {
      const s = summarizeResult({ tasks: [task('abnormal', abnormal), task('disc_edema', 0.35)] })
      expect(s.overallBand).toBe('low')
      const step = nextStepFor('fundus', s)
      expect(step.title).not.toBe(NEXT_STEP.low.title)
      expect(step.title).toBe('See a doctor today or tomorrow')
      expect(step.condition?.level).toBe('urgent')
      expect(step.body).toMatch(/assessed by a doctor urgently, ideally the same day or the next day/)
      expect(step.body).not.toMatch(/routine eye exam/)
    }
    // The same Possible disc swelling gets the same advice whatever the any-abnormality score.
    const possible = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.5), task('disc_edema', 0.35)] }))
    const low = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.1), task('disc_edema', 0.35)] }))
    expect(low.title).toBe(possible.title)
    expect(low.condition).toEqual(possible.condition)
    // OCT: a borderline choroidal neovascularization needs care within days.
    const cnv = nextStepFor('oct', summarizeResult({ tasks: [task('abnormal', 0.1), task('cnv', 0.4)] }))
    expect(cnv.condition?.level).toBe('prompt')
  })
  it('keeps the routine advice only for borderline findings that need no quicker check', () => {
    const cataract = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.1), task('cataract', 0.4)] }))
    expect(cataract.condition).toBeNull()
    expect(cataract.title).toBe(NEXT_STEP.low.title)
    expect(cataract.body).toBe(`${NEXT_STEP.low.body} Mention the borderline finding (cataract) at your next routine eye exam. ${MILD_DR_NOTE}`)
    // An experimental finding that does not set the advice (not the headline) and needs a check within weeks: not "routine".
    const both = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.1), task('cataract', 0.4), task('glaucoma', 0.6, true)] }))
    expect(both.condition).toBeNull()
    expect(both.body).toContain('Mention the borderline findings (cataract and glaucoma (experimental)) at your next eye exam.')
  })
  it('never advises waiting for a routine exam for a condition that needs a check within weeks when the overall result is Possible', () => {
    const dr = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.5), task('dr', 0.4)] }))
    expect(dr.band).toBe('possible')
    expect(dr.condition?.level).toBe('soon')
    expect(dr.title).toBe('Get checked within a few weeks')
    expect(dr.body).toMatch(/within a few weeks/)
    expect(dr.body).toMatch(/^Flagged: dr/)
    expect(dr.title).not.toBe(NEXT_STEP.possible.title)
    // Its own warning sign is already in the body: not repeated.
    expect(dr.warnings).toEqual([])
  })
  it('follows the urgency of an experimental headline, and ignores other experimental ones below Likely', () => {
    const rdOnly = summarizeResult({ tasks: [task('abnormal', 0.5), task('dr', 0.01), task('retinal_detachment', 0.6, true)] })
    expect(rdOnly.headline?.key).toBe('retinal_detachment')
    const rd = nextStepFor('fundus', rdOnly)
    expect(rd.condition?.level).toBe('emergency')
    expect(rd.title).toBe('Seek emergency eye care today')
    expect(rd.body).toMatch(/experimental estimate/)
    const withDr = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.5), task('dr', 0.5), task('retinal_detachment', 0.5, true)] }))
    expect(withDr.condition?.key).toBe('dr')
    // The experimental retinal detachment does not set the advice, but its warning signs are listed.
    const rdSigns = withDr.warnings.find((w) => w.key === 'retinal_detachment')?.text ?? ''
    expect(rdSigns).toMatch(/curtain/)
    expect(rdSigns).toMatch(/emergency/)
    // A sign, not a verdict on this result.
    expect(rdSigns).not.toMatch(/the result suggests/i)
    const expLikely = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.5), task('retinal_detachment', 0.9, true)] }))
    expect(expLikely.condition?.level).toBe('emergency')
  })
  it('keeps the emergency warning signs of a borderline retinal detachment or disc swelling on a Low result', () => {
    const s = summarizeResult({ tasks: [task('abnormal', 0.1), task('retinal_detachment', 0.6, true), task('disc_edema', 0.4)] })
    expect(s.overallBand).toBe('low')
    const step = nextStepFor('fundus', s)
    // The non-experimental disc swelling is the headline and sets the advice; the experimental detachment keeps its signs.
    expect(step.condition?.key).toBe('disc_edema')
    expect(step.title).toBe('See a doctor today or tomorrow')
    expect(step.body).toMatch(/headache[^.]*emergency/i)
    expect(step.body).toContain('Also mention the other borderline finding (Retinal detachment (experimental)) at that visit.')
    const signs = Object.fromEntries(step.warnings.map((w) => [w.key, w.text]))
    expect(Object.keys(signs)).toEqual(['retinal_detachment'])
    expect(signs.retinal_detachment).toMatch(/curtain[^.]*emergency/)
    expect(signs.retinal_detachment).not.toMatch(/the result suggests/i)
    for (const w of step.warnings) expect(w.text).toMatch(/same-day|same day|emergency|today|immediately/i)
    // A borderline retinal detachment alone is the headline: emergency advice, on a Low result too.
    const rd = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.1), task('retinal_detachment', 0.6, true)] }))
    expect(rd.band).toBe('low')
    expect(rd.condition?.level).toBe('emergency')
    expect(rd.title).toBe('Seek emergency eye care today')
    expect(rd.body).toMatch(/experimental estimate/)
  })
  it('uses the OCT entry for OCT keys that share a fundus key', () => {
    const step = nextStepFor('oct', summarizeResult({ tasks: [task('abnormal', 0.8), task('rvo', 0.8)] }))
    expect(step.condition?.href).toBe('/conditions#oct-rvo')
  })
  it('lists the same-day central vision signs of a flagged macular condition that keeps the band advice', () => {
    const drusen = nextStepFor('oct', summarizeResult({ tasks: [task('abnormal', 0.5), task('drusen', 0.5)] }))
    expect(drusen.condition).toBeNull()
    expect(drusen.title).toBe(NEXT_STEP.possible.title)
    expect(drusen.body).toBe(NEXT_STEP.possible.body)
    expect(drusen.warnings).toEqual([{ key: 'drusen', name: 'drusen', experimental: false, text: guideSigns('oct', 'drusen') }])
    expect(drusen.warnings[0].text).toMatch(/central vision[^.]*same-day/)
    const amd = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.9), task('amd', 0.9)] }))
    expect(amd.condition).toBeNull()
    expect(amd.title).toBe(NEXT_STEP.likely.title)
    expect(amd.warnings[0]?.text).toMatch(/central vision, seek same-day eye care/)
    // Listed after a non-macular condition's advice too, and not repeated when the advice already gives it.
    const both = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.5), task('dr', 0.5), task('myopia', 0.4)] }))
    expect(both.condition?.key).toBe('dr')
    expect(both.warnings.map((w) => w.key)).toEqual(['myopia'])
    expect(both.warnings[0].text).toMatch(/^New or sudden distortion/)
    const cnv = nextStepFor('oct', summarizeResult({ tasks: [task('abnormal', 0.5), task('cnv', 0.5), task('drusen', 0.5)] }))
    expect(cnv.condition?.key).toBe('cnv')
    expect(cnv.body.match(/central vision/g)).toHaveLength(1)
    expect(cnv.warnings.map((w) => w.key)).toEqual(['drusen'])
    // Nothing flagged, nothing added.
    const low = nextStepFor('oct', summarizeResult({ tasks: [task('abnormal', 0.1), task('drusen', 0.1)] }))
    expect(low.body).toBe(NEXT_STEP.low.body)
    expect(low.warnings).toEqual([])
  })
  it('asks for care within days when the DR grade points to severe or proliferative disease', () => {
    const s = summarizeResult({ tasks: [task('abnormal', 0.9), task('dr', 0.75)] })
    const grade = (top: number) => ({
      labels: ['No DR', 'Mild NPDR', 'Moderate NPDR', 'Severe NPDR', 'Proliferative DR'],
      probs: [0.01, 0.01, 0.06, 0.1, 0.82].map((p, i) => (i === top ? 0.82 : p === 0.82 ? 0.0 : p)),
      top,
    })
    const pdr = nextStepFor('fundus', s, grade(4))
    expect(pdr.condition?.key).toBe('dr')
    expect(pdr.condition?.level).toBe('prompt')
    expect(pdr.title).toBe('See an eye care professional within days')
    expect(pdr.body).toMatch(/Proliferative DR \(82%\), which suggests advanced diabetic retinopathy/)
    expect(pdr.body).toMatch(/no later than about two weeks/)
    expect(nextStepFor('fundus', s, grade(3)).condition?.level).toBe('prompt')
    // Moderate grade, or no grade: the Likely band advice stays.
    expect(nextStepFor('fundus', s, grade(2)).condition).toBeNull()
    expect(nextStepFor('fundus', s).condition).toBeNull()
    // A Low DR estimate is never made more urgent by the grade.
    const low = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.1), task('dr', 0.1)] }), grade(4))
    expect(low.condition).toBeNull()
  })
  it('reminds people with diabetes that a Low fundus result can miss early diabetic retinopathy', () => {
    const fundusLow = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.1), task('dr', 0.1)] }))
    expect(fundusLow.body).toBe(`${NEXT_STEP.low.body} ${MILD_DR_NOTE}`)
    expect(nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.5), task('dr', 0.1)] })).body).not.toContain(MILD_DR_NOTE)
    expect(nextStepFor('oct', summarizeResult({ tasks: [task('abnormal', 0.1), task('dme', 0.1)] })).body).not.toContain(MILD_DR_NOTE)
  })
  it('lowers the first letter of an appended sentence, including a one-letter word, but keeps acronyms', () => {
    expect(lowerFirst('A sudden loss of vision needs same-day eye care.')).toBe('a sudden loss of vision needs same-day eye care.')
    expect(lowerFirst('If you notice distortion')).toBe('if you notice distortion')
    expect(lowerFirst('AMD can progress')).toBe('AMD can progress')
    expect(lowerFirst('OCT shows')).toBe('OCT shows')
  })
  it('gives each condition its own time frame and professional, the same in the title, the time frame and the guide text', () => {
    // Central serous chorioretinopathy: "within one to two weeks", never the softer "within a few weeks".
    const cscr = summarizeResult({ tasks: [task('abnormal', 0.1), task('cscr', 0.4, true)] })
    const cStep = nextStepFor('fundus', cscr)
    expect(cStep.condition?.key).toBe('cscr')
    expect(cStep.title).toBe('See an eye care professional within one to two weeks')
    expect(cStep.when).toBe('by an eye care professional within one to two weeks')
    expect(cStep.body).toContain('within one to two weeks')
    expect(overallMessageFor(cscr, cStep).body).toContain('have it checked by an eye care professional within one to two weeks.')
    expect(`${cStep.title} ${cStep.when}`).not.toMatch(/few weeks/)
    // OCT macular hole: the same.
    const vid = nextStepFor('oct', summarizeResult({ tasks: [task('abnormal', 0.1), task('vid', 0.4)] }))
    expect(vid.title).toBe('See an eye care professional within one to two weeks')
    // Hypertensive retinopathy: a blood pressure check by a doctor, not an eye care professional.
    const ht = summarizeResult({ tasks: [task('abnormal', 0.1), task('hypertensive', 0.4, true)] })
    const hStep = nextStepFor('fundus', ht)
    expect(hStep.title).toBe('Have your blood pressure checked by a doctor soon')
    expect(hStep.when).toBe('by a doctor soon, with a blood pressure check')
    expect(hStep.body).toContain('Have your blood pressure checked by a doctor soon.')
    expect(overallMessageFor(ht, hStep).body).toContain('have it checked by a doctor soon, with a blood pressure check.')
    expect(`${hStep.title} ${hStep.when}`).not.toMatch(/eye care professional/)
    // Every guide condition above routine: title, time frame and guide text say the same.
    const TIME: Array<[RegExp, RegExp]> = [
      [/within a few weeks/, /within a few weeks/],
      [/within one to two weeks/, /within one to two weeks/],
      [/within days/, /within days/],
      [/today or tomorrow/, /the same day or the next day/],
      [/emergency today/, /emergency[^.]*today/],
      [/\bsoon\b/, /\bsoon\b/],
    ]
    for (const c of ALL_CONDITIONS.filter((x) => x.urgency.level !== 'routine')) {
      const id = `${c.modality}.${c.key}`
      const w = urgencyWords(c.urgency)
      expect(w.title, id).not.toBeNull()
      const first = c.urgency.text.split(/(?<=[.!?])\s+/)[0] ?? ''
      const frames = TIME.filter(([inWhen]) => inWhen.test(w.when))
      expect(frames.length, `${id}: one time frame in "${w.when}"`).toBe(1)
      const [, inText] = frames[0]
      expect(first, `${id}: guide text says the time frame of "${w.when}"`).toMatch(inText)
      // The title states the same time frame (the emergency and urgent titles say "today").
      const inTitle = /today/.test(w.when) ? /today/ : frames[0][0]
      expect(w.title ?? '', `${id}: title "${w.title}" says the time frame of "${w.when}"`).toMatch(inTitle)
      // The same professional: a doctor when the guide says so.
      expect(/doctor/.test(w.when), `${id}: "${w.when}" names a doctor exactly when the guide does`).toBe(/doctor/.test(first))
      // Level defaults come from the shared tables.
      if (!c.urgency.when) expect(w.when).toBe(CHECK_WHEN[c.urgency.level])
      if (!c.urgency.title) expect(w.title).toBe(CONDITION_TITLE[c.urgency.level as Exclude<typeof c.urgency.level, 'routine'>])
    }
  })
  it('labels the warning signs of an experimental condition, as everywhere else on the card', async () => {
    const step = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.9), task('dr', 0.9), task('glaucoma', 0.5, true)] }))
    expect(step.warnings.find((w) => w.key === 'glaucoma')).toMatchObject({ name: 'glaucoma', experimental: true })
    const { NextSteps } = await import(/* @vite-ignore */ '../src/features/analyzer/NextSteps.tsx' as string)
    const { MemoryRouter } = await import('react-router-dom')
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(NextSteps as FunctionComponent<{ step: typeof step }>, { step }))).replace(/<!-- -->/g, '')
    expect(html).toMatch(/<li data-key="glaucoma"><span[^>]*>glaucoma \(experimental\):<\/span>/)
    // A warning sign reads on its own, without a comparison left dangling.
    const cataract = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.5), task('cataract', 0.4)] }))
    expect(cataract.warnings.find((w) => w.key === 'cataract')?.text).toBe('Sudden clouding or loss of vision needs emergency eye care the same day.')
  })
  it('shows the flagged probability on the band side of its threshold, like the condition row', () => {
    const step = nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.5), task('dr', 0.6996)] }))
    expect(step.condition?.key).toBe('dr')
    expect(step.body).toMatch(/Flagged: dr, 69\.9% \(Possible\)/)
  })
})

describe('overall result wording', () => {
  const th = { screen: 0.3, high: 0.7 }
  const task = (key: string, p: number, experimental = false, name = key): TaskResult => ({
    key,
    index: 0,
    name,
    experimental,
    logit: 0,
    p,
    band: band(p, th),
    thresholds: th,
  })
  /** A manifest-like model entry with the fundus numbers of training/evaluate.py overall_outcomes(). */
  const spec = {
    overall: {
      rule: 'abnormal band, raised to likely when any condition is likely',
      test_sets: ['APTOS 2019', 'Messidor-2'],
      no_condition: { n: 2724, low: 2171, possible: 309, likely: 244, low_with_borderline: 1306 },
      condition: { n: 4984, low: 655, possible: 473, likely: 3856, low_with_borderline: 457 },
      borderline_by_condition: {
        disc_edema: { no_condition: { n: 2724, low_with_borderline: 33 }, condition: { n: 170, low_with_borderline: 14 } },
        cataract: { no_condition: { n: 2724, low_with_borderline: 599 }, condition: { n: 184, low_with_borderline: 16 } },
        drusen: { no_condition: { n: 297, low_with_borderline: 48 }, condition: { n: 335, low_with_borderline: 0 } },
        cnv: { no_condition: { n: 297, low_with_borderline: 0 }, condition: { n: 340, low_with_borderline: 0 } },
        myopia: { no_condition: { n: 2724, low_with_borderline: 416 }, condition: { n: 720, low_with_borderline: 113 } },
        broken: { no_condition: { n: 10, low_with_borderline: 11 }, condition: { n: 5, low_with_borderline: 1 } },
      },
      per_source: {
        'APTOS 2019': {
          no_condition: { n: 380, low: 366, possible: 7, likely: 7, low_with_borderline: 345 },
          condition: { n: 376, low: 5, possible: 6, likely: 365, low_with_borderline: 5 },
        },
        Broken: { no_condition: { n: 3, low: 1, possible: 1, likely: 0 } },
      },
    },
  } as unknown as ModelSpec
  const outcomes = overallOutcomes(spec)

  it('reads the overall outcomes defensively', () => {
    expect(outcomes?.noCondition).toEqual({ n: 2724, low: 2171, possible: 309, likely: 244, lowWithBorderline: 1306 })
    expect(outcomes?.testSets).toEqual(['APTOS 2019', 'Messidor-2'])
    // A dataset whose counts do not add up is left out.
    expect(outcomes?.perSource.map((s) => s.name)).toEqual(['APTOS 2019'])
    // Absent (stub and older manifests) or malformed: nothing.
    const stub = validateManifest(JSON.parse(readFileSync('tests/fixtures/manifest-stub.json', 'utf8')))
    expect(overallOutcomes(stub.models.fundus)).toBeNull()
    expect(overallOutcomes(stub.models.oct)).toBeNull()
    expect(overallOutcomes(null)).toBeNull()
    expect(overallOutcomes({ overall: { no_condition: { n: 10, low: 5, possible: 2, likely: 2 }, condition: { n: 5, low: 1, possible: 1, likely: 3 } } } as unknown as ModelSpec)).toBeNull()
    expect(overallOutcomes({ overall: { no_condition: { n: 0, low: 0, possible: 0, likely: 0 }, condition: { n: 5, low: 1, possible: 1, likely: 3 } } } as unknown as ModelSpec)).toBeNull()
    expect(overallOutcomes({ overall: 'pending' } as unknown as ModelSpec)).toBeNull()
  })

  it('says how often in words with the counts, never all or none when it is not', () => {
    expect(frequencyWords(2171, 2724)).toBe('about 8 in 10')
    expect(frequencyWords(1306, 2724)).toBe('about 5 in 10')
    // Under 20 percent, or badly rounded per 10: per 100 (13 percent is never "about 1 in 10").
    expect(frequencyWords(309, 2724)).toBe('about 11 in 100')
    expect(frequencyWords(655, 4984)).toBe('about 13 in 100')
    expect(frequencyWords(25, 100)).toBe('about 25 in 100')
    expect(frequencyWords(35, 100)).toBe('about 4 in 10')
    expect(frequencyWords(58, 297)).toBe('about 20 in 100')
    expect(frequencyWords(244, 2724)).toBe('about 9 in 100')
    expect(frequencyWords(14, 297)).toBe('about 5 in 100')
    expect(frequencyWords(4, 1027)).toBe('fewer than 1 in 100')
    expect(frequencyWords(1020, 1027)).toBe('more than 9 in 10')
    expect(frequencyWords(0, 250)).toBe('none')
    expect(frequencyWords(750, 750)).toBe('all')
    expect(frequencyWords(1, 0)).toBeNull()
    expect(frequencyWords(5, 4)).toBeNull()
    expect(eyesPhrase(2171, 2724, 'eyes without any condition')).toBe('about 8 in 10 eyes without any condition (2,171 of 2,724)')
    expect(eyesPhrase(0, 750, 'eyes with a condition')).toBe('none of the eyes with a condition (0 of 750)')
    // Per 100, for two small shares in one sentence.
    expect(frequencyWords(309, 2724, 100)).toBe('about 11 in 100')
    expect(frequencyWords(3, 1027, 100)).toBe('fewer than 1 in 100')
    expect(frequencyWords(1026, 1027, 100)).toBe('more than 99 in 100')
    expect(eyesPhrase(309, 2724, 'eyes without any condition', 100)).toBe('about 11 in 100 eyes without any condition (309 of 2,724)')
    expect(sharedScale([309, 2724], [473, 4984])).toBe(100)
    expect(sharedScale([2171, 2724], [655, 4984])).toBe(100)
    expect(sharedScale([3856, 4984], [244, 2724])).toBe(100)
    expect(sharedScale([3856, 4984], [2171, 2724])).toBe(10)
    expect(sharedScale([309, 2724], [500, 4984])).toBe(100)
    expect(sharedScale([1306, 2724], [457, 4984])).toBe(100)
    // Three or more shares: per 100 when any is under 20 percent.
    expect(sharedScale([2171, 2724], [3856, 4984], [655, 4984])).toBe(100)
    expect(sharedScale([2171, 2724], [3856, 4984], [1306, 2724])).toBe(10)
  })

  it('gives the manifest numbers for each overall band, and nothing without them', () => {
    expect(overallFrequencyText('fundus', 'low', outcomes)).toBe(
      'In our test photos, a Low result came up for about 80 in 100 of those graded as showing no condition (2,171 of 2,724), but also for about 13 in 100 of those graded as showing a condition (655 of 4,984).',
    )
    expect(overallFrequencyText('fundus', 'possible', outcomes)).toBe(
      'In our test photos, a Possible result came up for about 11 in 100 of those graded as showing no condition (309 of 2,724) and for about 9 in 100 of those graded as showing a condition (473 of 4,984).',
    )
    expect(overallFrequencyText('oct', 'likely', outcomes)).toBe(
      'In our test scans, a Likely result came up for about 77 in 100 of those graded as showing a condition (3,856 of 4,984) and for about 9 in 100 of those graded as showing no condition (244 of 2,724).',
    )
    for (const b of ['low', 'possible', 'likely'] as const) expect(overallFrequencyText('fundus', b, null)).toBeNull()
  })

  it("quotes each borderline condition's own numbers, never the pooled ones", () => {
    expect(outcomes?.byCondition.disc_edema).toEqual({ noCondition: { n: 2724, lowWithBorderline: 33 }, condition: { n: 170, lowWithBorderline: 14 } })
    // Malformed entries are left out.
    expect(outcomes?.byCondition.broken).toBeUndefined()
    // More common with the condition: says so, and that it should be checked.
    expect(borderlineConditionText('fundus', { key: 'disc_edema', name: 'Optic disc edema', experimental: false }, outcomes)).toBe(
      'Optic disc edema: in our test photos, a Low result with this borderline finding was more common in photos graded as showing this condition (about 8 in 100, 14 of 170) than in photos graded as showing no condition (about 1 in 100, 33 of 2,724), so it should be checked.',
    )
    // More common without any condition: still not ruled out.
    expect(borderlineConditionText('fundus', { key: 'cataract', name: 'Cataract', experimental: false }, outcomes)).toBe(
      'Cataract: in our test photos, a Low result with this borderline finding came up in photos graded as showing no condition (about 22 in 100, 599 of 2,724), but also in photos graded as showing this condition (about 9 in 100, 16 of 184), so it does not rule the condition out.',
    )
    expect(borderlineConditionText('oct', { key: 'drusen', name: 'Drusen', experimental: false }, outcomes)).toBe(
      'Drusen: in our test scans, a Low result with this borderline finding came up in scans graded as showing no condition (about 16 in 100, 48 of 297) and in none of the 335 graded as showing this condition, but that does not rule the condition out.',
    )
    expect(borderlineConditionText('oct', { key: 'cnv', name: 'CNV', experimental: false }, outcomes)).toBe(
      'CNV: in our test scans, a Low result with this borderline finding did not come up, so there are no numbers for it.',
    )
    // About as common either way (15.7 against 15.3 percent): never "more common", never "should be checked" from the numbers.
    expect(borderlineConditionText('fundus', { key: 'myopia', name: 'Myopia', experimental: false }, outcomes)).toBe(
      'Myopia: in our test photos, a Low result with this borderline finding came up about as often in photos graded as showing this condition (about 16 in 100, 113 of 720) as in photos graded as showing no condition (about 15 in 100, 416 of 2,724), so it cannot tell the two apart and does not rule the condition out.',
    )
    expect(borderlineConditionText('fundus', { key: 'glaucoma', name: 'Glaucoma', experimental: false }, outcomes)).toBeNull()
    expect(borderlineConditionText('fundus', { key: 'disc_edema', name: 'Optic disc edema', experimental: false }, null)).toBeNull()
  })

  it('calls a borderline finding more common with the condition only when it clearly was', () => {
    const b = (k0: number, n0: number, k1: number, n1: number) =>
      compareBorderline({ noCondition: { n: n0, lowWithBorderline: k0 }, condition: { n: n1, lowWithBorderline: k1 } })
    expect(b(33, 2724, 14, 170)).toBe('more')
    expect(b(84, 2724, 25, 529)).toBe('more')
    expect(b(0, 297, 1, 9)).toBe('more')
    // 15.7 against 15.3 percent, and slightly less common with the condition: about as common.
    expect(b(416, 2724, 113, 720)).toBe('similar')
    expect(b(100, 1000, 90, 1000)).toBe('similar')
    expect(b(599, 2724, 16, 184)).toBe('less')
    expect(b(48, 297, 0, 335)).toBe('less')
    expect(b(0, 297, 0, 340)).toBe('none')
  })

  it('explains borderline findings on a Low result, with the numbers of each condition when the manifest has them', () => {
    const s = summarizeResult({ tasks: [task('abnormal', 0.1), task('disc_edema', 0.4, false, 'Optic disc edema'), task('cataract', 0.5, false, 'Cataract')] })
    expect(s.overallBand).toBe('low')
    const note = borderlineNote('fundus', s, outcomes)
    expect(note?.heading).toBe('Borderline findings')
    expect(note?.names).toBe('Cataract and Optic disc edema')
    expect(note?.body).toMatch(/^They reached their own Possible cut-offs but not their Likely cut-offs, so the overall result stays Low\. Cataract: in our test photos, /)
    expect(note?.body).toContain('Optic disc edema: in our test photos, a Low result with this borderline finding was more common in photos graded as showing this condition')
    expect(note?.body).toMatch(/The next step below says when to have them checked\.$/)
    // Never the pooled "common in eyes without any condition", never "routine" for these findings.
    expect(note?.body).not.toMatch(/common in eyes without any condition|routine|1,306/)
    // A condition without its own numbers: a general sentence instead, no number for it.
    const glaucoma = summarizeResult({ tasks: [task('abnormal', 0.1), task('glaucoma', 0.4, true, 'Glaucoma (suspect)')] })
    expect(borderlineNote('fundus', glaucoma, outcomes)?.body).toBe(
      "It reached its own Possible cut-off but not its Likely cut-off, so the overall result stays Low. Each condition's Possible cut-off is set low enough to catch most cases, so borderline findings come up in eyes without any condition, but also in eyes that have the condition. The next step below says when to have it checked.",
    )
    // Without manifest numbers: no number at all.
    const plain = borderlineNote('fundus', s, null)
    expect(plain?.body).not.toMatch(/\d/)
    expect(plain?.body).toMatch(/come up in eyes without any condition, but also in eyes that have the condition/)
    // One finding; on a Possible result it does not say "stays Low". Without the next step: only a pointer to it.
    const one = summarizeResult({ tasks: [task('abnormal', 0.5), task('dr', 0.4)] })
    expect(borderlineNote('fundus', one, outcomes)).toEqual({
      heading: 'Borderline finding',
      names: 'dr',
      body: 'It reached its own Possible cut-off but not its Likely cut-off. On its own, a borderline finding does not change the overall result. The next step below says when to have it checked.',
    })
    // A borderline finding whose guide urgency is routine on a Possible result: the eye exam of the band advice.
    const routine = summarizeResult({ tasks: [task('abnormal', 0.5), task('cataract', 0.4)] })
    expect(borderlineNote('fundus', routine, outcomes, nextStepFor('fundus', routine))?.body).toBe(
      'It reached its own Possible cut-off but not its Likely cut-off. On its own, a borderline finding does not change the overall result. Mention it at your eye exam.',
    )
    expect(borderlineNote('fundus', summarizeResult({ tasks: [task('abnormal', 0.1), task('dr', 0.1)] }), outcomes)).toBeNull()
  })

  it('says which Likely condition raised the overall result', () => {
    const s = summarizeResult({ tasks: [task('abnormal', 0.5), task('glaucoma', 0.8, true, 'Glaucoma (suspect)')] })
    expect(raisedByText(s)).toBe(
      'On its own this summary score is Possible. The overall result is Likely because Glaucoma (suspect, experimental) reached its own Likely cut-off.',
    )
    const two = summarizeResult({ tasks: [task('abnormal', 0.1), task('dr', 0.8), task('rvo', 0.9, true)] })
    expect(raisedByText(two)).toBe(
      'On its own this summary score is Low. The overall result is Likely because dr and rvo (experimental) reached their own Likely cut-offs.',
    )
    expect(raisedByText(summarizeResult({ tasks: [task('abnormal', 0.9), task('dr', 0.8)] }))).toBeNull()
    expect(raisedByText(summarizeResult({ tasks: [task('abnormal', 0.1), task('dr', 0.5)] }))).toBeNull()
  })

  it('fits the image limit to the band of the row', () => {
    const dr =
      'A single photo can miss changes in the periphery. The AI often misses mild diabetic retinopathy, so a Low result does not rule it out: keep up your screening.'
    expect(imageLimitFor(dr, 'low')).toBe(dr)
    expect(imageLimitFor(dr, 'possible')).toBe('A single photo can miss changes in the periphery.')
    expect(imageLimitFor(dr, 'likely')).toBe('A single photo can miss changes in the periphery.')
    expect(imageLimitFor('Many detachments start in the far periphery. A Low result never rules out a detachment.', 'likely')).toBe(
      'Many detachments start in the far periphery.',
    )
    expect(imageLimitFor('A Low result does not rule it out.', 'possible')).toBeNull()
    expect(imageLimitFor(undefined, 'likely')).toBeNull()
    expect(imageLimitFor('', 'possible')).toBeNull()
  })

  it('renders the Low card with its borderline findings, the numbers and the children line', async () => {
    const Summary = (await import(/* @vite-ignore */ '../src/features/analyzer/ResultSummary.tsx' as string)).ResultSummary as FunctionComponent<Record<string, unknown>>
    const { MemoryRouter } = await import('react-router-dom')
    const s = summarizeResult({ tasks: [task('abnormal', 0.1), task('disc_edema', 0.4, false, 'Optic disc edema'), task('dr', 0.05)] })
    const render = (props: Record<string, unknown>) =>
      renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Summary, { summary: s, step: nextStepFor('fundus', s), kind: 'fundus', ...props })))
        .replace(/<!-- -->/g, '')
        .replace(/&#x27;/g, "'")
    const html = render({ overall: outcomes })
    expect(html).toContain('data-band="low"')
    expect(html).toMatch(/data-testid="borderline-names"[^>]*>Optic disc edema</)
    expect(html).toContain('more common in photos graded as showing this condition (about 8 in 100, 14 of 170)')
    expect(html).toContain('data-testid="overall-how-often"')
    expect(html).toContain('href="/models#fundus-overall"')
    expect(html).toContain(CHILDREN_LINE)
    expect(html).toMatch(/Most notable finding:<\/span> Optic disc edema, 40% \(Possible, borderline\)/)
    // No manifest numbers: no "how often" line and no number in the borderline text.
    const bare = render({ overall: null })
    expect(bare).not.toContain('data-testid="overall-how-often"')
    expect(bare).not.toContain('14 of 170')
    expect(bare).toContain('data-testid="borderline-findings"')
    expect(bare).toContain(CHILDREN_LINE)
    expect(html).not.toMatch(/[\u2013\u2014]|\bNaN\b|\bundefined\b/)
  })

  it('never reads softer at the top of a Low result than its next step: names the finding, the next step and its time frame', () => {
    // Low, with a borderline optic disc swelling (urgent): the top says it needs attention.
    const s = summarizeResult({ tasks: [task('abnormal', 0.1), task('disc_edema', 0.4, false, 'Optic disc edema'), task('cataract', 0.35, false, 'Cataract')] })
    expect(s.overallBand).toBe('low')
    const step = nextStepFor('fundus', s)
    const msg = overallMessageFor(s, step)
    expect(msg.title).toBe(LOW_ATTENTION_TITLE)
    expect(msg.title).not.toBe(OVERALL_MESSAGE.low.title)
    expect(msg.attention).toEqual({
      key: 'disc_edema',
      finding: 'Optic disc edema, 40% (Possible, borderline finding)',
      borderline: true,
      nextStep: 'See a doctor today or tomorrow',
      when: 'by a doctor today or tomorrow',
      level: 'urgent',
    })
    // Title and time frame come from the next step itself, so they cannot differ.
    expect(msg.attention?.nextStep).toBe(step.title)
    expect(msg.attention?.when).toBe(step.when)
    expect(msg.body).toContain(`have it checked ${step.when}.`)
    expect(msg.body).toContain('A Low overall result does not rule out eye disease')
    // A borderline finding is uncertain, and the top says so.
    expect(msg.title).toBe('Overall result Low, but one borderline finding needs attention')
    expect(msg.body).toContain(BORDERLINE_UNCERTAIN)
    expect(msg.body).not.toMatch(/No strong signs/)
    // Every level above routine: the top carries the next step's title and time frame.
    const cases: Array<[TaskResult, string, string]> = [
      [task('retinal_detachment', 0.6, true, 'Retinal detachment'), 'Seek emergency eye care today', 'as an emergency today'],
      [task('rvo', 0.4, true, 'Retinal vein occlusion'), 'See an eye care professional within days', 'by an eye care professional within days'],
      [task('glaucoma', 0.4, true, 'Glaucoma (suspect)'), 'Get checked within a few weeks', 'by an eye care professional within a few weeks'],
    ]
    for (const [t, title, when] of cases) {
      const one = summarizeResult({ tasks: [task('abnormal', 0.1), t] })
      const st = nextStepFor('fundus', one)
      const m = overallMessageFor(one, st)
      expect(st.title).toBe(title)
      expect(m.attention).toMatchObject({ nextStep: title, when, level: st.level })
      // Experimental conditions keep their label, as on the cards.
      expect(m.attention?.finding).toContain(`${nameWithExperimental(t.name, true)}, `)
    }
    expect(overallMessageFor(summarizeResult({ tasks: [task('abnormal', 0.1), task('glaucoma', 0.4, true, 'Glaucoma (suspect)')] }), nextStepFor('fundus', summarizeResult({ tasks: [task('abnormal', 0.1), task('glaucoma', 0.4, true, 'Glaucoma (suspect)')] }))).attention?.finding).toBe(
      'Glaucoma (suspect, experimental), 40% (Possible, borderline finding)',
    )
    // A borderline finding that needs no quicker check, or none: the Low message stays (the next step is routine).
    for (const tasks of [[task('abnormal', 0.1), task('cataract', 0.4)], [task('abnormal', 0.1), task('dr', 0.1)]]) {
      const low = summarizeResult({ tasks })
      const st = nextStepFor('fundus', low)
      expect(st.level).toBe('routine')
      expect(overallMessageFor(low, st)).toEqual({ ...OVERALL_MESSAGE.low, attention: null })
    }
    // Possible and Likely without a finding that needs more than the band advice keep their own messages.
    for (const [abn, b] of [[0.5, 'possible'], [0.9, 'likely']] as const) {
      const other = summarizeResult({ tasks: [task('abnormal', abn), task('cataract', 0.4)] })
      expect(overallMessageFor(other, nextStepFor('fundus', other))).toEqual({ ...OVERALL_MESSAGE[b], attention: null })
    }
    const likelyDr = summarizeResult({ tasks: [task('abnormal', 0.9), task('dr', 0.9)] })
    expect(overallMessageFor(likelyDr, nextStepFor('fundus', likelyDr))).toEqual({ ...OVERALL_MESSAGE.likely, attention: null })
  })

  it('never reads softer at the top of a Possible or Likely result than its next step', () => {
    // Possible, with a borderline optic disc swelling (urgent): never just "an eye examination is the way to find out".
    const possible = summarizeResult({ tasks: [task('abnormal', 0.5), task('disc_edema', 0.4, false, 'Optic disc edema')] })
    expect(possible.overallBand).toBe('possible')
    const pStep = nextStepFor('fundus', possible)
    const p = overallMessageFor(possible, pStep)
    expect(p.title).toBe(ATTENTION_TITLE.possible)
    expect(p.title).not.toBe(OVERALL_MESSAGE.possible.title)
    expect(p.attention).toEqual({
      key: 'disc_edema',
      finding: 'Optic disc edema, 40% (Possible, borderline finding)',
      borderline: true,
      nextStep: 'See a doctor today or tomorrow',
      when: 'by a doctor today or tomorrow',
      level: 'urgent',
    })
    expect(p.body).toContain('have it checked by a doctor today or tomorrow.')
    expect(p.body).toContain(BORDERLINE_UNCERTAIN)
    expect(p.body).toMatch(/^The overall result is Possible, the uncertain zone between Low and Likely/)
    // Likely, with a Likely optic disc swelling: never "checked ... soon" above "today or tomorrow".
    const likely = summarizeResult({ tasks: [task('abnormal', 0.9), task('disc_edema', 0.9, false, 'Optic disc edema')] })
    const lStep = nextStepFor('fundus', likely)
    const l = overallMessageFor(likely, lStep)
    expect(l.title).toBe(OVERALL_MESSAGE.likely.title)
    expect(l.attention).toMatchObject({ finding: 'Optic disc edema, 90% (Likely)', borderline: false, nextStep: lStep.title, when: lStep.when, level: 'urgent' })
    expect(l.body).toContain('have it checked by a doctor today or tomorrow.')
    expect(l.body).not.toMatch(/\bsoon\b/)
    expect(l.body).not.toContain(BORDERLINE_UNCERTAIN)
    // Likely, with a borderline optic disc swelling next to another Likely condition: the borderline one is named as such.
    const mixed = summarizeResult({ tasks: [task('abnormal', 0.9), task('dr', 0.9, false, 'Diabetic retinopathy'), task('disc_edema', 0.4, false, 'Optic disc edema')] })
    const m = overallMessageFor(mixed, nextStepFor('fundus', mixed))
    expect(m.attention).toMatchObject({ key: 'disc_edema', finding: 'Optic disc edema, 40% (Possible, borderline finding)', borderline: true, level: 'urgent' })
    expect(m.body).toContain(BORDERLINE_UNCERTAIN)
    // An emergency on a Likely result: the same words as the next step.
    const rd = summarizeResult({ tasks: [task('abnormal', 0.9), task('retinal_detachment', 0.9, true, 'Retinal detachment')] })
    const rdStep = nextStepFor('fundus', rd)
    const r = overallMessageFor(rd, rdStep)
    expect(rdStep.title).toBe('Seek emergency eye care today')
    expect(r.attention).toMatchObject({ finding: 'Retinal detachment (experimental), 90% (Likely)', nextStep: 'Seek emergency eye care today', when: 'as an emergency today' })
    expect(r.body).toContain('have it checked as an emergency today.')
    // A Possible result with a condition that needs a check within weeks: that time frame, at the top.
    const dr = summarizeResult({ tasks: [task('abnormal', 0.5), task('dr', 0.4, false, 'Diabetic retinopathy')] })
    const drMsg = overallMessageFor(dr, nextStepFor('fundus', dr))
    expect(drMsg.attention).toMatchObject({ level: 'soon', nextStep: 'Get checked within a few weeks' })
    expect(drMsg.body).toContain('have it checked by an eye care professional within a few weeks.')
    for (const x of [p, l, m, r, drMsg]) expect(`${x.title} ${x.body}`).not.toMatch(/[\u2013\u2014]|\bNaN\b|\bundefined\b/)
  })

  it('gives the borderline note of a Possible or Likely result the time frame of the next step', () => {
    // Possible, the borderline finding set the next step: its time frame, never "Mention it at your eye exam".
    const possible = summarizeResult({ tasks: [task('abnormal', 0.5), task('disc_edema', 0.4, false, 'Optic disc edema')] })
    expect(borderlineNote('fundus', possible, outcomes, nextStepFor('fundus', possible))?.body).toBe(
      'It reached its own Possible cut-off but not its Likely cut-off. On its own, a borderline finding does not change the overall result, but it keeps its own advice. Have it checked by a doctor today or tomorrow: the next step below has the details.',
    )
    // Several: the one that set the next step is named, the others go to that visit.
    const two = summarizeResult({ tasks: [task('abnormal', 0.5), task('disc_edema', 0.4, false, 'Optic disc edema'), task('cataract', 0.35, false, 'Cataract')] })
    expect(borderlineNote('fundus', two, outcomes, nextStepFor('fundus', two))?.body).toBe(
      'They reached their own Possible cut-offs but not their Likely cut-offs. On their own, a borderline finding does not change the overall result, but Optic disc edema keeps its own advice. Have it checked by a doctor today or tomorrow: the next step below has the details. Mention the other borderline finding (Cataract) at that visit.',
    )
    // Likely, another (Likely) condition set the next step: the borderline finding goes to that visit.
    const likely = summarizeResult({ tasks: [task('abnormal', 0.9), task('disc_edema', 0.9, false, 'Optic disc edema'), task('cataract', 0.4, false, 'Cataract')] })
    expect(borderlineNote('fundus', likely, outcomes, nextStepFor('fundus', likely))?.body).toBe(
      'It reached its own Possible cut-off but not its Likely cut-off. On its own, a borderline finding does not change the overall result. Mention it at the visit the next step below asks for.',
    )
  })

  it('renders the attention message instead of the green Low message, keeping the Low band and the experimental labels', async () => {
    const Summary = (await import(/* @vite-ignore */ '../src/features/analyzer/ResultSummary.tsx' as string)).ResultSummary as FunctionComponent<Record<string, unknown>>
    const { MemoryRouter } = await import('react-router-dom')
    const render = (s: ReturnType<typeof summarizeResult>) =>
      renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Summary, { summary: s, step: nextStepFor('fundus', s), kind: 'fundus', overall: outcomes })))
        .replace(/<!-- -->/g, '')
        .replace(/&#x27;/g, "'")
    const s = summarizeResult({ tasks: [task('abnormal', 0.1, true, 'Any abnormality'), task('disc_edema', 0.4, false, 'Optic disc edema'), task('dr', 0.05)] })
    const html = render(s)
    // The overall band stays Low.
    expect(html).toContain('data-band="low"')
    expect(html).toMatch(/data-testid="overall-band"><span[^>]*>Low<\/span>/)
    expect(html).toContain('data-attention="urgent"')
    // Never the reassuring green style or title at the top.
    const top = /<section[^>]*data-testid="result-summary"[^>]*>/.exec(html)?.[0] ?? ''
    expect(top).not.toMatch(/risk-low/)
    expect(top).toMatch(/bg-risk-possible-bg/)
    expect(/data-testid="overall-band">([\s\S]*?)<\/span><\/span>/.exec(html)?.[1]).not.toMatch(/risk-low/)
    expect(html).not.toContain(OVERALL_MESSAGE.low.title)
    expect(html).toContain(`>${LOW_ATTENTION_TITLE}<`)
    // The finding, the next step title and its time frame, right there.
    expect(html).toMatch(/data-testid="attention-finding">Optic disc edema, 40% \(Possible, borderline finding\)</)
    expect(html).toMatch(/data-testid="attention-next-step">See a doctor today or tomorrow</)
    expect(html).toContain('have it checked by a doctor today or tomorrow.')
    // The borderline note gives the same time frame.
    expect(html).toContain('so it should be checked by a doctor today or tomorrow.')
    // The experimental summary score keeps its label.
    expect(html).toContain('data-testid="abnormal-experimental"')
    // An experimental borderline finding is named with its label.
    const glaucoma = render(summarizeResult({ tasks: [task('abnormal', 0.1), task('glaucoma', 0.4, true, 'Glaucoma (suspect)')] }))
    expect(glaucoma).toMatch(/data-testid="attention-finding">Glaucoma \(suspect, experimental\), 40% \(Possible, borderline finding\)</)
    expect(glaucoma).toMatch(/data-testid="attention-next-step">Get checked within a few weeks</)
    // Routine borderline finding: the green Low message stays.
    const routine = render(summarizeResult({ tasks: [task('abnormal', 0.1), task('cataract', 0.4, false, 'Cataract')] }))
    expect(routine).toContain(OVERALL_MESSAGE.low.title)
    expect(routine).toContain('data-attention=""')
    expect(routine).not.toContain('data-testid="overall-attention"')
    expect(/<section[^>]*data-testid="result-summary"[^>]*>/.exec(routine)?.[0]).toMatch(/bg-risk-low-bg/)
    for (const h of [html, glaucoma, routine]) expect(h).not.toMatch(/[\u2013\u2014]|\bNaN\b|\bundefined\b/)
  })

  it('renders the attention message on Possible and Likely cards in their own colours', async () => {
    const Summary = (await import(/* @vite-ignore */ '../src/features/analyzer/ResultSummary.tsx' as string)).ResultSummary as FunctionComponent<Record<string, unknown>>
    const { MemoryRouter } = await import('react-router-dom')
    const render = (s: ReturnType<typeof summarizeResult>) =>
      renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Summary, { summary: s, step: nextStepFor('fundus', s), kind: 'fundus', overall: outcomes })))
        .replace(/<!-- -->/g, '')
        .replace(/&#x27;/g, "'")
    const top = (h: string) => /<section[^>]*data-testid="result-summary"[^>]*>/.exec(h)?.[0] ?? ''
    const possible = render(summarizeResult({ tasks: [task('abnormal', 0.5), task('disc_edema', 0.4, false, 'Optic disc edema')] }))
    expect(possible).toContain('data-band="possible"')
    expect(possible).toContain('data-attention="urgent"')
    expect(top(possible)).toMatch(/bg-risk-possible-bg/)
    expect(possible).toContain(`>${ATTENTION_TITLE.possible}<`)
    expect(possible).not.toContain(OVERALL_MESSAGE.possible.title)
    expect(possible).toMatch(/data-testid="attention-finding">Optic disc edema, 40% \(Possible, borderline finding\)</)
    expect(possible).toMatch(/data-testid="attention-next-step">See a doctor today or tomorrow</)
    expect(possible).toContain('Have it checked by a doctor today or tomorrow: the next step below has the details.')
    expect(possible).not.toContain('Mention it at your eye exam.')
    // The Possible badge keeps its colour and icon (only a Low badge is made plain).
    expect(/data-testid="overall-band">([\s\S]*?)<\/span><\/span>/.exec(possible)?.[1]).toMatch(/risk-possible[\s\S]*<svg/)
    const likely = render(summarizeResult({ tasks: [task('abnormal', 0.9), task('disc_edema', 0.9, false, 'Optic disc edema')] }))
    expect(likely).toContain('data-band="likely"')
    expect(likely).toContain('data-attention="urgent"')
    expect(top(likely)).toMatch(/bg-risk-likely-bg/)
    expect(likely).toContain(`>${OVERALL_MESSAGE.likely.title}<`)
    expect(likely).toMatch(/class="[^"]*border-risk-likely[^"]*"[^>]*data-testid="overall-attention"/)
    expect(/data-testid="overall-band">([\s\S]*?)<\/span><\/span>/.exec(likely)?.[1]).toMatch(/risk-likely[\s\S]*<svg/)
    expect(likely).toContain('have it checked by a doctor today or tomorrow.')
    expect(likely).not.toContain(OVERALL_MESSAGE.likely.body)
    for (const h of [possible, likely]) expect(h).not.toMatch(/[\u2013\u2014]|\bNaN\b|\bundefined\b/)
  })

  it('announces the same message to screen readers', () => {
    const s = summarizeResult({ tasks: [task('abnormal', 0.1), task('disc_edema', 0.4, false, 'Optic disc edema')] })
    const text = resultAnnouncement('eye.jpg', s, nextStepFor('fundus', s))
    expect(text).toBe(
      'Analysis complete for "eye.jpg": overall result Low, but one borderline finding needs attention: Optic disc edema, 40% (Possible, borderline finding); next step: See a doctor today or tomorrow, have it checked by a doctor today or tomorrow; any abnormality 10%.',
    )
    // Possible and Likely: the same, whenever a finding makes the next step more urgent than the band advice.
    const possible = summarizeResult({ tasks: [task('abnormal', 0.5), task('disc_edema', 0.4, false, 'Optic disc edema')] })
    expect(resultAnnouncement('eye.jpg', possible, nextStepFor('fundus', possible))).toBe(
      'Analysis complete for "eye.jpg": overall result Possible, but one borderline finding needs attention: Optic disc edema, 40% (Possible, borderline finding); next step: See a doctor today or tomorrow, have it checked by a doctor today or tomorrow; any abnormality 50%.',
    )
    const likelyDisc = summarizeResult({ tasks: [task('abnormal', 0.9), task('disc_edema', 0.9, false, 'Optic disc edema')] })
    expect(resultAnnouncement('eye.jpg', likelyDisc, nextStepFor('fundus', likelyDisc))).toBe(
      'Analysis complete for "eye.jpg": overall result Likely, and one finding needs attention: Optic disc edema, 90% (Likely); next step: See a doctor today or tomorrow, have it checked by a doctor today or tomorrow; any abnormality 90%.',
    )
    const plain = summarizeResult({ tasks: [task('abnormal', 0.1), task('cataract', 0.4, false, 'Cataract')] })
    expect(resultAnnouncement('eye.jpg', plain, nextStepFor('fundus', plain))).toBe(
      'Analysis complete for "eye.jpg": overall result Low; any abnormality 10%; most notable finding Cataract, 40% (Possible, borderline).',
    )
    const likely = summarizeResult({ tasks: [task('abnormal', 0.9), task('dr', 0.8, false, 'Diabetic retinopathy')] })
    expect(resultAnnouncement('a.png', likely, nextStepFor('fundus', likely))).toMatch(/^Analysis complete for "a.png": overall result Likely; /)
  })

  it('gives the borderline note the time frame of the next step', () => {
    // Above routine: the same time frame as the top of the card and the next step.
    const disc = summarizeResult({ tasks: [task('abnormal', 0.1), task('disc_edema', 0.4, false, 'Optic disc edema')] })
    const step = nextStepFor('fundus', disc)
    const note = borderlineNote('fundus', disc, outcomes, step)
    expect(note?.body).toContain('than in photos graded as showing no condition (about 1 in 100, 33 of 2,724), so it should be checked by a doctor today or tomorrow.')
    expect(note?.body).toMatch(/ The next step below has the details\.$/)
    // Routine: "at your next routine eye exam", never a bare "should be checked".
    const more = overallOutcomes({ overall: { ...spec.overall, borderline_by_condition: { myopia: { no_condition: { n: 2724, low_with_borderline: 84 }, condition: { n: 529, low_with_borderline: 25 } } } } } as never)
    const myopia = summarizeResult({ tasks: [task('abnormal', 0.1), task('myopia', 0.4, false, 'Pathologic myopia')] })
    const routine = nextStepFor('fundus', myopia)
    expect(routine.level).toBe('routine')
    expect(routine.when).toBe('at your next routine eye exam')
    expect(routine.body).toContain('Mention the borderline finding (Pathologic myopia) at your next routine eye exam.')
    const myNote = borderlineNote('fundus', myopia, more, routine)?.body ?? ''
    expect(myNote).toContain('so it should be checked at your next routine eye exam.')
    expect(myNote).not.toMatch(/should be checked\./)
    // Findings whose sentence does not say when: the time frame comes once, at the end.
    const mixed = summarizeResult({ tasks: [task('abnormal', 0.1), task('disc_edema', 0.4, false, 'Optic disc edema'), task('cataract', 0.5, false, 'Cataract')] })
    const mixedStep = nextStepFor('fundus', mixed)
    expect(borderlineNote('fundus', mixed, outcomes, mixedStep)?.body).toMatch(/ Have them checked by a doctor today or tomorrow: the next step below has the details\.$/)
    // Without a time frame (older callers): only a pointer to the next step.
    expect(borderlineNote('fundus', disc, outcomes)?.body).toMatch(/so it should be checked\. The next step below says when to have it checked\.$/)
  })
})
