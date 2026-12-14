/**
 * Pictures from PDF files. Designers often deliver cover artwork, and
 * publishers their logo, as a PDF. One page of such a PDF is turned into a
 * PNG picture by the typesetting engine (Typst draws PDF pages itself,
 * offline), at 300 dots per inch of the size it is printed at, and the
 * picture is then used like any other. The PDF and the picture both stay in
 * the book folder, side by side.
 */
import type { Host, ToolResult } from '../host';
import { imageInfo } from '../image/info';
import { PDF_PASSWORD, PDF_UNREADABLE, readPdfPages, type PdfFileSummary, type PdfPageSize } from '../pdf/own';
import { LAYOUT } from '../project/layout';
import { basename, joinPath, slugify } from '../util/paths';
import { hashString } from '../util/text';
import type { Book } from '../model/book';
import type { SpecSet } from '../specs';
import { readingDirection } from './direction';
import { coverGeometry, coverKindsFor, type CoverGeometry } from './geometry';

/** What a picture made from a PDF page is for. */
export type PdfPictureUse = 'front' | 'wrap' | 'logo';

/** Dots per inch at the printed size, the resolution printers ask for. */
export const PICTURE_DPI = 300;

/** Longest side of a logo made from a PDF page: 4 in at 300 dots per inch, more than anywhere a logo is printed. */
export const LOGO_FROM_PDF_PX = 1200;

/** Never draw a picture with more pixels than this on a side (a 40 in wide cover at 300 dots per inch). */
const MAX_SIDE_PX = 12000;

export interface PrintedSize {
  widthIn: number;
  heightIn: number;
}

/**
 * The size a cover picture is printed at: the front cover with its bleed (or
 * wrap) for the front picture, the whole cover for a wrap picture. Uses the
 * same area as the cover builder: from the spine fold to the outer edge, over
 * the full height.
 */
export function printedPictureSize(use: 'front' | 'wrap', g: CoverGeometry): PrintedSize {
  if (use === 'wrap') return { widthIn: g.art.w, heightIn: g.art.h };
  const rtl = g.direction === 'rtl';
  const outer = g.frontFlap ? (rtl ? g.frontFlap.x + g.frontFlap.w : g.frontFlap.x) : (rtl ? g.art.x : g.art.x + g.art.w);
  return { widthIn: Math.round((rtl ? g.front.x + g.front.w - outer : outer - g.front.x) * 1000) / 1000, heightIn: g.art.h };
}

/**
 * The largest front picture any print edition of the book needs, so that one
 * picture is sharp enough for all of them. The front cover does not depend on
 * the page count, so any count (and a nominal spine where a platform's
 * template gives it) will do. Null when no print edition can be laid out.
 */
export function largestFrontPicture(specs: SpecSet, book: Pick<Book, 'formats' | 'language'>): PrintedSize | null {
  let best: PrintedSize | null = null;
  for (const f of book.formats) {
    if (f.type === 'ebook') continue;
    for (const p of f.platforms) {
      const spec = specs.platforms[p];
      if (!spec?.print?.formats[f.type]) continue;
      for (const kind of coverKindsFor(spec, f)) {
        const g = coverGeometry(spec, f, 200, { kind, direction: readingDirection(book.language), templateSpineIn: 0.5 }).geometry;
        if (!g) continue;
        const s = printedPictureSize('front', g);
        best = best ? { widthIn: Math.max(best.widthIn, s.widthIn), heightIn: Math.max(best.heightIn, s.heightIn) } : s;
      }
    }
  }
  return best;
}

/**
 * The resolution to draw a PDF page at, in pixels per inch of the page. A
 * cover picture fills its place on the cover (cropped at the edges, never
 * stretched), so the page is drawn large enough for 300 dots per inch in both
 * directions at the printed size. Without a printed size the page is drawn at
 * 300 dots per inch of its own size. A logo gets 1200 pixels on its longest
 * side, whatever the size of the page.
 */
