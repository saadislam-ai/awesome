import { describe, expect, it } from 'vitest';
import type { Check, ExportRecord, PreflightReport } from '@borderless/core';
import { collectTodos, coverSkip, pictureAskedFor, staleParts, type UploadFile } from '../src/views/exportTodos';
import { placeOf } from '../src/ui/checkPlaces';
import type { ExportJob } from '../src/views/exportRun';

const job = (key: string): ExportJob => ({ key, label: key, made: null, build: async () => ({ record: { file: '', ok: true, reports: [] } }) });
const file = (key: string, name: string): UploadFile => ({ key, name, job: job(key) });

function report(kind: PreflightReport['kind'], formatId: string, platform: string, checks: Check[]): PreflightReport {
  const counts = { pass: 0, info: 0, warn: 0, fail: 0 };
  for (const c of checks) counts[c.status]++;
  return { target: 'x', kind, platform, formatId, checks, counts, ready: counts.fail === 0, createdAt: '2026-12-14T00:00:00Z' } as PreflightReport;
}

function record(key: string, opts: Partial<ExportRecord> = {}): ExportRecord {
  return { key, file: `exports/${key}.pdf`, builtAt: '2026-12-14T02:22:00Z', ok: true, reports: [], ...opts };
}

const typo: Check = { id: 'isbn', group: 'book', title: 'ISBN', status: 'fail', detail: 'The ISBN "9781234567890" is not valid. The check digit is wrong (the last digit should be 7).', fix: 'Correct it under Book, Formats.' };
const barcodeTypo: Check = { id: 'build-barcode-isbn', group: 'cover', title: 'Barcode', status: 'fail', detail: 'The paperback ISBN has a typing mistake (the last digit should be 7), so the cover file is not made.' };
const noIsbn: Check = { id: 'isbn', group: 'book', title: 'ISBN', status: 'fail', detail: 'No ISBN. IngramSpark needs your own ISBN before you can upload.', fix: 'Choose one of your ISBNs under Publish, ISBNs.' };
const smallCover = (w: number, h: number): Check => ({
  id: 'cover', group: 'cover', title: 'Cover picture', status: 'warn',
  detail: `The front picture "front.png" is 800 x 1280 pixels. To fill the ${w} x ${h} pixel ebook cover it was enlarged 2 times.`,
  fix: `Use a larger original picture: at least ${w} x ${h} pixels. Choose it as the front picture on the Cover screen, then build the ebook again.`,
});

describe('the Before you upload card', () => {
  it('counts a file as not built only when nothing says why', () => {
    const files = [file('interior:paperback:kdp', 'Amazon KDP: inside pages (interior)'), file('cover:paperback:kdp', 'Amazon KDP: cover')];
    // The cover was refused by its checks: its checks say why, so it is not "not built".
    const records = { 'cover:paperback:kdp': record('cover:paperback:kdp', { file: '', ok: false, reports: [report('cover', 'paperback', 'kdp', [barcodeTypo])] }) };
    const { must, built } = collectTodos(files, records, null);
    expect(built).toBe(0);
    const notBuilt = must.find((t) => t.id === 'not-built')!;
    expect(notBuilt.title).toBe('Not built yet');
    expect(notBuilt.files).toEqual(['Amazon KDP: inside pages (interior)']);
    expect(notBuilt.jobsLabel).toBe('Build it');
  });

  it('shows a mistyped ISBN once, for the inside pages and the cover it stops', () => {
    const files = [file('i', 'Amazon KDP: inside pages (interior)'), file('c', 'Amazon KDP: cover'), file('j', 'IngramSpark: inside pages (interior)')];
    const records = {
      i: record('i', { reports: [report('interior', 'paperback', 'kdp', [typo])] }),
      c: record('c', { file: '', ok: false, reports: [report('cover', 'paperback', 'kdp', [barcodeTypo])] }),
      j: record('j', { reports: [report('interior', 'paperback', 'ingramspark', [typo])] }),
    };
    const { must } = collectTodos(files, records, null);
    expect(must).toHaveLength(1);
    expect(must[0].detail).toBe(typo.detail);
    expect(must[0].files).toEqual(['Amazon KDP: inside pages (interior)', 'Amazon KDP: cover', 'IngramSpark: inside pages (interior)']);
    expect(placeOf(must[0].check!, must[0].report!)?.go?.field).toBe('edition.paperback.isbn');
  });

  it('keeps the same words about two formats apart when each has its own place to put it right', () => {
    const files = [file('j', 'IngramSpark: inside pages (interior)'), file('e', 'Ebook file (EPUB)')];
    const records = {
      j: record('j', { reports: [report('interior', 'paperback', 'ingramspark', [noIsbn])] }),
      e: record('e', { reports: [report('epub', 'ebook', 'ingramspark', [noIsbn])] }),
    };
    const { must } = collectTodos(files, records, null);
    expect(must.map((t) => placeOf(t.check!, t.report!)?.go?.field)).toEqual(['publish.isbn.paperback', 'publish.isbn.ebook']);
  });

  it('merges the same words about two files of one format', () => {
    const files = [file('a', 'Amazon KDP: inside pages (interior)'), file('b', 'IngramSpark: inside pages (interior)')];
    const margin: Check = { id: 'margin-inside', group: 'margins', title: 'Inside (gutter) margin', status: 'fail', detail: 'Too close to the spine on page 3.' };
    const records = {
      a: record('a', { reports: [report('interior', 'paperback', 'kdp', [margin])] }),
      b: record('b', { reports: [report('interior', 'paperback', 'ingramspark', [margin])] }),
    };
    const { must } = collectTodos(files, records, null);
    expect(must).toHaveLength(1);
    expect(must[0].files).toHaveLength(2);
  });

  it('shows a cover picture too small for two stores once, asking for the larger size', () => {
    const files = [file('e', 'Ebook file (EPUB)')];
    const records = { e: record('e', { reports: [report('epub', 'ebook', 'draft2digital', [smallCover(1600, 2400)]), report('epub', 'ebook', 'kdp', [smallCover(1600, 2560)])] }) };
    const { must, optional } = collectTodos(files, records, null);
    expect(must).toEqual([]);
    expect(optional).toHaveLength(1);
    expect(optional[0].fix).toMatch(/at least 1600 x 2560 pixels/);
    expect(pictureAskedFor(smallCover(1600, 2560))).toBe(1600 * 2560);
    expect(pictureAskedFor({ ...smallCover(1600, 2560), fix: 'Use a larger original picture: at least 1,750 x 2,625 pixels.' })).toBe(1750 * 2625);
    expect(pictureAskedFor(noIsbn)).toBe(0);
  });

  it('says which built files are out of date, but not a file that was not made', () => {
    const made = record('a', { stamp: { text: 't1', settings: 's1' } });
    const refused = record('b', { file: '', ok: false, stamp: { text: 't1', settings: 's1' } });
    const now = { text: 't2', settings: 's1', cover: 'c', files: 'f' };
    expect(staleParts(made, now)).toEqual(['text']);
    expect(staleParts(refused, now)).toEqual([]);
    const { must } = collectTodos([file('a', 'Amazon KDP: inside pages (interior)')], { a: made }, now);
    expect(must[0]).toMatchObject({ id: 'stale', title: 'The book has changed since these files were built', jobsLabel: 'Build them again' });
  });
});

