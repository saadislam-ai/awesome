/**
 * A copy of the open document's text on this computer (the web view's own
 * store, never the book folder), written on every change. If the app is
 * closed or stops before the text is saved, the copy is offered back the
 * next time the document is opened. A saved document's copy is removed.
 *
 * Copies are kept under the book's id, so that a copy is still found after
 * the book folder was moved or renamed. Copies kept by earlier versions of
 * the app, under the folder of the book, are still read.
 */

export interface UnsavedCopy {
  text: string;
  /** When the copy was taken, milliseconds since 1970. */
  at: number;
}

/** The book a document belongs to: its id, and its folder (for copies kept by earlier versions). */
export interface BookPlace {
  dir: string;
  book: { id: string };
}

const PREFIX = 'borderless:unsaved:';
/** The key of a copy: by the book's id; a book without an id (never made by this app) by its folder. */
export const unsavedKey = (place: BookPlace, nodeId: string): string => (place.book.id ? `${PREFIX}book:${place.book.id}|${nodeId}` : oldKey(place, nodeId));
/** The key earlier versions used: the book folder, so the copy was lost when the folder moved. */
const oldKey = (place: BookPlace, nodeId: string): string => `${PREFIX}${place.dir}|${nodeId}`;

/** The web view's store, or null where there is none (or it is blocked). */
function store(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function parse(raw: string | null): UnsavedCopy | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<UnsavedCopy>;
    return typeof v.text === 'string' && typeof v.at === 'number' ? { text: v.text, at: v.at } : null;
  } catch {
    return null;
  }
}

export function keepUnsavedCopy(place: BookPlace, nodeId: string, text: string): void {
  const s = store();
  if (!s) return;
  try {
    s.setItem(unsavedKey(place, nodeId), JSON.stringify({ text, at: Date.now() } satisfies UnsavedCopy));
    // The newer copy replaces one an earlier version kept under the folder.
    if (oldKey(place, nodeId) !== unsavedKey(place, nodeId)) s.removeItem(oldKey(place, nodeId));
  } catch {
    // A full or blocked store: the document is still saved to disk as usual.
  }
}

export function readUnsavedCopy(place: BookPlace, nodeId: string): UnsavedCopy | null {
  const s = store();
  if (!s) return null;
  try {
    return parse(s.getItem(unsavedKey(place, nodeId))) ?? parse(s.getItem(oldKey(place, nodeId)));
  } catch {
    return null;
  }
}

export function dropUnsavedCopy(place: BookPlace, nodeId: string): void {
  const s = store();
  if (!s) return;
  try {
    s.removeItem(unsavedKey(place, nodeId));
    s.removeItem(oldKey(place, nodeId));
  } catch {
    // Nothing to do.
  }
}
