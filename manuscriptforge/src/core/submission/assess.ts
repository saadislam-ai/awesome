import type { AiProvider, ChatMessage, ChatOptions } from '../ai/provider';
import { parseJsonReply, type BookKind, type Synthesis } from '../analysis/deep';
import { CATEGORY_INFO, type BookStats, type Issue } from '../analysis/types';
import { CHILDRENS_FORMATS } from '../analysis/wordlists';
import { AiError } from '../ai/provider';
import { languageName } from '../text/language';

/**
 * The submission assessment: what a publisher needs in order to decide on
 * a manuscript from a new author. Part of it is counted (length against
 * what is usual, how much editing the findings point to) and part of it is
 * the AI's judgement, drawn from the full analysis. The decision itself is
 * always the publisher's.
 */

export type Effort = 'light' | 'medium' | 'heavy';
export type Recommendation = 'accept' | 'revise' | 'decline';

export const EFFORT_LABELS: Record<Effort, string> = { light: 'Light', medium: 'Medium', heavy: 'Heavy' };
export const RECOMMENDATION_LABELS: Record<Recommendation, string> = { accept: 'Accept', revise: 'Ask for a revision', decline: 'Decline' };

export interface LengthFit {
  /** What the book was compared with, for example "a fantasy novel". */
  compared: string;
  range: [number, number] | null;
  verdict: 'short' | 'fits' | 'long' | 'unknown';
  /** True when the length is so far from the usual that the manuscript cannot be published as that kind of book. */
  far: boolean;
  note: string;
}

export interface AssessmentNumbers {
  words: number;
  /** Average of the analysis ratings, out of 10. */
  ratingsAverage: number | null;
  /** Open language findings per 1,000 words. */
  languageFindings: number;
  /** Open findings about story, argument or fit for the age group. */
  structuralFindings: number;
  importantFindings: number;
  effort: Effort;
  effortReasons: string[];
  length: LengthFit;
}

export interface Assessment {
  /** Overall quality, 1 to 100. */
  score: number;
  verdict: string;
  strengths: string[];
  weaknesses: string[];
  /** Notes on genre, readership and fit with the publisher's list. */
  market: string;
  effort: Effort;
  effortReason: string;
  recommendation: Recommendation;
  reason: string;
  numbers: AssessmentNumbers;
  /** True once the publisher has changed anything by hand. */
  edited: boolean;
  model: string;
  createdAt: string;
  updatedAt: string;
}

const FICTION_LENGTHS: [RegExp, string, [number, number] | null][] = [
  [/short stor|flash fiction/i, 'a short story', null],
  [/novella/i, 'a novella', [20000, 50000]],
  [/middle[ -]grade/i, 'a middle grade novel', [20000, 55000]],
  [/young adult|\bya\b/i, 'a young adult novel', [50000, 90000]],
  [/fantasy|science fiction|sci-?fi|speculative|epic/i, 'a fantasy or science fiction novel', [90000, 125000]],
  [/thriller|mystery|crime|suspense|detective|horror/i, 'a crime, thriller or horror novel', [70000, 100000]],
  [/romance|romantic/i, 'a romance novel', [60000, 100000]],
  [/historical/i, 'a historical novel', [80000, 120000]],
];
const NONFICTION_LENGTHS: [RegExp, string, [number, number] | null][] = [
  [/essay|article/i, 'an essay', null],
  [/memoir|biograph|autobiograph/i, 'a memoir or biography', [60000, 100000]],
  [/self[ -]help|business|how[ -]to|guide|productivity|advice/i, 'a practical or self-help book', [40000, 70000]],
  [/history|science|politic|econom|philosoph/i, 'a book of narrative non-fiction', [70000, 120000]],
];

const n = (value: number) => value.toLocaleString('en-US');

