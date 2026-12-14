/**
 * Step 3 of the PDF import: from lines to a book. Paragraphs (by indent,
 * by the space between them, or by a line that stops short), headings and
 * chapters, scene breaks, block quotations, lists, footnotes, italics and
 * bold, and words that were hyphenated at the end of a line.
 *
 * Nothing here knows about PDF.js: the input is plain data, so the same code
 * runs in Node, in the web view and in the tests.
 */
import { cleanTitle, emptyImport, kindFromTitle, tidyMarkdown, type ImportedBook, type ImportedItem } from './model';
import { BOLD, ITALIC, layoutOf, modeOf, type Layout, type Line, type Part } from './pdf-lines';
import type { PdfText } from './pdf-text';

export interface PdfImportOptions {
  /** A spelling list, used to decide whether a hyphen at the end of a line belongs to the word. Optional. */
  isWord?: (word: string) => boolean;
}

/** What the import screen can tell the user about a PDF, in numbers. */
export interface PdfImportReport {
  pages: number;
  pagesWithText: number;
  /** Pages with no text at all (blank pages, or pictures of pages). */
  pagesWithoutText: number;
  /** True when (almost) no page has text: the PDF is a scan. */
  scan: boolean;
  /** Half the pages or more carry pictures (a picture book, a catalogue): only the words come through. */
  mostlyPictures: boolean;
  bodyFont: string;
  bodySizePt: number;
  /** How paragraphs were told apart. */
  paragraphs: 'indent' | 'space' | 'both' | 'line-ends';
  /** Lines run to the right margin (set like a book) rather than ragged (typed). */
  justified: boolean;
  runningHeadsRemoved: number;
  pageNumbersRemoved: number;
  /** Examples of removed running heads, for "we left these out". */
  runningHeadExamples: string[];
  footnotes: number;
  unmatchedFootnotes: number;
  hyphensJoined: number;
  hyphensKept: number;
  /** Words whose hyphen at a line end was decided by a guess: for the user to check. */
  hyphenGuesses: string[];
  sceneBreaks: number;
  blockQuotes: number;
  verseBlocks: number;
  tables: number;
  italicPassages: number;
  twoColumnPages: number[];
  tablePages: number[];
  /** Line-end hyphens the PDF itself marks as such (joined without guessing), and real hyphens put back from the drawing operations. */
  markedSoftHyphens: number;
  restoredHyphens: number;
  /** Pictures seen in the PDF (they are not imported) and the pages they are on. */
  pictures: number;
  picturePages: number[];
  /** Most pages with text also carry one page-sized picture: a scan whose text came from text recognition (OCR). */
  ocrLayer: boolean;
  rotatedFragments: number;
  /** Share of characters that are not real letters (private use, replacement marks): high means the PDF's text cannot be trusted. */
  unreadableShare: number;
  /** Scripts found other than Latin, where the order of letters may be wrong. */
  complexScripts: string[];
  /** Fonts whose East Asian character maps were not available, so some text may be missing. */
  missingCMaps: number;
  chapters: number;
  words: number;
}

