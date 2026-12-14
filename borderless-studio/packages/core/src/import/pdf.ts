/**
 * Importing a manuscript from a PDF. A PDF keeps letters at positions on a
 * page, not paragraphs and chapters, so the text is rebuilt from where things
 * sit (pdf-text.ts reads, pdf-lines.ts makes lines, pdf-rebuild.ts makes the
 * book). The result has the same shape as every other importer's, plus a
 * report in numbers and notes that say plainly what was found and what needs
 * a look.
 */
import type { ImportedBook } from './model';
import { readPdfText, PdfOpenError, PDF_MESSAGES, STOPPED, type ReadPdfOptions } from './pdf-text';
import { rebuildBook, type PdfImportOptions, type PdfImportReport } from './pdf-rebuild';
import type { WordTest } from './wordlist';

export { configurePdfJs, type PdfJsSetup } from './pdfjs';
export { PdfOpenError, PDF_MESSAGES, type PdfOpenFailure } from './pdf-text';
export type { PdfImportReport } from './pdf-rebuild';

export const PDF_SCAN_MESSAGE = 'This PDF is made of pictures of pages (a scan), so there is no text in it to import. Ask the author for the Word file. If there is none, the pages first have to be turned into text by a text recognition program (called OCR; Adobe Acrobat and most scanner programs have one). Then import the file it makes.';
export const PDF_EMPTY_MESSAGE = 'This PDF has no text in it to import: its pages are empty, or the words are drawn as shapes rather than stored as letters. Ask the author for the Word file.';
export const PDF_CMAP_MESSAGE = 'This PDF stores its East Asian characters in an older way that the app cannot read, so there is no text to import. Ask the author for the Word file.';

export interface PdfImportResult extends ImportedBook {
  /** Numbers for the import screen: what was found, what was left out, what to check. */
  pdf: PdfImportReport;
}

const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-AU')} ${n === 1 ? one : many}`;
/** "5", "5 and 9", "5, 9 and 12", "5, 9, 12 and others". */
const pageList = (pages: number[], max = 8): string => {
  const shown = pages.slice(0, max).map(String);
  if (pages.length > max) return `${shown.join(', ')} and others`;
  return shown.length <= 1 ? shown.join('') : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
};

/**
 * The notes shown on the import screen, in the order a person should read them.
 * `structure` holds the rebuild's own notes (no chapter headings found, the contents
 * page left out); they come before the general note on what a PDF cannot keep.
 */
