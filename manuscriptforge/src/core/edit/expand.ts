import { AiError, type AiProvider, type ChatMessage, type ChatOptions } from '../ai/provider';
import { parseJsonReply, type BookKind, type Segment } from '../analysis/deep';
import { locateQuote } from '../analysis/text';
import { CHILDRENS_FORMATS } from '../analysis/wordlists';
import { languageName } from '../text/language';
import { countWords } from '../text/words';
import { markupToPlain } from './markup';
import { checkNewText, parseWrittenText, type NewTextContext } from './newtext';
import { BOOK_TYPE_PHRASE } from './prompt';
import type { EditOptions, EditStrength, Flag } from './types';
import { markUnverifiedClaims } from './verify';

/**
 * Plans and new text.
 *
 * Developmental editing and "Expand and lengthen" never start by writing.
 * They start with a plan: a list of concrete steps, each tied to a place in
 * the book, that the publisher can edit, cut down, add to and approve. Only
 * approved steps are carried out, and what they produce is again only a
 * suggestion to accept or reject.
 */

export type PlanKind = 'developmental' | 'expansion';

export type ItemKind =
  // What an expansion can add.
  | 'scene' | 'description' | 'interiority' | 'dialogue' | 'example' | 'case-study' | 'explanation' | 'subsection' | 'chapter'
  // What a developmental edit can do.
  | 'restructure' | 'pacing' | 'plot' | 'character' | 'opening' | 'ending' | 'clarity' | 'cut' | 'add' | 'move';

export const ITEM_KINDS: Record<ItemKind, { label: string; hint: string }> = {
  scene: { label: 'New scene', hint: 'a new scene that shows something the book only mentions or skips' },
  description: { label: 'Deeper description', hint: 'place, weather, objects, the senses' },
  interiority: { label: 'Thoughts and feelings', hint: 'what the viewpoint character thinks, feels, remembers or fears' },
  dialogue: { label: 'Dialogue', hint: 'an exchange that reveals character or carries the story' },
  example: { label: 'Example', hint: 'a concrete example that makes an abstract point clear' },
  'case-study': { label: 'Story or case study', hint: 'a longer worked story that illustrates the point' },
  explanation: { label: 'Fuller explanation', hint: 'a step, a reason or a consequence the text passes over too quickly' },
  subsection: { label: 'New sub-section', hint: 'a new section on a topic the chapter should cover' },
  chapter: { label: 'New chapter', hint: 'a whole new chapter' },
  restructure: { label: 'Restructure', hint: 'reorder or reshape the material of the chapter' },
  pacing: { label: 'Pacing', hint: 'tighten what drags, give room to what is rushed' },
  plot: { label: 'Plot or continuity fix', hint: 'close a plot hole or remove a contradiction' },
  character: { label: 'Character and arc', hint: 'motivation, consistency, a clearer change over the book' },
  opening: { label: 'Stronger opening', hint: 'the first paragraphs of the chapter' },
  ending: { label: 'Stronger ending', hint: 'the last paragraphs of the chapter' },
  clarity: { label: 'Clearer argument', hint: 'make the line of thought easy to follow' },
  cut: { label: 'Cut or trim', hint: 'remove what repeats or does not earn its place' },
  add: { label: 'Add missing material', hint: 'a bridge, a missing step, a scene or example the chapter lacks' },
  move: { label: 'Move this chapter', hint: 'put the chapter somewhere else in the book' },
};

export function expansionKinds(kind: BookKind, newChapters: boolean): ItemKind[] {
  const kinds: ItemKind[] = kind === 'nonfiction' ? ['example', 'case-study', 'explanation', 'subsection'] : ['scene', 'description', 'interiority', 'dialogue'];
  return newChapters ? [...kinds, 'chapter'] : kinds;
}

export function developmentalKinds(kind: BookKind): ItemKind[] {
  return kind === 'nonfiction' ? ['restructure', 'clarity', 'opening', 'ending', 'cut', 'add', 'move'] : ['restructure', 'pacing', 'plot', 'character', 'opening', 'ending', 'cut', 'add', 'move'];
}

/** A length to grow to: a total for the book, or a share added to each chosen chapter. */
export type ExpansionTarget = { type: 'total'; words: number } | { type: 'percent'; percent: number };

/** How many words an expansion should add, given the book and the part of it being expanded. */
export function wordsToAdd(target: ExpansionTarget, bookWords: number, scopeWords: number): number {
  const add = target.type === 'total' ? target.words - bookWords : (scopeWords * target.percent) / 100;
  return Math.max(0, Math.round(add));
}

