/**
 * The interior of a book read from right to left: IngramSpark asks for the
 * pages in reverse order (the last page of the book first) with an even page
 * count; KDP, samples and review copies keep the normal order.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  bundledSpecsDir, chooseOwnInterior, createBook, exportInterior, getFormat, inspectPdf, loadSpecs, preflightInteriorFile, setOwnInteriorReversed,
  type BuildContext, type InteriorExport, type PlatformSpec,
} from '@borderless/core';
import { NodeHost } from '../src/nodeHost';

const host = new NodeHost();
const parent = path.join(os.tmpdir(), `borderless-rtl-${process.pid}`).replace(/\\/g, '/');
const TITLE = 'דרך המלח';
const PARA = 'הים היה שקט באותו ערב, והספינות חזרו לנמל אחת אחרי השנייה. היא אמרה לו: "נצא מחר עם שחר."';
let haveTypst = false;
let ctx: BuildContext;

/** Text of one PDF page, when poppler's pdftotext is installed. */
function pageText(pdf: string, page: number): string | null {
  try {
    return execFileSync('pdftotext', ['-f', String(page), '-l', String(page), '-layout', pdf, '-'], { encoding: 'utf8' });
  } catch {
    return null;
  }
}

/** The same book with IngramSpark's page rules changed, to reach an odd page count. */
function withIngramPages(lastPageBlank: boolean): BuildContext {
  const s = structuredClone(ctx.specs.platforms.ingramspark!) as PlatformSpec;
  s.print!.pageCount.multiple = 1;
  s.print!.pageCount.lastPageBlank = lastPageBlank;
  return { ...ctx, specs: { ...ctx.specs, platforms: { ...ctx.specs.platforms, ingramspark: s } } };
}

beforeAll(async () => {
  haveTypst = (await host.toolInfo('typst')).found;
  const { resources } = await host.paths();
  const project = await createBook(host, { parentDir: parent, title: TITLE, author: 'נועה לוי', genre: 'novel', language: 'he', trim: '5.5x8.5', paper: 'cream' });
  const body = project.binder.roots.find((r) => r.role === 'body')!;
  for (const child of [...(body.children ?? [])]) await project.removeNode(child.id);
  for (let c = 0; c < 4; c++) {
    const chapter = await project.addNode(body.id, { type: 'chapter', kind: 'chapter', title: `${TITLE} ${c + 1}`, numbered: true });
    await project.addNode(chapter.id, { type: 'doc', kind: 'scene', title: 'Scene', text: Array.from({ length: 70 }, () => PARA).join('\n\n') + '\n' });
  }
  const paperback = project.book.formats.find((f) => f.id === 'paperback')!;
  paperback.isbn = '9781234567897';
  paperback.platforms = ['kdp', 'ingramspark'];
  await project.saveBook();
  ctx = { host, project, specs: await loadSpecs(host, bundledSpecsDir(resources)), resourcesDir: resources };
}, 60000);

afterAll(() => {
  if (!process.env.KEEP_RTL_BOOKS) fs.rmSync(parent, { recursive: true, force: true });
});

describe('the interior of a Hebrew book', () => {
  let ingram: InteriorExport;
  let kdp: InteriorExport;
  beforeAll(async () => {
    if (!haveTypst) return;
    ingram = await exportInterior(ctx, { formatId: 'paperback', platform: 'ingramspark' });
    kdp = await exportInterior(ctx, { formatId: 'paperback', platform: 'kdp' });
  }, 180000);

  it('goes to IngramSpark in reverse page order with an even page count, and says so', async () => {
    if (!haveTypst) return;
    expect(ingram.warnings.filter((w) => w.severity === 'fail')).toEqual([]);
    expect(ingram.ok).toBe(true);
    expect(ingram.reversed).toBe(true);
    expect(ingram.pageCount % 2).toBe(0);
    const report = await inspectPdf(new Uint8Array(fs.readFileSync(ingram.pdfPath)));
    expect(report.pageCount).toBe(ingram.pageCount);
    expect(ingram.warnings.find((w) => w.code === 'reverse-order')?.message).toMatch(/^The pages are in reverse order, as IngramSpark asks for books read from right to left: the first page of the file is the last page of the book\./);
    // The first page of the file is the blank last page of the book; the last page of the file is the half title.
    const first = pageText(ingram.pdfPath, 1);
    const last = pageText(ingram.pdfPath, ingram.pageCount);
    if (first !== null && last !== null) {
      expect(first.trim()).toBe('');
      expect(last).toContain('המלח');
    }
    const pre = await preflightInteriorFile(ctx, ingram, 'ingramspark');
    expect(pre.checks.find((c) => c.id === 'page-order')?.status).toBe('pass');
    expect(pre.checks.find((c) => c.id === 'last-page')?.status).toBe('pass');
  });

  it('goes to KDP in the normal order', async () => {
    if (!haveTypst) return;
    expect(kdp.warnings.filter((w) => w.severity === 'fail')).toEqual([]);
    expect(kdp.ok).toBe(true);
    expect(kdp.reversed).toBe(false);
    expect(kdp.warnings.some((w) => w.code === 'reverse-order')).toBe(false);
    const first = pageText(kdp.pdfPath, 1);
    if (first !== null) expect(first).toContain('המלח');
    const pre = await preflightInteriorFile(ctx, kdp, 'kdp');
    expect(pre.checks.some((c) => c.id === 'page-order')).toBe(false);
  });

  it('keeps samples in the normal order, for reading', async () => {
    if (!haveTypst) return;
    const sample = await exportInterior(ctx, { formatId: 'paperback', platform: 'ingramspark', variant: 'sample', sampleChapters: 1, pdfStandard: 'plain' });
    expect(sample.reversed).toBe(false);
    const first = pageText(sample.pdfPath, 1);
    if (first !== null) expect(first).toContain('המלח');
  }, 120000);

  it('adds a blank page at the end of the book when the page count would be odd', async () => {
    if (!haveTypst) return;
    let odd = 0;
    for (const lastPageBlank of [false, true]) {
      const c = withIngramPages(lastPageBlank);
      // A review copy keeps the normal order and shows the page count before the rule.
      const normal = await exportInterior(c, { formatId: 'paperback', platform: 'ingramspark', variant: 'count', pdfStandard: 'plain' });
      const reversed = await exportInterior(c, { formatId: 'paperback', platform: 'ingramspark' });
      expect(normal.reversed).toBe(false);
      expect(reversed.reversed).toBe(true);
      expect(reversed.pageCount).toBe(normal.pageCount + (normal.pageCount % 2));
      if (normal.pageCount % 2 === 1) {
        odd++;
        expect(reversed.blankPagesAdded).toBe(normal.blankPagesAdded + 1);
        expect(reversed.warnings.find((w) => w.code === 'reverse-order')?.message).toContain('A blank page was added at the end of the book to make the page count even.');
        const first = pageText(reversed.pdfPath, 1);
        if (first !== null) expect(first.trim()).toBe('');
      }
    }
    // With and without the blank last page, one of the two counts is odd.
    expect(odd).toBe(1);
  }, 240000);
});

