import { splitDialogue, splitSentences, wordsOf } from '../analysis/text';
import { PAST_MARKERS, PRESENT_MARKERS } from '../analysis/wordlists';
import { countWords } from '../text/words';
import { properNouns } from './gates';
import { markupToPlain } from './markup';
import type { EditOptions, Flag } from './types';
import { hasVerifyMark, stripVerifyMarks } from './verify';

/**
 * Checks on text the AI wrote from scratch (new scenes, examples, bridges).
 * A rewritten paragraph can be compared with its original. New text has no
 * original, so it is compared with the book around it instead: its names,
 * its wording, its rhythm and its narration.
 */
export interface NewTextContext {
  /** The whole chapter the text goes into, as plain text. */
  chapterText: string;
  /** Names known from the Book Bible. */
  knownNames: string[];
  voice?: EditOptions['voice'];
  bookType: EditOptions['bookType'];
  /** Words that were asked for, when the text was written to a length. */
  targetWords?: number;
}

function ngrams(words: string[], n: number): string[] {
  const out: string[] = [];
  for (let i = 0; i + n <= words.length; i++) out.push(words.slice(i, i + n).join(' '));
  return out;
}

/** The person and tense of a stretch of narration, or "unclear" when there is too little to tell. */
export function narrationOf(plain: string): { person: 'first' | 'third' | 'unclear'; tense: 'past' | 'present' | 'unclear' } {
  const narration = plain.split(/\n+/).map((p) => splitDialogue(p).narration).join('\n');
  const words = wordsOf(narration).length;
  if (words < 40) return { person: 'unclear', tense: 'unclear' };
  const first = (narration.match(/\b(?:I|my|me|myself|we|our)\b/g)?.length ?? 0) / words;
  const past = narration.match(PAST_MARKERS)?.length ?? 0;
  const present = narration.match(PRESENT_MARKERS)?.length ?? 0;
  return {
    person: first > 0.02 ? 'first' : first < 0.004 ? 'third' : 'unclear',
    tense: past + present < 4 ? 'unclear' : past > present * 2 ? 'past' : present > past * 2 ? 'present' : 'unclear',
  };
}

export function checkNewText(paragraphs: string[], context: NewTextContext): { flags: Flag[]; warnings: string[] } {
  const flags: Flag[] = [];
  const warnings: string[] = [];
  const markup = paragraphs.join('\n');
  const plain = stripVerifyMarks(markupToPlain(markup));
  const words = countWords(plain);

  if (context.targetWords && words >= 1) {
    if (words < context.targetWords * 0.5) flags.push('short');
    else if (words > context.targetWords * 1.8) flags.push('long');
  }

  // Padding shows up as wording lifted from the chapter itself.
  const have = new Set(ngrams(wordsOf(context.chapterText.toLowerCase()), 5));
  const mine = ngrams(wordsOf(plain.toLowerCase()), 5);
  if (mine.length >= 20 && mine.filter((g) => have.has(g)).length / mine.length > 0.12) flags.push('repeats');

  // A capitalised name that appears nowhere in the chapter or the Book Bible is the AI's invention.
  const knownLower = new Set([...properNouns(context.chapterText)].map((n) => n.toLowerCase()));
  for (const name of context.knownNames) for (const part of name.split(/\s+/)) knownLower.add(part.toLowerCase());
  const chapterLower = context.chapterText.toLowerCase();
  // "Thorne's" is the name Thorne.
  const bare = (name: string) => name.replace(/['’]s?$/, '');
  const invented = [...new Set([...properNouns(plain)].map(bare))].filter((n) => n.length > 1 && !knownLower.has(n.toLowerCase()) && !chapterLower.includes(n.toLowerCase()));
  if (invented.length) {
    flags.push('new-names');
    warnings.push(`New name${invented.length === 1 ? '' : 's'}: ${invented.slice(0, 6).join(', ')}`);
  }

  const sentences = paragraphs.flatMap((p) => splitSentences(stripVerifyMarks(markupToPlain(p))));
  const average = sentences.length ? words / sentences.length : 0;
  const authors = context.voice?.numbers?.avgSentenceWords ?? 0;
  if (sentences.length >= 4 && authors > 0) {
    if (context.bookType === 'children' && average > Math.max(authors * 1.4, authors + 4)) {
      flags.push('reading-level');
      warnings.push(`Sentences average ${Math.round(average)} words. The book's average is ${Math.round(authors)}.`);
    } else if (average > authors * 1.6 || average < authors * 0.5) {
      flags.push('voice');
      warnings.push(`Sentences average ${Math.round(average)} words. The author's average is ${Math.round(authors)}.`);
    }
  }

  if (context.bookType !== 'nonfiction' && context.voice) {
    const narration = narrationOf(plain);
    const pov = context.voice.pov.toLowerCase();
    const tense = context.voice.tense.toLowerCase();
    const personOff = (pov.includes('first') && narration.person === 'third') || (pov.includes('third') && narration.person === 'first');
    const tenseOff = (tense.includes('past') && narration.tense === 'present') || (tense.includes('present') && narration.tense === 'past');
    if (personOff || tenseOff) flags.push('narration');
  }

  if (hasVerifyMark(markup)) flags.push('verify');
  return { flags, warnings };
}

/**
 * Turns a model's free-form reply into clean paragraphs: no preamble
 * ("Here is the scene:"), no headings, no code fences, no closing remarks.
 * A final line starting "QUESTION:" is taken out and returned separately.
 */
export function parseWrittenText(reply: string): { paragraphs: string[]; question: string } {
  let text = reply.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<think>[\s\S]*$/i, '').replace(/```[a-z]*\n?/gi, '');
  let question = '';
  text = text.replace(/^\s*\**QUESTION\**\s*:\s*\**\s*(.+)$/gim, (_, q: string) => {
    if (!question) question = q.trim().replace(/\*+$/, '').slice(0, 240);
    return '';
  });
  const blocks = (/\n\s*\n/.test(text.trim()) ? text.split(/\n\s*\n/) : text.split(/\n/)).map((b) => b.replace(/\s*\n\s*/g, ' ').replace(/[ \t]+/g, ' ').trim()).filter(Boolean);
  const paragraphs = blocks.filter((block, index) => {
    if (/^#{1,6}\s/.test(block) || /^\*\*[^*]{1,80}\*\*:?$/.test(block)) return false;
    // "Here is the new scene:" at the top and "I hope this helps" at the bottom are not manuscript.
    if (index === 0 && /^(?:sure|certainly|of course|here(?:'s| is| are)|below is|new (?:scene|text|passage|section))\b[^.!?]{0,120}[:.!]?$/i.test(block) && countWords(block) < 22) return false;
    if (index === blocks.length - 1 && /^(?:\(?(?:word count|note|this (?:scene|passage|addition|section))\b|i hope\b|let me know\b)/i.test(block)) return false;
    return !/^<\/?[a-z]+[^>]*>$/i.test(block);
  });
  return { paragraphs, question };
}
