/**
 * Defensive readers for the optional, loosely typed parts of the manifest
 * shown on the model card (per-condition test results, per-dataset metrics,
 * band outcomes, test calibration, validation cut-offs, dataset image counts
 * and notes, pretrained weights, the overall result's test outcomes), plus
 * the plain-language wording built from them. Anything missing or malformed
 * reads as null (or an empty list) so the UI can show "pending" instead of
 * crashing, or printing NaN or "undefined", on an older (stub) or future
 * manifest.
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

/**
 * A condition name marked experimental, the same way on the result cards and
 * the Models page: "Glaucoma (suspect, experimental)", "Retinal detachment
 * (experimental)".
 */
export function nameWithExperimental(name: string, experimental: boolean): string {
  if (!experimental) return name
  return name.endsWith(')') ? `${name.slice(0, -1)}, experimental)` : `${name} (experimental)`
}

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

/**
 * Sensitivity on the images of one diabetic retinopathy severity
 * (`sensitivity_mild` / `sensitivity_referable` of a DR-graded dataset):
 * the rate, its 95 percent range and how many such images there were.
 */
export interface SeverityRate {
  value: number | null
  ci: Interval | null
  n: number | null
}

function severityRate(m: Record<string, unknown>, name: 'mild' | 'referable'): SeverityRate | null {
  const value = num(m[`sensitivity_${name}`])
  const n = count(m[`n_${name}`])
  if (value === null && n === null) return null
  return { value, ci: interval(m[`sensitivity_${name}_ci`]), n }
}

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
  /** DR-graded datasets only: sensitivity on images with mild DR (grade 1). */
  mild: SeverityRate | null
  /** DR-graded datasets only: sensitivity on images with moderate or worse DR (grade 2 or more, needs referral). */
  referable: SeverityRate | null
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
  /**
   * The Possible cut-off was raised to the 80 percent validation
   * specificity point, because at the usual cut-off fewer than 80 percent of
   * the validation images without the condition would have stayed Low.
   * It then catches fewer than 90 percent of those with the condition.
   */
  specFloorApplied: boolean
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
        mild: severityRate(m, 'mild'),
        referable: severityRate(m, 'referable'),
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
    specFloorApplied: op?.specificity_floor_applied === true,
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

/**
 * From this distance on (log-odds), the percentages count as much too high
 * or much too low: at -1 a shown 10 percent matched only about 4 percent of
 * images with the condition, at +1 about 23 percent (calibration in the
 * large: `sigmoid(logit(p) + intercept)`, see `calibratedShare`).
 */
export const CALIBRATION_STRONG_LIMIT = 1

export type CalibrationVerdict = 'much-too-high' | 'too-high' | 'about-right' | 'too-low' | 'much-too-low'

/** Verdict on the calibration intercept, or null when it is not available. */
export function calibrationVerdict(intercept: number | null | undefined): CalibrationVerdict | null {
  if (intercept === null || intercept === undefined || !Number.isFinite(intercept)) return null
  if (intercept <= -CALIBRATION_STRONG_LIMIT) return 'much-too-high'
  if (intercept < -CALIBRATION_LIMIT) return 'too-high'
  if (intercept >= CALIBRATION_STRONG_LIMIT) return 'much-too-low'
  if (intercept > CALIBRATION_LIMIT) return 'too-low'
  return 'about-right'
}

const VERDICT_WORDS: Record<CalibrationVerdict, string> = {
  'much-too-high': 'much too high',
  'too-high': 'somewhat too high',
  'about-right': 'about right',
  'too-low': 'somewhat too low',
  'much-too-low': 'much too low',
}

/** "much too high", "somewhat too high", "about right", "somewhat too low", "much too low", or null. */
export function calibrationWords(cal: Pick<CalibrationStats, 'intercept'> | null | undefined): string | null {
  const v = calibrationVerdict(cal?.intercept)
  return v ? VERDICT_WORDS[v] : null
}

/**
 * A shown percentage `p` (0..1, exclusive) moved by a calibration
 * intercept: roughly how often the condition was really present among
 * images shown with `p` (calibration in the large, ignoring the slope).
 * `calibratedShare(0.1, -1)` is about 0.04.
 */