describe('an interior PDF of your own for a Hebrew book', () => {
  let source = '';
  beforeAll(async () => {
    if (!haveTypst) return;
    // 45 pages in reading order, each with its page number, made by "the typesetter".
    const dir = `${parent}/supplied`;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${dir}/own.typ`, [
      '#set page(width: 5.5in, height: 8.5in, margin: (inside: 0.8in, outside: 0.6in, y: 0.8in))',
      '#for i in range(1, 46) [',
      '  Page #i of the book.',
      '  #if i < 45 { pagebreak() }',
      ']',
    ].join('\n'));
    const res = await host.runTool('typst', ['compile', '--ignore-system-fonts', 'own.typ', 'own.pdf'], { cwd: dir, timeoutMs: 120_000 });
    if (res.code !== 0) throw new Error(res.stderr);
    source = `${dir}/own.pdf`;
  }, 120000);

  it('is copied in its own order with a warning, until you ask for the reverse order; then the copy for IngramSpark is reversed', async () => {
    if (!haveTypst) return;
    const chosen = await chooseOwnInterior(ctx, 'paperback', source);
    expect(chosen.ok, chosen.problem).toBe(true);
    const asIs = await exportInterior(ctx, { formatId: 'paperback', platform: 'ingramspark' });
    expect(asIs.reversed).toBe(false);
    expect(asIs.warnings.find((w) => w.code === 'own-page-order')?.message).toMatch(/the app can make the copy for IngramSpark in reverse order/);
    const before = await preflightInteriorFile(ctx, asIs, 'ingramspark');
    expect(before.checks.find((c) => c.id === 'build-own-page-order')).toMatchObject({ title: 'Page order', status: 'warn' });

    await setOwnInteriorReversed(ctx, 'paperback', true);
    expect(getFormat(ctx.project.book, 'paperback').ownInterior?.reverseForPrinter).toBe(true);
    const reversed = await exportInterior(ctx, { formatId: 'paperback', platform: 'ingramspark' });
    expect(reversed.reversed).toBe(true);
    expect(reversed.pageCount % 2).toBe(0);
    expect(reversed.warnings.some((w) => w.code === 'own-page-order')).toBe(false);
    expect(reversed.own?.changes.join(' ')).toContain('The pages were put in reverse order, as IngramSpark asks for a book read from right to left');
    // The first page of the file is the blank last page of the book; the last page of the file is page 1.
    const first = pageText(reversed.pdfPath, 1);
    const last = pageText(reversed.pdfPath, reversed.pageCount);
    if (first !== null && last !== null) {
      expect(first.trim()).toBe('');
      expect(last).toContain('Page 1 of the book.');
    }
    const after = await preflightInteriorFile(ctx, reversed, 'ingramspark');
    expect(after.checks.find((c) => c.id === 'last-page')?.status).toBe('pass');
    expect(after.checks.some((c) => c.id === 'build-own-page-order')).toBe(false);
    // KDP keeps the reading order.
    const kdp = await exportInterior(ctx, { formatId: 'paperback', platform: 'kdp' });
    expect(kdp.reversed).toBe(false);
    if (pageText(kdp.pdfPath, 1) !== null) expect(pageText(kdp.pdfPath, 1)).toContain('Page 1 of the book.');
    // Back to typesetting, for anything that runs after.
    getFormat(ctx.project.book, 'paperback').ownInterior!.use = false;
    await ctx.project.saveBook();
  }, 180000);
});