/**
 * Children's books are written to a format, and a picture book that doubles
 * in length is no longer a picture book. Returns the most this book may
 * grow without leaving its format, and the range of a chapter book for the
 * explicit "extend to chapter-book length" choice.
 */
export function childrensLimits(bookWords: number): { format: string; ages: string; maxWords: number; chapterBook: [number, number] } {
  // The shortest books are judged as picture books: a board book is one that happens to be very short, and
  // holding a 150-word text to a board book's 300 words would be stricter than any publisher is.
  const formats = CHILDRENS_FORMATS.filter((f) => f.name !== 'Board book');
  const format = formats.find((f) => bookWords <= f.range[1]) ?? formats[formats.length - 1];
  const chapterBook = CHILDRENS_FORMATS.find((f) => f.name === 'Chapter book')!.range;
  return { format: format.name, ages: format.ages, maxWords: format.range[1], chapterBook };
}

const text = (max: number) => ({ type: 'string', maxLength: max });
const object = (fields: Record<string, unknown>, required = Object.keys(fields)) => ({ type: 'object', properties: fields, required, additionalProperties: false });

export interface PlanContext {
  kind: BookKind;
  language: string;
  bookTitle: string;
  strength: EditStrength;
  /** A digest of the Book Bible. */
  bible?: string;
  instructions?: string;
  /** For children's books: who it is for, for example "Picture book, ages 3 to 7". */
  audience?: string;
}

function bookLine(context: PlanContext): string {
  const language = context.language !== 'und' ? ` in ${languageName(context.language)}` : '';
  return `Book: "${context.bookTitle}" (${context.kind === 'children' ? "children's book" : context.kind}${language}).${context.audience ? ` For: ${context.audience}.` : ''}`;
}

const QUESTION_FIELD = '"question": only if you cannot decide something without guessing about the book, one short question for the publisher. Otherwise an empty string.';

// ----- Planning an expansion ------------------------------------------

export interface ProposedAddition {
  /** Block the new text goes after. */
  blockIndex: number;
  /** The start of that paragraph, shown so the publisher can see the place. */
  anchor: string;
  kind: ItemKind;
  what: string;
  words: number;
  question: string;
}

/** Asks where a passage could be made richer, within a word budget. */
export function buildAdditionsRequest(segment: Segment, budget: number, context: PlanContext & { soFar: string[]; kinds: ItemKind[] }): { messages: ChatMessage[]; schema: Record<string, unknown> } {
  const system = [
    `You are an experienced editor helping a publisher lengthen ${BOOK_TYPE_PHRASE[context.kind]}. You are planning, not writing: you say where new material would make the book better, and what it should be.`,
    'Length must come from substance. Propose only additions a reader would be glad of. Never propose padding, repetition, or restating what the text already says.',
    context.kind === 'nonfiction'
      ? 'Never propose inventing facts, statistics, quotations or studies. Propose examples, explanations and stories that the author can supply or confirm.'
      : 'Do not propose changing what happens. Additions deepen or extend the story that is there.',
    ...(context.kind === 'children' ? ['This is for young readers. Additions must suit the age group and keep the rhythm of the book.'] : []),
    'Write in English. Reply with one JSON object and nothing else.',
  ].join('\n');
  const kinds = context.kinds.filter((k) => k !== 'chapter');
  const user = [
    bookLine(context),
    ...(context.instructions?.trim() ? [`The publisher's notes about this book: ${context.instructions.trim().slice(0, 400)}`] : []),
    ...(context.bible?.trim() ? ['', 'Facts about the book:', context.bible.trim()] : []),
    ...(context.soFar.length ? ['', 'The book so far:', ...context.soFar] : []),
    '',
    `Chapter ${segment.chapterNumber}: ${segment.chapterTitle}${segment.parts > 1 ? ` (part ${segment.part} of ${segment.parts})` : ''}`,
    'Passage, with numbered paragraphs:',
    ...segment.paragraphs.map((p, i) => `[${i + 1}] ${p.text}`),
    '',
    `This passage is ${segment.words} words. The publisher wants about ${budget} more words here.`,
    'Give a JSON object with these fields:',
    '- "summary": what happens or is argued in this passage, in one or two sentences.',
    `- "additions": up to three places where new material would help, totalling about ${budget} words. Fewer, or none, if the passage is already full: say so by proposing less. Each has:`,
    '  "after": the number of the paragraph the new material follows.',
    `  "kind": one of ${kinds.map((k) => `${k} (${ITEM_KINDS[k].hint})`).join('; ')}.`,
    '  "what": an instruction for the writer, specific to this passage, in one or two sentences, starting with a verb such as "Add", "Show" or "Describe". Do not write the new text itself.',
    '  "words": how many words it should be.',
    `  ${QUESTION_FIELD}`,
  ].join('\n');
  const schema = object({
    summary: text(300),
    additions: {
      type: 'array', maxItems: 3,
      items: object({ after: { type: 'integer', minimum: 1, maximum: Math.max(1, segment.paragraphs.length) }, kind: { type: 'string', enum: kinds }, what: text(320), words: { type: 'integer', minimum: 20, maximum: 3000 }, question: text(200) }),
    },
  });
  return { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], schema };
}

