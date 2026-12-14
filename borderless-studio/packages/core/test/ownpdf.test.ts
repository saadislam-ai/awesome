/**
 * The small rules behind PDF files of the publisher's own, on hand made PDFs:
 * reading pages and locks, the blank pages a printer needs, the copy for the
 * printer, the plain words for the changes and the resolution a PDF page is
 * drawn at to become a picture.
 */
import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDocument, PDFHexString, PDFName, rgb } from 'pdf-lib';
import {
  BookSchema, FormatSchema, PDF_UNREADABLE, blankPagesNeeded, describeOwnPdfChanges, ownCoverInUse, ownInteriorInUse, pdfPictureResolution,
  prepareOwnPrintPdf, readPdfPages,
} from '../src/index';

async function pdf(pages: [number, number][], opts: { link?: boolean; outline?: boolean; locked?: boolean } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const [w, h] of pages) doc.addPage([w, h]).drawRectangle({ x: 10, y: 10, width: 20, height: 20, color: rgb(0, 0, 0) });
  if (opts.link) {
    const link = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 30, 30], A: { S: 'URI', URI: PDFHexString.fromText('https://example.com') } }));
    doc.getPage(0).node.set(PDFName.of('Annots'), doc.context.obj([link]));
  }
  if (opts.outline) {
    doc.catalog.set(PDFName.of('Outlines'), doc.context.register(doc.context.obj({ Type: 'Outlines', Count: 0 })));
    doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
  }
  if (opts.locked) {
    const hex = (n: number, seed: number) => PDFHexString.of(Array.from({ length: n }, (_, i) => ((i * 37 + seed) % 256).toString(16).padStart(2, '0')).join(''));
    doc.context.trailerInfo.Encrypt = doc.context.obj({ Filter: 'Standard', V: 1, R: 2, Length: 40, P: -44, O: hex(32, 7), U: hex(32, 11) });
    doc.context.trailerInfo.ID = doc.context.obj([hex(16, 3), hex(16, 3)]);
  }
  return doc.save({ useObjectStreams: false });
}

describe('reading a PDF of the publisher\'s own', () => {
  it('gives the size of every page in inches', async () => {
    const res = await readPdfPages(await pdf([[396, 612], [432, 648]]));
    expect(res.ok).toBe(true);
    expect(res.locked).toBe(false);
    expect(res.pages.map((p) => [p.widthIn, p.heightIn])).toEqual([[5.5, 8.5], [6, 9]]);
  });

  it('says plainly when the file is not a PDF', async () => {
    const res = await readPdfPages(new TextEncoder().encode('This is a text file, not a PDF.'));
    expect(res.ok).toBe(false);
    expect(res.problem).toBe(PDF_UNREADABLE);
  });

  it('notices a PDF locked with a password', async () => {
    const res = await readPdfPages(await pdf([[396, 612]], { locked: true }));
    expect(res.locked).toBe(true);
  });
});

describe('blank pages a printer needs at the end', () => {
  const kdp = { pageMultiple: 2, lastPageBlank: false };
  const ingram = { pageMultiple: 2, lastPageBlank: true };
  it.each([
    [48, false, kdp, 0], [47, false, kdp, 1], [48, false, ingram, 2], [48, true, ingram, 0], [47, false, ingram, 1], [47, true, ingram, 1], [0, false, ingram, 0],
  ])('%i pages, last page blank %s: %o needs %i', (pages, last, rules, add) => {
    expect(blankPagesNeeded(pages, last, rules)).toBe(add);
  });
});

