/**
 * Importing a manuscript sent as a PDF. The PDFs in fixtures/pdf are small and
 * were made for these tests:
 *   manuscript.pdf  a Word manuscript saved as PDF by LibreOffice (A5, 4 pages): a title page,
 *                   two chapters, the running head "Quill / THE TIDE CLOCK" and page numbers,
 *                   italics, bold, two footnotes, a scene break, a block quotation, and words
 *                   split over two lines with a hyphen (light-house, de-partment, north-west)
 *   locked.pdf      manuscript.pdf locked with a password by qpdf (AES-256)
 *   typeset.pdf     a typeset book from Typst (4.25 x 6.5 in, justified and hyphenated, so
 *                   the PDF marks its own line-end hyphens), chapters "Winter" and "Spring"
 *   scan.pdf        two photographed pages: pictures only, no text (Typst)
 *   pictures.pdf    three pages that are mostly pictures, with a caption line each (Typst)
 *   bangla.pdf      a page of Bangla text (Typst, Noto Serif Bengali)
 *   twocol.pdf      an A4 page in two columns holding 14 numbered paragraphs (Typst)
 *   cjk.pdf         two lines of Japanese in a font that is not embedded and needs the character
 *                   map UniJIS-UCS2-H, as older East Asian software wrote them (written by hand)
 * The damaged file and the file that only pretends to be a PDF are made from
 * these bytes in the tests.
 */
import { afterAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  IMPORT_EXTENSIONS, PDF_CMAP_MESSAGE, PDF_MESSAGES, PDF_SCAN_MESSAGE, PdfOpenError, configurePdfJs, importPdf, pdfErrorMessage, wordTestFromDic, type PdfImportResult,
} from '../src/index';

const fixture = (name: string): Uint8Array => new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', 'pdf', name)));
const dic = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'resources', 'dictionaries', 'en-AU', 'index.dic'), 'utf8');
const isWord = wordTestFromDic(dic, true);

/** The paragraphs of a chapter, without the footnote texts at its end. */
const paragraphs = (text: string): string[] => text.split(/\n{2,}/).map((p) => p.trim()).filter((p) => p && !/^\[\^[^\]]+\]:/.test(p));

/** Run an import that must fail, and hand back its error. */
async function failure(bytes: Uint8Array, name: string): Promise<PdfOpenError> {
  try {
    await importPdf(bytes, name);
  } catch (e) {
    expect(e).toBeInstanceOf(PdfOpenError);
    return e as PdfOpenError;
  }
  throw new Error(`${name} was imported, but it should not have been`);
}

describe('PDF import: a manuscript saved from Word', () => {
  let book: PdfImportResult;
  const progress: [number, number][] = [];

  it('reads the title page and finds the two chapters', async () => {
    book = await importPdf(fixture('manuscript.pdf'), 'manuscript.pdf', { isWord, onProgress: (done, total) => progress.push([done, total]) });
    expect(book.title).toBe('The Tide Clock');
    expect(book.author).toBe('Mara Quill');
    expect(book.items.map((i) => [i.kind, i.title])).toEqual([['chapter', 'Chapter One: The Harbour'], ['chapter', 'Chapter Two: Night Ferry']]);
    expect(book.pdf.chapters).toBe(2);
    expect(book.pdf.pages).toBe(4);
    // Progress is told page by page, ending with the last page.
    expect(progress.map(([d]) => d)).toEqual([1, 2, 3, 4]);
    expect(progress.every(([, t]) => t === 4)).toBe(true);
  });

  it('rebuilds the paragraphs, with a scene break and a block quotation', () => {
    const one = paragraphs(book.items[0].text);
    expect(one.map((p) => p.split(' ').slice(0, 3).join(' '))).toEqual([
      'The harbourmaster kept', 'Ivy arrived on', '"You will want', 'She thanked him', '***', 'The harbourmaster read', '"The clock is', 'Above the ledger',
      '> All vessels', 'She found the',
    ]);
    expect(paragraphs(book.items[1].text)).toHaveLength(5);
    expect(book.pdf.sceneBreaks).toBe(1);
    expect(book.pdf.blockQuotes).toBe(1);
    expect(book.pdf.paragraphs).toBe('indent');
  });

  it('keeps italics and bold', () => {
    const one = book.items[0].text;
    expect(one).toContain('Ivy arrived on the *Amaranth*, a weather-beaten coaster');
    expect(one).toContain('in a neat, *upright* hand');
    expect(one).toContain('the clock was running **fast**, and the sea');
    expect(book.items[1].text).toContain('as they had been all *afternoon*.');
  });

  it('puts the footnotes back where they belong', () => {
    const [one, two] = book.items.map((i) => i.text);
    expect(one).toContain('the folds had worn through.[^n1] The conversation');
    expect(one).toContain('[^n1]: The department was the Office of Coastal Measurements, closed in 1961.');
    expect(two).toContain('on that ferry.[^n2]');
    expect(two).toContain('[^n2]: Ferries on that coast ran until 1974; the last one is now a floating restaurant.');
    expect(book.pdf.footnotes).toBe(2);
    expect(book.pdf.unmatchedFootnotes).toBe(0);
  });

  it('leaves out the running heads and page numbers of the old pages', () => {
    const all = book.items.map((i) => i.text).join('\n\n');
    expect(all).not.toContain('Quill / THE TIDE CLOCK');
    expect(all).not.toMatch(/^\s*\d+\s*$/m);
    expect(book.pdf.runningHeadsRemoved).toBe(3);
    expect(book.pdf.pageNumbersRemoved).toBe(3);
    expect(book.notes).toContain('Left out because they belong to the old pages: 3 lines repeated at the top or bottom of the pages (such as "Quill / THE TIDE CLOCK") and 3 page numbers.');
  });

  it('joins words split over two lines, and keeps the hyphen of real compounds', () => {
    const all = book.items.map((i) => i.text).join('\n\n');
    // Split at the end of a line: light-|house, de-|partment, north-|west.
    expect(all).toContain('the sun went behind the lighthouse.');
    expect(all).toContain('understood why the department had sent her');
    expect(all).toContain('to the northwest corner of the deck');
    expect(all).not.toMatch(/light-house|de-partment|north-west/);
    // Hyphens inside a line are part of the word.
    expect(all).toContain('weather-beaten');
    expect(all).toContain('a half-remembered compass');
    expect(book.pdf.hyphensJoined).toBe(3);
    // "north" and "west" are both words, so the app says it had to guess there.
    expect(book.pdf.hyphenGuesses).toEqual(['northwest']);
    expect(book.notes).toContain('Words split over two lines were joined again. For these the app had to guess whether the hyphen is part of the word, so check them: northwest.');
  });

  it('starts the notes with the plain warning and ends with what a PDF cannot keep', () => {
    expect(book.notes[0]).toMatch(/^A PDF stores how each page looks.*it is always more exact\.$/);
    expect(book.notes[book.notes.length - 1]).toBe('Underlining, small capitals and coloured text cannot be read back from a PDF and are lost. Italics and bold are kept.');
    expect(book.notes).toContain('2 footnotes were put back where they belong in the text.');
  });
});

