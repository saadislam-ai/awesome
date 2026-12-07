/**
 * Plain-language wording of results: overall message per risk band, how
 * often each overall result came up on test images (from the manifest, never
 * invented), borderline findings, the recommended next step with the warning
 * signs of every flagged condition, and image limits fitted to a row's band.
 * Careful, non-alarming, never more reassuring than the data and never
 * diagnostic.
 *
 * By Dr. Saad Islam
 */
import { eyesPhrase, joinList, sharedScale, type OverallOutcomes } from '../../components/content/modelCard.ts'
import { conditionContent, conditionHref, type UrgencyLevel } from '../../content/conditions.ts'
import type { GradeResult, TaskResult } from '../../lib/inference-protocol.ts'
import type { ModelKind } from '../../lib/manifest.ts'
import { BAND_LABEL, BAND_RANK, formatPercent, type Band } from '../../lib/math.ts'
import type { ResultSummary } from '../../lib/results.ts'

export interface Message {
  title: string
  body: string
}

/** Message under the overall result badge, per overall band. */
export const OVERALL_MESSAGE: Record<Band, Message> = {
  low: {
    title: 'No strong signs of eye disease were found',
    body: 'The overall result is Low: the AI did not find strong signs of an abnormality in this image. This does not rule out eye disease: some conditions are not visible in a single image, and the AI can be wrong.',
  },
  possible: {
    title: 'Uncertain: the AI cannot tell either way',
    body: 'The overall result is Possible, the uncertain zone between Low and Likely. The AI found some features that can go with eye disease, but not clearly enough to tell whether this eye has a condition: healthy eyes and eyes with a condition both get this result. An eye examination is the way to find out.',
  },
  likely: {
    title: 'Features suggesting an eye condition were found',
    body: 'The overall result is Likely: the AI found features that are often seen with eye disease. This is not a diagnosis, but you should have your eyes checked by an eye care professional soon.',
  },
}

/** Recommended next step per overall band. */
export const NEXT_STEP: Record<Band, Message> = {
  low: {
    title: 'Keep up regular eye exams',
    body: 'Continue routine eye examinations as advised by your eye care professional, especially if you have diabetes, high blood pressure, high myopia or a family history of glaucoma. See someone sooner if your vision changes.',
  },
  possible: {
    title: 'Have an eye exam to find out',
    body: 'Only an eye examination can tell whether this eye is healthy. Book one with an optometrist or ophthalmologist and bring this report, especially if you have not had an eye exam in the last year, or you have diabetes or a family history of eye disease.',
  },
  likely: {
    title: 'See an eye care professional soon',
    body: 'Book an appointment with an optometrist or ophthalmologist in the coming days to weeks and bring this report with you. Do not start, stop or change any treatment based on this result.',
  },
}

const URGENCY_RANK: Record<UrgencyLevel, number> = { routine: 0, soon: 1, prompt: 2, urgent: 3, emergency: 4 }

/**
 * How soon the generic advice of each band asks for an eye examination, on the
 * guide's urgency scale: Possible asks for an exam without a set time
 * (routine), Likely says "in the coming days to weeks" (soon).
 */
const BAND_URGENCY: Record<Band, UrgencyLevel> = { low: 'routine', possible: 'routine', likely: 'soon' }

/** Next-step title when a condition's urgency replaces the generic band advice. */
const CONDITION_TITLE: Record<Exclude<UrgencyLevel, 'routine'>, string> = {
  emergency: 'Seek emergency eye care today',
  urgent: 'See a doctor today or tomorrow',
  prompt: 'See an eye care professional within days',
  soon: 'Get checked within a few weeks',
}

/** Symptoms of a flagged condition that need same-day or emergency care (from the conditions guide). */
export interface WarningSign {
  key: string
  name: string
  text: string
}

export interface NextStep extends Message {
  band: Band
  /** Set when a flagged condition's urgency replaced the generic band advice. */
  condition: { key: string; name: string; level: UrgencyLevel; href: string } | null
  /**
   * Warning signs of every condition at Possible or above, whatever the
   * overall band, except those the body already gives.
   */
  warnings: WarningSign[]
}

/** Same-day wording of the guide's urgency texts. */
const SAME_DAY = /same-day|same day|emergency|today|immediately/i
/** Words of a symptom (as opposed to a time frame) in the guide's urgency texts. */
const SYMPTOM = /\bsudden|flash|floater|curtain|shadow|headache|painful|vomiting|distort/i

function sentencesOf(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/).filter(Boolean)
}

/**
 * Turns a guide sentence into a stand-alone warning sign: "If the result
 * suggests a retinal detachment, or you have flashes, ..." becomes "If you
 * have flashes, ...", and "seek same-day eye care instead," loses "instead".
 */
function standAlone(sentence: string): string {
  return sentence.replace(/^If the result suggests [^,]+, or (?=you\b)/i, 'If ').replace(/ instead(?=[,:])/, '')
}

