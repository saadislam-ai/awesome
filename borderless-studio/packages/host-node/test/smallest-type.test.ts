/**
 * No printed type under 7 pt, the smallest that print on demand printers
 * ask for: in a book set at 8 pt, the text of tables, captions, call-out
 * boxes, code, notes, raised and lowered figures, small capitals and the
 * running heads would otherwise fall below it.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { bundledSpecsDir, createBook, designFromTemplate, encodePng, exportInterior, inspectPdf, loadSpecs, type BuildContext } from '@borderless/core';
import { NodeHost } from '../src/nodeHost';

const host = new NodeHost();
let tmp: string;
let haveTypst = false;
let ctx: BuildContext;

const PARA = 'The keeper climbed the stairs at dusk and lit the lamp, as she had every evening since the spring, and the beam went out over the water.';
const SMALL_THINGS = [
  'A paragraph with `inline code`, water as H:sub[2]O, the area as m:sup[2] and :sc[a few small capitals] in it.[^1]',
  '',
  '| Port | Day of the week |',
  '|---|---|',
  '| Khulna `K-1` | Tuesday |',
  '| Chittagong | Thursday |',
  '',
  '::image[A caption under the picture, in italics]{src="images/map.png" width="50%"}',
  '',
  ':::note[Remember this]',
  'Text in a box, with `code` in it.',
  ':::',
  '',
  '```',
  'a block of code, set in the typewriter face',
  '```',
  '',
  '[^1]: A footnote with `code` and :sc[small capitals] in it.',
].join('\n');

beforeAll(async () => {
  haveTypst = (await host.toolInfo('typst')).found;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bstudio-smalltype-')).replace(/\\/g, '/');
  const { resources } = await host.paths();
  const project = await createBook(host, { parentDir: tmp, title: 'The Lamp at Dusk', author: 'Ann Writer', genre: 'nonfiction' });
  const body = project.binder.roots.find((r) => r.role === 'body')!;
  for (const child of [...(body.children ?? [])]) await project.removeNode(child.id);
  // Long enough for the page count Amazon KDP asks for.
  for (let c = 0; c < 5; c++) {
    const rest = Array.from({ length: 70 }, () => PARA).join('\n');
    await project.addNode(body.id, { type: 'chapter', kind: 'chapter', title: `The lamp ${c + 1}`, numbered: true, text: `${c === 0 ? `${SMALL_THINGS}\n\n` : ''}${rest}\n` });
  }
  fs.mkdirSync(path.join(project.dir, 'images'), { recursive: true });
  const [w, h] = [300, 200];
  fs.writeFileSync(path.join(project.dir, 'images', 'map.png'), encodePng({ width: w, height: h, channels: 1, data: new Uint8Array(w * h).fill(90) }));
  const design = designFromTemplate('literary');
  design.fontSizePt = 8;
  // A face without small capitals of its own: they are made from smaller capitals, 0.8 of the text around them.
  design.bodyFont = 'Libre Baskerville';
  design.runningHeads = { ...design.runningHeads, enabled: true, style: 'smallcaps', sizePt: 6.5, verso: 'title', recto: 'title' };
  design.folio = { ...design.folio, sizePt: 6 };
  project.book.design = design;
  project.book.formats.find((f) => f.id === 'paperback')!.platforms = ['kdp'];
  await project.saveBook();
  ctx = { host, project, specs: await loadSpecs(host, bundledSpecsDir(resources)), resourcesDir: resources };
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('the smallest printed type', () => {
  it('is never under 7 pt in a book set at 8 pt', async () => {
    if (!haveTypst) return;
    const pdf = await exportInterior(ctx, { formatId: 'paperback', platform: 'kdp', outFile: `${tmp}/out/interior.pdf` });
    expect(pdf.ok).toBe(true);
    const report = await inspectPdf(new Uint8Array(fs.readFileSync(pdf.pdfPath)));
    const sizes = report.pages.map((p) => p.minFontPt).filter((s): s is number => s !== null);
    expect(sizes.length).toBeGreaterThan(5);
    const small = report.pages.filter((p) => p.minFontPt !== null && p.minFontPt < 6.99).map((p) => `page ${p.number}: ${p.minFontPt} pt`);
    expect(small).toEqual([]);
    // The body itself is 8 pt, so the smallest type is close to 7 pt, not larger by accident.
    expect(Math.min(...sizes)).toBeLessThan(8);
  }, 180_000);
});