describe('PDF import: a typeset book', () => {
  it('finds the chapters, joins hyphenated words and keeps hyphens that belong to the word', async () => {
    const book = await importPdf(fixture('typeset.pdf'), 'typeset.pdf', { isWord });
    expect(book.items.map((i) => i.title)).toEqual(['Winter', 'Spring']);
    expect(book.pdf.runningHeadsRemoved).toBe(3);
    const all = book.items.map((i) => i.text).join('\n\n');
    expect(all).not.toContain('Keeper\u2019s Year');
    // Typst marks the hyphens it adds itself (main-|land, determina-|tion), so those are joined
    // and an ordinary hyphen at the end of a line (forty-|three) is kept.
    expect(book.pdf.markedSoftHyphens).toBeGreaterThan(0);
    expect(all).toContain('a self-sufficient girl from the mainland, kept');
    expect(all).toContain('with considerable determination, to teach');
    expect(all).toContain('she counted forty-three vessels');
    for (const w of ['Fifty-one', 'weather-beaten', 'fifty-first', 'north-facing', 'second-hand']) expect(all).toContain(w);
    expect(all).not.toContain('­');
    expect(book.pdf.hyphenGuesses).toEqual([]);
    expect(all).toContain('with a note of *whatever* the radio operator');
    expect(book.pdf.sceneBreaks).toBe(1);
    expect(paragraphs(book.items[0].text)).toHaveLength(3);
    expect(paragraphs(book.items[1].text)).toHaveLength(5);
  });
});

describe('PDF import: files that cannot be imported', () => {
  it('says plainly that a scan has no text, and what to do', async () => {
    const e = await failure(fixture('scan.pdf'), 'scan.pdf');
    expect(e.reason).toBe('scan');
    expect(e.message).toBe(PDF_SCAN_MESSAGE);
    expect(e.message).toContain('Ask the author for the Word file.');
  });

  it('says that a PDF is locked with a password', async () => {
    const e = await failure(fixture('locked.pdf'), 'locked.pdf');
    expect(e.reason).toBe('password');
    expect(e.message).toBe(PDF_MESSAGES.password);
    expect(e.message).toMatch(/^This PDF is locked with a password/);
  });

  it('says that a PDF is damaged when only part of it arrived', async () => {
    const whole = fixture('manuscript.pdf');
    const e = await failure(whole.slice(0, Math.round(whole.length * 0.4)), 'cut-short.pdf');
    expect(e.reason).toBe('damaged');
    expect(e.message).toBe(PDF_MESSAGES.damaged);
  });

  it('says when a file only has a PDF name', async () => {
    const e = await failure(new TextEncoder().encode('Chapter One\n\nThis is a text file with the wrong name.\n'), 'notes.pdf');
    expect(e.reason).toBe('not-a-pdf');
    expect(e.message).toBe(PDF_MESSAGES['not-a-pdf']);
  });

  it('stops when asked to', async () => {
    const stop = new AbortController();
    stop.abort();
    await expect(importPdf(fixture('manuscript.pdf'), 'manuscript.pdf', { signal: stop.signal })).rejects.toThrow('The import was stopped.');
  });

  it('turns any other fault into a plain sentence, keeping the details for a developer', async () => {
    expect(pdfErrorMessage(new PdfOpenError('password', PDF_MESSAGES.password))).toBe(PDF_MESSAGES.password);
    expect(pdfErrorMessage(new TypeError('Cannot read properties of undefined'))).toBe(PDF_MESSAGES.unreadable);
    // A fault inside the rebuild (here, a broken word list) must not reach the screen in technical words.
    const fault = new TypeError('Cannot read properties of undefined');
    const e = await importPdf(fixture('manuscript.pdf'), 'manuscript.pdf', { isWord: () => { throw fault; } }).then(() => null, (x: unknown) => x as PdfOpenError);
    expect(e).toBeInstanceOf(PdfOpenError);
    expect(e!.reason).toBe('unreadable');
    expect(e!.message).toBe('The app could not read the text of this PDF. Ask the author for the Word file, or for the PDF again.');
    expect(e!.cause).toBe(fault);
  });
});

