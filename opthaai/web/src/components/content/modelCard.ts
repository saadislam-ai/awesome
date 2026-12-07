/**
 * Defensive readers for the optional, loosely typed parts of the manifest
 * shown on the model card (per-condition test results, per-dataset metrics,
 * band outcomes, test calibration, validation cut-offs, dataset image counts
 * and notes, pretrained weights), plus the plain-language wording built from
 * them. Anything missing or malformed reads as null (or an empty list) so the
 * UI can show "pending" instead of crashing, or printing NaN or "undefined",
 * on an older (stub) or future manifest.
 * By Dr. Saad Islam
 */
import type { DatasetSpec, Interval, Manifest, ModelKind, ModelSpec, TaskSpec } from '../../lib/manifest.ts'
import { formatMetric } from '../../lib/manifest.ts'
import { BAND_LABEL, formatPercent, type Band } from '../../lib/math.ts'

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** A count: a finite, non-negative number, else null. */
function count(v: unknown): number | null {
  const n = num(v)
  return n !== null && n >= 0 ? Math.round(n) : null
}

function obj(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.trim() !== '').map((s) => s.trim()) : []
}

/** A `[lower, upper]` interval of finite numbers, else null. */
function interval(v: unknown): Interval | null {
  if (!Array.isArray(v) || v.length !== 2) return null
  const [a, b] = v.map(num)
  return a !== null && b !== null ? [a, b] : null
}

// ---------------------------------------------------------------------------
// Links to a condition's section on the Models page
// ---------------------------------------------------------------------------

/** Id of a condition's section on the Models page: "fundus-dr", "oct-rvo". */
export function modelsAnchor(kind: ModelKind, key: string): string {
  const slug = key
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `${kind}-${slug || 'task'}`
}

/** Link to a condition's accuracy details on the Models page. */
export function modelsHref(kind: ModelKind, key: string): string {
  return `/models#${modelsAnchor(kind, key)}`
}

// ---------------------------------------------------------------------------
// Number formatting
// ---------------------------------------------------------------------------

/** "A", "A and B", "A, B and C". */
export function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

/** A count with thousands separators ("1,273"), or "pending". */
export function formatCount(n: number | null | undefined): string {
  return formatMetric(n ?? null, 'integer')
}

/** A 95 percent range of rates as "97.0% to 99.5%", or null. */
export function formatPercentRange(ci: Interval | null | undefined): string | null {
  const c = interval(ci)
  return c ? `${formatMetric(c[0], 'percent')} to ${formatMetric(c[1], 'percent')}` : null
}

/** A 95 percent range of AUCs as "0.992 to 0.999", or null. */
export function formatAucRange(ci: Interval | null | undefined): string | null {
  const c = interval(ci)
  return c ? `${c[0].toFixed(3)} to ${c[1].toFixed(3)}` : null
}

/**
 * `k` of `n` as a whole percentage that never reads as all or none when it
 * is not: "87%", "<1%", ">99%". Null when `n` is 0.
 */
export function sharePercent(k: number, n: number): string | null {
  if (!(n > 0) || !(k >= 0)) return null
  const v = Math.round((100 * k) / n)
  if (k > 0 && v === 0) return '<1%'
  if (k < n && v === 100) return '>99%'
  return `${v}%`
}

// ---------------------------------------------------------------------------
// Test results of one condition
// ---------------------------------------------------------------------------

/** A rate (sensitivity or specificity) at the Possible cut-off, its 95 percent range, and the rate at the Likely cut-off. */
export interface Rate {
  value: number | null
  ci: Interval | null
  atLikely: number | null
}

function rate(m: Record<string, unknown> | null, name: 'sensitivity' | 'specificity'): Rate {
  return { value: num(m?.[name]), ci: interval(m?.[`${name}_ci`]), atLikely: num(m?.[`${name}_high`]) }
}

/** Calibration of the percentages on test images. */
export interface CalibrationStats {
  brier: number | null
  /** Calibration in the large: 0 is perfect, negative means percentages too high. */
  intercept: number | null
  /** 1 is perfect. */
  slope: number | null
}

function calibrationStats(v: unknown): CalibrationStats | null {
  const o = obj(v)
  if (!o) return null
  const c = { brier: num(o.brier), intercept: num(o.intercept), slope: num(o.slope) }
  return c.brier === null && c.intercept === null && c.slope === null ? null : c
}

/** Which measure a test dataset can give: both classes, or only one. */
export type SourceMeasures = 'both' | 'sensitivity' | 'specificity' | 'none'

export interface SourceResult {
  /** Dataset name as the manifest gives it (short form, e.g. "OCTDL"). */
  name: string
  nPos: number | null
  nNeg: number | null
  /** Part of the headline numbers (`test_sets`: images with and without the condition). */
  headline: boolean
  measures: SourceMeasures
  sensitivity: Rate
  specificity: Rate
  auc: number | null
  aucCi: Interval | null
  calibration: CalibrationStats | null
}

