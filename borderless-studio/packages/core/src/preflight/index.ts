/**
 * Preflight: the checks a platform runs on an uploaded file, run here first.
 *
 * Every check reads its limits from the platform's spec file and looks at the
 * real, finished file (page sizes, margins measured from the ink on each
 * page, fonts, pictures), not at the settings that produced it. A check
 * returns a status and a sentence a non specialist can act on.
 */
import { minInsideMargin, minOuterMargin, type InteriorRules } from '../calc/geometry';
import { DASH_FIX, findDashes } from '../editor/cleaner';
import type { EpubCheckResult } from '../epub/epubcheck';
import type { ImageInfo } from '../image/info';
import { checkBookIsbns, validateIsbn, type IsbnRegister } from '../isbn';
import { countCritic } from '../markdown/critic';
import { maskMarkdown } from '../markdown/mask';
import { baseLanguage, isRestoredCopyTitle, titleWithoutRestoredCopy, type Book, type BookFormat, type PlatformId } from '../model/book';
import type { PdfReport } from '../pdf/inspect';
import type { PlatformSpec } from '../specs/schema';
import type { BuildWarning } from '../build/assemble';
import type { StagedImage } from '../typeset/interior';
import { rectInside, type CoverGeometry, type Rect } from '../cover/geometry';
import { readingDirection, rightToLeftRules } from '../cover/direction';
import { largerPicture, pictureForDpi, pixelText } from '../cover/pictures';
import { languageInfo } from '../i18n/languages';
import { runningHeadFit } from '../typeset/estimate';

export type CheckStatus = 'pass' | 'info' | 'warn' | 'fail';
export type CheckGroup = 'file' | 'pages' | 'margins' | 'fonts' | 'pictures' | 'colour' | 'book' | 'text' | 'cover' | 'ebook';

export interface Check {
  id: string;
  group: CheckGroup;
  /** Short name of what was checked ("Inside margin"). */
  title: string;
  status: CheckStatus;
  /** What was found, in plain words. */
  detail: string;
  /** What to do about it, when something is wrong. */
  fix?: string;
  /** Pages concerned (the first few). */
  pages?: number[];
  /** Manuscript document to open, when the problem is in the text. */
  nodeId?: string;
}

export interface PreflightReport {
  /** "Paperback interior for IngramSpark". */
  target: string;
  kind: 'interior' | 'cover' | 'ebook';
  platform: PlatformId;
  formatId: string;
  checks: Check[];
  counts: Record<CheckStatus, number>;
  /** True when nothing failed. Warnings do not block an upload but deserve a look. */
  ready: boolean;
  createdAt: string;
}

export function summarise(
  target: string, kind: PreflightReport['kind'], platform: PlatformId, formatId: string, checks: Check[], now: Date = new Date(),
): PreflightReport {
  const kept = withoutRepeats(checks);
  const counts: Record<CheckStatus, number> = { pass: 0, info: 0, warn: 0, fail: 0 };
  for (const c of kept) counts[c.status]++;
  const order: Record<CheckStatus, number> = { fail: 0, warn: 1, info: 2, pass: 3 };
  const sorted = [...kept].sort((a, b) => order[a.status] - order[b.status]);
  return { target, kind, platform, formatId, checks: sorted, counts, ready: counts.fail === 0, createdAt: now.toISOString() };
}

/* ------------------------------------------------------------------ */
/* Remarks made while building                                         */
/* ------------------------------------------------------------------ */

/** What each remark made while building is about, so the list names its subject ("Empty page.", "Barcode."). */
const REMARK_TITLES: Record<string, string> = {
  'empty-section': 'Empty page',
  markdown: 'Manuscript formatting',
  'pending-changes': 'Tracked changes',
  dashes: 'Long dashes',
  'alt-text': 'Picture description',
  'missing-image': 'Missing picture',
  'image-type': 'Picture file',
  'image-unusable': 'Picture file',
  'image-format': 'Picture file',
  'docx-image': 'Missing picture',
  'no-isbn': 'ISBN',
  'no-cover': 'Ebook cover',
  'ebook-cover-wrap': 'Ebook cover',
  'ebook-cover-small': 'Ebook cover picture',
  'epubcheck-missing': 'EPUBCheck',
  'logo-missing': 'Publisher logo',
  'logo-type': 'Publisher logo',
  'logo-size': 'Publisher logo',
  'page-count': 'Page count',
  gutter: 'Inside (gutter) margin',
  pdfx: 'PDF/X-1a',
  typst: 'Typesetting',
  'trim-unavailable': 'Trim size',
  barcode: 'Barcode',
  'barcode-addon': 'Barcode',
  'barcode-size': 'Barcode',
  'barcode-isbn': 'Barcode',
  'spine-width': 'Spine width',
  'spine-text': 'Spine text',
  'spine-logo': 'Publisher logo',
  'back-logo': 'Publisher logo',
  'cover-contrast': 'Front cover colours',
  'cover-contrast-back': 'Back cover colours',
  'cover-art-missing': 'Cover picture',
  'cover-art-type': 'Cover picture',
  'cover-layout': 'Cover size',
  'ink-limit': 'Ink coverage',
  'own-missing': 'Your own PDF',
  'own-unreadable': 'Your own PDF',
  'own-page-order': 'Page order',
  'own-preview': 'Your own PDF',
  // WRITE lane: empty front and back matter pages left out of the book (build/assemble.ts).
  'empty-pages': 'Empty pages',
};

/**
 * A remark made while building, as a check that names its subject. A remark
 * of a kind without a name of its own is said to be about the file.
 */
export function remarkCheck(w: BuildWarning, group: CheckGroup, opts: { supplied?: boolean } = {}): Check {
  const title = REMARK_TITLES[w.code] ?? (opts.supplied ? 'Your own PDF' : group === 'cover' ? 'Cover file' : 'The file');
  return { id: `build-${w.code}`, group, title, status: w.severity === 'fail' ? 'fail' : w.severity === 'warn' ? 'warn' : 'info', detail: w.message, nodeId: w.nodeId };
}

/** Remarks made while building that a named check covers: the check says the same, with what to do. */
const COVERED_BY: Record<string, string> = {
  'build-page-count': 'page-count',
  'build-gutter': 'margin-inside',
  'build-pending-changes': 'tracked-changes',
  'build-dashes': 'dashes',
  'build-no-isbn': 'isbn',
  'build-barcode': 'barcode',
  'build-ink-limit': 'ink-limit',
};

/**
 * The checks without the remarks made while building that a named check
 * already reports ("Page count" and "Amazon KDP needs at least 24 pages"
 * are one problem, not two).
 */
export function withoutRepeats(checks: Check[]): Check[] {
  return checks.filter((c) => {
    const by = COVERED_BY[c.id];
    return !by || !checks.some((o) => o.id === by && o.status !== 'pass');
  });
}

/** The colour kinds of a PDF in words. */
const COLOUR_WORDS: Record<string, string> = {
  rgb: 'screen colours (RGB)',
  'icc-rgb': 'screen colours (RGB) with a colour profile',
  'cal-rgb': 'screen colours (RGB) with a colour profile',
  'icc-gray': 'grey with a colour profile',
  'cal-gray': 'grey with a colour profile',
  'icc-cmyk': 'printing inks (CMYK) with a colour profile',
  lab: 'Lab colour',
  spot: 'a spot colour',
  indexed: 'a limited colour table (indexed colour)',
};

const colourWords = (c: string): string => COLOUR_WORDS[c] ?? 'colours the printer cannot read';

/** "2 pictures in screen colours (RGB) and text or lines in grey with a colour profile", for the cover colour check. */
function coverColourParts(pictureColours: string[], lineColours: string[]): string {
  const parts: string[] = [];
  const pictures = new Map<string, number>();
  for (const c of pictureColours) pictures.set(colourWords(c), (pictures.get(colourWords(c)) ?? 0) + 1);
  for (const [words, n] of pictures) parts.push(`${n === 1 ? 'a picture' : `${n} pictures`} in ${words}`);
  for (const words of new Set(lineColours.map(colourWords))) parts.push(`text or lines in ${words}`);
  return joinAnd(parts);
}

const fmtIn = (v: number): string => `${Math.round(v * 1000) / 1000} in`;
const first = (pages: number[], n = 8): number[] => pages.slice(0, n);
/** "5", "5 and 6", "5, 6 and 7"; after eight pages, "... 12 and 13 other pages", so the list never reads as a range. */
const pageList = (pages: number[]): string => {
  if (pages.length <= 8) return joinAnd(pages.map(String));
  const rest = pages.length - 8;
  return `${pages.slice(0, 8).join(', ')} and ${rest} other page${rest === 1 ? '' : 's'}`;
};
/** "page 5" or "pages 5 and 6". */
const onPages = (pages: number[]): string => `${pages.length === 1 ? 'page' : 'pages'} ${pageList(pages)}`;
/** "Page 5" or "Pages 5 and 6", at the start of a sentence. */
const PagesList = (pages: number[]): string => `${pages.length === 1 ? 'Page' : 'Pages'} ${pageList(pages)}`;

/** "The font is embedded in the file." or "All 3 fonts are embedded in the file." */
const fontsEmbeddedText = (n: number): string => (n === 1 ? 'The font is embedded in the file.' : n === 0 ? 'The file uses no fonts.' : `All ${n} fonts are embedded in the file.`);

const TYPE_PLURAL = { ebook: 'ebooks', paperback: 'paperbacks', hardcover: 'hardcovers' } as const;

/** The language of a book in words ("Arabic"), or its code in quotation marks when the app does not know it. */
export function languageInWords(language: string): string {
  const info = languageInfo(language);
  return info.name && info.name !== language ? info.name : `the language "${baseLanguage(language)}"`;
}

/**
 * The sentences of a spec file's language note that are about this language
 * (named in English, or by its script, as in "Bengali (Bangla)"), so that the
 * author of an Arabic book does not read about Japanese paperbacks.
 */
function noteAbout(note: string | undefined, language: string): string {
  if (!note) return '';
  const info = languageInfo(language);
  const names = [info.name, info.script].filter((n) => n && /^[A-Za-z ]+$/.test(n)).map((n) => n.toLowerCase());
  const sentences = note.match(/[^.!?]+[.!?]+/g) ?? [note];
  return sentences
    .map((s) => s.trim())
    .filter((s) => names.some((n) => new RegExp(`\\b${n}\\b`, 'i').test(s)))
    .join(' ');
}

/** Does the platform accept this language for this kind of book? Returns a problem sentence, or null. */
export function languageProblem(spec: PlatformSpec, type: BookFormat['type'], language: string): string | null {
  const list = spec.languages?.[type];
  if (!list || list.supported === 'any') return null;
  const base = baseLanguage(language).toLowerCase();
  if (list.supported.map((l) => l.toLowerCase()).includes(base)) return null;
  const note = noteAbout(list.note, language);
  return `${spec.displayName} does not accept ${TYPE_PLURAL[type]} in ${languageInWords(language)}.${note ? ' ' + note : ''}`;
}

