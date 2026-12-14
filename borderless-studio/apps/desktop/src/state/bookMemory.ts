/**
 * A small memory of screen choices for each book (the open tab of Book and
 * Publish, the listing sheet last shown, and so on). It lives in the app's
 * settings, keyed by the book's id, never in book.json. Pure functions,
 * tested in apps/desktop/test/bookMemory.test.ts.
 */

export type BookMemory = Record<string, Record<string, unknown>>;

/** Books remembered at most; the ones used longest ago are forgotten first. */
export const BOOK_MEMORY_LIMIT = 100;

/** A copy of the memory with one choice set. The book moves to the end (most recent). */
export function remember(memory: BookMemory | undefined, bookId: string, key: string, value: unknown, limit = BOOK_MEMORY_LIMIT): BookMemory {
  const next: BookMemory = {};
  for (const [id, entry] of Object.entries(memory ?? {})) if (id !== bookId) next[id] = entry;
  const entry = { ...(memory?.[bookId] ?? {}) };
  if (value === undefined) delete entry[key];
  else entry[key] = value;
  next[bookId] = entry;
  const ids = Object.keys(next);
  for (const id of ids.slice(0, Math.max(0, ids.length - limit))) delete next[id];
  return next;
}

/** A remembered choice, or the fallback when there is none or it has another type. */
export function recall<T>(memory: BookMemory | undefined, bookId: string, key: string, fallback: T): T {
  const v = memory?.[bookId]?.[key];
  if (v === undefined || v === null) return fallback;
  if (fallback !== undefined && fallback !== null && typeof v !== typeof fallback) return fallback;
  return v as T;
}

/** Read the memory from a settings object that may come from an older version or a damaged file. */
export function cleanMemory(raw: unknown): BookMemory {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: BookMemory = {};
  for (const [id, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) out[id] = { ...(entry as Record<string, unknown>) };
  }
  return out;
}
