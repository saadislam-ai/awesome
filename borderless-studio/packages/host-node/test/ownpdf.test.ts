/**
 * PDF files of the publisher's own: a page of a PDF as cover artwork or as
 * the publisher logo, a finished cover PDF from a designer and a finished
 * interior PDF from a typesetter. The PDFs are made with Typst for each run,
 * so their sizes, page counts and fonts are known exactly. The book is a new
 * one in a temporary folder.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PDFDocument, PDFHexString, rgb } from 'pdf-lib';
import {
  BookSchema, CoverDesignSchema, PDF_PASSWORD, PDF_UNREADABLE, bundledSpecsDir, chooseOwnCover, chooseOwnInterior, copyPdfIntoBook, createBook, decodePng, exportCover,
  exportInterior, getFormat, imageInfo, lastPageCount, loadSpecs, openBook, ownCoverInUse, ownInteriorInUse, pictureFromPdf, planCover, preflightCoverFile,
  preflightInteriorFile, previewCover, readPdfPages,
  type BuildContext, type PreflightReport,
} from '@borderless/core';
import { NodeHost, REPO_ROOT } from '../src/nodeHost';

const host = new NodeHost();
const parent = path.join(os.tmpdir(), `borderless-ownpdf-${process.pid}`).replace(/\\/g, '/');
/** Where "the designer" and "the typesetter" keep their files: outside the book folder. */
const supplied = `${parent}/supplied`;
let haveTypst = false;
let ctx: BuildContext;

async function typstPdf(name: string, source: string): Promise<string> {
  fs.mkdirSync(supplied, { recursive: true });
  fs.writeFileSync(`${supplied}/${name}.typ`, source);
  const res = await host.runTool('typst', ['compile', '--ignore-system-fonts', `${name}.typ`, `${name}.pdf`], { cwd: supplied, timeoutMs: 120_000 });
  if (res.code !== 0) throw new Error(res.stderr);
  return `${supplied}/${name}.pdf`;
}

/** An interior of the given page size with a line of text on every page, well inside the margins every platform needs. */
const interiorSource = (w: number, h: number, pages: number): string => [
  `#set page(width: ${w}in, height: ${h}in, margin: (inside: 0.8in, outside: 0.6in, y: 0.8in))`,
  `#for i in range(1, ${pages + 1}) [`,
  '  Page #i. The keeper climbed the stairs at dusk and lit the lamp, as she had every evening since the spring.',
  `  #if i < ${pages} { pagebreak() }`,
  ']',
].join('\n');

/** A cover of the given size: one colour all over and a title on the front. */
const coverSource = (w: number, h: number): string => [
  `#set page(width: ${w}in, height: ${h}in, margin: 0pt, fill: rgb("#24406b"))`,
  '#place(right + horizon, dx: -0.9in, text(fill: white, size: 26pt)[The Lighthouse Year])',
].join('\n');

/** The same PDF with an /Encrypt entry whose user password is not empty: it cannot be opened without the password. */
async function lockedPdf(): Promise<string> {
  const doc = await PDFDocument.create();
  doc.addPage([288, 432]).drawRectangle({ x: 20, y: 20, width: 100, height: 100, color: rgb(0.8, 0.2, 0.2) });
  const hex = (n: number, seed: number) => PDFHexString.of(Array.from({ length: n }, (_, i) => ((i * 37 + seed) % 256).toString(16).padStart(2, '0')).join(''));
  doc.context.trailerInfo.Encrypt = doc.context.obj({ Filter: 'Standard', V: 1, R: 2, Length: 40, P: -44, O: hex(32, 7), U: hex(32, 11) });
  doc.context.trailerInfo.ID = doc.context.obj([hex(16, 3), hex(16, 3)]);
  fs.mkdirSync(supplied, { recursive: true });
  fs.writeFileSync(`${supplied}/locked.pdf`, await doc.save({ useObjectStreams: false }));
  return `${supplied}/locked.pdf`;
}

const check = (r: PreflightReport, id: string) => r.checks.find((c) => c.id === id);
const failures = (r: PreflightReport) => r.checks.filter((c) => c.status === 'fail');

beforeAll(async () => {
  haveTypst = (await host.toolInfo('typst')).found;
  const { resources } = await host.paths();
  const project = await createBook(host, { parentDir: parent, title: 'The Lighthouse Year', author: 'A. Writer', genre: 'novel', trim: '5.5x8.5', paper: 'cream', platforms: ['kdp', 'ingramspark'] });
  ctx = { host, project, specs: await loadSpecs(host, bundledSpecsDir(resources)), resourcesDir: resources };
});