/** A platform that refuses some kinds of book in a language. */
export interface LanguageRefusal {
  platform: PlatformId;
  platformName: string;
  refused: BookFormat['type'][];
}

/**
 * Which platforms refuse a language, and for which kinds of book. Taken from
 * the platform spec files, so it stays right when a spec is updated.
 */
export function languageRefusals(platforms: Partial<Record<PlatformId, PlatformSpec>>, language: string): LanguageRefusal[] {
  const out: LanguageRefusal[] = [];
  for (const [id, spec] of Object.entries(platforms) as [PlatformId, PlatformSpec][]) {
    if (!spec) continue;
    const refused = (['ebook', 'paperback', 'hardcover'] as const).filter((t) => spec.languages?.[t] && languageProblem(spec, t, language));
    if (refused.length) out.push({ platform: id, platformName: spec.displayName, refused });
  }
  return out;
}

/** One sentence for the author: "Amazon KDP does not accept this language for paperbacks or hardcovers." */
export function languageRefusalText(refusals: LanguageRefusal[], languageName: string): string {
  const plural = { ebook: 'ebooks', paperback: 'paperbacks', hardcover: 'hardcovers' } as const;
  const join = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);
  return refusals.map((r) => `${r.platformName} does not accept ${languageName} for ${join(r.refused.map((t) => plural[t]))}.`).join(' ');
}

/* ------------------------------------------------------------------ */
/* Print interior                                                      */
/* ------------------------------------------------------------------ */

export interface InteriorPreflightInput {
  report: PdfReport;
  spec: PlatformSpec;
  rules: InteriorRules;
  book: Book;
  format: BookFormat;
  /** Expected trim size in inches. */
  trim: { widthIn: number; heightIn: number };
  /** Allowed page range for this trim, paper and ink. */
  pageLimits?: { min: number; max: number } | null;
  fileSizeBytes: number;
  /** Messages produced while building. */
  buildWarnings?: BuildWarning[];
  images?: StagedImage[];
  isbnRegister?: IsbnRegister | null;
  /** The file has its pages in reverse order (the last page of the book first), as IngramSpark asks for right-to-left books. */
  reversed?: boolean;
  /** The other platforms, so that a refused language can name one that takes the book. */
  otherPlatforms?: PlatformSpec[];
  /**
   * The file is a PDF of the publisher's own, not typeset by the app. The advice then speaks of making
   * the PDF again instead of building again. `changes` says what was done to the copy for the printer.
   */
  supplied?: SuppliedFile | null;
  now?: Date;
}

/** A PDF of the publisher's own: its name as chosen, and what was done to the copy for the printer. */
export interface SuppliedFile {
  name: string;
  changes?: string[];
}

/** The size of a page in words: "6 x 9 in". */
const sizeIn = (w: number, h: number): string => `${Math.round(w * 1000) / 1000} x ${Math.round(h * 1000) / 1000} in`;

/** How a picture is made to run off the page, in the manuscript (see markdown/parse.ts). */
export const BLEED_PICTURE_FIX = 'Make the picture run off the page: in the manuscript, add bleed="page" to the picture, as in ::image[Caption]{src="images/map.png" bleed="page"}. Or make the picture smaller, so that it stays inside the margins.';

/** What to do about a failed check of an interior PDF of the publisher's own, by check id. */
function suppliedInteriorFix(id: string, ctx: { needInside: number; needOuter: number; bleed: boolean }): string | undefined {
  switch (id) {
    case 'page-count': return undefined; // set where the check is made
    case 'last-page': return 'Add a blank page at the end of the document and make the PDF again.';
    case 'margin-inside': return `Make the PDF again with an inside margin (the side of the spine) of at least ${fmtIn(ctx.needInside)}.`;
    case 'margin-outer': return `Make the PDF again with margins of at least ${fmtIn(ctx.needOuter)} at the top, the bottom and the outside edge.`;
    case 'bleed': return ctx.bleed
      ? 'Make the PDF again so that pictures meant to run off the page reach past its edge into the bleed, or keep them inside the margins.'
      : 'Keep pictures and text inside the margins and make the PDF again, or tick "Pictures run to the page edge (bleed)" for this format under Book, Formats, and make the PDF with bleed.';
    case 'fonts-embedded': return 'Make the PDF again with all fonts embedded (exporting as PDF/X-1a does this). Some fonts do not allow embedding: use another font for that text.';
    case 'font-size': return 'Make that type larger in the document and make the PDF again.';
    case 'picture-dpi': return 'Put larger originals of these pictures into the document and make the PDF again.';
    case 'picture-colour': return 'Nothing needs to change. To see how they will look, make the pictures greyscale in the document.';
    case 'picture-space': return 'Make the PDF again as PDF/X-1a:2001, which turns pictures into printing inks. The app does not change the colours of a PDF of your own.';
    case 'transparency': return 'Make the PDF again as PDF/X-1a:2001, which flattens transparency.';
    case 'text-colour': return 'Make the PDF again as PDF/X-1a:2001, which turns every colour into printing inks. The app does not change the colours of a PDF of your own.';
    case 'pdf-standard': return 'If a check above fails, make the PDF again as PDF/X-1a:2001.';
    case 'file-size': return 'Make the PDF again with pictures at 300 dpi at their printed size.';
    default: return undefined;
  }
}

/** The pages of a file in reverse page order, put back in the order of the book and numbered as in the book. */
function inBookOrder(report: PdfReport): PdfReport {
  const n = report.pages.length;
  return {
    ...report,
    pages: [...report.pages].reverse().map((p) => ({ ...p, number: n + 1 - p.number })),
    images: report.images.map((i) => ({ ...i, page: n + 1 - i.page })),
  };
}

