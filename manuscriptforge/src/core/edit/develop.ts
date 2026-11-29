import { AiError, type AiProvider, type ChatMessage, type ChatOptions } from '../ai/provider';
import { languageName } from '../text/language';
import { countWords } from '../text/words';
import { isUsableRevision, mixedUpParagraphs } from './gates';
import { markupToPlain } from './markup';
import { checkNewText, type NewTextContext } from './newtext';
import { parseEditReply, type ParsedParagraph } from './parse';
import { toEdit } from './pipeline';
import { BOOK_TYPE_PHRASE, passageLanguage, replyTokenLimit } from './prompt';
import type { Chunk, EditOptions, Flag, ParagraphEdit } from './types';
import { markUnverifiedClaims } from './verify';

/**
 * The developmental pass.
 *
 * Unlike a line edit, a developmental edit may reshape a passage: rewrite
 * paragraphs, cut them, and add new ones. It only ever does so to carry out
 * a plan the publisher has approved for that chapter, and everything it
 * proposes is still a suggestion to accept or reject.
 */

export interface Addition {
  /** Index of the block the new paragraphs go after, or -1 for the start of the chapter. */
  afterBlockIndex: number;
  /** The paragraph the new text follows, in markup, used to find the place again later. */
  anchor: string;
  paragraphs: string[];
  note: string;
  flags: Flag[];
  warnings: string[];
}

export interface Cut {
  blockIndex: number;
  original: string;
  note: string;
}

export interface DevelopResult {
  edits: ParagraphEdit[];
  cuts: Cut[];
  additions: Addition[];
  discarded: number;
  missing: number;
  completionTokens: number;
  tokensPerSecond?: number;
}

