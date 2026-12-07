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
import {
  compareBorderline,
  countOf,
  formatCount,
  frequencyWords,
  joinList,
  nameWithExperimental,
  sharedScale,
  type OverallOutcomes,
} from '../../components/content/modelCard.ts'
import { conditionContent, conditionHref, type ConditionContent, type UrgencyLevel } from '../../content/conditions.ts'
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

/**
 * Next-step title when a condition's urgency replaces the generic band advice
 * (a guide entry can give its own: `urgency.title`).
 */
export const CONDITION_TITLE: Record<Exclude<UrgencyLevel, 'routine'>, string> = {
  emergency: 'Seek emergency eye care today',
  urgent: 'See a doctor today or tomorrow',
  prompt: 'See an eye care professional within days',
  soon: 'Get checked within a few weeks',
}

/**
 * Time frame of each urgency level, in words that follow "checked" ("have it
 * checked by a doctor today or tomorrow"). The same words as the titles
 * above and the guide's urgency texts; a guide entry whose time frame or
 * professional differ gives its own (`urgency.when`: central serous
 * chorioretinopathy and macular hole "within one to two weeks", hypertensive
 * retinopathy a blood pressure check by a doctor).
 */
export const CHECK_WHEN: Record<UrgencyLevel, string> = {
  emergency: 'as an emergency today',
  urgent: 'by a doctor today or tomorrow',
  prompt: 'by an eye care professional within days',
  soon: 'by an eye care professional within a few weeks',
  routine: 'at your next routine eye exam',
}

/**
 * The time frame and next-step title of a guide entry's urgency: its own
 * `when` and `title` when it has them, otherwise those of its level (no title
 * for routine, which keeps the band advice).
 */
export function urgencyWords(urgency: ConditionContent['urgency']): { when: string; title: string | null } {
  return {
    when: urgency.when ?? CHECK_WHEN[urgency.level],
    title: urgency.title ?? (urgency.level === 'routine' ? null : CONDITION_TITLE[urgency.level]),
  }
}

/** Time frame of the generic band advice (NEXT_STEP), in the same words. */
const BAND_WHEN: Record<Band, string> = {
  low: CHECK_WHEN.routine,
  possible: 'at an eye examination',
  likely: 'by an eye care professional in the coming days to weeks',
}

/** Symptoms of a flagged condition that need same-day or emergency care (from the conditions guide). */
export interface WarningSign {
  key: string
  name: string
  /** Experimental estimate: the name carries the label, as everywhere else on the card. */
  experimental: boolean
  text: string
}