/** How the length of a manuscript compares with what is usual for its kind. A guide, not a rule. */
export function lengthFit(book: { bookType: BookKind; genre: string; wordCount: number }): LengthFit {
  const words = book.wordCount;
  if (book.bookType === 'children') {
    const format = CHILDRENS_FORMATS.find((f) => words <= f.range[1]) ?? CHILDRENS_FORMATS[CHILDRENS_FORMATS.length - 1];
    return {
      compared: `a ${format.name.toLowerCase()}`, range: format.range, verdict: 'fits', far: false,
      note: `At ${n(words)} words this has the length of a ${format.name.toLowerCase()} (usually ${n(format.range[0])} to ${n(format.range[1])} words, for ages ${format.ages}).`,
    };
  }
  const table = book.bookType === 'nonfiction' ? NONFICTION_LENGTHS : FICTION_LENGTHS;
  const found = table.find(([pattern]) => pattern.test(book.genre));
  const compared = found?.[1] ?? (book.bookType === 'nonfiction' ? 'a non-fiction book' : 'a novel');
  const range = found ? found[2] : book.bookType === 'nonfiction' ? ([50000, 90000] as [number, number]) : ([70000, 110000] as [number, number]);
  if (!range) return { compared, range: null, verdict: 'unknown', far: false, note: `At ${n(words)} words. There is no usual length for ${compared}.` };
  const span = `${n(range[0])} to ${n(range[1])} words`;
  if (words < range[0] * 0.85) {
    const far = words < range[0] * 0.5;
    return { compared, range, verdict: 'short', far, note: `At ${n(words)} words this is ${far ? 'far ' : ''}shorter than ${compared} usually is (${span}).` };
  }
  if (words > range[1] * 1.15) {
    return { compared, range, verdict: 'long', far: words > range[1] * 1.5, note: `At ${n(words)} words this is ${words > range[1] * 1.5 ? 'far ' : ''}longer than ${compared} usually is (${span}).` };
  }
  return { compared, range, verdict: 'fits', far: false, note: `At ${n(words)} words this is within the usual length of ${compared} (${span}).` };
}

/** What the counted findings say about how much editing a manuscript needs. */
export function numbersOf(book: { bookType: BookKind; genre: string; wordCount: number }, stats: BookStats, issues: (Issue & { status?: string })[], synthesis: Synthesis | null): AssessmentNumbers {
  const open = issues.filter((i) => i.status !== 'dismissed');
  const language = open.filter((i) => CATEGORY_INFO[i.category].group === 'language').length;
  const structural = open.filter((i) => CATEGORY_INFO[i.category].group !== 'language');
  const important = open.filter((i) => i.severity === 'high').length;
  const perThousand = stats.words ? Math.round((language / stats.words) * 1000 * 10) / 10 : 0;
  const ratings = synthesis?.ratings ?? [];
  const average = ratings.length ? Math.round((ratings.reduce((sum, r) => sum + r.score, 0) / ratings.length) * 10) / 10 : null;

  let points = 0;
  const reasons: string[] = [];
  if (perThousand > 12) {
    points += 2;
    reasons.push(`Many language findings (${perThousand} per 1,000 words): the prose needs a thorough line edit.`);
  } else if (perThousand > 5) {
    points += 1;
    reasons.push(`A fair number of language findings (${perThousand} per 1,000 words).`);
  } else reasons.push(`Few language findings (${perThousand} per 1,000 words): the prose is fairly clean.`);
  const weight = structural.reduce((sum, i) => sum + (i.severity === 'high' ? 2 : i.severity === 'medium' ? 1 : 0.5), 0);
  if (weight >= 8) {
    points += 2;
    reasons.push(`${structural.length} findings about structure, story or argument, ${important} of them important: this points to developmental work.`);
  } else if (weight >= 3) {
    points += 1;
    reasons.push(`${structural.length} findings about structure, story or argument.`);
  } else reasons.push('Few or no findings about structure, story or argument.');
  if (average !== null) {
    if (average < 5) {
      points += 2;
      reasons.push(`The analysis ratings average ${average} out of 10.`);
    } else if (average < 6.5) {
      points += 1;
      reasons.push(`The analysis ratings average ${average} out of 10.`);
    } else reasons.push(`The analysis ratings average ${average} out of 10.`);
  }
  return {
    words: book.wordCount, ratingsAverage: average, languageFindings: perThousand, structuralFindings: structural.length, importantFindings: important,
    effort: points >= 4 ? 'heavy' : points >= 2 ? 'medium' : 'light', effortReasons: reasons, length: lengthFit(book),
  };
}

