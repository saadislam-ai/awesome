/**
 * Model card: the readers and plain-language wording for the new manifest
 * schema (per-dataset results, bands, test calibration, validation cut-offs,
 * dataset notes), their tolerance of the old stub schema and of malformed
 * values, and the rendered Models page, result card metrics line and
 * percentage note (never "NaN" or "undefined", deep links per condition).
 * By Dr. Saad Islam
 */
import { readFileSync } from 'node:fs'
import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  compareBorderline,
  accuracyStatus,
  bandOutcomeSentence,
  calibrationSentence,
  calibratedShare,
  calibrationVerdict,
  calibrationWords,
  datasetForSource,
  datasetNote,
  experimentalReasons,
  experimentalReasonText,
  headlineSeveritySplit,
  modelDatasetNotes,
  notesFor,
  reasonQuotesDatasetSensitivity,
  sensitivityCount,
  formatAucRange,
  formatPercentRange,
  joinList,
  modelsAnchor,
  modelsHref,
  oneClassNote,
  severityCaveat,
  severitySentence,
  severitySplits,
  sharePercent,
  specificityFloorConditions,
  taskAccuracy,
  testImagesSentence,
} from '../src/components/content/modelCard.ts'
import type { ModelResult, TaskResult } from '../src/lib/inference-protocol.ts'
import { formatMetric, validateManifest, type Manifest, type TaskSpec } from '../src/lib/manifest.ts'
import { band } from '../src/lib/math.ts'
import { summarizeResult, type ResultSummary } from '../src/lib/results.ts'
import { nextStepFor, type NextStep } from '../src/features/analyzer/advice.ts'

const stub = validateManifest(JSON.parse(readFileSync('tests/fixtures/manifest-stub.json', 'utf8')))
const full = validateManifest(JSON.parse(readFileSync('tests/fixtures/manifest-new-schema.json', 'utf8')))

function task(m: Manifest, kind: 'fundus' | 'oct', key: string): TaskSpec {
  const t = m.models[kind].tasks.find((x) => x.key === key)
  if (!t) throw new Error(`no task ${kind}.${key}`)
  return t
}

/** Components are imported at run time (the tests' tsconfig has no JSX setting). */
async function load<T>(path: string, name: string): Promise<T> {
  return ((await import(/* @vite-ignore */ path)) as Record<string, T>)[name]
}

/** Visible text of server-rendered markup (tags dropped, entities decoded, spaces folded). */
function text(html: string): string {
  return html
    .replace(/<!-- -->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;| /g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/ ([,.;:)])/g, '$1')
    .trim()
}

describe('calibration wording', () => {
  it('reads the intercept: about right within 0.5, somewhat beyond, much from 1 on', () => {
    expect(calibrationVerdict(-2.32)).toBe('much-too-high')
    expect(calibrationVerdict(-1.46)).toBe('much-too-high')
    expect(calibrationVerdict(-1)).toBe('much-too-high')
    expect(calibrationVerdict(-0.99)).toBe('too-high')
    expect(calibrationVerdict(-0.51)).toBe('too-high')
    expect(calibrationVerdict(-0.5)).toBe('about-right')
    expect(calibrationVerdict(0)).toBe('about-right')
    expect(calibrationVerdict(0.5)).toBe('about-right')
    expect(calibrationVerdict(0.6)).toBe('too-low')
    expect(calibrationVerdict(1)).toBe('much-too-low')
    expect(calibrationVerdict(2.66)).toBe('much-too-low')
    expect(calibrationVerdict(null)).toBeNull()
    expect(calibrationVerdict(undefined)).toBeNull()
    expect(calibrationVerdict(Number.NaN)).toBeNull()
  })

  it('says it in plain words, for all test images or one dataset', () => {
    expect(calibrationSentence({ intercept: -1.46 })).toBe('On test images the percentages were much too high.')
    expect(calibrationSentence({ intercept: -0.7 })).toBe('On test images the percentages were somewhat too high.')
    expect(calibrationSentence({ intercept: 2.66 }, 'OCTDL images')).toBe('On OCTDL images the percentages were much too low.')
    expect(calibrationSentence({ intercept: 0.21 })).toBe('On test images the percentages were about right.')
    expect(calibrationSentence({ intercept: null })).toBeNull()
    expect(calibrationSentence(null)).toBeNull()
    expect(calibrationWords({ intercept: -0.7 })).toBe('somewhat too high')
    expect(calibrationWords({ intercept: 0.5959 })).toBe('somewhat too low')
  })

  it('illustrates the limits with a shown 10 percent', () => {
    expect(Math.round(100 * calibratedShare(0.1, -1))).toBe(4)
    expect(Math.round(100 * calibratedShare(0.1, 1))).toBe(23)
    expect(Math.round(100 * calibratedShare(0.1, 2.66))).toBe(61)
    expect(calibratedShare(0.1, 0)).toBeCloseTo(0.1, 12)
  })
})

describe('band outcome sentence', () => {
  it('states how many test images in a band had the condition', () => {
    expect(bandOutcomeSentence({ band: 'likely', n: 382, nPos: 334 })).toBe('Of 382 test images shown as Likely, 334 (87%) had the condition.')
    expect(bandOutcomeSentence({ band: 'low', n: 1019, nPos: 10 })).toBe('Of 1,019 test images shown as Low, 10 (1%) had the condition.')
    expect(bandOutcomeSentence({ band: 'low', n: 825, nPos: 4 })).toBe('Of 825 test images shown as Low, 4 (<1%) had the condition.')
    expect(bandOutcomeSentence({ band: 'low', n: 283, nPos: 0 })).toBe('Of 283 test images shown as Low, none had the condition.')
    expect(bandOutcomeSentence({ band: 'likely', n: 9, nPos: 9 })).toBe('Of 9 test images shown as Likely, all 9 had the condition.')
    expect(bandOutcomeSentence({ band: 'possible', n: 1, nPos: 1 })).toBe('The 1 test image shown as Possible had the condition.')
    expect(bandOutcomeSentence({ band: 'possible', n: 1, nPos: 0 })).toBe('The 1 test image shown as Possible did not have the condition.')
    expect(bandOutcomeSentence({ band: 'possible', n: 0, nPos: 0 })).toBe('No test images were shown as Possible.')
  })

  it('never rounds a share to all or none when it is not', () => {
    expect(sharePercent(1018, 1022)).toBe('>99%')
    expect(sharePercent(1, 500)).toBe('<1%')
    expect(sharePercent(0, 5)).toBe('0%')
    expect(sharePercent(5, 5)).toBe('100%')
    expect(sharePercent(1, 0)).toBeNull()
  })
})