/**
 * The sentences of a guide urgency text that send a symptom (sudden vision
 * loss, a curtain over the vision, distortion in central vision, a painful
 * red eye, severe headache, ...) to same-day or emergency care, in the
 * guide's order. Time frames without a symptom ("assessed ... the same day
 * or the next day") are not warning signs.
 */
export function warningSigns(text: string): string[] {
  return sentencesOf(text).filter((s) => SAME_DAY.test(s) && SYMPTOM.test(s))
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

/** A condition name marked experimental: "Glaucoma (suspect, experimental)", "Retinal detachment (experimental)". */
export function nameWithExperimental(name: string, experimental: boolean): string {
  if (!experimental) return name
  return name.endsWith(')') ? `${name.slice(0, -1)}, experimental)` : `${name} (experimental)`
}

/** Condition names for a sentence: "A", "A and B", experimental ones marked. */
export function conditionNames(tasks: readonly Pick<TaskResult, 'name' | 'experimental'>[]): string {
  return joinList(tasks.map((t) => nameWithExperimental(t.name, t.experimental)))
}

/**
 * Recommended next step for a result. Starts from the overall band. When the
 * overall result is Possible or Likely, it is replaced by the guide's urgency
 * advice when a flagged condition needs care sooner than the band advice
 * says (for example a retinal detachment needs same-day care, and diabetic
 * retinopathy a check within weeks): the advice is then never softer than the
 * urgency of the headline finding. Flagged non-experimental conditions count;
 * experimental ones count when Likely or when they are the headline finding.
 *
 * When the overall result is Low, a condition can only be borderline
 * (Possible): it does not change the advice, which stays the routine one and
 * asks to mention the borderline findings at the next routine eye exam.
 *
 * Whatever the overall band, every condition at Possible or above keeps its
 * warning signs (`warnings`): the symptoms that the guide sends to same-day
 * or emergency care, for example flashes and a curtain over the vision for a
 * retinal detachment, or severe headache with vomiting for optic disc
 * swelling. Signs the body already gives are not repeated.
 *
 * `grade` (fundus): when diabetic retinopathy is flagged and its most likely
 * severity grade is severe or proliferative, the advice asks for care within
 * days. A Low fundus result adds that early diabetic retinopathy is often
 * missed (MILD_DR_NOTE).
 */
export function nextStepFor(
  kind: ModelKind,
  summary: Pick<ResultSummary, 'overallBand' | 'flagged' | 'headline' | 'borderline'>,
  grade?: GradeResult | null,
): NextStep {
  const band = summary.overallBand
  const bandRank = URGENCY_RANK[BAND_URGENCY[band]]
  const counted =
    band === 'low' ? [] : summary.flagged.filter((task) => !task.experimental || task.band === 'likely' || task.key === summary.headline?.key)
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
        warnings: [],
      }
    : { ...NEXT_STEP[band], band, condition: null, warnings: [] }
  if (band === 'low' && summary.borderline.length > 0) {
    const one = summary.borderline.length === 1
    step.body = `${step.body} Mention the borderline finding${one ? '' : 's'} (${conditionNames(summary.borderline)}) at your next routine eye exam.`
  }
  if (kind === 'fundus' && band === 'low') step.body = `${step.body} ${MILD_DR_NOTE}`
  // Warning signs of every flagged condition, in order of concern (summarizeResult), without repeats.
  const seen = new Set<string>()
  for (const task of summary.flagged) {
    const urgency = urgencyOf(kind, task, grade)
    if (!urgency) continue
    const fresh = warningSigns(urgency.text)
      .filter((s) => !step.body.includes(s))
      .map(standAlone)
      .filter((s) => !seen.has(s))
    if (fresh.length === 0) continue
    for (const s of fresh) seen.add(s)
    step.warnings.push({ key: task.key, name: task.name, text: fresh.join(' ') })
  }
  return step
}

// ---------------------------------------------------------------------------
// Summary wording: the raised band, borderline findings and how often each
// overall result came up on test images
// ---------------------------------------------------------------------------

/** What the test images were, per model. */
const TEST_IMAGES: Record<ModelKind, string> = { fundus: 'test photos', oct: 'test scans' }
const WITHOUT = 'eyes without any condition'
const WITH = 'eyes with a condition'

/**
 * Why the overall result is Likely while the any-abnormality score is lower:
 * "On its own this summary score is Possible. The overall result is Likely
 * because Glaucoma (suspect, experimental) reached its own Likely cut-off."
 * Null when no Likely condition raised the band.
 */
export function raisedByText(summary: Pick<ResultSummary, 'abnormal' | 'likely' | 'raisedByCondition'>): string | null {
  if (!summary.raisedByCondition || !summary.abnormal || summary.likely.length === 0) return null
  const one = summary.likely.length === 1
  return `On its own this summary score is ${BAND_LABEL[summary.abnormal.band]}. The overall result is Likely because ${conditionNames(summary.likely)} reached ${one ? 'its own Likely cut-off' : 'their own Likely cut-offs'}.`
}

/**
 * How often the overall band came up on the test images of eyes without and
 * with a condition, from the manifest (`models.<m>.overall`). Null without
 * those numbers: nothing is ever invented.
 */