export interface AssessmentInput {
  book: { title: string; author: string; bookType: BookKind; genre: string; language: string; wordCount: number };
  /** What the publisher publishes, in their own words. Empty when they have not said. */
  profile: string;
  stats: BookStats;
  synthesis: Synthesis;
  /** The open findings of the analysis that matter most, as short lines. */
  findings: string[];
  numbers: AssessmentNumbers;
}

const text = (max: number) => ({ type: 'string', maxLength: max });

export function buildAssessmentRequest(input: AssessmentInput): { messages: ChatMessage[]; schema: Record<string, unknown> } {
  const { book, synthesis, numbers } = input;
  const system = [
    'You are an experienced acquisitions editor advising a small publisher on a manuscript submitted by a new author. You have the notes of a full editorial analysis in front of you.',
    'Be honest and specific. The publisher must decide whether to spend money and months on this book, so flattery is a disservice. Say plainly what is good and what is not.',
    'You do not know current sales figures or trends. Speak about genre conventions, readership and fit in general terms, and say what the publisher should check for themselves. Never invent comparable titles, sales numbers or prizes.',
    'Base everything on the notes you are given. Do not invent details of the manuscript.',
    'Write in English. Reply with one JSON object and nothing else.',
  ].join('\n');
  const user = [
    `Manuscript: "${book.title}"${book.author ? ` by ${book.author}` : ''}. ${book.bookType === 'children' ? "Children's book" : book.bookType === 'nonfiction' ? 'Non-fiction' : 'Fiction'}${book.genre ? `, ${book.genre}` : ''}${book.language !== 'und' ? `, in ${languageName(book.language)}` : ''}.`,
    numbers.length.note,
    ...(numbers.length.far ? ['A manuscript this far from the usual length cannot be published as it stands, however well it is written. Your verdict, weaknesses and recommendation must say so.'] : []),
    ...(input.profile.trim() ? ['', `What this publisher publishes: ${input.profile.trim().slice(0, 600)}`] : ['', 'The publisher has not described their list, so judge fit with the genre and readership in general.']),
    '',
    `Summary from the analysis: ${synthesis.summary}`,
    ...(synthesis.audience ? [`Likely readers: ${synthesis.audience}`] : []),
    ...(synthesis.structure.assessment ? [`Structure: ${synthesis.structure.assessment}`] : []),
    ...(synthesis.ratings.length ? ['', 'Ratings out of 10:', ...synthesis.ratings.map((r) => `- ${r.label}: ${r.score}. ${r.reason}`)] : []),
    ...(synthesis.strengths.length ? ['', 'Strengths noted:', ...synthesis.strengths.map((s) => `- ${s}`)] : []),
    ...(synthesis.priorities.length ? ['', 'What the analysis says to fix first:', ...synthesis.priorities.map((p) => `- ${p.title}: ${p.detail}`)] : []),
    ...(input.findings.length ? ['', 'Findings:', ...input.findings.slice(0, 14).map((f) => `- ${f}`)] : []),
    '',
    `Counted: ${numbers.languageFindings} language findings per 1,000 words, ${numbers.structuralFindings} findings about structure, story or argument (${numbers.importantFindings} important). By these numbers the editing effort looks ${numbers.effort}.`,
    '',
    'Give a JSON object with these fields:',
    '- "score": overall quality from 1 to 100. 90 and above: ready to publish after a light edit. 70 to 89: strong, needs a normal edit. 50 to 69: promising, needs substantial revision by the author. 30 to 49: serious problems. Below 30: not publishable in its present form.',
    '- "verdict": your judgement of the manuscript in two or three sentences.',
    '- "strengths": up to four, each one sentence, specific to this manuscript.',
    '- "weaknesses": up to five, each one sentence, specific to this manuscript, most serious first.',
    '- "market": notes on genre and readership: what readers of this kind of book expect, how far the manuscript meets that, how it fits what the publisher publishes, and what the publisher should check. Three or four sentences.',
    '- "effort": the editing it would need from the publisher: light, medium or heavy. "effortReason": why, in one sentence.',
    '- "recommendation": accept (take it on), revise (ask the author to revise and send it again) or decline. "reason": why, in one or two sentences.',
  ].join('\n');
  const schema = {
    type: 'object', additionalProperties: false,
    required: ['score', 'verdict', 'strengths', 'weaknesses', 'market', 'effort', 'effortReason', 'recommendation', 'reason'],
    properties: {
      score: { type: 'integer', minimum: 1, maximum: 100 }, verdict: text(500),
      strengths: { type: 'array', maxItems: 4, items: text(220) }, weaknesses: { type: 'array', maxItems: 5, items: text(240) },
      market: text(700), effort: { type: 'string', enum: ['light', 'medium', 'heavy'] }, effortReason: text(240),
      recommendation: { type: 'string', enum: ['accept', 'revise', 'decline'] }, reason: text(400),
    },
  };
  return { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], schema };
}

