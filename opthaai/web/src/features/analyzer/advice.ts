/**
 * Plain-language wording of results: overall message per risk band and the
 * recommended next step. Careful, non-alarming and never diagnostic.
 *
 * By Dr. Saad Islam
 */
import { conditionContent, conditionHref, type UrgencyLevel } from '../../content/conditions.ts'
import type { TaskResult } from '../../lib/inference-protocol.ts'
import type { ModelKind } from '../../lib/manifest.ts'
import { BAND_LABEL, BAND_RANK, formatPercent, type Band } from '../../lib/math.ts'
import type { ResultSummary } from '../../lib/results.ts'

export interface Message {
  title: string
  body: string
}

/** Message under the overall ("any abnormality") estimate. */
export const OVERALL_MESSAGE: Record<Band, Message> = {
  low: {
    title: 'No strong signs of eye disease were found',
    body: 'The AI did not find strong signs of an abnormality in this image. This does not rule out eye disease: some conditions are not visible in a single image, and the AI can be wrong.',
  },
  possible: {
    title: 'Some features may suggest an eye condition',
    body: 'The AI found features that may be linked to an eye condition. Many such results turn out to be normal, but it is worth having your eyes examined.',
  },
  likely: {
    title: 'Features suggesting an eye condition were found',
    body: 'The AI found features that are often seen with eye disease. This is not a diagnosis, but you should have your eyes checked by an eye care professional soon.',
  },
}

/** Recommended next step per overall band. */
export const NEXT_STEP: Record<Band, Message> = {
  low: {
    title: 'Keep up regular eye exams',
    body: 'Continue routine eye examinations as advised by your eye care professional, especially if you have diabetes, high blood pressure, high myopia or a family history of glaucoma. See someone sooner if your vision changes.',
  },
  possible: {
    title: 'Discuss this at your next eye exam',
    body: 'Mention this result to an optometrist or ophthalmologist at your next eye examination. If you have not had an eye exam in the last year, or you have diabetes or a family history of eye disease, consider booking one now.',
  },
  likely: {
    title: 'See an eye care professional soon',
    body: 'Book an appointment with an optometrist or ophthalmologist in the coming days to weeks and bring this report with you. Do not start, stop or change any treatment based on this result.',
  },
}

const URGENCY_RANK: Record<UrgencyLevel, number> = { routine: 0, soon: 1, prompt: 2, urgent: 3, emergency: 4 }

/**
 * How soon the generic advice of each band asks for an eye examination, on the
 * guide's urgency scale: Possible says "at your next eye exam" (routine),
 * Likely says "in the coming days to weeks" (soon).
 */
const BAND_URGENCY: Record<Band, UrgencyLevel> = { low: 'routine', possible: 'routine', likely: 'soon' }

/** Next-step title when a condition's urgency replaces the generic band advice. */
const CONDITION_TITLE: Record<Exclude<UrgencyLevel, 'routine'>, string> = {
  emergency: 'Seek emergency eye care today',
  urgent: 'See a doctor today or tomorrow',
  prompt: 'See an eye care professional within days',
  soon: 'Get checked within a few weeks',
}

export interface NextStep extends Message {
  band: Band
  /** Set when a flagged condition's urgency replaced the generic band advice. */
  condition: { key: string; name: string; level: UrgencyLevel; href: string } | null
}

/**
 * Recommended next step for a result. Starts from the overall band and is
 * replaced by the guide's urgency advice when a flagged condition needs care
 * sooner than the band advice says (for example a possible retinal
 * detachment needs same-day care, and a possible diabetic retinopathy needs a
 * check within weeks, not at the next routine exam). The advice is never
 * softer than the urgency of the headline finding. Flagged non-experimental
 * conditions count; experimental ones count when Likely or when they are the
 * headline finding.
 */
export function nextStepFor(
  kind: ModelKind,
  summary: Pick<ResultSummary, 'overallBand' | 'flagged' | 'headline'>,
): NextStep {
  const band = summary.overallBand
  const bandRank = URGENCY_RANK[BAND_URGENCY[band]]
  let best: { task: TaskResult; level: Exclude<UrgencyLevel, 'routine'>; text: string } | null = null
  for (const task of summary.flagged) {
    if (task.experimental && task.band !== 'likely' && task.key !== summary.headline?.key) continue
    const urgency = conditionContent(kind, task.key)?.urgency
    if (!urgency || urgency.level === 'routine') continue
    const rank = URGENCY_RANK[urgency.level]
    // The band advice is already at least this urgent.
    if (rank <= bandRank) continue
    const bestRank = best ? URGENCY_RANK[best.level] : -1
    if (
      !best ||
      rank > bestRank ||
      (rank === bestRank && (BAND_RANK[task.band] - BAND_RANK[best.task.band] || task.p - best.task.p) > 0)
    ) {
      best = { task, level: urgency.level, text: urgency.text }
    }
  }
  if (!best) return { ...NEXT_STEP[band], band, condition: null }
  const { task, level, text } = best
  return {
    band,
    title: CONDITION_TITLE[level],
    body: `Flagged: ${task.name}, ${formatPercent(task.p)} (${BAND_LABEL[task.band]}${task.experimental ? ', experimental estimate' : ''}). ${text} Bring this report with you, and do not start, stop or change any treatment based on this result.`,
    condition: { key: task.key, name: task.name, level, href: conditionHref(kind, task.key) },
  }
}

/** One-line meaning of each band for a single condition. */
export const BAND_MEANING: Record<Band, string> = {
  low: 'Below the screening threshold',
  possible: 'Between the screening and high thresholds',
  likely: 'Above the high threshold',
}

/** Explanation of the heatmap, shown next to the viewer and in the report. */
export const HEATMAP_EXPLANATION = {
  means:
    'Warmer colors (yellow and red) mark the areas of the image that most influenced the AI estimate for the selected condition.',
  doesNotMean:
    'The heatmap is relative to this image, so some area is always highlighted even when the probability is low. It does not outline lesions, it is not a diagnosis, and it can highlight irrelevant areas such as image edges, reflections or artifacts.',
}

/** Explanation of how probabilities work, shown once per result. */
export const PROBABILITY_NOTE =
  'Each percentage is an independent estimate for one condition, so they do not add up to 100%. Bars show the screening threshold (S) and the high threshold (H) used for the Low, Possible and Likely bands.'
