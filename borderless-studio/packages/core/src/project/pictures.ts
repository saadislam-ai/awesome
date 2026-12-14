/**
 * Pictures in the text. "Insert a picture" on the Write screen copies the
 * chosen file into the book's images folder and writes one line into the
 * manuscript:
 *
 *   ::image[Caption]{src="images/harbour.jpg" alt="What the picture shows" width="75%"}
 *
 * The description (alt) is what an ebook reader's screen reader says for
 * readers who cannot see the picture; the caption is printed under it.
 */
import type { Book, BookFormat } from '../model/book';
import { preferredMargins } from '../model/design';
import { imageInfo, type ImageInfo } from '../image/info';
import { basename, joinPath, slugify } from '../util/paths';
import { LAYOUT } from './layout';
import type { Project } from './store';

export type PictureWidth = 'full' | 'three-quarters' | 'half';

export const PICTURE_WIDTHS: Record<PictureWidth, number> = { full: 1, 'three-quarters': 0.75, half: 0.5 };

export interface PictureSpec {
  /** Path inside the book folder, such as "images/harbour.jpg". */
  src: string;
  /** Description for readers who cannot see the picture. */
  alt: string;
  /** Printed under the picture; may be empty. */
  caption: string;
  width: PictureWidth;
}

const attr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/[\r\n]+/g, ' ').trim();
const unattr = (v: string) => v.replace(/&quot;/g, '"').replace(/&amp;/g, '&');

/** The manuscript line for a picture. */
export function pictureLine(p: PictureSpec): string {
  const caption = p.caption.replace(/[\r\n]+/g, ' ').trim().replace(/[\\[\]]/g, (c) => `\\${c}`);
  const width = PICTURE_WIDTHS[p.width] === 1 ? '' : ` width="${Math.round(PICTURE_WIDTHS[p.width] * 100)}%"`;
  return `::image[${caption}]{src="${attr(p.src)}" alt="${attr(p.alt)}"${width}}`;
}

/** The picture on a manuscript line written by pictureLine (or by hand in the same form), or null. */
export function readPictureLine(line: string): PictureSpec | null {
  const m = /^\s*::(?:image|figure)(?:\[((?:\\.|[^\]\\])*)\])?\{([^}]*)\}\s*$/.exec(line);
  if (!m) return null;
  const attrs: Record<string, string> = {};
  for (const a of m[2].matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/g)) attrs[a[1]] = unattr(a[2] ?? a[3] ?? a[4] ?? '');
  if (!attrs.src) return null;
  const caption = (m[1] ?? '').replace(/\\(.)/g, '$1');
  const pct = /^(\d+(?:\.\d+)?)\s*%$/.exec(attrs.width ?? '');
  const fraction = pct ? Number(pct[1]) / 100 : attrs.width ? Number(attrs.width) : 1;
  const width: PictureWidth = fraction <= 0.6 ? 'half' : fraction <= 0.85 ? 'three-quarters' : 'full';
  return { src: attrs.src, alt: attrs.alt ?? caption, caption, width };
}

/**
 * Copy a picture file into the book's images folder and return its path in
 * the book. A file of the same name with other contents is never replaced:
 * the copy gets a new name. Only PNG and JPEG pictures are taken, the two
 * kinds that every printer and ebook store accepts.
 */
export async function addPictureToBook(project: Project, sourcePath: string): Promise<{ src: string; info: ImageInfo }> {
  const host = project.host;
  const bytes = await host.readBinary(sourcePath);
  const info = imageInfo(bytes);
  if (info.format !== 'png' && info.format !== 'jpeg') {
    throw new Error(`"${basename(sourcePath)}" is not a PNG or JPEG picture. Save it as PNG or JPEG in a picture program first, then choose it again.`);
  }
  const ext = info.format === 'png' ? 'png' : 'jpg';
  const stem = slugify(basename(sourcePath).replace(/\.[^.]+$/, ''), 40) || 'picture';
  await host.mkdirp(project.path(LAYOUT.imagesDir));
  for (let n = 1; ; n++) {
    const name = `${stem}${n > 1 ? `-${n}` : ''}.${ext}`;
    const target = project.path(LAYOUT.imagesDir, name);
    const src = joinPath(LAYOUT.imagesDir, name);
    if (await host.exists(target)) {
      const same = await host.readBinary(target);
      if (same.length === bytes.length && same.every((b, i) => b === bytes[i])) return { src, info };
      continue;
    }
    await host.writeBinary(target, bytes);
    return { src, info };
  }
}

/** Width of the text on a printed page of this format, in inches (from the trim size and the chosen margins). */
export function printTextWidthIn(book: Book, format?: BookFormat): number | null {
  const f = format ?? book.formats.find((x) => x.enabled && x.type !== 'ebook') ?? book.formats.find((x) => x.type !== 'ebook');
  if (!f) return null;
  const m = /^(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)/i.exec(f.trim);
  if (!m) return null;
  const w = Number(m[1]);
  const h = Number(m[2]);
  const margins = preferredMargins(book.design, w, h);
  return Math.max(1, w - margins.inside - margins.outside);
}

/**
 * How sharp a picture prints at a width, in dots per inch, and what to say
 * about it. Printers ask for 300 dpi. Null when the book has no printed format.
 */
export function pictureSharpness(info: Pick<ImageInfo, 'width' | 'height'>, book: Book, width: PictureWidth, minDpi = 300): { dpi: number; ok: boolean; message: string } | null {
  const text = printTextWidthIn(book);
  if (!text || !info.width) return null;
  const dpiAt = (w: PictureWidth) => Math.floor(info.width / (text * PICTURE_WIDTHS[w]));
  const dpi = dpiAt(width);
  const size = `This picture is ${info.width} x ${info.height} pixels.`;
  if (dpi >= minDpi) return { dpi, ok: true, message: `${size} It prints sharply at this width (${dpi} dpi).` };
  const smaller = (['three-quarters', 'half'] as PictureWidth[]).find((w) => PICTURE_WIDTHS[w] < PICTURE_WIDTHS[width] && dpiAt(w) >= minDpi);
  const names: Record<PictureWidth, string> = { full: 'full width', 'three-quarters': 'three quarters width', half: 'half width' };
  return {
    dpi,
    ok: false,
    message: `${size} At ${names[width]} it prints at ${dpi} dpi; printers ask for ${minDpi}. ${smaller ? `Choose ${names[smaller]} or a larger file.` : 'Choose a larger file if you have one: it will look soft in print.'}`,
  };
}
