/**
 * Model manifest: types, loader and React context.
 *
 * `public/models/manifest.json` is the single source of truth for model files,
 * input sizes, task lists, calibration, thresholds, validation metrics,
 * datasets and sample images. The UI must never hard code any of these.
 * Schema: see opthaai/MODEL_INTERFACE.md, section 4. Metrics may be null
 * (stub models): show them as "pending" (see `formatMetric`). The overall
 * result's test outcomes (`models.<m>.overall`) may be absent the same way.
 *
 * By Dr. Saad Islam
 */
import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from 'react'
import { ORT_WASM_BYTES } from './runtime.ts'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Modalities with a disease model. */
export type ModelKind = 'fundus' | 'oct'
/** Labels the gate model can output. */
export type GateLabel = 'fundus' | 'oct' | 'other'
/** Every ONNX model of the site. */
export type AnyModelKind = ModelKind | 'gate'

export interface Calibration {
  /** Slope: p = sigmoid(a * z + b). */
  a: number
  /** Intercept. */
  b: number
}

/**
 * Band cut-offs on the calibrated probability `p`, chosen per task on the
 * validation images (training/evaluate.py, `thresholds()`):
 * `p < screen` is Low, `screen <= p < high` is Possible, `p >= high` is Likely.
 *
 * Starting points: `sens90`, the highest cut-off that keeps at least 90
 * percent validation sensitivity, and `spec95`, the lowest that gives about
 * 95 percent validation specificity. `screen` is the lower of the two and
 * `high` the higher (when the classes barely overlap, `spec95` lies below
 * `sens90`). Clamps, so a band never contradicts the percentage shown:
 * `screen` is at most 0.5 (50 percent or more is never Low) and is raised to
 * 0.05 only if validation sensitivity stays at or above 90 percent there;
 * then, if fewer than 80 percent of the validation images without the
 * condition would stay Low, `screen` is raised to the 80 percent specificity
 * point (`operating_points.spec80`, `specificity_floor_applied: true`), at
 * the cost of sensitivity (below 90 percent).
 * `high` is clamped to [0.5, 0.9] (Likely always means at least 50 percent,
 * and 90 percent or more is always Likely). Tasks with too few validation
 * images keep the defaults 0.3 and 0.7.
 */
export interface Thresholds {
  /**
   * Start of Possible. Usually keeps at least about 90 percent sensitivity on
   * validation images; lower when the 80 percent specificity floor was
   * applied (see `OperatingPoints.specificity_floor_applied`). At most 0.5.
   */
  screen: number
  /** Start of Likely. Targets about 95 percent specificity on validation images; within [0.5, 0.9]. */
  high: number
}

/** A 95 percent confidence interval `[lower, upper]` (bootstrap for AUC, Wilson for rates). */
export type Interval = [number, number]

/**
 * Calibration of the percentages on test images (training/evaluate.py,
 * `calibration_stats()`): a perfectly calibrated model has intercept 0 and
 * slope 1. A negative intercept means the percentages were too high on
 * these images, a positive one that they were too low. Intercept and slope
 * are null with fewer than 5 images with or without the condition.
 */
export interface TestCalibration {
  /** Mean squared error of the probabilities (0 is perfect). */
  brier?: number | null
  /** Calibration in the large, on the log-odds scale. */
  intercept?: number | null
  /** Calibration slope (below 1: too extreme, above 1: too timid). */
  slope?: number | null
}

/** Test images in one band and how many of them had the condition. */
export interface BandCount {
  n: number
  n_pos: number
}

/** Test outcome per band (`metrics.bands`). */
export interface BandOutcomes {
  low?: BandCount | null
  possible?: BandCount | null
  likely?: BandCount | null
}

/**
 * Sensitivity and specificity at the Possible cut-off (`screen`) with Wilson
 * 95 percent intervals, and at the Likely cut-off (`high`, suffix `_high`).
 * A rate is absent when there were no images of that class.
 */
export interface RateMetrics {
  sensitivity?: number | null
  sensitivity_ci?: Interval | null
  sensitivity_high?: number | null
  specificity?: number | null
  specificity_ci?: Interval | null
  specificity_high?: number | null
}