export function calibratedShare(p: number, intercept: number): number {
  const z = Math.log(p / (1 - p)) + intercept
  return 1 / (1 + Math.exp(-z))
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

// ---------------------------------------------------------------------------
// Diabetic retinopathy by severity (datasets graded on the 5-step scale)
// ---------------------------------------------------------------------------

/** Sensitivity of a task for mild and for moderate or worse diabetic retinopathy on one test dataset. */
export interface SeveritySplit {
  source: string
  /**
   * External: no training or validation images came from this dataset, so it
   * played no part in training or in choosing the cut-offs (Messidor-2).
   */
  external: boolean
  /** The task's AUC on this dataset. */
  auc: number | null
  mild: SeverityRate & { value: number }
  referable: SeverityRate & { value: number }
}

/**
 * The test datasets on which a task's sensitivity is given separately for
 * mild and for moderate or worse diabetic retinopathy (the `dr` and
 * `abnormal` tasks on DR-graded datasets), in the order of the results.
 * `datasets` (`models.<m>.datasets`) tells which of them are external.
 */
export function severitySplits(task: TaskSpec, datasets: readonly DatasetSpec[] = []): SeveritySplit[] {
  const a = taskAccuracy(task)
  const validation = new Set(a.validation?.sources ?? [])
  return a.sources.flatMap((s) => {
    const mild = s.mild?.value ?? null
    const referable = s.referable?.value ?? null
    if (!s.mild || !s.referable || mild === null || referable === null) return []
    const d = datasetForSource(s.name, datasets)
    const c = d ? datasetImages(d) : null
    const external = !validation.has(s.name) && !!c && c.train === 0 && (c.val ?? 0) === 0
    return [{ source: s.name, external, auc: s.auc, mild: { ...s.mild, value: mild }, referable: { ...s.referable, value: referable } }]
  })
}

/**
 * The split to quote in one sentence: an external dataset first (the
 * fairest test), then the one with the most images with mild DR. Null when
 * the task has none.
 */
export function headlineSeveritySplit(task: TaskSpec, datasets: readonly DatasetSpec[] = []): SeveritySplit | null {
  const splits = severitySplits(task, datasets)
  return [...splits].sort((x, y) => Number(y.external) - Number(x.external) || (y.mild.n ?? 0) - (x.mild.n ?? 0))[0] ?? null
}

/** A rate as a whole percentage: 0.2815 gives "28%". */
function wholePercent(v: number): string {
  return `${Math.round(v * 100)}%`
}

/** "the external Messidor-2 test set" or "the IDRiD test images". */
export function severitySetName(split: Pick<SeveritySplit, 'source' | 'external'>): string {
  return split.external ? `the external ${split.source} test set` : `the ${split.source} test images`
}

/**
 * For the Models page: "On the external Messidor-2 test set (not used for
 * training or for choosing the cut-offs), 89% of the images with moderate or
 * worse diabetic retinopathy, the stage that needs referral, were shown as
 * Possible or Likely, but only 28% of those with mild (early) diabetic
 * retinopathy."
 */
export function severitySentence(split: SeveritySplit): string {
  const where = split.external
    ? `On the external ${split.source} test set (not used for training or for choosing the cut-offs)`
    : `On the ${split.source} test images`
  const lower = split.mild.value < split.referable.value - 0.1
  return `${where}, ${wholePercent(split.referable.value)} of the images with moderate or worse diabetic retinopathy, the stage that needs referral, were shown as Possible or Likely, ${lower ? 'but only' : 'and'} ${wholePercent(split.mild.value)} of those with mild (early) diabetic retinopathy.`
}

/**
 * For a diabetic retinopathy result shown as Low: how often mild DR was
 * missed, and that a Low result does not replace diabetic eye screening.
 */
export function severityCaveat(split: SeveritySplit): string {
  const lead =
    split.mild.value < 0.5
      ? 'Mild (early) diabetic retinopathy is often missed'
      : split.mild.value < split.referable.value - 0.1
        ? 'Mild (early) diabetic retinopathy is missed more often than more advanced disease'
        : 'Mild (early) diabetic retinopathy can be missed'
  return `${lead}: on ${severitySetName(split)}, ${wholePercent(split.mild.value)} of the photos with mild diabetic retinopathy were flagged, against ${wholePercent(split.referable.value)} of those with moderate or worse disease. A Low result does not rule out early diabetic retinopathy, so keep up your regular diabetic eye screening.`
}

/**
 * One reason of `experimental_reason` in the site's words: "positive
 * training images" becomes "training images with the condition" (the rest
 * of the site never says "positive").
 */
function plainReason(r: string): string {
  return r
    .replace(/\bpositive (training|test|validation) images?\b/gi, '$1 images with the condition')
    .replace(/\b1 (training|test|validation) images\b/g, '1 $1 image')
}

/** The reasons of `experimental_reason` as a list (split at ";"), in plain words, first letter capitalized. */
export function experimentalReasons(task: TaskSpec): string[] {
  const r = experimentalReason(task)
  if (!r) return []
  return r
    .split(';')
    .map((s) => plainReason(s.trim()))
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
}

/** First letter in lower case, unless the first word is an acronym or a name with inner capitals ("OCTDL", "RFMiD"). */
function lowerFirstWord(s: string): string {
  return /^[A-Z][a-z]*(\s|$)/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s
}

/**
 * The reasons as one sentence without the final full stop: "Only 44
 * training images with the condition; trained on a single data source".
 * Null when the manifest gives no reason.
 */
export function experimentalReasonText(task: TaskSpec): string | null {
  const reasons = experimentalReasons(task)
  if (reasons.length === 0) return null
  return reasons.map((r, i) => (i === 0 ? r : lowerFirstWord(r))).join('; ')
}

/**
 * True when a reason quotes the sensitivity on one dataset ("misses more
 * cases on OCTDL images (sensitivity 77 percent)"), so a sensitivity shown
 * next to it must say that it is across all test images.
 */
export function reasonQuotesDatasetSensitivity(task: TaskSpec): boolean {
  return /\bon .+ images \(sensitivity\b/i.test(experimentalReason(task) ?? '')
}

/**
 * The sensitivity at the Possible cut-off as a count: `found` of the
 * `withCondition` headline test images with the condition were shown as
 * Possible or Likely. Null when the rate or the count is missing.
 */
export function sensitivityCount(task: TaskSpec): { found: number; withCondition: number } | null {
  const m = obj(task.metrics)
  const sens = num(m?.sensitivity)
  const nPos = count(m?.n_pos)
  if (sens === null || nPos === null || nPos === 0 || sens < 0 || sens > 1) return null
  return { found: Math.round(sens * nPos), withCondition: nPos }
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

/** Lower-case words with punctuation trimmed at both ends: "OCTDL:" gives "octdl". */
function words(s: string): string[] {
  return s
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''))
    .filter(Boolean)
}

/**
 * The dataset entry (`models.<m>.datasets`) that a per-dataset result
 * belongs to. Results are keyed by a short name ("OCTDL", "Kermany 2018
 * OCT"), datasets carry a long one ("OCTDL: Optical Coherence Tomography
 * Dataset for Deep Learning", "Kermany et al. 2018, labeled OCT images
 * (v3)"). Matched on a `short_name` or `key` field if the manifest has one,
 * on the exact name, or when every word of the short name is a word of the
 * long one; only when exactly one dataset fits, else null.
 */
export function datasetForSource(source: string, datasets: readonly DatasetSpec[]): DatasetSpec | null {
  const s = source.trim()
  if (!s) return null
  const one = (list: readonly DatasetSpec[]) => (list.length === 1 ? list[0] : null)
  const byField = one(datasets.filter((d) => str(d.short_name) === s || str(d.key) === s))
  if (byField) return byField
  const exact = one(datasets.filter((d) => typeof d.name === 'string' && d.name.trim() === s))
  if (exact) return exact
  const want = words(s)
  if (want.length === 0) return null
  return one(
    datasets.filter((d) => {
      if (typeof d.name !== 'string') return false
      const have = new Set(words(d.name))
      return want.every((w) => have.has(w))
    }),
  )
}

/** A dataset caveat, under the name the results use (`source`) and the dataset's full name. */
export interface DatasetNoteRef {
  source: string
  dataset: string
  note: string
}

export interface ModelDatasetNotes {
  /** Result name ("OCTDL") to the note of its dataset. */
  bySource: Record<string, DatasetNoteRef>
  /** Notes of datasets that no result name could be matched to: show them with every condition. */
  unmatched: DatasetNoteRef[]
}

/** Every dataset name a model's results use: per-dataset results, test sets and validation sources. */
function sourceNames(spec: Pick<ModelSpec, 'tasks'>): string[] {
  const names = new Set<string>()
  for (const t of Array.isArray(spec.tasks) ? spec.tasks : []) {
    const m = obj(t?.metrics)
    for (const n of [...strList(m?.test_sets), ...strList(m?.other_test_sets), ...Object.keys(obj(m?.per_source) ?? {})]) names.add(n)
    for (const n of strList(obj((t as unknown as Record<string, unknown> | null)?.validation)?.sources)) names.add(n)
  }
  return [...names]
}

/** The dataset notes of a model, matched to the names its results use. */
export function modelDatasetNotes(spec: Pick<ModelSpec, 'tasks' | 'datasets'>): ModelDatasetNotes {
  const datasets = Array.isArray(spec.datasets) ? spec.datasets.filter((d) => obj(d) !== null) : []
  const bySource: Record<string, DatasetNoteRef> = {}
  const used = new Set<DatasetSpec>()
  for (const source of sourceNames(spec)) {
    const d = datasetForSource(source, datasets)
    if (!d) continue
    used.add(d)
    const note = datasetNote(d)
    if (note) bySource[source] = { source, dataset: d.name, note }
  }
  const unmatched = datasets.flatMap((d) => {
    const note = datasetNote(d)
    return note && !used.has(d) ? [{ source: String(d.name), dataset: String(d.name), note }] : []
  })
  return { bySource, unmatched }
}

/** The notes of these result names, in their order, each dataset once. */
export function notesFor(sources: readonly string[], notes: ModelDatasetNotes): DatasetNoteRef[] {
  const seen = new Set<string>()
  return sources.flatMap((s) => {
    const n = notes.bySource[s]
    if (!n || seen.has(n.dataset)) return []
    seen.add(n.dataset)
    return [n]
  })
}

/** True when any dataset of the manifest has a note. */
export function hasDatasetNotes(manifest: Manifest): boolean {
  return (['fundus', 'oct'] as const).some((k) =>
    (Array.isArray(manifest.models[k]?.datasets) ? manifest.models[k].datasets : []).some((d) => obj(d) !== null && datasetNote(d) !== null),
  )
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

/**
 * A condition's name inside a sentence: first letter in lower case unless it
 * is an acronym ("glaucoma (suspect)", "AMD"); the summary task reads "the
 * fundus any-abnormality score".
 */
export function conditionNoun(kind: ModelKind, task: Pick<TaskSpec, 'key' | 'name'>): string {
  if (task.key === 'abnormal') return `the ${kind === 'oct' ? 'OCT' : 'fundus'} any-abnormality score`
  return lowerFirstWord(task.name)
}

/**
 * Conditions whose Possible cut-off was raised to the 80 percent validation
 * specificity point (`validation.operating_points.specificity_floor_applied`),
 * fundus first, as nouns for a sentence.
 */
export function specificityFloorConditions(manifest: Pick<Manifest, 'models'>): string[] {
  return (['fundus', 'oct'] as const).flatMap((kind) => {
    const tasks = manifest.models[kind]?.tasks
    return (Array.isArray(tasks) ? tasks : []).flatMap((t) =>
      taskAccuracy(t).validation?.specFloorApplied ? [conditionNoun(kind, t)] : [],
    )
  })
}

/** True when any task of the model has at least one measured metric. */
export function hasAnyMetrics(spec: ModelSpec): boolean {
  return spec.tasks.some((t) => num(t.metrics?.auc) !== null)
}

// ---------------------------------------------------------------------------
// Overall result: how often it was Low, Possible or Likely on test images
// ---------------------------------------------------------------------------

/** Test images of one group (without or with a condition) per overall band. */
export interface OverallGroup {
  n: number
  low: number
  possible: number
  likely: number
  /** Low results that listed at least one borderline (Possible) condition; null when not given. */
  lowWithBorderline: number | null
}

export interface OverallSource {
  name: string
  noCondition: OverallGroup | null
  condition: OverallGroup | null
}

/** Of `n` test images of one group, `lowWithBorderline` got a Low overall result that listed this condition as borderline. */
export interface BorderlineCount {
  n: number
  lowWithBorderline: number
}

/**
 * For one condition (`overall.borderline_by_condition.<key>`): how often a
 * Low overall result listed it as a borderline finding, in test images
 * without any condition and in test images with this condition.
 */
export interface ConditionBorderline {
  noCondition: BorderlineCount
  condition: BorderlineCount
}

/**
 * Test outcomes of the overall result (`models.<m>.overall`, written by
 * training/evaluate.py `overall_outcomes()`): pooled over `testSets` and per
 * dataset. "Without a condition" and "with a condition" follow each test
 * image's any-abnormality label.
 */
export interface OverallOutcomes {
  /** The rule in words, as the manifest gives it. */
  rule: string | null
  testSets: string[]
  noCondition: OverallGroup
  condition: OverallGroup
  perSource: OverallSource[]
  /** Per condition key; empty when the manifest does not give them. */
  byCondition: Record<string, ConditionBorderline>
}

/** `{ n, low_with_borderline }` with whole counts, n > 0 and the count at most n; else null. */
function borderlineCount(v: unknown): BorderlineCount | null {
  const o = obj(v)
  const n = count(o?.n)
  const k = count(o?.low_with_borderline)
  return n !== null && k !== null && n > 0 && k <= n ? { n, lowWithBorderline: k } : null
}

/** One group's counts; null unless the band counts are whole numbers that add up to `n` (> 0). */
function overallGroup(v: unknown): OverallGroup | null {
  const o = obj(v)
  if (!o) return null
  const n = count(o.n)
  const low = count(o.low)
  const possible = count(o.possible)
  const likely = count(o.likely)
  if (n === null || low === null || possible === null || likely === null || n === 0) return null
  if (low + possible + likely !== n) return null
  const border = count(o.low_with_borderline)
  return { n, low, possible, likely, lowWithBorderline: border !== null && border <= low ? border : null }
}

/**
 * The overall result's test outcomes of a model, or null when the manifest
 * has none (older and stub manifests) or they are malformed: then nothing is
 * shown, never invented numbers.
 */
export function overallOutcomes(spec: Pick<ModelSpec, 'overall'> | null | undefined): OverallOutcomes | null {
  const o = obj(spec?.overall)
  if (!o) return null
  const noCondition = overallGroup(o.no_condition)
  const condition = overallGroup(o.condition)
  if (!noCondition || !condition) return null
  const ps = obj(o.per_source)
  const perSource = ps
    ? Object.entries(ps).flatMap(([name, raw]) => {
        const e = obj(raw)
        const a = overallGroup(e?.no_condition)
        const b = overallGroup(e?.condition)
        return a || b ? [{ name, noCondition: a, condition: b }] : []
      })
    : []
  const byCondition: Record<string, ConditionBorderline> = {}
  for (const [key, raw] of Object.entries(obj(o.borderline_by_condition) ?? {})) {
    const a = borderlineCount(obj(raw)?.no_condition)
    const b = borderlineCount(obj(raw)?.condition)
    if (a && b) byCondition[key] = { noCondition: a, condition: b }
  }
  return { rule: str(o.rule), testSets: strList(o.test_sets), noCondition, condition, perSource, byCondition }
}

/** Largest relative error allowed when a share is said per 10 ("about 1 in 10" for 13 percent would be 23 percent off). */
const PER_10_MAX_ERROR = 0.15

/**
 * How often `k` of `n` happened, in words a lay reader can picture: "about 8
 * in 10", "about 13 in 100", "more than 9 in 10", "fewer than 1 in 100",
 * "none" or "all". Never rounds to all or none when it is not. Said per 10
 * only from 20 percent up and when the rounding is off by at most 15 percent
 * of the share (so 13 percent is "about 13 in 100", never "about 1 in 10",
 * and 25 percent "about 25 in 100"); otherwise per 100. Null when the counts
 * make no sense (n is 0, or k is outside 0..n). `per` 100 always counts per
 * 100 ("about 11 in 100"), for comparing two small shares.
 */
export function frequencyWords(k: number, n: number, per: 10 | 100 = 10): string | null {
  if (!(n > 0) || !(k >= 0) || k > n || !Number.isFinite(k) || !Number.isFinite(n)) return null
  if (k === 0) return 'none'
  if (k === n) return 'all'
  const r = k / n
  if (per === 10) {
    if (r >= 0.95) return 'more than 9 in 10'
    const tens = Math.round(r * 10)
    if (r >= 0.2 && Math.abs(tens / 10 - r) / r <= PER_10_MAX_ERROR) return `about ${tens} in 10`
  }
  if (r >= 0.995) return 'more than 99 in 100'
  return r >= 0.01 ? `about ${Math.round(r * 100)} in 100` : 'fewer than 1 in 100'
}

/**
 * The scale for shares said together (two or more, as [count, total]): per
 * 100 when any is under 20 percent (and so said per 100 anyway), so that
 * shares that are compared are never said on different scales ("about 80 in
 * 100 ... but also about 13 in 100", "about 22 in 100 ... about 9 in 100",
 * never "about 2 in 10 ... about 9 in 100"); otherwise per 10.
 */
export function sharedScale(...shares: ReadonlyArray<readonly [number, number]>): 10 | 100 {
  return shares.some(([k, n]) => (n > 0 ? k / n : 0) < 0.2) ? 100 : 10
}

/** "2,171 of 2,724". */
export function countOf(k: number, n: number): string {
  return `${formatCount(k)} of ${formatCount(n)}`
}

/**
 * A group of eyes with how often, and the counts: "about 8 in 10 eyes
 * without any condition (2,171 of 2,724)", "none of the eyes with a
 * condition (0 of 750)". Null when the counts make no sense.
 */
export function eyesPhrase(k: number, n: number, who: string, per: 10 | 100 = 10): string | null {
  const words = frequencyWords(k, n, per)
  if (!words) return null
  const of = countOf(k, n)
  if (words === 'none' || words === 'all') return `${words} of the ${who} (${of})`
  return `${words} ${who} (${of})`
}

/** The share as a percentage with one decimal and the count, for tables: "79.7% (2,171)". */
export function sharePercentCount(k: number, n: number): string {
  return n > 0 ? `${formatMetric(k / n, 'percent')} (${formatCount(k)})` : 'pending'
}

/**
 * Test datasets of the overall result whose graders looked for one condition
 * only (manifest dataset field `graded_only_for`, e.g. the diabetic
 * retinopathy grading sets APTOS 2019, IDRiD and Messidor-2): there "without
 * any condition" means only that this condition was not found. Grouped by
 * that condition, with the number of pooled test images without any
 * condition that come from these datasets. Empty without such datasets or
 * without overall numbers.
 */
export interface LimitedGrading {
  /** "diabetic retinopathy". */
  gradedFor: string
  /** Result names of the datasets ("APTOS 2019"). */
  sets: string[]
  /** Test images without any condition from these datasets. */
  noCondition: number
}

export function limitedGrading(spec: Pick<ModelSpec, 'overall' | 'datasets'> | null | undefined): LimitedGrading[] {
  const o = overallOutcomes(spec)
  if (!o || !spec) return []
  const datasets = Array.isArray(spec.datasets) ? spec.datasets.filter((d) => obj(d) !== null) : []
  const groups = new Map<string, LimitedGrading>()
  for (const s of o.perSource) {
    if (o.testSets.length > 0 && !o.testSets.includes(s.name)) continue
    const what = str(datasetForSource(s.name, datasets)?.graded_only_for)
    if (!what) continue
    const g = groups.get(what) ?? { gradedFor: what, sets: [], noCondition: 0 }
    g.sets.push(s.name)
    g.noCondition += s.noCondition?.n ?? 0
    groups.set(what, g)
  }
  return [...groups.values()]
}

/**
 * A Low result with a borderline finding counts as more common in test
 * images with that condition only from this many times its share in images
 * without any condition. Smaller differences are within the noise of these
 * test sets (glaucoma: 113 of 720 against 416 of 2,724, 15.7 against 15.3
 * percent) and are described as about as common, never as pointing towards
 * the condition.
 */
export const BORDERLINE_MORE_COMMON_RATIO = 1.25

/**
 * How a Low result with this borderline finding compared between test images
 * with the condition and test images without any condition: 'more' (at least
 * `BORDERLINE_MORE_COMMON_RATIO` times as common with the condition),
 * 'similar' (within that ratio either way), 'less', or 'none' (it came up in
 * neither group).
 */
export function compareBorderline(b: ConditionBorderline): 'more' | 'similar' | 'less' | 'none' {
  const k0 = b.noCondition.lowWithBorderline
  const k1 = b.condition.lowWithBorderline
  if (k0 === 0 && k1 === 0) return 'none'
  const r0 = k0 / b.noCondition.n
  const r1 = k1 / b.condition.n
  if (k1 > 0 && r1 >= r0 * BORDERLINE_MORE_COMMON_RATIO) return 'more'
  if (k1 > 0 && r1 * BORDERLINE_MORE_COMMON_RATIO >= r0) return 'similar'
  return 'less'
}

/**
 * The conditions of a model for which a Low result with that condition as a
 * borderline finding was more common in test images with the condition than
 * in test images without any condition (`overall.borderline_by_condition`,
 * `compareBorderline` 'more'), in the model's task order: for these a
 * borderline finding points towards the condition rather than away from it.
 */
export function borderlineMoreCommonWithCondition(spec: Pick<ModelSpec, 'overall' | 'tasks'> | null | undefined): TaskSpec[] {
  const o = overallOutcomes(spec)
  if (!o || !spec || !Array.isArray(spec.tasks)) return []
  return spec.tasks.filter((t) => {
    const b = o.byCondition[t.key]
    return !!b && compareBorderline(b) === 'more'
  })
}