/** Test images in one band and how many of them had the condition. */
export interface BandOutcome {
  band: Band
  n: number
  nPos: number
}

/** The validation images the percentages and cut-offs were fitted on. */
export interface ValidationSummary {
  nPos: number | null
  nNeg: number | null
  /** Share with the condition (0..1). */
  prevalence: number | null
  sources: string[]
  /** Every labelled validation image was used, not only datasets with both classes. */
  allSources: boolean
  /** Too few validation images: the default cut-offs are used. */
  defaults: boolean
  /** The Possible cut-off was raised to 5 percent. */
  floorApplied: boolean
  sensitivity: number | null
  specificity: number | null
  sensitivityAtLikely: number | null
  specificityAtLikely: number | null
}

/** Everything the Models page shows about one condition, read defensively. */
export interface TaskAccuracy {
  auc: number | null
  aucCi: Interval | null
  sensitivity: Rate
  specificity: Rate
  /** Headline test images with and without the condition. */
  nPos: number | null
  nNeg: number | null
  /** Training images with the condition. */
  nTrainPos: number | null
  /** Datasets of the headline numbers (images with and without the condition). */
  testSets: string[]
  /** One-class test datasets, reported per dataset only. */
  otherTestSets: string[]
  calibration: CalibrationStats | null
  /** Low, Possible, Likely (those the manifest gives), in that order. */
  bands: BandOutcome[]
  /** Headline datasets first, then one-class ones. */
  sources: SourceResult[]
  validation: ValidationSummary | null
}

function measuresOf(nPos: number | null, nNeg: number | null): SourceMeasures {
  const p = (nPos ?? 0) > 0
  const n = (nNeg ?? 0) > 0
  return p && n ? 'both' : p ? 'sensitivity' : n ? 'specificity' : 'none'
}

function sourceResults(metrics: Record<string, unknown> | null, testSets: string[], otherTestSets: string[]): SourceResult[] {
  const ps = obj(metrics?.per_source)
  if (!ps) return []
  // Headline datasets in `test_sets` order, then `other_test_sets`, then any others by name.
  const order = [...testSets, ...otherTestSets]
  const rank = (s: string) => (order.includes(s) ? order.indexOf(s) : order.length)
  const names = Object.keys(ps).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  return names.flatMap((name) => {
    const m = obj(ps[name])
    if (!m) return []
    const nPos = count(m.n_pos)
    const nNeg = count(m.n_neg)
    const measures = measuresOf(nPos, nNeg)
    const headline =
      typeof m.informative === 'boolean' ? m.informative : testSets.length > 0 ? testSets.includes(name) : measures === 'both'
    return [
      {
        name,
        nPos,
        nNeg,
        headline,
        measures,
        sensitivity: rate(m, 'sensitivity'),
        specificity: rate(m, 'specificity'),
        auc: num(m.auc),
        aucCi: interval(m.auc_ci),
        calibration: calibrationStats(m.test_calibration),
      },
    ]
  })
}

const BANDS: Band[] = ['low', 'possible', 'likely']

function bandOutcomes(v: unknown): BandOutcome[] {
  const o = obj(v)
  if (!o) return []
  return BANDS.flatMap((band) => {
    const b = obj(o[band])
    const n = count(b?.n)
    const nPos = count(b?.n_pos)
    return n !== null && nPos !== null && nPos <= n ? [{ band, n, nPos }] : []
  })
}

function validationSummary(v: unknown): ValidationSummary | null {
  const o = obj(v)
  if (!o) return null
  const op = obj(o.operating_points)
  return {
    nPos: count(o.n_pos),
    nNeg: count(o.n_neg),
    prevalence: num(o.prevalence),
    sources: strList(o.sources),
    allSources: o.calibration_sources === 'all',
    defaults: !op,
    floorApplied: op?.screen_floor_applied === true,
    sensitivity: num(op?.sensitivity),
    specificity: num(op?.specificity),
    sensitivityAtLikely: num(op?.sensitivity_high),
    specificityAtLikely: num(op?.specificity_high),
  }
}

/** Reads a task's test results, validation and per-dataset metrics; missing parts are null or empty. */
export function taskAccuracy(task: TaskSpec): TaskAccuracy {
  const m = obj(task.metrics)
  const testSets = strList(m?.test_sets)
  const otherTestSets = strList(m?.other_test_sets)
  return {
    auc: num(m?.auc),
    aucCi: interval(m?.auc_ci),
    sensitivity: rate(m, 'sensitivity'),
    specificity: rate(m, 'specificity'),
    nPos: count(m?.n_pos),
    nNeg: count(m?.n_neg),
    nTrainPos: count(m?.n_train_pos),
    testSets,
    otherTestSets,
    calibration: calibrationStats(m?.test_calibration),
    bands: bandOutcomes(m?.bands),
    sources: sourceResults(m, testSets, otherTestSets),
    validation: validationSummary((task as unknown as Record<string, unknown>).validation),
  }
}

