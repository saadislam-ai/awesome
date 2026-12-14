/** The copy of unsaved text kept on this computer: kept by the book's id, so it survives a moved book folder. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dropUnsavedCopy, keepUnsavedCopy, readUnsavedCopy, unsavedKey } from '../src/editor/unsaved';

class MemoryStore {
  items = new Map<string, string>();
  get length() { return this.items.size; }
  key(i: number) { return [...this.items.keys()][i] ?? null; }
  getItem(k: string) { return this.items.get(k) ?? null; }
  setItem(k: string, v: string) { this.items.set(k, String(v)); }
  removeItem(k: string) { this.items.delete(k); }
  clear() { this.items.clear(); }
}

const g = globalThis as { localStorage?: unknown };
let mem: MemoryStore;
beforeEach(() => { mem = new MemoryStore(); g.localStorage = mem; });
afterEach(() => { delete g.localStorage; });

const book = { dir: '/Users/me/Books/The Salt Road', book: { id: 'bk_salt' } };
const moved = { dir: '/Volumes/Spare/The Salt Road', book: { id: 'bk_salt' } };

describe('the copy of unsaved text', () => {
  it('is kept under the book id, so it is found after the folder moved', () => {
    expect(unsavedKey(book, 'ch1')).toBe('borderless:unsaved:book:bk_salt|ch1');
    keepUnsavedCopy(book, 'ch1', 'The river rose.');
    expect(readUnsavedCopy(moved, 'ch1')?.text).toBe('The river rose.');
  });

  it('still reads a copy an earlier version kept under the folder, and replaces it', () => {
    mem.setItem(`borderless:unsaved:${book.dir}|ch2`, JSON.stringify({ text: 'Old copy.', at: 1 }));
    expect(readUnsavedCopy(book, 'ch2')).toEqual({ text: 'Old copy.', at: 1 });
    keepUnsavedCopy(book, 'ch2', 'New copy.');
    expect(mem.getItem(`borderless:unsaved:${book.dir}|ch2`)).toBeNull();
    expect(readUnsavedCopy(book, 'ch2')?.text).toBe('New copy.');
  });

  it('removes both copies once the text is saved', () => {
    mem.setItem(`borderless:unsaved:${book.dir}|ch3`, JSON.stringify({ text: 'Old copy.', at: 1 }));
    keepUnsavedCopy({ dir: '/elsewhere', book: { id: 'bk_salt' } }, 'ch3', 'New copy.');
    dropUnsavedCopy(book, 'ch3');
    expect(readUnsavedCopy(book, 'ch3')).toBeNull();
    expect(mem.length).toBe(0);
  });

  it('keeps a book without an id under its folder, and does nothing without a store', () => {
    expect(unsavedKey({ dir: '/b', book: { id: '' } }, 'ch1')).toBe('borderless:unsaved:/b|ch1');
    delete g.localStorage;
    keepUnsavedCopy(book, 'ch1', 'text');
    expect(readUnsavedCopy(book, 'ch1')).toBeNull();
  });
});