export function buildDevelopMessages(chunk: Chunk, options: EditOptions, directives: string[], alreadyAdded: string[] = []): ChatMessage[] {
  const passage = passageLanguage(chunk, options.language);
  const language = passage.code && passage.code !== 'und' ? languageName(passage.code) : '';
  const rules = [
    'Carry out the plan where it concerns this passage. A paragraph the plan does not concern must come back exactly as it is: do not polish it.',
    'You may rewrite a paragraph, cut a paragraph, and add new paragraphs.',
    "Keep the author's voice, tone, point of view and tense. New sentences must sound like the author wrote them.",
    'Do not change names. Do not change facts or events unless the plan asks for exactly that.',
    'New material the plan asks for is added once in the chapter, where it fits best. If it does not belong in this passage, do not add it here.',
    language ? `The text is in ${language}. Keep it in ${language}. Do not translate.` : 'Keep the text in its original language.',
    'Keep the formatting marks as the author uses them: *italic*, **bold**.',
  ];
  if (options.bookType === 'nonfiction') {
    rules.push('Never invent facts, statistics, quotations, studies or sources. If a new sentence needs a fact you were not given, write it and put [VERIFY] straight after it.');
  }
  if (options.bookType === 'children') rules.push('This is for young readers. Keep words and sentences as simple as the author keeps them.');
  if (options.strength === 'light') rules.push('Make the smallest changes that carry out the plan.');
  if (options.strength === 'heavy') rules.push('Be thorough: rework as much of the passage as the plan needs.');

  const voice = options.voice;
  const voiceLines = voice
    ? [
        voice.description && `How the author writes: ${voice.description}`,
        voice.numbers && `Sentences average about ${Math.round(voice.numbers.avgSentenceWords)} words.`,
        (voice.pov || voice.tense) && `Narration: ${[voice.pov, voice.tense && `${voice.tense} tense`].filter(Boolean).join(', ')}.`,
      ].filter(Boolean)
    : [];
  const custom = [options.styleGuide?.trim(), options.instructions?.trim()].filter(Boolean).join('\n');

  const system = [
    `You are a developmental editor revising ${BOOK_TYPE_PHRASE[options.bookType]} for a publisher, following a plan the publisher has approved.`,
    '',
    'The plan for this chapter:',
    ...directives.map((d) => `- ${d}`),
    ...(alreadyAdded.length ? ['', 'Already added earlier in this chapter (do not add these again):', ...alreadyAdded.map((a) => `- ${a}`)] : []),
    '',
    'Rules:',
    ...rules.map((rule) => `- ${rule}`),
    ...(voiceLines.length ? ['', ...(voiceLines as string[])] : []),
    ...(options.bible?.trim() ? ['', 'Facts about this book. Stay consistent with them:', options.bible.trim()] : []),
    ...(custom ? ['', "The publisher's own rules for this book:", custom] : []),
    '',
    'Reply format. Return every paragraph with its id, changed or not, each followed by a note of at most 12 words ("no change" if untouched).',
    'To cut a paragraph, write <cut id="N">reason</cut> instead of the paragraph.',
    'To add paragraphs after paragraph N, write <new after="N">the new text, with a blank line between paragraphs</new>. Use after="0" to add before the first paragraph.',
    'Output nothing else.',
    '',
    'Example output:',
    '<p id="1">The rewritten first paragraph.</p>',
    '<note id="1">opens on the action, as planned</note>',
    '<cut id="2">repeats what chapter one already told us</cut>',
    '<p id="3">A paragraph the plan does not concern, returned exactly as it was.</p>',
    '<note id="3">no change</note>',
    '<new after="3">A new paragraph that the plan asked for.</new>',
  ].join('\n');

  const user = [
    ...(chunk.contextBefore ? ['For context only, the text just before this passage (do not edit or repeat it):', chunk.contextBefore, ''] : []),
    `Revise ${chunk.items.length === 1 ? 'this paragraph' : `these ${chunk.items.length} paragraphs`} according to the plan:`,
    ...chunk.items.map((item) => `<p id="${item.n}">${item.markup}</p>`),
  ].join('\n');
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

export interface DevelopReply {
  paragraphs: Map<number, ParsedParagraph>;
  cuts: Map<number, string>;
  additions: { after: number; paragraphs: string[] }[];
}

const tidy = (text: string) => text.replace(/[ \t]*\n[ \t]*/g, ' ').replace(/\s+/g, ' ').trim();

/** Reads a developmental reply: paragraphs and notes as in any edit, plus cuts and additions. */
export function parseDevelopReply(reply: string, lineBreakIds: Set<number> = new Set()): DevelopReply {
  let text = reply.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<think>[\s\S]*$/i, '').replace(/```[a-z]*\n?/gi, '');
  const additions: DevelopReply['additions'] = [];
  const cuts = new Map<number, string>();
  const next = '(?=<(?:p\\s+id|note|new|cut)\\b)';
  text = text.replace(new RegExp(`<new\\s+after\\s*=\\s*["']?(\\d+)["']?\\s*>([\\s\\S]*?)(?:</new>|${next}|$)`, 'gi'), (_, after: string, body: string) => {
    const paragraphs = body.split(/\n\s*\n/).map(tidy).filter(Boolean);
    if (paragraphs.length) additions.push({ after: Number(after), paragraphs });
    return '\n';
  });
  text = text.replace(new RegExp(`<cut\\s+id\\s*=\\s*["']?(\\d+)["']?\\s*(?:/>|>([\\s\\S]*?)(?:</cut>|${next}|$))`, 'gi'), (_, id: string, reason: string | undefined) => {
    if (!cuts.has(Number(id))) cuts.set(Number(id), tidy(reason ?? '').slice(0, 200));
    return '\n';
  });
  return { paragraphs: parseEditReply(text, lineBreakIds), cuts, additions };
}

/**
 * Sends one passage with the chapter's plan and turns the reply into
 * proposed edits, cuts and additions. Nothing here changes the book.
 */
