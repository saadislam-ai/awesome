/**
 * Interior checks that say what is really wrong, in words the publisher can
 * act on: text at the page edge is not a bleed problem, a title too long for
 * the running head is named as such, and a book too thin to print says how
 * many pages it has, the least the printer takes and that blank pages are
 * not added to make up the number.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PDFDocument, StandardFonts, cmyk } from 'pdf-lib';
import {
  BookSchema, encodePng, inspectPdf, interiorRules, parsePlatformSpec, preflightInterior, type Book, type Check, type PreflightReport, type RasterImage,
} from '../src/index';

const specsDir = path.resolve(__dirname, '..', '..', '..', 'specs');
const spec = (name: string) => parsePlatformSpec(fs.readFileSync(path.join(specsDir, `${name}.json`), 'utf8')).value!;
const kdp = spec('kdp');
const ingram = spec('ingramspark');

const LONG_TITLE = 'The Extraordinarily Long and Winding History of the Ferrymen, Salt Traders and River Pilots of the Great Delta, Told in Their Own Words Across Three Generations';

function book(overrides: Record<string, unknown> = {}): Book {
  return BookSchema.parse({
    id: 'bk_edges', title: 'Salt Road', contributors: [{ name: 'A. Writer', role: 'author' }], language: 'en-AU',
    formats: [{ id: 'paperback', type: 'paperback', label: 'Paperback', trim: '5.5x8.5', isbn: '9781234567897', platforms: ['kdp', 'ingramspark'] }],
    ...overrides,
  });
}

const find = (r: PreflightReport, id: string): Check => {
  const c = r.checks.find((x) => x.id === id);
  if (!c) throw new Error(`no check "${id}" in: ${r.checks.map((x) => x.id).join(', ')}`);
  return c;
};

/**
 * A plain 5.5 x 8.5 in file of `pages` pages, text 0.75 in from every edge,
 * with a line of text running off the outside edge of page 4 and a picture
 * touching the outside edge of page 6.
 */
async function edgePdf(pages = 30): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const w = 5.5 * 72;
  const h = 8.5 * 72;
  const black = cmyk(0, 0, 0, 1);
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([w, h]);
    page.drawText('Body text, well inside the margins.', { x: 60, y: h / 2, size: 11, font, color: black });
    // Page 4 is a left hand page: its outside edge is on the left. A long web address starts there.
    if (i === 3) page.drawText('https://example.com/a/very/long/address/that/does/not/break', { x: 0, y: h / 3, size: 11, font, color: black });
  }
  const px = 400;
  const data = new Uint8Array(px * px * 3).fill(120);
  const img = await doc.embedPng(encodePng({ width: px, height: px, channels: 3, data } as RasterImage));
  // Page 6 is a left hand page too: the picture runs to its outside (left) edge.
  doc.getPage(5).drawImage(img, { x: 0, y: 150, width: 120, height: 120 });
  return doc.save({ useObjectStreams: false });
}

async function check(b: Book, platform = kdp, pageLimits = { min: 24, max: 828 }, pages = 30, supplied = false): Promise<PreflightReport> {
  const bytes = await edgePdf(pages);
  return preflightInterior({
    report: await inspectPdf(bytes), spec: platform, rules: interiorRules(platform, 'paperback'), book: b, format: b.formats[0],
    trim: { widthIn: 5.5, heightIn: 8.5 }, pageLimits, fileSizeBytes: bytes.length,
    supplied: supplied ? { name: 'own.pdf' } : null,
  });
}

