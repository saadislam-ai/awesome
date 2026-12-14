/**
 * The publisher logo from start to finish: a small book is created, typeset
 * for print and exported as an ebook, with the built-in mark, with no logo
 * and with a picture of the publisher's own. The logo must never change the
 * page count, and the ebook must pass EPUBCheck with the logo inside.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import {
  bundledSpecsDir, createBook, encodePng, exportCover, exportEpub, exportInterior, imageInfo, inspectPdf, loadSpecs, previewCover, preflightCoverFile,
  type AssembledBook, type BuildContext, type CoverExport, type EpubExport, type InteriorExport,
} from '@borderless/core';
import { NodeHost } from '../src/nodeHost';

const host = new NodeHost();
const parent = path.join(os.tmpdir(), `borderless-logo-${process.pid}`).replace(/\\/g, '/');
const out = (name: string): string => `${parent}/out/${name}`;
const OWN_LOGO = 'images/publisher-logo-own.png';
let haveTypst = false;
let haveEpubCheck = false;
let ctx: BuildContext;

const titleData = (a: AssembledBook): Record<string, unknown> => a.sections.find((s) => s.kind === 'title-page')!.data;
const titlePage = (e: EpubExport): string => e.result.files.find((f) => /title/.test(f.path) && f.content.includes('epub:type="titlepage"'))!.content;
const names = (e: EpubExport): string[] => Object.keys(unzipSync(e.result.bytes));

/** A picture with see-through corners, twice as wide as it is high: a dark disc on nothing. */
function ownLogo(): Uint8Array {
  const width = 400;
  const height = 200;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inside = ((x - 200) / 200) ** 2 + ((y - 100) / 100) ** 2 <= 1;
      data.set(inside ? [20, 33, 61, 255] : [0, 0, 0, 0], (y * width + x) * 4);
    }
  }
  return encodePng({ width, height, channels: 4, data });
}

let withMark: InteriorExport;
let withoutLogo: InteriorExport;
let withPicture: InteriorExport;
let epubMark: EpubExport;
let epubOff: EpubExport;
let epubPicture: EpubExport;
let cover: CoverExport;

beforeAll(async () => {
  haveTypst = (await host.toolInfo('typst')).found;
  haveEpubCheck = (await host.toolInfo('epubcheck')).found;
  const { resources } = await host.paths();
  const project = await createBook(host, { parentDir: parent, title: 'The Lighthouse Year', author: 'A. Writer', genre: 'novel', trim: '5.5x8.5', paper: 'cream' });
  const body = project.binder.roots.find((r) => r.role === 'body')!;
  for (const child of [...(body.children ?? [])]) await project.removeNode(child.id);
  const para = 'The keeper climbed the stairs at dusk and lit the lamp, as she had every evening since the spring, and the beam went out over the water.';
  for (let c = 0; c < 4; c++) {
    const chapter = await project.addNode(body.id, { type: 'chapter', kind: 'chapter', title: `Part of the year ${c + 1}`, numbered: true });
    await project.addNode(chapter.id, { type: 'doc', kind: 'scene', title: 'Scene', text: Array.from({ length: 60 }, () => para).join('\n\n') + '\n' });
  }
  // The dedication and the back matter have text, so they are printed (a page with nothing written on it is left out).
  for (const root of project.binder.roots.filter((r) => r.role !== 'body')) {
    for (const n of root.children ?? []) if (n.file && !n.generated) await project.writeDoc(n.id, n.kind === 'dedication' ? 'For the keepers of the light.' : 'With thanks to the keepers of the light.');
  }
  const paperback = project.book.formats.find((f) => f.id === 'paperback')!;
  paperback.isbn = '9781234567897';
  paperback.platforms = ['kdp'];
  await project.saveBook();
  fs.mkdirSync(path.join(project.dir, 'images'), { recursive: true });
  fs.writeFileSync(path.join(project.dir, OWN_LOGO), ownLogo());
  ctx = { host, project, specs: await loadSpecs(host, bundledSpecsDir(resources)), resourcesDir: resources };
  if (!haveTypst) return;

  const book = project.book;
  const interior = (name: string) => exportInterior(ctx, { formatId: 'paperback', platform: 'kdp', outFile: out(name) });
  const ebook = (name: string) => exportEpub(ctx, { formatId: 'ebook', outFile: out(name) });

  // A new book has the house imprint and the "auto" setting: the built-in mark.
  withMark = await interior('with-mark.pdf');
  epubMark = await ebook('with-mark.epub');
  cover = await exportCover(ctx, { formatId: 'paperback', platform: 'kdp', pages: withMark.pageCount, outFile: out('cover.pdf') });

  book.imprintLogo.ebook = false;
  epubOff = await ebook('logo-off.epub');
  book.imprintLogo.ebook = true;

  book.imprintLogo.source = 'none';
  withoutLogo = await interior('without-logo.pdf');

  book.imprintLogo = { source: 'file', file: OWN_LOGO, titlePage: true, ebook: true };
  withPicture = await interior('with-picture.pdf');
  epubPicture = await ebook('with-picture.epub');

  book.imprintLogo = { source: 'auto', file: null, titlePage: true, ebook: true };
}, 240000);