/**
 * Whether a condition has test results: "measured" (an AUC or a
 * sensitivity), "too-few" (test images were counted but there were too few
 * to measure), or "pending" (nothing yet, e.g. the demo models).
 */
export function accuracyStatus(a: TaskAccuracy): 'measured' | 'too-few' | 'pending' {
  if (a.auc !== null || a.sensitivity.value !== null || a.specificity.value !== null) return 'measured'
  if ((a.nPos ?? 0) + (a.nNeg ?? 0) > 0 || a.sources.length > 0) return 'too-few'
  return 'pending'
}

// ---------------------------------------------------------------------------
// Plain-language wording
// ---------------------------------------------------------------------------

/**
 * How far the calibration intercept (on the log-odds scale) may be from 0
 * before the percentages count as too high or too low. Below -0.5 the
 * percentages were clearly higher than how often the condition was really
 * present; above +0.5 clearly lower. Explained once on the Models page.
 */
export const CALIBRATION_LIMIT = 0.5

export type CalibrationVerdict = 'too-high' | 'too-low' | 'about-right'

/** Verdict on the calibration intercept, or null when it is not available. */
export function calibrationVerdict(intercept: number | null | undefined): CalibrationVerdict | null {
  if (intercept === null || intercept === undefined || !Number.isFinite(intercept)) return null
  if (intercept < -CALIBRATION_LIMIT) return 'too-high'
  if (intercept > CALIBRATION_LIMIT) return 'too-low'
  return 'about-right'
}

const VERDICT_WORDS: Record<CalibrationVerdict, string> = {
  'too-high': 'somewhat too high',
  'too-low': 'somewhat too low',
  'about-right': 'about right',
}

/** "somewhat too high", "somewhat too low", "about right", or null. */
export function calibrationWords(cal: Pick<CalibrationStats, 'intercept'> | null | undefined): string | null {
  const v = calibrationVerdict(cal?.intercept)
  return v ? VERDICT_WORDS[v] : null
}

/**
 * "On test images the percentages were somewhat too high." Pass `where` for
 * one dataset ("OCTDL images"). Null when the intercept is not available.
 */
export function calibrationSentence(cal: Pick<CalibrationStats, 'intercept'> | null | undefined, where = 'test images'): string | null {
  const w = calibrationWords(cal)
  return w ? `On ${where} the percentages were ${w}.` : null
}

/**
 * "Of 382 test images shown as Likely, 334 (87%) had the condition."
 * Handles none, one and all.
 */
export function bandOutcomeSentence({ band, n, nPos }: BandOutcome): string {
  const label = BAND_LABEL[band]
  if (n === 0) return `No test images were shown as ${label}.`
  if (n === 1) return `The 1 test image shown as ${label} ${nPos > 0 ? 'had' : 'did not have'} the condition.`
  if (nPos === 0) return `Of ${formatCount(n)} test images shown as ${label}, none had the condition.`
  if (nPos === n) return `Of ${formatCount(n)} test images shown as ${label}, all ${formatCount(n)} had the condition.`
  return `Of ${formatCount(n)} test images shown as ${label}, ${formatCount(nPos)} (${sharePercent(nPos, n)}) had the condition.`
}

/**
 * "Measured on 1,273 test images from Kermany 2018 OCT and OCTDL: 340 with
 * the condition and 933 without." Null when there are no counts.
 */
export function testImagesSentence(a: Pick<TaskAccuracy, 'nPos' | 'nNeg' | 'testSets'>): string | null {
  if (a.nPos === null || a.nNeg === null || a.nPos + a.nNeg === 0) return null
  const from = a.testSets.length ? ` from ${joinList(a.testSets)}` : ''
  return `Measured on ${formatCount(a.nPos + a.nNeg)} test images${from}: ${formatCount(a.nPos)} with the condition and ${formatCount(a.nNeg)} without.`
}

/** The reasons of `experimental_reason` as a list (split at ";"), first letter capitalized. */
export function experimentalReasons(task: TaskSpec): string[] {
  const r = experimentalReason(task)
  if (!r) return []
  return r
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
}

/** Why a one-class test dataset shows only one measure. */
export function oneClassNote(measures: SourceMeasures): string | null {
  switch (measures) {
    case 'sensitivity':
      return 'Every image here has the condition, so only sensitivity applies. Not part of the headline numbers.'
    case 'specificity':
      return 'No image here has the condition, so only specificity applies. Not part of the headline numbers.'
    case 'none':
      return 'No labelled images for this condition.'
    default:
      return null
  }
}

