import type { Block } from '../model/blocks';
import { markupToPlain, markupToRuns, runsToMarkup } from './markup';

/**
 * Fact-check marks.
 *
 * In non-fiction the AI must never invent facts. Wherever text it wrote or
 * reworked states something that has to be checked (a figure, a date, a
 * quotation, a study), the sentence carries a visible [VERIFY] mark. The
 * marks stay in the manuscript until the publisher has checked each claim
 * and removed its mark in the Fact-Check panel.
 */
export const VERIFY = '[VERIFY]';
const TAG = /\s*\[VERIFY(?::[^\]]*)?\]/gi;

/** Signs that a sentence states something checkable. Numbers work in any language; the word cues are English. */
const CLAIM_SIGNS: RegExp[] = [
  /\d+(?:[.,]\d+)?\s?(?:%|percent|per cent)/i,
  /\b(?:1[5-9]\d\d|20\d\d)\b/,
  /\b\d{1,3}(?:[,.\s]\d{3})+\b|\b\d+(?:[.,]\d+)?\s(?:million|billion|trillion|thousand)\b/i,
  /\b(?:according to|a study|studies|research(?:ers)?|a survey|surveys|statistics?|scientists?|experts? (?:say|agree|estimate)|professor|university|journal|was published|found that|have shown|has shown|shows? that|it is estimated|on average)\b/i,
  /[“"][^”"]{30,}[”"]/,
];

export function hasVerifyMark(text: string): boolean {
  return /\[VERIFY(?::[^\]]*)?\]/i.test(text);
}

export function stripVerifyMarks(text: string): string {
  return text.replace(TAG, '');
}

/** Splits a paragraph into sentences, keeping every character, so the pieces join back to the original. */
export function sentencePieces(text: string): string[] {
  // A sentence ends at . ! ? … (with any closing quotes or marks), followed by space and a capital or an opening quote.
  const pieces: string[] = [];
  const boundary = /[.!?…]+["”’)\]*_]*\s+(?=[\p{Lu}"“‘(\[¿¡*_])/gu;
  let from = 0;
  let m: RegExpExecArray | null;
  while ((m = boundary.exec(text))) {
    const to = m.index + m[0].length;
    // "3. 5 percent" is not two sentences, and neither is "Dr. Lee".
    if (/\b(?:Dr|Mr|Mrs|Ms|Prof|St|vs|etc|No|Fig)\.\s*$/.test(text.slice(from, to))) continue;
    pieces.push(text.slice(from, to));
    from = to;
  }
  if (from < text.length) pieces.push(text.slice(from));
  return pieces;
}

export function looksLikeClaim(sentence: string): boolean {
  const plain = markupToPlain(stripVerifyMarks(sentence));
  return CLAIM_SIGNS.some((sign) => sign.test(plain));
}

/**
 * The safety net for non-fiction text written by the AI: every sentence
 * that states a figure, a date, a quotation or a source, and is not yet
 * marked, gets a [VERIFY] mark. The model is asked to do this itself. This
 * makes sure of it.
 */
export function markUnverifiedClaims(markup: string, isClaim: (sentence: string) => boolean = looksLikeClaim): { text: string; added: number } {
  let added = 0;
  const text = sentencePieces(markup)
    .map((piece) => {
      if (hasVerifyMark(piece) || !isClaim(piece)) return piece;
      added++;
      // The mark goes inside the sentence, before its full stop, so that it stays with it.
      const end = /([.!?…]+["”’)\]*_]*)?(\s*)$/.exec(piece)!;
      return `${piece.slice(0, piece.length - end[0].length)} ${VERIFY}${end[1] ?? ''}${end[2]}`;
    })
    .join('');
  return { text, added };
}

export interface VerifyItem {
  chapterId: string;
  chapterTitle: string;
  blockIndex: number;
  /** Which mark within the paragraph this is, counting from 0. */
  occurrence: number;
  /** The sentence the mark belongs to, without the mark. */
  sentence: string;
  /** A note the AI left inside the mark, if any: [VERIFY: source needed]. */
  note: string;
}

/** Every [VERIFY] mark in a book, in reading order. */
export function findVerifyMarks(chapters: { id: string; title: string; blocks: Block[] }[]): VerifyItem[] {
  const items: VerifyItem[] = [];
  for (const chapter of chapters) {
    chapter.blocks.forEach((block, blockIndex) => {
      if (block.type === 'break') return;
      const markup = runsToMarkup(block.runs);
      if (!hasVerifyMark(markup)) return;
      let occurrence = 0;
      let pending = '';
      for (const piece of sentencePieces(markup)) {
        const marks: string[] = piece.match(/\[VERIFY(?::[^\]]*)?\]/gi) ?? [];
        // A mark that opens a piece belongs to the sentence before it.
        const leading = /^\s*\[VERIFY/i.test(piece);
        marks.forEach((mark, index) => {
          const own = markupToPlain(stripVerifyMarks(piece)).trim();
          const sentence = leading && index === 0 && pending ? pending : own || pending;
          items.push({ chapterId: chapter.id, chapterTitle: chapter.title, blockIndex, occurrence: occurrence++, sentence, note: (/\[VERIFY:\s*([^\]]*)\]/i.exec(mark)?.[1] ?? '').trim() });
        });
        const plain = markupToPlain(stripVerifyMarks(piece)).trim();
        if (plain) pending = plain;
      }
    });
  }
  return items;
}

/** Removes one mark from a paragraph, once the publisher has checked the claim. */
export function removeVerifyMark(block: Block, occurrence: number): Block {
  if (block.type === 'break') return block;
  let seen = -1;
  const markup = runsToMarkup(block.runs).replace(TAG, (match) => (++seen === occurrence ? '' : match));
  return { ...block, runs: markupToRuns(markup) };
}

export function countVerifyMarks(chapters: { blocks: Block[] }[]): number {
  let count = 0;
  for (const chapter of chapters) for (const block of chapter.blocks) if (block.type !== 'break') count += runsToMarkup(block.runs).match(/\[VERIFY(?::[^\]]*)?\]/gi)?.length ?? 0;
  return count;
}
