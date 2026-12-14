/**
 * The publisher logo on a book: the sizes it is drawn at and where it goes
 * on the spine and the back cover. The drawing itself is in
 * resources/typst/lib/brand.typ; this file only decides size, form, place
 * and colours, so that the decisions can be tested without typesetting.
 *
 * "Size" is always the side of the square the logo is fitted into. For the
 * built-in mark that is the design square of the brand files (the size the
 * brand guidelines speak of); the visible drawing is a little smaller, and
 * every position here is worked out from what is visible.
 */
import type { CoverGeometry, Rect } from './geometry';
import { contrastRatio } from './model';

export const LOGO_RULES = {
  /** Title page: the built-in mark. */
  titlePageMarkIn: 0.5,
  /** Title page: a picture file is this high, and never wider than the share below of the text block. */
  titlePagePictureIn: 0.55,
  titlePagePictureMaxWidthShare: 0.4,
  /** Back cover, beside the imprint name and website. */
  backCoverIn: 0.32,
  /** Space between the logo and the lines of text beside it on the back cover. */
  backCoverGapIn: 0.1,
  /** Free space kept around the barcode area on the back cover. */
  barcodeClearIn: 0.125,
  /** Below this usable spine width the spine carries no logo. */
  spineMinWidthIn: 0.2,
  /** From this usable spine width the logo stands upright; below it the logo is turned with the text. */
  spineUprightFromIn: 0.3,
  /** Upright: the smaller of this size and the share below of the usable spine width. */
  spineUprightMaxIn: 0.36,
  spineUprightShare: 0.85,
  /** Turned with the text: this share of the usable spine width. */
  spineTurnedShare: 0.8,
  /** The lower edge of the logo stands this far above the lower edge of the spine. */
  spineFootIn: 0.4,
  /** Clear space between the end of the spine text and the logo. */
  spineGapIn: 0.15,
  /** Below this size the small-size mark (three heavier lines) is drawn in place of the standard mark. */
  smallBelowIn: 0.28,
  /** The lines of the mark take the accent colour when it stands out this much from the background. */
  accentContrast: 3,
} as const;

/** Width and height of the visible mark for a size of 1 (see brand.typ for where the numbers come from). */
export const MARK_INK = {
  standard: { w: 0.965, h: 0.71416 },
  small: { w: 0.975, h: 0.71416 },
} as const;

export type MarkForm = 'standard' | 'small';

/** The form of the mark for a size in inches: the small-size mark below 0.28 in (7 mm). */
export const markForm = (sizeIn: number): MarkForm => (sizeIn < LOGO_RULES.smallBelowIn - 1e-9 ? 'small' : 'standard');

/** What is drawn: the built-in mark, or a picture staged in the build folder. */
export type LogoArt = { kind: 'mark' } | { kind: 'file'; path: string; widthPx: number; heightPx: number };

export interface PlacedLogo {
  kind: 'mark' | 'file';
  /** Side of the square the logo is fitted into, inches. */
  sizeIn: number;
  /** Which drawing of the mark. Always "standard" for a picture file. */
  form: MarkForm;
  /** Turned a quarter turn with the spine text, the same way as the text. */
  turned: boolean;
  /** Where the visible logo lies in the cover file, inches from its top left corner. */
  box: Rect;
  /** Staged picture path, for a picture file. */
  file: string | null;
}

const r4 = (v: number): number => Math.round(v * 10000) / 10000;

/** Width and height of the visible logo when it is fitted into a square of the given size. */
export function logoInk(art: LogoArt, sizeIn: number, form: MarkForm): { w: number; h: number } {
  if (art.kind === 'mark') return { w: MARK_INK[form].w * sizeIn, h: MARK_INK[form].h * sizeIn };
  const aspect = art.heightPx > 0 ? art.widthPx / art.heightPx : 1;
  return aspect >= 1 ? { w: sizeIn, h: sizeIn / aspect } : { w: sizeIn * aspect, h: sizeIn };
}

/**
 * Colours of the built-in mark on a cover: the page takes the text colour;
 * the lines take the accent colour when it is clear enough against the
 * background, and the text colour otherwise. All three are "#rrggbb".
 */
export function logoColours(text: string, accent: string, background: string): { page: string; lines: string } {
  return { page: text, lines: contrastRatio(accent, background) >= LOGO_RULES.accentContrast ? accent : text };
}

export interface SpineLogoPlan {
  logo: PlacedLogo | null;
  /** The part of the safe spine area left for the turned row of text, when a logo takes the foot end. */
  textArea: Rect | null;
  /** Why there is no logo, in plain words, when there is none. */
  reason?: string;
}