afterAll(() => {
  fs.rmSync(parent, { recursive: true, force: true });
});

describe('a page of a PDF as a picture', () => {
  let art = '';
  beforeAll(async () => {
    if (!haveTypst) return;
    // Two pages of 4 x 6 in: the first red, the second blue.
    art = await typstPdf('artwork', [
      '#set page(width: 4in, height: 6in, margin: 0pt, fill: rgb("#c81e1e"))',
      '#pagebreak()',
      '#set page(fill: rgb("#1e3cc8"))',
      'Second page',
    ].join('\n'));
  });

  it('the chosen page becomes a PNG next to the PDF in cover/art, at 300 dots per inch of the printed size', async () => {
    if (!haveTypst) return expect.soft(haveTypst, 'Typst is not installed: run "npm run fetch-tools"').toBe(true);
    const copy = await copyPdfIntoBook(host, ctx.project.dir, art, 'cover/art');
    expect(copy.pdf).toBe('cover/art/artwork.pdf');
    expect(copy.summary.pages.map((p) => [p.widthIn, p.heightIn])).toEqual([[4, 6], [4, 6]]);
    // The front of a 5.5 x 8.5 in paperback with bleed: the picture must cover it, so the page is drawn at 437.5 dots per inch.
    const printed = { widthIn: 5.625, heightIn: 8.75 };
    const res = await pictureFromPdf(host, { projectDir: ctx.project.dir, pdf: copy.pdf, page: 2, use: 'front', printed });
    expect(res.ok, res.problem).toBe(true);
    expect(res.picture).toBe('cover/art/artwork-page-2.png');
    const bytes = fs.readFileSync(ctx.project.path(res.picture));
    const info = imageInfo(bytes)!;
    expect([info.width, info.height]).toEqual([res.widthPx, res.heightPx]);
    expect(res.heightPx).toBe(2625);
    expect(Math.abs(res.widthPx - 1750)).toBeLessThanOrEqual(1);
    expect(res.widthPx / printed.widthIn).toBeGreaterThanOrEqual(299);
    expect(res.heightPx / printed.heightIn).toBeGreaterThanOrEqual(299.9);
    expect(res.printedDpi).toBeGreaterThanOrEqual(299);
    // Page 2 is the blue one.
    const png = decodePng(bytes);
    const at = (png.height / 3 * png.width + 10) * png.channels;
    const [r, g, b] = png.data.slice(at, at + 3);
    expect(b).toBeGreaterThan(150);
    expect(r).toBeLessThan(80);
    expect(g).toBeLessThan(100);
  });

  it('a page that is not in the PDF is refused, with the pages there are', async () => {
    if (!haveTypst) return;
    const res = await pictureFromPdf(host, { projectDir: ctx.project.dir, pdf: 'cover/art/artwork.pdf', page: 3, use: 'front', printed: { widthIn: 5.625, heightIn: 8.75 } });
    expect(res.ok).toBe(false);
    expect(res.problem).toContain('Choose a page from 1 to 2');
  });

  it('a PDF locked with a password is refused in plain words', async () => {
    if (!haveTypst) return;
    const copy = await copyPdfIntoBook(host, ctx.project.dir, await lockedPdf(), 'cover/art');
    expect(copy.summary.locked).toBe(true);
    const res = await pictureFromPdf(host, { projectDir: ctx.project.dir, pdf: copy.pdf, page: 1, use: 'front', printed: { widthIn: 5.625, heightIn: 8.75 } });
    expect(res.ok).toBe(false);
    expect(res.problem).toBe(PDF_PASSWORD);
    expect(fs.existsSync(ctx.project.path('cover/art/locked.png'))).toBe(false);
  });

  it('a file that is not a PDF is refused in plain words and not copied into the book', async () => {
    fs.mkdirSync(supplied, { recursive: true });
    fs.writeFileSync(`${supplied}/broken.pdf`, 'This is not a PDF.');
    const copy = await copyPdfIntoBook(host, ctx.project.dir, `${supplied}/broken.pdf`, 'cover/art');
    expect(copy.summary.ok).toBe(false);
    expect(copy.summary.problem).toBe(PDF_UNREADABLE);
    expect(copy.existed).toBe(false);
    expect(fs.existsSync(ctx.project.path('cover/art/broken.pdf'))).toBe(false);
  });

  it('a logo from a PDF keeps its clear background and is 1200 pixels on its longest side', async () => {
    if (!haveTypst) return;
    const logo = await typstPdf('logo', '#set page(width: 2in, height: 1in, margin: 0pt, fill: none)\n#place(center + horizon, ellipse(width: 1.6in, height: 0.8in, fill: rgb("#14213d")))');
    const copy = await copyPdfIntoBook(host, ctx.project.dir, logo, 'images', 'publisher-logo-');
    expect(copy.pdf).toBe('images/publisher-logo-logo.pdf');
    const res = await pictureFromPdf(host, { projectDir: ctx.project.dir, pdf: copy.pdf, page: 1, use: 'logo' });
    expect(res.ok, res.problem).toBe(true);
    expect(res.picture).toBe('images/publisher-logo-logo.png');
    expect([res.widthPx, res.heightPx]).toEqual([1200, 600]);
    const png = decodePng(fs.readFileSync(ctx.project.path(res.picture)));
    expect(png.channels).toBe(4);
    expect(png.data[3]).toBe(0);
    const middle = (300 * png.width + 600) * 4;
    expect(png.data[middle + 3]).toBe(255);
  });
});

