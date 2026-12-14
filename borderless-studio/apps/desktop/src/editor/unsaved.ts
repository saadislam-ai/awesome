/**
 * A copy of the open document's text on this computer (the web view's own
 * store, never the book folder), written on every change. If the app is
 * closed or stops before the text is saved, the copy is offered back the
 * next time the document is opened. A saved document's copy is removed.
 */

export interface UnsavedCopy {
  text: string;
  /** When the copy was taken, milliseconds since 1970. */
  at: number;
}

const key = (bookDir: string, nodeId: string) => `borderless:unsaved:${bookDir}|${nodeId}`;

export function keepUnsavedCopy(bookDir: string, nodeId: string, text: string): void {
  try {
    window.localStorage.setItem(key(bookDir, nodeId), JSON.stringify({ text, at: Date.now() } satisfies UnsavedCopy));
  } catch {
    // A full or blocked store: the document is still saved to disk as usual.
  }
}

export function readUnsavedCopy(bookDir: string, nodeId: string): UnsavedCopy | null {
  try {
    const raw = window.localStorage.getItem(key(bookDir, nodeId));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<UnsavedCopy>;
    return typeof v.text === 'string' && typeof v.at === 'number' ? { text: v.text, at: v.at } : null;
  } catch {
    return null;
  }
}

export function dropUnsavedCopy(bookDir: string, nodeId: string): void {
  try {
    window.localStorage.removeItem(key(bookDir, nodeId));
  } catch {
    // Nothing to do.
  }
}
