/**
 * Defensive readers for the optional, loosely typed parts of the manifest
 * shown on the model card (per-dataset metrics, dataset image counts,
 * pretrained weights). Anything missing or malformed reads as null so the UI
 * can show "pending" instead of crashing on a future manifest.
 * By Dr. Saad Islam
 */
import type { DatasetSpec, Manifest, ModelSpec, TaskSpec } from '../../lib/manifest.ts'
import { formatPercent } from '../../lib/math.ts'

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function obj(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null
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
