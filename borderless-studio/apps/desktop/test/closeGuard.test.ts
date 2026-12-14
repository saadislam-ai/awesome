/**
 * Closing the window waits for everything still to be written: the editors'
 * saves and the changes on Book, Cover and Publish that are in their short
 * pause. It says no while something could not be saved.
 */
import { beforeAll, describe, expect, it } from 'vitest';

type Guard = typeof import('../src/editor/closeGuard');
type Saving = typeof import('../src/state/saving');
let guard: Guard;
let saving: Saving;

beforeAll(async () => {
  // The development form of the app: no installed app around it, so no window close is caught here.
  const g = globalThis as { window?: unknown };
  g.window ??= { location: { search: '' }, setTimeout, clearTimeout };
  guard = await import('../src/editor/closeGuard');
  saving = await import('../src/state/saving');
});

describe('closing the window', () => {
  it('closes at once when nothing is waiting', async () => {
    saving.resetSaving();
    expect(await guard.saveAll()).toBe(true);
  });

  it('waits for a change on the Book or Cover screen to be written', async () => {
    saving.resetSaving();
    let written = false;
    const write = new Promise<void>((resolve) => setTimeout(() => { written = true; resolve(); }, 30));
    const tracked = saving.trackSave('cover', write, { what: 'The cover design could not be saved.', quiet: true });
    const closing = guard.saveAll();
    expect(await closing).toBe(true);
    expect(written).toBe(true);
    expect(await tracked).toBe(true);
  });

  it('runs every registered save, and stays open when one fails', async () => {
    saving.resetSaving();
    const ran: string[] = [];
    const a = guard.saveBeforeClose(async () => { ran.push('editor'); return true; });
    const b = guard.saveBeforeClose(async () => { ran.push('failed document'); return false; });
    expect(await guard.saveAll()).toBe(false);
    expect(ran.sort()).toEqual(['editor', 'failed document']);
    b();
    expect(await guard.saveAll()).toBe(true);
    a();
  });

  it('stays open while the last change on a screen could not be written', async () => {
    saving.resetSaving();
    await saving.trackSave('book', Promise.reject(new Error('EACCES: permission denied')), { what: "The book's settings could not be saved.", quiet: true });
    expect(await guard.saveAll()).toBe(false);
    saving.markSaved('book');
    expect(await guard.saveAll()).toBe(true);
  });
});