describe('small formatters', () => {
  it('joins lists, ranges and anchors', () => {
    expect(joinList([])).toBe('')
    expect(joinList(['OCTDL'])).toBe('OCTDL')
    expect(joinList(['A', 'B', 'C'])).toBe('A, B and C')
    expect(formatPercentRange([0.9701, 0.9954])).toBe('97.0% to 99.5%')
    expect(formatPercentRange(null)).toBeNull()
    expect(formatPercentRange([0.1] as unknown as [number, number])).toBeNull()
    expect(formatAucRange([0.9916, 0.9987])).toBe('0.992 to 0.999')
    expect(formatAucRange([Number.NaN, 1])).toBeNull()
    expect(modelsAnchor('oct', 'rvo')).toBe('oct-rvo')
    expect(modelsAnchor('fundus', 'disc_edema')).toBe('fundus-disc-edema')
    expect(modelsHref('fundus', 'dr')).toBe('/models#fundus-dr')
  })

  it('splits the experimental reason into readable reasons, in the site\'s words', () => {
    expect(experimentalReasons(task(full, 'oct', 'rvo'))).toEqual([
      'Only 65 training images with the condition',
      'Trained on a single data source',
      'Only 16 test images with the condition',
    ])
    expect(experimentalReasons(task(full, 'oct', 'dme'))).toEqual(['Misses more cases on OCTDL images (sensitivity 77 percent)'])
    expect(experimentalReasons(task(full, 'oct', 'cnv'))).toEqual([])
    expect(experimentalReasons(task(stub, 'oct', 'cnv'))).toEqual([])
    expect(experimentalReasonText(task(full, 'oct', 'vid'))).toBe(
      'Only 44 training images with the condition; trained on a single data source; only 9 test images with the condition',
    )
    expect(experimentalReasonText(task(full, 'oct', 'cnv'))).toBeNull()
    const one = { ...task(full, 'oct', 'vid'), experimental_reason: 'only 1 positive test images; lower accuracy on RFMiD images' } as TaskSpec
    expect(experimentalReasonText(one)).toBe('Only 1 test image with the condition; lower accuracy on RFMiD images')
    expect(reasonQuotesDatasetSensitivity(task(full, 'oct', 'dme'))).toBe(true)
    expect(reasonQuotesDatasetSensitivity(task(full, 'oct', 'vid'))).toBe(false)
    expect(reasonQuotesDatasetSensitivity(task(stub, 'oct', 'dme'))).toBe(false)
  })

  it('counts the sensitivity in test images', () => {
    expect(sensitivityCount(task(full, 'oct', 'dme'))).toEqual({ found: 279, withCondition: 289 })
    expect(sensitivityCount(task(full, 'oct', 'vid'))).toEqual({ found: 9, withCondition: 9 })
    expect(sensitivityCount(task(stub, 'oct', 'dme'))).toBeNull()
  })
})