/** A dataset's caveat (`note`), if given. */
export function datasetNote(d: DatasetSpec): string | null {
  return str(d.note)
}

export interface SourceMetric {
  source: string
  auc: number | null
  qwk: number | null
  referableAuc: number | null
  nPos: number | null
  nNeg: number | null
  n: number | null
}

/** Per test dataset metrics (`metrics.per_source`), if the manifest has them. */
export function perSourceMetrics(metrics: unknown): SourceMetric[] {
  const ps = obj(obj(metrics)?.per_source)
  if (!ps) return []
  return Object.entries(ps).flatMap(([source, raw]) => {
    const m = obj(raw)
    if (!m) return []
    return [
      {
        source,
        auc: num(m.auc),
        qwk: num(m.qwk),
        referableAuc: num(m.referable_auc),
        nPos: num(m.n_pos),
        nNeg: num(m.n_neg),
        n: num(m.n),
      },
    ]
  })
}

/** A numeric metric by name from a task's metrics, or null. */
export function taskMetric(task: TaskSpec, name: string): number | null {
  return num((task.metrics as Record<string, unknown> | null)?.[name])
}

/** Why a task is marked experimental (`experimental_reason`), if given. */
export function experimentalReason(task: TaskSpec): string | null {
  return str((task as unknown as Record<string, unknown>).experimental_reason)
}

export interface ImageCounts {
  train: number | null
  val: number | null
  test: number | null
  total: number | null
}

/** Image counts of a dataset: a single number or a { train, val, test } object. */
export function datasetImages(d: DatasetSpec): ImageCounts | null {
  const raw = d.images as unknown
  const n = num(raw)
  if (n !== null) return { train: null, val: null, test: null, total: n }
  const o = obj(raw)
  if (!o) return null
  const train = num(o.train)
  const val = num(o.val ?? o.validation)
  const test = num(o.test)
  const parts = [train, val, test].filter((x): x is number => x !== null)
  return { train, val, test, total: parts.length ? parts.reduce((a, b) => a + b, 0) : null }
}

/** Plain description of how a dataset was used. */
export function datasetUse(d: DatasetSpec): string {
  const explicit = str(d.use)
  if (explicit) {
    const words: Record<string, string> = { train: 'training', val: 'validation', test: 'testing' }
    return explicit
      .split(/[/,]+/)
      .map((w) => words[w.trim()] ?? w.trim())
      .filter(Boolean)
      .join(', ')
  }
  const c = datasetImages(d)
  if (!c) return 'not stated'
  const uses: string[] = []
  if (c.train) uses.push('training')
  if (c.val) uses.push('validation')
  if (c.test) uses.push('testing')
  if (uses.length === 0) return c.total ? 'see images' : 'not used in this version'
  return uses.join(', ')
}

export interface PretrainedSpec {
  name: string
  license: string | null
  url: string | null
}

/** Pretrained weights the models start from (`manifest.pretrained`), if listed. */
export function pretrainedWeights(manifest: Manifest): PretrainedSpec[] {
  const list = (manifest as Record<string, unknown>).pretrained
  if (!Array.isArray(list)) return []
  return list.flatMap((raw) => {
    const o = obj(raw)
    const name = str(o?.name)
    if (!o || !name) return []
    return [{ name, license: str(o.license), url: str(o.url) }]
  })
}

/** Gate (image type check) metrics, each possibly null. */
export function gateMetrics(manifest: Manifest): { accuracy: number | null; balanced: number | null; n: number | null } {
  const m = obj(manifest.gate.metrics)
  return { accuracy: num(m?.accuracy), balanced: num(m?.balanced_accuracy), n: num(m?.n_test) }
}

/** DR grade metrics, each possibly null. */
export function gradeMetrics(spec: ModelSpec): { qwk: number | null; n: number | null; testSets: string[] } {
  const m = obj(spec.grade?.metrics)
  const sets = Array.isArray(m?.test_sets) ? (m.test_sets as unknown[]).filter((s): s is string => typeof s === 'string') : []
  return { qwk: num(m?.qwk), n: num(m?.n), testSets: sets }
}

/**
 * A threshold (0..1) as a percentage, the way the analyzer shows it
 * (`formatPercent(t, thresholds)`): rounded up onto the 0.1-point grid, so a
 * probability shown below it is always in the lower band, with a whole
 * number written without ".0": "30%", "17.4%", "7.2%".
 */
export function thresholdPercent(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'pending'
  return formatPercent(v, [v]).replace(/\.0+%$/, '%')
}

/** True when any task of the model has at least one measured metric. */
export function hasAnyMetrics(spec: ModelSpec): boolean {
  return spec.tasks.some((t) => num(t.metrics?.auc) !== null)
}