describe('a finished interior PDF of the publisher\'s own', () => {
  let fits = '';
  let fitsLonger = '';
  let wrongTrim = '';
  let tooFew = '';
  beforeAll(async () => {
    if (!haveTypst) return;
    fits = await typstPdf('interior-48', interiorSource(5.5, 8.5, 48));
    fitsLonger = await typstPdf('interior-100', interiorSource(5.5, 8.5, 100));
    wrongTrim = await typstPdf('interior-6x9', interiorSource(6, 9, 48));
    tooFew = await typstPdf('interior-12', interiorSource(5.5, 8.5, 12));
  });

  it('one that fits is ready for KDP and is copied unchanged under the usual name, with a report', async () => {
    if (!haveTypst) return;
    const chosen = await chooseOwnInterior(ctx, 'paperback', fits);
    expect(chosen.ok, chosen.problem).toBe(true);
    const own = ownInteriorInUse(getFormat(ctx.project.book, 'paperback'))!;
    expect(own.file).toBe('own-pdfs/paperback_interior.pdf');
    expect(own.name).toBe('interior-48.pdf');
    expect([own.pages, own.widthIn, own.heightIn]).toEqual([48, 5.5, 8.5]);
    expect(fs.existsSync(ctx.project.path(own.file))).toBe(true);

    const res = await exportInterior(ctx, { formatId: 'paperback', platform: 'kdp' });
    expect(res.own?.name).toBe('interior-48.pdf');
    expect(res.pdfPath.startsWith(ctx.project.path('exports'))).toBe(true);
    expect(res.pdfPath).toMatch(/_kdp_interior\.pdf$|_interior\.pdf$/);
    expect(Buffer.compare(fs.readFileSync(res.pdfPath), fs.readFileSync(fits))).toBe(0);
    expect(res.pageCount).toBe(48);
    const report = await preflightInteriorFile(ctx, res, 'kdp');
    expect(failures(report)).toEqual([]);
    expect(report.ready).toBe(true);
    expect(check(report, 'own-file')?.detail).toContain('interior-48.pdf');
    const text = fs.readFileSync(res.pdfPath.replace(/_interior\.pdf$/, '_preflight.txt'), 'utf8');
    expect(text).toContain('Your own PDF');
  });

  it('for IngramSpark blank pages are added at the end, and the spine counts them', async () => {
    if (!haveTypst) return;
    const res = await exportInterior(ctx, { formatId: 'paperback', platform: 'ingramspark' });
    expect(res.blankPagesAdded).toBe(2);
    expect(res.pageCount).toBe(50);
    expect((await readPdfPages(new Uint8Array(fs.readFileSync(res.pdfPath)))).pages.length).toBe(50);
    expect(res.own?.changes.join(' ')).toContain('2 blank pages were added at the end, as IngramSpark needs.');
    // The publisher's own file in the book folder is not changed.
    expect(Buffer.compare(fs.readFileSync(ctx.project.path('own-pdfs/paperback_interior.pdf')), fs.readFileSync(fits))).toBe(0);
    expect(await lastPageCount(ctx, 'paperback', 'ingramspark')).toBe(50);
  });

  it('the spine of the cover follows the page count of the PDF', async () => {
    if (!haveTypst) return;
    const kdpPerPage = 0.0025;
    expect(await lastPageCount(ctx, 'paperback', 'kdp')).toBe(48);
    const short = (await planCover(ctx, { formatId: 'paperback', platform: 'kdp' })).geometry!;
    expect(short.pages).toBe(48);
    expect(short.spineWidthIn).toBeCloseTo(48 * kdpPerPage, 3);
    await chooseOwnInterior(ctx, 'paperback', fitsLonger);
    const long = (await planCover(ctx, { formatId: 'paperback', platform: 'kdp' })).geometry!;
    expect(long.pages).toBe(100);
    expect(long.spineWidthIn).toBeCloseTo(100 * kdpPerPage, 3);
    expect(long.widthIn - short.widthIn).toBeCloseTo(52 * kdpPerPage, 2);
    // Back to the 48 page file for the cover tests.
    await chooseOwnInterior(ctx, 'paperback', fits);
  });

  it('pages of the wrong size are refused with both sizes in plain words', async () => {
    if (!haveTypst) return;
    await chooseOwnInterior(ctx, 'paperback', wrongTrim);
    const res = await exportInterior(ctx, { formatId: 'paperback', platform: 'kdp', outFile: `${parent}/out/wrong-trim.pdf` });
    const report = await preflightInteriorFile(ctx, res, 'kdp');
    expect(report.ready).toBe(false);
    const size = failures(report).find((c) => /6 x 9 in/.test(c.detail));
    expect(size?.detail).toContain('The pages of this PDF are 6 x 9 in.');
    expect(size?.detail).toContain('5.5 x 8.5 in');
    expect(size?.fix).toBeTruthy();
  });

  it('too few pages are refused, with the smallest page count the platform prints', async () => {
    if (!haveTypst) return;
    await chooseOwnInterior(ctx, 'paperback', tooFew);
    const res = await exportInterior(ctx, { formatId: 'paperback', platform: 'kdp', outFile: `${parent}/out/too-few.pdf` });
    const report = await preflightInteriorFile(ctx, res, 'kdp');
    expect(report.ready).toBe(false);
    const count = failures(report).find((c) => /\b12\b/.test(c.detail) && /\b24\b/.test(`${c.detail} ${c.fix ?? ''}`));
    expect(count, JSON.stringify(failures(report))).toBeTruthy();
    await chooseOwnInterior(ctx, 'paperback', fits);
  });

  it('a locked PDF is not taken', async () => {
    if (!haveTypst) return;
    const res = await chooseOwnInterior(ctx, 'paperback', await lockedPdf());
    expect(res.ok).toBe(false);
    expect(res.problem).toMatch(/locked/);
    expect(ownInteriorInUse(getFormat(ctx.project.book, 'paperback'))?.name).toBe('interior-48.pdf');
  });

  it('one click switches back to typesetting, and the PDF is kept for later', async () => {
    if (!haveTypst) return;
    const format = getFormat(ctx.project.book, 'paperback');
    format.ownInterior!.use = false;
    expect(ownInteriorInUse(format)).toBeNull();
    expect(await lastPageCount(ctx, 'paperback', 'kdp')).not.toBe(48);
    expect(fs.existsSync(ctx.project.path('own-pdfs/paperback_interior.pdf'))).toBe(true);
    format.ownInterior!.use = true;
    expect(ownInteriorInUse(format)?.pages).toBe(48);
  });
});

