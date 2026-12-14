/**
 * A rough spelling test from one of the bundled Hunspell word lists
 * (resources/dictionaries/<language>/index.dic). The PDF import uses it for a
 * single question: is "north" + "west" one word or two joined by a hyphen,
 * when a line ends in the middle. Only the listed words are known, plus the
 * common English endings; no Hunspell rules are applied.
 */
import type { Host } from '../host';
import { joinPath } from '../util/paths';

export type WordTest = (word: string) => boolean;

const ENGLISH_ENDINGS = ['s', 'es', 'ed', 'd', 'ing', 'ly', 'er', 'est', "'s"];

/** Build the test from the text of an index.dic file. */
export function wordTestFromDic(dic: string, english: boolean): WordTest {
  const set = new Set<string>();
  const lines = dic.split('\n');
  // The first line of a .dic file is the number of words.
  for (let i = 1; i < lines.length; i++) {
    const w = lines[i].split('/')[0].trim().toLowerCase();
    if (w) set.add(w);
  }
  return (word: string): boolean => {
    const w = word.toLowerCase();
    if (set.has(w)) return true;
    if (!english) return false;
    for (const e of ENGLISH_ENDINGS) {
      if (!w.endsWith(e) || w.length <= e.length + 2) continue;
      const stem = w.slice(0, -e.length);
      // "walked" from "walk", "baked" from "bake", "running" from "run", "stopped" from "stop".
      if (set.has(stem) || set.has(`${stem}e`) || ((e === 'ing' || e === 'ed') && set.has(stem.slice(0, -1)))) return true;
    }
    return false;
  };
}

/**
 * The word list bundled for a language ("en-AU", "en", "fr"), or undefined
 * when there is none. English without a region, and a PDF that does not say
 * its language, use Australian English.
 */
export async function bundledWordTest(host: Host, language: string): Promise<WordTest | undefined> {
  const tag = language.trim().replace(/_/g, '-');
  const base = tag.split('-')[0].toLowerCase();
  const candidates = [tag, base === 'en' || base === '' ? 'en-AU' : base].filter(Boolean);
  try {
    const { resources } = await host.paths();
    for (const folder of candidates) {
      const path = joinPath(resources, 'dictionaries', folder, 'index.dic');
      if (await host.exists(path)) return wordTestFromDic(await host.readText(path), base === 'en' || base === '');
    }
  } catch { /* without a word list the import still works; it only guesses more often */ }
  return undefined;
}
