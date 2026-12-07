/**
 * Turns a raw ModelResult into what the result screen shows, following the
 * rules of MODEL_INTERFACE.md:
 * - the `abnormal` task is the summary at the top, not part of the disease list;
 * - the overall band is the band of the `abnormal` task, raised to Likely when
 *   any single condition (experimental or not) is Likely: the heads are fitted
 *   separately, so `abnormal` can be Low while one condition is Likely, and the
 *   result must not then read as reassuring. The same rule as
 *   training/evaluate.py `overall_band()`, whose test outcomes the manifest
 *   publishes (`models.<m>.overall`);
 * - a condition in the Possible band does NOT raise the overall band: it is a
 *   borderline finding. Every condition's Possible cut-off is tuned for about
 *   90 percent sensitivity, so with a dozen conditions most healthy eyes cross
 *   at least one of them; raising the overall band for each made an overall
 *   Possible more common in healthy eyes than in eyes with a condition;
 * - without an `abnormal` task the overall band is the highest condition band;
 * - experimental tasks are never the headline finding unless no
 *   non-experimental task is at or above its `screen` threshold;
 * - the default heatmap is the highest probability non-abnormal task.
 *
 * By Dr. Saad Islam
 */
import type { ModelResult, TaskResult } from './inference-protocol.ts'
import { ABNORMAL_KEY } from './manifest.ts'
import { BAND_RANK, type Band } from './math.ts'

/** The overall rule in words (the `rule` of the manifest's `overall` entry and of the JSON report). */
export const OVERALL_RULE = 'abnormal band, raised to likely when any condition is likely'
/** The rule in words for a model without an `abnormal` task. */
export const OVERALL_RULE_NO_ABNORMAL = 'highest condition band'

/** The rule that set this summary's overall band, in words. */
export function overallRuleOf(summary: Pick<ResultSummary, 'abnormal'>): string {
  return summary.abnormal ? OVERALL_RULE : OVERALL_RULE_NO_ABNORMAL
}

export interface ResultSummary {
  /** The "any abnormality" summary task, if the model has one. */
  abnormal: TaskResult | null
  /** Disease tasks (no abnormal), sorted by band then probability, highest first. */
  diseases: TaskResult[]
  /**
   * Disease tasks at or above their screen threshold (Possible or Likely),
   * non-experimental first, each group by band then probability.
   */
  flagged: TaskResult[]
  /** Disease tasks in the Likely band, non-experimental first, highest probability first. */
  likely: TaskResult[]
  /**
   * Borderline findings: disease tasks in the Possible band, non-experimental
   * first, highest probability first. They do not raise the overall band.
   */
  borderline: TaskResult[]
  /**
   * The single most important finding, or null when nothing is flagged: the
   * highest-concern flagged condition (Likely before Possible, then the
   * probability), non-experimental before experimental. An experimental
   * condition is the headline only when no non-experimental condition is at
   * or above its Possible cut-off.
   */
  headline: TaskResult | null
  /**
   * Overall band: the band of the abnormal task, raised to Likely when any
   * disease task is Likely (without an abnormal task: the highest disease
   * band). Drives the summary message and next steps.
   */
  overallBand: Band
  /** True when a Likely condition raised the overall band above the abnormal task band (the conditions are in `likely`). */
  raisedByCondition: boolean
  /** Key of the task whose heatmap is shown by default. */
  defaultCamKey: string | null
}

function byConcern(a: TaskResult, b: TaskResult): number {
  return BAND_RANK[b.band] - BAND_RANK[a.band] || b.p - a.p
}

/** Non-experimental first, then by probability (highest first). */
function bySupportThenP(a: TaskResult, b: TaskResult): number {
  return Number(a.experimental) - Number(b.experimental) || b.p - a.p
}

export function summarizeResult(result: Pick<ModelResult, 'tasks'>): ResultSummary {
  const abnormal = result.tasks.find((t) => t.key === ABNORMAL_KEY) ?? null
  const diseases = result.tasks.filter((t) => t.key !== ABNORMAL_KEY).sort(byConcern)
  const flaggedMain = diseases.filter((t) => t.band !== 'low' && !t.experimental)
  const flaggedExp = diseases.filter((t) => t.band !== 'low' && t.experimental)
  const headline = flaggedMain[0] ?? flaggedExp[0] ?? null
  const likely = diseases.filter((t) => t.band === 'likely').sort(bySupportThenP)
  const borderline = diseases.filter((t) => t.band === 'possible').sort(bySupportThenP)
  let overallBand: Band
  if (abnormal) {
    overallBand = likely.length > 0 ? 'likely' : abnormal.band
  } else {
    // No summary task: the highest condition band.
    overallBand = diseases[0]?.band ?? 'low'
  }
  const byP = [...diseases].sort((a, b) => b.p - a.p)
  return {
    abnormal,
    diseases,
    flagged: [...flaggedMain, ...flaggedExp],
    likely,
    borderline,
    headline,
    overallBand,
    raisedByCondition: !!abnormal && overallBand !== abnormal.band,
    defaultCamKey: byP[0]?.key ?? abnormal?.key ?? null,
  }
}