export interface NextStep extends Message {
  band: Band
  /**
   * How soon the advice asks for an eye examination, on the conditions
   * guide's scale: the flagged condition's level when it replaced the band
   * advice, otherwise that of the band advice (Low and Possible: routine,
   * Likely: soon).
   */
  level: UrgencyLevel
  /**
   * The time frame of the advice, in words that follow "checked" ("by a
   * doctor today or tomorrow", "at your next routine eye exam"). The top of
   * the result and its borderline note use it, so they never read softer than
   * the next step.
   */
  when: string
  /** Set when a flagged condition's urgency replaced the generic band advice. */
  condition: { key: string; name: string; experimental: boolean; level: UrgencyLevel; href: string } | null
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
function urgencyOf(
  kind: ModelKind,
  task: TaskResult,
  grade: GradeResult | null | undefined,
): { level: UrgencyLevel; text: string; when: string; title: string | null } | undefined {
  const urgency = conditionContent(kind, task.key)?.urgency
  const label = grade ? grade.labels[grade.top] : undefined
  if (kind === 'fundus' && task.key === DR_KEY && grade && label && ADVANCED_DR_GRADE.test(label)) {
    return {
      level: 'prompt',
      text: `The most likely severity grade is ${label} (${formatPercent(grade.probs[grade.top] ?? 0)}), which suggests advanced diabetic retinopathy: see an eye care professional within days, and no later than about two weeks. Sudden loss of vision, or a sudden shower of new floaters, needs emergency care the same day.`,
      when: `${CHECK_WHEN.prompt}, and no later than about two weeks`,
      title: CONDITION_TITLE.prompt,
    }
  }
  return urgency ? { level: urgency.level, text: urgency.text, ...urgencyWords(urgency) } : undefined
}

/** Added to the Low advice for fundus photos: early diabetic retinopathy is often missed. */
export const MILD_DR_NOTE =
  'A Low result does not rule out early (mild) diabetic retinopathy, which a single photo often misses: if you have diabetes, keep up your regular diabetic eye screening.'

/** A condition name marked experimental: "Glaucoma (suspect, experimental)" (shared with the Models page). */
export { nameWithExperimental }

/** Condition names for a sentence: "A", "A and B", experimental ones marked. */
export function conditionNames(tasks: readonly Pick<TaskResult, 'name' | 'experimental'>[]): string {
  return joinList(tasks.map((t) => nameWithExperimental(t.name, t.experimental)))
}

/**
 * Recommended next step for a result. Starts from the overall band. It is
 * replaced by the guide's urgency advice when a flagged condition needs care
 * sooner than the band advice says (for example a retinal detachment needs
 * same-day care, and diabetic retinopathy a check within weeks): the advice
 * is then never softer than the urgency of the headline finding. Flagged
 * non-experimental conditions count; experimental ones count when Likely or
 * when they are the headline finding.
 *
 * This holds on a Low result too. There a flagged condition can only be
 * borderline (Possible): it does not raise the overall band, but it keeps its
 * own urgency, because on the test images a Low result with some borderline
 * findings (optic disc edema, for one) was several times more common in eyes
 * with that condition than in eyes without any condition. A borderline
 * optic disc swelling therefore still asks for a doctor the same or the next
 * day. Borderline findings whose guide urgency is routine are left to the
 * next routine eye exam (experimental ones that do not count: the next eye
 * exam).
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
 *
 * `level` and `when` give the urgency and time frame of the advice (a guide
 * entry's own `when` and `title` when it has them, `urgencyWords`), for the
 * top of the result (overallMessageFor), the borderline note and the JSON
 * report, which must never read softer than this advice.
 */
export function nextStepFor(
  kind: ModelKind,
  summary: Pick<ResultSummary, 'overallBand' | 'flagged' | 'headline' | 'borderline'>,
  grade?: GradeResult | null,
): NextStep {
  const band = summary.overallBand
  const bandRank = URGENCY_RANK[BAND_URGENCY[band]]
  const counted = summary.flagged.filter((task) => !task.experimental || task.band === 'likely' || task.key === summary.headline?.key)
  let best: { task: TaskResult; level: Exclude<UrgencyLevel, 'routine'>; text: string; when: string; title: string } | null = null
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
      best = { task, level: urgency.level, text: urgency.text, when: urgency.when, title: urgency.title ?? CONDITION_TITLE[urgency.level] }
    }
  }
  const low = band === 'low'
  const step: NextStep = best
    ? {
        band,
        title: best.title,
        body: `${low ? 'Borderline finding' : 'Flagged'}: ${best.task.name}, ${formatPercent(best.task.p, best.task.thresholds)} (${BAND_LABEL[best.task.band]}${best.task.experimental ? ', experimental estimate' : ''}).${
          low ? ' The overall result is Low, but this condition reached its own Possible cut-off, so its own advice applies.' : ''
        } ${best.text} Bring this report with you, and do not start, stop or change any treatment based on this result.`,
        level: best.level,
        when: best.when,
        condition: {
          key: best.task.key,
          name: best.task.name,
          experimental: best.task.experimental,
          level: best.level,
          href: conditionHref(kind, best.task.key),
        },
        warnings: [],
      }
    : { ...NEXT_STEP[band], band, level: BAND_URGENCY[band], when: BAND_WHEN[band], condition: null, warnings: [] }
  const others = low ? summary.borderline.filter((task) => task.key !== best?.task.key) : []
  if (others.length > 0) {
    const one = others.length === 1
    if (best) {
      step.body = `${step.body} Also mention the other borderline finding${one ? '' : 's'} (${conditionNames(others)}) at that visit.`
    } else {
      // Only borderline findings that do not count (experimental, not the headline) can have a guide urgency above routine here.
      const routine = others.every((task) => (urgencyOf(kind, task, grade)?.level ?? 'routine') === 'routine')
      step.when = routine ? CHECK_WHEN.routine : 'at your next eye exam'
      step.body = `${step.body} Mention the borderline finding${one ? '' : 's'} (${conditionNames(others)}) ${step.when}.`
    }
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
    step.warnings.push({ key: task.key, name: task.name, experimental: task.experimental, text: fresh.join(' ') })
  }
  return step
}