export function preflightInterior(input: InteriorPreflightInput): PreflightReport {
  const { spec, rules, book, format, trim } = input;
  // A file in reverse page order is checked in the order of the book, so that page numbers and sides are the book's.
  const report = input.reversed ? inBookOrder(input.report) : input.report;
  const fileRules = spec.print!.interiorFile;
  const checks: Check[] = [];
  const add = (c: Check) => checks.push(c);
  const tol = 0.006; // inches: half a point of measuring tolerance
  const bleed = format.bleed ? rules.bleedIn : 0;
  const name = spec.displayName;

  // --- Page size -----------------------------------------------------
  const wantW = (trim.widthIn + bleed) * 72;
  const wantH = (trim.heightIn + 2 * bleed) * 72;
  const wrongSize = report.pages.filter((p) => Math.abs(p.width - wantW) > 0.6 || Math.abs(p.height - wantH) > 0.6).map((p) => p.number);
  if (input.supplied) {
    add({ id: 'own-file', group: 'file', title: 'Your own PDF', status: 'info', detail: `The pages come from your own PDF "${input.supplied.name}", not from the manuscript. ${input.supplied.changes?.length ? input.supplied.changes.join(' ') : `The copy for ${name} is the file exactly as it is.`}` });
  }
  if (wrongSize.length === 0) {
    add({ id: 'page-size', group: 'pages', title: 'Page size', status: 'pass', detail: `Every page is ${fmtIn(wantW / 72)} x ${fmtIn(wantH / 72)}${format.bleed ? ` (trim ${trim.widthIn} x ${trim.heightIn} in plus bleed)` : ''}.` });
  } else if (input.supplied) {
    // Say what the pages are and what the format needs, and which of the two to change.
    const p = report.pages.find((x) => x.number === wrongSize[0])!;
    const has = sizeIn(p.width / 72, p.height / 72);
    const which = wrongSize.length === report.pages.length ? 'The pages of this PDF are' : `${PagesList(wrongSize)} of this PDF ${wrongSize.length === 1 ? 'is' : 'are'}`;
    const needs = `${sizeIn(wantW / 72, wantH / 72)}${format.bleed ? ` (${sizeIn(trim.widthIn, trim.heightIn)} plus ${rules.bleedIn} in bleed at the top, the bottom and the outside edge)` : ', without bleed'}`;
    const isTrim = Math.abs(p.width - trim.widthIn * 72) <= 0.6 && Math.abs(p.height - trim.heightIn * 72) <= 0.6;
    const isBleed = Math.abs(p.width - (trim.widthIn + rules.bleedIn) * 72) <= 0.6 && Math.abs(p.height - (trim.heightIn + 2 * rules.bleedIn) * 72) <= 0.6;
    const fix = format.bleed && isTrim
      ? `This PDF has no bleed. Make it again with ${rules.bleedIn} in bleed at the top, the bottom and the outside edge, or, if no picture runs to the edge of a page, untick "Pictures run to the page edge (bleed)" for this format under Book, Formats.`
      : !format.bleed && isBleed
        ? 'This PDF has bleed. Tick "Pictures run to the page edge (bleed)" for this format under Book, Formats.'
        : `Make the PDF again with the page size set to ${sizeIn(trim.widthIn, trim.heightIn)}${format.bleed ? ' and bleed' : ''}, or, if the book should have the size of the PDF, choose that trim size for this format under Book, Formats.`;
    add({ id: 'page-size', group: 'pages', title: 'Page size', status: 'fail', detail: `${which} ${has}. The ${(format.label || format.type).toLowerCase()} needs pages of ${needs}.`, pages: first(wrongSize), fix });
  } else {
    add({ id: 'page-size', group: 'pages', title: 'Page size', status: 'fail', detail: `${PagesList(wrongSize)} ${wrongSize.length === 1 ? 'does' : 'do'} not have the expected size of ${fmtIn(wantW / 72)} x ${fmtIn(wantH / 72)}.`, pages: first(wrongSize), fix: 'Build the inside pages again. If it happens again, check the trim size of this format under Book, Formats.' });
  }
  if (format.bleed) {
    const noTrim = report.pages.filter((p) => !p.hasTrimBox).map((p) => p.number);
    add(noTrim.length === 0
      ? { id: 'trim-box', group: 'pages', title: 'Trim marks in the file', status: 'pass', detail: 'Every page states where it will be trimmed.' }
      : { id: 'trim-box', group: 'pages', title: 'Trim marks in the file', status: 'warn', detail: `${PagesList(noTrim)} ${noTrim.length === 1 ? 'does not state its' : 'do not state their'} trim size.`, pages: first(noTrim) });
  }

  // --- Page count ----------------------------------------------------
  const limits = input.pageLimits ?? { min: rules.minPages, max: rules.maxPages };
  const count = report.pageCount;
  if (count < limits.min || count > limits.max) {
    const few = count < limits.min;
    const fix = input.supplied
      ? (few
        ? `Check that the PDF holds the whole book. ${name} needs at least ${limits.min} pages for this size, paper and ink; blank pages count too.`
        : 'Make the PDF again with fewer pages (a larger trim size, a smaller type size or tighter margins), or split the book.')
      : (few
        ? 'Add more text (an empty front or back matter page is printed once it has text), or let the text fill more pages: choose a smaller page size under Book, Formats, or a larger type size under Book, Interior design.'
        : 'Choose a larger trim size under Book, Formats, a smaller type size or tighter margins under Book, Interior design, or split the book.');
    // Say plainly how many pages there are, the least the printer takes, and that blank pages are not added to make up the number.
    const why = few && !input.supplied
      ? ` Empty pages are left out of the book, and the app does not add blank pages just to make up the number.${spec.print?.pageCount.blankPages ? ` ${spec.print.pageCount.blankPages}` : ''}`
      : '';
    const detail = few
      ? `The book has ${count} pages. ${name} needs at least ${limits.min} pages at this size, paper and ink (and prints up to ${limits.max}).${why}`
      : `The book has ${count} pages. ${name} prints at most ${limits.max} pages at this size, paper and ink (and at least ${limits.min}).`;
    add({ id: 'page-count', group: 'pages', title: 'Page count', status: 'fail', detail, fix });
  } else if (count % rules.pageMultiple !== 0) {
    add({ id: 'page-count', group: 'pages', title: 'Page count', status: 'fail', detail: `The book has ${count} pages; ${name} needs a multiple of ${rules.pageMultiple}.`, fix: input.supplied ? 'Add a blank page at the end of the document and make the PDF again.' : 'Build the interior again: blank pages are added automatically.' });
  } else {
    add({ id: 'page-count', group: 'pages', title: 'Page count', status: 'pass', detail: `${count} pages (allowed: ${limits.min} to ${limits.max}).` });
  }
  if (input.reversed) {
    add(count % 2 === 0
      ? { id: 'page-order', group: 'pages', title: 'Page order', status: 'pass', detail: `The pages are in reverse order, as ${name} asks for books read from right to left: the last page of the book is the first page of the file, and the page count is even.` }
      : { id: 'page-order', group: 'pages', title: 'Page order', status: 'fail', detail: `The pages are in reverse order, but the page count (${count}) is odd. ${name} needs an even page count for a file in reverse order.`, fix: 'Build the interior again for this platform.' });
  }
  if (rules.lastPageBlank) {
    const last = report.pages[report.pages.length - 1];
    const where = input.reversed ? ' In this file it is the first page.' : '';
    add(last && last.ink === null
      ? { id: 'last-page', group: 'pages', title: 'Last page', status: 'pass', detail: `The last page is blank, as ${name} requires (the printer uses it).${where}` }
      : { id: 'last-page', group: 'pages', title: 'Last page', status: 'fail', detail: `${name} needs a completely blank last page.${where}`, fix: 'Build the interior again for this platform.' });
  }

  // --- Margins, measured -----------------------------------------------
  const needInside = minInsideMargin(rules, count);
  const needOuter = minOuterMargin(rules, format.bleed);
  const analysed = report.pages.filter((p) => p.ink !== null);
  const insideBad: number[] = [];
  const outerBad: number[] = [];
  const bleedShort: number[] = [];
  let worstInside = Infinity;
  let worstOuter = Infinity;
  // Odd pages are right hand pages, bound on their left edge. A book read from right to left is bound on
  // the right: its odd pages are left hand pages, with the spine on their right edge.
  const rtl = readingDirection(book.language) === 'rtl';
  // Within a point of the trim edge counts as reaching it.
  const atEdge = (b: { x0: number; x1: number; y0: number; y1: number }, p: PdfReport['pages'][number]): boolean =>
    b.x0 < p.trim.x0 + 1 || b.x1 > p.trim.x1 - 1 || b.y0 < p.trim.y0 + 1 || b.y1 > p.trim.y1 - 1;
  const pictureAtEdge = (p: PdfReport['pages'][number]): boolean => report.images.some((i) => i.page === p.number && atEdge(i.box, p));
  // Text (or, in a book without bleed, a drawn line) that runs to the edge is put right in the text, not with bleed
  // or a picture. It is reported once, on its own, and not again as a margin problem.
  const textAtEdge = analysed.filter((p) => (p.text && atEdge(p.text, p)) || (!format.bleed && p.ink && atEdge(p.ink, p) && !pictureAtEdge(p))).map((p) => p.number);
  for (const p of analysed) {
    if (textAtEdge.includes(p.number)) continue;
    const spineOnLeft = (p.number % 2 === 1) !== rtl;
    const images = report.images.filter((i) => i.page === p.number);
    // Pictures that reach past the trim edge are meant to bleed; they are judged separately.
    const bleeding = images.filter((i) => i.box.x0 < p.trim.x0 - 0.5 || i.box.x1 > p.trim.x1 + 0.5 || i.box.y0 < p.trim.y0 - 0.5 || i.box.y1 > p.trim.y1 + 0.5);
    const box = bleeding.length ? p.text : p.ink;
    if (box) {
      const left = (box.x0 - p.trim.x0) / 72;
      const right = (p.trim.x1 - box.x1) / 72;
      const inside = spineOnLeft ? left : right;
      const outside = spineOnLeft ? right : left;
      const top = (p.trim.y1 - box.y1) / 72;
      const bottom = (box.y0 - p.trim.y0) / 72;
      worstInside = Math.min(worstInside, inside);
      const outer = Math.min(outside, top, bottom);
      worstOuter = Math.min(worstOuter, outer);
      if (inside + tol < needInside) insideBad.push(p.number);
      if (outer + tol < needOuter) outerBad.push(p.number);
    }
    for (const img of bleeding) {
      // A bleeding picture must run all the way to the edge of the file on the sides where it leaves the page.
      const sides: [boolean, number][] = [
        [img.box.y1 > p.trim.y1 + 0.5, p.media.y1 - img.box.y1],
        [img.box.y0 < p.trim.y0 - 0.5, img.box.y0 - p.media.y0],
        [spineOnLeft ? img.box.x1 > p.trim.x1 + 0.5 : img.box.x0 < p.trim.x0 - 0.5, spineOnLeft ? p.media.x1 - img.box.x1 : img.box.x0 - p.media.x0],
      ];
      if (sides.some(([leaves, gap]) => leaves && gap > 1) && !bleedShort.includes(p.number)) bleedShort.push(p.number);
    }
  }
  add(insideBad.length === 0
    ? { id: 'margin-inside', group: 'margins', title: 'Inside (gutter) margin', status: 'pass', detail: `Smallest measured inside margin: ${fmtIn(worstInside)}. ${name} needs ${fmtIn(needInside)} for ${count} pages.` }
    : { id: 'margin-inside', group: 'margins', title: 'Inside (gutter) margin', status: 'fail', detail: `On ${onPages(insideBad)} content comes closer to the spine than the ${fmtIn(needInside)} that ${name} needs for ${count} pages (smallest: ${fmtIn(worstInside)}).`, pages: first(insideBad), fix: 'Make the inside margin larger under Book, Interior design, or make the item on that page narrower.' });
  add(outerBad.length === 0
    ? { id: 'margin-outer', group: 'margins', title: 'Top, bottom and outside margins', status: 'pass', detail: `Smallest measured margin: ${fmtIn(worstOuter)}. ${name} needs ${fmtIn(needOuter)}.` }
    : { id: 'margin-outer', group: 'margins', title: 'Top, bottom and outside margins', status: 'fail', detail: `On ${onPages(outerBad)} content comes closer to the page edge than ${fmtIn(needOuter)} (smallest: ${fmtIn(worstOuter)}).`, pages: first(outerBad), fix: 'Make the margins larger under Book, Interior design, or make the picture or table on that page smaller.' });
  if (format.bleed) {
    add(bleedShort.length === 0
      ? { id: 'bleed', group: 'margins', title: 'Bleed', status: 'pass', detail: `Pictures that run off the page extend ${fmtIn(rules.bleedIn)} past the trim.` }
      : { id: 'bleed', group: 'margins', title: 'Bleed', status: 'fail', detail: `On ${onPages(bleedShort)} a picture leaves the page but stops short of the bleed edge, which can leave a white sliver after trimming.`, pages: first(bleedShort), fix: BLEED_PICTURE_FIX });
  } else {
    // Only a picture can be made to run off the page: bleed is offered for pictures, never for text.
    const touching = report.pages.filter((p) => p.ink && atEdge(p.ink, p) && pictureAtEdge(p) && !textAtEdge.includes(p.number)).map((p) => p.number);
    if (touching.length) {
      add({ id: 'bleed', group: 'margins', title: 'Bleed', status: 'fail', detail: `A picture reaches the page edge on ${touching.length === 1 ? 'page' : 'pages'} ${pageList(touching)} but this format is set up without bleed.`, pages: first(touching), fix: 'Tick "Pictures run to the page edge (bleed)" for this format under Book, Formats, or keep pictures inside the margins.' });
    }
  }
  if (textAtEdge.length) {
    const one = textAtEdge.length === 1;
    add({
      id: 'text-edge', group: 'margins', title: 'Text at the page edge', status: 'fail',
      detail: `On ${one ? 'page' : 'pages'} ${pageList(textAtEdge)} text${format.bleed ? '' : ' or a line'} runs to the edge of the page, where the printer may cut it off.`,
      pages: first(textAtEdge),
      fix: input.supplied
        ? 'Keep all text inside the margins and make the PDF again.'
        : `Look at ${one ? 'that page' : 'those pages'}: a long word or web address, or a table too wide or too long for one page, probably runs off it. In the manuscript, shorten it or let it break onto two lines, or split a long table in two; or make the margins larger under Book, Interior design.`,
    });
  }

  // --- Running heads -----------------------------------------------------------
  // The running head is always kept to one line; a title too long for it is cut short and ends with an ellipsis.
  if (!input.supplied) {
    const fit = runningHeadFit(book, format);
    if (fit.shown && !fit.fits) {
      const own = Boolean(book.runningTitle?.trim());
      add({
        id: 'running-head', group: 'pages', title: 'Running head too long', status: 'info',
        detail: own
          ? 'The short title for the tops of pages is too long for one line there, so it is printed cut short, ending in "...".'
          : 'The title of the book is too long for one line at the top of the pages, so it is printed there cut short, ending in "...".',
        fix: own
          ? 'Shorten the "Short title for the tops of pages" under Book, Details.'
          : 'To choose the words printed there, type a "Short title for the tops of pages" under Book, Details.',
      });
    } else if (fit.shown) {
      add({ id: 'running-head', group: 'pages', title: 'Running head', status: 'pass', detail: `The ${book.runningTitle?.trim() ? 'short title' : 'title'} fits on one line at the top of the pages.` });
    }
  }

  // --- Fonts -----------------------------------------------------------
  const notEmbedded = report.fonts.filter((f) => !f.embedded);
  add(notEmbedded.length === 0
    ? { id: 'fonts-embedded', group: 'fonts', title: 'Fonts embedded', status: 'pass', detail: fontsEmbeddedText(report.fonts.length) }
    : { id: 'fonts-embedded', group: 'fonts', title: 'Fonts embedded', status: 'fail', detail: `Not embedded: ${notEmbedded.map((f) => f.name).join(', ')}.`, fix: 'Use one of the bundled typefaces, or a font file that allows embedding.' });
  if (fileRules.minFontSizePt) {
    const small = report.pages.filter((p) => p.minFontPt !== null && p.minFontPt + 0.05 < fileRules.minFontSizePt!);
    const smallest = Math.min(...report.pages.map((p) => p.minFontPt ?? Infinity));
    add(small.length === 0
      ? { id: 'font-size', group: 'fonts', title: 'Smallest type', status: 'pass', detail: `The smallest type is ${Number.isFinite(smallest) ? smallest + ' pt' : 'not measurable'}; ${name} asks for at least ${fileRules.minFontSizePt} pt.` }
      : { id: 'font-size', group: 'fonts', title: 'Smallest type', status: 'warn', detail: `Type as small as ${smallest} pt appears on ${onPages(small.map((p) => p.number))}; ${name} asks for at least ${fileRules.minFontSizePt} pt.`, pages: first(small.map((p) => p.number)), fix: 'Look at the pages listed. The app sets its own text, notes and captions at 7 pt or more, so small type there usually comes from a drawing (SVG) with words in it: show the drawing larger, or use a picture (PNG) of it instead.' });
  }

  // --- Pictures ----------------------------------------------------------
  const minDpi = fileRules.minImageDpi;
  const sourceOf = (w: number, h: number): string => {
    const hit = (input.images ?? []).find((i) => i.widthPx === w && i.heightPx === h);
    return hit ? ` (${hit.src})` : '';
  };
  const low = report.images.filter((i) => i.dpi + 1 < minDpi);
  if (report.images.length === 0) {
    add({ id: 'picture-dpi', group: 'pictures', title: 'Picture resolution', status: 'info', detail: 'The interior has no pictures.' });
  } else if (low.length === 0) {
    add({ id: 'picture-dpi', group: 'pictures', title: 'Picture resolution', status: 'pass', detail: `All ${report.images.length} pictures print at ${minDpi} dpi or more (lowest: ${Math.min(...report.images.map((i) => Math.round(i.dpi)))} dpi).` });
  } else {
    // Clearly too coarse to print well: fail. Slightly under: warn.
    const bad = low.filter((i) => i.dpi < minDpi * 0.67);
    add({
      id: 'picture-dpi', group: 'pictures', title: 'Picture resolution', status: bad.length ? 'fail' : 'warn',
      detail: low.map((i) => `Page ${i.page}: ${i.widthPx} x ${i.heightPx} pixels${sourceOf(i.widthPx, i.heightPx)} prints at ${Math.round(i.dpi)} dpi`).join('; ') + `. ${name} asks for ${minDpi} dpi.`,
      pages: first(low.map((i) => i.page)),
      fix: 'Use a larger original, or print the picture smaller.',
    });
  }
  if (report.images.length) {
    const colourful = report.images.filter((i) => !['gray', 'icc-gray', 'cal-gray'].includes(i.color));
    if (format.ink === 'bw') {
      add(colourful.length === 0
        ? { id: 'picture-colour', group: 'pictures', title: 'Pictures in a black and white book', status: 'pass', detail: 'All pictures are greyscale.' }
        : { id: 'picture-colour', group: 'pictures', title: 'Pictures in a black and white book', status: 'warn', detail: `Colour pictures on ${onPages(colourful.map((i) => i.page))} will be printed in grey by the press.`, pages: first(colourful.map((i) => i.page)), fix: 'To see the real result, tick "Convert pictures to greyscale for black and white printing" under Book, Interior design.' });
    }
    const profiled = report.images.filter((i) => i.color.startsWith('icc-') || i.color === 'rgb' || i.color === 'cal-rgb' || i.color === 'lab');
    if (!fileRules.iccProfilesAllowed || report.pdfx) {
      add(profiled.length === 0
        ? { id: 'picture-space', group: 'colour', title: 'Picture colour format', status: 'pass', detail: 'Pictures are plain greyscale or CMYK without attached colour profiles.' }
        : { id: 'picture-space', group: 'colour', title: 'Picture colour format', status: 'fail', detail: `Pictures on ${onPages(profiled.map((i) => i.page))} are RGB or carry a colour profile, which ${name} does not accept.`, pages: first(profiled.map((i) => i.page)), fix: 'Build the file as PDF/X-1a (the default for this platform).' });
    }
  }
  const softMasks = report.images.filter((i) => i.hasSoftMask).map((i) => i.page);
  const transparentPages = [...new Set([...report.pages.filter((p) => p.usesTransparency).map((p) => p.number), ...softMasks])];
  if (!fileRules.transparencyAllowed) {
    add(transparentPages.length === 0
      ? { id: 'transparency', group: 'colour', title: 'Transparency', status: 'pass', detail: 'The file contains no transparency.' }
      : { id: 'transparency', group: 'colour', title: 'Transparency', status: 'fail', detail: `Transparency is used on ${onPages(transparentPages)}.`, pages: first(transparentPages), fix: 'Save the picture without a transparent background.' });
  }

  // --- Colour of text and line work --------------------------------------
  const families = new Set(report.pages.flatMap((p) => p.colors));
  const offending: string[] = [...families].filter((f) => f !== 'cmyk' && f !== 'gray' && f !== 'pattern' && f !== 'unknown');
  const strict = Boolean(report.pdfx) || !fileRules.iccProfilesAllowed;
  if (offending.length === 0) {
    add({ id: 'text-colour', group: 'colour', title: 'Text colour', status: 'pass', detail: 'Text and line work use black or CMYK ink values only.' });
  } else {
    const pages = report.pages.filter((p) => p.colors.some((c) => offending.includes(c))).map((p) => p.number);
    const words = [...new Set(offending.map(colourWords))];
    add({ id: 'text-colour', group: 'colour', title: 'Text colour', status: strict ? 'fail' : 'warn', detail: `Text or line work on ${onPages(pages)} uses ${words.join(' and ')}, not plain black or printing inks (CMYK).`, pages: first(pages), fix: 'This usually comes from an SVG drawing. Export the drawing as a PNG picture instead.' });
  }

  // --- File --------------------------------------------------------------
  const wantsX = fileRules.pdfStandards.length > 0;
  if (wantsX) {
    if (report.pdfx) {
      const intent = report.outputIntents[0];
      add({ id: 'pdf-standard', group: 'file', title: 'PDF standard', status: 'pass', detail: `The file is ${report.pdfx}${intent ? `, prepared for ${intent.condition}` : ''}. ${name} lists: ${fileRules.pdfStandards.join(', ')}.` });
    } else {
      add({ id: 'pdf-standard', group: 'file', title: 'PDF standard', status: fileRules.pdfStandardRequired ? 'fail' : 'info', detail: `The file is an ordinary PDF. ${name} prefers ${fileRules.pdfStandards.join(' or ')}${fileRules.pdfStandardRequired ? ' and refuses other files' : ' but accepts an ordinary PDF with embedded fonts'}.`, fix: 'Build with the PDF standard set to automatic.' });
    }
  }
  const mb = input.fileSizeBytes / (1024 * 1024);
  if (fileRules.maxFileMB) {
    add(mb <= fileRules.maxFileMB
      ? { id: 'file-size', group: 'file', title: 'File size', status: 'pass', detail: `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB (limit ${fileRules.maxFileMB} MB).` }
      : { id: 'file-size', group: 'file', title: 'File size', status: 'fail', detail: `The file is ${Math.round(mb)} MB; ${name} accepts up to ${fileRules.maxFileMB} MB.`, fix: 'Reduce very large pictures to 300 dpi at their printed size.' });
  }
  if (report.encrypted) add({ id: 'encrypted', group: 'file', title: 'Password protection', status: 'fail', detail: 'The file is password protected. Printers cannot process protected files.', fix: input.supplied ? 'Ask for a copy without security (in Adobe Acrobat: File, Properties, Security, No Security) and choose that copy.' : undefined });
  const annotations = report.pages.reduce((n, p) => n + p.annotations, 0);
  if (!fileRules.bookmarksAllowed) {
    add(annotations === 0 && !report.hasOutline
      ? { id: 'links', group: 'file', title: 'Links, comments and bookmarks', status: 'pass', detail: 'The file contains none.' }
      : { id: 'links', group: 'file', title: 'Links, comments and bookmarks', status: 'fail', detail: `The file contains ${annotations} link or comment annotations${report.hasOutline ? ' and bookmarks' : ''}, which ${name} asks to be removed.`, fix: 'Build the print file (not the reading copy).' });
  }
  for (const note of report.notes) add({ id: 'reader-note', group: 'file', title: 'File structure', status: 'warn', detail: note });

  // A PDF of the publisher's own is made again elsewhere, so the advice says how.
  if (input.supplied) {
    for (const c of checks) {
      const fix = suppliedInteriorFix(c.id, { needInside, needOuter, bleed: format.bleed });
      if (fix && c.status !== 'pass') c.fix = fix;
    }
    const standard = checks.find((c) => c.id === 'pdf-standard');
    if (standard && !report.pdfx) standard.detail += ' The app checks a PDF of your own but does not convert it, so it goes to the printer as it is.';
  }

  // --- Book level ----------------------------------------------------------
  checks.push(...bookChecks(spec, book, format, input.isbnRegister ?? null, { otherPlatforms: input.otherPlatforms }));
  for (const w of input.buildWarnings ?? []) {
    if (w.severity === 'info' && w.code !== 'empty-pages') continue;
    add(remarkCheck(w, 'book', { supplied: Boolean(input.supplied) }));
  }

  const label = `${format.label || format.type} interior for ${name}`;
  return summarise(label.charAt(0).toUpperCase() + label.slice(1), 'interior', spec.platform, format.id, checks, input.now);
}

