/**
 * Filtering the Help panel. Every word typed must appear somewhere in an
 * entry (its title, other names or text); capitals and accents do not
 * matter. Pure functions, tested in apps/desktop/test/help.test.ts.
 */
import { GETTING_STARTED, GLOSSARY, SHORTCUTS, type HelpEntry, type ShortcutEntry } from './content';

export interface HelpResults {
  start: HelpEntry[];
  keys: ShortcutEntry[];
  words: HelpEntry[];
}

/** Lower case, accents removed, punctuation turned into spaces (but "/" and "+" kept for shortcuts). */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}/+*]+/gu, ' ').trim();
}

export function haystack(e: HelpEntry | ShortcutEntry): string {
  if (e.part === 'keys') return fold(`${e.group} ${e.action} ${e.mac} ${e.win}`);
  return fold(`${e.title} ${(e.aka ?? []).join(' ')} ${e.text.join(' ')}`);
}

function matches(e: HelpEntry | ShortcutEntry, words: string[]): boolean {
  const h = ` ${haystack(e)} `;
  return words.every((w) => h.includes(w));
}

/** Rank: a title that starts with the query first, then titles that contain it, then the rest. */
function rank(e: HelpEntry | ShortcutEntry, q: string): number {
  const title = fold(e.part === 'keys' ? e.action : e.title);
  if (title.startsWith(q)) return 0;
  if (title.includes(q)) return 1;
  if (e.part !== 'keys' && (e.aka ?? []).some((a) => fold(a).includes(q))) return 2;
  return 3;
}

/**
 * The help is written in Australian English; a search in American spelling
 * ("color", "center") finds the same entries.
 */
const SPELLING: Record<string, string> = {
  color: 'colour', colors: 'colours', colored: 'coloured', center: 'centre', centered: 'centred', gray: 'grey', grayscale: 'greyscale',
  catalog: 'catalogue', organize: 'organise', organized: 'organised', favorite: 'favourite', behavior: 'behaviour',
};

export function australian(q: string): string {
  return q.split(' ').map((w) => SPELLING[w] ?? w).join(' ');
}

export function searchHelp(query: string, sources: { start?: HelpEntry[]; keys?: ShortcutEntry[]; words?: HelpEntry[] } = {}): HelpResults {
  const start = sources.start ?? GETTING_STARTED;
  const keys = sources.keys ?? SHORTCUTS;
  const words = sources.words ?? GLOSSARY;
  const q = australian(fold(query));
  if (!q) return { start, keys, words };
  const parts = q.split(' ').filter(Boolean);
  const pick = <T extends HelpEntry | ShortcutEntry>(list: T[]): T[] =>
    list.filter((e) => matches(e, parts)).map((e, i) => ({ e, i, r: rank(e, q) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.e);
  return { start: pick(start), keys: pick(keys), words: pick(words) };
}