describe('a cover built in the same run as its inside pages', () => {
  const interior = 'interior:paperback:kdp';
  it('is not built when no file of the inside pages was made, and the reason is not the page count', () => {
    const missing: Check = { id: 'build-missing-image', group: 'book', title: 'Missing picture', status: 'fail', detail: 'The picture "images/horizon.png" was not found in the book folder.' };
    const why = coverSkip(record(interior, { file: '', ok: false, reports: [report('interior', 'paperback', 'kdp', [missing])], facts: { pages: 0 } }));
    expect(why).toMatch(/no file of the inside pages was made/);
    expect(why).not.toMatch(/page count/);
  });

  it('waits for a page count the platform prints, and is built when all is well', () => {
    const few: Check = { id: 'page-count', group: 'pages', title: 'Page count', status: 'fail', detail: 'The book has 8 pages.' };
    expect(coverSkip(record(interior, { ok: false, reports: [report('interior', 'paperback', 'kdp', [few])], facts: { pages: 8 } }))).toMatch(/page count/);
    expect(coverSkip(record(interior, { facts: { pages: 204 } }))).toBeNull();
    expect(coverSkip(record(interior, { failure: { text: 'Typst could not be started.' } }))).toMatch(/could not be made/);
  });
});

describe('a page count the platform will not print, on Export', () => {
  it('is one thing to do, whether the inside pages or a cover built on the Cover screen say so', () => {
    const few: Check = { id: 'page-count', group: 'pages', title: 'Page count', status: 'fail', detail: 'The book has 6 pages. Amazon KDP needs at least 24 pages.' };
    const inside: Check = { id: 'inside-page-count', group: 'pages', title: 'Inside pages', status: 'fail', detail: 'The cover is fine, but the inside pages are too few to print.' };
    const files = [file('interior:paperback:kdp', 'Amazon KDP: inside pages'), file('cover:paperback:kdp:paperback', 'Amazon KDP: cover')];
    const records = {
      'interior:paperback:kdp': record('interior:paperback:kdp', { ok: false, reports: [report('interior', 'paperback', 'kdp', [few])] }),
      'cover:paperback:kdp:paperback': record('cover:paperback:kdp:paperback', { reports: [report('cover', 'paperback', 'kdp', [inside])] }),
    };
    const { must } = collectTodos(files, records, null);
    expect(must).toHaveLength(1);
    expect(must[0]).toMatchObject({ title: 'Page count', files: ['Amazon KDP: inside pages', 'Amazon KDP: cover'] });
  });
});

describe('covers held back by their inside pages, on Export', () => {
  it('are one thing to do, with the reason as a sentence of its own', () => {
    const skipped = 'Not built, because no file of the inside pages was made. Put right what their checks show, then build them again.';
    const files = [file('cover:paperback:kdp:paperback', 'Amazon KDP: cover'), file('cover:paperback:ingramspark:paperback', 'IngramSpark: cover')];
    const records = Object.fromEntries(files.map((f) => [f.key, record(f.key, { file: '', ok: false, skipped })]));
    const { must } = collectTodos(files, records, null);
    expect(must).toEqual([expect.objectContaining({ title: 'Not built', detail: 'Because no file of the inside pages was made. Put right what their checks show, then build them again.', files: ['Amazon KDP: cover', 'IngramSpark: cover'] })]);
  });
});