export function pdfNotes(r: PdfImportReport, structure: string[] = []): string[] {
  const notes: string[] = [];
  notes.push('A PDF stores how each page looks, not where paragraphs and chapters begin, so the app rebuilt them from the layout. Look through each chapter before you rely on it. If the author has the Word file, import that instead: it is always more exact.');
  if (r.ocrLayer) notes.push('This PDF is a scanned book whose text was added by a text recognition program (OCR). The import can only be as good as that recognition: expect wrong letters (such as "rn" for "m", or "1" for "l"), and read the whole text before you publish it.');
  if (r.complexScripts.length) notes.push(`This PDF contains ${r.complexScripts.join(' and ')} text. Writing like this often cannot be read back from a PDF correctly: letters come out in the wrong order, broken apart or with vowel signs in the wrong place, sometimes in every line. Treat what came through as a rough copy and check every line, or better, import the Word file instead.`);
  if (r.unreadableShare > 0.03) notes.push(`About ${Math.max(1, Math.round(r.unreadableShare * 100))}% of the letters in this PDF are stored in a way that cannot be read back, so some words will be wrong or missing. Import the Word file instead if you can.`);
  if (r.missingCMaps) notes.push('Some text in this PDF uses an older way of storing East Asian characters that the app cannot read, so words may be missing. Import the Word file instead if you can.');
  if (r.pagesWithoutText > 0 && r.pagesWithoutText > r.pages * 0.15) notes.push(`${r.pagesWithoutText.toLocaleString('en-AU')} of the ${r.pages.toLocaleString('en-AU')} pages have no text. If they are pictures of pages (scans), their words are missing from this import.`);
  if (r.mostlyPictures) notes.push(`Most pages of this PDF are pictures (${r.picturePages.length} of ${r.pages} pages). Only the words were imported, so the book will need the pictures again from their original files.`);
  else if (r.pictures) notes.push(`${count(r.pictures, 'picture')} on page${r.picturePages.length === 1 ? '' : 's'} ${pageList(r.picturePages)} ${r.pictures === 1 ? 'was' : 'were'} not brought in: pictures inside a PDF are often of lower quality or cut into pieces. Add them from the original picture files. Their captions came through as ordinary lines of text.`);
  if (r.twoColumnPages.length) notes.push(`${count(r.twoColumnPages.length, 'page')} ${r.twoColumnPages.length === 1 ? 'is' : 'are'} set in two columns (from page ${r.twoColumnPages[0]}). The left column was read before the right one: check the order of the text there, and look for footnotes, which are not recognised in two columns.`);
  const left: string[] = [];
  if (r.runningHeadsRemoved) left.push(`${count(r.runningHeadsRemoved, 'line')} repeated at the top or bottom of the pages${r.runningHeadExamples.length ? ` (such as "${r.runningHeadExamples[0].replace(/#/g, '').trim()}")` : ''}`);
  if (r.pageNumbersRemoved) left.push(count(r.pageNumbersRemoved, 'page number'));
  if (left.length) notes.push(`Left out because they belong to the old pages: ${left.join(' and ')}.`);
  if (r.footnotes) notes.push(`${count(r.footnotes, 'footnote')} ${r.footnotes === 1 ? 'was' : 'were'} put back where ${r.footnotes === 1 ? 'it belongs' : 'they belong'} in the text.`);
  if (r.unmatchedFootnotes) notes.push(`${count(r.unmatchedFootnotes, 'footnote')} could not be matched to ${r.unmatchedFootnotes === 1 ? 'its place' : 'their places'} in the text. ${r.unmatchedFootnotes === 1 ? 'It was' : 'They were'} put at the end of the chapter as ordinary text: move ${r.unmatchedFootnotes === 1 ? 'it' : 'them'} by hand.`);
  if (r.hyphenGuesses.length) notes.push(`Words split over two lines were joined again. For these the app had to guess whether the hyphen is part of the word, so check them: ${r.hyphenGuesses.slice(0, 12).join(', ')}${r.hyphenGuesses.length > 12 ? ' and others' : ''}.`);
  if (r.tables) notes.push(`${count(r.tables, 'table')} ${r.tables === 1 ? 'was' : 'were'} rebuilt from the page. Check that every entry sits in the right column.`);
  if (r.tablePages.length) notes.push(`There may be tables on page${r.tablePages.length === 1 ? '' : 's'} ${pageList(r.tablePages)} that could not be rebuilt. They came through as loose lines of text: build them again in the editor.`);
  if (r.verseBlocks) notes.push(`${count(r.verseBlocks, 'passage')} of verse ${r.verseBlocks === 1 ? 'was' : 'were'} kept line by line.`);
  if (r.rotatedFragments) notes.push(`${count(r.rotatedFragments, 'piece')} of text set at an angle (a watermark, or words running up the side of a page) ${r.rotatedFragments === 1 ? 'was' : 'were'} left out.`);
  notes.push(...structure);
  notes.push('Underlining, small capitals and coloured text cannot be read back from a PDF and are lost. Italics and bold are kept.');
  return notes;
}

export interface ImportPdfOptions extends ReadPdfOptions, PdfImportOptions {
  /** Finds a spelling list for the language the PDF says it is in (see bundledWordTest). Used when isWord is not given. */
  wordList?: (language: string) => Promise<WordTest | undefined>;
}

/**
 * Read a manuscript from a PDF. Throws a PdfOpenError, with a message for
 * the person at the screen, when the file cannot be opened or holds no text
 * to import (a scan).
 */
export async function importPdf(bytes: Uint8Array, fileName = '', opts: ImportPdfOptions = {}): Promise<PdfImportResult> {
  try {
    const text = await readPdfText(bytes, opts);
    const isWord = opts.isWord ?? (opts.wordList && text.pages.some((p) => p.frags.length) ? await opts.wordList(text.language) : undefined);
    // Give the screen a moment (about two frames) to show that the pages are read before the rebuild, which runs in one go.
    await new Promise((resolve) => setTimeout(resolve, 32));
    if (opts.signal?.aborted) throw new Error(STOPPED);
    const { book, report } = rebuildBook(text, fileName, { ...opts, isWord });
    if (report.scan && text.missingCMaps) throw new PdfOpenError('unreadable', PDF_CMAP_MESSAGE);
    if (report.scan) throw new PdfOpenError('scan', text.pages.some((p) => p.hasImage) ? PDF_SCAN_MESSAGE : PDF_EMPTY_MESSAGE);
    book.notes = pdfNotes(report, book.notes);
    return { ...book, pdf: report };
  } catch (e) {
    if (e instanceof PdfOpenError || opts.signal?.aborted) throw e;
    // Anything else is a fault the person at the screen cannot act on: say so plainly, and keep the details for a developer.
    throw new PdfOpenError('unreadable', pdfErrorMessage(e), { cause: e });
  }
}

/** The message to show for anything that went wrong while reading a PDF. */
export function pdfErrorMessage(e: unknown): string {
  if (e instanceof PdfOpenError) return e.message;
  return PDF_MESSAGES.unreadable;
}