export function pdfPictureResolution(page: PdfPageSize, use: PdfPictureUse, printed?: PrintedSize | null): number {
  const longest = Math.max(page.widthIn, page.heightIn, 0.01);
  let ppi: number;
  if (use === 'logo') ppi = LOGO_FROM_PDF_PX / longest;
  else if (printed && printed.widthIn > 0 && printed.heightIn > 0) ppi = PICTURE_DPI * Math.max(printed.widthIn / Math.max(page.widthIn, 0.01), printed.heightIn / Math.max(page.heightIn, 0.01));
  else ppi = PICTURE_DPI;
  ppi = Math.min(ppi, MAX_SIDE_PX / longest);
  // Rounded up, so the picture never ends a pixel short of 300 dots per inch.
  return Math.max(1, Math.ceil(ppi * 100) / 100);
}

/** Text inside a Typst string. */
const typstString = (s: string): string => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** Path of a file inside the book folder as Typst sees it (the book folder is Typst's root). */
const rootPath = (rel: string): string => '/' + rel.replace(/\\/g, '/').replace(/^\/+/, '');

/** A plain sentence for a failed Typst run on a PDF page. */
function typstProblem(res: ToolResult): string {
  const text = `${res.stderr}\n${res.stdout}`;
  if (res.code === -1) return 'The typesetting engine (Typst), the part of the app that turns PDF pages into pictures, could not be started. Please reinstall Borderless Studio, then press this button again.';
  if (/encrypted|password/i.test(text)) return PDF_PASSWORD;
  if (/could not be loaded|malformed|failed to load PDF/i.test(text)) return PDF_UNREADABLE;
  const first = text.split('\n').map((l) => l.trim()).find((l) => l.startsWith('error:')) ?? text.trim().split('\n')[0] ?? '';
  return `The PDF page could not be turned into a picture (${first.replace(/^error:\s*/, '').slice(0, 200)}). Ask for the file again, or save the page as a PNG or JPEG picture.`;
}

function workDir(projectDir: string): string {
  return joinPath(projectDir, LAYOUT.buildDir, 'pdf-pages');
}

async function runTypst(host: Host, projectDir: string, typ: string, out: string, ppi: number): Promise<ToolResult> {
  return host.runTool('typst', ['compile', '--root', projectDir, '--ignore-system-fonts', '--format', 'png', '--ppi', String(ppi), typ, out], { cwd: workDir(projectDir), timeoutMs: 180_000 });
}

/**
 * Copy a PDF chosen on the computer into the book folder (so the book stays
 * complete when it is moved or backed up) and read its pages. `folder` is
 * relative to the book folder; the copy keeps a tidy form of the file name,
 * with `prefix` in front when given. A file that cannot be read as a PDF is
 * not copied. `existed` says whether a file of that name was there before,
 * so a copy that turns out to be of no use can be removed again.
 */
export async function copyPdfIntoBook(host: Host, projectDir: string, source: string, folder: string, prefix = ''): Promise<{ pdf: string; summary: PdfFileSummary; existed: boolean }> {
  const stem = slugify(basename(source).replace(/\.[^.]+$/, ''), 40) || 'picture';
  const rel = `${folder.replace(/\/+$/, '')}/${prefix}${stem}.pdf`;
  const bytes = await host.readBinary(source);
  const summary = await readPdfPages(bytes);
  const abs = joinPath(projectDir, rel);
  const existed = await host.exists(abs);
  if (summary.ok && abs !== source) {
    await host.mkdirp(joinPath(projectDir, folder));
    await host.writeBinary(abs, bytes);
  }
  return { pdf: rel, summary, existed };
}

export interface PdfPictureResult {
  ok: boolean;
  /** The picture, relative to the book folder (next to the PDF). Empty when it could not be made. */
  picture: string;
  widthPx: number;
  heightPx: number;
  /** Pixels per inch of the PDF page the picture was drawn at. */
  ppi: number;
  /** Dots per inch at the printed size, when the printed size is known. */
  printedDpi: number | null;
  problem?: string;
}

/**
 * Turn one page of a PDF inside the book folder into a PNG picture next to
 * it: "cover/art/front.pdf" gives "cover/art/front.png", or
 * "cover/art/front-page-2.png" for page 2 of a longer file. Cover pictures
 * get a white page behind them, as on paper; a logo keeps a transparent
 * background, so it can stand on a coloured spine.
 */
export async function pictureFromPdf(
  host: Host,
  opts: { projectDir: string; pdf: string; page: number; use: PdfPictureUse; printed?: PrintedSize | null },
): Promise<PdfPictureResult> {
  const fail = (problem: string): PdfPictureResult => ({ ok: false, picture: '', widthPx: 0, heightPx: 0, ppi: 0, printedDpi: null, problem });
  const abs = joinPath(opts.projectDir, opts.pdf);
  if (!(await host.exists(abs))) return fail(`The PDF "${opts.pdf}" is not in the book folder. Choose it again.`);
  const summary = await readPdfPages(await host.readBinary(abs));
  if (!summary.ok) return fail(summary.problem ?? PDF_UNREADABLE);
  const count = summary.pages.length;
  if (!Number.isInteger(opts.page) || opts.page < 1 || opts.page > count) {
    return fail(count === 1 ? `This PDF has only one page; there is no page ${opts.page}.` : `This PDF has ${count} pages; there is no page ${opts.page}. Choose a page from 1 to ${count}.`);
  }
  const size = summary.pages[opts.page - 1];
  const ppi = pdfPictureResolution(size, opts.use, opts.printed);
  const picture = opts.pdf.replace(/\.pdf$/i, '') + (count > 1 ? `-page-${opts.page}` : '') + '.png';
  const work = workDir(opts.projectDir);
  await host.mkdirp(work);
  const typ = joinPath(work, `page-${hashString(`${opts.pdf}|${opts.page}`)}.typ`);
  const fill = opts.use === 'logo' ? 'none' : 'white';
  await host.writeText(typ, `#set page(width: auto, height: auto, margin: 0pt, fill: ${fill})\n#image(${typstString(rootPath(opts.pdf))}, page: ${opts.page})\n`);
  const res = await runTypst(host, opts.projectDir, typ, joinPath(opts.projectDir, picture), ppi);
  if (res.code !== 0) return fail(typstProblem(res));
  const info = imageInfo(await host.readBinary(joinPath(opts.projectDir, picture)));
  const printedDpi = opts.use !== 'logo' && opts.printed && opts.printed.widthIn > 0
    ? Math.round(Math.min(info.width / opts.printed.widthIn, info.height / opts.printed.heightIn) * 10) / 10
    : null;
  return { ok: true, picture, widthPx: info.width, heightPx: info.height, ppi, printedDpi };
}

/**
 * Small pictures of the first pages of a PDF inside the book folder, for
 * choosing a page. All pages are drawn in one run of the typesetting engine,
 * each `heightPx` pixels high. Returns the pictures (full paths), in page order.
 */
export async function pdfThumbnails(
  host: Host,
  opts: { projectDir: string; pdf: string; pages: number; heightPx?: number },
): Promise<{ ok: boolean; files: string[]; problem?: string }> {
  const count = Math.max(1, Math.min(opts.pages, 40));
  const heightPx = opts.heightPx ?? 220;
  const dir = joinPath(workDir(opts.projectDir), `thumbs-${hashString(opts.pdf)}`);
  if (await host.exists(dir)) await host.remove(dir);
  await host.mkdirp(dir);
  const typ = joinPath(dir, 'thumbs.typ');
  await host.writeText(typ, [
    '#set page(width: auto, height: auto, margin: 0pt, fill: white)',
    `#for i in range(1, ${count + 1}) {`,
    '  if i > 1 { pagebreak() }',
    `  image(${typstString(rootPath(opts.pdf))}, page: i, height: 2in)`,
    '}',
    '',
  ].join('\n'));
  const res = await runTypst(host, opts.projectDir, typ, joinPath(dir, 'page-{0p}.png'), heightPx / 2);
  if (res.code !== 0) return { ok: false, files: [], problem: typstProblem(res) };
  const files = (await host.list(dir)).filter((e) => e.isFile && /^page-\d+\.png$/.test(e.name)).map((e) => e.name).sort((a, b) => Number(/\d+/.exec(a)![0]) - Number(/\d+/.exec(b)![0]));
  return { ok: true, files: files.map((n) => joinPath(dir, n)) };
}
