/** Pictures made on the Cover screen are marked once the design changes after them. */
import { describe, expect, it } from 'vitest';
import { coverTarget, formatChanged, madePictureState } from '../src/views/coverResults';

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