export async function developChunk(
  provider: AiProvider,
  chunk: Chunk,
  options: EditOptions,
  directives: string[],
  context: { alreadyAdded?: string[]; newText: NewTextContext },
  chat: ChatOptions = {},
): Promise<DevelopResult> {
  const reply = await provider.chat(
    { messages: buildDevelopMessages(chunk, options, directives, context.alreadyAdded), temperature: 0.5, maxTokens: Math.min(8192, Math.round(replyTokenLimit(chunk) * 1.8) + 500) },
    chat,
  );
  const lineBreaks = new Set(chunk.items.filter((item) => item.markup.includes('\n')).map((item) => item.n));
  const parsed = parseDevelopReply(reply.text, lineBreaks);
  if (!parsed.paragraphs.size && !parsed.cuts.size && !parsed.additions.length && chunk.items.length) {
    throw new AiError('The model did not reply in the expected format.', true);
  }
  // When paragraphs come back under the wrong numbers, nothing in the reply can be placed with confidence:
  // not the rewrites, not the cuts, not the additions. The passage is asked for again, and failing that left alone.
  if (mixedUpParagraphs(chunk.items, parsed.paragraphs).length) {
    throw new AiError('The model lost track of which paragraph was which, so its changes to this passage were not used.', true);
  }
  const nonfiction = options.bookType === 'nonfiction';
  const byNumber = new Map(chunk.items.map((item) => [item.n, item]));
  const result: DevelopResult = { edits: [], cuts: [], additions: [], discarded: 0, missing: 0, completionTokens: reply.completionTokens ?? 0, tokensPerSecond: reply.tokensPerSecond };

  // A reply cut off by the token limit ends mid-paragraph: its last paragraph cannot be trusted.
  const cutOffId = reply.finishReason === 'length' && parsed.paragraphs.size ? Math.max(...parsed.paragraphs.keys()) : -1;
  // A model that "cuts" most of a passage has misread the task. Cuts are kept only when they are the exception.
  const cutsAllowed = parsed.cuts.size <= Math.max(1, Math.floor(chunk.items.length * 0.4));
  if (!cutsAllowed) result.discarded += parsed.cuts.size;

  for (const item of chunk.items) {
    if (cutsAllowed && parsed.cuts.has(item.n) && !item.heading) {
      result.cuts.push({ blockIndex: item.blockIndex, original: item.markup, note: parsed.cuts.get(item.n) || 'Cut, as the plan asks' });
      continue;
    }
    const entry = parsed.paragraphs.get(item.n);
    if (!entry || item.n === cutOffId) {
      // A paragraph that was cut (but cuts were refused) or left out simply stays as written.
      if (!parsed.cuts.has(item.n)) result.missing++;
      continue;
    }
    if (entry.text === item.markup) continue;
    if (!isUsableRevision(item.markup, entry.text)) {
      result.discarded++;
      continue;
    }
    const text = nonfiction ? keepOnlyNewMarks(item.markup, entry.text) : entry.text;
    const edit = toEdit(item.blockIndex, item.markup, text, entry.note, options);
    if (edit) result.edits.push(edit);
  }

  const existing = new Set(chunk.items.map((item) => markupToPlain(item.markup).trim()));
  for (const addition of parsed.additions) {
    const anchorItem = addition.after === 0 ? null : byNumber.get(addition.after);
    if (addition.after !== 0 && !anchorItem) {
      result.discarded++;
      continue;
    }
    // New text that only repeats a paragraph of the passage is not an addition.
    let paragraphs = addition.paragraphs.filter((p) => !existing.has(markupToPlain(p).trim()) && !/<\/?(?:p|note|new|cut)\b/i.test(p));
    if (nonfiction) paragraphs = paragraphs.map((p) => markUnverifiedClaims(p).text);
    if (!paragraphs.length || countWords(paragraphs.map(markupToPlain).join(' ')) < 4) {
      result.discarded++;
      continue;
    }
    const first = chunk.items[0];
    const check = checkNewText(paragraphs, context.newText);
    result.additions.push({
      afterBlockIndex: anchorItem ? anchorItem.blockIndex : first ? first.blockIndex - 1 : -1,
      anchor: anchorItem ? anchorItem.markup : '',
      paragraphs,
      note: 'New text, as the plan asks',
      flags: check.flags,
      warnings: check.warnings,
    });
  }
  return result;
}

/** In a rewritten non-fiction paragraph, sentences that state new checkable claims get a [VERIFY] mark. */
function keepOnlyNewMarks(original: string, revised: string): string {
  const before = markupToPlain(original);
  // Only numbers that the original did not contain make a rewritten sentence a new claim.
  const known = new Set(before.match(/\d+(?:[.,]\d+)*/g) ?? []);
  return markUnverifiedClaims(revised, (sentence) => (markupToPlain(sentence).match(/\d+(?:[.,]\d+)*/g) ?? []).some((n) => !known.has(n))).text;
}
