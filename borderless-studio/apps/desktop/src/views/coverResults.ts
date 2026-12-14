/**
 * The pictures made on the Cover screen (the ebook covers and the 3D
 * picture) after the design changed: each picture remembers the count of
 * changes made on the screen when it was made, and the format, platform and
 * kind of cover it shows. Pure, and tested in apps/desktop/test/coverResults.test.ts.
 */
import { summarise, trimAvailability, type BookFormat, type Check, type PlatformSpec, type PreflightReport } from '@borderless/core';

/**
 * The inside pages the cover wraps, as one more check of a print cover: a
 * cover is not ready to upload for a book the platform will not print, and
 * its spine changes with the final page count. Null when the page count is
 * within what the platform prints, or not known.
 */
export function insidePagesCheck(spec: PlatformSpec | undefined, format: Pick<BookFormat, 'ink' | 'paper' | 'type' | 'trim'>, pages: number): Check | null {
  if (!spec || format.type === 'ebook' || pages <= 0) return null;
  const limits = trimAvailability(spec, format).pages;
  if (!limits || (pages >= limits.min && pages <= limits.max)) return null;
  const few = pages < limits.min;
  const name = spec.displayName;
  return {
    id: 'inside-page-count', group: 'pages', title: 'Inside pages', status: 'fail',
    detail: `The cover is fine, but the inside pages are too ${few ? 'few' : 'many'} to print: the book has ${pages} pages and ${name} prints ${limits.min} to ${limits.max} pages at this size and paper. The spine also changes with the final page count.`,
    fix: few
      ? 'Add pages, or choose a smaller page size under Book, Formats. Then build the cover again.'
      : 'Choose a larger page size under Book, Formats, or a smaller type size under Book, Interior design. Then build the cover again.',
  };
}

/** The checks of a cover file with the check of its inside pages added, as the Cover screen shows them. */
export function withInsidePages(report: PreflightReport, inside: Check | null): PreflightReport {
  return inside ? summarise(report.target, report.kind, report.platform, report.formatId, [...report.checks, inside]) : report;
}

/**
 * The checks of a cover file as every screen gives them: the checks of the
 * file, and, for a cover that was made, the check of the inside pages it
 * wraps. The Cover screen shows this, and Export and Ready? keep it, so all
 * three give the same verdict.
 */
export function coverChecks(spec: PlatformSpec | undefined, format: Pick<BookFormat, 'ink' | 'paper' | 'type' | 'trim'>, cover: { ok: boolean; plan: { pages: number } }, report: PreflightReport): PreflightReport {
  return withInsidePages(report, cover.ok ? insidePagesCheck(spec, format, cover.plan.pages) : null);
}

export interface MadePicture {
  /** The count of changes when it was made. */
  changes: number;
  /** The format, platform and kind of cover it shows; empty for the ebook covers, which do not depend on them. */
  target: string;
}

/**
 * 'hidden': it shows another format, platform or kind of cover than the one
 * chosen now, so it is not shown; 'before': it was made before the last
 * change, and is marked "Built before your last change"; 'current': up to date.
 */
export function madePictureState(made: MadePicture, now: MadePicture): 'hidden' | 'before' | 'current' {
  if (made.target !== now.target) return 'hidden';
  return made.changes === now.changes ? 'current' : 'before';
}

/** The key of what a 3D picture shows. */
export const coverTarget = (formatId: string | undefined, platform: string | null | undefined, kind: string | null | undefined): string =>
  `${formatId ?? ''}|${platform ?? ''}|${kind ?? ''}`;

/** The size, paper, ISBN and spine of the print format shown; key is empty for the ebook. */
export interface ShownFormat {
  id: string;
  key: string;
}

/**
 * True when the size, paper, ISBN or spine of the same print format changed
 * (on this screen or elsewhere). Choosing another format, or the ebook, on
 * the Cover screen is not a change: the pictures made stay up to date.
 */
export function formatChanged(before: ShownFormat, now: ShownFormat): boolean {
  return before.id === now.id && before.key !== '' && now.key !== '' && before.key !== now.key;
}
