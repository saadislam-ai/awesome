import { describe, expect, it } from 'vitest';
import { cleanMemory, recall, remember } from '../src/state/bookMemory';

describe('screen choices remembered for each book', () => {
  it('keeps a choice per book and reads it back', () => {
    let m = remember({}, 'b1', 'tab:book', 'design');
    m = remember(m, 'b2', 'tab:book', 'editions');
    m = remember(m, 'b1', 'tab:publish', 'listing');
    expect(recall(m, 'b1', 'tab:book', 'details')).toBe('design');
    expect(recall(m, 'b1', 'tab:publish', 'prices')).toBe('listing');
    expect(recall(m, 'b2', 'tab:book', 'details')).toBe('editions');
    expect(recall(m, 'b3', 'tab:book', 'details')).toBe('details');
  });

  it('never changes the memory it was given', () => {
    const before = { b1: { x: 1 } };
    const after = remember(before, 'b1', 'x', 2);
    expect(before.b1.x).toBe(1);
    expect(after.b1.x).toBe(2);
  });

  it('forgets the books used longest ago beyond the limit, and removes a choice set to undefined', () => {
    let m = {};
    for (let i = 0; i < 5; i++) m = remember(m, `b${i}`, 'k', i, 3);
    expect(Object.keys(m)).toEqual(['b2', 'b3', 'b4']);
    m = remember(m, 'b2', 'k', 9, 3);
    expect(Object.keys(m)).toEqual(['b3', 'b4', 'b2']);
    m = remember(m, 'b2', 'k', undefined, 3);
    expect(recall(m, 'b2', 'k', 'none')).toBe('none');
  });

  it('falls back when a value has the wrong type or the file is damaged', () => {
    expect(recall({ b1: { flag: 'yes' } }, 'b1', 'flag', false)).toBe(false);
    expect(cleanMemory(['x'])).toEqual({});
    expect(cleanMemory({ b1: 'x', b2: { a: 1 } })).toEqual({ b2: { a: 1 } });
    expect(cleanMemory(null)).toEqual({});
  });
});
