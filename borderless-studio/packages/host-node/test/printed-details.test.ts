/**
 * Details of the printed page that are easy to lose: the opening quotation
 * mark of a chapter that starts with speech and a drop capital, the short
 * title for the tops of pages, a running head that must stay on one line,
 * chapter numbers in capitals, and type that never prints below 7 pt.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { bundledSpecsDir, createBook, designFromTemplate, exportInterior, imageInfo, loadSpecs, ownInteriorPagePictures, type BuildContext } from '@borderless/core';
import { NodeHost } from '../src/nodeHost';

const host = new NodeHost();
const parent = path.join(os.tmpdir(), `borderless-printed-${process.pid}`).replace(/\\/g, '/');
let haveTypst = false;
let ctx: BuildContext;

interface Item { str: string; y: number; size: number }

async function pages(file: string): Promise<Item[][]> {
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise;
  const out: Item[][] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const tc = await (await doc.getPage(n)).getTextContent();
    out.push(tc.items
      .filter((i) => 'str' in i && i.str.trim() !== '')
      .map((i) => {
        const t = (i as { transform: number[] }).transform;
        return { str: (i as { str: string }).str, y: Math.round(t[5] * 10) / 10, size: Math.round(Math.hypot(t[2], t[3]) * 100) / 100 };
      }));
  }
  await doc.destroy();
  return out;
}

const OPENING = '\u201CIt was never about the money,\u201D she said, and stood at the window.';
const PARA = 'The keeper climbed the stairs at dusk and lit the lamp, as she had every evening since the spring, and the beam went out over the water.';

beforeAll(async () => {
  haveTypst = (await host.toolInfo('typst')).found;
  const resources = (await host.paths()).resources;
  const project = await createBook(host, { parentDir: parent, title: 'The Salt Road', author: 'Ann Writer', genre: 'novel', trim: '5.5x8.5', paper: 'cream' });
  const body = project.binder.roots.find((r) => r.role === 'body')!;
  for (const child of [...(body.children ?? [])]) await project.removeNode(child.id);
  for (let c = 0; c < 2; c++) {
    const chapter = await project.addNode(body.id, { type: 'chapter', kind: 'chapter', title: `The river ${c + 1}`, numbered: true });
    const rest = Array.from({ length: 24 }, () => PARA).join('\n\n');
    const text = c === 0 ? `${OPENING}\n\n${rest}\n\nA note at the foot of the page.[^1]\n\n[^1]: A footnote, never smaller than 7 pt.\n` : `${rest}\n`;
    await project.addNode(chapter.id, { type: 'doc', kind: 'scene', title: 'Scene', text });
  }
  const design = designFromTemplate('literary');
  design.fontSizePt = 9;
  design.chapterOpener.numberCase = 'upper';
  design.chapterOpener.numberStyle = 'chapter-words';
  design.chapterOpener.dropCap = { enabled: true, lines: 3 };
  design.runningHeads = { ...design.runningHeads, enabled: true, verso: 'title', recto: 'title' };
  project.book.design = design;
  project.book.formats.find((f) => f.id === 'paperback')!.platforms = ['kdp'];
  await project.saveBook();
  ctx = { host, project, specs: await loadSpecs(host, bundledSpecsDir(resources)), resourcesDir: resources };
});

afterAll(() => {
  fs.rmSync(parent, { recursive: true, force: true });
});

async function build(name: string): Promise<Item[][]> {
  await ctx.project.saveBook();
  const pdf = await exportInterior(ctx, { formatId: 'paperback', platform: 'kdp', outFile: `${parent}/out/${name}.pdf` });
  return pages(pdf.pdfPath);
}

describe('the printed page', () => {
  it('keeps the opening quotation mark beside the drop capital, prints chapter numbers in capitals, and the short title at the tops of pages', async () => {
    if (!haveTypst) return;
    ctx.project.book.runningTitle = 'Salt Road';
    const all = await build('short');
    const opener = all.find((p) => p.some((i) => i.str.includes('CHAPTER ONE')));
    expect(opener, 'a chapter opening page with CHAPTER ONE').toBeDefined();
    // The quotation mark is printed on the opening page, before the drop capital.
    const strs = opener!.map((i) => i.str).join('|');
    expect(strs).toMatch(/\u201C\|?I/);
    // Running heads carry the short title, never the full one.
    const heads = all.flatMap((p) => p.filter((i) => /Salt Road/i.test(i.str) && i.size < 10));
    expect(heads.length).toBeGreaterThan(0);
    expect(heads.every((h) => h.str.trim().toLowerCase() === 'salt road')).toBe(true);
    // Nothing prints below 7 pt, footnotes and their numbers included (the body is 9 pt).
    const smallest = Math.min(...all.flat().map((i) => i.size));
    expect(smallest).toBeGreaterThanOrEqual(6.99);
  }, 120_000);

  it('keeps a long title at the tops of pages on one line, cut at a whole word', async () => {
    if (!haveTypst) return;
    ctx.project.book.runningTitle = '';
    ctx.project.book.title = 'The Salt Road: A Novel of the River Mouth, the Night Market, the Customs House and the Long White Road That Runs from Khulna';
    const all = await build('long');
    const page = all.find((p) => p.some((i) => i.str.includes('\u2026')));
    expect(page, 'a page whose running head ends with an ellipsis').toBeDefined();
    const head = page!.filter((i) => i.str.includes('\u2026') || /^the salt road/i.test(i.str));
    // One line: every piece of the head sits on the same baseline.
    expect(new Set(head.map((i) => i.y)).size).toBe(1);
    expect(head.map((i) => i.str).join(' ')).not.toMatch(/[,;:]\s*\u2026/);
  }, 120_000);
});

describe('the page preview of a format that prints an interior PDF of your own', () => {
  it('draws the asked pages of that PDF, in order, and leaves out pages the file does not have', async () => {
    if (!haveTypst) return;
    const dir = `${ctx.project.dir}/own-pdfs`;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${dir}/interior.typ`, '#set page(width: 5.5in, height: 8.5in)\n#for i in range(1, 6) [Page #i. #if i < 5 { pagebreak() }]\n');
    const made = await host.runTool('typst', ['compile', '--ignore-system-fonts', 'interior.typ', 'interior.pdf'], { cwd: dir, timeoutMs: 120_000 });
    expect(made.code).toBe(0);
    const res = await ownInteriorPagePictures(host, { projectDir: ctx.project.dir, pdf: 'own-pdfs/interior.pdf', pageCount: 5, from: 4, to: 7, ppi: 40 });
    expect(res.ok).toBe(true);
    expect(res.pages.map((p) => p.number)).toEqual([4, 5]);
    const size = imageInfo(fs.readFileSync(res.pages[0].path));
    // 5.5 x 8.5 in at 40 pixels per inch.
    expect(size.width).toBe(220);
    expect(size.height).toBe(340);
    const missing = await ownInteriorPagePictures(host, { projectDir: ctx.project.dir, pdf: 'own-pdfs/gone.pdf', pageCount: 5, from: 1, to: 2 });
    expect(missing.ok).toBe(false);
    expect(missing.problem).toMatch(/no longer in the book folder/);
  }, 120_000);
});
