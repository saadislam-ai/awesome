/**
 * Which of a format's ticked platforms can sell it. A platform that does not
 * accept the book's language for that kind of book (Amazon KDP and Bangla
 * paperbacks, for example) is left out of prices, listing sheets, the
 * checklist and the Ready tab, with one line that says so, instead of
 * showing steps and prices for an upload the platform will refuse.
 */
import type { Book, BookFormat, PlatformId } from '../model/book';
import type { PlatformSpec } from '../specs/schema';
import { languageInWords, languageProblem } from '../preflight';

export interface LeftOutPlatform {
  formatId: string;
  formatLabel: string;
  type: BookFormat['type'];
  platform: PlatformId;
  platformName: string;
  /** "Amazon KDP does not accept paperbacks in Bangla, so it is not listed here." */
  line: string;
}

const PLURAL = { ebook: 'ebooks', paperback: 'paperbacks', hardcover: 'hardcovers' } as const;

/** Does this platform take this kind of book in the book's language? */
export function platformAcceptsLanguage(spec: PlatformSpec | undefined, type: BookFormat['type'], language: string): boolean {
  if (!spec) return true;
  return languageProblem(spec, type, language) === null;
}

/** The format's ticked platforms that have rules and accept the book's language. */
export function usablePlatforms(book: Book, format: BookFormat, platforms: Partial<Record<PlatformId, PlatformSpec>>): PlatformId[] {
  return format.platforms.filter((p) => platforms[p] && platformAcceptsLanguage(platforms[p], format.type, book.language));
}

/** The ticked platforms left out because they refuse the book's language, each with one line for the screen. */
export function leftOutPlatforms(book: Book, platforms: Partial<Record<PlatformId, PlatformSpec>>, formatId?: string): LeftOutPlatform[] {
  const out: LeftOutPlatform[] = [];
  for (const format of book.formats) {
    if (!format.enabled || (formatId && format.id !== formatId)) continue;
    for (const platform of format.platforms) {
      const spec = platforms[platform];
      if (!spec || platformAcceptsLanguage(spec, format.type, book.language)) continue;
      out.push({
        formatId: format.id,
        formatLabel: format.label || format.id,
        type: format.type,
        platform,
        platformName: spec.displayName,
        line: `${spec.displayName} does not accept ${PLURAL[format.type]} in ${languageInWords(book.language)}, so it is not listed here.`,
      });
    }
  }
  return out;
}

/** The lines for the screen, each said once ("Amazon KDP does not accept paperbacks in Bangla, so it is not listed here."). */
export function leftOutLines(left: LeftOutPlatform[]): string[] {
  return [...new Set(left.map((l) => l.line))];
}