afterAll(() => {
  if (!process.env.KEEP_LOGO_BOOK) fs.rmSync(parent, { recursive: true, force: true });
});

describe('the publisher logo in the printed book', () => {
  it('builds the print PDF with the mark, with no logo and with a picture', () => {
    if (!haveTypst) return expect.soft(haveTypst, 'Typst is not installed: run "npm run fetch-tools"').toBe(true);
    for (const res of [withMark, withoutLogo, withPicture]) {
      expect(res.warnings.filter((w) => w.severity === 'fail')).toEqual([]);
      expect(res.ok).toBe(true);
      expect(fs.statSync(res.pdfPath).size).toBeGreaterThan(10000);
    }
  });

  it('never changes the page count', () => {
    if (!haveTypst) return;
    expect(withMark.pageCount).toBeGreaterThan(20);
    expect(withoutLogo.pageCount).toBe(withMark.pageCount);
    expect(withPicture.pageCount).toBe(withMark.pageCount);
  });

  it('tells the title page which logo to draw', () => {
    if (!haveTypst) return;
    expect(titleData(withMark.assembled).logo).toEqual({ kind: 'mark' });
    expect(titleData(withoutLogo.assembled).logo).toBeNull();
    expect(titleData(withPicture.assembled).logo).toEqual({ kind: 'file', file: OWN_LOGO });
    // The mark is drawn, so the file with the mark is not the file without it.
    expect(Buffer.compare(fs.readFileSync(withMark.pdfPath), fs.readFileSync(withoutLogo.pdfPath))).not.toBe(0);
  });

  it('prints the picture on the title page, 0.55 in high and within 40 % of the text block', async () => {
    if (!haveTypst) return;
    const plain = await inspectPdf(new Uint8Array(fs.readFileSync(withoutLogo.pdfPath)));
    const report = await inspectPdf(new Uint8Array(fs.readFileSync(withPicture.pdfPath)));
    expect(plain.images).toHaveLength(0);
    expect(report.images).toHaveLength(1);
    const picture = report.images[0];
    // The title page comes before the copyright page, in the first few pages.
    expect(picture.page).toBeLessThanOrEqual(5);
    // The picture is 2 to 1: 0.55 in high would be 1.1 in wide, which is inside 40 % of the text block here.
    expect(picture.heightPt / 72).toBeCloseTo(0.55, 2);
    expect(picture.widthPt / 72).toBeCloseTo(1.1, 2);
    // It stands in the lower half of the page, above the imprint name.
    expect(picture.box.y1).toBeLessThan(report.pages[picture.page - 1].height / 2);
    expect(picture.box.y0).toBeGreaterThan(report.pages[picture.page - 1].text!.y0);
  });
});

describe('the publisher logo on the cover', () => {
  it('builds a print cover with the mark that passes preflight', async () => {
    if (!haveTypst) return;
    expect(cover.warnings.filter((w) => w.severity === 'fail')).toEqual([]);
    expect(cover.ok).toBe(true);
    const report = await preflightCoverFile(ctx, cover, { formatId: 'paperback', platform: 'kdp' });
    expect(report.checks.filter((c) => c.status === 'fail').map((c) => c.title)).toEqual([]);
  });

  it('draws the picture on the spine and the back cover when the book has its own', async () => {
    if (!haveTypst) return;
    const book = ctx.project.book;
    book.imprintLogo = { source: 'file', file: OWN_LOGO, titlePage: true, ebook: true };
    try {
      // 320 pages: a spine wide enough for an upright logo.
      const preview = await previewCover(ctx, { formatId: 'paperback', platform: 'kdp', pages: 320, guides: false, ppi: 72 });
      expect(preview.warnings.filter((w) => w.severity === 'fail')).toEqual([]);
      expect(preview.ok).toBe(true);
      const spec = JSON.parse(fs.readFileSync(path.join(path.dirname(preview.pngPath), 'cover.json'), 'utf8'));
      expect(spec.spine.logo.kind).toBe('file');
      expect(spec.spine.logo.turned).toBe(false);
      expect(spec.spine.logo.size).toBe(0.36);
      expect(spec.back.logo.kind).toBe('file');
      expect(spec.back.logo.size).toBe(0.32);
      // The staged copy has no transparency left: it was flattened onto the cover colour.
      const staged = imageInfo(new Uint8Array(fs.readFileSync(path.join(path.dirname(preview.pngPath), spec.spine.logo.file))));
      expect(staged.hasAlpha).toBe(false);
      // A picture that is missing stops the cover with a clear message.
      book.imprintLogo.file = 'images/not-there.png';
      const missing = await previewCover(ctx, { formatId: 'paperback', platform: 'kdp', pages: 320, guides: false, ppi: 72 });
      expect(missing.warnings.find((w) => w.code === 'logo-missing')?.severity).toBe('fail');
    } finally {
      book.imprintLogo = { source: 'auto', file: null, titlePage: true, ebook: true };
    }
  });
});