/**
 * The logo at the foot of the spine.
 *
 *   usable width under 0.2 in, or no spine text allowed: no logo
 *   0.2 in up to 0.3 in: turned with the text, size 0.8 x the usable width
 *   0.3 in and more: upright, centred, size the smaller of 0.36 in and 0.85 x the usable width
 *
 * The usable width is the safe area of the spine: the printer's margin on
 * both sides of the fold applies to a logo as much as to text.
 */
export function planSpineLogo(g: CoverGeometry, art: LogoArt): SpineLogoPlan {
  const R = LOGO_RULES;
  const safe = g.spineTextAllowed ? g.safe.spine : null;
  const w = safe ? safe.w : 0;
  if (!safe || w < R.spineMinWidthIn - 1e-9) {
    const why = !safe
      ? (g.spineTextReason ?? `${g.platformName} allows nothing on a spine this narrow.`)
      : `The usable width of the spine is ${r4(w)} in; the logo needs ${R.spineMinWidthIn} in.`;
    return { logo: null, textArea: null, reason: `The spine is too narrow for the publisher logo, so the logo is left off the spine. ${why}` };
  }
  const upright = w >= R.spineUprightFromIn - 1e-9;
  const sizeIn = r4(upright ? Math.min(R.spineUprightMaxIn, R.spineUprightShare * w) : R.spineTurnedShare * w);
  const form: MarkForm = art.kind === 'mark' ? markForm(sizeIn) : 'standard';
  const ink = logoInk(art, sizeIn, form);
  // Turned a quarter turn, the logo is as wide across the spine as it is high when upright.
  const across = upright ? ink.w : ink.h;
  const along = upright ? ink.h : ink.w;
  const centre = safe.x + safe.w / 2;
  // The lower edge: 0.4 in above the lower edge of the spine, and never below the safe area.
  const foot = Math.min(g.spine.y + g.spine.h - R.spineFootIn, safe.y + safe.h);
  const box: Rect = { x: r4(centre - across / 2), y: r4(foot - along), w: r4(across), h: r4(along) };
  const textArea: Rect = { x: safe.x, y: safe.y, w: safe.w, h: r4(Math.max(0, box.y - R.spineGapIn - safe.y)) };
  return {
    logo: { kind: art.kind, sizeIn, form, turned: !upright, box, file: art.kind === 'file' ? art.path : null },
    textArea,
  };
}

export interface BackLogoPlan {
  logo: PlacedLogo | null;
  reason?: string;
}

/**
 * The logo at the foot of the back cover, beside the imprint name and the
 * website. `footBottomIn` is the line the foot text stands on (the lower
 * edge of the barcode, or just above the lower edge of the safe area);
 * `barcodeArea` is the area kept for the barcode, when the cover has one.
 * `side` is the side of the back cover the foot stands on: the logo is at
 * that edge, with the lines beside it (left on a left-to-right cover, the
 * side away from the barcode on a right-to-left cover).
 */
export function planBackLogo(g: CoverGeometry, art: LogoArt, footBottomIn: number, barcodeArea: Rect | null, side: 'left' | 'right' = 'left'): BackLogoPlan {
  const R = LOGO_RULES;
  const safe = g.safe.back;
  const sizeIn = R.backCoverIn;
  const form: MarkForm = art.kind === 'mark' ? markForm(sizeIn) : 'standard';
  const ink = logoInk(art, sizeIn, form);
  // The same edge as the back cover text (4 % of the safe width in from the safe area).
  const x = side === 'left' ? safe.x + safe.w * 0.04 : safe.x + safe.w - safe.w * 0.04 - ink.w;
  const box: Rect = { x: r4(x), y: r4(footBottomIn - ink.h), w: r4(ink.w), h: r4(ink.h) };
  const tol = 0.001;
  const inside = box.x >= safe.x - tol && box.y >= safe.y - tol && box.x + box.w <= safe.x + safe.w + tol && box.y + box.h <= safe.y + safe.h + tol;
  const clear = barcodeArea
    ? { x: barcodeArea.x - R.barcodeClearIn, y: barcodeArea.y - R.barcodeClearIn, w: barcodeArea.w + 2 * R.barcodeClearIn, h: barcodeArea.h + 2 * R.barcodeClearIn }
    : null;
  const hitsBarcode = clear !== null && box.x < clear.x + clear.w && clear.x < box.x + box.w && box.y < clear.y + clear.h && clear.y < box.y + box.h;
  if (!inside || hitsBarcode) {
    return { logo: null, reason: 'The back cover has no room for the publisher logo beside the barcode, so the logo is left off the back cover.' };
  }
  return { logo: { kind: art.kind, sizeIn, form, turned: false, box, file: art.kind === 'file' ? art.path : null } };
}