/** "IngramSpark", "IngramSpark and Draft2Digital", "A, B and C". */
const joinAnd = (xs: string[]): string => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** Where ISBNs come from, for the advice on a missing one. */
const OWN_ISBN = 'Choose one of your ISBNs under Publish, ISBNs. In Australia ISBNs are bought from Thorpe-Bowker (MyIdentifiers).';
const OWN_ISBN_INSTEAD = 'To use your own, choose one of your ISBNs under Publish, ISBNs. In Australia ISBNs are bought from Thorpe-Bowker (MyIdentifiers).';

/**
 * The ISBN check of a format that has none, in the words of each platform:
 * a Kindle ebook needs none, KDP and Draft2Digital offer a free ISBN that
 * works only with them, and IngramSpark takes only an ISBN of your own.
 */
function missingIsbn(spec: PlatformSpec, format: BookFormat): Check {
  const base = { id: 'isbn', group: 'book' as const, title: 'ISBN' };
  if (spec.platform === 'kdp' && format.type === 'ebook') {
    return { ...base, status: 'info', detail: 'No ISBN. A Kindle ebook does not need one. Nothing to do.' };
  }
  if (spec.platform === 'kdp') {
    return { ...base, status: 'warn', detail: 'No ISBN. You can take a free one from KDP when you upload (it works only at Amazon) or use your own.', fix: OWN_ISBN_INSTEAD };
  }
  if (spec.platform === 'draft2digital') {
    return { ...base, status: 'warn', detail: 'No ISBN. You can take a free one from Draft2Digital when you upload (it works only through Draft2Digital) or use your own.', fix: OWN_ISBN_INSTEAD };
  }
  return { ...base, status: 'fail', detail: `No ISBN. ${spec.displayName} needs your own ISBN before you can upload.`, fix: OWN_ISBN };
}

