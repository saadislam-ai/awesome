import { describe, expect, it } from 'vitest';
import { addToList, toastDuration, wordCount } from '../src/state/toastRules';

describe('how long a message stays', () => {
  it('stays at least 6 seconds plus 1 second for every 8 words', () => {
    expect(wordCount('  one two  three ')).toBe(3);
    expect(toastDuration('ok', 'Snapshot saved.')).toBe(7000);
    expect(toastDuration('info', Array.from({ length: 48 }, () => 'word').join(' '))).toBe(12000);
    expect(toastDuration('warn', Array.from({ length: 49 }, () => 'word').join(' '))).toBe(13000);
    expect(toastDuration('ok', '')).toBe(6000);
  });

  it('gives a message with a button more time, and keeps failures until closed', () => {
    expect(toastDuration('ok', 'Snapshot saved.', { action: true })).toBe(10000);
    expect(toastDuration('fail', 'The book could not be saved.')).toBeNull();
    expect(toastDuration('info', 'Read this first.', { sticky: true })).toBeNull();
  });
});

describe('the list of messages', () => {
  it('replaces a repeated message instead of stacking it', () => {
    const a = { id: 1, kind: 'fail' as const, text: 'Not saved.' };
    const b = { id: 2, kind: 'ok' as const, text: 'Done.' };
    const r = addToList([a, b], { id: 3, kind: 'fail', text: 'Not saved.' });
    expect(r.list.map((t) => t.id)).toEqual([2, 3]);
    expect(r.removed).toEqual([1]);
  });

  it('keeps at most five, dropping the oldest that is not a failure first', () => {
    const list = [
      { id: 1, kind: 'fail' as const, text: 'f1' },
      { id: 2, kind: 'ok' as const, text: 'o2' },
      { id: 3, kind: 'ok' as const, text: 'o3' },
      { id: 4, kind: 'info' as const, text: 'i4' },
      { id: 5, kind: 'warn' as const, text: 'w5' },
    ];
    const r = addToList(list, { id: 6, kind: 'ok', text: 'o6' });
    expect(r.list.map((t) => t.id)).toEqual([1, 3, 4, 5, 6]);
    expect(r.removed).toEqual([2]);
  });
});
