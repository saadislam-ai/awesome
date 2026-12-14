/**
 * Whether the changes made on a screen are written yet, for the small
 * "Saving...", "Saved" or "Not saved" sign at the right end of the top bar
 * (ui/SaveSign.tsx).
 *
 * Use it around every write of book settings:
 *   markPending('cover')                 as soon as a change is made (also before a pause)
 *   trackSave('cover', promise, { what, retry })   when the write starts
 * trackSave marks the key saved when the write finishes, or shows the
 * failure (sign and message, with "Try again" when a retry is given).
 */
import { create } from 'zustand';
import { describeFailure } from '../ui/errors';
import { useStore } from './store';

export interface SaveFailure {
  key: string;
  /** What did not happen, why and what to do. */
  text: string;
  details: string;
  retry?: () => void;
}

interface SavingState {
  /** Keys with a change not yet written. */
  pending: Record<string, true>;
  failure: SaveFailure | null;
  /** Time of the last finished write, 0 before the first. */
  lastSaved: number;
}

export const useSaving = create<SavingState>(() => ({ pending: {}, failure: null, lastSaved: 0 }));

export function markPending(key: string): void {
  const s = useSaving.getState();
  if (!s.pending[key]) useSaving.setState({ pending: { ...s.pending, [key]: true } });
}

/**
 * The message shown for the last failed save of each key in each book. It
 * is taken away as soon as that key saves again in the same book, so that
 * its "Try again" can never write an older copy over a newer one that was
 * saved since, even when the book was closed and opened again in between.
 */
const failureToasts = new Map<string, number>();

function toastKey(key: string): string {
  return `${useStore.getState().project?.dir ?? ''}\n${key}`;
}

function closeFailureToast(key: string): void {
  const k = toastKey(key);
  const id = failureToasts.get(k);
  if (id === undefined) return;
  failureToasts.delete(k);
  useStore.getState().dismissToast(id);
}

export function markSaved(key: string): void {
  const s = useSaving.getState();
  const pending = { ...s.pending };
  delete pending[key];
  useSaving.setState({ pending, lastSaved: Date.now(), failure: s.failure?.key === key ? null : s.failure });
  closeFailureToast(key);
}

export function markFailed(key: string, what: string, e: unknown, retry?: () => void, todo?: string): SaveFailure {
  const s = useSaving.getState();
  const pending = { ...s.pending };
  delete pending[key];
  const f = describeFailure(what, e, todo);
  const failure: SaveFailure = { key, text: f.text, details: f.details, retry };
  useSaving.setState({ pending, failure });
  return failure;
}

/** Forget everything (when another book is opened). */
export function resetSaving(): void {
  useSaving.setState({ pending: {}, failure: null, lastSaved: 0 });
  // Messages about the book that was open stay on screen (their "Try again" still writes to that book). They are
  // remembered by book, so a save in another book does not close them, and a later save in that book does.
}

/** Mark a write as running and report how it ends. Resolves to true when it was saved. */
export async function trackSave(key: string, write: Promise<unknown>, opts: { what: string; retry?: () => void; todo?: string; quiet?: boolean }): Promise<boolean> {
  markPending(key);
  try {
    await write;
    markSaved(key);
    return true;
  } catch (e) {
    const failure = markFailed(key, opts.what, e, opts.retry, opts.todo);
    if (!opts.quiet) {
      closeFailureToast(key);
      const id = useStore.getState().toast('fail', failure.text, {
        details: failure.details,
        action: opts.retry ? { label: 'Try again', run: opts.retry } : undefined,
      });
      failureToasts.set(toastKey(key), id);
    }
    return false;
  }
}