const str = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const int = (value: unknown, fallback = 0) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : Number.isFinite(Number(value)) && value !== null && value !== '' ? Math.round(Number(value)) : fallback);
const NO_QUESTION = /^(?:none|no|n\/a|no question|nothing)?[.!]?$/i;

/** Cleans up a planning reply: real places, known kinds, sensible lengths, and a total that respects the budget. */
export function normaliseAdditions(raw: Record<string, unknown>, segment: Segment, budget: number, kinds: ItemKind[]): { summary: string; additions: ProposedAddition[] } {
  const additions: ProposedAddition[] = [];
  const list = Array.isArray(raw.additions) ? (raw.additions as Record<string, unknown>[]) : [];
  for (const entry of list.slice(0, 3)) {
    if (!entry || typeof entry !== 'object') continue;
    const what = str(entry.what, 320);
    if (what.length < 12) continue;
    const after = Math.min(Math.max(int(entry.after, segment.paragraphs.length), 1), segment.paragraphs.length);
    const paragraph = segment.paragraphs[after - 1];
    if (!paragraph) continue;
    const kind = kinds.includes(entry.kind as ItemKind) && entry.kind !== 'chapter' ? (entry.kind as ItemKind) : kinds[0];
    const question = str(entry.question, 200);
    additions.push({ blockIndex: paragraph.index, anchor: paragraph.text.split(/\s+/).slice(0, 12).join(' '), kind, what, words: Math.max(30, int(entry.words, Math.round(budget / Math.max(list.length, 1)))), question: NO_QUESTION.test(question) ? '' : question });
  }
  // A model that asks for far more than the budget is scaled back, keeping its proportions.
  const total = additions.reduce((n, a) => n + a.words, 0);
  if (total > budget * 1.25 && total > 0) for (const a of additions) a.words = Math.max(30, Math.round((a.words * budget) / total / 10) * 10);
  else for (const a of additions) a.words = Math.max(30, Math.round(a.words / 10) * 10);
  return { summary: str(raw.summary, 300), additions };
}

export interface ChapterOutline {
  number: number;
  title: string;
  words: number;
  summary: string;
}

function chapterLines(chapters: ChapterOutline[], maxWords: number): string[] {
  const per = Math.max(16, Math.floor(maxWords / Math.max(chapters.length, 1)));
  return chapters.map((c) => {
    const words = c.summary.split(/\s+/).filter(Boolean);
    return `${c.number}. ${c.title} (${c.words.toLocaleString('en-US')} words)${words.length ? `: ${words.length > per ? `${words.slice(0, per).join(' ')}…` : c.summary}` : ''}`;
  });
}