describe('a finished cover PDF of the publisher\'s own', () => {
  const target = { formatId: 'paperback', platform: 'kdp' as const, kind: 'paperback' as const };
  let width = 0;
  let height = 0;
  let fits = '';
  let narrow = '';
  beforeAll(async () => {
    if (!haveTypst) return;
    // The interior PDF of 48 pages from the tests above is in use; the cover must match it.
    const g = (await planCover(ctx, target)).geometry!;
    width = g.widthIn;
    height = g.heightIn;
    fits = await typstPdf('cover-fits', coverSource(width, height));
    narrow = await typstPdf('cover-narrow', coverSource(Math.round((width - 0.1) * 1000) / 1000, height));
  });

  it('one that fits is ready and is copied byte for byte under the usual name, with a report', async () => {
    if (!haveTypst) return;
    expect(ownInteriorInUse(getFormat(ctx.project.book, 'paperback'))?.pages).toBe(48);
    const chosen = await chooseOwnCover(ctx, target, fits);
    expect(chosen.ok, chosen.problem).toBe(true);
    expect(ownCoverInUse(getFormat(ctx.project.book, 'paperback'), 'kdp', 'paperback')?.file).toBe('own-pdfs/paperback_kdp_cover.pdf');
    const cover = await exportCover(ctx, target);
    expect(cover.own?.name).toBe('cover-fits.pdf');
    expect(cover.pdfPath).toMatch(/_cover\.pdf$/);
    expect(cover.pdfPath.startsWith(ctx.project.path('exports'))).toBe(true);
    expect(Buffer.compare(fs.readFileSync(cover.pdfPath), fs.readFileSync(fits))).toBe(0);
    const report = await preflightCoverFile(ctx, cover, target);
    expect(failures(report)).toEqual([]);
    expect(report.ready).toBe(true);
    expect(check(report, 'own-file')?.detail).toContain('cover-fits.pdf');
    expect(fs.readFileSync(cover.pdfPath.replace(/\.pdf$/, '_preflight.txt'), 'utf8')).toContain('Your own PDF');
  });

  it('the preview shows the PDF under the guides of the cover it should be', async () => {
    if (!haveTypst) return;
    const res = await previewCover(ctx, { ...target, ppi: 30 });
    expect(res.ok, JSON.stringify(res.warnings)).toBe(true);
    expect(res.pngPath).toMatch(/preview-own\.png$/);
    const info = imageInfo(fs.readFileSync(res.pngPath))!;
    expect(info.width).toBe(Math.round(width * 30));
  });

  it('a spine that is too narrow is named, with the size needed and what to ask the designer for', async () => {
    if (!haveTypst) return;
    await chooseOwnCover(ctx, target, narrow);
    const cover = await exportCover(ctx, { ...target, outFile: `${parent}/out/narrow-cover.pdf` });
    const report = await preflightCoverFile(ctx, cover, target);
    expect(report.ready).toBe(false);
    const size = failures(report).find((c) => /spine/.test(c.detail));
    expect(size?.detail).toBe(`This PDF is ${Math.round((width - 0.1) * 100) / 100} x ${height} in. For 48 pages on cream paper the cover must be ${Math.round(width * 100) / 100} x ${height} in: the spine is 0.1 in too narrow.`);
    expect(size?.fix).toBe('Ask your designer for a new file for 48 pages.');
  });

  it('one click switches back to the cover builder, and the PDF is kept for later', async () => {
    if (!haveTypst) return;
    const format = getFormat(ctx.project.book, 'paperback');
    format.ownCovers!['kdp/paperback']!.use = false;
    expect(ownCoverInUse(format, 'kdp', 'paperback')).toBeNull();
    expect(fs.existsSync(ctx.project.path('own-pdfs/paperback_kdp_cover.pdf'))).toBe(true);
  });

  it('the choices are saved in book.json and read back', async () => {
    if (!haveTypst) return;
    await ctx.project.saveBook();
    const again = await openBook(host, ctx.project.dir);
    const format = getFormat(again.book, 'paperback');
    expect(format.ownInterior?.file).toBe('own-pdfs/paperback_interior.pdf');
    expect(format.ownInterior?.pages).toBe(48);
    expect(format.ownCovers?.['kdp/paperback']?.use).toBe(false);
    expect(format.ownCovers?.['kdp/paperback']?.name).toBe('cover-narrow.pdf');
  });
});