describe('the publisher logo in the ebook', () => {
  it('puts the mark above the imprint name on the title page', () => {
    if (!haveTypst) return;
    expect(epubMark.ok).toBe(true);
    expect(names(epubMark)).toContain('OEBPS/images/publisher-logo.png');
    const page = titlePage(epubMark);
    expect(page).toContain('<div class="publisher-logo"><img src="../images/publisher-logo.png" alt=""/></div>');
    expect(page).toMatch(/<div class="publisher-logo">.*<\/div>\s*<p class="publisher-name">Borderless Publishing<\/p>/s);
    // Decoration: empty alt text, and no size attributes for a reading system to fight with.
    expect(page).not.toMatch(/<img[^>]*(width|height)=/);
    const zip = unzipSync(epubMark.result.bytes);
    const opf = strFromU8(zip['OEBPS/content.opf']);
    expect(opf).toContain('<item id="publisher-logo" href="images/publisher-logo.png" media-type="image/png"/>');
    const css = strFromU8(zip[Object.keys(zip).find((n) => n.endsWith('.css'))!]);
    expect(css).toMatch(/div\.publisher-logo img \{ width: 4\.5em; height: auto; \}/);
    expect(css).not.toMatch(/prefers-color-scheme/);
  });

  it('ships the mark as a plain picture: 600 x 600, RGB, 8 bit, no transparency, no colour profile', () => {
    if (!haveTypst) return;
    const info = imageInfo(unzipSync(epubMark.result.bytes)['OEBPS/images/publisher-logo.png']);
    expect([info.format, info.width, info.height, info.color, info.bitsPerChannel]).toEqual(['png', 600, 600, 'rgb', 8]);
    expect(info.hasAlpha).toBe(false);
    expect(info.hasIccProfile).toBe(false);
  });

  it('leaves the logo out when "In the ebook" is off, and writes the title page as it was before the logo existed', () => {
    if (!haveTypst) return;
    expect(names(epubOff).some((n) => /publisher-logo/.test(n))).toBe(false);
    const page = titlePage(epubOff);
    expect(page).not.toContain('publisher-logo');
    expect(page).not.toContain('<img');
    expect(page).toContain('<p class="book-imprint">Borderless Publishing</p>');
    expect(strFromU8(unzipSync(epubOff.result.bytes)['OEBPS/content.opf'])).not.toContain('publisher-logo');
  });

  it('uses the publisher\'s own picture, flattened onto white', () => {
    if (!haveTypst) return;
    expect(epubPicture.ok).toBe(true);
    const info = imageInfo(unzipSync(epubPicture.result.bytes)['OEBPS/images/publisher-logo.png']);
    expect([info.format, info.width, info.height]).toEqual(['png', 400, 200]);
    expect(info.hasAlpha).toBe(false);
    expect(titlePage(epubPicture)).toContain('<img src="../images/publisher-logo.png" alt=""/>');
  });

  it('passes EPUBCheck with no errors and no warnings, with and without the logo', () => {
    if (!haveTypst) return;
    if (!haveEpubCheck) return expect.soft(haveEpubCheck, 'EPUBCheck or Java is missing: run "npm run fetch-tools" and install Java').toBe(true);
    for (const e of [epubMark, epubOff, epubPicture]) {
      expect(e.check.ran).toBe(true);
      expect(e.check.issues.filter((i) => i.severity !== 'info' && i.severity !== 'usage').map((i) => i.message)).toEqual([]);
      expect(e.check.errors).toBe(0);
      expect(e.check.warnings).toBe(0);
      expect(e.check.passed).toBe(true);
    }
  });
});