describe('the copy for the printer', () => {
  it('is the same bytes when nothing has to change', async () => {
    const bytes = await pdf([[396, 612], [396, 612]]);
    const res = await prepareOwnPrintPdf(bytes, { addBlankPages: 0, removeLinks: true });
    expect(res.bytes).toBe(bytes);
    expect(describeOwnPdfChanges(res.changes, 'KDP')).toEqual([]);
  });

  it('adds blank pages of the same size and removes links and bookmarks, keeping the pages and the PDF version', async () => {
    const bytes = await pdf([[396, 612], [396, 612], [396, 612]], { link: true, outline: true });
    const res = await prepareOwnPrintPdf(bytes, { addBlankPages: 1, removeLinks: true });
    expect(res.changes).toEqual({ blankPagesAdded: 1, linksRemoved: 1, bookmarksRemoved: true });
    const doc = await PDFDocument.load(res.bytes);
    expect(doc.getPageCount()).toBe(4);
    expect(doc.getPages().map((p) => [p.getWidth(), p.getHeight()])).toEqual([[396, 612], [396, 612], [396, 612], [396, 612]]);
    expect(doc.getPage(0).node.lookup(PDFName.of('Annots'))).toBeUndefined();
    expect(doc.catalog.has(PDFName.of('Outlines'))).toBe(false);
    expect(new TextDecoder().decode(res.bytes.subarray(0, 8))).toBe(new TextDecoder().decode(bytes.subarray(0, 8)));
    expect(describeOwnPdfChanges(res.changes, 'IngramSpark')).toEqual([
      'A blank page was added at the end, as IngramSpark needs.',
      '1 link or comment and the bookmarks were removed, as IngramSpark asks.',
    ]);
  });

  it('keeps links when the printer allows them', async () => {
    const bytes = await pdf([[396, 612]], { link: true });
    const res = await prepareOwnPrintPdf(bytes, { addBlankPages: 1, removeLinks: false });
    const doc = await PDFDocument.load(res.bytes);
    expect(doc.getPage(0).node.lookup(PDFName.of('Annots'))).toBeInstanceOf(PDFArray);
    expect(res.changes.linksRemoved).toBe(0);
  });

  it('puts the pages in reverse order for a printer that asks for it, with a blank page at the end of the book first when the count is odd', async () => {
    const bytes = await pdf([[396, 612], [396, 612], [396, 612]]);
    const before = await PDFDocument.load(bytes);
    const contents = before.getPages().map((p) => p.node.get(PDFName.of('Contents'))!.toString());
    const res = await prepareOwnPrintPdf(bytes, { addBlankPages: 0, removeLinks: false, reverse: true, rightToLeft: true });
    expect(res.changes).toEqual({ blankPagesAdded: 1, linksRemoved: 0, bookmarksRemoved: false, reversed: true });
    const doc = await PDFDocument.load(res.bytes);
    expect(doc.getPageCount()).toBe(4);
    // The blank page is first in the file; the last page of the book (page 3) follows, and page 1 comes last.
    expect(doc.getPage(0).node.get(PDFName.of('Contents'))).toBeUndefined();
    expect(doc.getPages().slice(1).map((p) => p.node.get(PDFName.of('Contents'))!.toString())).toEqual([contents[2], contents[1], contents[0]]);
    expect(describeOwnPdfChanges(res.changes, 'IngramSpark')).toEqual([
      'A blank page was added at the end of the book, as IngramSpark needs.',
      'The pages were put in reverse order, as IngramSpark asks for a book read from right to left: the last page of the book is the first page of the file. Nothing on the pages was changed.',
    ]);
    // An even count needs no extra page.
    const even = await prepareOwnPrintPdf(await pdf([[396, 612], [396, 612]]), { addBlankPages: 0, removeLinks: false, reverse: true });
    expect(even.changes.blankPagesAdded).toBe(0);
    expect((await PDFDocument.load(even.bytes)).getPageCount()).toBe(2);
  });

  it('gives added blank pages the trim box of the side they fall on, in a book read either way', async () => {
    // Pages of 5.5 x 8.5 in with 0.125 in bleed on the outside, top and bottom: the trim box sits against the spine.
    const bleed = 9;
    const make = async (firstSpineLeft: boolean, pages: number) => {
      const doc = await PDFDocument.create();
      for (let i = 0; i < pages; i++) {
        const p = doc.addPage([396 + bleed, 612 + 2 * bleed]);
        const spineLeft = i % 2 === 0 ? firstSpineLeft : !firstSpineLeft;
        p.setTrimBox(spineLeft ? 0 : bleed, bleed, 396, 612);
      }
      return doc.save({ useObjectStreams: false });
    };
    const sides = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPages().map((p) => (p.getTrimBox().x === 0 ? 'spine-left' : 'spine-right'));
    // Left to right: page 1 is a right hand page (spine on its left). After 3 pages, the next one has its spine on the right.
    const ltr = await prepareOwnPrintPdf(await make(true, 3), { addBlankPages: 3, removeLinks: false });
    expect(await sides(ltr.bytes)).toEqual(['spine-left', 'spine-right', 'spine-left', 'spine-right', 'spine-left', 'spine-right']);
    // Right to left: page 1 is a left hand page (spine on its right); the added pages keep alternating from the last one.
    const rtl = await prepareOwnPrintPdf(await make(false, 3), { addBlankPages: 1, removeLinks: false, rightToLeft: true });
    expect(await sides(rtl.bytes)).toEqual(['spine-right', 'spine-left', 'spine-right', 'spine-left']);
  });

  it('says the changes in plain words', () => {
    expect(describeOwnPdfChanges({ blankPagesAdded: 2, linksRemoved: 0, bookmarksRemoved: true }, 'KDP')).toEqual([
      '2 blank pages were added at the end, as KDP needs.',
      'The bookmarks were removed, as KDP asks.',
    ]);
    expect(describeOwnPdfChanges({ blankPagesAdded: 0, linksRemoved: 14, bookmarksRemoved: false }, 'KDP')).toEqual(['14 links or comments were removed, as KDP asks.']);
    expect(describeOwnPdfChanges({ blankPagesAdded: 0, linksRemoved: 1, bookmarksRemoved: false }, 'KDP')).toEqual(['1 link or comment was removed, as KDP asks.']);
  });
});

