/**
 * The reading direction of a book, and what it changes for the printers.
 *
 * A book in Arabic, Hebrew, Persian or Urdu (the right-to-left languages in
 * the app's language list) is read from right to left. Its pages are bound
 * on the right, so on the cover the front lies to the left of the spine and
 * the back cover to the right: the panels, folds, safe areas, flaps and
 * barcode are mirrored, while the lettering, the barcode itself and the
 * logo are never mirrored.
 *
 * The direction is decided here, from the book's language, and nowhere else.
 * The cover geometry carries it to the cover file, the Cover screen and the
 * 3D picture. What differs between printers (the order of the interior
 * pages, the corner of the barcode, the step in their title setup) is read
 * from the "rightToLeft" section of each platform's rules (specs/*.json,
 * shown as Platform rules on the Settings screen).
 */
import { isRightToLeft } from '../i18n/languages';
import type { BookFormat } from '../model/book';
import type { PlatformSpec, RightToLeftSpec } from '../specs/schema';

export type ReadingDirection = 'ltr' | 'rtl';

/** Right to left for the languages written right to left (Arabic, Hebrew, Persian, Urdu); left to right for every other language. */
export function readingDirection(language: string): ReadingDirection {
  return isRightToLeft(language) ? 'rtl' : 'ltr';
}

/** The platform's rules for right-to-left print books, or null when its platform rules say nothing about them. */
export function rightToLeftRules(spec: PlatformSpec): RightToLeftSpec | null {
  return spec.print?.rightToLeft ?? null;
}

/** True when the platform wants the interior PDF of this book in reverse page order (last page first). */
export function reversesPages(spec: PlatformSpec, direction: ReadingDirection): boolean {
  return direction === 'rtl' && rightToLeftRules(spec)?.interiorPageOrder === 'reverse';
}

/** Where the barcode goes on the back cover of a right-to-left book: next to the spine, or in the outer corner. */
export function rightToLeftBarcodeCorner(spec: PlatformSpec): 'spine' | 'outer' {
  return rightToLeftRules(spec)?.barcodeCorner ?? 'spine';
}

/**
 * What the publisher must do on the platform's website when setting up a
 * right-to-left paperback or hardcover, in plain words ("At IngramSpark, tick
 * Right-to-Left Content ..."). Empty for left-to-right books, for ebooks,
 * and for platforms whose rules name no step.
 */
export function rightToLeftSetupStep(spec: PlatformSpec, format: Pick<BookFormat, 'type'>, direction: ReadingDirection): string {
  if (direction !== 'rtl' || format.type === 'ebook') return '';
  const rules = rightToLeftRules(spec);
  if (!rules || !rules.formats.includes(format.type)) return '';
  return rules.setupStep;
}