/**
 * Results on one test dataset (`metrics.per_source[<dataset name>]`).
 * `informative` datasets have images both with and without the condition
 * and are part of the headline numbers; the others (`other_test_sets`) only
 * have sensitivity (all images have the condition) or specificity (none do).
 * AUC, its interval and the test calibration need at least 5 images of each
 * class. The DR grade uses the same map with `qwk` and `referable_auc`.
 *
 * On datasets graded for DR severity, the `dr` and `abnormal` tasks also
 * give the sensitivity at the Possible cut-off for mild DR (grade 1,
 * `sensitivity_mild`, `_ci`, `n_mild`) and for moderate or worse DR (grade 2
 * or more, the stage that needs referral: `sensitivity_referable`, `_ci`,
 * `n_referable`). The pooled sensitivity hides how often mild DR is missed.
 */
export interface SourceMetrics extends RateMetrics {
  n_pos?: number | null
  n_neg?: number | null
  informative?: boolean
  auc?: number | null
  auc_ci?: Interval | null
  test_calibration?: TestCalibration | null
  sensitivity_mild?: number | null
  sensitivity_mild_ci?: Interval | null
  n_mild?: number | null
  sensitivity_referable?: number | null
  sensitivity_referable_ci?: Interval | null
  n_referable?: number | null
  [extra: string]: unknown
}

/**
 * Test metrics of a task. The headline numbers use only the datasets in
 * `test_sets` (those with both images with and without the condition);
 * one-class datasets are listed in `other_test_sets` and reported in
 * `per_source` only. Everything except the original minimal fields is
 * optional: older and stub manifests do not have it.
 */
export interface TaskMetrics extends RateMetrics {
  auc: number | null
  auc_ci: Interval | null
  sensitivity: number | null
  specificity: number | null
  n_pos: number | null
  n_neg: number | null
  test_sets: string[]
  /** One-class test datasets, reported per dataset only. */
  other_test_sets?: string[]
  /** Training images with the condition. */
  n_train_pos?: number | null
  test_calibration?: TestCalibration | null
  bands?: BandOutcomes | null
  /** Keyed by the dataset's short name (e.g. "OCTDL", "Kermany 2018 OCT"). */
  per_source?: Record<string, SourceMetrics> | null
  /** Optional extra metrics a future manifest may add (ppv, npv, ...). */
  [extra: string]: unknown
}

/**
 * Validation sensitivity and specificity at the final cut-offs, and the raw
 * starting points (see `Thresholds`): `sens90` (90 percent sensitivity),
 * `spec95` (95 percent specificity) and `spec80` (80 percent specificity).
 * `screen_floor_applied`: `screen` was raised to 0.05.
 * `specificity_floor_applied`: fewer than 80 percent of the validation
 * images without the condition would have stayed Low, so `screen` was
 * raised to `spec80`; `sensitivity` is then below 90 percent.
 */
export interface OperatingPoints {
  sens90?: number | null
  spec95?: number | null
  spec80?: number | null
  screen_floor_applied?: boolean
  specificity_floor_applied?: boolean
  sensitivity?: number | null
  specificity?: number | null
  sensitivity_high?: number | null
  specificity_high?: number | null
}

/** The validation images that calibration and cut-offs were fitted on (`tasks[].validation`). */
export interface ValidationSpec {
  n_pos?: number | null
  n_neg?: number | null
  /**
   * Share of validation images with the condition. Not that of any real
   * population: the percentages are calibrated to this mix.
   */
  prevalence?: number | null
  /** Datasets of the validation images used. */
  sources?: string[]
  /**
   * "informative": only datasets with both classes were used; "all": too
   * few such images, so every validation image with a label was used.
   */
  calibration_sources?: string
  /** Null when there were too few validation images (defaults 0.3 and 0.7 used). */
  operating_points?: OperatingPoints | null
  [extra: string]: unknown
}

export interface TaskSpec {
  /** Stable key, e.g. "dr", "glaucoma", "abnormal". */
  key: string
  name: string
  description: string
  /**
   * Limited or less reliable data: few images with the condition for
   * training or testing, a single training source, a low AUC bound, or
   * clearly worse results on any one test dataset (see
   * `experimental_reason`). Label as experimental, never the headline
   * finding unless no non-experimental task is above `screen`.
   */
  experimental: boolean
  /**
   * Plain reason(s) for `experimental`, joined with "; ", e.g. "misses more
   * cases on OCTDL images (sensitivity 77 percent)". Empty when not experimental.
   */
  experimental_reason?: string
  calibration: Calibration
  thresholds: Thresholds
  /** Validation images used for calibration and cut-offs (absent in older manifests). */
  validation?: ValidationSpec | null
  metrics: TaskMetrics | null
}