describe('something at the page edge of a book without bleed', () => {
  it('offers bleed for a picture, never for text', async () => {
    const r = await check(book());
    const bleed = find(r, 'bleed');
    expect(bleed.pages).toEqual([6]);
    expect(bleed.detail).toMatch(/^A picture reaches the page edge on page 6 but this format is set up without bleed\.$/);
    expect(bleed.fix).toMatch(/Pictures run to the page edge \(bleed\)/);

    const text = find(r, 'text-edge');
    expect(text.title).toBe('Text at the page edge');
    expect(text.status).toBe('fail');
    expect(text.pages).toEqual([4]);
    expect(text.detail).toBe('On page 4 text or a line runs to the edge of the page, where the printer may cut it off.');
    expect(text.fix).toMatch(/a long word or web address, or a table too wide or too long for one page, probably runs off it/);
    expect(text.fix).toMatch(/make the margins larger under Book, Interior design/);
    expect(text.fix).not.toMatch(/bleed/i);
    // Said once: the page is not reported again as a margin problem.
    expect(find(r, 'margin-outer').pages ?? []).not.toContain(4);
  });

  it('asks for a new PDF when the file is the publisher\'s own', async () => {
    const r = await check(book(), kdp, { min: 24, max: 828 }, 30, true);
    expect(find(r, 'text-edge').fix).toBe('Keep all text inside the margins and make the PDF again.');
  });
});

describe('a title too long for the running head', () => {
  it('is named, said for information, and points to the short title', async () => {
    const r = await check(book({ title: LONG_TITLE }));
    const c = find(r, 'running-head');
    expect(c.title).toBe('Running head too long');
    expect(c.status).toBe('info');
    expect(c.detail).toBe('The title of the book is too long for one line at the top of the pages, so it is printed there cut short, ending in "...".');
    expect(c.fix).toBe('To choose the words printed there, type a "Short title for the tops of pages" under Book, Details.');
    // Information only: the head is always one line, so nothing stops the upload.
    expect(r.checks.filter((x) => x.status === 'fail').map((x) => x.id)).not.toContain('running-head');
  });

  it('passes once a short title fits, and asks to shorten a short title that does not', async () => {
    expect(find(await check(book({ title: LONG_TITLE, runningTitle: 'The Ferrymen' })), 'running-head')).toMatchObject({ status: 'pass', title: 'Running head' });
    const own = find(await check(book({ title: 'Salt', runningTitle: LONG_TITLE })), 'running-head');
    expect(own.status).toBe('info');
    expect(own.fix).toBe('Shorten the "Short title for the tops of pages" under Book, Details.');
  });

  it('is not made when the title is not printed at the tops of pages, or for a PDF of the publisher\'s own', async () => {
    const off = book({ title: LONG_TITLE });
    off.design.runningHeads.enabled = false;
    expect((await check(off)).checks.find((c) => c.id === 'running-head')).toBeUndefined();
    expect((await check(book({ title: LONG_TITLE }), kdp, { min: 24, max: 828 }, 30, true)).checks.find((c) => c.id === 'running-head')).toBeUndefined();
  });
});

describe('a book with too few pages', () => {
  it('says how many pages it has, the least the printer takes, and that blank pages are not added', async () => {
    const c = find(await check(book(), kdp, { min: 24, max: 776 }, 10), 'page-count');
    expect(c.status).toBe('fail');
    expect(c.detail).toBe('The book has 10 pages. Amazon KDP needs at least 24 pages at this size, paper and ink (and prints up to 776). Empty pages are left out of the book, and the app does not add blank pages just to make up the number. Amazon KDP refuses books with too many blank pages: no more than 4 in a row at the start or in the middle, and no more than 10 at the end.');
    expect(c.fix).toMatch(/^Add more text/);
    const ig = find(await check(book(), ingram, { min: 18, max: 1050 }, 10), 'page-count');
    expect(ig.detail).toMatch(/^The book has 10 pages\. IngramSpark needs at least 18 pages/);
    expect(ig.detail).toMatch(/IngramSpark asks for a book to end with its text, without blank pages added to pad it out\.$/);
  });

  it('keeps the advice of a PDF of the publisher\'s own, where blank pages do count', async () => {
    const c = find(await check(book(), kdp, { min: 24, max: 776 }, 10, true), 'page-count');
    expect(c.detail).toBe('The book has 10 pages. Amazon KDP needs at least 24 pages at this size, paper and ink (and prints up to 776).');
    expect(c.fix).toMatch(/blank pages count too/);
  });

  it('says the most the printer takes for a book with too many', async () => {
    const c = find(await check(book(), kdp, { min: 2, max: 20 }, 30), 'page-count');
    expect(c.detail).toBe('The book has 30 pages. Amazon KDP prints at most 20 pages at this size, paper and ink (and at least 2).');
  });
});