describe('the resolution a PDF page is drawn at', () => {
  it('covers the printed size at 300 dots per inch at least', () => {
    // A 4 x 6 in page for a front cover of 5.625 x 8.75 in: the height decides.
    expect(pdfPictureResolution({ widthIn: 4, heightIn: 6 }, 'front', { widthIn: 5.625, heightIn: 8.75 })).toBe(437.5);
    // A page already the printed size is drawn at 300.
    expect(pdfPictureResolution({ widthIn: 11.76, heightIn: 8.75 }, 'wrap', { widthIn: 11.76, heightIn: 8.75 })).toBe(300);
    // Without a printed size, 300 dots per inch of the page.
    expect(pdfPictureResolution({ widthIn: 6, heightIn: 9 }, 'front', null)).toBe(300);
  });

  it('makes a logo 1200 pixels on its longest side', () => {
    expect(pdfPictureResolution({ widthIn: 2, heightIn: 1 }, 'logo')).toBe(600);
    expect(pdfPictureResolution({ widthIn: 0.5, heightIn: 0.5 }, 'logo')).toBe(2400);
  });

  it('never makes a picture larger than 12000 pixels on a side', () => {
    const ppi = pdfPictureResolution({ widthIn: 1, heightIn: 1 }, 'front', { widthIn: 60, heightIn: 60 });
    expect(ppi * 1).toBeLessThanOrEqual(12000);
  });
});

describe('book settings', () => {
  const format = { id: 'paperback', type: 'paperback', label: 'Paperback', trim: '5.5x8.5', paper: 'cream', platforms: ['kdp'] };
  it('an edition without the new fields uses the manuscript and the cover builder', () => {
    const f = FormatSchema.parse(format);
    expect(f.ownInterior).toBeUndefined();
    expect(f.ownCovers).toBeUndefined();
    expect(ownInteriorInUse(f)).toBeNull();
    expect(ownCoverInUse(f, 'kdp', 'paperback')).toBeNull();
  });

  it('a PDF that is switched off, or an ebook, is not used', () => {
    const own = { use: false, file: 'own-pdfs/paperback_interior.pdf', name: 'book.pdf', pages: 200, widthIn: 5.5, heightIn: 8.5 };
    expect(ownInteriorInUse(FormatSchema.parse({ ...format, ownInterior: own }))).toBeNull();
    expect(ownInteriorInUse(FormatSchema.parse({ ...format, ownInterior: { ...own, use: true } }))?.pages).toBe(200);
    expect(ownInteriorInUse(FormatSchema.parse({ ...format, type: 'ebook', ownInterior: { ...own, use: true } }))).toBeNull();
    const covers = { 'kdp/paperback': { file: 'own-pdfs/paperback_kdp_cover.pdf' } };
    expect(ownCoverInUse(FormatSchema.parse({ ...format, ownCovers: covers }), 'kdp', 'paperback')?.use).toBe(true);
    expect(ownCoverInUse(FormatSchema.parse({ ...format, ownCovers: covers }), 'ingramspark', 'paperback')).toBeNull();
  });

  it('a whole book without the new fields parses as before', () => {
    const book = BookSchema.parse({ id: 'bk_test', title: 'A Book', formats: [format] });
    expect(JSON.stringify(book)).not.toMatch(/own(Interior|Covers)/);
  });
});