/** Image counts of a dataset per split. */
export interface DatasetImages {
  train?: number | null
  val?: number | null
  test?: number | null
}

export interface DatasetSpec {
  name: string
  license?: string
  url?: string
  /** A total, or counts per split. */
  images?: number | DatasetImages | null
  /** e.g. "train", "test", "train/test". */
  use?: string
  /** A caveat about the dataset, e.g. that it was split per image because it has no patient IDs. */
  note?: string
  /**
   * Set when the graders looked for one condition only, e.g. "diabetic
   * retinopathy" for DR grading sets: there an image "without any condition"
   * only had no DR found.
   */
  graded_only_for?: string
  [extra: string]: unknown
}

export interface GradeSpec {
  labels: string[]
  metrics: { qwk: number | null; test_sets: string[]; [extra: string]: unknown } | null
}

export interface ModelOutputs {
  logits: string
  cam: string
  /** Fundus only: DR grade logits output name. */
  grade?: string
}

/**
 * How often test images of one group got each overall result
 * (`overall.no_condition` / `overall.condition`): `n` images, of which `low`,
 * `possible` and `likely` got that overall band, and `low_with_borderline`
 * the Low results that listed at least one borderline (Possible) condition.
 */
export interface OverallGroupCounts {
  n?: number | null
  low?: number | null
  possible?: number | null
  likely?: number | null
  low_with_borderline?: number | null
  [extra: string]: unknown
}

/**
 * Test outcomes of the overall result shown at the top of a result
 * (training/evaluate.py, `overall_outcomes()`; MODEL_INTERFACE.md, "Overall
 * result"). The overall band is the band of the `abnormal` task, raised to
 * Likely when any single condition is Likely; a condition in the Possible
 * band does not raise it (it is a borderline finding). "Without a condition"
 * and "with a condition" follow the `abnormal` label of the test image.
 * Pooled over `test_sets` (datasets with images both with and without a
 * condition) and per dataset in `per_source`. Absent in older and stub
 * manifests: show "pending" and never invent numbers.
 */
export interface OverallOutcomesSpec {
  /** The rule in words, e.g. "abnormal band, raised to likely when any condition is likely". */
  rule?: string | null
  test_sets?: string[] | null
  no_condition?: OverallGroupCounts | null
  condition?: OverallGroupCounts | null
  per_source?: Record<string, { no_condition?: OverallGroupCounts | null; condition?: OverallGroupCounts | null }> | null
  /**
   * Per condition key, pooled over `test_sets`: of the images without any
   * condition and of the images with this condition (`n`), how many got a
   * Low overall result that listed this condition as a borderline finding.
   */
  borderline_by_condition?: Record<
    string,
    { no_condition?: { n?: number | null; low_with_borderline?: number | null } | null; condition?: { n?: number | null; low_with_borderline?: number | null } | null }
  > | null
  [extra: string]: unknown
}

export interface ModelSpec {
  file: string
  bytes: number
  size: number
  pipeline: 'fundus' | 'oct'
  input: string
  outputs: ModelOutputs
  cam_size: number
  tasks: TaskSpec[]
  /** Fundus only: DR severity grade head. */
  grade?: GradeSpec
  datasets: DatasetSpec[]
  /** How often the overall result was Low, Possible or Likely on test images (absent in older and stub manifests). */
  overall?: OverallOutcomesSpec | null
  [extra: string]: unknown
}

export interface GateSpec {
  file: string
  bytes: number
  size: number
  pipeline: 'gate'
  input: string
  output: string
  labels: GateLabel[]
  min_confidence: number
  metrics?: { accuracy?: number | null; [extra: string]: unknown } | null
  datasets?: DatasetSpec[]
  [extra: string]: unknown
}

export interface SampleSpec {
  /** Path relative to the site root, e.g. "samples/x.jpg". */
  file: string
  modality: ModelKind
  caption: string
  credit: string
}

