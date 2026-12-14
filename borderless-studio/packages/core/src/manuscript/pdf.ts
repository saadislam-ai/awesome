/**
 * Manuscript for submission, typewriter style: the standard manuscript format
 * agents and editors ask for, as a PDF set in Courier Prime. The layout is in
 * resources/typst/lib/manuscript.typ; this file gathers the text and the
 * title page facts and runs Typst.
 *
 * The rules (William Shunn's "Proper Manuscript Format", the usual reference):
 *   - Courier Prime 12 pt, double spaced (24 pt from line to line), ragged
 *     right, no hyphens, every paragraph indented half an inch.
 *   - One inch margins on US Letter or A4 paper.
 *   - First page: the author's name and contact details at the top left, the
 *     word count rounded at the top right, the title in capitals and "by"
 *     the author's name in the middle. It has no header and no number.
 *   - Every other page: "Surname / SHORT TITLE / page" at the top right.
 *   - Each chapter on a new page, a third of the way down; scene breaks as a
 *     centred #; THE END after the last chapter.
 *
 * Like the Word manuscript, it carries the text only: the half title, title
 * page, copyright page, contents, "also by" list and index of the printed
 * book are left out, and pictures become a note in square brackets.
 */
import type { BuildContext, ExportCommon } from '../build/pipeline';
import { assembleProject, fontDirs } from '../build/pipeline';
import type { AssembledBook, BuildWarning } from '../build/assemble';
import { roundedWordCount } from '../docx/write';
import { DEFAULT_TYPED_FONT, fontStack } from '../fonts/catalog';
import { authorsLine } from '../model/book';
import { LAYOUT } from '../project/layout';
import { parseTypstLog, pdfPageCount, typstCompile } from '../typeset/interior';
import { joinPath, slugify } from '../util/paths';

export type ManuscriptPaper = 'us-letter' | 'a4';

export interface ManuscriptPdfOptions {
  /** Lines for the top left of the first page: name, address, phone, email. Defaults to the author's name. */
  contact?: string[];
  /** US Letter (the default, as in the Word manuscript) or A4. */
  paper?: ManuscriptPaper;
}

/** The parts of the printed book a manuscript leaves out. */
const LEFT_OUT = new Set(['half-title', 'title-page', 'copyright', 'toc', 'also-by', 'index']);

/** At most this many characters of the title go in the page header. */
const SHORT_TITLE_CHARS = 30;

/** The title as the page header gives it: in capitals, cut after whole words when it is long. */
export function manuscriptShortTitle(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  let out = '';
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if (out && next.length > SHORT_TITLE_CHARS) break;
    out = next;
  }
  return out.replace(/[\s,;:.]+$/, '').toUpperCase();
}

/** The data manuscript.typ reads. */
export function manuscriptData(book: AssembledBook, opts: ManuscriptPdfOptions = {}): Record<string, unknown> {
  const b = book.book;
  const author = authorsLine(b) || b.contributors[0]?.name || '';
  const first = b.contributors.find((c) => c.role === 'author') ?? b.contributors[0];
  const surname = (first?.sortName.split(',')[0] || author.split(' ').pop() || '').trim();
  const contact = (opts.contact ?? []).map((l) => l.trim()).filter(Boolean);
  const sections = book.sections.filter((sec) => !LEFT_OUT.has(sec.kind));
  // "THE END" closes the story, so it goes after the last chapter and before any back matter.
  const endAfter = sections.reduce((last, sec, i) => (sec.zone === 'body' ? i : last), -1);
  const [lang, region] = (b.language || 'en').split('-');
  return {
    title: b.title,
    titleCaps: b.title.toUpperCase(),
    subtitle: b.subtitle ?? '',
    author,
    surname,
    shortTitle: manuscriptShortTitle(b.title),
    contact: contact.length ? contact : [author],
    words: `about ${roundedWordCount(book.stats.words).toLocaleString('en-AU')} words`,
    paper: opts.paper ?? 'us-letter',
    fonts: fontStack(DEFAULT_TYPED_FONT),
    lang: lang.toLowerCase(),
    region: region && /^[A-Za-z]{2}$/.test(region) ? region.toUpperCase() : null,
    sections: sections.map((sec) => ({
      kind: sec.kind,
      label: sec.kind === 'dedication' || sec.kind === 'epigraph' ? '' : sec.label,
      title: sec.kind === 'dedication' || sec.kind === 'epigraph' ? '' : sec.title,
      subtitle: sec.subtitle,
      source: sec.kind === 'epigraph' && typeof sec.data.source === 'string' ? sec.data.source : '',
      blocks: sec.blocks,
    })),
    endAfter,
  };
}

export interface ManuscriptPdfExport {
  ok: boolean;
  pdfPath: string;
  pageCount: number;
  /** The word count printed on the first page. */
  words: number;
  warnings: BuildWarning[];
}

const MAIN_TYP = '#import "lib/manuscript.typ": render-manuscript\n#render-manuscript(json("manuscript.json"))\n';

/** Write the manuscript PDF to exports/<title>_manuscript.pdf (or `outFile`). */
export async function exportManuscriptPdf(
  ctx: BuildContext,
  opts: ExportCommon & ManuscriptPdfOptions & { outFile?: string },
): Promise<ManuscriptPdfExport> {
  const { host, project } = ctx;
  const assembled = await assembleProject(ctx, opts);
  const warnings: BuildWarning[] = assembled.warnings.filter((w) => w.severity === 'fail');
  const buildDir = project.path(LAYOUT.buildDir, 'manuscript');
  await host.mkdirp(joinPath(buildDir, 'lib'));
  const lib = await host.readText(joinPath(ctx.resourcesDir, 'typst', 'lib', 'manuscript.typ'));
  await host.writeText(joinPath(buildDir, 'lib', 'manuscript.typ'), lib);
  await host.writeText(joinPath(buildDir, 'main.typ'), MAIN_TYP);
  await host.writeText(joinPath(buildDir, 'manuscript.json'), JSON.stringify(manuscriptData(assembled, opts)));
  const outFile = opts.outFile ?? project.path(LAYOUT.exportsDir, `${slugify(project.book.title, 40)}_manuscript.pdf`);
  await host.mkdirp(outFile.slice(0, outFile.lastIndexOf('/')));
  const res = await typstCompile(host, buildDir, fontDirs(ctx), 'main.typ', outFile);
  warnings.push(...parseTypstLog(res.stderr));
  const ok = res.code === 0 && (await host.exists(outFile));
  if (!ok && !warnings.some((w) => w.severity === 'fail')) {
    warnings.push({ severity: 'fail', code: 'typst', message: `The manuscript could not be typeset. ${res.stderr.trim().slice(0, 400)}` });
  }
  const pageCount = ok ? await pdfPageCount(await host.readBinary(outFile)) : 0;
  return { ok, pdfPath: ok ? outFile : '', pageCount, words: roundedWordCount(assembled.stats.words), warnings };
}