/** Asks whether the book would gain from whole new chapters, and where. */
export function buildChaptersRequest(chapters: ChapterOutline[], budget: number, most: number, context: PlanContext): { messages: ChatMessage[]; schema: Record<string, unknown> } {
  const system = [
    `You are an experienced editor helping a publisher lengthen ${BOOK_TYPE_PHRASE[context.kind]}. You are planning, not writing.`,
    'Propose a new chapter only where the book has a real gap: a step of the story or the argument that is skipped, a thread that is dropped, a subject a reader would expect. Never propose a chapter that repeats existing material.',
    ...(context.kind === 'nonfiction' ? ['Never propose inventing facts or research. Say what the chapter should cover and what the author must supply.'] : []),
    'Write in English. Reply with one JSON object and nothing else.',
  ].join('\n');
  const user = [
    bookLine(context),
    ...(context.instructions?.trim() ? [`The publisher's notes about this book: ${context.instructions.trim().slice(0, 400)}`] : []),
    ...(context.bible?.trim() ? ['', 'Facts about the book:', context.bible.trim()] : []),
    '',
    'The chapters as they stand:',
    ...chapterLines(chapters, 1100),
    '',
    `The publisher has about ${budget} words to spend on new chapters. Propose at most ${most}, or none if the book has no gap.`,
    'Give a JSON object with one field, "chapters". Each has:',
    '- "after": the number of the chapter it follows (0 to put it first).',
    '- "title": a title in the style of the existing ones.',
    '- "what": what the chapter covers and why the book needs it, in two or three sentences.',
    '- "words": how long it should be.',
    `- ${QUESTION_FIELD}`,
  ].join('\n');
  const schema = object({
    chapters: {
      type: 'array', maxItems: most,
      items: object({ after: { type: 'integer', minimum: 0, maximum: chapters.length }, title: text(90), what: text(420), words: { type: 'integer', minimum: 100, maximum: 12000 }, question: text(200) }),
    },
  });
  return { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], schema };
}

export interface ProposedChapter {
  /** Number of the chapter it follows, 0 for the start of the book. */
  after: number;
  title: string;
  what: string;
  words: number;
  question: string;
}

export function normaliseChapters(raw: Record<string, unknown>, chapterCount: number, budget: number, most: number): ProposedChapter[] {
  const out: ProposedChapter[] = [];
  for (const entry of (Array.isArray(raw.chapters) ? (raw.chapters as Record<string, unknown>[]) : []).slice(0, most)) {
    if (!entry || typeof entry !== 'object') continue;
    const what = str(entry.what, 420);
    const title = str(entry.title, 90);
    if (what.length < 20 || !title) continue;
    const question = str(entry.question, 200);
    out.push({ after: Math.min(Math.max(int(entry.after, chapterCount), 0), chapterCount), title, what, words: Math.max(150, int(entry.words, Math.round(budget / most))), question: NO_QUESTION.test(question) ? '' : question });
  }
  const total = out.reduce((n, c) => n + c.words, 0);
  if (total > budget * 1.25 && total > 0) for (const c of out) c.words = Math.max(150, Math.round((c.words * budget) / total / 50) * 50);
  return out;
}

// ----- Planning a developmental edit ----------------------------------

export interface OutlineInput {
  /** The chapters this request covers, with what the analysis noted about each. */
  chapters: (ChapterOutline & { tension: number })[];
  /** How many chapters the whole book has. */
  chapterCount: number;
  /** The analysis's verdict on the whole book. */
  assessment: string;
  priorities: { title: string; detail: string }[];
  /** Open findings from the analysis that concern these chapters. */
  findings: { chapter: number | null; label: string; detail: string }[];
}

