/**
 * No type under 7 pt on the spine: Amazon KDP asks for at least 7 pt on a
 * cover, and the app keeps the same floor where a platform states none. On a
 * thin book the parts that would be smaller are left off (the imprint first,
 * then the author's name), or the spine stays blank, and the cover check
 * measures the smallest type in the finished file.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { bundledSpecsDir, coverGeometry, createBook, exportCover, inspectPdf, loadSpecs, preflightCoverFile, type BuildContext } from '@borderless/core';
import { NodeHost } from '../src/nodeHost';

const host = new NodeHost();
let tmp: string;
let haveTypst = false;
let ctx: BuildContext;
let formatId: string;

beforeAll(async () => {
  haveTypst = (await host.toolInfo('typst')).found;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bstudio-spinetype-')).replace(/\\/g, '/');
  const { resources } = await host.paths();
  const project = await createBook(host, { parentDir: tmp, title: 'Letters from the Harbour Master', author: 'Ann Writer', genre: 'novel' });
  const paperback = project.book.formats.find((f) => f.type === 'paperback')!;
  paperback.platforms = ['kdp', 'ingramspark'];
  paperback.paper = 'cream';
  // IngramSpark needs a barcode on the cover, drawn from the ISBN.
  paperback.isbn = '9781234567897';
  formatId = paperback.id;
  await project.saveBook();
  ctx = { host, project, specs: await loadSpecs(host, bundledSpecsDir(resources)), resourcesDir: resources };
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('the spine of a thin book', () => {
  it('has no room for 7 pt type below about 88 pages on cream paper at KDP', () => {
    const kdp = ctx.specs.platforms.kdp!;
    const fmt = ctx.project.book.formats.find((f) => f.id === formatId)!;
    const thin = coverGeometry(kdp, fmt, 84).geometry!;
    expect(thin.spineTextAllowed).toBe(false);
    expect(thin.spineTextReason).toMatch(/smaller than 7 pt/);
    const wide = coverGeometry(kdp, fmt, 88).geometry!;
    expect(wide.spineTextAllowed).toBe(true);
    expect(wide.spineTypePt!).toBeGreaterThanOrEqual(7);
  });

  it('keeps the same 7 pt floor at IngramSpark, which states no minimum', () => {
    // IngramSpark gives the spine width in its cover template: 0.15 in for 60 pages, 0.2 in for 90 pages.
    const ingram = ctx.specs.platforms.ingramspark!;
    const fmt = ctx.project.book.formats.find((f) => f.id === formatId)!;
    const thin = coverGeometry(ingram, fmt, 60, { templateSpineIn: 0.15 }).geometry!;
    expect(thin.spineTextAllowed).toBe(false);
    expect(thin.spineTextReason).toMatch(/smaller than 7 pt, the smallest the app prints/);
    const wide = coverGeometry(ingram, fmt, 90, { templateSpineIn: 0.2 }).geometry!;
    expect(wide.spineTextAllowed).toBe(true);
    expect(wide.minTypePt).toBe(7);
    expect(wide.spineTypePt!).toBeGreaterThanOrEqual(7);
  });

  for (const pages of [84, 92, 104, 160]) {
    it(`prints nothing under 7 pt on a KDP cover of ${pages} pages`, async () => {
      if (!haveTypst) return;
      const platform = 'kdp' as const;
      const target = { formatId, platform, pages };
      const cover = await exportCover(ctx, { ...target, outFile: `${tmp}/out/${platform}-${pages}.pdf` });
      expect(cover.ok, JSON.stringify(cover.warnings)).toBe(true);
      const report = await inspectPdf(new Uint8Array(fs.readFileSync(cover.pdfPath)));
      expect(report.pages[0].minFontPt).not.toBeNull();
      expect(report.pages[0].minFontPt!).toBeGreaterThanOrEqual(6.99);
      const pre = await preflightCoverFile(ctx, cover, target);
      expect(pre.checks.find((c) => c.id === 'font-size')!.status).toBe('pass');
      if (pages === 92) {
        // Room for the title at 7 pt, not for the smaller author's name and imprint: both are left off, with a note.
        const note = cover.warnings.find((w) => w.code === 'spine-text-part');
        expect(note?.message).toMatch(/author's name and the imprint/);
        expect(pre.checks.some((c) => c.id === 'spine-text-part')).toBe(true);
      }
      if (pages === 160) expect(cover.warnings.some((w) => w.code === 'spine-text-part')).toBe(false);
    }, 120_000);
  }
});