const CHAPTER_LINE = /^(chapter|part|book)\s+([ivxlcdm]+|\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty[\w-]*|thirty[\w-]*|forty[\w-]*|fifty[\w-]*)\b.{0,80}$/i;
const NAMED_LINE = /^(prologue|epilogue|foreword|preface|introduction|acknowledge?ments|afterword|dedication|about the author|contents|table of contents|author'?s note|a note to readers|bibliography|glossary|index|notes|endnotes|appendix(\s+[a-z0-9]+)?|also by.{0,40}|reading group.{0,30})$/i;
const SCENE_LINE = /^(\*\s*\*\s*\*|\*{1,5}|#|# # #|###|~+|\u2042|\u2022\s*\u2022\s*\u2022|-{3,}|_{3,}|\u2014\s*\u2014\s*\u2014|\u2766|\u2767|\u00A7|\u25C6|\u2756|o\s*o\s*o|\u2022|\u00B7\s*\u00B7\s*\u00B7)$/;
const TITLE_JUNK = /\.(docx?|rtf|odt|pdf|indd|pages)$|^microsoft word|^document\s*\d*$|^untitled|^normal$|^print$/i;
const SMALL_WORDS = new Set(['a', 'an', 'the', 'and', 'but', 'or', 'nor', 'for', 'on', 'at', 'to', 'from', 'by', 'of', 'in', 'with']);
const NOTE_OPEN = '\uE000';
const NOTE_CLOSE = '\uE001';

function fromCapitals(line: string): string {
  if (!/[A-Z]/.test(line) || line !== line.toUpperCase()) return line;
  return line.toLowerCase().split(' ').map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
}

const spaceWidth = (body: number): number => body * 0.25;
const escapeChars = (text: string): string => text.replace(/\\/g, '\\\\').replace(/([*_`\[\]{}])/g, '\\$1');
const escapeLineStart = (text: string): string => text.replace(/^(\s*)(#{1,6}\s|[-+]\s|\d+[.)]\s|>)/, '$1\\$2');
const wordsIn = (s: string): number => s.split(/\s+/).filter(Boolean).length;

interface Run { text: string; style: number; sup: boolean }

type Block =
  | { t: 'h'; lines: Line[]; page: number; startsPage: boolean; title: string; sig: string; named: boolean; size: number }
  | { t: 'scene'; page: number; startsPage: boolean }
  | { t: 'verse'; page: number; startsPage: boolean; stanzas: Line[][] }
  | { t: 'table'; page: number; startsPage: boolean; rows: Line[] }
  | { t: 'p'; lines: Line[]; page: number; startsPage: boolean; quote: boolean; centred: boolean; list: 'ul' | 'ol' | null; firstInd: number; restInd: number | null; lead: number | null; maxX1: number };

/* ------------------------------------------------------------------ */
/* Hyphens at line ends                                                */
/* ------------------------------------------------------------------ */

interface Vocabulary { words: Set<string>; compounds: Set<string> }

const bare = (w: string): string => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/[\u2019']s$/, '');

/** Every word that stands whole inside a line somewhere in the document: the best evidence for how a broken word is spelled. */
function vocabularyOf(layout: Layout): Vocabulary {
  const words = new Set<string>();
  const compounds = new Set<string>();
  for (const page of layout.pages) {
    let prevBroken = false;
    for (const line of page.lines) {
      const tokens = line.text.split(' ').filter(Boolean);
      tokens.forEach((raw, i) => {
        const isLast = i === tokens.length - 1;
        if (i === 0 && prevBroken) return;
        if (isLast && /[-\u00AD\u2010]$/.test(raw)) return;
        const w = bare(raw.replace(/\u2010/g, '-'));
        if (!w) return;
        words.add(w);
        if (w.includes('-')) {
          compounds.add(w);
          for (const part of w.split('-')) if (part) words.add(part);
        }
      });
      prevBroken = /[-\u00AD\u2010]$/.test(tokens[tokens.length - 1] ?? '');
    }
  }
  return { words, compounds };
}

interface JoinStats {
  joined: number;
  kept: number;
  guesses: string[];
  /** The PDF marks the hyphens it adds at line ends (soft hyphens), so an ordinary hyphen at a line end is a real one. */
  marked: boolean;
}

/**
 * How two lines of one paragraph meet. Returns what to put between them
 * ('' or ' ') and whether the hyphen at the end of the first goes.
 */
function joinDecision(prev: string, next: string, vocab: Vocabulary, isWord: ((w: string) => boolean) | undefined, stats: JoinStats): { glue: string; dropHyphen: boolean } {
  if (/\u00AD$/.test(prev)) { stats.joined++; return { glue: '', dropHyphen: true }; }
  const m = /([\p{L}\p{N}][\p{L}\p{N}'\u2019-]*)[-\u2010]$/u.exec(prev);
  if (!m) {
    // A dash set tight against the word before it has no space after it either.
    if (/[^\s][\u2014\u2013]$/.test(prev) && /^[\p{L}\p{N}\u201C\u2018"']/u.test(next)) return { glue: '', dropHyphen: false };
    return { glue: ' ', dropHyphen: false };
  }
  const head = m[1];
  const tail = /^[\p{L}\p{N}'\u2019]+(?:-[\p{L}\p{N}'\u2019]+)*/u.exec(next)?.[0] ?? '';
  if (!tail) return { glue: ' ', dropHyphen: false };
  // A typesetter that marks its own line-end hyphens leaves ordinary hyphens only where the word has one: "forty-" + "three".
  if (stats.marked) { stats.kept++; return { glue: '', dropHyphen: false }; }
  // Before a capital or a number the hyphen is real: "Anglo-Saxon", "1914-18".
  if (/^[\p{Lu}\p{N}]/u.test(tail) || /\p{N}$/u.test(head)) { stats.kept++; return { glue: '', dropHyphen: false }; }
  const a = bare(head);
  const b = bare(tail);
  const firstB = b.split('-')[0];
  const compound = `${a}-${b}`;
  const joined = `${a.split('-').pop()}${firstB}`;
  const known = (w: string) => vocab.words.has(w) || Boolean(isWord?.(w));
  const guess = (w: string) => { if (stats.guesses.length < 60) stats.guesses.push(w); };
  const keep = () => { stats.kept++; return { glue: '', dropHyphen: false }; };
  const join = () => { stats.joined++; return { glue: '', dropHyphen: true }; };
  // The document itself is the best evidence: the same word whole, or with its hyphen, inside a line somewhere else.
  if (vocab.compounds.has(compound) || vocab.compounds.has(`${a}-${firstB}`)) return keep();
  if (vocab.words.has(joined)) return join();
  // "self-addressed-" + "envelope": the first part already has a hyphen, so this one is real too.
  if (a.includes('-')) return keep();
  const halvesAreWords = known(a) && known(firstB) && a.length > 1 && firstB.length > 2;
  if (isWord?.(joined)) {
    // "north-" + "west": "northwest" and "north-west" are both spelled, so the joined form is a guess to check.
    if (halvesAreWords) guess(`${head}${tail}`);
    return join();
  }
  if (halvesAreWords) {
    // Both halves are words and the joined form is unknown: most likely a compound ("salt-white").
    guess(`${head}-${tail}`);
    return keep();
  }
  // A piece of a word ("depart-" + "ment"): joining is most likely right. It is still worth a look when the spelling
  // list does not know the joined word, or when the first half is a word of its own.
  if (isWord || known(a)) guess(`${head}${tail}`);
  return join();
}

/* ------------------------------------------------------------------ */
/* From runs to Markdown                                               */
/* ------------------------------------------------------------------ */

function wrap(text: string, marker: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (!m || !m[2]) return text;
  return `${m[1]}${marker}${m[2]}${marker}${m[3]}`;
}

function runsToMarkdown(runs: Run[], opts: { plain?: boolean } = {}): string {
  // Neighbours with the same emphasis are one run; a space between two emphasised runs stays inside.
  const merged: Run[] = [];
  for (const r of runs) {
    if (!r.text) continue;
    const last = merged[merged.length - 1];
    if (last && last.sup === r.sup && (last.style === r.style || (!r.text.trim() && last.style))) last.text += r.text;
    else merged.push({ ...r });
  }
  // Emphasis that only covers punctuation or a space is noise from the PDF.
  for (const r of merged) if (r.style && !/[\p{L}\p{N}]/u.test(r.text)) r.style = 0;
  let out = '';
  let first = true;
  for (let i = 0; i < merged.length; i++) {
    const r = merged[i];
    let text = escapeChars(r.text);
    if (first && text.trim()) { text = escapeLineStart(text); first = false; }
    if (r.sup && r.text.trim() && !r.text.includes(NOTE_OPEN)) text = `:sup[${text.trim()}]`;
    const marker = opts.plain ? '' : r.style === (ITALIC | BOLD) ? '***' : r.style === BOLD ? '**' : r.style === ITALIC ? '*' : '';
    out += marker ? wrap(text, marker) : text;
  }
  return out.replace(/[ ]{2,}/g, ' ').replace(/ ([,.;:!?])(?=\s|$)/g, '$1').trim();
}

/* ------------------------------------------------------------------ */
/* The pages before the first chapter                                  */
/* ------------------------------------------------------------------ */

function plainLines(paragraphs: string[]): string[] {
  return paragraphs.flatMap((l) => l.split('\n')).map((l) => l.replace(/\\$/, '').replace(/(?<!\\)[*_]/g, '').replace(/\\([*_`[\]{}\\#>+\-\d])/g, '$1').replace(/^>\s?/, '').trim()).filter(Boolean);
}

/**
 * Title page, copyright page, dedication, epigraph and contents, told apart
 * by their shape. The same rules as the Word importer (docx.ts, openingItems),
 * with two additions for typeset books: a half title and a title page can both
 * be there, and neither has to be the very first page.
 */
/** A dedication or an epigraph is set in italics and set in by the old layout; the app's templates do that themselves. */
const unstyled = (line: string): string => line.replace(/^(?:>\s*)+/, '').replace(/^\*([^*]+)\*$/, '$1');

function openingItems(pages: string[][], out: ImportedBook, hiddenAuthor = ''): ImportedItem[] {
  const items: ImportedItem[] = [];
  const loose: string[][] = [];
  const filled = pages.filter((lines) => wordsIn(plainLines(lines).join(' ')) > 0);
  filled.forEach((lines) => {
    const plain = plainLines(lines);
    const words = wordsIn(plain.join(' '));
    const text = tidyMarkdown(lines.join('\n\n'));
    const title = out.title.toLowerCase();
    const mainTitle = title.split(':')[0].trim();
    if (words <= 80 && loose.length === 0) {
      const by = plain.findIndex((l) => /^by\s+\S/i.test(l) || /^by$/i.test(l));
      const author = (out.author || hiddenAuthor).toLowerCase();
      const namesBook = plain.some((l) => l.length >= 4 && (title === l.toLowerCase() || mainTitle === l.toLowerCase())) || (author !== '' && plain.some((l) => l.toLowerCase() === author));
      if (by >= 0 || namesBook || plain.some((l) => /\b[\d,.]+\s+words\b/i.test(l))) {
        if (by >= 0 && !out.author) out.author = (/^by$/i.test(plain[by]) ? plain[by + 1] ?? '' : plain[by].replace(/^by\s+/i, '')).trim();
        // The name in the PDF's hidden details, printed on the title page as well: the document names the author.
        if (!out.author && hiddenAuthor && plain.some((l) => l.toLowerCase() === hiddenAuthor.toLowerCase())) out.author = hiddenAuthor;
        if (!out.title && by > 0) {
          const capitals = plain.slice(0, by).filter((l) => /[A-Z]/.test(l) && l === l.toUpperCase() && !/\d{3}/.test(l));
          out.title = fromCapitals(capitals[capitals.length - 1] ?? plain[by - 1]);
        }
        return;
      }
    }
    const head = plain[0];
    if (/^(contents|table of contents)\b/i.test(head) && head.length <= 40) return;
    if (words <= 300 && /\u00A9|\(c\)\s*\d{4}|copyright\s+(?:\(c\)|\d{4}|by\b)|all rights reserved|\bISBN\b/i.test(plain.join(' '))) {
      items.push({ title: 'Copyright page from the imported file', kind: 'front', text, excluded: true });
      out.notes.push('The copyright page of the file was kept for reference but is not printed, because the app writes its own from the book details. Copy what you need from it, then delete it.');
      return;
    }
    const named = lines.length > 1 && head.length <= 40 ? kindFromTitle(head, false) : 'chapter';
    if (named === 'front' || named === 'back') {
      items.push({ title: head, kind: 'front', text: tidyMarkdown(lines.slice(1).join('\n\n')) });
      return;
    }
    if (loose.length === 0 && words <= 40 && /^(for|to|in memory of|in loving memory of|dedicated to)\b/i.test(head) && !items.some((i) => i.title === 'Dedication')) {
      items.push({ title: 'Dedication', kind: 'front', text: tidyMarkdown(lines.map(unstyled).join('\n\n')) });
      return;
    }
    if (loose.length === 0 && words <= 120 && lines.length >= 2 && !items.some((i) => i.title === 'Epigraph')) {
      const last = lines[lines.length - 1];
      const lastPlain = plainLines([last]).join(' ');
      const dashed = /^(?:-{1,3}|~|\u2014|\u2013|\u2015)\s*\S/.test(lastPlain);
      const quoteEnds = /[.!?\u2026'"\u2019\u201D]$/.test(plainLines(lines.slice(0, -1)).join(' '));
      if (dashed || (quoteEnds && wordsIn(lastPlain) <= 12 && !/[.!?]$/.test(lastPlain))) {
        const source = unstyled(last).replace(/^\\?(?:-{1,3}|~|\u2014|\u2013|\u2015)\s*/, '').trim();
        items.push({ title: 'Epigraph', kind: 'front', text: tidyMarkdown([...lines.slice(0, -1).map(unstyled), `- ${source}`].join('\n\n')) });
        return;
      }
    }
    loose.push(lines);
  });
  loose.forEach((lines, i) => items.push({ title: i === 0 ? 'Opening pages' : `Opening pages ${i + 1}`, kind: 'front', text: tidyMarkdown(lines.join('\n\n')) }));
  return items;
}

/* ------------------------------------------------------------------ */
/* The rebuild                                                         */
/* ------------------------------------------------------------------ */

export function rebuildBook(text: PdfText, fileName = '', opts: PdfImportOptions = {}): { book: ImportedBook; report: PdfImportReport } {
  const out = emptyImport();
  const layout = layoutOf(text, opts.isWord);
  const body = layout.bodySize;
  const lead = layout.lead;
  const pagesWithText = text.pages.filter((p) => p.frags.some((f) => f.str.trim())).length;
  const picturePages = text.pages.filter((p) => p.pictures > 0 || p.pageSizedPicture);
  const allChars = text.pages.reduce((n, p) => n + p.frags.reduce((m, f) => m + f.str.replace(/\s/g, '').length, 0), 0);
  let odd = 0;
  const scripts = new Map<string, number>();
  for (const p of text.pages) for (const f of p.frags) for (const ch of f.str) {
    const c = ch.codePointAt(0)!;
    if ((c >= 0xe000 && c <= 0xf8ff) || c === 0xfffd || (c < 0x20 && c !== 9 && c !== 10 && c !== 13) || (c >= 0xf0000)) odd++;
    const script = c >= 0x0600 && c <= 0x06ff ? 'Arabic' : c >= 0x0980 && c <= 0x09ff ? 'Bangla' : c >= 0x0900 && c <= 0x097f ? 'Devanagari' : c >= 0x0590 && c <= 0x05ff ? 'Hebrew' : c >= 0x0e00 && c <= 0x0e7f ? 'Thai' : c >= 0x0b80 && c <= 0x0bff ? 'Tamil' : '';
    if (script) scripts.set(script, (scripts.get(script) ?? 0) + 1);
  }
  const report: PdfImportReport = {
    pages: text.pageCount, pagesWithText, pagesWithoutText: text.pageCount - pagesWithText,
    // No text at all, or next to none on pages that are pictures: a scan. (A scan whose pages carry only their numbers as text is still a scan.)
    scan: text.pages.length > 0 && (pagesWithText === 0 || (allChars / text.pages.length < 25 && picturePages.length >= text.pages.length * 0.5)),
    mostlyPictures: false,
    bodyFont: layout.bodyFont?.name ?? '', bodySizePt: Math.round(body * 10) / 10, paragraphs: 'both', justified: false,
    runningHeadsRemoved: 0, pageNumbersRemoved: 0, runningHeadExamples: [], footnotes: 0, unmatchedFootnotes: 0,
    hyphensJoined: 0, hyphensKept: 0, hyphenGuesses: [], sceneBreaks: 0, blockQuotes: 0, verseBlocks: 0, tables: 0, italicPassages: 0,
    twoColumnPages: layout.pages.filter((p) => p.columns > 1).map((p) => p.number), tablePages: [],
    rotatedFragments: text.pages.reduce((n, p) => n + p.rotated, 0),
    markedSoftHyphens: text.softHyphens, restoredHyphens: text.restoredHyphens,
    pictures: text.pages.reduce((n, p) => n + p.pictures, 0), picturePages: text.pages.filter((p) => p.pictures > 0).map((p) => p.number),
    ocrLayer: text.pagesSampledForOcr >= 3 && text.ocrLayerPages >= text.pagesSampledForOcr * 0.8,
    unreadableShare: allChars ? odd / allChars : 0,
    complexScripts: [...scripts].filter(([, n]) => n > Math.max(20, allChars * 0.01)).map(([s]) => s),
    missingCMaps: text.missingCMaps,
    chapters: 0, words: 0,
  };
  report.mostlyPictures = !report.scan && report.pictures > 0 && picturePages.length >= text.pages.length * 0.5;
  const heads = new Map<string, number>();
  for (const p of layout.pages) for (const r of p.removed) {
    if (r.kind === 'number') report.pageNumbersRemoved++;
    else { report.runningHeadsRemoved++; heads.set(r.text.replace(/\d+/g, '#'), (heads.get(r.text.replace(/\d+/g, '#')) ?? 0) + 1); }
  }
  report.runningHeadExamples = [...heads].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([t]) => t);
  // The PDF's hidden details give a title and an author, but a "by" line printed on the title page comes first:
  // the hidden author is often whoever made the file. The same rule as for Word files.
  out.title = TITLE_JUNK.test(text.title) ? '' : text.title;
  out.titleFrom = out.title ? 'properties' : undefined;
  const hiddenAuthor = text.author.trim();
  out.language = text.language;

  /* ---- Footnotes: small text at the foot of a page that starts with a number, matched to the same number in the text above. ---- */
  const noteTexts = new Map<number, Line[]>();
  let nextNote = 1;
  const looseNotes = new Map<number, Line[][]>(); // by page index: notes whose number was not found in the text
  for (const page of layout.pages) {
    if (page.columns > 1) continue;
    const lines = [...page.lines].sort((a, b) => a.y - b.y);
    let start = lines.length;
    while (start > 0 && lines[start - 1].size <= body - 0.7 && lines[start - 1].size >= body * 0.5) start--;
    const marker = (l: Line): number | null => {
      const firstPart = l.parts.find((p) => p.text.trim());
      const m = firstPart?.sup ? /^\s*(\d{1,3})\s*$/.exec(firstPart.text) : /^\s*(\d{1,3})(?=[\s.)\]]|[\p{Lu}\u201C\u2018"'(])/u.exec(l.text);
      return m ? Number(m[1]) : null;
    };
    while (start < lines.length && marker(lines[start]) === null) start++;
    if (start >= lines.length) continue;
    // The note block must sit below the running text, not be the whole page.
    if (start === 0) continue;
    const block = lines.slice(start);
    const bodyLines = lines.slice(0, start);
    const notes: { n: number; lines: Line[] }[] = [];
    for (const l of block) {
      const n = marker(l);
      const lastN = notes[notes.length - 1]?.n;
      if (n !== null && (lastN === undefined || n === lastN + 1)) {
        // Take the number off the front of the note.
        let done = false;
        const parts = l.parts.map((p) => {
          if (done || !p.text.trim()) return p;
          done = true;
          return { ...p, sup: false, text: p.text.replace(/^\s*\d{1,3}[.)\]]?\s*/, '') };
        });
        notes.push({ n, lines: [{ ...l, parts, text: l.text.replace(/^\s*\d{1,3}[.)\]]?\s*/, '') }] });
      } else if (notes.length) notes[notes.length - 1].lines.push(l);
    }
    if (!notes.length) continue;
    for (const note of notes) {
      // The number in the text: a raised number, or a number glued to the end of a word or its punctuation.
      const digits = String(note.n);
      let found = false;
      for (const l of bodyLines) {
        for (const p of l.parts) {
          if (p.text.includes(NOTE_OPEN)) continue;
          if (p.sup && p.text.trim() === digits) { p.text = p.text.replace(digits, `${NOTE_OPEN}${nextNote}${NOTE_CLOSE}`); p.sup = false; found = true; break; }
        }
        if (found) break;
      }
      if (!found) {
        const re = new RegExp(`(?<=[\\p{L}.,;:!?\\u2019\\u201D"')\\]])${digits}(?![\\d\\p{L}])`, 'u');
        for (const l of bodyLines) {
          for (const p of l.parts) {
            if (p.sup || !re.test(p.text)) continue;
            p.text = p.text.replace(re, `${NOTE_OPEN}${nextNote}${NOTE_CLOSE}`);
            found = true;
            break;
          }
          if (found) { l.text = l.parts.map((p) => p.text).join(''); break; }
        }
      }
      if (found) { noteTexts.set(nextNote++, note.lines); report.footnotes++; }
      else { looseNotes.set(page.number - 1, [...(looseNotes.get(page.number - 1) ?? []), note.lines]); report.unmatchedFootnotes++; }
    }
    page.lines = page.lines.filter((l) => !block.includes(l));
    const last = page.lines[page.lines.length - 1];
    if (last) { last.last = true; last.gapAfter = Infinity; }
  }

  /* ---- How this document separates paragraphs. ---- */
  const isBody = (l: Line) => Math.abs(l.size - body) < body * 0.08;
  const centredLine = (l: Line): boolean => l.centred;
  const indents: number[] = [];
  let nIndentStarts = 0;
  let nGaps = 0;
  for (const page of layout.pages) {
    for (let i = 0; i < page.lines.length; i++) {
      const l = page.lines[i];
      const next = page.lines[i + 1];
      if (!isBody(l)) continue;
      const ind = l.x0 - l.left;
      if (next && isBody(next) && next.col === l.col && ind > body * 0.4 && ind < body * 6 && next.x0 - next.left < 1.5 && Math.abs(l.gapAfter - lead) < lead * 0.15) indents.push(ind);
      if (Number.isFinite(l.gap) && l.gap > lead * 1.2 && l.gap < lead * 2.6) nGaps++;
    }
  }
  const indent = indents.length ? modeOf(indents, 0.5) : 0;
  nIndentStarts = indents.filter((v) => Math.abs(v - indent) <= 1.5).length;
  const style: PdfImportReport['paragraphs'] = nIndentStarts >= 3 && nIndentStarts > nGaps * 2 ? 'indent' : nGaps >= 3 && nGaps > nIndentStarts * 2 ? 'space' : nIndentStarts + nGaps >= 3 ? 'both' : 'line-ends';
  report.paragraphs = style;
  // The first line of an indented paragraph can happen to sit symmetrically on the page. It is not centred.
  if (nIndentStarts >= 3) {
    for (const page of layout.pages) for (const l of page.lines) {
      if (l.centred && isBody(l) && Math.abs(l.x0 - l.left - indent) <= 1.5 && l.x1 - l.x0 > (l.right - l.left) * 0.5) l.centred = false;
    }
  }
  const tol = Math.max(1.5, body * 0.2);
  const spaceW = body * 0.25;
  // Is the text justified? Then every line that is followed by a line at the left margin, at the usual distance, runs to the right margin.
  let runOn = 0;
  let runOnFull = 0;
  for (const page of layout.pages) {
    for (let i = 0; i + 1 < page.lines.length; i++) {
      const a = page.lines[i];
      const b = page.lines[i + 1];
      if (!isBody(a) || !isBody(b) || a.centred || b.centred || a.col !== b.col || Math.abs(b.x0 - b.left) > 1 || Math.abs(b.gap - lead) > lead * 0.15) continue;
      if (a.x1 - a.x0 < (a.right - a.left) * 0.6) continue;
      runOn++;
      if (a.right - a.x1 <= Math.max(3.5, body * 0.5)) runOnFull++;
    }
  }
  const justified = runOn >= 20 && runOnFull >= runOn * 0.85;
  report.justified = justified;
  /**
   * The line before stops short, so it ended a paragraph. In justified text every line but the last of a paragraph reaches
   * the margin. In ragged text the test is whether the first word of this line would still have fitted on the line before.
   */
  const stopsShort = (prev: Line, l: Line, right: number): boolean => (justified && isBody(prev) ? right - prev.x1 > Math.max(3.5, body * 0.5) : prev.x1 + spaceW + l.firstWordWidth * 1.25 + body * 0.4 < right);

  /* ---- Words broken at line ends. ---- */
  const vocab = vocabularyOf(layout);
  const marksSoftHyphens = text.softHyphens > 0 || text.pages.some((p) => p.frags.some((f) => f.str.includes('\u00AD')));
  const joinStats: JoinStats = { joined: 0, kept: 0, guesses: [], marked: marksSoftHyphens };

  /* ---- Lines to blocks. ---- */
  const blocks: Block[] = [];
  let removedEnd = false;
  const topOf = new Map<number, number>(); // usual baseline of the first line of text on a page
  {
    const firsts = layout.pages.map((p) => p.lines[0]).filter((l): l is Line => Boolean(l) && isBody(l)).map((l) => l.y);
    const usual = firsts.length ? modeOf(firsts, 1) : 0;
    layout.pages.forEach((p, i) => topOf.set(i, usual));
  }
  const allBold = (l: Line) => l.parts.every((p) => !p.text.trim() || (p.style & BOLD) !== 0);
  const bodyIsBold = Boolean(layout.bodyFont?.bold);
  const headingKind = (l: Line, pageLinesList: Line[], i: number): 'big' | 'word' | 'named' | 'bold' | 'caps' | 'top' | null => {
    const t = l.text;
    if (!t || t.length > 140) return null;
    const centred = centredLine(l);
    const shortLine = l.right - l.x1 > body * 2;
    const spaceBefore = l.first || l.gap > lead * 1.35;
    const spaceAfter = l.last || l.gapAfter > lead * 1.25;
    if (l.size >= body * 1.15) return 'big';
    if (l.size < body * 0.92) return null;
    if (t.length < 90 && CHAPTER_LINE.test(t) && (centred || (shortLine && spaceBefore && spaceAfter))) return 'word';
    if (t.length < 60 && NAMED_LINE.test(t) && spaceBefore && (centred || (shortLine && spaceAfter))) return 'named';
    if (!bodyIsBold && allBold(l) && t.length <= 90 && !/[.,;:]$/.test(t) && spaceBefore && shortLine) return 'bold';
    if (centred && t.length <= 60 && /\p{Lu}{3}/u.test(t) && t === t.toUpperCase() && spaceBefore && spaceAfter) return 'caps';
    // A short centred line at the top of a page, set down from the top, with running text under it: a chapter title in the text's own size.
    if (l.first && centred && t.length <= 70 && !/[.,;:]$/.test(t) && l.gapAfter >= lead * 1.5) {
      const sunk = l.y - (topOf.get(l.page) ?? 0) >= lead * 2;
      const following = pageLinesList.slice(i + 1, i + 4).filter((n) => !centredLine(n) && isBody(n));
      if (sunk && following.length >= 2) return 'top';
    }
    return null;
  };
  const sigOf = (l: Line): string => {
    const styleBits = l.parts.filter((p) => p.text.trim()).every((p) => p.style & ITALIC) ? 'i' : '';
    const bold = allBold(l) ? 'b' : '';
    const caps = /\p{Lu}{3}/u.test(l.text) && l.text === l.text.toUpperCase() ? 'C' : '';
    return `${Math.round(l.size * 2) / 2}${styleBits}${bold}${caps}`;
  };
  const listKind = (t: string): 'ul' | 'ol' | null => (/^[\u2022\u25E6\u25AA\u2023\u00B7\u2013-]\s+\S/.test(t) ? 'ul' : /^\(?\d{1,3}[.)]\s+\S/.test(t) ? 'ol' : null);

  /**
   * Simple tables: two or more rows in a row, each cut into the same number of cells by wide gaps, with the cells
   * lined up in columns (by their left edges, right edges or middles). Anything less regular is left as text and reported.
   */
  const tableRows = new Set<Line>();
  const tableHead = new Set<Line>();
  for (const page of layout.pages) {
    const lines = page.lines;
    let i = 0;
    while (i < lines.length) {
      const n = lines[i].cells.length;
      if (n < 2 || n > 8) { i++; continue; }
      let j = i;
      while (j + 1 < lines.length && lines[j + 1].cells.length === n && lines[j + 1].gap <= lead * 2.4) j++;
      const run = lines.slice(i, j + 1);
      const lined = (pick: (c: Line['cells'][number]) => number, k: number): boolean => Math.max(...run.map((r) => pick(r.cells[k]))) - Math.min(...run.map((r) => pick(r.cells[k]))) <= 3;
      let columns = true;
      for (let k = 0; k < n; k++) columns &&= lined((c) => c.x0, k) || lined((c) => c.x1, k) || lined((c) => (c.x0 + c.x1) / 2, k);
      if (run.length >= 2 && columns && run.every((r) => r.text.length <= 160)) {
        for (const r of run) tableRows.add(r);
        tableHead.add(run[0]);
      }
      i = j + 1;
    }
  }

  /**
   * Verse: two or more lines in a row, set in from the margin and set off by space above and below, none of which
   * runs on to the next (each stops well short of where a wrapped line would end).
   */
  const verse = new Set<Line>();
  for (const page of layout.pages) {
    const lines = page.lines;
    let i = 0;
    while (i < lines.length) {
      const l = lines[i];
      const ind = l.x0 - l.left;
      if (!(ind >= body * 0.8) || l.centred || l.size > body * 1.1 || l.size < body * 0.8) { i++; continue; }
      let j = i;
      while (j + 1 < lines.length && Math.abs(lines[j + 1].x0 - lines[j + 1].left - ind) <= 1 && Math.abs(lines[j + 1].size - l.size) < 0.3 && lines[j + 1].gap <= lead * 2.6 && !lines[j + 1].centred) j++;
      const run = lines.slice(i, j + 1);
      const setOff = (l.first || l.gap > lead * 1.3) && (run[run.length - 1].last || run[run.length - 1].gapAfter > lead * 1.3);
      const edge = l.right - ind;
      const noneWraps = run.every((x, k) => k === run.length - 1 || x.x1 + spaceWidth(body) + run[k + 1].firstWordWidth * 1.25 + body * 0.4 < edge);
      const plainText = run.every((x) => !SCENE_LINE.test(x.text) && !/^[\u2022\u25E6\u25AA\u2023\u00B7\u2013-]\s|^\(?\d{1,3}[.)]\s/.test(x.text));
      // Inside a stanza the lines follow each other at the ordinary line distance.
      const tight = run.filter((x, k) => k > 0 && x.gap <= lead * 1.3).length >= 1;
      const atParagraphIndent = nIndentStarts >= 3 && Math.abs(ind - indent) <= 1;
      if (run.length >= 2 && setOff && noneWraps && plainText && tight && !atParagraphIndent && run.every((x) => x.text.length <= 70 && !tableRows.has(x))) for (const x of run) verse.add(x);
      i = j + 1;
    }
  }

  layout.pages.forEach((page, pageIndex) => {
    const lines = page.lines;
    let afterHeadingOnPage: Line | null = null;
    const looseRows = lines.filter((l) => !tableRows.has(l));
    // (Not in scripts whose letters come back scattered: their gaps say nothing about tables.)
    if (!report.complexScripts.length && looseRows.some((l) => l.holes >= 2) && looseRows.filter((l) => l.holes >= 1).length >= 3) report.tablePages.push(page.number);
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const startsPage = i === 0;
      const lastBlock = blocks[blocks.length - 1];
      // Scene break ornaments.
      if (SCENE_LINE.test(l.text) && (centredLine(l) || l.x0 - l.left > body * 2 || l.text.length >= 3)) {
        blocks.push({ t: 'scene', page: pageIndex, startsPage });
        continue;
      }
      if (/^(the end|end)\.?$/i.test(l.text) && l.centred) { removedEnd = true; continue; }
      if (tableRows.has(l)) {
        if (lastBlock?.t === 'table' && !tableHead.has(l)) lastBlock.rows.push(l);
        else blocks.push({ t: 'table', page: pageIndex, startsPage, rows: [l] });
        continue;
      }
      if (verse.has(l)) {
        if (lastBlock?.t === 'verse' && lastBlock.page === pageIndex && verse.has(lines[i - 1])) {
          if (l.gap > lead * 1.3) lastBlock.stanzas.push([l]);
          else lastBlock.stanzas[lastBlock.stanzas.length - 1].push(l);
        } else blocks.push({ t: 'verse', page: pageIndex, startsPage, stanzas: [[l]] });
        continue;
      }
      const kind = headingKind(l, lines, i);
      // The line under a bare "CHAPTER ONE" is its title when it is centred and short, even in the text's own size.
      const underNumber = lastBlock?.t === 'h' && lastBlock.page === pageIndex && afterHeadingOnPage === lines[i - 1] && cleanTitle(lastBlock.title) === '' && centredLine(l) && l.text.length <= 80 && l.gap <= lead * 3.2 && !/[.;:]$/.test(l.text);
      if (kind || underNumber) {
        const prevLine = lines[i - 1];
        if (lastBlock?.t === 'h' && lastBlock.page === pageIndex && prevLine && lastBlock.lines[lastBlock.lines.length - 1] === prevLine && l.gap <= Math.max(lead * 3.2, prevLine.size * 3)) {
          lastBlock.lines.push(l);
        } else {
          blocks.push({ t: 'h', lines: [l], page: pageIndex, startsPage, title: '', sig: '', named: false, size: l.size });
        }
        const hb = blocks[blocks.length - 1] as Extract<Block, { t: 'h' }>;
        // A word broken at the end of a heading line is joined again; other soft hyphens show nothing.
        const texts = hb.lines.map((x) => x.text).reduce<string[]>((acc, t) => {
          const last = acc[acc.length - 1];
          if (last !== undefined && /\u00AD$/.test(last)) acc[acc.length - 1] = last.slice(0, -1) + t.trimStart();
          else acc.push(t);
          return acc;
        }, []).map((t) => t.replace(/\u00AD/g, ''));
        // "Chapter One" over "The River" reads "Chapter One: The River"; a title that runs over two lines is joined.
        hb.title = cleanTitle(texts[0]) === '' && (CHAPTER_LINE.test(texts[0]) || /^\d{1,3}\.?$|^[IVXLC]+\.?$/.test(texts[0])) && texts.length > 1 ? `${texts[0]}: ${texts.slice(1).join(' ')}` : texts.join(' ');
        hb.named = hb.lines.some((x) => CHAPTER_LINE.test(x.text) || NAMED_LINE.test(x.text));
        const main = hb.lines.reduce((a, b) => (b.size > a.size + 0.2 ? b : a));
        hb.sig = sigOf(main);
        hb.size = main.size;
        afterHeadingOnPage = l;
        continue;
      }
      afterHeadingOnPage = null;

      // Running text.
      const centred = centredLine(l);
      const ind = l.x0 - l.left;
      const cur = lastBlock?.t === 'p' ? lastBlock : null;
      const prev = cur ? cur.lines[cur.lines.length - 1] : null;
      let join = false;
      if (cur && prev) {
        const samePlace = prev.page === l.page && prev.col === l.col && lines[i - 1] === prev;
        const sizeSame = Math.abs(prev.size - l.size) < body * 0.08;
        // Centred text that runs over: its first line can fill the whole measure, and then nothing shows that it is centred
        // except the line after it, which goes on in the middle of a sentence.
        const runsOver = centred && !cur.centred && cur.lines.length === 1 && samePlace && sizeSame && l.gap <= (lead * (l.size / body)) * 1.3
          && prev.x0 - prev.left <= tol && prev.right - prev.x1 <= body * 0.8 && /^\p{Ll}/u.test(l.text) && !/[.!?\u2026:]["\u201D\u2019)]?$/.test(prev.text);
        if (runsOver) { cur.centred = true; join = true; }
        else if (!sizeSame || cur.centred !== centred) join = false;
        else if (samePlace) {
          const stepLead = cur.lead ?? lead * (l.size / body);
          const gapBreak = l.gap > stepLead * 1.3;
          if (gapBreak) join = false;
          else if (centred) join = !(prev.x1 - prev.x0 + spaceW + l.firstWordWidth * 1.25 + body * 0.4 < l.right - l.left);
          else if (listKind(l.text) && cur.list) join = false;
          else if (cur.lines.length === 1) {
            if (ind < cur.firstInd - tol) join = !stopsShort(prev, l, l.right); // the usual second line of an indented paragraph
            else if (cur.firstInd <= tol && !cur.list && nIndentStarts >= 3 && Math.abs(ind - indent) <= tol && (style === 'indent' || style === 'both')) join = false; // a one-line opening paragraph, then the next paragraph
            else join = !stopsShort(prev, l, ind > tol && !cur.list ? Math.max(prev.x1, l.x1) : l.right);
            // Two lines in a row with the same deep indent are a block (a quotation) only when the first one is full.
            if (join && Math.abs(ind - cur.firstInd) <= tol && ind > tol) {
              join = !stopsShort(prev, l, Math.max(cur.maxX1, l.x1));
              // At exactly the paragraph indent, two such lines are far more often two short paragraphs (dialogue) whose
              // first happens to fill its line. They are a block only when at least three lines in a row are full.
              if (join && nIndentStarts >= 3 && Math.abs(ind - indent) <= tol) {
                const run = [prev, l];
                for (let j = i + 1; j < lines.length && Math.abs(lines[j].x0 - lines[j].left - ind) <= tol && lines[j].gap <= stepLead * 1.3; j++) run.push(lines[j]);
                const runMax = Math.max(...run.map((x) => x.x1));
                join = run.length >= 3 && run.slice(0, -1).every((x, k) => !stopsShort(x, run[k + 1], runMax));
              }
            }
          } else {
            const rest = cur.restInd ?? 0;
            if (ind > rest + tol) join = false; // first line of a new paragraph
            else if (ind < rest - tol) join = false; // back out of an indented block
            else join = !stopsShort(prev, l, rest > tol ? Math.max(cur.maxX1, l.x1) : l.right);
          }
        } else {
          // Across a page or a column: no gap to measure, so the indent and the last line decide.
          const rest = cur.restInd ?? (cur.lines.length === 1 && cur.firstInd > tol && (style === 'indent' || style === 'both') ? 0 : cur.firstInd);
          const startsWithLower = /^[\p{Ll}]/u.test(l.text);
          if (centred) join = false;
          else if (listKind(l.text)) join = false;
          else if (ind > rest + tol) join = startsWithLower && !stopsShort(prev, l, prev.right) && indent > 0 && Math.abs(ind - rest - indent) > tol;
          else if (ind < rest - tol) join = false;
          else join = !stopsShort(prev, l, rest > tol ? cur.maxX1 : prev.right) || (startsWithLower && !/[.!?\u2026:"\u201D\u2019)]$/.test(prev.text));
        }
      }
      // A line that ends in a soft hyphen ends in the middle of a word: whatever the layout says, the next line goes on.
      if (cur && prev && /\u00AD$/.test(prev.text) && sigOf(prev) === sigOf(l)) join = true;
      if (join && cur && prev) {
        if (prev.page === l.page && cur.lines.length >= 1 && cur.lead === null && Number.isFinite(l.gap)) cur.lead = l.gap;
        if (cur.lines.length === 1 || cur.restInd === null) cur.restInd = ind;
        cur.lines.push(l);
        cur.maxX1 = Math.max(cur.maxX1, l.x1);
      } else {
        blocks.push({ t: 'p', lines: [l], page: pageIndex, startsPage, quote: false, centred, list: listKind(l.text), firstInd: ind, restInd: null, lead: null, maxX1: l.x1 });
      }
    }
  });

  /* ---- Which paragraphs are block quotations. ---- */
  {
    let prevQuote: Extract<Block, { t: 'p' }> | null = null;
    for (const b of blocks) {
      if (b.t !== 'p') { prevQuote = null; continue; }
      if (b.centred || b.list) { prevQuote = null; continue; }
      const deep = Math.max(tol * 2, body * 0.9);
      if (b.lines.length >= 2) b.quote = (b.restInd ?? 0) >= deep;
      else {
        // One line: a quotation when it is set in further than a paragraph's first line, or sits flush under a quotation.
        const beyond = b.firstInd >= deep && (indent === 0 || style === 'space' ? true : b.firstInd > indent + tol);
        const underQuote = prevQuote !== null && Math.abs(b.firstInd - (prevQuote.restInd ?? prevQuote.firstInd)) <= tol && b.firstInd >= deep;
        b.quote = beyond || underQuote;
      }
      prevQuote = b.quote ? b : null;
    }
  }

  /* ---- Blank line scene breaks: clearly more space than usual between two ordinary paragraphs. ---- */
  {
    const paraGaps: number[] = [];
    for (let i = 1; i < blocks.length; i++) {
      const a = blocks[i - 1];
      const b = blocks[i];
      if (a.t === 'p' && b.t === 'p' && !a.centred && !b.centred && a.quote === b.quote && b.lines[0].page === a.lines[a.lines.length - 1].page && Number.isFinite(b.lines[0].gap)) paraGaps.push(b.lines[0].gap);
    }
    const usual = paraGaps.length >= 5 ? modeOf(paraGaps, 0.5) : 0;
    if (usual > 0) {
      for (let i = blocks.length - 1; i >= 1; i--) {
        const a = blocks[i - 1];
        const b = blocks[i];
        if (a.t !== 'p' || b.t !== 'p' || a.centred || b.centred || a.quote || b.quote || a.list || b.list) continue;
        const l = b.lines[0];
        if (l.page !== a.lines[a.lines.length - 1].page || !Number.isFinite(l.gap)) continue;
        // A drop capital that hangs below a short first paragraph pushes the next paragraph down: that space is no scene break.
        if (a.lines[0].capBase !== undefined && a.lines[a.lines.length - 1].y < a.lines[0].capBase - 1) continue;
        if (l.gap >= usual * 1.7 && l.gap >= lead * 1.8 && l.gap <= lead * 4.5 && isBody(l)) blocks.splice(i, 0, { t: 'scene', page: b.page, startsPage: false });
      }
    }
  }

  /* ---- Which headings start a chapter. ---- */
  const headings = blocks.filter((b): b is Extract<Block, { t: 'h' }> => b.t === 'h');
  const chapterSigs = new Set<string>();
  for (const h of headings) if (h.named && (h.startsPage || CHAPTER_LINE.test(h.lines[0].text))) chapterSigs.add(h.sig);
  const pageStartCounts = new Map<string, number>();
  for (const h of headings) if (h.startsPage) pageStartCounts.set(h.sig, (pageStartCounts.get(h.sig) ?? 0) + 1);
  if (chapterSigs.size === 0) {
    const best = [...pageStartCounts].sort((a, b) => b[1] - a[1])[0];
    if (best && best[1] >= 2) chapterSigs.add(best[0]);
    else {
      // No heading starts a page twice: the largest heading style that is used at least twice.
      const bySig = new Map<string, { n: number; size: number }>();
      for (const h of headings) bySig.set(h.sig, { n: (bySig.get(h.sig)?.n ?? 0) + 1, size: h.size });
      const top = [...bySig].filter(([, v]) => v.n >= 2).sort((a, b) => b[1].size - a[1].size)[0];
      if (top) chapterSigs.add(top[0]);
    }
  }
  const isChapterHeading = (h: Extract<Block, { t: 'h' }>): boolean => h.named || (chapterSigs.has(h.sig) && (h.startsPage || (pageStartCounts.get(h.sig) ?? 0) === 0 || h.size >= body * 1.15));
  const subSizes = [...new Set(headings.filter((h) => !isChapterHeading(h)).map((h) => Math.round(h.size * 2) / 2))].sort((a, b) => b - a);

  /* ---- Paragraph text. ---- */
  const paragraphMarkdown = (lines: Line[], plain = false): string => {
    const runs: Run[] = [];
    for (let i = 0; i < lines.length; i++) {
      const parts: Part[] = lines[i].parts.map((p) => ({ ...p }));
      if (i > 0) {
        const prevText = lines[i - 1].parts.map((p) => p.text).join('').replace(/\s+$/, '');
        const nextText = parts.map((p) => p.text).join('').replace(/^\s+/, '');
        const d = joinDecision(prevText, nextText, vocab, opts.isWord, joinStats);
        const last = runs[runs.length - 1];
        if (last) {
          last.text = last.text.replace(/\s+$/, '');
          if (d.dropHyphen) last.text = last.text.replace(/[-\u00AD\u2010]$/, '');
          if (d.glue) runs.push({ text: d.glue, style: last.style === parts.find((p) => p.text.trim())?.style ? last.style : 0, sup: false });
        }
        const firstPart = parts.find((p) => p.text.trim());
        if (firstPart) firstPart.text = firstPart.text.replace(/^\s+/, '');
      }
      for (const p of parts) runs.push({ text: p.text, style: p.style, sup: p.sup });
    }
    // Soft hyphens that are left sit inside a line, where they show nothing.
    return runsToMarkdown(runs.map((r) => ({ ...r, text: r.text.replace(/\u00AD/g, '') })), { plain });
  };
  const withNotes = (md: string): string => md.replace(new RegExp(`${NOTE_OPEN}(\\d+)${NOTE_CLOSE}`, 'g'), (_, n) => `[^n${n}]`);

  /* ---- Blocks to items. ---- */
  const items: ImportedItem[] = [];
  const opening: string[][] = [];
  let openingPage = -1;
  let current: { title: string; lines: string[]; noteIds: number[]; loose: string[] } = { title: '', lines: [], noteIds: [], loose: [] };
  let seenHeading = false;
  let seenChapter = false;
  let listOpen: 'ul' | 'ol' | null = null;
  const pushLine = (md: string, page: number): void => {
    for (const m of md.matchAll(new RegExp(`${NOTE_OPEN}(\\d+)${NOTE_CLOSE}`, 'g'))) current.noteIds.push(Number(m[1]));
    if (!seenHeading) {
      if (page !== openingPage) { opening.push([]); openingPage = page; }
      opening[opening.length - 1].push(withNotes(md));
    } else current.lines.push(withNotes(md));
    for (const loose of looseNotes.get(page) ?? []) current.loose.push(paragraphMarkdown(loose));
    looseNotes.delete(page);
  };
  const flush = (): void => {
    if (!seenHeading) return;
    const paras = [...current.lines];
    for (;;) {
      const last = (paras[paras.length - 1] ?? '').trim();
      if (paras.length > 0 && /^[*_]{0,3}(?:[Tt][Hh][Ee] [Ee][Nn][Dd]|END)\.?[*_]{0,3}$/.test(last)) removedEnd = true;
      else if (!(paras.length > 0 && last === '***')) break;
      paras.pop();
    }
    const notes = current.noteIds.map((id) => `[^n${id}]: ${withNotes(paragraphMarkdown(noteTexts.get(id) ?? []))}`);
    const kind = kindFromTitle(current.title, seenChapter);
    if (kind === 'chapter') seenChapter = true;
    const bodyText = [...paras, ...current.loose, ...notes].join('\n\n');
    items.push({ title: current.title, kind: kind === 'part' && bodyText.trim() ? 'chapter' : kind, text: tidyMarkdown(bodyText) });
  };
  for (const b of blocks) {
    if (b.t === 'h') {
      if (isChapterHeading(b)) {
        flush();
        seenHeading = true;
        // A title set in capitals is a matter of style: "CHAPTER ONE: THE RIVER" is kept as "Chapter One: The River".
        const title = b.title.replace(/\s+/g, ' ').trim().split(': ').map((part) => fromCapitals(part)).join(': ');
        current = { title, lines: [], noteIds: [], loose: [] };
        listOpen = null;
      } else if (!seenHeading) {
        for (const l of b.lines) pushLine(paragraphMarkdown([l]), b.page);
      } else {
        const level = Math.min(4, 2 + Math.max(0, subSizes.indexOf(Math.round(b.size * 2) / 2)));
        pushLine(`${'#'.repeat(level)} ${b.lines.map((l) => paragraphMarkdown([l], true)).join(' ')}`, b.page);
      }
      listOpen = null;
      continue;
    }
    if (b.t === 'table') {
      const row = (l: Line): string => `| ${l.cells.map((c) => escapeChars(c.text).replace(/\|/g, '\\|')).join(' | ')} |`;
      pushLine([row(b.rows[0]), `| ${b.rows[0].cells.map(() => '---').join(' | ')} |`, ...b.rows.slice(1).map(row)].join('\n'), b.page);
      listOpen = null;
      continue;
    }
    if (b.t === 'verse') {
      pushLine(`:::verse\n${b.stanzas.map((st) => st.map((l) => paragraphMarkdown([l])).join('\n')).join('\n\n')}\n:::`, b.page);
      listOpen = null;
      continue;
    }
    if (b.t === 'scene') {
      pushLine('***', b.page);
      listOpen = null;
      continue;
    }
    let md = paragraphMarkdown(b.lines);
    if (!md) continue;
    if (b.list) {
      const item = b.list === 'ul' ? `- ${md.replace(/^\\?[\u2022\u25E6\u25AA\u2023\u00B7\u2013-]\s+/, '')}` : md.replace(/^\\?\(?(\d{1,3})\\?[.)]\s+/, '$1. ');
      const target = seenHeading ? current.lines : opening[opening.length - 1];
      if (listOpen === b.list && target?.length && seenHeading) target[target.length - 1] += `\n${item}`;
      else pushLine(item, b.page);
      listOpen = b.list;
      continue;
    }
    listOpen = null;
    if (b.quote) md = `> ${md}`;
    pushLine(md, b.page);
  }
  flush();

  const opened = openingItems(opening, out, hiddenAuthor);
  if (out.title && !out.titleFrom) out.titleFrom = 'document';
  if (out.author) out.authorFrom = 'document';
  else if (hiddenAuthor) {
    out.author = hiddenAuthor;
    out.authorFrom = 'properties';
  }
  // Contents pages belong to the old layout; the app builds its own.
  const kept = items.filter((i) => !/^(contents|table of contents)$/i.test(i.title.trim()));
  if (kept.length !== items.length || opening.some((p) => /^(contents|table of contents)\b/i.test(plainLines(p)[0] ?? ''))) out.notes.push('The contents page of the file was left out: the app builds its own from the chapters.');
  if (seenHeading) out.items = [...opened, ...kept];
  else {
    // No chapter headings at all: everything is one chapter. (A page break in a PDF says nothing: every page ends with one.)
    const everything = opening.flat();
    if (everything.length) {
      out.items = [{ title: '', kind: 'chapter', text: tidyMarkdown(everything.join('\n\n')) }];
      out.notes.push('No chapter headings were found, so the whole text was imported as one chapter. To divide it, add chapters in the binder and move the text into them, or import the Word file instead if you have it.');
    }
  }
  if (removedEnd) out.notes.push('The closing line "THE END" was left out. Type it at the end of the last chapter if you want it printed.');
  if (!out.title) {
    out.title = fileName.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    out.titleFrom = 'file-name';
  }

  // An index printed in the file carries the page numbers of the old layout.
  for (const item of out.items) {
    if (!/^index$/i.test(item.title.trim())) continue;
    const entries = item.text.split(/\n+/).filter((l) => l.trim());
    if (entries.length >= 3 && entries.filter((l) => /\d\s*$/.test(l)).length >= entries.length * 0.6) {
      item.excluded = true;
      item.title = 'Index from the imported file';
      out.notes.push('The index of the file was kept for reference but is not printed, because its page numbers belong to the old pages. Mark the words you want indexed in the text and the app builds a new index, then delete this one.');
    }
  }
  const printed = out.items.filter((i) => !i.excluded).map((i) => i.text).join('\n\n');
  report.tables = printed.match(/^\|(?: --- \|)+$/gm)?.length ?? 0;
  report.verseBlocks = printed.match(/^:::verse$/gm)?.length ?? 0;
  report.blockQuotes = printed.split(/\n{2,}/).filter((para) => para.startsWith('> ')).length;
  report.sceneBreaks = printed.match(/^\*\*\*$/gm)?.length ?? 0;
  report.hyphensJoined = joinStats.joined;
  report.hyphensKept = joinStats.kept;
  report.hyphenGuesses = [...new Set(joinStats.guesses)];
  report.chapters = out.items.filter((i) => i.kind === 'chapter').length;
  report.words = out.items.reduce((n, i) => n + wordsIn(i.text), 0);
  report.italicPassages = out.items.reduce((n, i) => n + (i.text.match(/(?<![*\\])\*(?!\*)[^*\n]+\*(?!\*)/g)?.length ?? 0), 0);
  return { book: out, report };
}