describe('taskAccuracy on the new schema', () => {
  it('reads the headline numbers, bands, calibration and validation', () => {
    const a = taskAccuracy(task(full, 'oct', 'dme'))
    expect(accuracyStatus(a)).toBe('measured')
    expect(a.auc).toBe(0.9925)
    expect(a.aucCi).toEqual([0.9855, 0.9975])
    expect(a.sensitivity).toEqual({ value: 0.9654, ci: [0.9375, 0.9811], atLikely: 0.8824 })
    expect(a.specificity.ci).toEqual([0.9634, 0.9828])
    expect(a.nTrainPos).toBe(6524)
    expect(a.bands.map((b) => b.band)).toEqual(['low', 'possible', 'likely'])
    expect(a.calibration?.intercept).toBe(0.5959)
    expect(calibrationSentence(a.calibration)).toBe('On test images the percentages were somewhat too low.')
    expect(a.validation).toMatchObject({ nPos: 511, nNeg: 1226, prevalence: 0.2942, allSources: false, defaults: false, floorApplied: false })
    expect(testImagesSentence(a)).toBe('Measured on 1,324 test images from Kermany 2018 OCT and OCTDL: 289 with the condition and 1,035 without.')
  })

  it('lists headline datasets first, then one-class datasets with only the measure that applies', () => {
    const a = taskAccuracy(task(full, 'oct', 'erm'))
    expect(a.testSets).toEqual(['OCTDL'])
    expect(a.otherTestSets).toEqual(['Kermany 2018 OCT'])
    expect(a.sources.map((s) => [s.name, s.headline, s.measures])).toEqual([
      ['OCTDL', true, 'both'],
      ['Kermany 2018 OCT', false, 'specificity'],
    ])
    expect(a.sources[1].sensitivity.value).toBeNull()
    expect(a.sources[1].specificity.value).toBe(1)
    expect(oneClassNote(a.sources[1].measures)).toMatch(/only specificity applies/)
    const dr = taskAccuracy(task(full, 'fundus', 'dr'))
    expect(dr.sources.at(-1)).toMatchObject({ name: 'Messidor-2', headline: false, measures: 'sensitivity' })
  })

  it('reads a task whose cut-offs fell back to the defaults', () => {
    const a = taskAccuracy(task(full, 'oct', 'vid'))
    expect(a.validation).toMatchObject({ defaults: true, allSources: true, sensitivity: null })
  })

  it('tolerates the old stub schema: everything pending, nothing NaN', () => {
    for (const kind of ['fundus', 'oct'] as const) {
      for (const t of stub.models[kind].tasks) {
        const a = taskAccuracy(t)
        expect(accuracyStatus(a), `${kind}.${t.key}`).toBe('pending')
        expect(a.sources).toEqual([])
        expect(a.bands).toEqual([])
        expect(a.validation).toBeNull()
        expect(testImagesSentence(a)).toBeNull()
        expect(JSON.stringify(a)).not.toMatch(/NaN|undefined/)
      }
    }
  })

  it('ignores malformed values instead of crashing', () => {
    const bad = {
      key: 'x',
      name: 'X',
      description: '',
      experimental: true,
      experimental_reason: 42,
      calibration: { a: 1, b: 0 },
      thresholds: { screen: 0.3, high: 0.7 },
      validation: 'nope',
      metrics: {
        auc: 'high',
        auc_ci: [0.9],
        sensitivity: Number.NaN,
        specificity: null,
        n_pos: -3,
        n_neg: 10,
        test_sets: ['A', 7, ''],
        bands: { low: { n: 5, n_pos: 9 }, likely: { n: 3, n_pos: 1 }, possible: 'x' },
        test_calibration: { intercept: 'low' },
        per_source: { A: null, B: { n_pos: 4, n_neg: 0, sensitivity: 0.5, sensitivity_ci: 'x' } },
      },
    } as unknown as TaskSpec
    const a = taskAccuracy(bad)
    expect(a.auc).toBeNull()
    expect(a.aucCi).toBeNull()
    expect(a.sensitivity.value).toBeNull()
    expect(a.nPos).toBeNull()
    expect(a.testSets).toEqual(['A'])
    expect(a.bands).toEqual([{ band: 'likely', n: 3, nPos: 1 }])
    expect(a.calibration).toBeNull()
    expect(a.validation).toBeNull()
    expect(a.sources).toEqual([
      expect.objectContaining({ name: 'B', measures: 'sensitivity', headline: false, sensitivity: { value: 0.5, ci: null, atLikely: null } }),
    ])
    expect(accuracyStatus(a)).toBe('too-few')
    expect(experimentalReasons(bad)).toEqual([])
  })

  it('reads dataset notes', () => {
    const octdl = full.models.oct.datasets.find((d) => d.name.startsWith('OCTDL'))
    expect(octdl && datasetNote(octdl)).toMatch(/no patient IDs/)
    expect(datasetNote({ name: 'x' })).toBeNull()
    expect(datasetNote({ name: 'x', note: '  ' })).toBeNull()
  })

  it('matches the short dataset names of the results to the datasets and their notes', () => {
    const oct = full.models.oct.datasets
    expect(datasetForSource('OCTDL', oct)?.name).toMatch(/^OCTDL: Optical Coherence/)
    expect(datasetForSource('Kermany 2018 OCT', oct)?.name).toMatch(/^Kermany et al\. 2018/)
    expect(datasetForSource('Unknown set', oct)).toBeNull()
    // The real fundus dataset names: short names that are words of another name do not match it.
    const fundus = [
      { name: 'ODIR-5K (Ocular Disease Intelligent Recognition)' },
      { name: 'EyePACS (Kaggle Diabetic Retinopathy Detection, subset)' },
      { name: 'Glaucoma collection: training images pooled from EyePACS-Glaucoma, ODIR, G1020 and others; validation and test images from EyePACS-AIROGS-light' },
      { name: 'Multi-class colour fundus collection (INFINITY project, gathered from public sources)' },
    ]
    expect(datasetForSource('EyePACS', fundus)?.name).toMatch(/^EyePACS \(Kaggle/)
    expect(datasetForSource('ODIR-5K', fundus)?.name).toMatch(/^ODIR-5K/)
    expect(datasetForSource('EyePACS-AIROGS-light', fundus)?.name).toMatch(/^Glaucoma collection/)
    expect(datasetForSource('Fundus multi-source (INFINITY)', fundus)).toBeNull()
    expect(datasetForSource('X', [{ name: 'Long name', short_name: 'X' }])?.name).toBe('Long name')

    const notes = modelDatasetNotes(full.models.oct)
    expect(Object.keys(notes.bySource).sort()).toEqual(['Kermany 2018 OCT', 'OCTDL'])
    expect(notes.bySource.OCTDL.note).toMatch(/somewhat optimistic/)
    expect(notes.unmatched).toEqual([])
    expect(notesFor(['OCTDL'], notes).map((n) => n.source)).toEqual(['OCTDL'])
    // A note whose dataset no result name matches is shown with every condition.
    const odd = modelDatasetNotes({ tasks: full.models.oct.tasks, datasets: [{ name: 'Other set', note: 'Caveat.' }] })
    expect(odd.unmatched).toEqual([{ source: 'Other set', dataset: 'Other set', note: 'Caveat.' }])
    expect(modelDatasetNotes(stub.models.oct)).toEqual({ bySource: {}, unmatched: [] })
  })
})

describe('rendered Models page', () => {
  async function render(m: Manifest): Promise<string> {
    const ModelCard = await load<FunctionComponent<{ manifest: Manifest }>>('../src/pages/Models.tsx', 'ModelCard')
    const { MemoryRouter } = await import('react-router-dom')
    return renderToStaticMarkup(createElement(MemoryRouter, null, createElement(ModelCard, { manifest: m })))
  }

  it('shows every condition with its anchor, plain-language results and details (new schema)', async () => {
    const html = await render(full)
    const t = text(html)
    expect(t).not.toMatch(/\bNaN\b|\bundefined\b|\bnull\b/)
    for (const kind of ['fundus', 'oct'] as const) {
      for (const tk of full.models[kind].tasks) expect(html).toContain(`id="${modelsAnchor(kind, tk.key)}"`)
    }
    // Headline numbers with ranges and datasets.
    expect(t).toContain('Measured on 1,324 test images from Kermany 2018 OCT and OCTDL: 289 with the condition and 1,035 without.')
    expect(t).toContain('95% range 0.986 to 0.998')
    expect(t).toContain('95% range 93.8% to 98.1%')
    // Experimental reason next to the badge.
    expect(t).toContain('Why: Misses more cases on OCTDL images (sensitivity 77 percent).')
    // One-class dataset, band outcomes, calibration, cut-offs, dataset note.
    expect(t).toMatch(/Kermany 2018 OCT No image here has the condition, so only specificity applies\. Not part of the headline numbers\. 0 \/ 250 n\/a 100\.0%/)
    expect(t).toContain('Of 257 test images shown as Likely, 255 (99%) had the condition.')
    expect(t).toContain('On test images the percentages were somewhat too low.')
    expect(t).toContain('OCTDL: much too low')
    expect(t).toContain('29.4% of these validation images had the condition. The percentages are calibrated to that mix')
    // The OCTDL caveat next to the numbers that come from it, and "kept apart" qualified.
    expect(t).toMatch(/Measured on 324 test images from OCTDL: 9 with the condition and 315 without\. Note on OCTDL: Split per image because the public copy has no patient IDs/)
    expect(t).toContain('kept apart from the training and test images (but see the dataset notes on Kermany 2018 OCT and OCTDL for how they were split).')
    expect(t).toContain('Some datasets have a note, for example on whether they could be split by patient')
    expect(t).toMatch(/too few validation images with and without the condition \(4 with it, 585 without\) to choose cut-offs/)
    expect(t).toMatch(/Note: Split per image because the public copy has no patient IDs/)
    // The summary table links to each condition's section.
    expect(html).toContain('href="/models#oct-dme"')
    // The rule, explained once.
    expect(t).toContain('50 percent or more is never Low, 90 percent or more is always Likely, and Likely always means at least 50 percent')
    expect(t).toContain('Below -0.5 the percentages were somewhat too high, and at -1 or below much too high')
    expect(t).toContain('of images shown as 10 percent, only about 4 percent or fewer had the condition')
    // Experimental reasons in the site's words.
    expect(t).toContain('Only 65 training images with the condition')
    expect(t).not.toMatch(/positive (training|test) images/)
  })

  it('does not call uncalibrated percentages calibrated', async () => {
    const vid = task(full, 'oct', 'vid')
    expect(vid.calibration).toEqual({ a: 1, b: 0 })
    const one: Manifest = { ...full, models: { ...full.models, oct: { ...full.models.oct, tasks: [vid] } } }
    const html = await render(one)
    const card = text(/id="oct-vid"[\s\S]*?<\/article>/.exec(html)?.[0] ?? '')
    expect(card).toContain('could not be calibrated')
    expect(card).toContain('0.7% of these validation images had the condition. That mix is not that of any real population, and the percentages were not adjusted to it either')
    expect(card).not.toContain('calibrated to that mix')
  })

  it('shows pending results for the stub manifest without NaN or undefined', async () => {
    const html = await render(stub)
    const t = text(html)
    expect(t).not.toMatch(/\bNaN\b|\bundefined\b|\bnull\b/)
    expect(t).toContain('Test results for this condition are pending.')
    expect(t).toContain('Test results pending')
    expect(t).not.toContain('Validation pending')
    expect(t).not.toContain('Some datasets have a note')
    expect(t).toContain('Demo models: predictions are random')
    expect(html).toContain(`id="${modelsAnchor('fundus', 'dr')}"`)
  })
})

describe('result card', () => {
  const TH = { screen: 0.0897, high: 0.8319 }
  function tr(key: string, index: number, p: number): TaskResult {
    return { key, index, name: key, experimental: key === 'dme', logit: 0, p, band: band(p, TH), thresholds: TH }
  }
  const tasks = [tr('dme', 0, 0.5), tr('abnormal', 1, 0.6)]
  const result = {
    kind: 'oct',
    manifestVersion: 'test',
    stub: false,
    tasks,
    abnormal: tasks[1],
    cam: null,
    grade: null,
    canvas: { data: new Uint8ClampedArray(4), width: 1, height: 1 },
    box: null,
    original: { width: 1, height: 1 },
    quality: { warnings: [] },
    timing: { totalMs: 1 },
  } as unknown as ModelResult
  const summary = summarizeResult(result)

  it('keeps the metrics line short and links to the condition on the Models page', async () => {
    const List = await load<FunctionComponent<Record<string, unknown>>>('../src/features/analyzer/ConditionList.tsx', 'ConditionList')
    const { MemoryRouter } = await import('react-router-dom')
    const render = (spec: unknown) =>
      renderToStaticMarkup(
        createElement(
          MemoryRouter,
          null,
          createElement(List, { result, diseases: summary.diseases, spec, heatmapKey: null, onShowHeatmap: () => {}, heatmapAvailable: false }),
        ),
      )
    const html = render(full.models.oct)
    const line = text(/data-testid="condition-metrics"[^>]*>([\s\S]*?)<\/span><a/.exec(html)?.[1] ?? '')
    // The reason quotes the OCTDL sensitivity, so this one says it is across all test images, with its count.
    expect(line).toBe('Test AUC: 0.993, sensitivity across all test images: 96.5% (279 of 289 with the condition)')
    expect(html).toContain('href="/models#oct-dme"')
    // The experimental reason is in the row itself (printed too), not only in the collapsed panel.
    const why = /<p[^>]*data-testid="experimental-why"[^>]*>([\s\S]*?)<\/p>/.exec(html)
    expect(why?.[0]).not.toMatch(/no-print/)
    expect(text(why?.[1] ?? '')).toBe('Experimental: treat with extra caution. Why: Misses more cases on OCTDL images (sensitivity 77 percent).')
    expect(text(html)).not.toMatch(/validation data/)
    expect(html).toContain('title="Less reliable: see why"')
    // A condition that is not experimental: the plain count.
    const cnvResult = { ...result, tasks: [tr('cnv', 0, 0.5), tasks[1]] } as unknown as ModelResult
    const cnvHtml = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(List, { result: cnvResult, diseases: summarizeResult(cnvResult).diseases, spec: full.models.oct, heatmapKey: null, onShowHeatmap: () => {}, heatmapAvailable: false }),
      ),
    )
    const cnvLine = text(/data-testid="condition-metrics"[^>]*>([\s\S]*?)<\/span><a/.exec(cnvHtml)?.[1] ?? '')
    expect(cnvLine).toMatch(/^Test AUC: \d\.\d{3}, sensitivity: \d+\.\d% \(\d[\d,]* of \d[\d,]* test images with the condition\)$/)
    expect(cnvHtml).not.toContain('data-testid="experimental-why"')
    // No count in the manifest: the 95 percent range instead.
    const cnv = task(full, 'oct', 'cnv')
    const noCount = { ...full.models.oct, tasks: [{ ...cnv, metrics: { ...cnv.metrics, n_pos: null, sensitivity_ci: [0.9701, 0.9954] } }] }
    const noCountHtml = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(List, { result: cnvResult, diseases: summarizeResult(cnvResult).diseases, spec: noCount, heatmapKey: null, onShowHeatmap: () => {}, heatmapAvailable: false }),
      ),
    )
    expect(text(/data-testid="condition-metrics"[^>]*>([\s\S]*?)<\/span><a/.exec(noCountHtml)?.[1] ?? '')).toMatch(/sensitivity: \d+\.\d% \(95% range 97\.0% to 99\.5%\)$/)
    const stubHtml = render(stub.models.oct)
    expect(text(stubHtml)).toContain('Test AUC: pending')
    expect(text(stubHtml)).not.toMatch(/\bNaN\b|\bundefined\b/)
  })

  it('says what the percentage means in the summary', async () => {
    const Summary = await load<FunctionComponent<{ summary: ResultSummary; step: NextStep }>>('../src/features/analyzer/ResultSummary.tsx', 'ResultSummary')
    const t = text(renderToStaticMarkup(createElement(Summary, { summary, step: nextStepFor('fundus', summary) })))
    expect(t).toContain('They are not your chance of having a condition.')
  })
})