export interface Manifest {
  schema: number
  version: string
  /** True while the models are random-weight stubs: show the demo banner. */
  stub: boolean
  author: string
  normalization: { mean: [number, number, number]; std: [number, number, number] }
  gate: GateSpec
  models: Record<ModelKind, ModelSpec>
  samples: SampleSpec[]
  [extra: string]: unknown
}

// ---------------------------------------------------------------------------
// Validation and loading
// ---------------------------------------------------------------------------

function fail(path: string, why: string): never {
  throw new Error(`Invalid model manifest: ${path} ${why}`)
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function checkModel(m: unknown, path: string): void {
  if (!isObj(m)) fail(path, 'is missing')
  if (typeof m.file !== 'string') fail(`${path}.file`, 'must be a string')
  if (typeof m.size !== 'number') fail(`${path}.size`, 'must be a number')
  if (typeof m.input !== 'string') fail(`${path}.input`, 'must be a string')
}

/**
 * Light structural validation (enough to fail fast with a clear message when a
 * malformed manifest is deployed). Fills a few optional fields with defaults.
 */
export function validateManifest(raw: unknown): Manifest {
  if (!isObj(raw)) fail('root', 'must be an object')
  if (typeof raw.schema !== 'number') fail('schema', 'must be a number')
  if (raw.schema !== 1) console.warn(`[OpthaAI] manifest schema ${String(raw.schema)} is newer than this site (1)`)
  checkModel(raw.gate, 'gate')
  const gate = raw.gate as Record<string, unknown>
  if (!Array.isArray(gate.labels)) fail('gate.labels', 'must be an array')
  if (!isObj(raw.models)) fail('models', 'must be an object')
  for (const kind of ['fundus', 'oct'] as const) {
    const m = (raw.models as Record<string, unknown>)[kind]
    checkModel(m, `models.${kind}`)
    const spec = m as Record<string, unknown>
    if (!Array.isArray(spec.tasks) || spec.tasks.length === 0) fail(`models.${kind}.tasks`, 'must be a non-empty array')
    if (!isObj(spec.outputs)) fail(`models.${kind}.outputs`, 'must be an object')
    spec.tasks.forEach((t: unknown, i: number) => {
      const p = `models.${kind}.tasks[${i}]`
      if (!isObj(t)) fail(p, 'must be an object')
      if (typeof t.key !== 'string') fail(`${p}.key`, 'must be a string')
      if (!isObj(t.calibration)) t.calibration = { a: 1, b: 0 }
      if (!isObj(t.thresholds)) fail(`${p}.thresholds`, 'must be an object')
      if (typeof t.experimental !== 'boolean') t.experimental = false
      if (typeof t.description !== 'string') t.description = ''
      if (typeof t.name !== 'string') t.name = t.key
      if (t.metrics === undefined) t.metrics = null
    })
    if (!Array.isArray(spec.datasets)) spec.datasets = []
  }
  if (!Array.isArray(raw.samples)) raw.samples = []
  if (!isObj(raw.normalization)) {
    raw.normalization = { mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225] }
  }
  if (typeof raw.stub !== 'boolean') raw.stub = false
  if (typeof raw.version !== 'string') raw.version = String(raw.version ?? '0')
  if (typeof raw.author !== 'string') raw.author = 'By Dr. Saad Islam'
  if (typeof gate.min_confidence !== 'number') gate.min_confidence = 0.6
  return raw as unknown as Manifest
}

/** URL of the manifest, honouring Vite's base path. */
export function manifestUrl(): string {
  return `${import.meta.env.BASE_URL}models/manifest.json`
}

/** URL of a model file, cache-busted with the manifest version. */
export function modelUrl(manifest: Pick<Manifest, 'version'>, file: string, base = import.meta.env.BASE_URL): string {
  return `${base}models/${file}?v=${encodeURIComponent(manifest.version)}`
}

/** URL of a public asset given relative to the site root (e.g. a sample). */
export function publicUrl(path: string, base = import.meta.env.BASE_URL): string {
  return `${base}${path.replace(/^\/+/, '')}`
}

let cache: Promise<Manifest> | null = null

/**
 * Fetches and validates the manifest once per page load (memoised).
 * Pass `force` to refetch (for example after an error).
 */