// ---------------------------------------------------------------------------
// The message at the top of a result
// ---------------------------------------------------------------------------

/**
 * Title at the top of a result whose next step is more urgent than the advice
 * of its overall band because of one finding (`step.condition` of
 * nextStepFor). On a Low or Possible result that finding is always a
 * borderline one (a Likely condition makes the overall result Likely). A
 * Likely result keeps its own title, which is not reassuring.
 */
export const ATTENTION_TITLE: Record<Band, string> = {
  low: 'Overall result Low, but one borderline finding needs attention',
  possible: 'Uncertain overall result, but one borderline finding needs attention',
  likely: OVERALL_MESSAGE.likely.title,
}

/** ATTENTION_TITLE of a Low result. */
export const LOW_ATTENTION_TITLE = ATTENTION_TITLE.low

/** What a borderline finding is, said wherever one is named as needing attention. */
export const BORDERLINE_UNCERTAIN = 'Borderline means uncertain: the AI cannot tell whether this condition is there.'

/** The finding whose own next step is more urgent than the advice of the overall band, as the top of the result names it. */
export interface Attention {
  key: string
  /**
   * "Optic disc edema, 5.6% (Possible, borderline finding)", "Optic disc
   * edema, 98% (Likely)"; experimental conditions are marked.
   */
  finding: string
  /** True when the finding is in its Possible band (a borderline finding). */
  borderline: boolean
  /** The next step's title, from nextStepFor: "See a doctor today or tomorrow". */
  nextStep: string
  /** The next step's time frame, from nextStepFor: "by a doctor today or tomorrow". */
  when: string
  level: UrgencyLevel
}

export interface OverallMessage extends Message {
  /** Set when the next step is more urgent than the advice of the overall band because of one finding. */
  attention: Attention | null
}

/** The body of OVERALL_MESSAGE with a finding that needs attention, per band; `checked` is "have it checked {when}". */
const ATTENTION_BODY: Record<Band, (checked: string, borderline: boolean) => string> = {
  low: (checked) =>
    `The overall result is Low, but this borderline finding reached its own Possible cut-off, and the advice for it applies whatever the overall result: ${checked}. ${BORDERLINE_UNCERTAIN} A Low overall result does not rule out eye disease, and the AI can be wrong.`,
  possible: (checked) =>
    `The overall result is Possible, the uncertain zone between Low and Likely: healthy eyes and eyes with a condition both get this result, and an eye examination is the way to find out. This borderline finding reached its own Possible cut-off, and the advice for it applies whatever the overall result: ${checked}. ${BORDERLINE_UNCERTAIN}`,
  likely: (checked, borderline) =>
    `The overall result is Likely: the AI found features that are often seen with eye disease. This is not a diagnosis, but the advice for this finding is more urgent than for the overall result: ${checked}.${borderline ? ` ${BORDERLINE_UNCERTAIN}` : ''}`,
}

