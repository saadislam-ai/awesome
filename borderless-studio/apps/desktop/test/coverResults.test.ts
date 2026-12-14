/** Pictures made on the Cover screen are marked once the design changes after them. */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BookSchema, parsePlatformSpec, summarise, verdictText } from '@borderless/core';
import { coverChecks, coverTarget, formatChanged, insidePagesCheck, madePictureState, withInsidePages } from '../src/views/coverResults';

describe('the inside pages a print cover wraps', () => {
  const kdp = parsePlatformSpec(fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'specs', 'kdp.json'), 'utf8')).value!;
  const paperback = BookSchema.parse({ id: 'bk_c', title: 'T', formats: [{ id: 'paperback', type: 'paperback', label: 'Paperback', trim: '5.5x8.5', paper: 'cream', platforms: ['kdp'] }] }).formats[0];
  const passed = summarise('Paperback cover for Amazon KDP', 'cover', 'kdp', 'paperback', [{ id: 'cover-size', group: 'cover', title: 'Size', status: 'pass', detail: 'Right size.' }]);

  it('is not ready to upload when the platform will not print so few pages', () => {
    const inside = insidePagesCheck(kdp, paperback, 8)!;
    expect(inside.status).toBe('fail');
    expect(inside.detail).toMatch(/^The cover is fine, but the inside pages are too few to print: the book has 8 pages and Amazon KDP prints 24 to /);
    const shown = withInsidePages(passed, inside);
    expect(passed.ready).toBe(true);
    expect(shown.ready).toBe(false);
    expect(shown.checks.map((c) => c.id)).toEqual(['inside-page-count', 'cover-size']);
  });

  it('adds nothing when the page count can be printed or is not known', () => {
    expect(insidePagesCheck(kdp, paperback, 204)).toBeNull();
    expect(insidePagesCheck(kdp, paperback, 0)).toBeNull();
    expect(withInsidePages(passed, null)).toBe(passed);
  });

  it('gives Export and Ready? the same verdict as the Cover screen for a cover of a book too thin to print', () => {
    // The report the Cover screen shows and Export keeps (the cover was built at 6 pages).
    const kept = coverChecks(kdp, paperback, { ok: true, plan: { pages: 6 } }, passed);
    expect(kept.ready).toBe(false);
    expect(verdictText(kept)).toBe('Not ready: 1 problem to fix before you upload.');
    expect(coverChecks(kdp, paperback, { ok: true, plan: { pages: 204 } }, passed)).toBe(passed);
    // A cover that was not made says why on its own; the inside pages are not added to it.
    expect(coverChecks(kdp, paperback, { ok: false, plan: { pages: 6 } }, passed)).toBe(passed);
  });
});

describe('a picture made on the Cover screen', () => {
  const paperback = coverTarget('paperback', 'kdp', 'wrap');

  it('is up to date until the next change', () => {
    expect(madePictureState({ changes: 2, target: paperback }, { changes: 2, target: paperback })).toBe('current');
  });

  it('says it was built before the last change once the design changes', () => {
    expect(madePictureState({ changes: 2, target: paperback }, { changes: 3, target: paperback })).toBe('before');
    expect(madePictureState({ changes: 0, target: '' }, { changes: 1, target: '' })).toBe('before');
  });

  it('is not shown for another format, platform or kind of cover', () => {
    expect(paperback).toBe('paperback|kdp|wrap');
    expect(madePictureState({ changes: 2, target: paperback }, { changes: 2, target: coverTarget('hardcover', 'ingramspark', 'dust-jacket') })).toBe('hidden');
    expect(coverTarget(undefined, null, null)).toBe('||');
  });
});

describe('a change to the format shown', () => {
  it('counts when the size, paper or ISBN of the same format changes', () => {
    expect(formatChanged({ id: 'paperback', key: '["5.5x8.5","cream"]' }, { id: 'paperback', key: '["6x9","cream"]' })).toBe(true);
  });

  it('does not count when another format or the ebook is chosen', () => {
    expect(formatChanged({ id: 'paperback', key: '["5.5x8.5"]' }, { id: 'hardcover', key: '["6x9"]' })).toBe(false);
    expect(formatChanged({ id: 'paperback', key: '["5.5x8.5"]' }, { id: 'paperback', key: '' })).toBe(false);
    expect(formatChanged({ id: 'paperback', key: '' }, { id: 'paperback', key: '["5.5x8.5"]' })).toBe(false);
  });
});
