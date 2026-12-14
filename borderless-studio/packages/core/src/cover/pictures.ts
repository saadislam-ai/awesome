/**
 * How large a cover picture must be. The Cover screen works the size out for
 * the cover chosen and says it in pixels, and judges a picture as soon as it
 * is chosen, so a picture that is too small is found before any file is
 * built. The same rules as the checks of the finished files: 300 dots per
 * inch at the printed size for print (a picture below two thirds of that is
 * a fault, between the two a warning), and the store's pixel size for an
 * ebook cover.
 */
import type { CoverGeometry } from './geometry';
import type { CoverDesign } from './model';
import { PICTURE_DPI, printedPictureSize, type PrintedSize } from './pdfart';

export interface PixelSize {
  widthPx: number;
  heightPx: number;
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/**
 * The area the front picture fills, in inches, as the cover library lays it
 * out: the front cover with its bleed (from the spine fold to the outer
 * edge), or for the Classic layout with the picture in the upper part only,
 * from the top edge to just over half way down the safe area.
 */
export function frontPictureArea(g: CoverGeometry, design: Pick<CoverDesign, 'layout' | 'art'>): PrintedSize {
  const full = printedPictureSize('front', g);
  if (design.layout === 'classic' && design.art.frontMode === 'top') {
    const s = g.safe.front;
    return { widthIn: full.widthIn, heightIn: r3(s.y - g.art.y + s.h * 0.52) };
  }
  return full;
}

/** Pixels a picture needs to print sharply over an area: 300 for each inch, rounded up. */
export function pixelsFor(area: PrintedSize, dpi = PICTURE_DPI): PixelSize {
  return { widthPx: Math.ceil(area.widthIn * dpi - 1e-6), heightPx: Math.ceil(area.heightIn * dpi - 1e-6) };
}

export type PictureVerdict = 'enough' | 'low' | 'poor';

export interface PrintPictureJudgement {
  /** Dots per inch the picture prints at. It fills the area and is cropped at the edges, never stretched. */
  dpi: number;
  verdict: PictureVerdict;
}

/**
 * How sharply a picture prints over an area. "low" is below the platform's
 * figure, "poor" below two thirds of it, as the check of the cover file says.
 */
export function judgePrintPicture(px: PixelSize, area: PrintedSize, minDpi = PICTURE_DPI): PrintPictureJudgement {
  const dpi = Math.min(px.widthPx / Math.max(area.widthIn, 0.01), px.heightPx / Math.max(area.heightIn, 0.01));
  const verdict: PictureVerdict = dpi + 1 >= minDpi ? 'enough' : dpi < minDpi * 0.67 ? 'poor' : 'low';
  return { dpi: Math.round(dpi), verdict };
}

export interface EbookPictureJudgement {
  /** How many times the picture is enlarged to fill the ebook cover; 1 or less is sharp. */
  enlarged: number;
  verdict: PictureVerdict;
}

/**
 * How a front picture serves an ebook cover of the store's pixel size. It
 * fills the cover and is cropped at the edges. Enlarged up to 10 % it still
 * looks sharp; up to one and a half times it looks soft; beyond that blurred.
 */
export function judgeEbookPicture(px: PixelSize, cover: PixelSize): EbookPictureJudgement {
  const enlarged = Math.max(cover.widthPx / Math.max(px.widthPx, 1), cover.heightPx / Math.max(px.heightPx, 1));
  const verdict: PictureVerdict = enlarged <= 1.1 ? 'enough' : enlarged <= 1.5 ? 'low' : 'poor';
  return { enlarged: Math.round(enlarged * 10) / 10, verdict };
}

/**
 * The smallest picture in the same proportions as `px` that is large enough:
 * a picture fills its area and is cropped at the edges, so one side matches
 * the area exactly and the other is longer. `scale` is how many times larger
 * it must be. A hundredth of a pixel is allowed for, so that a size read back
 * from a finished PDF (where positions are rounded) gives the same answer as
 * the Cover screen.
 */
export function largerPicture(px: PixelSize, scale: number): PixelSize {
  return { widthPx: Math.ceil(px.widthPx * scale - 0.01), heightPx: Math.ceil(px.heightPx * scale - 0.01) };
}

/**
 * The picture to ask for when one of `px` prints at `dpi` dots per inch and
 * `minDpi` are needed: the same picture made larger, in its own proportions.
 * The Cover screen and the check of the cover file both say this size.
 */
export function pictureForDpi(px: PixelSize, dpi: number, minDpi = PICTURE_DPI): PixelSize {
  return largerPicture(px, minDpi / Math.max(dpi, 1e-6));
}

/** A pixel size as people write it: "1,690 x 2,625 pixels". */
export function pixelText(px: PixelSize): string {
  return `${px.widthPx.toLocaleString('en-AU')} x ${px.heightPx.toLocaleString('en-AU')} pixels`;
}

/**
 * What the Cover screen says beside a chosen picture: its size, and whether
 * it is large enough for the print cover chosen. `name` is the file name.
 */
export function printPictureNote(name: string, px: PixelSize, area: PrintedSize, minDpi = PICTURE_DPI): { verdict: PictureVerdict; text: string } {
  const j = judgePrintPicture(px, area, minDpi);
  const size = `${name}, ${pixelText(px)}`;
  if (j.verdict === 'enough') return { verdict: j.verdict, text: `${size}: large enough (${j.dpi} dots per inch in print).` };
  const exact = Math.min(px.widthPx / Math.max(area.widthIn, 0.01), px.heightPx / Math.max(area.heightIn, 0.01));
  const need = pixelText(pictureForDpi(px, exact, minDpi));
  return {
    verdict: j.verdict,
    text: `${size}: too small, it would print at ${j.dpi} dots per inch and look ${j.verdict === 'poor' ? 'blurred' : 'slightly soft'}. Use a picture of at least ${need}.`,
  };
}

/** The same for an ebook cover of the store's pixel size. */
export function ebookPictureNote(name: string, px: PixelSize, cover: PixelSize): { verdict: PictureVerdict; text: string } {
  const j = judgeEbookPicture(px, cover);
  const size = `${name}, ${pixelText(px)}`;
  if (j.verdict === 'enough') return { verdict: j.verdict, text: `${size}: large enough for the ebook cover.` };
  const scale = Math.max(cover.widthPx / Math.max(px.widthPx, 1), cover.heightPx / Math.max(px.heightPx, 1));
  return {
    verdict: j.verdict,
    text: `${size}: too small, it is enlarged ${j.enlarged} times to fill the ${pixelText(cover)} ebook cover and looks ${j.verdict === 'poor' ? 'blurred' : 'slightly soft'} on the shop page. Use a picture of at least ${pixelText(largerPicture(px, scale))}.`,
  };
}