/**
 * The ids of the checks bookChecks makes. A screen that runs bookChecks again
 * on the book as it is now (Ready? on Publish) leaves these out of the saved
 * report of the last build, so a detail put right since drops off; every
 * other check of that report, the remarks made while building among them,
 * is kept.
 */
export const BOOK_CHECK_IDS: ReadonlySet<string> = new Set(['isbn', 'isbn-reuse', 'language', 'right-to-left', 'right-to-left-ink', 'title', 'author']);

/** Checks that concern the book rather than the file: ISBN, language, title and author. */
export function bookChecks(spec: PlatformSpec, book: Book, format: BookFormat, register: IsbnRegister | null, opts: { otherPlatforms?: PlatformSpec[] } = {}): Check[] {
  const out: Check[] = [];
  const name = spec.displayName;
  if (!format.isbn) {
    out.push(missingIsbn(spec, format));
  } else {
    const v = validateIsbn(format.isbn);
    out.push(v.valid
      ? { id: 'isbn', group: 'book', title: 'ISBN', status: 'pass', detail: `${v.isbn13} has a correct check digit.` }
      : { id: 'isbn', group: 'book', title: 'ISBN', status: 'fail', detail: `The ISBN "${format.isbn}" is not valid. ${v.problem}`, fix: 'Correct it under Book, Formats, or choose one of your ISBNs under Publish, ISBNs.' });
  }
  const problems = checkBookIsbns(register ?? { schema: 1, prefixes: [], records: [] }, {
    id: book.id, title: book.title,
    formats: book.formats.map((f) => ({ id: f.id, label: f.label, isbn: f.isbn, enabled: f.enabled })),
  }).filter((p) => /same ISBN|belongs|assigned/i.test(p.message));
  for (const p of problems) out.push({ id: 'isbn-reuse', group: 'book', title: 'ISBN used twice', status: p.severity === 'fail' ? 'fail' : 'warn', detail: p.message, fix: 'Each format (ebook, paperback, hardcover) needs its own ISBN. Choose another one under Publish, ISBNs.' });
  const lang = languageProblem(spec, format.type, book.language);
  if (lang) {
    // Name the platforms that do take this kind of book in this language, so the advice can be followed.
    const takers = (opts.otherPlatforms ?? [])
      .filter((s) => s.platform !== spec.platform && (format.type === 'ebook' ? Boolean(s.ebook) : Boolean(s.print?.formats[format.type])) && !languageProblem(s, format.type, book.language))
      .map((s) => s.displayName);
    const fix = takers.length
      ? `Untick ${name} for this format under Book, Formats, and sell it through ${joinAnd(takers)}.`
      : `Untick ${name} for this format under Book, Formats. ${opts.otherPlatforms ? `No other platform in the app takes ${TYPE_PLURAL[format.type]} in ${languageInWords(book.language)}.` : 'Sell it through a platform that accepts the language.'}`;
    out.push({ id: 'language', group: 'book', title: 'Language', status: 'fail', detail: lang, fix });
  } else {
    out.push({ id: 'language', group: 'book', title: 'Language', status: 'pass', detail: `${name} accepts ${TYPE_PLURAL[format.type]} in ${languageInWords(book.language)}.` });
  }
  // A refused language already fails above; the direction matters only for a book the platform takes.
  if (!lang && format.type !== 'ebook' && readingDirection(book.language) === 'rtl') out.push(...rightToLeftChecks(spec, format));
  if (!book.title.trim()) out.push({ id: 'title', group: 'book', title: 'Title', status: 'fail', detail: 'The book has no title.', fix: 'Type the title under Book, Details.' });
  else if (isRestoredCopyTitle(book.title)) {
    // A copy restored from a backup says so in its title; the book would be printed and listed with it.
    const clean = titleWithoutRestoredCopy(book.title);
    out.push({
      id: 'title', group: 'book', title: 'Title', status: 'fail',
      detail: `The title is "${book.title}". It says this book is a copy restored from a backup, and the title page, the cover and the listing would print it that way.`,
      fix: clean ? `Change the title to "${clean}" (or the title you want) under Book, Details, and build the files again.` : 'Type the title under Book, Details, and build the files again.',
    });
  }
  if (!book.contributors.some((c) => c.name.trim())) out.push({ id: 'author', group: 'book', title: 'Author', status: 'fail', detail: 'The book has no author name.', fix: "Type the author's name under Book, Details, People." });
  return out;
}


const INK_NAME: Record<BookFormat['ink'], string> = { bw: 'black and white', 'standard-color': 'standard colour', 'premium-color': 'premium colour' };

/**
 * What the platform prints for books read from right to left, from the
 * "rightToLeft" section of its spec file: the formats (KDP prints no
 * right-to-left hardcovers) and the inks (no standard colour at KDP).
 */