export function buildOutlineRequest(input: OutlineInput, context: PlanContext & { kinds: ItemKind[] }): { messages: ChatMessage[]; schema: Record<string, unknown> } {
  const fiction = context.kind !== 'nonfiction';
  const system = [
    `You are an experienced developmental editor planning the revision of ${BOOK_TYPE_PHRASE[context.kind]} for a publisher. You are planning, not rewriting.`,
    'Turn the analysis into a short list of concrete steps, each for one chapter, that an editor could carry out. Say what to change and why it makes the book better.',
    "Respect the author's story and intent. Propose the smallest set of changes that fixes the real problems. Do not propose changes for the sake of change.",
    ...(context.kind === 'nonfiction' ? ['Never propose inventing facts, statistics or sources.'] : []),
    context.strength === 'light' ? 'Keep to the most important problems: at most one step per chapter.' : context.strength === 'heavy' ? 'Be thorough: cover every real problem the analysis found.' : 'Cover the problems that matter. Leave small ones.',
    'Write in English. Reply with one JSON object and nothing else.',
  ].join('\n');
  const first = input.chapters[0]?.number ?? 1;
  const last = input.chapters[input.chapters.length - 1]?.number ?? first;
  const user = [
    bookLine(context),
    ...(context.instructions?.trim() ? [`The publisher's notes about this book: ${context.instructions.trim().slice(0, 400)}`] : []),
    ...(context.bible?.trim() ? ['', 'Facts about the book:', context.bible.trim()] : []),
    ...(input.assessment ? ['', `The analysis of the whole book: ${input.assessment}`] : []),
    ...(input.priorities.length ? ['', 'What the analysis says to fix first:', ...input.priorities.map((p) => `- ${p.title}: ${p.detail}`)] : []),
    '',
    `Chapters ${first} to ${last} of ${input.chapterCount} (with ${fiction ? 'tension' : 'engagement'} out of 10):`,
    ...input.chapters.map((c) => `${c.number}. ${c.title} (${c.words.toLocaleString('en-US')} words, ${c.tension}/10): ${c.summary.split(/\s+/).slice(0, 70).join(' ')}`),
    ...(input.findings.length ? ['', 'Problems the analysis found in these chapters:', ...input.findings.slice(0, 24).map((f) => `- ${f.chapter ? `Chapter ${f.chapter}` : 'Whole book'}, ${f.label}: ${f.detail}`)] : []),
    '',
    'Give a JSON object with one field, "steps": the plan for these chapters, most important first. Each step has:',
    `- "chapter": the number of the chapter it concerns (${first} to ${last}).`,
    `- "kind": one of ${context.kinds.map((k) => `${k} (${ITEM_KINDS[k].hint})`).join('; ')}.`,
    '- "what": the change to make, concrete enough to act on, in one or two sentences.',
    '- "why": the problem it solves, in one sentence.',
    '- "moveAfter": only for kind "move": the number of the chapter it should follow (0 for the start). Otherwise 0.',
    `- ${QUESTION_FIELD}`,
  ].join('\n');
  const schema = object({
    steps: {
      type: 'array', maxItems: 8,
      items: object({ chapter: { type: 'integer', minimum: first, maximum: last }, kind: { type: 'string', enum: context.kinds }, what: text(340), why: text(220), moveAfter: { type: 'integer', minimum: 0, maximum: input.chapterCount }, question: text(200) }),
    },
  });
  return { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], schema };
}

export interface ProposedStep {
  chapter: number;
  kind: ItemKind;
  what: string;
  why: string;
  /** For a move: the chapter to follow, 0 for the start of the book. */
  moveAfter: number | null;
  question: string;
}