describe('book files made before PDFs of the publisher\'s own', () => {
  it('the sample book.json loads unchanged, and saving it adds nothing', () => {
    const raw = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'sample-book', 'book.json'), 'utf8'));
    expect(JSON.stringify(raw)).not.toContain('ownInterior');
    const book = BookSchema.parse(raw);
    for (const f of book.formats) {
      expect(f.ownInterior).toBeUndefined();
      expect(f.ownCovers).toBeUndefined();
      expect(ownInteriorInUse(f)).toBeNull();
      expect(ownCoverInUse(f, 'kdp', 'paperback')).toBeNull();
    }
    const saved = JSON.stringify(book);
    expect(saved).not.toContain('ownInterior');
    expect(saved).not.toContain('ownCovers');
  });

  it('the sample cover design loads unchanged', () => {
    const raw = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'sample-book', 'cover', 'cover.json'), 'utf8'));
    const design = CoverDesignSchema.parse(raw);
    expect(design.layout).toBe(raw.layout);
    expect(design.art.front).toBe(raw.art?.front ?? null);
    expect(design.art.wrap).toBe(raw.art?.wrap ?? null);
  });

  it('an own PDF entry with only a file name gets safe values for the rest', () => {
    const raw = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'sample-book', 'book.json'), 'utf8'));
    raw.formats[0].ownInterior = { file: 'own-pdfs/x.pdf' };
    const f = BookSchema.parse(raw).formats[0];
    expect(f.ownInterior).toEqual({ use: true, file: 'own-pdfs/x.pdf', name: '', pages: 0, widthIn: 0, heightIn: 0, lastPageBlank: false });
  });
});