function rightToLeftChecks(spec: PlatformSpec, format: BookFormat): Check[] {
  const name = spec.displayName;
  const type = format.type as 'paperback' | 'hardcover';
  const rules = rightToLeftRules(spec);
  if (!rules) {
    return [{ id: 'right-to-left', group: 'book', title: 'Right-to-left book', status: 'warn', detail: `The app's rules for ${name} (Settings, Platform rules) say nothing about books read from right to left.`, fix: `Ask ${name} how it wants the cover and the pages of a right-to-left book before you upload.` }];
  }
  const out: Check[] = [];
  out.push(rules.formats.includes(type)
    ? { id: 'right-to-left', group: 'book', title: 'Right-to-left book', status: 'pass', detail: `${name} prints ${type}s that read from right to left.` }
    : { id: 'right-to-left', group: 'book', title: 'Right-to-left book', status: 'warn', detail: `${name} does not print ${type}s that read from right to left.`, fix: `Publish this ${type} through a platform that does, or offer only the ${rules.formats.join(' and ') || 'ebook'} at ${name}.` });
  if (rules.inks && !rules.inks.includes(format.ink)) {
    out.push({ id: 'right-to-left-ink', group: 'book', title: 'Ink for a right-to-left book', status: 'warn', detail: `${name} does not offer ${INK_NAME[format.ink]} for books that read from right to left.`, fix: `Choose ${rules.inks.map((i) => INK_NAME[i]).join(' or ')} for this format under Book, Formats.` });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Manuscript                                                          */
/* ------------------------------------------------------------------ */

export interface ManuscriptDoc {
  nodeId: string;
  title: string;
  text: string;
}

/** Editorial loose ends that should be settled before any file is uploaded. */
export function manuscriptChecks(docs: ManuscriptDoc[], book: Book): Check[] {
  const out: Check[] = [];
  let changes = 0;
  let comments = 0;
  let firstChangeDoc: ManuscriptDoc | undefined;
  const placeholders: { doc: ManuscriptDoc; word: string }[] = [];
  let dashes = 0;
  let firstDashDoc: ManuscriptDoc | undefined;
  for (const doc of docs) {
    const c = countCritic(doc.text);
    if ((c.changes || c.comments) && !firstChangeDoc) firstChangeDoc = doc;
    changes += c.changes;
    comments += c.comments;
    const masked = maskMarkdown(doc.text, { hideDeletions: true });
    const m = /\b(TK|TKTK|TODO|FIXME|XXX)\b|lorem ipsum|\[citation needed\]/.exec(masked);
    if (m) placeholders.push({ doc, word: m[0] });
    if (book.style.dashPolicy.mode !== 'allow') {
      const found = findDashes(doc.text, book.style.dashPolicy.includeTypedHyphens).length;
      if (found && !firstDashDoc) firstDashDoc = doc;
      dashes += found;
    }
  }
  out.push(changes + comments === 0
    ? { id: 'tracked-changes', group: 'text', title: 'Tracked changes and comments', status: 'pass', detail: 'None left open.' }
    : { id: 'tracked-changes', group: 'text', title: 'Tracked changes and comments', status: 'warn', detail: `${changes} tracked change${changes === 1 ? '' : 's'} and ${comments} comment${comments === 1 ? '' : 's'} are still open. Exports use the text as it was before the open changes unless you choose otherwise.`, nodeId: firstChangeDoc?.nodeId, fix: 'On Write, open the Review tab in the side panel and accept or reject each change, or use "Accept all" or "Reject all" there.' });
  if (placeholders.length) {
    out.push({ id: 'placeholders', group: 'text', title: 'Placeholders', status: 'warn', detail: `Placeholder text such as "${placeholders[0].word}" was found in ${placeholders.length === 1 ? `"${placeholders[0].doc.title}"` : `${placeholders.length} documents, first in "${placeholders[0].doc.title}"`}.`, nodeId: placeholders[0].doc.nodeId, fix: 'Search for it and replace it with the final text.' });
  }
  if (book.style.dashPolicy.mode !== 'allow') {
    out.push(dashes === 0
      ? { id: 'dashes', group: 'text', title: 'Dash policy', status: 'pass', detail: 'No long dashes in the manuscript, as your style rules ask.' }
      : { id: 'dashes', group: 'text', title: 'Dash policy', status: book.style.dashPolicy.mode === 'replace' ? 'info' : 'warn', detail: book.style.dashPolicy.mode === 'replace' ? `${dashes} long dash${dashes === 1 ? '' : 'es'} in the manuscript will be replaced on export, following your style rules.` : `${dashes} long dash${dashes === 1 ? '' : 'es'} found; your style rules flag them.`, nodeId: firstDashDoc?.nodeId, fix: book.style.dashPolicy.mode === 'replace' ? `Nothing to do. To see them first, open the Review tab in the side panel on Write and use "Show next" under Typography.` : DASH_FIX });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Ebook                                                               */
/* ------------------------------------------------------------------ */

export interface EpubPreflightInput {
  spec: PlatformSpec;
  book: Book;
  format: BookFormat;
  check: EpubCheckResult;
  fileSizeBytes: number;
  cover?: { info: ImageInfo; sizeBytes: number } | null;
  buildWarnings?: BuildWarning[];
  isbnRegister?: IsbnRegister | null;
  /**
   * The front cover picture the ebook cover was made from, when there is one:
   * a small picture enlarged to the store's size looks blurred on the shop page.
   */
  coverSource?: EbookCoverSource | null;
  /** The other platforms, so that a refused language can name one that takes the book. */
  otherPlatforms?: PlatformSpec[];
  /** Words in the chapters of the ebook (front and back matter left out), when known. */
  bodyWords?: number;
  /** A print format of the book uses an interior PDF of the publisher's own, which the ebook is not made from. */
  printFromOwnPdf?: boolean;
  now?: Date;
}

/** The front cover picture of an ebook cover, and how much it had to be enlarged to fill the cover. */
export interface EbookCoverSource {
  /** File name of the picture, as chosen on the Cover screen. */
  name: string;
  widthPx: number;
  heightPx: number;
  /** The size of the finished ebook cover. */
  coverWidthPx: number;
  coverHeightPx: number;
  /** The picture fills the whole front ("full") or its upper part only ("top"), as on the Cover screen. */
  mode: 'full' | 'top';
}

/** Share of the cover height that a picture in the upper part fills (cover.typ, front-classic). */
const TOP_PICTURE_SHARE = 0.55;

/** The smallest picture that fills the cover without being enlarged, in pixels. */
export function ebookCoverPictureNeeded(s: EbookCoverSource): { widthPx: number; heightPx: number } {
  return { widthPx: s.coverWidthPx, heightPx: Math.round(s.mode === 'top' ? s.coverHeightPx * TOP_PICTURE_SHARE : s.coverHeightPx) };
}

/** How many times the picture is enlarged to fill the cover (1 or less: not enlarged). */
export function ebookCoverEnlargement(s: EbookCoverSource): number {
  if (s.widthPx <= 0 || s.heightPx <= 0) return 1;
  const need = ebookCoverPictureNeeded(s);
  return Math.max(need.widthPx / s.widthPx, need.heightPx / s.heightPx);
}

/**
 * A remark about an ebook cover made from a picture smaller than the cover,
 * or null when the picture is large enough. A picture up to a tenth smaller
 * is fine on a screen; beyond that it looks soft, and much beyond, blurred.
 */
export function ebookCoverSourceProblem(s: EbookCoverSource): { detail: string; fix: string } | null {
  const times = ebookCoverEnlargement(s);
  if (times <= 1.1) return null;
  const by = times < 1.95 ? `by ${Math.round((times - 1) * 100)} %` : `${Math.round(times * 10) / 10} times`;
  // The same picture made larger, in its own proportions, as the Cover screen says it.
  const need = largerPicture(s, times);
  return {
    detail: `The front picture "${s.name}" is ${s.widthPx} x ${s.heightPx} pixels. To fill the ${s.coverWidthPx} x ${s.coverHeightPx} pixel ebook cover it was enlarged ${by}, so it will look ${times < 1.5 ? 'soft' : 'blurred'} on the shop page.`,
    fix: `Use a larger original picture: at least ${pixelText(need)}. Choose it as the front picture on the Cover screen, then build the ebook again.`,
  };
}

export function preflightEpub(input: EpubPreflightInput): PreflightReport {
  const { spec, book, format, check } = input;
  const rules = spec.ebook;
  const name = spec.displayName;
  const checks: Check[] = [];
  const add = (c: Check) => checks.push(c);
  if (!rules) {
    add({ id: 'no-ebook', group: 'ebook', title: 'Ebooks', status: 'fail', detail: `The rules for ${name} have no part about ebooks, so this ebook cannot be checked for ${name}.`, fix: `Open Settings, Platform rules, press Open next to ${name} and correct your copy (or press "Go back to the file that came with the app"). Then build the ebook again.` });
    return summarise(`Ebook for ${name}`, 'ebook', spec.platform, format.id, checks, input.now);
  }
  if (!check.ran) {
    add({ id: 'epubcheck', group: 'ebook', title: 'EPUBCheck', status: rules.epubCheckRequired ? 'fail' : 'warn', detail: check.problem ?? 'EPUBCheck could not be run.', fix: check.todo ?? 'Press Rebuild on the ebook row to try again.' });
  } else if (check.passed) {
    add({ id: 'epubcheck', group: 'ebook', title: 'EPUBCheck', status: check.warnings ? 'warn' : 'pass', detail: `${check.checker || 'EPUBCheck'}: no errors${check.warnings ? `, ${check.warnings} warning${check.warnings === 1 ? '' : 's'}` : ' and no warnings'}.` });
  } else {
    add({ id: 'epubcheck', group: 'ebook', title: 'EPUBCheck', status: 'fail', detail: `${check.errors} error${check.errors === 1 ? '' : 's'} found. ${name} ${rules.epubCheckRequired ? 'refuses' : 'may refuse'} files that do not pass.`, fix: 'Open the list of issues below; each one links to the place in the manuscript.' });
  }
  if (!rules.acceptedFormats.includes('epub')) {
    add({ id: 'format', group: 'ebook', title: 'File type', status: 'fail', detail: `${name} does not list EPUB among its accepted files (${rules.acceptedFormats.join(', ')}).` });
  }
  const mb = input.fileSizeBytes / (1024 * 1024);
  if (rules.maxFileMB) {
    add(mb <= rules.maxFileMB
      ? { id: 'file-size', group: 'file', title: 'File size', status: 'pass', detail: `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB (limit ${rules.maxFileMB} MB).` }
      : { id: 'file-size', group: 'file', title: 'File size', status: 'fail', detail: `The EPUB is ${Math.round(mb)} MB; ${name} accepts up to ${rules.maxFileMB} MB.`, fix: 'Reduce the size of the pictures.' });
  }
  const cover = input.cover;
  const c = rules.cover;
  if (!cover) {
    add({ id: 'cover', group: 'cover', title: 'Cover picture', status: 'warn', detail: `No ebook cover was found. ${name} asks for a separate cover of ${c.idealWidthPx} x ${c.idealHeightPx} pixels.`, fix: 'Design the cover on the Cover screen, then build the ebook again: the ebook cover is made with it.' });
  } else {
    const { width, height, format: type, color } = cover.info;
    const problems: string[] = [];
    let status: CheckStatus = 'pass';
    if (c.minWidthPx && c.minHeightPx && (width < c.minWidthPx || height < c.minHeightPx)) {
      problems.push(`it is smaller than the minimum of ${c.minWidthPx} x ${c.minHeightPx} pixels`);
      status = 'fail';
    }
    if (c.maxSidePx && Math.max(width, height) > c.maxSidePx) {
      problems.push(`its longest side exceeds ${c.maxSidePx} pixels`);
      status = 'fail';
    }
    const ext = type === 'jpeg' ? 'jpg' : type;
    if (!c.formats.includes(ext)) {
      problems.push(`it is a ${ext.toUpperCase()} file; accepted: ${c.formats.join(', ').toUpperCase()}`);
      status = 'fail';
    }
    if (color === 'cmyk') {
      problems.push('it is a CMYK picture; ebook covers must be RGB');
      status = 'fail';
    }
    if (c.maxFileMB && cover.sizeBytes / (1024 * 1024) > c.maxFileMB) {
      problems.push(`it is larger than ${c.maxFileMB} MB`);
      status = 'fail';
    }
    const wantRatio = c.idealHeightPx / c.idealWidthPx;
    if (status === 'pass' && (Math.abs(height / width - wantRatio) > 0.02 || width < c.idealWidthPx)) {
      problems.push(`the recommended size is ${c.idealWidthPx} x ${c.idealHeightPx} pixels`);
      status = 'warn';
    }
    // The finished picture can have the right size and still be a small picture made larger: say so, as the print cover check does.
    const small = input.coverSource ? ebookCoverSourceProblem(input.coverSource) : null;
    if (status === 'pass' && small) {
      add({ id: 'cover', group: 'cover', title: 'Cover picture', status: 'warn', detail: small.detail, fix: small.fix });
    } else {
      add({ id: 'cover', group: 'cover', title: 'Cover picture', status, detail: problems.length ? `The cover is ${width} x ${height} pixels: ${problems.join('; ')}.` : `${width} x ${height} pixels, as ${name} recommends.`, fix: problems.length ? 'Build the ebook again: the ebook cover is made again from the Cover screen design. If this stays, look at the front picture on the Cover screen.' : undefined });
    }
  }
  // An ebook with nothing to read after its opening pages cannot be sold: the stores refuse books with little or no content.
  if (input.bodyWords !== undefined) {
    add(input.bodyWords > 0
      ? { id: 'ebook-text', group: 'ebook', title: 'Text of the book', status: 'pass', detail: `The chapters hold ${input.bodyWords.toLocaleString('en-AU')} word${input.bodyWords === 1 ? '' : 's'}.` }
      : {
          id: 'ebook-text', group: 'ebook', title: 'Text of the book', status: 'fail',
          detail: `The ebook has no text after its opening pages: the chapters are empty. ${name} refuses books with little or no content.${input.printFromOwnPdf ? ' The ebook is made from the manuscript on the Write screen, not from your own PDF of the inside pages.' : ''}`,
          fix: input.printFromOwnPdf
            ? 'Bring the text into the manuscript: on the Write screen, choose "Add to manuscript", then "Add chapters from a file..." with your Word file or PDF. Or untick the ebook under Book, Formats if you sell only the printed book.'
            : 'Write or bring in the text of the book on the Write screen, then build the ebook again.',
        });
  }
  checks.push(...bookChecks(spec, book, format, input.isbnRegister ?? null, { otherPlatforms: input.otherPlatforms }));
  for (const w of input.buildWarnings ?? []) {
    if ((w.severity === 'info' && w.code !== 'empty-pages') || w.code === 'no-cover' || w.code === 'epubcheck-missing' || w.code === 'ebook-cover-small') continue;
    add(remarkCheck(w, 'book'));
  }
  return summarise(`Ebook for ${name}`, 'ebook', spec.platform, format.id, checks, input.now);
}

/* ------------------------------------------------------------------ */
/* Print cover                                                         */
/* ------------------------------------------------------------------ */

export interface CoverPreflightInput {
  report: PdfReport;
  spec: PlatformSpec;
  book: Book;
  format: BookFormat;
  geometry: CoverGeometry;
  fileSizeBytes: number;
  /** Page count of the newest interior built for this edition and platform, when known. */
  interiorPages?: number | null;
  /** Where the barcode was drawn (inches from the top left of the file), or null when the file has none. */
  barcodeBox?: Rect | null;
  barcodeMagnification?: number | null;
  /** Highest total ink in converted pictures (2.4 = 240 %). */
  maxInkConverted?: number | null;
  buildWarnings?: BuildWarning[];
  isbnRegister?: IsbnRegister | null;
  /** The file is a finished cover PDF of the publisher's own (from a designer), not made by the cover builder. */
  supplied?: SuppliedFile | null;
  /** The other platforms, so that a refused language can name one that takes the book. */
  otherPlatforms?: PlatformSpec[];
  now?: Date;
}

/**
 * The size check of a finished cover PDF from a designer, in words the
 * publisher can pass on: what the file measures, what the printer needs for
 * this page count and paper, and what is wrong (usually the spine).
 */
function suppliedCoverSize(wIn: number, hIn: number, g: CoverGeometry, format: BookFormat, name: string): Check {
  // A designer's file is often measured in millimetres: half a millimetre either way is accepted.
  const tol = 0.02;
  const r3 = (v: number): number => Math.round(v * 1000) / 1000;
  const paper = format.ink === 'bw' ? format.paper : 'white';
  const what = g.kind === 'paperback' ? 'cover' : g.kind === 'case-laminate' ? 'case cover' : 'dust jacket';
  const forPages = `For ${g.pages} pages on ${paper} paper`;
  const parts = g.kind === 'paperback'
    ? `two covers of ${sizeIn(g.trimWidthIn, g.trimHeightIn)}, a spine of ${g.spineWidthIn} in and ${g.bleedIn} in bleed on every side`
    : g.kind === 'case-laminate'
      ? `two boards, a spine of ${g.spineWidthIn} in, the hinges and ${g.bleedIn} in on every side to wrap around the boards`
      : `two covers, a spine of ${g.spineWidthIn} in, two flaps and ${g.bleedIn} in bleed on every side`;
  const has = sizeIn(wIn, hIn);
  const want = sizeIn(g.widthIn, g.heightIn);
  const base = { id: 'cover-size', group: 'cover' as const, title: 'Cover size' };
  const dw = wIn - g.widthIn;
  const dh = hIn - g.heightIn;
  if (Math.abs(dw) <= tol && Math.abs(dh) <= tol) {
    return { ...base, status: 'pass', detail: `This PDF is ${has}, the size the ${what} needs for ${g.pages} pages on ${paper} paper: ${parts}.` };
  }
  if (g.onSheet && Math.abs(wIn - g.art.w) <= tol && Math.abs(hIn - g.art.h) <= tol) {
    return { ...base, status: 'fail', detail: `This PDF is ${has}: the ${what} with its bleed, but without the ${name} template sheet around it. ${name} asks for the whole sheet, ${want}, with the ${what} in the middle.`, fix: `Ask your designer to place the ${what} on the ${name} template for ${g.pages} pages and export the whole sheet.` };
  }
  const coverW = g.onSheet ? g.art.w : g.widthIn;
  const coverH = g.onSheet ? g.art.h : g.heightIn;
  if (g.bleedIn > 0 && Math.abs(wIn - (coverW - 2 * g.bleedIn)) <= tol && Math.abs(hIn - (coverH - 2 * g.bleedIn)) <= tol) {
    return { ...base, status: 'fail', detail: `This PDF is ${has}: it has no ${g.kind === 'case-laminate' ? 'wrap' : 'bleed'}. ${forPages} the ${what} must be ${want}, reaching ${g.bleedIn} in past every edge.`, fix: `Ask your designer for the file with ${g.bleedIn} in ${g.kind === 'case-laminate' ? 'wrap' : 'bleed'} on every side, for ${g.pages} pages.` };
  }
  if (Math.abs(dh) <= tol && Math.abs(dw) < 1) {
    return { ...base, status: 'fail', detail: `This PDF is ${has}. ${forPages} the ${what} must be ${want}: the spine is ${r3(Math.abs(dw))} in too ${dw < 0 ? 'narrow' : 'wide'}.`, fix: `Ask your designer for a new file for ${g.pages} pages.` };
  }
  return { ...base, status: 'fail', detail: `This PDF is ${has}. ${forPages} the ${what} must be ${want}: ${parts}.`, fix: `Ask your designer for a new file in this size: ${g.pages} pages, trim size ${sizeIn(g.trimWidthIn, g.trimHeightIn)}.` };
}

/** What to do about a failed check of a cover PDF of the publisher's own, by check id. */
const SUPPLIED_COVER_FIX: Record<string, string> = {
  'cover-pages': 'Ask your designer for the cover as one page: back cover, spine and front cover side by side.',
  'fonts-embedded': 'Ask your designer to embed all fonts (exporting as PDF/X-1a does this), or to turn the text into outlines.',
  'picture-dpi': 'Ask your designer for sharper pictures: 300 dpi at the printed size.',
  'cover-colour': 'Ask your designer to export the cover as PDF/X-1a:2001, which turns every colour into CMYK. The app does not change the colours of a cover PDF of your own.',
  transparency: 'Ask your designer to flatten transparency (exporting as PDF/X-1a does this).',
  'pdf-standard': 'Ask your designer to export the cover as PDF/X-1a:2001.',
  'file-size': 'Ask your designer for a smaller file, with pictures at 300 dpi at their printed size.',
  encrypted: 'Ask your designer for a copy without security (in Adobe Acrobat: File, Properties, Security, No Security) and choose that copy.',
};

export function preflightCover(input: CoverPreflightInput): PreflightReport {
  const { report, spec, book, format, geometry: g } = input;
  const rules = spec.print!.formats[format.type as 'paperback' | 'hardcover']!.cover;
  const name = spec.displayName;
  const checks: Check[] = [];
  const add = (c: Check) => checks.push(c);
  const page = report.pages[0];

  const supplied = input.supplied ?? null;
  if (supplied) {
    add({ id: 'own-file', group: 'file', title: 'Your own PDF', status: 'info', detail: `The cover is your own PDF "${supplied.name}", not made by the cover builder. ${supplied.changes?.length ? supplied.changes.join(' ') : `The copy for ${name} is the file exactly as it is.`}` });
  }

  // --- Size and spine ----------------------------------------------------
  if (report.pageCount !== 1 || !page) {
    add({ id: 'cover-pages', group: 'cover', title: 'One page', status: 'fail', detail: `A cover file must have exactly one page; this one has ${report.pageCount}.` });
    if (supplied && page) add(suppliedCoverSize(page.width / 72, page.height / 72, g, format, name));
  } else if (supplied) {
    add(suppliedCoverSize(page.width / 72, page.height / 72, g, format, name));
  } else {
    const okW = Math.abs(page.width / 72 - g.widthIn) < 0.011;
    const okH = Math.abs(page.height / 72 - g.heightIn) < 0.011;
    add(okW && okH
      ? { id: 'cover-size', group: 'cover', title: 'Cover size', status: 'pass', detail: `${g.widthIn} x ${g.heightIn} in: two covers of ${g.trimWidthIn} x ${g.trimHeightIn} in, a spine of ${g.spineWidthIn} in${g.kind === 'paperback' ? ` and ${g.bleedIn} in bleed on every side` : g.kind === 'case-laminate' ? ` and ${g.bleedIn} in wrap on every side` : ', flaps and bleed'}.` }
      : { id: 'cover-size', group: 'cover', title: 'Cover size', status: 'fail', detail: `The file is ${fmtIn(page.width / 72)} x ${fmtIn(page.height / 72)}, but ${g.pages} pages need ${g.widthIn} x ${g.heightIn} in.`, fix: 'Build the cover again.' });
  }
  if (supplied && (!input.interiorPages || input.interiorPages === g.pages)) {
    add({ id: 'cover-spine', group: 'cover', title: 'Spine width for this page count', status: 'info', detail: `${g.spineWidthIn} in for ${g.pages} pages (${g.spineBasis}).` });
  } else if (input.interiorPages && input.interiorPages !== g.pages) {
    add({ id: 'cover-spine', group: 'cover', title: 'Spine and page count', status: 'fail', detail: `The cover was built for ${g.pages} pages, but the newest inside pages have ${input.interiorPages}. The spine width no longer matches.`, fix: spec.print!.formats[format.type as 'paperback' | 'hardcover']!.spine.mode === 'template' ? `Make a new ${name} cover template for ${input.interiorPages} pages, type its spine width for this format under Book, Formats, and build the cover again.` : 'Build the cover again.' });
  } else {
    add({ id: 'cover-spine', group: 'cover', title: 'Spine width', status: 'pass', detail: `${g.spineWidthIn} in for ${g.pages} pages (${g.spineBasis}).` });
  }
  if (!g.spineTextAllowed && g.spineTextReason) add({ id: 'spine-text', group: 'cover', title: 'Spine text', status: 'info', detail: `No text on the spine. ${g.spineTextReason}` });
  // A logo that was left off for lack of room is worth a note: the cover is still fine to upload.
  for (const w of input.buildWarnings ?? []) {
    if (w.code === 'spine-logo' || w.code === 'back-logo') add({ id: w.code, group: 'cover', title: w.code === 'spine-logo' ? 'Publisher logo on the spine' : 'Publisher logo on the back cover', status: 'info', detail: w.message });
    if (w.code === 'spine-text-part') add({ id: w.code, group: 'cover', title: 'Spine text', status: 'info', detail: w.message });
  }

  // --- Barcode -------------------------------------------------------------
  if (supplied) {
    // A barcode in a designer's file is part of the artwork; the app cannot read it, so it says where it belongs.
    const box = `${rules.barcode.widthIn} x ${rules.barcode.heightIn} in`;
    add(rules.barcode.required
      ? { id: 'barcode', group: 'cover', title: 'Barcode', status: 'warn', detail: `${name} needs the ISBN barcode on the back cover. The app cannot read a barcode inside a PDF of your own.`, fix: `Look at the preview: the barcode must be on the back cover, inside the green dashes, at least ${box}, in black on white. If it is missing, ask your designer to add the barcode for ISBN ${format.isbn || '(the ISBN of this format)'}.` }
      : { id: 'barcode', group: 'cover', title: 'Barcode', status: 'info', detail: rules.barcode.platformAdds ? `If this PDF has no barcode, ${name} prints its own in the orange box on the back cover (${box}): nothing important may be there. If it has one, tick "the cover has a barcode" when you upload.` : 'The app cannot read a barcode inside a PDF of your own: check it on the preview.' });
  } else if (input.barcodeBox) {
    const inside = rectInside(input.barcodeBox, g.safe.back, 0.002);
    const mag = input.barcodeMagnification ?? 1;
    if (!inside) add({ id: 'barcode', group: 'cover', title: 'Barcode', status: 'fail', detail: 'The barcode reaches outside the safe area of the back cover.', fix: 'Build the cover again; if it persists the back cover is too small for a barcode.' });
    else if (mag < 0.8 - 1e-6) add({ id: 'barcode', group: 'cover', title: 'Barcode', status: 'fail', detail: `The barcode is printed at ${Math.round(mag * 100)} %, below the 80 % that scanners need.` });
    else add({ id: 'barcode', group: 'cover', title: 'Barcode', status: 'pass', detail: `ISBN barcode at ${Math.round(mag * 100)} % size in pure black on white, inside the safe area of the back cover.` });
  } else if (rules.barcode.required) {
    add({ id: 'barcode', group: 'cover', title: 'Barcode', status: 'fail', detail: `${name} needs a barcode on the back cover and this file has none.`, fix: format.isbn ? 'Choose "Draw the barcode" under Barcode on the Cover screen, then build the cover again.' : 'Choose an ISBN for this format under Publish, ISBNs, then build the cover again: the barcode is drawn from it.' });
  } else {
    add({ id: 'barcode', group: 'cover', title: 'Barcode', status: 'info', detail: rules.barcode.platformAdds ? `The file has no barcode; ${name} prints its own in the reserved area (${rules.barcode.widthIn} x ${rules.barcode.heightIn} in). Leave the "cover has a barcode" box unticked when uploading.` : 'The file has no barcode.' });
  }

  // --- Fonts, pictures, colour -----------------------------------------------
  const notEmbedded = report.fonts.filter((f) => !f.embedded);
  add(notEmbedded.length === 0
    ? { id: 'fonts-embedded', group: 'fonts', title: 'Fonts embedded', status: 'pass', detail: fontsEmbeddedText(report.fonts.length) }
    : { id: 'fonts-embedded', group: 'fonts', title: 'Fonts embedded', status: 'fail', detail: `Not embedded: ${notEmbedded.map((f) => f.name).join(', ')}.` });
  // The smallest type on the cover, measured in the file, against the platform's minimum (the spine text of a thin book is the usual culprit).
  const smallestType = page?.minFontPt ?? null;
  if (rules.minFontSizePt && smallestType !== null) {
    add(smallestType + 0.05 >= rules.minFontSizePt
      ? { id: 'font-size', group: 'fonts', title: 'Smallest type', status: 'pass', detail: `The smallest type on the cover is ${smallestType} pt; ${name} asks for at least ${rules.minFontSizePt} pt.` }
      : {
          id: 'font-size', group: 'fonts', title: 'Smallest type', status: 'warn',
          detail: `Type as small as ${smallestType} pt is on the cover; ${name} asks for at least ${rules.minFontSizePt} pt. On a thin book this is usually the text on the spine.`,
          fix: supplied
            ? `Ask your designer to set all text on the cover at ${rules.minFontSizePt} pt or larger, or to leave the spine blank if the book is too thin for that.`
            : 'Build the cover again: the app leaves off spine text that would be too small. If this stays, shorten the text on the back cover on the Cover screen.',
        });
  }
  const low = report.images.filter((i) => i.dpi + 1 < rules.minImageDpi);
  // The size to ask for comes from the exact dots per inch (the reported figure is rounded), as on the Cover screen.
  const exactDpi = (i: (typeof report.images)[number]): number => (i.widthPt > 0 && i.heightPt > 0 ? Math.min(i.widthPx / (i.widthPt / 72), i.heightPx / (i.heightPt / 72)) : Math.max(1, i.dpi));
  if (report.images.length) {
    add(low.length === 0
      ? { id: 'picture-dpi', group: 'pictures', title: 'Picture size', status: 'pass', detail: `Cover pictures print at ${Math.min(...report.images.map((i) => Math.round(i.dpi)))} dpi or more (${name} asks for ${rules.minImageDpi}).` }
      : { id: 'picture-dpi', group: 'pictures', title: 'Picture size', status: low.some((i) => i.dpi < rules.minImageDpi * 0.67) ? 'fail' : 'warn', detail: low.map((i) => `A picture of ${pixelText(i)} prints at ${Math.round(i.dpi)} dpi`).join('; ') + `. ${name} asks for ${rules.minImageDpi} dpi.`, fix: `Use a larger original picture: ${low.map((i) => `at least ${pixelText(pictureForDpi(i, exactDpi(i), rules.minImageDpi))} instead of ${pixelText(i).replace(/ pixels$/, '')}`).join('; ')}. Choose it on the Cover screen, then build the cover again.` });
  }
  const cmykOnly = rules.colorSpace === 'cmyk' || Boolean(report.pdfx);
  const badImages = report.images.filter((i) => !['gray', 'cmyk'].includes(i.color));
  const families: string[] = [...new Set(report.pages.flatMap((p) => p.colors))].filter((f) => f !== 'cmyk' && f !== 'gray' && f !== 'pattern' && f !== 'unknown');
  if (cmykOnly) {
    add(badImages.length === 0 && families.length === 0
      ? { id: 'cover-colour', group: 'colour', title: 'Colour format', status: 'pass', detail: 'Everything on the cover is CMYK or black, with no colour profiles attached.' }
      : { id: 'cover-colour', group: 'colour', title: 'Colour format', status: 'fail', detail: `${name} needs every colour of the cover in printing inks (CMYK). The cover has ${coverColourParts(badImages.map((i) => i.color), families)}.`, fix: 'Build the cover again on the Cover screen: the app turns pictures into CMYK when it builds the cover.' });
  } else {
    add({ id: 'cover-colour', group: 'colour', title: 'Colour format', status: 'pass', detail: supplied ? `${name} accepts RGB and CMYK covers. The colours of this PDF are used as they are.` : `${name} accepts RGB and CMYK covers. Pictures are left in their original colours; type and flat colours are CMYK.` });
  }
  if (supplied && rules.maxInkPercent) {
    add({ id: 'ink-limit', group: 'colour', title: 'Ink coverage', status: 'info', detail: `${name} allows at most ${rules.maxInkPercent} % total ink in dark areas. The app cannot measure this in a PDF of your own; ask your designer to keep to it.` });
  } else if (rules.maxInkPercent && input.maxInkConverted) {
    const pct = Math.round(input.maxInkConverted * 100);
    add(pct <= rules.maxInkPercent + 1
      ? { id: 'ink-limit', group: 'colour', title: 'Ink coverage', status: 'pass', detail: `The heaviest area of the pictures uses ${pct} % total ink (limit ${rules.maxInkPercent} %).` }
      : { id: 'ink-limit', group: 'colour', title: 'Ink coverage', status: 'fail', detail: `A picture reaches ${pct} % total ink; ${name} allows ${rules.maxInkPercent} %.` });
  }
  const transparent = report.pages.some((p) => p.usesTransparency) || report.images.some((i) => i.hasSoftMask);
  add(transparent
    ? { id: 'transparency', group: 'colour', title: 'Transparency', status: 'fail', detail: 'The cover contains transparency, which printers ask to be flattened.', fix: 'Save the picture without a transparent background.' }
    : { id: 'transparency', group: 'colour', title: 'Transparency', status: 'pass', detail: 'The file contains no transparency.' });

  // --- File ---------------------------------------------------------------------
  if (rules.pdfStandards.length) {
    add(report.pdfx
      ? { id: 'pdf-standard', group: 'file', title: 'PDF standard', status: 'pass', detail: `The file is ${report.pdfx}. ${name} lists: ${rules.pdfStandards.join(', ')}.` }
      : { id: 'pdf-standard', group: 'file', title: 'PDF standard', status: 'warn', detail: `The file is an ordinary PDF; ${name} prefers ${rules.pdfStandards.join(' or ')}.${supplied ? ' The app checks a cover PDF of your own but does not convert it, so it goes to the printer as it is.' : ''}` });
  }
  if (report.encrypted) add({ id: 'encrypted', group: 'file', title: 'Password protection', status: 'fail', detail: 'The file is locked with a password or security settings. Printers cannot process locked files.' });
  const mb = input.fileSizeBytes / (1024 * 1024);
  if (rules.maxFileMB) {
    add(mb <= rules.maxFileMB
      ? { id: 'file-size', group: 'file', title: 'File size', status: 'pass', detail: `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB (limit ${rules.maxFileMB} MB).` }
      : { id: 'file-size', group: 'file', title: 'File size', status: 'fail', detail: `The cover is ${Math.round(mb)} MB; ${name} accepts up to ${rules.maxFileMB} MB.` });
  }
  if (page && !page.hasTrimBox) {
    add(supplied
      ? { id: 'trim-box', group: 'file', title: 'Trim marks in the file', status: 'info', detail: 'The PDF does not state where it is trimmed. The printer then trims by the size above.' }
      : { id: 'trim-box', group: 'file', title: 'Trim marks in the file', status: 'warn', detail: 'The cover does not state where it is trimmed.' });
  }
  if (supplied) {
    for (const c of checks) if (c.status !== 'pass' && c.status !== 'info' && SUPPLIED_COVER_FIX[c.id]) c.fix = SUPPLIED_COVER_FIX[c.id];
  }
  checks.push(...bookChecks(spec, book, format, input.isbnRegister ?? null, { otherPlatforms: input.otherPlatforms }).filter((c) => c.id !== 'language' || c.status !== 'pass'));
  for (const w of input.buildWarnings ?? []) {
    if (w.severity === 'info') continue;
    add({ ...remarkCheck(w, 'cover', { supplied: Boolean(supplied) }), nodeId: undefined });
  }
  const kindName = g.kind === 'paperback' ? 'cover' : g.kind === 'case-laminate' ? 'case cover' : 'dust jacket';
  const label = `${format.label || format.type} ${kindName} for ${name}`;
  return summarise(label.charAt(0).toUpperCase() + label.slice(1), 'cover', spec.platform, format.id, checks, input.now);
}

/* ------------------------------------------------------------------ */
/* Text report                                                         */
/* ------------------------------------------------------------------ */

const STATUS_WORD: Record<CheckStatus, string> = { pass: 'OK  ', info: 'NOTE', warn: 'WARN', fail: 'FAIL' };

/**
 * The verdict on a file in one sentence: whether it may be uploaded, and how
 * many things are left to fix or to look at.
 */
export function verdictText(report: Pick<PreflightReport, 'ready' | 'counts'>): string {
  const { fail, warn, pass } = report.counts;
  if (!report.ready) return `Not ready: ${fail} problem${fail === 1 ? '' : 's'} to fix before you upload.`;
  if (warn) return `You can upload this file. ${warn} optional thing${warn === 1 ? '' : 's'} to look at.`;
  return `Ready to upload: all ${pass} checks passed.`;
}

/** The report as plain text, for the exports folder and the command line. */
export function formatPreflight(report: PreflightReport): string {
  const lines: string[] = [];
  lines.push(`Preflight: ${report.target}`);
  lines.push(`Checked ${report.createdAt.slice(0, 16).replace('T', ' ')} UTC`);
  lines.push(verdictText(report));
  lines.push('');
  for (const c of report.checks) {
    lines.push(`[${STATUS_WORD[c.status]}] ${c.title}: ${c.detail}`);
    if (c.fix && (c.status === 'fail' || c.status === 'warn')) lines.push(`       What to do: ${c.fix}`);
  }
  return lines.join('\n') + '\n';
}
