/**
 * Quick estimates made without running Typst: how many pages a book will
 * have before its interior is built, and whether a title fits on one line at
 * the top of a page. Both are used on screens that must answer at once (the
 * Prices tab, the Details tab); the interior build gives the exact answers.
 */
import type { Binder, Book, BookFormat } from '../model/book';
import { getFormat, walkBinder } from '../model/book';
import { applyDesignOverride, preferredMargins, type Design } from '../model/design';
import { designForTypeface } from '../fonts/typewriter';
import { designForLanguage } from '../i18n/design';
import { fontCaps } from '../fonts/catalog';

/** The design a format is printed with: the book's design, the format's own changes, and the typeface and language adjustments. */
export function formatDesign(book: Book, format: BookFormat): Design {
  const chosen = applyDesignOverride(book.design, format.designOverride);
  return designForLanguage(designForTypeface(chosen, book.language).design, book.language).design;
}

/** "5.5x8.5" to inches. Null for anything else. */
export function parseTrim(trim: string): { widthIn: number; heightIn: number } | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*$/i.exec(trim);
  if (!m) return null;
  const widthIn = Number(m[1]);
  const heightIn = Number(m[2]);
  return widthIn > 0 && heightIn > 0 ? { widthIn, heightIn } : null;
}

/** About how many words of running text fit on one page. */
export function wordsPerPage(widthIn: number, heightIn: number, fontSizePt: number, lineHeight: number): number {
  return Math.max(100, (widthIn * heightIn * 1560) / (fontSizePt * fontSizePt * lineHeight));
}

export interface PageEstimateInput {
  words: number;
  widthIn: number;
  heightIn: number;
  fontSizePt: number;
  lineHeight: number;
  /** Chapters, parts and front and back pages: each starts on a new page. */
  sections: number;
}

/**
 * About how many pages a book will print on, rounded up to an even number.
 * A short book is not padded: the price tables then say that a platform
 * cannot print so few pages, as they do for a built interior. Measured against
 * built interiors: pages are about 85% full of text (short lines of speech,
 * scene breaks), and each chapter or front page takes about 1.4 pages (its
 * opening space and the part page left over at its end).
 */
export function estimatePages(input: PageEstimateInput): number {
  const perPage = wordsPerPage(input.widthIn, input.heightIn, input.fontSizePt, input.lineHeight) * 0.85;
  const pages = Math.round(input.words / perPage + input.sections * 1.4);
  const even = pages % 2 === 0 ? pages : pages + 1;
  return Math.max(2, even);
}

/** Everything in the book that starts on a new page: front and back pages, parts and chapters that will be printed. */
export function countSections(binder: Binder): number {
  let n = 0;
  for (const root of binder.roots) {
    walkBinder([root], (node) => {
      if (node.include === false) return false;
      if (node === root) return;
      if (root.role === 'body') {
        if (node.type === 'part' || node.type === 'chapter') n++;
        // A chapter's scenes are part of the chapter.
        if (node.type === 'chapter') return false;
        // A loose document in the body prints as its own section.
        if (node.type === 'doc') n++;
      } else {
        n++;
        return false;
      }
    });
  }
  return n;
}

/** The estimated page count of one print format. Null for an ebook or a size the app cannot read. */
export function estimateFormatPages(book: Book, formatId: string, words: number, sections: number): number | null {
  const format = getFormat(book, formatId);
  if (format.type === 'ebook') return null;
  const trim = parseTrim(format.trim);
  if (!trim) return null;
  const design = formatDesign(book, format);
  return estimatePages({ words, ...trim, fontSizePt: design.fontSizePt, lineHeight: design.lineHeight, sections });
}

// ---------------------------------------------------------------- running heads

/** Average widths, in ems, of a letter and of a space, by running head style. Measured from the fonts the app ships with. */
const HEAD_WIDTHS: Record<string, { letter: number; space: number }> = {
  smallcaps: { letter: 0.52, space: 0.25 },
  fakeSmallcaps: { letter: 0.6, space: 0.24 },
  caps: { letter: 0.68, space: 0.26 },
  italic: { letter: 0.42, space: 0.22 },
  plain: { letter: 0.46, space: 0.24 },
};

/** About how wide a running head is, in points. */
export function headWidthPt(text: string, design: Design): number {
  const rh = design.runningHeads;
  const realSmallcaps = fontCaps(design.bodyFont).smcp;
  const style = rh.style === 'smallcaps' ? (realSmallcaps ? 'smallcaps' : 'fakeSmallcaps') : rh.style;
  const w = HEAD_WIDTHS[style] ?? HEAD_WIDTHS.plain;
  const tracked = rh.style === 'smallcaps' || rh.style === 'caps' ? rh.trackingMilliEm / 1000 : 0;
  let ems = 0;
  for (const ch of text) {
    ems += (/\s/.test(ch) ? w.space : w.letter) + tracked;
  }
  // The interior never prints a running head under 7 pt, nor capitals made into small capitals (0.84 of it) under 7 pt.
  const size = Math.max(7, rh.sizePt);
  return ems * (style === 'fakeSmallcaps' ? Math.max(size, 7 / 0.84) : size);
}

export interface RunningHeadFit {
  /** The title is printed at the tops of pages in this design. */
  shown: boolean;
  /** The words the running heads print, before any shortening. */
  text: string;
  /** It fits on one line. */
  fits: boolean;
  /** What the running heads will print when it does not fit: whole words and an ellipsis. */
  cut: string;
}

/**
 * Will the title (or the short title for the tops of pages) fit on one line
 * at the top of the pages of this format? The interior keeps the running
 * head to one line and cuts it at a whole word when it does not.
 */
export function runningHeadFit(book: Book, format: BookFormat, text?: string): RunningHeadFit {
  const design = formatDesign(book, format);
  const rh = design.runningHeads;
  const words = (text ?? (book.runningTitle?.trim() || book.title)).trim();
  const shown = format.type !== 'ebook' && rh.enabled && (rh.verso === 'title' || rh.recto === 'title');
  const trim = parseTrim(format.trim);
  if (!shown || !trim || !words) return { shown, text: words, fits: true, cut: words };
  const m = preferredMargins(design, trim.widthIn, trim.heightIn);
  let room = (trim.widthIn - m.inside - m.outside) * 72;
  if (design.folio.position === 'top-outside') {
    const folio = design.folio.sizePt * 0.5 * 3 + rh.sizePt * 1.1;
    room -= rh.align === 'center' ? 2 * folio : folio;
  }
  if (headWidthPt(words, design) <= room) return { shown, text: words, fits: true, cut: words };
  const list = words.split(/\s+/);
  let cut = '';
  for (let k = list.length - 1; k >= 1; k--) {
    const kept = list.slice(0, k).join(' ').replace(/[,;:.-]+$/, '') + '\u2026';
    if (headWidthPt(kept, design) <= room) {
      cut = kept;
      break;
    }
  }
  return { shown, text: words, fits: false, cut };
}