describe('copy about percentages and cut-offs', () => {
  /** Source text with JSX line breaks and indentation folded to single spaces. */
  const src = (f: string) => readFileSync(f, 'utf8').replace(/\s+/g, ' ')

  it('explains the percentage, the cut-offs, the headline datasets and experimental on every page that describes them', () => {
    const how = src('src/pages/HowItWorks.tsx')
    const models = src('src/pages/Models.tsx')
    const faq = src('src/content/faq.tsx')
    for (const [name, s] of [
      ['HowItWorks', how],
      ['Models', models],
      ['FAQ', faq],
    ] as const) {
      expect(s, name).toMatch(/not (the|your) chance (that you have|of having) the disease/)
      expect(s, name).toMatch(/whose mix of healthy and diseased eyes|own mix of healthy and diseased eyes/)
      expect(s, name).toMatch(/both (images )?with and without the condition/)
      expect(s, name).toMatch(/data are thin/)
    }
    for (const s of [how, models]) expect(s).toContain('50 percent or more is never Low, 90 percent or more is always Likely')
    // The old wording of the rule ("about 90 percent ... reached at least Possible", "about 1 in 10 were still labeled Low").
    for (const s of [how, models, faq]) {
      expect(s).not.toMatch(/reached at least Possible/)
      expect(s).not.toMatch(/about 1 in 10 were still labeled Low/)
    }
  })

  it('has an FAQ answer about what the percentage means', async () => {
    const faqItems = await load<(c: { totalDownload: string | null; stub: boolean }) => { id: string }[]>('../src/content/faq.tsx', 'faqItems')
    const items = faqItems({ totalDownload: null, stub: false })
    expect(items.map((i) => i.id)).toContain('faq-percentage')
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length)
  })
})

