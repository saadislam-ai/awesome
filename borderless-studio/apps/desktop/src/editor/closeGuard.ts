/**
 * Closing the window of the installed app: every open editor saves first.
 * The window closes when all of them have saved. When a save fails, the
 * window stays open with a message that says so, and "Close anyway".
 *
 * Quitting the whole app (Cmd + Q on a Mac) asks the window to close in the
 * same way (see the Rust side, src-tauri/src/lib.rs). In the browser used for
 * development there is no close to catch; the copy kept by unsaved.ts covers
 * a reload there.
 */
import { isTauri } from '../host';
import { useStore } from '../state/store';

type Saver = () => Promise<boolean>;
const savers = new Set<Saver>();
let installed = false;

async function saveAll(): Promise<boolean> {
  const results = await Promise.all([...savers].map((s) => s().catch(() => false)));
  return results.every(Boolean);
}

/** Saving with a time limit, so a stuck disk can never keep the window open without a word. */
function saveAllWithin(ms: number): Promise<boolean> {
  return Promise.race([saveAll(), new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), ms))]);
}

function install(): void {
  if (installed || !isTauri()) return;
  installed = true;
  void (async () => {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const { listen } = await import('@tauri-apps/api/event');
    const win = getCurrentWindow();
    const refuse = () =>
      useStore.getState().toastError('The open document could not be saved, so the app is still open.', '', {
        todo: 'Your text is still in the editor, and a copy is kept on this computer. Wait a moment and close again, or choose Close anyway.',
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