describe('PDF import: PDFs that need a warning', () => {
  it('a PDF that is mostly pictures keeps the words and says the pictures are needed again', async () => {
    const book = await importPdf(fixture('pictures.pdf'), 'pictures.pdf');
    expect(book.pdf.mostlyPictures).toBe(true);
    expect(book.items.map((i) => i.text).join(' ')).toContain('The roses in June.');
    expect(book.notes).toContain('Most pages of this PDF are pictures (3 of 3 pages). Only the words were imported, so the book will need the pictures again from their original files.');
    // One chapter only: the note says how to divide it, before the closing general note.
    expect(book.notes[book.notes.length - 2]).toMatch(/^No chapter headings were found/);
  });

  it('two columns are read left column first, with a note to check the order', async () => {
    const book = await importPdf(fixture('twocol.pdf'), 'twocol.pdf');
    expect(book.pdf.twoColumnPages).toEqual([1]);
    const paras = paragraphs(book.items.map((i) => i.text).join('\n\n')).filter((p) => p.startsWith('Paragraph'));
    expect(paras).toHaveLength(14);
    paras.forEach((p, i) => {
      expect(p.startsWith(`Paragraph ${i + 1} begins here.`)).toBe(true);
      expect(p.endsWith(`Paragraph ${i + 1} ends here.`)).toBe(true);
    });
    expect(book.notes).toContain('1 page is set in two columns (from page 1). The left column was read before the right one: check the order of the text there, and look for footnotes, which are not recognised in two columns.');
  });

  it('Bangla text comes with an honest warning', async () => {
    const book = await importPdf(fixture('bangla.pdf'), 'bangla.pdf');
    expect(book.language).toBe('bn');
    expect(book.pdf.complexScripts).toEqual(['Bangla']);
    expect(book.notes.some((n) => n.startsWith('This PDF contains Bangla text.') && n.includes('check every line'))).toBe(true);
  });
});

describe('PDF import: East Asian text that needs a character map', () => {
  const cMaps = path.resolve(__dirname, '..', '..', '..', 'node_modules', 'pdfjs-dist', 'cmaps');
  afterAll(() => configurePdfJs({ cMap: undefined }));

  it('reads the text with the character maps the app supplies', async () => {
    const asked: string[] = [];
    configurePdfJs({ cMap: async (name) => { asked.push(name); const f = path.join(cMaps, `${name}.bcmap`); return fs.existsSync(f) ? new Uint8Array(fs.readFileSync(f)) : null; } });
    const book = await importPdf(fixture('cjk.pdf'), 'cjk.pdf');
    expect(asked).toContain('UniJIS-UCS2-H');
    expect(book.items[0].text).toContain('\u3053\u3093\u306B\u3061\u306F\u3001\u6D77\u3002');
    expect(book.pdf.missingCMaps).toBe(0);
  });

  it('says so plainly when the character maps are missing', async () => {
    configurePdfJs({ cMap: async () => null });
    const e = await failure(fixture('cjk.pdf'), 'cjk.pdf');
    expect(e.reason).toBe('unreadable');
    expect(e.message).toBe(PDF_CMAP_MESSAGE);
  });
});

describe('PDF import: the word list', () => {
  it('knows the listed words and the common English endings', () => {
    const test = wordTestFromDic('4\nlight/S\nhouse\nbake\nstop\n', true);
    expect(test('Light')).toBe(true);
    expect(test('houses')).toBe(true);
    expect(test('baked')).toBe(true);
    expect(test('stopped')).toBe(true);
    expect(test('lighthouse')).toBe(false);
    expect(wordTestFromDic('1\nmaison\n', false)('maisons')).toBe(false);
  });

  it('PDF is one of the types the import accepts', () => {
    expect(IMPORT_EXTENSIONS).toContain('pdf');
  });
});