describe('the installed (real) manifest', () => {
  // Expectations are read from the manifest itself, so the tests follow a re-evaluated model.
  const real = validateManifest(JSON.parse(readFileSync('public/models/manifest.json', 'utf8')))
  const fundus = real.models.fundus
  const whole = (v: number) => `${Math.round(v * 100)}%`
  const ps = (key: string, source: string) => task(real, 'fundus', key).metrics?.per_source?.[source] as Record<string, unknown>
  const m2 = (key: string) => ps(key, 'Messidor-2') as { sensitivity_mild: number; sensitivity_referable: number; n_mild: number; n_referable: number; sensitivity_mild_ci: [number, number]; sensitivity_referable_ci: [number, number] }
  const floorKeys = (['fundus', 'oct'] as const).flatMap((k) =>
    real.models[k].tasks.filter((t) => t.validation?.operating_points?.specificity_floor_applied === true).map((t) => `${k}.${t.key}`),
  )

  it('has the DR severity split and the raised cut-offs these tests are about', () => {
    expect(typeof m2('dr').sensitivity_mild).toBe('number')
    expect(typeof m2('abnormal').sensitivity_referable).toBe('number')
    expect(floorKeys.length).toBeGreaterThan(0)
  })

  it('reads the sensitivity for mild and for moderate or worse DR per dataset', () => {
    const dr = task(real, 'fundus', 'dr')
    const messidor = taskAccuracy(dr).sources.find((s) => s.name === 'Messidor-2')
    const e = m2('dr')
    expect(messidor?.mild).toEqual({ value: e.sensitivity_mild, ci: e.sensitivity_mild_ci, n: e.n_mild })
    expect(messidor?.referable).toEqual({ value: e.sensitivity_referable, ci: e.sensitivity_referable_ci, n: e.n_referable })
    // Datasets without DR grades have no split.
    expect(taskAccuracy(dr).sources.find((s) => s.name === 'RFMiD')?.mild).toBeNull()
  })

  it('quotes the external Messidor-2 set for DR and the any-abnormality score', () => {
    const dr = task(real, 'fundus', 'dr')
    const split = headlineSeveritySplit(dr, fundus.datasets)
    expect(split).toMatchObject({ source: 'Messidor-2', external: true })
    expect(severitySplits(dr, fundus.datasets).filter((s) => s.external).map((s) => s.source)).toEqual(['Messidor-2'])
    const e = m2('dr')
    expect(severitySentence(split!)).toBe(
      `On the external Messidor-2 test set (not used for training or for choosing the cut-offs), ${whole(e.sensitivity_referable)} of the images with moderate or worse diabetic retinopathy, the stage that needs referral, were shown as Possible or Likely, but only ${whole(e.sensitivity_mild)} of those with mild (early) diabetic retinopathy.`,
    )
    expect(severityCaveat(split!)).toContain(
      `on the external Messidor-2 test set, ${whole(e.sensitivity_mild)} of the photos with mild diabetic retinopathy were flagged, against ${whole(e.sensitivity_referable)} of those with moderate or worse disease. A Low result does not rule out early diabetic retinopathy`,
    )
    const abn = headlineSeveritySplit(task(real, 'fundus', 'abnormal'), fundus.datasets)
    expect(abn).toMatchObject({ source: 'Messidor-2', external: true })
    expect(severitySentence(abn!)).toContain(`${whole(m2('abnormal').sensitivity_referable)} of the images with moderate or worse`)
    // OCT tasks have no DR grades.
    for (const t of real.models.oct.tasks) expect(headlineSeveritySplit(t, real.models.oct.datasets)).toBeNull()
  })

  it('wording for the severity split: "often missed" below 50 percent, softer above', () => {
    const base = { source: 'X', external: false, auc: null, referable: { value: 0.9, ci: null, n: 100 } }
    expect(severityCaveat({ ...base, mild: { value: 0.3, ci: null, n: 50 } })).toMatch(/^Mild \(early\) diabetic retinopathy is often missed: on the X test images, 30%/)
    expect(severityCaveat({ ...base, mild: { value: 0.7, ci: null, n: 50 } })).toMatch(/is missed more often than more advanced disease/)
    expect(severityCaveat({ ...base, mild: { value: 0.88, ci: null, n: 50 } })).toMatch(/can be missed/)
    expect(severitySentence({ ...base, mild: { value: 0.88, ci: null, n: 50 } })).toMatch(/Possible or Likely, and 88% of those with mild/)
  })

  it('knows where the 80 percent specificity floor raised the Possible cut-off', () => {
    for (const k of floorKeys) {
      const [kind, key] = k.split('.') as ['fundus' | 'oct', string]
      expect(taskAccuracy(task(real, kind, key)).validation?.specFloorApplied, k).toBe(true)
    }
    expect(taskAccuracy(task(real, 'fundus', 'dr')).validation?.specFloorApplied).toBe(false)
    expect(specificityFloorConditions(real)).toHaveLength(floorKeys.length)
    expect(specificityFloorConditions(real)).toContain('the fundus any-abnormality score')
    expect(specificityFloorConditions(real)).toContain('glaucoma (suspect)')
  })

  it('renders the severity split, the raised cut-off and one-sentence reasons on the Models page', async () => {
    const ModelCard = await load<FunctionComponent<{ manifest: Manifest }>>('../src/pages/Models.tsx', 'ModelCard')
    const { MemoryRouter } = await import('react-router-dom')
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(ModelCard, { manifest: real })))
    const t = text(html)
    expect(t).not.toMatch(/\bNaN\b|\bundefined\b|\bnull\b/)
    const card = (kind: string, key: string) => text(new RegExp(`id="${kind}-${key}"[\\s\\S]*?</article>`).exec(html)?.[0] ?? '')
    const dr = card('fundus', 'dr')
    const e = m2('dr')
    expect(dr).toContain(`Mild DR: ${formatMetric(e.sensitivity_mild, 'percent')} of ${e.n_mild} (${formatPercentRange(e.sensitivity_mild_ci)})`)
    expect(dr).toContain(`Moderate or worse DR: ${formatMetric(e.sensitivity_referable, 'percent')} of ${e.n_referable} (${formatPercentRange(e.sensitivity_referable_ci)})`)
    expect(dr).toContain('By severity: On the external Messidor-2 test set')
    expect(card('fundus', 'abnormal')).toContain(`Mild DR: ${formatMetric(m2('abnormal').sensitivity_mild, 'percent')} of ${m2('abnormal').n_mild}`)
    // Raised cut-off, with the validation sensitivity it left.
    for (const k of floorKeys) {
      const [kind, key] = k.split('.') as ['fundus' | 'oct', string]
      const sens = task(real, kind, key).validation?.operating_points?.sensitivity ?? null
      expect(card(kind, key), k).toMatch(/The Possible cut-off was raised so that at least 80 percent of the validation images without the condition stay Low/)
      expect(card(kind, key), k).toContain(`(${formatMetric(sens, 'percent')} of them on the validation images)`)
    }
    expect(dr).not.toContain('The Possible cut-off was raised so that')
    // Summary table: one sentence, later reasons in lower case.
    const multi = real.models.fundus.tasks.find((x) => experimentalReasons(x).length > 1)!
    expect(t).toContain(experimentalReasonText(multi)!)
    expect(t).not.toMatch(/; (Trained|Misses|Only|More|Finds|Lower) /)
    // No "pending" sentence when every condition has test results.
    expect(t).not.toContain('Results that are not available yet are shown as pending')
  })

  it('labels the experimental fundus summary score on the result, with its reason', async () => {
    const Summary = await load<FunctionComponent<Record<string, unknown>>>('../src/features/analyzer/ResultSummary.tsx', 'ResultSummary')
    const abnSpec = task(real, 'fundus', 'abnormal')
    expect(abnSpec.experimental).toBe(true)
    const th = abnSpec.thresholds
    const abnormal: TaskResult = { key: 'abnormal', index: 12, name: abnSpec.name, experimental: true, logit: 0, p: 0.11, band: band(0.11, th), thresholds: th }
    const s = summarizeResult({ tasks: [abnormal] })
    const t = text(renderToStaticMarkup(createElement(Summary, { summary: s, step: nextStepFor('fundus', s), abnormalSpec: abnSpec })))
    expect(t).toContain('Any abnormality score: 11% (Low) Experimental')
    expect(t).toContain(`Experimental summary score: treat it with extra caution. Why: ${experimentalReasonText(abnSpec)}. A Low score does not rule out eye disease.`)
    expect(t).toContain('P marks where Possible starts and L where Likely starts')
    // Not experimental: no badge, no reason.
    const plainSummary = summarizeResult({ tasks: [{ ...abnormal, experimental: false }] })
    const plain = text(renderToStaticMarkup(createElement(Summary, { summary: plainSummary, step: nextStepFor('fundus', plainSummary) })))
    expect(plain).not.toContain('Experimental')
  })

  it('shows the DR grade only when DR is flagged, the mild DR caveat when it is Low, and the image limit of flagged conditions', async () => {
    const List = await load<FunctionComponent<Record<string, unknown>>>('../src/features/analyzer/ConditionList.tsx', 'ConditionList')
    const { MemoryRouter } = await import('react-router-dom')
    const tr = (key: string, p: number): TaskResult => {
      const sp = task(real, 'fundus', key)
      return { key, index: fundus.tasks.indexOf(sp), name: sp.name, experimental: sp.experimental, logit: 0, p, band: band(p, sp.thresholds), thresholds: sp.thresholds }
    }
    const grade = { labels: fundus.grade!.labels, probs: [0.39, 0.47, 0.1, 0.01, 0.03], top: 1 }
    const render = (tasks: TaskResult[]) => {
      const result = { kind: 'fundus', tasks, grade, cam: null } as unknown as ModelResult
      return renderToStaticMarkup(
        createElement(
          MemoryRouter,
          null,
          createElement(List, { result, diseases: summarizeResult(result).diseases, spec: fundus, heatmapKey: null, onShowHeatmap: () => {}, heatmapAvailable: false }),
        ),
      )
    }
    const low = render([tr('dr', 0.004), tr('glaucoma', 0.79)])
    expect(low).not.toContain('data-testid="dr-grade"')
    expect(text(low)).not.toContain('Most likely grade')
    expect(text(low)).toContain('Severity grade not shown: it is only meaningful when diabetic retinopathy is flagged.')
    expect(text(low)).toContain(`on the external Messidor-2 test set, ${whole(m2('dr').sensitivity_mild)} of the photos with mild diabetic retinopathy were flagged`)
    expect(text(low)).toContain('Keep in mind: Glaucoma cannot be diagnosed from a photo alone.')
    const flagged = render([tr('dr', 0.9), tr('glaucoma', 0.01)])
    expect(flagged).toContain('data-testid="dr-grade"')
    expect(text(flagged)).toContain('unreliable for other eye diseases')
    expect(flagged).not.toContain('data-testid="severity-caveat"')
    expect(text(flagged)).toContain('Keep in mind: A single photo of the central retina can miss changes in the periphery')
    expect(text(flagged)).not.toContain('Glaucoma cannot be diagnosed')
  })

  it('explains the 80 percent specificity floor wherever the cut-offs are explained', () => {
    const src = (f: string) => readFileSync(f, 'utf8').replace(/\s+/g, ' ')
    for (const f of ['src/pages/HowItWorks.tsx', 'src/pages/Models.tsx', 'src/content/faq.tsx', '../MODEL_INTERFACE.md', '../training/README.md', 'src/lib/manifest.ts']) {
      expect(src(f), f).toMatch(/80 percent/)
    }
    expect(src('../MODEL_INTERFACE.md')).toContain('specificity_floor_applied')
    expect(src('../MODEL_INTERFACE.md')).toContain('sensitivity_mild')
  })
})

