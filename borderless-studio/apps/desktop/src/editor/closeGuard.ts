/**
 * Closing the window of the installed app: everything waiting to be written
 * is saved first. That is every open editor, the documents whose save failed
 * earlier (Write), and the changes on Book, Cover and Publish that are still
 * in their short pause (state/saving.ts). The window closes when all of them
 * are saved. When a save fails, the window stays open with a message that
 * says so, and "Close anyway".
 *
 * Quitting the whole app (Cmd + Q on a Mac) asks the window to close in the
 * same way (see the Rust side, src-tauri/src/lib.rs). In the browser used for
 * development there is no close to catch; the copy kept by unsaved.ts covers
 * a reload there.
 */
import { isTauri } from '../host';
import { useStore } from '../state/store';
import { useSaving } from '../state/saving';

type Saver = () => Promise<boolean>;
const savers = new Set<Saver>();
let installed = false;

/** Resolves once no change on Book, Cover or Publish is waiting to be written: true when the last of them saved. */
export function savingSettled(): Promise<boolean> {
  const busy = () => Object.keys(useSaving.getState().pending).length > 0;
  const ok = () => !useSaving.getState().failure;
  if (!busy()) return Promise.resolve(ok());
  return new Promise((resolve) => {
    const stop = useSaving.subscribe(() => {
      if (busy()) return;
      stop();
      resolve(ok());
    });
  });
}

/** Run every registered save, then wait for the other changes to be written. True when everything is saved. */
export async function saveAll(): Promise<boolean> {
  const results = await Promise.all([...savers].map((s) => s().catch(() => false)));
  const settled = await savingSettled();
  return results.every(Boolean) && settled;
}

/** Saving with a time limit, so a stuck disk can never keep the window open without a word. */
function saveAllWithin(ms: number): Promise<boolean> {
  return Promise.race([saveAll(), new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), ms))]);
}

function install(): void {
  if (installed || typeof window === 'undefined' || !isTauri()) return;
  installed = true;
  void (async () => {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const { listen } = await import('@tauri-apps/api/event');
    const win = getCurrentWindow();
    const refuse = () =>
      useStore.getState().toastError('Some changes could not be saved, so the app is still open.', '', {
        todo: 'Your text is still in the app, and a copy of it is kept on this computer. Press Try again in the message about what was not saved, or wait a moment and close again, or choose Close anyway.',
        action: { label: 'Close anyway', run: () => void win.destroy() },
      });
    await win.onCloseRequested(async (event) => {
      if (await saveAllWithin(6000)) return;
      event.preventDefault();
      refuse();
    });
    // Quit on a Mac (Cmd + Q): the native side leaves the quitting to this window.
    await listen('borderless://quit-requested', async () => {
      if (await saveAllWithin(6000)) await win.destroy();
      else refuse();
    });
  })().catch(() => {
    installed = false;
  });
}

/** Register a save to run before the window closes. Returns the function that removes it again. */
export function saveBeforeClose(save: Saver): () => void {
  savers.add(save);
  install();
  return () => {
    savers.delete(save);
  };
}
