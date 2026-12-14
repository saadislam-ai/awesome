/**
 * A document that could not be saved is remembered by the whole app, not
 * only by the Write screen: after leaving Write the list is still there, and
 * closing the window tries the saves again and stays open while one fails.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Project } from '@borderless/core';

type Guard = typeof import('../src/editor/closeGuard');
type Failed = typeof import('../src/state/failedSaves');
type Store = typeof import('../src/state/store');
type Unsaved = typeof import('../src/editor/unsaved');
let guard: Guard;
let failed: Failed;
let store: Store;
let unsaved: Unsaved;

const items = new Map<string, string>();
const memory = {
  get length() { return items.size; },
  key: (i: number) => [...items.keys()][i] ?? null,
  getItem: (k: string) => items.get(k) ?? null,
  setItem: (k: string, v: string) => { items.set(k, String(v)); },
  removeItem: (k: string) => { items.delete(k); },
  clear: () => items.clear(),
};
const g = globalThis as { window?: unknown; localStorage?: unknown };

beforeAll(async () => {
  // The development form of the app: no installed app around it, so no window close is caught here.
  g.window ??= { location: { search: '' }, setTimeout, clearTimeout };
  g.localStorage = memory;
  guard = await import('../src/editor/closeGuard');
  failed = await import('../src/state/failedSaves');
  store = await import('../src/state/store');
  unsaved = await import('../src/editor/unsaved');
});
afterAll(() => {
  delete g.localStorage;
});

/** A book whose disk refuses to write until `full` is false. */
function book(dir: string) {
  const written = new Map<string, string>();
  const state = { full: true };
  const project = {
    dir, book: { id: `bk_${dir.length}` },
    async writeDoc(id: string, text: string) {
      if (state.full) throw new Error('ENOSPC: no space left on device');
      written.set(id, text);
    },
  } as unknown as Project;
  return { project, written, state };
}

describe('a document that could not be saved', () => {
  it('stays listed after leaving Write, and keeps the window open until it is saved', async () => {
    const b = book('/Books/The Lamp Room');
    store.useStore.setState({ project: b.project });
    unsaved.keepUnsavedCopy(b.project, 'scene-2', 'The keeper climbed the stairs.');
    // Write noted the failure, then the owner went on to the Cover screen: nothing of Write is showing.
    failed.noteFailedSave(b.project.dir, 'scene-2', 'ENOSPC: no space left on device');
    expect([...failed.failedNow(b.project.dir).keys()]).toEqual(['scene-2']);

    expect(await guard.saveAll()).toBe(false);
    expect(failed.failedNow(b.project.dir).get('scene-2')).toMatch(/ENOSPC/);

    b.state.full = false;
    expect(await guard.saveAll()).toBe(true);
    expect(b.written.get('scene-2')).toBe('The keeper climbed the stairs.');
    expect(failed.failedNow(b.project.dir).size).toBe(0);
    expect(unsaved.readUnsavedCopy(b.project, 'scene-2')).toBeNull();
  });

  it('is saved from the editor while Write shows it', async () => {
    const b = book('/Books/Harbour Lights');
    store.useStore.setState({ project: b.project });
    failed.noteFailedSave(b.project.dir, 'ch1', 'EACCES: permission denied');
    const fromEditor: string[] = [];
    failed.setSaveAgain(async (id) => { fromEditor.push(id); failed.forgetFailedSave(id); return true; });
    expect(await failed.retryFailedSaves()).toBe(true);
    expect(fromEditor).toEqual(['ch1']);
    failed.setSaveAgain(null);
  });

  it('is forgotten when the book is closed; its words stay on this computer to be offered back', async () => {
    const b = book('/Books/Salt Road');
    store.useStore.setState({ project: b.project });
    unsaved.keepUnsavedCopy(b.project, 'ch2', 'The river rose.');
    failed.noteFailedSave(b.project.dir, 'ch2', 'ENOSPC: no space left on device');
    store.useStore.setState({ project: null });
    expect(failed.failedNow(b.project.dir).size).toBe(0);
    expect(await guard.saveAll()).toBe(true);
    expect(unsaved.readUnsavedCopy(b.project, 'ch2')?.text).toBe('The river rose.');
  });
});
