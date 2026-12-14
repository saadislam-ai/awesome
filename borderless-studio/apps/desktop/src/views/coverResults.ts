/**
 * The pictures made on the Cover screen (the ebook covers and the 3D
 * picture) after the design changed: each picture remembers the count of
 * changes made on the screen when it was made, and the format, platform and
 * kind of cover it shows. Pure, and tested in apps/desktop/test/coverResults.test.ts.
 */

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