describe('the overall result rule on the Models page, How it works and the FAQ', () => {
  const real = validateManifest(JSON.parse(readFileSync('public/models/manifest.json', 'utf8')))
  const fo = real.models.fundus.overall as Record<string, any> | undefined

  it('is in the installed manifest with counts that add up', () => {
    expect(fo).toBeTruthy()
    for (const g of [fo!.no_condition, fo!.condition]) expect(g.low + g.possible + g.likely).toBe(g.n)
  })

  it('shows the rule, the table of overall results and each dataset on the Models page', async () => {
    const ModelCard = await load<FunctionComponent<{ manifest: Manifest }>>('../src/pages/Models.tsx', 'ModelCard')
    const { MemoryRouter } = await import('react-router-dom')
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(ModelCard, { manifest: real })))
    const section = (kind: string) => text(new RegExp(`id="${kind}-overall"[\\s\\S]*?</section>`).exec(html)?.[0] ?? '')
    const f = section('fundus')
    expect(f).toContain('the band of the any-abnormality score, raised to Likely when any single condition is Likely')
    expect(f).toContain('A condition in its Possible band does not raise it: it is listed as a borderline finding')
    expect(f).toMatch(/most test photos of eyes without any condition came out Possible or Likely/)
    const nc = fo!.no_condition
    const c = fo!.condition
    const cell = (k: number, n: number) => `${formatMetric(k / n, 'percent')} (${k.toLocaleString('en-US')})`
    expect(f).toContain(`Without any condition ${nc.n.toLocaleString('en-US')} images ${cell(nc.low, nc.n)} ${cell(nc.possible, nc.n)} ${cell(nc.likely, nc.n)} ${cell(nc.low_with_borderline, nc.n)}`)
    expect(f).toContain(`With a condition ${c.n.toLocaleString('en-US')} images ${cell(c.low, c.n)} ${cell(c.possible, c.n)} ${cell(c.likely, c.n)}`)
    for (const set of fo!.test_sets as string[]) expect(f).toContain(set)
    expect(f).toContain('Each test dataset')
    expect(html.match(/data-testid="overall-source-row"/g)?.length).toBeGreaterThanOrEqual(2 * Object.keys(fo!.per_source).length)
    // Phones get the same numbers as small cards (the table is hidden below the sm breakpoint).
    expect(html.match(/data-testid="overall-stack-group"/g)).toHaveLength(4)
    expect(f).toContain(`Without any condition (${nc.n.toLocaleString('en-US')} images) Low ${cell(nc.low, nc.n)} Possible ${cell(nc.possible, nc.n)}`)
    // OCT has its own section; the history of the old rule is told for the fundus model only.
    expect(section('oct')).toContain('raised to Likely when any single condition is Likely')
    expect(section('oct')).not.toMatch(/earlier version/)
    // An overall Possible is still not more common in eyes with a condition: said, with the numbers.
    expect(f).toContain('With the current rule an overall Possible is uncommon in both groups (about 11 in 100 images without any condition and about 9 in 100 with one)')
    expect(f).toContain('A borderline finding keeps its own advice')
    // The datasets graded only for diabetic retinopathy are disclosed, with their share of the images without any condition.
    expect(f).toMatch(/APTOS 2019, IDRiD and Messidor-2 were graded only for diabetic retinopathy: there "without any condition" means that no diabetic retinopathy was found, and other conditions were not looked for \(1,431 of the 2,724 images without any condition\)/)
    expect(section('oct')).not.toMatch(/graded only for/)
    // That sentence is the only mention: no dataset note under it repeats it. Other dataset notes stay.
    expect(f).not.toMatch(/Note on [^:]*(APTOS|IDRiD|Messidor)/)
    expect(section('oct')).toContain('Note on OCTDL: Split per image')
    // Each condition as a borderline finding, with the condition's own numbers.
    expect(f).toContain('Each condition as a borderline finding')
    const fb = fo!.borderline_by_condition
    expect(f).toContain(`Optic disc edema More common with the condition ${cell(fb.disc_edema.condition.low_with_borderline, fb.disc_edema.condition.n)}`)
    expect(html).toMatch(/data-key="disc_edema" data-more-common-with-condition="true"/)
    expect(html).toMatch(/data-key="cataract" data-more-common-with-condition="false"/)
    // Glaucoma: 15.7 against 15.3 percent is not "more common with the condition".
    expect(html).toMatch(/data-key="glaucoma" data-more-common-with-condition="false"/)
    // Conditions are named as on the result cards, experimental ones marked the same way.
    const rowHtml = Object.fromEntries(
      [...html.matchAll(/<tr[^>]*data-testid="borderline-condition-row" data-key="([^"]+)"[\s\S]*?<\/tr>/g)].map((m) => [m[1], m[0]]),
    )
    // The text a screen reader gets (the phone-only cue under the name is aria-hidden: the Compared column says it).
    const phoneCue = /<span aria-hidden="true"[^>]*>[\s\S]*?More common with the condition<\/span>/
    const rows = Object.fromEntries(Object.entries(rowHtml).map(([k, h]) => [k, text(h.replace(phoneCue, ''))]))
    expect(phoneCue.test(rowHtml.disc_edema)).toBe(true)
    expect(phoneCue.test(rowHtml.cataract)).toBe(false)
    expect(rows.glaucoma).toMatch(/^Glaucoma \(suspect, experimental\) /)
    expect(rows.glaucoma).not.toContain('(suspect) (experimental)')
    expect(rows.hypertensive).toMatch(/^Hypertensive retinopathy \(experimental\) /)
    expect(rows.disc_edema).toMatch(/^Optic disc edema \d/)
    // Rows clearly more common with the condition say so in words, not only in bold; the others say how they compared.
    for (const [k, b] of Object.entries(fb as Record<string, any>)) {
      if (!rows[k]) continue
      const more = compareBorderline({ noCondition: { n: b.no_condition.n, lowWithBorderline: b.no_condition.low_with_borderline }, condition: { n: b.condition.n, lowWithBorderline: b.condition.low_with_borderline } }) === 'more'
      expect(rows[k].endsWith('More common with the condition'), k).toBe(more)
      expect(rows[k], k).toMatch(/(More common with the condition|About as common|Less common with the condition|Did not come up)$/)
    }
    expect(rows.disc_edema.endsWith('More common with the condition')).toBe(true)
    expect(f).toContain('Compared')
    // "About 13 in 100", never "about 1 in 10", for 655 of 4,984; the three shares of the summary on one scale.
    expect(f).toContain('about 13 in 100 were Low (655 of 4,984)')
    expect(f).toContain('about 80 in 100 were Low (2,171 of 2,724)')
    expect(f).toContain('about 77 in 100 were Likely (3,856 of 4,984)')
    expect(text(html)).not.toMatch(/\bNaN\b|\bundefined\b|\bnull\b/)
  })

  it('shows "pending" without manifest numbers (stub manifest)', async () => {
    const ModelCard = await load<FunctionComponent<{ manifest: Manifest }>>('../src/pages/Models.tsx', 'ModelCard')
    const { MemoryRouter } = await import('react-router-dom')
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(ModelCard, { manifest: stub })))
    expect(html.match(/data-testid="overall-pending"/g)).toHaveLength(2)
    expect(html).not.toContain('data-testid="overall-table"')
    expect(text(html)).not.toMatch(/\bNaN\b|\bundefined\b/)
  })

  it('answers the borderline and healthy-eye questions in the FAQ with the manifest numbers, or says they are pending', async () => {
    const faqItems = await load<(c: Record<string, unknown>) => { id: string; question: string; answer: unknown }[]>('../src/content/faq.tsx', 'faqItems')
    const { MemoryRouter } = await import('react-router-dom')
    const answer = (items: { id: string; answer: unknown }[], id: string) =>
      text(renderToStaticMarkup(createElement(MemoryRouter, null, items.find((i) => i.id === id)?.answer as never)))
    const items = faqItems({ totalDownload: null, stub: false, manifest: real })
    expect(items.find((i) => i.id === 'faq-borderline')?.question).toBe('My result says Low but lists a borderline finding. What does that mean?')
    expect(items.find((i) => i.id === 'faq-healthy-flagged')?.question).toBe('How often does the site flag healthy eyes?')
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length)
    const nc = fo!.no_condition
    const n = nc.n.toLocaleString('en-US')
    expect(answer(items, 'faq-borderline')).toContain(`(${nc.low_with_borderline.toLocaleString('en-US')} of ${n}) got a Low result with at least one borderline finding`)
    // A borderline finding keeps its own advice; "common" is said per model, never for OCT (58 of 297).
    expect(answer(items, 'faq-borderline')).toContain('a borderline finding keeps its own advice from the conditions guide')
    expect(answer(items, 'faq-borderline')).toContain('a borderline optic disc swelling, for example, still needs a doctor the same or the next day')
    expect(answer(items, 'faq-borderline')).toContain('For fundus photos, borderline findings were common:')
    expect(answer(items, 'faq-borderline')).toContain('For OCT scans, borderline findings came up less often:')
    expect(answer(items, 'faq-borderline')).not.toMatch(/common in eyes without any condition/)
    expect(answer(items, 'faq-borderline')).toMatch(/For fundus photos that was the case for [^.]*Optic disc edema/)
    // Not for glaucoma (113 of 720 against 416 of 2,724: about as common).
    expect(answer(items, 'faq-borderline')).not.toMatch(/that was the case for [^.]*Glaucoma/)
    expect(answer(items, 'faq-borderline')).toContain(`and so did`)
    expect(answer(items, 'faq-borderline')).toContain(`(${fo!.condition.low_with_borderline.toLocaleString('en-US')} of ${fo!.condition.n.toLocaleString('en-US')})`)
    expect(answer(items, 'faq-borderline')).toContain('A Low result does not rule out eye disease')
    expect(answer(items, 'faq-healthy-flagged')).toContain(`the overall result was Low for`)
    expect(answer(items, 'faq-healthy-flagged')).toContain(`(${nc.low.toLocaleString('en-US')} of ${n})`)
    expect(answer(items, 'faq-healthy-flagged')).toContain(`(${fo!.condition.low.toLocaleString('en-US')} of ${fo!.condition.n.toLocaleString('en-US')})`)
    // 655 of 4,984 is about 13 in 100, never "about 1 in 10".
    expect(answer(items, 'faq-healthy-flagged')).toContain('was still Low for about 13 in 100 (655 of 4,984)')
    expect(answer(items, 'faq-healthy-flagged')).not.toContain('about 1 in 10')
    // Low, Possible and Likely in one sentence on one scale.
    expect(answer(items, 'faq-healthy-flagged')).toContain('Low for about 80 in 100 (2,171 of 2,724), Possible for about 11 in 100 (309 of 2,724) and Likely for about 9 in 100 (244 of 2,724)')
    // The datasets graded for diabetic retinopathy only are named.
    expect(answer(items, 'faq-healthy-flagged')).toMatch(/In APTOS 2019, IDRiD and Messidor-2 the graders looked only for diabetic retinopathy/)
    // Without the manifest (loading, or a stub): no numbers.
    const pending = faqItems({ totalDownload: null, stub: false })
    expect(answer(pending, 'faq-borderline')).toContain('shown once the trained models are installed')
    expect(answer(pending, 'faq-healthy-flagged')).toContain('shown once the trained models are installed')
    expect(answer(pending, 'faq-healthy-flagged')).not.toMatch(/\d/)
    const stubItems = faqItems({ totalDownload: null, stub: true, manifest: stub })
    expect(answer(stubItems, 'faq-borderline')).not.toMatch(/\d of \d/)
  })

  it('never says that a Possible condition raises the overall result', () => {
    const src = (f: string) => readFileSync(f, 'utf8').replace(/\s+/g, ' ')
    const files = [
      'src/pages/HowItWorks.tsx',
      'src/pages/Models.tsx',
      'src/content/faq.tsx',
      'src/lib/results.ts',
      'src/features/analyzer/ResultSummary.tsx',
      'src/features/analyzer/advice.ts',
      'src/features/analyzer/report.ts',
      '../MODEL_INTERFACE.md',
    ]
    for (const f of files) {
      const s = src(f)
      expect(s, f).not.toMatch(/never lower than the band of a flagged/i)
      expect(s, f).not.toMatch(/reached its own Possible or Likely cut-off/)
      expect(s, f).not.toMatch(/highest of the "?abnormal"? band and the bands of the flagged/i)
    }
    expect(src('src/pages/HowItWorks.tsx')).toContain('raised to Likely when any single condition is Likely')
    expect(src('../MODEL_INTERFACE.md')).toContain('raised to Likely when any single condition')
  })
})
