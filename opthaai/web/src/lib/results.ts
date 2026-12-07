/**
 * Turns a raw ModelResult into what the result screen shows, following the
 * rules of MODEL_INTERFACE.md:
 * - the `abnormal` task is the summary at the top, not part of the disease list;
 * - experimental tasks are never the headline finding unless no
 *   non-experimental task is at or above its `screen` threshold;
 * - the overall band is never lower than the band of a flagged condition
 *   (the heads are fitted separately, so `abnormal` can be Low while one
 *   condition is Likely: the result must not then read as reassuring);
 * - the default heatmap is the highest probability non-abnormal task.
 *
 * By Dr. Saad Islam
 */
import type { ModelResult, TaskResult } from './inference-protocol.ts'
import { ABNORMAL_KEY } from './manifest.ts'
import { BAND_RANK, type Band } from './math.ts'

export interface ResultSummary {
  /** The "any abnormality" summary task, if the model has one. */
  abnormal: TaskResult | null
  /** Disease tasks (no abnormal), sorted by band then probability, highest first. */
  diseases: TaskResult[]
  /** Disease tasks at or above their screen threshold, non-experimental first. */
  flagged: TaskResult[]
  /** The single most important finding, or null when nothing is flagged. */
  headline: TaskResult | null
  /**
   * Overall band: the highest of the abnormal task band and the bands of the
   * flagged non-experimental conditions (experimental ones count only when
   * nothing else is flagged). Drives the summary message and next steps.
   */
  overallBand: Band
  /** True when a flagged condition raised the overall band above the abnormal task band. */
  raisedByCondition: boolean
  /** Key of the task whose heatmap is shown by default. */
  defaultCamKey: string | null
}

function byConcern(a: TaskResult, b: TaskResult): number {
  return BAND_RANK[b.band] - BAND_RANK[a.band] || b.p - a.p
}

export function summarizeResult(result: Pick<ModelResult, 'tasks'>): ResultSummary {
  const abnormal = result.tasks.find((t) => t.key === ABNORMAL_KEY) ?? null
  const diseases = result.tasks.filter((t) => t.key !== ABNORMAL_KEY).sort(byConcern)
  const flaggedMain = diseases.filter((t) => t.band !== 'low' && !t.experimental)
  const flaggedExp = diseases.filter((t) => t.band !== 'low' && t.experimental)
  const headline = flaggedMain[0] ?? flaggedExp[0] ?? null
  const base: Band = abnormal?.band ?? 'low'
  let overallBand = base
  for (const t of flaggedMain.length > 0 ? flaggedMain : flaggedExp) {
    if (BAND_RANK[t.band] > BAND_RANK[overallBand]) overallBand = t.band
  }
  const byP = [...diseases].sort((a, b) => b.p - a.p)
  return {
    abnormal,
    diseases,
    flagged: [...flaggedMain, ...flaggedExp],
    headline,
    overallBand,
    raisedByCondition: !!abnormal && BAND_RANK[overallBand] > BAND_RANK[base],
    defaultCamKey: byP[0]?.key ?? abnormal?.key ?? null,
  }
}
