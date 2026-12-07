/**
 * Model manifest: types, loader and React context.
 *
 * `public/models/manifest.json` is the single source of truth for model files,
 * input sizes, task lists, calibration, thresholds, validation metrics,
 * datasets and sample images. The UI must never hard code any of these.
 * Schema: see opthaai/MODEL_INTERFACE.md, section 4. Metrics may be null
 * (stub models): show them as "pending" (see `formatMetric`).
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

export interface Thresholds {
  /** Below: Low. Chosen for about 90 percent sensitivity on validation data. */
  screen: number
  /** At or above: Likely. Chosen for about 95 percent specificity. */
  high: number
}

export interface TaskMetrics {
  auc: number | null
  auc_ci: [number, number] | null
  sensitivity: number | null
  specificity: number | null
  n_pos: number | null
  n_neg: number | null
  test_sets: string[]
  /** Optional extra metrics a future manifest may add (ppv, npv, ...). */
  [extra: string]: unknown
}

export interface TaskSpec {
  /** Stable key, e.g. "dr", "glaucoma", "abnormal". */
  key: string
  name: string
  description: string
  /**
   * Limited or less reliable validation data (few positives, a single source,
   * few test images or a low AUC bound; see `experimental_reason`): label as
   * experimental, never the headline finding unless nothing else is flagged.
   */
  experimental: boolean
  calibration: Calibration
  thresholds: Thresholds
  metrics: TaskMetrics | null
}

export interface DatasetSpec {
  name: string
  license?: string
  url?: string
  images?: number | null
  /** e.g. "train", "test", "train/test". */
  use?: string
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
