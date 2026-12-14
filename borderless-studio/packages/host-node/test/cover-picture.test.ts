/**
 * A cover picture that is too small: the Cover screen and the check of the
 * finished cover file ask for the same size of picture, worked out by the
 * same function (cover/pictures.ts).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  bundledSpecsDir, createBook, encodePng, exportCover, frontPictureArea, loadCoverDesign, loadSpecs, pictureForDpi, pixelText, preflightCoverFile, printPictureNote, saveCoverDesign,
  type BuildContext,
} from '@borderless/core';
import { NodeHost } from '../src/nodeHost';

const host = new NodeHost();
let tmp: string;
let haveTypst = false;
let ctx: BuildContext;

beforeAll(async () => {
  haveTypst = (await host.toolInfo('typst')).found;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bstudio-coverpic-')).replace(/\\/g, '/');
  const { resources } = await host.paths();
  const project = await createBook(host, { parentDir: tmp, title: 'Dusk Harbour', author: 'A. Writer', genre: 'novel' });
  const paperback = project.book.formats.find((f) => f.type === 'paperback')!;
  paperback.platforms = ['kdp'];
  await project.saveBook();
  fs.mkdirSync(path.join(project.dir, 'images'), { recursive: true });
  const width = 600;
  const height = 900;
  const data = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) data.set([40 + (i % 97), 70, 120], i * 3);
  fs.writeFileSync(path.join(project.dir, 'images', 'dusk.png'), encodePng({ width, height, channels: 3, data }));
  const design = await loadCoverDesign(project);
  design.art.front = 'images/dusk.png';
  await saveCoverDesign(project, design);
  ctx = { host, project, specs: await loadSpecs(host, bundledSpecsDir(resources)), resourcesDir: resources };
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('the size of picture to use', () => {
  it('is worked out from the exact dots per inch, in the picture\'s own proportions', () => {
    expect(pictureForDpi({ widthPx: 600, heightPx: 900 }, 102.857142857, 300)).toEqual({ widthPx: 1750, heightPx: 2625 });
    // A figure read back from a PDF, a little off in the last places, gives the same answer.
    expect(pictureForDpi({ widthPx: 600, heightPx: 900 }, 102.8571, 300)).toEqual({ widthPx: 1750, heightPx: 2625 });
  });

  it('is the same on the Cover screen and in the check of the cover file', async () => {
    if (!haveTypst) return;
    const target = { formatId: ctx.project.book.formats.find((f) => f.type === 'paperback')!.id, platform: 'kdp' as const, pages: 200 };
    const cover = await exportCover(ctx, { ...target, outFile: `${tmp}/out/cover.pdf` });
    expect(cover.ok).toBe(true);
    const report = await preflightCoverFile(ctx, cover, target);
    const check = report.checks.find((c) => c.id === 'picture-dpi')!;
    expect(check.status).toBe('fail');
    const area = frontPictureArea(cover.plan.geometry!, await loadCoverDesign(ctx.project));
    const screen = printPictureNote('dusk.png', { widthPx: 600, heightPx: 900 }, area).text;
    const asked = /at least ([\d,]+ x [\d,]+ pixels)/.exec(screen)![1];
    expect(asked).toBe(pixelText({ widthPx: 1750, heightPx: 2625 }));
    expect(check.detail).toContain('A picture of 600 x 900 pixels prints at 103 dpi');
    expect(check.fix).toContain(`at least ${asked} instead of 600 x 900.`);
  }, 120_000);
});
