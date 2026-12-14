/**
 * Pictures of the pages of an interior PDF of the publisher's own, for the
 * page preview on Book, Interior design. When a print format uses such a PDF, the
 * design settings are not used for it, so the preview shows the pages that
 * will really be printed. The typesetting engine (Typst) draws PDF pages
 * itself, offline.
 */
import type { Host } from '../host';
import { PDF_PASSWORD, PDF_UNREADABLE } from '../pdf/own';
import { LAYOUT } from '../project/layout';
import { joinPath } from '../util/paths';
import { hashString } from '../util/text';

export interface OwnPagePictures {
  ok: boolean;
  /** Page number to picture file (full path). */
  pages: { number: number; path: string }[];
  problem?: string;
}

const quoted = (s: string): string => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const fromRoot = (rel: string): string => '/' + rel.replace(/\\/g, '/').replace(/^\/+/, '');

/**
 * Draw pages `from` to `to` (counted from 1) of a PDF inside the book folder,
 * at `ppi` pixels per inch of the page. Pages outside the file are left out.
 */
export async function ownInteriorPagePictures(
  host: Host,
  opts: { projectDir: string; pdf: string; pageCount: number; from: number; to: number; ppi?: number },
): Promise<OwnPagePictures> {
  const from = Math.max(1, Math.floor(opts.from));
  const to = Math.min(opts.pageCount, Math.floor(opts.to));
  if (to < from) return { ok: true, pages: [] };
  if (!(await host.exists(joinPath(opts.projectDir, opts.pdf)))) {
    return { ok: false, pages: [], problem: `The interior PDF "${opts.pdf}" is no longer in the book folder. Choose it again under Book, Formats.` };
  }
  const dir = joinPath(opts.projectDir, LAYOUT.buildDir, 'pdf-pages', `own-interior-${hashString(opts.pdf)}`);
  await host.mkdirp(dir);
  const name = `pages-${from}-${to}`;
  const typ = joinPath(dir, `${name}.typ`);
  await host.writeText(typ, [
    '#set page(width: auto, height: auto, margin: 0pt, fill: white)',
    `#for i in range(${from}, ${to + 1}) {`,
    `  if i > ${from} { pagebreak() }`,
    `  image(${quoted(fromRoot(opts.pdf))}, page: i)`,
    '}',
    '',
  ].join('\n'));
  const res = await host.runTool('typst', ['compile', '--root', opts.projectDir, '--ignore-system-fonts', '--format', 'png', '--ppi', String(opts.ppi ?? 80), typ, joinPath(dir, `${name}-{0p}.png`)], { cwd: dir, timeoutMs: 180_000 });
  if (res.code !== 0) {
    const text = `${res.stderr}\n${res.stdout}`;
    if (res.code === -1) return { ok: false, pages: [], problem: 'The typesetting engine (Typst), the part of the app that draws the pages, could not be started. Please reinstall Borderless Studio, then press "Draw the pages again".' };
    if (/encrypted|password/i.test(text)) return { ok: false, pages: [], problem: PDF_PASSWORD };
    return { ok: false, pages: [], problem: PDF_UNREADABLE };
  }
  const pattern = new RegExp(`^${name}-(\\d+)\\.png$`);
  const files = (await host.list(dir)).filter((e) => e.isFile && pattern.test(e.name));
  const pages = files
    .map((e) => ({ number: from + Number(pattern.exec(e.name)![1]) - 1, path: joinPath(dir, e.name) }))
    .sort((a, b) => a.number - b.number);
  return { ok: true, pages };
}
