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
  accuracyStatus,
  bandOutcomeSentence,
  calibrationSentence,
  calibrationVerdict,
  calibrationWords,
  datasetNote,
  experimentalReasons,
  formatAucRange,
  formatPercentRange,
  joinList,
  modelsAnchor,
  modelsHref,
  oneClassNote,
  sharePercent,
  taskAccuracy,
  testImagesSentence,
} from '../src/components/content/modelCard.ts'
import type { ModelResult, TaskResult } from '../src/lib/inference-protocol.ts'
import { validateManifest, type Manifest, type TaskSpec } from '../src/lib/manifest.ts'
import { band } from '../src/lib/math.ts'
import { summarizeResult, type ResultSummary } from '../src/lib/results.ts'

const stub = validateManifest(JSON.parse(readFileSync('public/models/manifest.json', 'utf8')))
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
  it('reads the intercept with one simple limit of 0.5 on either side', () => {
    expect(calibrationVerdict(-1.46)).toBe('too-high')
    expect(calibrationVerdict(-0.51)).toBe('too-high')
    expect(calibrationVerdict(-0.5)).toBe('about-right')
    expect(calibrationVerdict(0)).toBe('about-right')
    expect(calibrationVerdict(0.5)).toBe('about-right')
    expect(calibrationVerdict(0.6)).toBe('too-low')
    expect(calibrationVerdict(null)).toBeNull()
    expect(calibrationVerdict(undefined)).toBeNull()
    expect(calibrationVerdict(Number.NaN)).toBeNull()
  })

  it('says it in plain words, for all test images or one dataset', () => {
    expect(calibrationSentence({ intercept: -1.46 })).toBe('On test images the percentages were somewhat too high.')
    expect(calibrationSentence({ intercept: 2.66 }, 'OCTDL images')).toBe('On OCTDL images the percentages were somewhat too low.')
    expect(calibrationSentence({ intercept: 0.21 })).toBe('On test images the percentages were about right.')
    expect(calibrationSentence({ intercept: null })).toBeNull()
    expect(calibrationSentence(null)).toBeNull()
    expect(calibrationWords({ intercept: -0.7 })).toBe('somewhat too high')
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

  it('splits the experimental reason into readable reasons', () => {
    expect(experimentalReasons(task(full, 'oct', 'rvo'))).toEqual([
      'Only 65 positive training images',
      'Trained on a single data source',
      'Only 16 positive test images',
    ])
    expect(experimentalReasons(task(full, 'oct', 'dme'))).toEqual(['Misses more cases on OCTDL images (sensitivity 77 percent)'])
    expect(experimentalReasons(task(full, 'oct', 'cnv'))).toEqual([])
    expect(experimentalReasons(task(stub, 'oct', 'cnv'))).toEqual([])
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
    expect(t).toContain('29.4% of these validation images had the condition.')
    expect(t).toMatch(/too few validation images with and without the condition \(4 with it, 585 without\) to choose cut-offs/)
    expect(t).toMatch(/Note: Split per image because the public copy has no patient IDs/)
    // The summary table links to each condition's section.
    expect(html).toContain('href="/models#oct-dme"')
    // The rule, explained once.
    expect(t).toContain('50 percent or more is never Low, 90 percent or more is always Likely, and Likely always means at least 50 percent')
    expect(t).toContain('Below -0.5 we say the percentages were somewhat too high, above +0.5 somewhat too low')
  })

  it('shows pending results for the stub manifest without NaN or undefined', async () => {
    const html = await render(stub)
    const t = text(html)
    expect(t).not.toMatch(/\bNaN\b|\bundefined\b|\bnull\b/)
    expect(t).toContain('Test results for this condition are pending.')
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
    expect(line).toBe('Test AUC: 0.993, sensitivity: 96.5%')
    expect(html).toContain('href="/models#oct-dme"')
    const stubHtml = render(stub.models.oct)
    expect(text(stubHtml)).toContain('Test AUC: pending')
    expect(text(stubHtml)).not.toMatch(/\bNaN\b|\bundefined\b/)
  })

  it('says what the percentage means in the summary', async () => {
    const Summary = await load<FunctionComponent<{ summary: ResultSummary }>>('../src/features/analyzer/ResultSummary.tsx', 'ResultSummary')
    const t = text(renderToStaticMarkup(createElement(Summary, { summary })))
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