export function normaliseSteps(raw: Record<string, unknown>, input: OutlineInput, kinds: ItemKind[]): ProposedStep[] {
  const numbers = new Set(input.chapters.map((c) => c.number));
  const out: ProposedStep[] = [];
  const seen = new Set<string>();
  for (const entry of (Array.isArray(raw.steps) ? (raw.steps as Record<string, unknown>[]) : []).slice(0, 8)) {
    if (!entry || typeof entry !== 'object') continue;
    const chapter = int(entry.chapter, -1);
    const what = str(entry.what, 340);
    if (!numbers.has(chapter) || what.length < 12) continue;
    let kind = kinds.includes(entry.kind as ItemKind) ? (entry.kind as ItemKind) : kinds[0];
    const moveAfter = int(entry.moveAfter, -1);
    // A move that goes nowhere is not a move.
    if (kind === 'move' && (moveAfter < 0 || moveAfter > input.chapterCount || moveAfter === chapter || moveAfter === chapter - 1)) kind = 'restructure';
    const key = `${chapter}|${kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const question = str(entry.question, 200);
    out.push({ chapter, kind, what, why: str(entry.why, 220), moveAfter: kind === 'move' ? moveAfter : null, question: NO_QUESTION.test(question) ? '' : question });
  }
  return out;
}

/** A plan made without the model, from the analysis alone, for when the model's reply cannot be used. */
export function stepsFromFindings(input: OutlineInput, kinds: ItemKind[]): ProposedStep[] {
  const guess = (label: string): ItemKind => {
    const l = label.toLowerCase();
    const pick = (k: ItemKind) => (kinds.includes(k) ? k : kinds[0]);
    if (/opening/.test(l)) return pick('opening');
    if (/ending/.test(l)) return pick('ending');
    if (/pacing/.test(l)) return pick('pacing');
    if (/plot|continuity/.test(l)) return pick('plot');
    if (/character|point-of-view|showing/.test(l)) return pick('character');
    if (/repeat/.test(l)) return pick('cut');
    if (/gap|example|support/.test(l)) return pick('add');
    if (/unclear|clarity/.test(l)) return pick(kinds.includes('clarity') ? 'clarity' : 'restructure');
    return pick('restructure');
  };
  const numbers = new Set(input.chapters.map((c) => c.number));
  const seen = new Set<string>();
  const out: ProposedStep[] = [];
  for (const finding of input.findings) {
    if (!finding.chapter || !numbers.has(finding.chapter) || !finding.detail.trim()) continue;
    const kind = guess(finding.label);
    if (seen.has(`${finding.chapter}|${kind}`)) continue;
    seen.add(`${finding.chapter}|${kind}`);
    out.push({ chapter: finding.chapter, kind, what: `Address this: ${finding.detail}`.slice(0, 340), why: finding.label, moveAfter: null, question: '' });
  }
  return out.slice(0, 8);
}

// ----- Writing new text -----------------------------------------------

export interface WriteTask {
  kind: ItemKind;
  /** What to write, as approved by the publisher. */
  what: string;
  words: number;
  chapterTitle: string;
  /** The text just before the place for the new passage, and just after it. */
  before: string;
  after: string;
  /** What the book has covered up to this point, for a new chapter. */
  storySoFar?: string[];
  /** The publisher's answer to a question the plan raised, or a note for a second attempt. */
  note?: string;
  /** An earlier attempt the publisher was not happy with. */
  previous?: string;
}

function writingRules(options: EditOptions, task: WriteTask): string[] {
  const language = options.language && options.language !== 'und' ? languageName(options.language) : '';
  const voice = options.voice;
  const rules = [
    `Write only the new text, about ${task.words} words. No heading, no title, no commentary before or after.`,
    "Write in the author's voice, so that a reader cannot tell where the author stops and you begin.",
    ...(voice?.description ? [`How the author writes: ${voice.description}`] : []),
    ...(voice?.dialogueStyle && options.bookType !== 'nonfiction' ? [`Dialogue in this book: ${voice.dialogueStyle}`] : []),
    ...(voice?.numbers ? [`The author's sentences average about ${Math.round(voice.numbers.avgSentenceWords)} words, and paragraphs about ${Math.round(voice.numbers.avgParagraphWords)} words. Keep to that rhythm.`] : []),
    ...(voice && (voice.pov || voice.tense) && options.bookType !== 'nonfiction' ? [`Keep the narration as it is: ${[voice.pov, voice.tense && `${voice.tense} tense`].filter(Boolean).join(', ')}.`] : []),
    'Add something new. Do not repeat, summarise or paraphrase what the surrounding text already says. No padding.',
    'The new text follows the text before it and leads into the text after it without a seam. Do not repeat either.',
    'Stay consistent with the facts of the book. Do not introduce new named people or places unless the task asks for them, and do not change anything that has already happened.',
    language ? `Write in ${language}.` : 'Write in the language of the surrounding text.',
    'Use *asterisks* for italics where the author would. Leave a blank line between paragraphs.',
  ];
  if (options.bookType === 'nonfiction') {
    rules.push('Never invent facts, statistics, dates, quotations, studies, names of real people or sources. Where the text needs one that you were not given, write the sentence in general terms and put [VERIFY] straight after it, so that the author can supply the real one.');
  }
  if (options.bookType === 'children') {
    rules.push('This is for young readers. Use the same simple words and short sentences as the author. Keep the rhythm for reading aloud. Nothing frightening or unsuitable for the age group.');
  }
  rules.push('If something essential is unclear and guessing could contradict the book, add one last line starting with "QUESTION:" and a short question for the publisher. Otherwise do not.');
  return rules;
}

export function buildWriteMessages(task: WriteTask, options: EditOptions): ChatMessage[] {
  const custom = [options.styleGuide?.trim(), options.instructions?.trim()].filter(Boolean).join('\n');
  const system = [
    `You are a skilled ghostwriter working with a publisher to lengthen ${BOOK_TYPE_PHRASE[options.bookType]}. The publisher has approved a plan, and you are writing one piece of it.`,
    '',
    'Rules:',
    ...writingRules(options, task).map((rule) => `- ${rule}`),
    ...(options.bible?.trim() ? ['', 'Facts about this book:', options.bible.trim()] : []),
    ...(custom ? ['', "The publisher's own rules for this book:", custom] : []),
  ].join('\n');
  const user = [
    `Chapter: ${task.chapterTitle}`,
    ...(task.storySoFar?.length ? ['', 'The book up to here:', ...task.storySoFar] : []),
    '',
    task.before ? 'The text just before the new passage:' : 'The new passage opens the chapter.',
    ...(task.before ? [task.before] : []),
    '',
    task.after ? 'The text just after it:' : 'Nothing follows it yet.',
    ...(task.after ? [task.after] : []),
    '',
    `Your task (${ITEM_KINDS[task.kind].label.toLowerCase()}): ${task.what}`,
    ...(task.note?.trim() && !task.previous ? [`The publisher adds: ${task.note.trim()}`] : []),
    `Write about ${task.words} words.`,
  ].join('\n');
  const messages: ChatMessage[] = [{ role: 'system', content: system }, { role: 'user', content: user }];
  if (task.previous) {
    messages.push({ role: 'assistant', content: task.previous });
    messages.push({ role: 'user', content: `The publisher was not happy with that version and says: "${(task.note ?? '').trim()}"\nWrite it again, following this request and the same rules.` });
  }
  return messages;
}