/**
 * The message at the top of a result, under the overall band. It is the
 * band's OVERALL_MESSAGE, except when the next step is more urgent than the
 * advice of the band because of one finding (`step.condition` of
 * nextStepFor: on a Low result a borderline finding above routine, on a
 * Possible result one that needs a check within weeks or sooner, on a Likely
 * result one that needs care within days or sooner). Then "No strong signs",
 * "An eye examination is the way to find out" or "checked ... soon" would read
 * softer than the advice further down: the title says that one finding needs
 * attention (ATTENTION_TITLE; a Likely result keeps its title), and the
 * message names the finding (experimental ones marked), says that a
 * borderline finding is uncertain, and gives the next step's title and time
 * frame, taken from `step` so the top and the next step cannot differ. The
 * overall band does not change (the rule of lib/results.ts). The card, its
 * printout, the JSON report and the screen reader announcement
 * (`resultAnnouncement`) all use it.
 */
export function overallMessageFor(summary: Pick<ResultSummary, 'overallBand' | 'flagged'>, step: NextStep): OverallMessage {
  const band = summary.overallBand
  const c = step.condition
  if (!c) return { ...OVERALL_MESSAGE[band], attention: null }
  const task = summary.flagged.find((t) => t.key === c.key)
  const borderline = task ? task.band === 'possible' : band !== 'likely'
  const name = nameWithExperimental(c.name, c.experimental)
  const finding = task
    ? `${name}, ${formatPercent(task.p, task.thresholds)} (${BAND_LABEL[task.band]}${borderline ? ', borderline finding' : ''})`
    : `${name}${borderline ? ' (borderline finding)' : ''}`
  return {
    title: ATTENTION_TITLE[band],
    body: `${ATTENTION_BODY[band](`have it checked ${step.when}`, borderline)} The next step below gives the details and the warning signs.`,
    attention: { key: c.key, finding, borderline, nextStep: step.title, when: step.when, level: c.level },
  }
}

/**
 * What the screen reader announces when a result is ready: the overall
 * result, with the same message as the top of the card when a finding needs
 * attention (overallMessageFor: the finding, the next step and its time
 * frame), the any-abnormality score and the most notable finding.
 */
export function resultAnnouncement(fileName: string, summary: ResultSummary, step: NextStep): string {
  const attention = overallMessageFor(summary, step).attention
  const overall = `overall result ${BAND_LABEL[summary.overallBand]}`
  const parts = attention
    ? [
        `${overall}, ${summary.overallBand === 'likely' ? 'and' : 'but'} one ${attention.borderline ? 'borderline ' : ''}finding needs attention: ${attention.finding}`,
        `next step: ${attention.nextStep}, have it checked ${attention.when}`,
      ]
    : [overall]
  if (summary.abnormal) parts.push(`any abnormality ${formatPercent(summary.abnormal.p, summary.abnormal.thresholds)}`)
  const h = summary.headline
  if (h && h.key !== attention?.key) {
    // The same labels as the card (ResultSummary): borderline and experimental.
    const tags = [BAND_LABEL[h.band], ...(h.band === 'possible' ? ['borderline'] : []), ...(h.experimental ? ['experimental'] : [])]
    parts.push(`most notable finding ${h.name}, ${formatPercent(h.p, h.thresholds)} (${tags.join(', ')})`)
  }
  return `Analysis complete for "${fileName}": ${parts.join('; ')}.`
}

// ---------------------------------------------------------------------------
// Summary wording: the raised band, borderline findings and how often each
// overall result came up on test images
// ---------------------------------------------------------------------------

/** What the test images were, per model. */
const TEST_IMAGES: Record<ModelKind, string> = { fundus: 'test photos', oct: 'test scans' }
/** One test image, per model. */
const IMAGES: Record<ModelKind, string> = { fundus: 'photos', oct: 'scans' }
/**
 * The two groups of test images, by the graders' labels. Counts are of
 * images, not of people or eyes (some datasets have both eyes of a person,
 * or several scans), and in some datasets the graders looked for diabetic
 * retinopathy only (the Models page says which).
 */
const WITHOUT = 'graded as showing no condition'
const WITH = 'graded as showing a condition'

/**
 * A group with how often, and the counts: "about 8 in 10 of those graded as
 * showing no condition (2,171 of 2,724)", "none of those graded as showing a
 * condition (0 of 750)". Null when the counts make no sense.
 */