export function overallFrequencyText(kind: ModelKind, band: Band, outcomes: OverallOutcomes | null | undefined): string | null {
  if (!outcomes) return null
  const nc = outcomes.noCondition
  const c = outcomes.condition
  const where = `In our ${TEST_IMAGES[kind]}`
  const k = { low: [nc.low, c.low], possible: [nc.possible, c.possible], likely: [nc.likely, c.likely] }[band]
  const per = sharedScale([k[0], nc.n], [k[1], c.n])
  const healthy = eyesPhrase(k[0], nc.n, WITHOUT, per)
  const ill = eyesPhrase(k[1], c.n, WITH, per)
  if (!healthy || !ill) return null
  if (band === 'low') {
    // The message above already says that a Low result does not rule out eye disease.
    return c.low > 0
      ? `${where}, a Low result came up for ${healthy}, but also for ${ill}.`
      : `${where}, a Low result came up for ${healthy} and for ${ill}. A Low result still does not rule out eye disease.`
  }
  if (band === 'possible') return `${where}, a Possible result came up for ${healthy} and for ${ill}.`
  return `${where}, a Likely result came up for ${ill} and for ${healthy}.`
}

/**
 * How common a Low result with at least one borderline finding was in eyes
 * without any condition (`no_condition.low_with_borderline` of
 * `no_condition.n`), and that it also came up in eyes with a condition
 * (`condition.low_with_borderline`). Null without the first number, or when
 * it is 0.
 */
export function borderlineFrequencyText(kind: ModelKind, outcomes: OverallOutcomes | null | undefined): string | null {
  const nc = outcomes?.noCondition
  const c = outcomes?.condition
  if (!nc || nc.lowWithBorderline === null || nc.lowWithBorderline === 0) return null
  const phrase = eyesPhrase(nc.lowWithBorderline, nc.n, WITHOUT)
  if (!phrase) return null
  const lead = nc.lowWithBorderline / nc.n >= 0.2 ? 'Borderline findings are common in eyes without any condition' : 'Borderline findings also come up in eyes without any condition'
  const ill = c && c.lowWithBorderline !== null && c.lowWithBorderline > 0 ? eyesPhrase(c.lowWithBorderline, c.n, WITH) : null
  return `${lead}: in our ${TEST_IMAGES[kind]}, ${phrase} got a Low result with at least one borderline finding${ill ? `, and so did ${ill}` : ''}.`
}

/** Said when the manifest has no overall numbers (stub or older models). */
const BORDERLINE_GENERIC =
  "Borderline findings are common, also in eyes without any condition, because each condition's Possible cut-off is set low enough to catch most cases."

export interface BorderlineNote {
  /** "Borderline finding" or "Borderline findings". */
  heading: string
  /** The conditions, experimental ones marked: "Glaucoma (suspect, experimental) and Cataract / media opacity". */
  names: string
  body: string
}

/**
 * The borderline findings of a result (conditions in their Possible band,
 * which do not raise the overall band) with what they mean. On a Low result:
 * that they do not change it, how common they are in eyes without any
 * condition, and that they also came up in eyes with a condition (manifest
 * numbers when available), and to mention them at the next routine eye exam
 * (sooner with a warning sign).
 * Null when there are none.
 */
export function borderlineNote(
  kind: ModelKind,
  summary: Pick<ResultSummary, 'borderline' | 'overallBand'>,
  outcomes: OverallOutcomes | null | undefined,
): BorderlineNote | null {
  const b = summary.borderline
  if (b.length === 0) return null
  const one = b.length === 1
  const reached = one
    ? 'It reached its own Possible cut-off but not its Likely cut-off'
    : 'They reached their own Possible cut-offs but not their Likely cut-offs'
  let body: string
  if (summary.overallBand === 'low') {
    const freq = outcomes ? borderlineFrequencyText(kind, outcomes) : BORDERLINE_GENERIC
    body = `${reached}, so the overall result stays Low.${freq ? ` ${freq}` : ''} Mention ${one ? 'it' : 'them'} at your next routine eye exam, and see someone sooner if your vision changes or you notice any of the warning signs listed below.`
  } else {
    body = `${reached}. On ${one ? 'its' : 'their'} own, a borderline finding does not change the overall result. Mention ${one ? 'it' : 'them'} at your eye exam.`
  }
  return { heading: one ? 'Borderline finding' : 'Borderline findings', names: conditionNames(b), body }
}

/** A sentence about a Low result (only fits a Low row). */
const ABOUT_LOW = /\bLow (result|score|estimate|band)s?\b/

/**
 * A condition's image limit (conditions guide `imageLimit`) fitted to the
 * band of its row: on a Possible or Likely row, sentences about a Low result
 * are left out. Null when nothing is left or there is no limit.
 */
export function imageLimitFor(text: string | null | undefined, band: Band): string | null {
  if (!text || !text.trim()) return null
  if (band === 'low') return text.trim()
  const kept = sentencesOf(text.trim()).filter((s) => !ABOUT_LOW.test(s))
  return kept.length > 0 ? kept.join(' ') : null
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
