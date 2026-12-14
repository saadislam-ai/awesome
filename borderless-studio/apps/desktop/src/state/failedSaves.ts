/**
 * The documents of the open book whose last save failed (on Write), kept for
 * the whole app rather than only while Write is showing. Leaving Write for
 * another screen keeps them: the "Not saved" sign is there again on coming
 * back, the Write button of the left rail says so meanwhile, and closing the
 * window tries their saves again first and stays open while one still fails
 * (editor/closeGuard.ts), whichever screen is showing. Their words are kept
 * on this computer until they are saved (editor/unsaved.ts).
 */
import { create } from 'zustand';
import { saveBeforeClose } from '../editor/closeGuard';
import { dropUnsavedCopy, readUnsavedCopy } from '../editor/unsaved';
import { useStore } from './store';

interface FailedSavesState {
  /** The book (its folder) the documents belong to. */
  bookDir: string | null;
  /** Each document not saved, by its id, with the reason. */
  failed: Map<string, string>;
}

export const useFailedSaves = create<FailedSavesState>(() => ({ bookDir: null, failed: new Map() }));

/** The message about each document not saved, so that a newer one replaces it and a save takes it away. */
const messages = new Map<string, number>();

/** How a document is saved again. Write saves the open document from its editor; any other is saved from its copy. */
export type SaveAgain = (id: string) => Promise<boolean>;
let saveAgainHere: SaveAgain | null = null;

let watching = false;
/** Once: the saves are tried again before the window closes, and the list is emptied when the book is closed or another opened. */
function watch(): void {
  if (watching) return;
  watching = true;
  saveBeforeClose(retryFailedSaves);
  useStore.subscribe((now, before) => {
    if (now.project?.dir !== before.project?.dir) clearFailedSaves();
  });
}

/** The documents not saved, when they belong to the book open now. */
export function failedNow(bookDir: string | null | undefined): Map<string, string> {
  const s = useFailedSaves.getState();
  return bookDir && s.bookDir === bookDir ? s.failed : new Map();
}

/** A document of the book could not be saved; `message` is the id of the message about it, if one is shown. */
export function noteFailedSave(bookDir: string, id: string, reason: string, message?: number): void {
  watch();
  const s = useFailedSaves.getState();
  const failed = new Map(s.bookDir === bookDir ? s.failed : []);
  failed.set(id, reason);
  useFailedSaves.setState({ bookDir, failed });
  const old = messages.get(id);
  if (old !== undefined && old !== message) useStore.getState().dismissToast(old);
  if (message !== undefined) messages.set(id, message);
}

/** A document was saved (or there was nothing left to save): its sign and its message go. */
export function forgetFailedSave(id: string): void {
  const old = messages.get(id);
  if (old !== undefined) useStore.getState().dismissToast(old);
  messages.delete(id);
  const s = useFailedSaves.getState();
  if (!s.failed.has(id)) return;
  const failed = new Map(s.failed);
  failed.delete(id);
  useFailedSaves.setState({ failed });
}

/** Empty the list (the book was closed, or another one opened). The words stay on this computer and are offered back. */
export function clearFailedSaves(): void {
  for (const m of messages.values()) useStore.getState().dismissToast(m);
  messages.clear();
  useFailedSaves.setState({ bookDir: null, failed: new Map() });
}

/**
 * Save a document from the copy of its words kept on this computer. Null when
 * it is saved (or there was no copy left to save), else the reason it failed.
 */
export async function saveFromCopy(id: string): Promise<string | null> {
  const project = useStore.getState().project;
  if (!project) return null;
  const copy = readUnsavedCopy(project, id);
  if (!copy) {
    forgetFailedSave(id);
    return null;
  }
  try {
    await project.writeDoc(id, copy.text);
    dropUnsavedCopy(project, id);
    forgetFailedSave(id);
    return null;
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    if (useFailedSaves.getState().bookDir === project.dir) noteFailedSave(project.dir, id, reason, messages.get(id));
    return reason;
  }
}

/** While Write is showing, it saves the open document from its editor (null when it goes). */
export function setSaveAgain(save: SaveAgain | null): void {
  saveAgainHere = save;
}

/** Try one save that failed again, from Write's editor while it shows the document, else from the copy. True when it is saved. */
export async function retryFailedSave(id: string): Promise<boolean> {
  if (saveAgainHere) return saveAgainHere(id);
  return (await saveFromCopy(id)) === null;
}

/** Try every save that failed again. True when all of them are saved (or none is left for the book open now). */
export async function retryFailedSaves(): Promise<boolean> {
  const failed = failedNow(useStore.getState().project?.dir);
  if (!failed.size) return true;
  const results = await Promise.all([...failed.keys()].map((id) => retryFailedSave(id).catch(() => false)));
  return results.every(Boolean);
}