function groupPhrase(k: number, n: number, who: string, per: 10 | 100 = 10): string | null {
  const words = frequencyWords(k, n, per)
  return words ? `${words} of those ${who} (${countOf(k, n)})` : null
}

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
 * How often the overall band came up on the test images without and with a
 * condition (by the graders' labels), from the manifest
 * (`models.<m>.overall`). Null without those numbers: nothing is ever
 * invented.
 */
export function overallFrequencyText(kind: ModelKind, band: Band, outcomes: OverallOutcomes | null | undefined): string | null {
  if (!outcomes) return null
  const nc = outcomes.noCondition
  const c = outcomes.condition
  const where = `In our ${TEST_IMAGES[kind]}`
  const k = { low: [nc.low, c.low], possible: [nc.possible, c.possible], likely: [nc.likely, c.likely] }[band]
  const per = sharedScale([k[0], nc.n], [k[1], c.n])
  const healthy = groupPhrase(k[0], nc.n, WITHOUT, per)
  const ill = groupPhrase(k[1], c.n, WITH, per)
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

/** "about 8 in 100, 14 of 170", or "none, 0 of 81". */
function wordsAndCount(k: number, n: number, per: 10 | 100): string {
  return `${frequencyWords(k, n, per) ?? ''}, ${countOf(k, n)}`
}

/**
 * What a Low result with this borderline finding meant on the test images,
 * from that condition's own numbers (`overall.borderline_by_condition`),
 * never the pooled ones: how often it came up in test images graded as
 * showing this condition and in those graded as showing no condition. When
 * it was more common with the condition (`compareBorderline`; optic disc
 * edema: about 8 in 100 against about 1 in 100), it says so and that it
 * should be checked, with the time frame of the next step when `when` is
 * given (NextStep.when: "by a doctor today or tomorrow", "at your next
 * routine eye exam"), so the two never disagree; when about as common
 * (glaucoma: 113 of 720 against 416 of 2,724), that it cannot tell the two
 * apart; otherwise that it also came up with the condition and does not rule
 * it out. Null without numbers for this condition.
 */
export function borderlineConditionText(
  kind: ModelKind,
  task: Pick<TaskResult, 'key' | 'name' | 'experimental'>,
  outcomes: OverallOutcomes | null | undefined,
  when?: string | null,
): string | null {
  const b = outcomes?.byCondition[task.key]
  if (!b) return null
  const name = nameWithExperimental(task.name, task.experimental)
  const where = `in our ${TEST_IMAGES[kind]}`
  const img = IMAGES[kind]
  const k0 = b.noCondition.lowWithBorderline
  const n0 = b.noCondition.n
  const k1 = b.condition.lowWithBorderline
  const n1 = b.condition.n
  if (k0 === 0 && k1 === 0) return `${name}: ${where}, a Low result with this borderline finding did not come up, so there are no numbers for it.`
  const per = sharedScale([k1, n1], [k0, n0])
  const how = compareBorderline(b)
  if (how === 'more') {
    return `${name}: ${where}, a Low result with this borderline finding was more common in ${img} graded as showing this condition (${wordsAndCount(k1, n1, per)}) than in ${img} graded as showing no condition (${wordsAndCount(k0, n0, per)}), so it should be checked${when ? ` ${when}` : ''}.`
  }
  if (how === 'similar') {
    return `${name}: ${where}, a Low result with this borderline finding came up about as often in ${img} graded as showing this condition (${wordsAndCount(k1, n1, per)}) as in ${img} graded as showing no condition (${wordsAndCount(k0, n0, per)}), so it cannot tell the two apart and does not rule the condition out.`
  }
  if (k1 === 0) {
    return `${name}: ${where}, a Low result with this borderline finding came up in ${img} graded as showing no condition (${wordsAndCount(k0, n0, per)}) and in none of the ${formatCount(n1)} graded as showing this condition, but that does not rule the condition out.`
  }
  return `${name}: ${where}, a Low result with this borderline finding came up in ${img} graded as showing no condition (${wordsAndCount(k0, n0, per)}), but also in ${img} graded as showing this condition (${wordsAndCount(k1, n1, per)}), so it does not rule the condition out.`
}

/** Said when the manifest has no numbers for a borderline condition (stub or older models). */
const BORDERLINE_GENERIC =
  "Each condition's Possible cut-off is set low enough to catch most cases, so borderline findings come up in eyes without any condition, but also in eyes that have the condition."

export interface BorderlineNote {
  /** "Borderline finding" or "Borderline findings". */
  heading: string
  /** The conditions, experimental ones marked: "Glaucoma (suspect, experimental) and Cataract / media opacity". */
  names: string
  body: string
}

/**
 * The borderline findings of a result (conditions in their Possible band,
 * which do not raise the overall band) with what they mean, and when to have
 * them checked: `step` is the next step of the result (nextStepFor; a
 * borderline finding keeps its condition's urgency), so this note never reads
 * softer than the next step. Without `step` it only points to the next step.
 *
 * On a Low result: that the overall result stays Low, what a Low result with
 * each of these borderline findings meant on the test images (that
 * condition's own manifest numbers, `borderlineConditionText`; a general
 * sentence for those without numbers), and the time frame of the next step
 * (`step.when`).
 *
 * On a Possible or Likely result: that a borderline finding does not change
 * the overall result; when one of them set the next step (`step.condition`),
 * that it keeps its own advice, with the next step's time frame, and that the
 * others are mentioned at that visit; when another finding set it, that they
 * are mentioned at that visit; otherwise at the eye exam the band advice
 * asks for.
 * Null when there are none.
 */
export function borderlineNote(
  kind: ModelKind,
  summary: Pick<ResultSummary, 'borderline' | 'overallBand'>,
  outcomes: OverallOutcomes | null | undefined,
  step?: Pick<NextStep, 'when' | 'condition'> | null,
): BorderlineNote | null {
  const b = summary.borderline
  if (b.length === 0) return null
  const one = b.length === 1
  const it = one ? 'it' : 'them'
  const when = step?.when ?? null
  const reached = one
    ? 'It reached its own Possible cut-off but not its Likely cut-off'
    : 'They reached their own Possible cut-offs but not their Likely cut-offs'
  let body: string
  if (summary.overallBand === 'low') {
    const known = b.map((task) => borderlineConditionText(kind, task, outcomes, when))
    const parts = known.filter((t): t is string => t !== null)
    if (known.some((t) => t === null)) parts.push(BORDERLINE_GENERIC)
    // Every condition sentence already says when it should be checked: no need to repeat it.
    const allSay = !!when && known.every((t) => t !== null && t.includes(`should be checked ${when}.`))
    const next = !when
      ? `The next step below says when to have ${it} checked.`
      : allSay
        ? 'The next step below has the details.'
        : `Have ${it} checked ${when}: the next step below has the details.`
    body = `${reached}, so the overall result stays Low. ${parts.join(' ')} ${next}`
  } else {
    const alone = `${reached}. On ${one ? 'its' : 'their'} own, a borderline finding does not change the overall result`
    const own = step?.condition ? b.find((task) => task.key === step.condition?.key) : undefined
    if (own && when) {
      // This borderline finding set the next step: its time frame, never "at your eye exam".
      const others = b.filter((task) => task.key !== own.key)
      const who = one ? 'it' : nameWithExperimental(own.name, own.experimental)
      const rest =
        others.length > 0 ? ` Mention the other borderline finding${others.length === 1 ? '' : 's'} (${conditionNames(others)}) at that visit.` : ''
      body = `${alone}, but ${who} keeps its own advice. Have it checked ${when}: the next step below has the details.${rest}`
    } else if (step?.condition) {
      body = `${alone}. Mention ${it} at the visit the next step below asks for.`
    } else if (!step) {
      body = `${alone}. The next step below says when to have ${it} checked.`
    } else {
      body = `${alone}. Mention ${it} at your eye exam.`
    }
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