export function loadManifest(force = false): Promise<Manifest> {
  if (!cache || force) {
    cache = fetch(manifestUrl(), { cache: 'no-cache' })
      .then(async (r) => {
        if (!r.ok) throw new Error(`Could not load the model manifest (HTTP ${r.status})`)
        return validateManifest(await r.json())
      })
      .catch((e: unknown) => {
        cache = null
        throw e instanceof Error ? e : new Error(String(e))
      })
  }
  return cache
}

// ---------------------------------------------------------------------------
// Helpers for the UI
// ---------------------------------------------------------------------------

/** Key of the overall "any abnormality" task. */
export const ABNORMAL_KEY = 'abnormal'

/** Disease tasks of a model, without the summary `abnormal` task, in manifest order. */
export function diseaseTasks(spec: ModelSpec): TaskSpec[] {
  return spec.tasks.filter((t) => t.key !== ABNORMAL_KEY)
}

/** The summary "any abnormality" task, if the model has one. */
export function abnormalTask(spec: ModelSpec): TaskSpec | undefined {
  return spec.tasks.find((t) => t.key === ABNORMAL_KEY)
}

/** Human label of a modality. */
export function modalityLabel(kind: GateLabel | AnyModelKind): string {
  switch (kind) {
    case 'fundus':
      return 'Retinal fundus photo'
    case 'oct':
      return 'OCT B-scan'
    case 'gate':
      return 'Image type check'
    default:
      return 'Other image'
  }
}

/**
 * Formats a metric for display. Null or undefined become "pending".
 * `kind: 'percent'` renders 0.912 as "91.2%", `'decimal'` as "0.912".
 */
export function formatMetric(
  v: number | null | undefined,
  kind: 'decimal' | 'percent' | 'integer' = 'decimal',
  digits = kind === 'percent' ? 1 : 3,
): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'pending'
  if (kind === 'percent') return `${(v * 100).toFixed(digits)}%`
  if (kind === 'integer') return Math.round(v).toLocaleString('en-US')
  return v.toFixed(digits)
}

/** Formats a confidence interval, or "pending". */
export function formatCI(ci: [number, number] | null | undefined, digits = 3): string {
  if (!ci || ci.length !== 2 || !ci.every((x) => Number.isFinite(x))) return 'pending'
  return `${ci[0].toFixed(digits)} to ${ci[1].toFixed(digits)}`
}

/** Formats a byte count as "15.3 MB". */
export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || !Number.isFinite(bytes)) return 'unknown size'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Total download size of all models in bytes. */
export function totalModelBytes(m: Manifest): number {
  return (m.gate.bytes || 0) + (m.models.fundus.bytes || 0) + (m.models.oct.bytes || 0)
}

/** Everything the first analyses download: the three models plus the AI engine (WebAssembly runtime). */
export function totalDownloadBytes(m: Manifest): number {
  return totalModelBytes(m) + ORT_WASM_BYTES
}

// ---------------------------------------------------------------------------
// React context
// ---------------------------------------------------------------------------

export interface ManifestState {
  manifest: Manifest | null
  loading: boolean
  error: Error | null
  /** Retry after an error. */
  reload: () => void
}

const ManifestContext = createContext<ManifestState | null>(null)

/** Loads the manifest once and provides it to the tree. */
export function ManifestProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Omit<ManifestState, 'reload'>>({
    manifest: null,
    loading: true,
    error: null,
  })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    loadManifest(attempt > 0)
      .then((manifest) => {
        if (alive) setState({ manifest, loading: false, error: null })
      })
      .catch((error: Error) => {
        if (alive) setState({ manifest: null, loading: false, error })
      })
    return () => {
      alive = false
    }
  }, [attempt])

  const value: ManifestState = {
    ...state,
    reload: () => {
      setState({ manifest: null, loading: true, error: null })
      setAttempt((a) => a + 1)
    },
  }
  return createElement(ManifestContext.Provider, { value }, children)
}

/** Access `{ manifest, loading, error, reload }`. Must be used inside ManifestProvider. */
export function useManifest(): ManifestState {
  const ctx = useContext(ManifestContext)
  if (!ctx) throw new Error('useManifest must be used inside <ManifestProvider>')
  return ctx
}
