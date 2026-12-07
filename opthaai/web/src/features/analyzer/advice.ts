/**
 * Plain-language wording of results: overall message per risk band and the
 * recommended next step. Careful, non-alarming and never diagnostic.
 *
 * By Dr. Saad Islam
 */
import { conditionContent, conditionHref, type UrgencyLevel } from '../../content/conditions.ts'
import type { GradeResult, TaskResult } from '../../lib/inference-protocol.ts'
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

/** Same-day wording of the guide's urgency texts. */
const SAME_DAY = /same-day|same day|emergency|today|immediately/i

/**
 * The sentence of a guide urgency text that sends a sudden change in central
 * vision (a dark, missing or distorted spot) to same-day care, if any.
 */
export function centralVisionWarning(text: string): string | null {
  const sentences = text.split(/(?<=[.!?])\s+/)
  return sentences.find((s) => /central vision/i.test(s) && /dark|distort|missing|loss/i.test(s) && SAME_DAY.test(s)) ?? null
}

/**
 * First letter in lower case ("A sudden loss" gives "a sudden loss"), unless
 * the sentence starts with an acronym ("AMD").
 */
export function lowerFirst(s: string): string {
  return /^[A-Z](?=[a-z]|\s)/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s
}

/** Task whose advice the DR severity grade can make more urgent. */
const DR_KEY = 'dr'
/** Grades that usually need an eye specialist within days to two weeks. */
const ADVANCED_DR_GRADE = /^(severe|proliferative)\b/i

/**
 * The urgency of a flagged condition: the guide's, except that a flagged
 * diabetic retinopathy whose most likely severity grade is severe
 * non-proliferative or proliferative DR needs care within days (no later than
 * about two weeks), not the guide's usual few weeks.
 */
function urgencyOf(kind: ModelKind, task: TaskResult, grade: GradeResult | null | undefined): { level: UrgencyLevel; text: string } | undefined {
  const urgency = conditionContent(kind, task.key)?.urgency
  const label = grade ? grade.labels[grade.top] : undefined
  if (kind === 'fundus' && task.key === DR_KEY && grade && label && ADVANCED_DR_GRADE.test(label)) {
    return {
      level: 'prompt',
      text: `The most likely severity grade is ${label} (${formatPercent(grade.probs[grade.top] ?? 0)}), which suggests advanced diabetic retinopathy: see an eye care professional within days, and no later than about two weeks. Sudden loss of vision, or a sudden shower of new floaters, needs emergency care the same day.`,
    }
  }
  return urgency
}

/** Added to the Low advice for fundus photos: early diabetic retinopathy is often missed. */
export const MILD_DR_NOTE =
  'A Low result does not rule out early (mild) diabetic retinopathy, which a single photo often misses: if you have diabetes, keep up your regular diabetic eye screening.'

/**
 * Recommended next step for a result. Starts from the overall band and is
 * replaced by the guide's urgency advice when a flagged condition needs care
 * sooner than the band advice says (for example a possible retinal
 * detachment needs same-day care, and a possible diabetic retinopathy needs a
 * check within weeks, not at the next routine exam). The advice is never
 * softer than the urgency of the headline finding. Flagged non-experimental
 * conditions count; experimental ones count when Likely or when they are the
 * headline finding.
 *
 * When a counted condition has central vision warning signs (for example
 * AMD, drusen or an epiretinal membrane) and the advice does not name them
 * yet, the guide's same-day sentence for them is added, so a result that
 * keeps the routine band advice still says that a sudden dark or distorted
 * spot in central vision needs same-day care.
 *
 * `grade` (fundus): when diabetic retinopathy is flagged and its most likely
 * severity grade is severe or proliferative, the advice asks for care within
 * days. A Low fundus result adds that early diabetic retinopathy is often
 * missed (MILD_DR_NOTE).
 */
export function nextStepFor(
  kind: ModelKind,
  summary: Pick<ResultSummary, 'overallBand' | 'flagged' | 'headline'>,
  grade?: GradeResult | null,
): NextStep {
  const band = summary.overallBand
  const bandRank = URGENCY_RANK[BAND_URGENCY[band]]
  const counted = summary.flagged.filter((task) => !task.experimental || task.band === 'likely' || task.key === summary.headline?.key)
  let best: { task: TaskResult; level: Exclude<UrgencyLevel, 'routine'>; text: string } | null = null
  for (const task of counted) {
    const urgency = urgencyOf(kind, task, grade)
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
  const step: NextStep = best
    ? {
        band,
        title: CONDITION_TITLE[best.level],
        body: `Flagged: ${best.task.name}, ${formatPercent(best.task.p, best.task.thresholds)} (${BAND_LABEL[best.task.band]}${best.task.experimental ? ', experimental estimate' : ''}). ${best.text} Bring this report with you, and do not start, stop or change any treatment based on this result.`,
        condition: { key: best.task.key, name: best.task.name, level: best.level, href: conditionHref(kind, best.task.key) },
      }
    : { ...NEXT_STEP[band], band, condition: null }
  if (kind === 'fundus' && band === 'low') step.body = `${step.body} ${MILD_DR_NOTE}`
  if (centralVisionWarning(step.body)) return step
  // Counted conditions come in order of concern (summarizeResult).
  for (const task of counted) {
    const urgency = conditionContent(kind, task.key)?.urgency
    const warning = urgency ? centralVisionWarning(urgency.text) : null
    if (warning) return { ...step, body: `${step.body} ${task.name} was flagged, so watch for its warning signs: ${lowerFirst(warning)}` }
  }
  return step
}

/** One-line meaning of each band for a single condition. */
export const BAND_MEANING: Record<Band, string> = {
  low: 'Below the Possible cut-off',
  possible: 'From the Possible cut-off up to the Likely cut-off',
  likely: 'At or above the Likely cut-off',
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
  'Each percentage is an independent estimate for one condition, so they do not add up to 100%. On each bar, P marks where Possible starts and L where Likely starts; each condition has its own cut-offs.'