/** Breaks a long piece of writing into beats, so that each request stays a size a model writes well. */
export function buildBeatsRequest(task: WriteTask, count: number, options: EditOptions): { messages: ChatMessage[]; schema: Record<string, unknown> } {
  const system = [
    `You are planning a piece of new writing for ${BOOK_TYPE_PHRASE[options.bookType]}, to be written in ${count} consecutive parts.`,
    'Say in one or two sentences what each part covers, in order, so that together they carry out the task without repeating each other.',
    ...(options.bookType === 'nonfiction' ? ['Do not plan invented facts, statistics or sources.'] : []),
    'Reply with one JSON object and nothing else.',
  ].join('\n');
  const user = [
    `Chapter: ${task.chapterTitle}`,
    ...(options.bible?.trim() ? ['', 'Facts about this book:', options.bible.trim()] : []),
    ...(task.storySoFar?.length ? ['', 'The book up to here:', ...task.storySoFar] : []),
    ...(task.before ? ['', 'The text just before the new writing:', task.before] : []),
    ...(task.after ? ['', 'The text just after it:', task.after] : []),
    '',
    `Task (${ITEM_KINDS[task.kind].label.toLowerCase()}, about ${task.words} words in all): ${task.what}`,
    ...(task.note?.trim() ? [`The publisher adds: ${task.note.trim()}`] : []),
    '',
    `Give a JSON object with one field, "parts": a list of exactly ${count} strings.`,
  ].join('\n');
  return { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], schema: object({ parts: { type: 'array', minItems: count, maxItems: count, items: text(260) } }) };
}

export interface WrittenText {
  paragraphs: string[];
  question: string;
  flags: Flag[];
  warnings: string[];
  words: number;
  completionTokens: number;
}

/** The most one request is asked to write. Longer pieces are written in parts. */
export const WORDS_PER_REQUEST = 550;

const tailWords = (value: string, count: number) => {
  const words = value.split(/\s+/).filter(Boolean);
  return words.length <= count ? words.join(' ') : `… ${words.slice(-count).join(' ')}`;
};

async function writeOnce(provider: AiProvider, task: WriteTask, options: EditOptions, chat: ChatOptions): Promise<{ paragraphs: string[]; question: string; tokens: number }> {
  const reply = await provider.chat({ messages: buildWriteMessages(task, options), temperature: 0.7, maxTokens: Math.min(4096, Math.round(task.words * 2.2) + 250) }, chat);
  const parsed = parseWrittenText(reply.text);
  // Text that stopped at the token limit ends mid-sentence: the unfinished paragraph is dropped.
  if (reply.finishReason === 'length' && parsed.paragraphs.length > 1) parsed.paragraphs.pop();
  const script = (value: string) => (/[\p{Script=Cyrillic}]/u.test(value) ? 'c' : /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(value) ? 'h' : /[\p{Script=Arabic}]/u.test(value) ? 'a' : 'l');
  const around = `${task.before} ${task.after}`.trim();
  const body = parsed.paragraphs.join(' ');
  if (countWords(markupToPlain(body)) < 8) throw new AiError('The model did not write anything usable.', true);
  if (around.length > 40 && script(around) !== script(body)) throw new AiError('The model wrote in a different language from the book.', true);
  return { paragraphs: parsed.paragraphs, question: parsed.question, tokens: reply.completionTokens ?? 0 };
}

/**
 * Writes one approved addition. A long one is first broken into beats and
 * then written beat by beat, each continuing from the end of the last. The
 * result is checked against the chapter and the author's voice.
 */