const clean = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const list = (value: unknown, most: number, max: number) => (Array.isArray(value) ? value.map((v) => clean(v, max)).filter((v) => v.length > 8).slice(0, most) : []);

/**
 * Cleans up the model's assessment. A recommendation must agree with the
 * score it comes with: a model that says "accept" while scoring a
 * manuscript as having serious problems has contradicted itself, and the
 * safer reading (ask for a revision) is taken.
 */
export function normaliseAssessment(raw: Record<string, unknown>, numbers: AssessmentNumbers): Omit<Assessment, 'edited' | 'model' | 'createdAt' | 'updatedAt'> {
  const scoreValue = Number(raw.score);
  const score = Number.isFinite(scoreValue) ? Math.min(100, Math.max(1, Math.round(scoreValue))) : numbers.ratingsAverage !== null ? Math.round(numbers.ratingsAverage * 10) : 50;
  const effort: Effort = raw.effort === 'light' || raw.effort === 'medium' || raw.effort === 'heavy' ? raw.effort : numbers.effort;
  let recommendation: Recommendation = raw.recommendation === 'accept' || raw.recommendation === 'decline' || raw.recommendation === 'revise' ? raw.recommendation : score >= 75 ? 'accept' : score >= 45 ? 'revise' : 'decline';
  let reason = clean(raw.reason, 400);
  if ((recommendation === 'accept' && score < 60) || (recommendation === 'decline' && score >= 75)) {
    reason = `${reason} (The AI recommended to ${recommendation} but scored the manuscript ${score} out of 100. The two do not agree, so this is shown as a revision. Decide for yourself.)`.trim();
    recommendation = 'revise';
  }
  const verdict = clean(raw.verdict, 500);
  let weaknesses = list(raw.weaknesses, 5, 240);
  // A manuscript at a fraction (or a multiple) of the usual length is not publishable as it stands. A model that
  // overlooks this is corrected by the count: the length is named first among the weaknesses, and it is not accepted.
  if (numbers.length?.far) {
    const mentioned = /\b(?:length|short|brief|long|words?|fragment|novella|too thin)\b/i.test(`${verdict} ${weaknesses.join(' ')}`);
    if (!mentioned) weaknesses = [numbers.length.note, ...weaknesses].slice(0, 5);
    if (recommendation === 'accept') {
      reason = `${reason} (The AI recommended to accept, but the manuscript is far from the usual length for its kind, so this is shown as a revision.)`.trim();
      recommendation = 'revise';
    }
  }
  return { score, verdict, strengths: list(raw.strengths, 4, 220), weaknesses, market: clean(raw.market, 700), effort, effortReason: clean(raw.effortReason, 240), recommendation, reason, numbers };
}

/** Asks the model for its assessment of a submission. */
export async function assessSubmission(provider: AiProvider, input: AssessmentInput, chat: ChatOptions = {}): Promise<{ assessment: ReturnType<typeof normaliseAssessment>; tokens: number }> {
  const request = buildAssessmentRequest(input);
  const reply = await provider.chat({ messages: request.messages, jsonSchema: request.schema, temperature: 0.3, maxTokens: 1100 }, chat);
  const raw = parseJsonReply(reply.text);
  if (!raw || (!clean(raw.verdict, 500) && !list(raw.strengths, 4, 220).length && !list(raw.weaknesses, 5, 240).length)) {
    throw new AiError('The model did not return an assessment in the expected form.', true);
  }
  return { assessment: normaliseAssessment(raw, input.numbers), tokens: reply.completionTokens ?? 0 };
}