export async function writeAddition(provider: AiProvider, task: WriteTask, options: EditOptions, check: Omit<NewTextContext, 'targetWords' | 'voice' | 'bookType'>, chat: ChatOptions = {}): Promise<WrittenText> {
  let paragraphs: string[] = [];
  let question = '';
  let tokens = 0;
  const parts = task.previous ? 1 : Math.ceil(task.words / WORDS_PER_REQUEST);
  if (parts <= 1) {
    const written = await writeOnce(provider, task, options, chat);
    ({ paragraphs, question } = written);
    tokens = written.tokens;
  } else {
    const request = buildBeatsRequest(task, parts, options);
    const reply = await provider.chat({ messages: request.messages, jsonSchema: request.schema, temperature: 0.4, maxTokens: parts * 110 + 150 }, { signal: chat.signal });
    tokens += reply.completionTokens ?? 0;
    const raw = parseJsonReply(reply.text);
    let beats = (Array.isArray(raw?.parts) ? (raw!.parts as unknown[]) : []).map((b) => str(b, 260)).filter((b) => b.length > 8).slice(0, parts);
    // Without usable beats, the task itself is split evenly: the writing still gets done.
    if (beats.length < 2) beats = Array.from({ length: parts }, (_, i) => `Part ${i + 1} of ${parts} of: ${task.what}`);
    const each = Math.round(task.words / beats.length / 10) * 10;
    for (let i = 0; i < beats.length; i++) {
      const written = await writeOnce(
        provider,
        {
          ...task,
          words: each,
          what: `${task.what}\nThis is part ${i + 1} of ${beats.length}. In this part: ${beats[i]}${i + 1 < beats.length ? `\nThe next part will cover: ${beats[i + 1]} Do not write that yet.` : '\nThis part brings the new passage to its end.'}`,
          before: paragraphs.length ? tailWords(paragraphs.map(markupToPlain).join('\n'), 180) : task.before,
          after: i + 1 < beats.length ? '' : task.after,
        },
        options,
        chat,
      );
      paragraphs.push(...written.paragraphs);
      if (!question) question = written.question;
      tokens += written.tokens;
    }
  }
  if (options.bookType === 'nonfiction') paragraphs = paragraphs.map((p) => markUnverifiedClaims(p).text);
  const checked = checkNewText(paragraphs, { ...check, voice: options.voice, bookType: options.bookType, targetWords: task.words });
  return { paragraphs, question, flags: checked.flags, warnings: checked.warnings, words: countWords(paragraphs.map(markupToPlain).join(' ')), completionTokens: tokens };
}

/** Asks the model whether new text contradicts what the Book Bible records. */
export function buildConsistencyRequest(paragraphs: string[], facts: string): { messages: ChatMessage[]; schema: Record<string, unknown> } {
  const system = [
    'You check new text for a book against the established facts of that book.',
    'Report only real contradictions: something the new text states that cannot be true given the facts. Something merely new, or not mentioned in the facts, is not a contradiction.',
    'Most new text has none. An empty list is the usual answer. Reply with one JSON object and nothing else.',
  ].join('\n');
  const user = [
    'Established facts:',
    facts,
    '',
    'New text:',
    ...paragraphs.map(markupToPlain),
    '',
    'Give a JSON object with one field, "contradictions": a list, usually empty. Each entry has "quote" (the exact words of the new text that are wrong, at most twelve words) and "problem" (which fact they contradict, in one sentence).',
  ].join('\n');
  return { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], schema: object({ contradictions: { type: 'array', maxItems: 3, items: object({ quote: text(140), problem: text(220) }) } }) };
}

/** Checks new text against the Bible's facts. A failed check is no check: it returns nothing rather than a false alarm. */
export async function checkConsistency(provider: AiProvider, paragraphs: string[], facts: string, chat: ChatOptions = {}): Promise<{ problems: string[]; tokens: number }> {
  if (!facts.trim() || !paragraphs.length) return { problems: [], tokens: 0 };
  const request = buildConsistencyRequest(paragraphs, facts);
  const reply = await provider.chat({ messages: request.messages, jsonSchema: request.schema, temperature: 0.1, maxTokens: 400 }, { signal: chat.signal });
  const raw = parseJsonReply(reply.text);
  const plain = paragraphs.map(markupToPlain);
  const problems: string[] = [];
  for (const entry of Array.isArray(raw?.contradictions) ? (raw!.contradictions as Record<string, unknown>[]) : []) {
    const quote = str(entry?.quote, 140);
    const problem = str(entry?.problem, 220);
    // As with findings in the analysis, a complaint must point at words that are really there.
    if (quote && problem && locateQuote(plain, quote)) problems.push(`"${quote}": ${problem}`);
  }
  return { problems: problems.slice(0, 3), tokens: reply.completionTokens ?? 0 };
}
