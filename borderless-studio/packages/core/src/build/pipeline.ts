/**
 * Export pipelines: the few functions the app and the command line tool call
 * to turn a project into finished files.
 */
import type { Host } from '../host';
import { strictestRules, type InteriorRules } from '../calc/geometry';
import { fontInfo } from '../fonts/catalog';
import { loadBookFonts, loadFontFiles } from '../fonts/bookfonts';
import type { CriticView } from '../markdown/critic';
import { bookWebsite, getFormat, ownCoverInUse, ownInteriorInUse, resolveImprintLogo, type BookFormat, type OwnPdf, type PlatformId } from '../model/book';
import { OWN_PDF_DIR, PDF_LOCKED, blankPagesNeeded, describeOwnPdfChanges, prepareOwnPrintPdf, readPdfPages } from '../pdf/own';
import { displayIsbn, type IsbnRegister } from '../isbn';
import { LAYOUT } from '../project/layout';
import type { Project } from '../project/store';
import { bundledSpecsDir, interiorRules, trimAvailability, type SpecSet } from '../specs';
import { largePrintChecks, loadLargePrintSpec } from '../preflight/largeprint';
import { findBlocks, walkInlines } from '../markdown/ir';
import { typedStylesUsed } from '../fonts/typewriter';
import { buildInterior, renderInteriorPreview, type InteriorPreview, type InteriorResult } from '../typeset/interior';
import { buildEpub, mediaTypeForImage, type EpubFont, type EpubImage, type EpubResult } from '../epub/build';
import { runEpubCheck, type EpubCheckResult } from '../epub/epubcheck';
import { basename, joinPath, slugify } from '../util/paths';
import { rgbToCmykConverter } from '../color/cmyk';
import type { PdfxOptions } from '../pdf/pdfx';
import { inspectPdf } from '../pdf/inspect';
import { imageInfo } from '../image/info';
import { textNodes } from '../model/book';
import { buildCoverPdf, buildEbookCover, ebookCoverInput, renderCoverPreview, renderEbookCoverPreview, renderSuppliedCoverPreview, type CoverBuildInput, type CoverEnv, type CoverPdfResult, type EbookCoverResult } from '../cover/build';
import { coverGeometry, coverKindsFor, estimatedSpineIn, type CoverGeometryResult, type CoverKind } from '../cover/geometry';
import { CoverDesignSchema, type CoverDesign } from '../cover/model';
import { bookMockup } from '../cover/mockup';
import { readingDirection, reversesPages } from '../cover/direction';
import { buildDocx, type DocxLayout } from '../docx/write';
import { decodePng, encodePng, flattenAlpha } from '../image/png';
import { platformAcceptsLanguage } from '../metadata/platforms';
import { ebookCoverSourceProblem, formatPreflight, languageInWords, manuscriptChecks, preflightCover, preflightEpub, preflightInterior, remarkCheck, summarise, type EbookCoverSource, type ManuscriptDoc, type PreflightReport } from '../preflight/index';
import type { PlatformSpec } from '../specs/schema';
import { assembleBook, type AlsoByGroup, type AssembledBook, type BuildWarning } from './assemble';
import { retireOlderExports } from './results';

export interface BuildContext {
  host: Host;
  project: Project;
  specs: SpecSet;
  /** Folder with bundled fonts, the Typst library and lookups. */
  resourcesDir: string;
  /** The publisher's ISBN register, for hyphenated ISBNs on the copyright page. */
  isbnRegister?: IsbnRegister | null;
  alsoBy?: AlsoByGroup[];
  /** The publisher's website from Settings, Publisher, for books that have none of their own. */
  publisherWebsite?: string;
  /** The library's folder of personal spec file copies, when the build runs inside a library. */
  userSpecsDir?: string;
}

export interface ExportCommon {
  formatId: string;
  criticView?: CriticView;
  /** Only the first N chapters (sample builder). */
  sampleChapters?: number;
  /** Text of the closing page of a sample ("The whole book is available from ..."). */
  sampleEnding?: string;
  /** Advance reader copy: watermark text and a notice on the copyright page. */
  watermark?: string;
  notice?: string;
  /** Suffix added to the output file name, for example "sample" or "arc". */
  variant?: string;
}

/**
 * `finishedBook`: the result is a book for readers (the ebook, the printed pages, the Word file for a store),
 * so it may end with the publisher's page. Manuscripts, scripts and fact sheets leave it out.
 */
export async function assembleProject(ctx: BuildContext, opts: ExportCommon, finishedBook = false): Promise<AssembledBook> {
  await readyFonts(ctx);
  const docs = await ctx.project.readAllDocs();
  return assembleBook(ctx.project.book, ctx.project.binder, docs, {
    formatId: opts.formatId,
    criticView: opts.criticView,
    sampleChapters: opts.sampleChapters,
    sampleEnding: opts.sampleEnding,
    notice: opts.notice,
    alsoBy: ctx.alsoBy,
    publisherSite: ctx.publisherWebsite,
    publisherPage: finishedBook,
    isbnDisplay: (isbn) => displayIsbn(ctx.isbnRegister ?? null, isbn),
  });
}

/**
 * Make the fonts in the book's own fonts folder known to the catalogue (fonts/bookfonts.ts). Every build
 * starts with this, so a font copied into the book is treated like a shipped one: its styles, its kind
 * and its files for the ebook. Costs one look at the folder when nothing in it changed.
 */
export async function readyFonts(ctx: BuildContext): Promise<void> {
  await loadBookFonts(ctx.host, ctx.project);
}

export function fontDirs(ctx: BuildContext): string[] {
  const base = joinPath(ctx.resourcesDir, 'fonts');
  // One --font-path per family folder keeps Typst's scan small; the project's own fonts folder comes last.
  return [base, ctx.project.path('fonts')];
}

/** Names of the platforms as the screens show them, for messages about a missing spec file. */
const PLATFORM_NAMES: Record<string, string> = { kdp: 'Amazon KDP', ingramspark: 'IngramSpark', draft2digital: 'Draft2Digital' };

/** The message for a platform whose rules could not be read: what happened and where to put it right. */
export function missingRulesMessage(platform: string, part: 'print' | 'ebook' | '' = ''): string {
  const name = PLATFORM_NAMES[platform] ?? platform;
  return `The app has no ${part ? part + ' ' : ''}rules for ${name}, so this file cannot be made. Open Settings, Platform rules, press Open next to ${name} and correct the mistake in your copy (or press "Go back to the file that came with the app"). Then press this button again.`;
}

/** Every platform other than this one, so that a check can name one that takes what this one refuses. */
function otherPlatforms(ctx: BuildContext, platform: PlatformId): PlatformSpec[] {
  return Object.values(ctx.specs.platforms).filter((s): s is PlatformSpec => Boolean(s) && s!.platform !== platform);
}

/** Earlier files moved to exports/older by a build: the folder and the file names. */
export interface MovedExports {
  folder: string;
  files: string[];
}

export function exportBaseName(ctx: BuildContext, opts: ExportCommon, platform?: string): string {
  const parts = [slugify(ctx.project.book.title, 40), opts.formatId];
  if (platform) parts.push(platform);
  if (opts.variant) parts.push(opts.variant);
  return parts.join('_');
}

/** A file that comes from a PDF of the publisher's own, copied instead of made by the app. */
export interface OwnFileUse {
  /** The PDF inside the book folder. */
  file: string;
  /** Its name as it was chosen. */
  name: string;
  /** What was done to the copy for the printer, in plain words. Empty when the copy is the file exactly as it is. */
  changes: string[];
}

export interface InteriorExport extends InteriorResult {
  platforms: PlatformId[];
  rules: InteriorRules;
  assembled: AssembledBook;
  /** Set when the interior is the publisher's own PDF, copied instead of typeset. */
  own?: OwnFileUse;
  /** Earlier files that this file replaces, moved to exports/older (the title changed since they were built). */
  moved?: MovedExports;
}

export interface InteriorExportOptions extends ExportCommon {
  /**
   * The platform the file is for. Each platform gets its own PDF because the
   * page count rules differ (IngramSpark needs a blank last page, for example).
   */
  platform: PlatformId;
  outFile?: string;
  bookmarks?: boolean;
  pageCountHint?: number;
  /**
   * "auto" (default) writes PDF/X-1a when the platform's spec file lists it;
   * "plain" always writes an ordinary PDF.
   */
  pdfStandard?: 'auto' | 'plain';
}

/** Location of the CMYK profile that describes the press condition used for colour conversion. */
export const PRINT_PROFILE = 'icc/CGATS001Compat-v2-micro.icc';

/**
 * PDF/X settings for a platform and format, or null when the platform does
 * not ask for PDF/X. The colour converter is only built when the interior or
 * cover can contain colour.
 */
export async function pdfxOptions(ctx: BuildContext, platform: PlatformId, needsColour: boolean, maxInkPercent?: number | null): Promise<PdfxOptions | null> {
  const spec = ctx.specs.platforms[platform];
  const standards = spec?.print?.interiorFile.pdfStandards ?? [];
  if (!standards.some((s) => /^PDF\/X-1a/i.test(s))) return null;
  const opts: PdfxOptions = {};
  if (needsColour) {
    const profilePath = joinPath(ctx.resourcesDir, PRINT_PROFILE);
    if (await ctx.host.exists(profilePath)) {
      const conv = rgbToCmykConverter(await ctx.host.readBinary(profilePath), { inkLimit: (maxInkPercent ?? 240) / 100 });
      opts.rgbToCmyk = (rgb) => conv.pixels(rgb, 3);
    }
  }
  return opts;
}

/** Build the print interior PDF for one format and one platform. */
export async function exportInterior(ctx: BuildContext, opts: InteriorExportOptions): Promise<InteriorExport> {
  const { project, specs, host } = ctx;
  const format = getFormat(project.book, opts.formatId);
  if (format.type === 'ebook') throw new Error('The ebook format has no print interior. Choose a paperback or hardcover format.');
  const spec = specs.platforms[opts.platform];
  if (!spec || !spec.print) throw new Error(missingRulesMessage(opts.platform, 'print'));
  // An edition with an interior PDF of the publisher's own: the file is copied, not typeset.
  // Samples, advance reader copies and reading copies with bookmarks are still typeset from the manuscript.
  const own = ownInteriorInUse(format);
  if (own && !opts.variant && !opts.sampleChapters && !opts.bookmarks) return exportOwnInterior(ctx, format, own, opts);
  const assembled = await assembleProject(ctx, opts, true);
  const rules = interiorRules(spec, format.type);
  const avail = trimAvailability(spec, format);
  const pre: BuildWarning[] = [];
  if (avail.problem) pre.push({ severity: 'fail', code: 'trim-unavailable', message: avail.problem });
  if (!avail.trim) {
    return {
      ok: false, pdfPath: '', pageCount: 0, contentPages: 0, blankPagesAdded: 0,
      margins: { margins: { top: 0, bottom: 0, inside: 0, outside: 0 }, raised: [], headerGapIn: 0, footerGapIn: 0 },
      page: { trimWidthIn: 0, trimHeightIn: 0, bleedIn: 0, pdfWidthIn: 0, pdfHeightIn: 0 },
      passes: 0, warnings: [...assembled.warnings, ...pre], log: '', pdfStandard: null, images: [], platforms: [opts.platform], rules, assembled,
    };
  }
  const base = exportBaseName(ctx, opts, opts.platform);
  const outFile = opts.outFile ?? project.path(LAYOUT.exportsDir, `${base}_interior.pdf`);
  const result = await buildInterior(host, assembled, {
    projectDir: project.dir,
    buildDir: project.path(LAYOUT.buildDir, `${opts.formatId}-${opts.platform}${opts.variant ? '-' + opts.variant : ''}`),
    outFile,
    trim: { id: avail.trim.id, widthIn: avail.trim.widthIn, heightIn: avail.trim.heightIn },
    rules,
    pageLimits: avail.pages ?? undefined,
    typstLibDir: joinPath(ctx.resourcesDir, 'typst', 'lib'),
    fontDirs: fontDirs(ctx),
    watermark: opts.watermark,
    bookmarks: opts.bookmarks,
    pageCountHint: opts.pageCountHint,
    greyscaleImages: format.ink === 'bw' && assembled.design.greyscaleImages,
    // Reading copies with bookmarks and links are ordinary PDFs: PDF/X forbids links.
    pdfx: opts.pdfStandard === 'plain' || opts.bookmarks
      ? null
      : await pdfxOptions(ctx, opts.platform, format.ink !== 'bw' || !assembled.design.greyscaleImages, spec.print.interiorFile.maxInkPercent),
    // Print files of a right-to-left book go in reverse page order where the platform asks for it (IngramSpark).
    // Samples and review copies are for reading, so they keep the normal order.
    reversePages: reversesPages(spec, readingDirection(project.book.language)) && !opts.bookmarks && !opts.variant && !opts.sampleChapters,
  });
  result.warnings.unshift(...pre);
  if (pre.some((w) => w.severity === 'fail')) result.ok = false;
  // Remember the page count: the cover's spine width depends on it. Samples and review copies do not count.
  if (result.pageCount > 0 && !opts.variant && !opts.sampleChapters) {
    await project.writeData(`${LAYOUT.buildDir}/${opts.formatId}-${opts.platform}/last.json`, { pageCount: result.pageCount, builtAt: new Date().toISOString() });
  }
  const moved = !opts.outFile && result.pdfPath ? await retireOlderExports(host, [outFile, outFile.replace(/_interior\.pdf$/, '_preflight.txt')]) : undefined;
  return { ...result, platforms: [opts.platform], rules, assembled, moved };
}

/**
 * The interior of an edition that uses a PDF of the publisher's own: the
 * file is copied into the exports folder under the usual name. Blank pages
 * are added at the end where the printer needs an even page count or a blank
 * last page, and links and bookmarks are removed where the printer asks for
 * that; nothing printed on a page changes, and colours are never converted
 * (a PDF made elsewhere may hold colours and transparency that a conversion
 * could change or that PDF/X-1a does not allow, so the file is checked only).
 * For a book read from right to left, a printer that asks for the pages in
 * reverse order (IngramSpark) gets them reversed when the publisher asked
 * for that (reverseForPrinter): the PDF itself stays in reading order.
 */
async function exportOwnInterior(ctx: BuildContext, format: BookFormat, own: OwnPdf, opts: InteriorExportOptions): Promise<InteriorExport> {
  const { project, host } = ctx;
  const spec = ctx.specs.platforms[opts.platform]!;
  const type = format.type as 'paperback' | 'hardcover';
  const rules = interiorRules(spec, type);
  const avail = trimAvailability(spec, format);
  // Assembled for the shape of the result only; its messages are about the manuscript, not this file.
  const assembled = await assembleProject(ctx, opts);
  const warnings: BuildWarning[] = [];
  if (avail.problem) warnings.push({ severity: 'fail', code: 'trim-unavailable', message: avail.problem });
  const m = /^([\d.]+)x([\d.]+)$/.exec(format.trim);
  const trim = avail.trim ?? { widthIn: m ? Number(m[1]) : 6, heightIn: m ? Number(m[2]) : 9 };
  const use: OwnFileUse = { file: own.file, name: own.name || basename(own.file), changes: [] };
  const outFile = opts.outFile ?? project.path(LAYOUT.exportsDir, `${exportBaseName(ctx, opts, opts.platform)}_interior.pdf`);
  const result = (pdfPath: string, pageCount: number, contentPages: number, added: number, size: { w: number; h: number }, pdfStandard: string | null, reversed = false): InteriorExport => ({
    ok: Boolean(pdfPath) && !warnings.some((w) => w.severity === 'fail'), pdfPath, pageCount, contentPages, blankPagesAdded: added,
    margins: { margins: { top: 0, bottom: 0, inside: 0, outside: 0 }, raised: [], headerGapIn: 0, footerGapIn: 0 },
    page: { trimWidthIn: trim.widthIn, trimHeightIn: trim.heightIn, bleedIn: format.bleed ? rules.bleedIn : 0, pdfWidthIn: size.w, pdfHeightIn: size.h },
    passes: 0, warnings, log: '', pdfStandard, images: [], platforms: [opts.platform], rules, assembled, own: use, reversed,
  });
  const abs = project.path(own.file);
  if (!(await host.exists(abs))) {
    warnings.push({ severity: 'fail', code: 'own-missing', message: `Your own interior PDF "${use.name}" is no longer in the book folder (${own.file}). Choose it again under Book, Formats, or switch this format back to "Typeset from the manuscript".` });
    return result('', 0, 0, 0, { w: 0, h: 0 }, null);
  }
  const bytes = await host.readBinary(abs);
  const summary = await readPdfPages(bytes);
  if (!summary.ok || summary.locked) {
    warnings.push({ severity: 'fail', code: 'own-unreadable', message: summary.locked ? PDF_LOCKED : (summary.problem ?? 'The PDF could not be read.') });
    return result('', 0, 0, 0, { w: 0, h: 0 }, null);
  }
  // Only the last page is analysed here: is anything printed on it?
  const count = summary.pages.length;
  const read = await inspectPdf(bytes, { pages: [count] });
  const lastBlank = read.pages[count - 1]?.ink === null;
  // book.json keeps the page count, which sets the spine width of the cover; keep it true to the file.
  if (own.pages !== count || own.lastPageBlank !== lastBlank) {
    own.pages = count;
    own.lastPageBlank = lastBlank;
    await project.saveBook();
  }
  const rightToLeft = readingDirection(project.book.language) === 'rtl';
  const wantsReverse = reversesPages(spec, readingDirection(project.book.language));
  const reverse = wantsReverse && own.reverseForPrinter === true;
  if (wantsReverse && !reverse) {
    warnings.push({ severity: 'warn', code: 'own-page-order', message: `${spec.displayName} asks for the pages of a book read from right to left in reverse order: the last page of the book first. If your PDF is in reading order, the app can make the copy for ${spec.displayName} in reverse order (nothing on the pages changes). If your PDF is already in reverse order, upload it as it is.` });
  }
  const added = blankPagesNeeded(count, lastBlank, rules);
  let prepared: Awaited<ReturnType<typeof prepareOwnPrintPdf>>;
  try {
    prepared = await prepareOwnPrintPdf(bytes, { addBlankPages: added, removeLinks: !spec.print!.interiorFile.bookmarksAllowed, reverse, rightToLeft });
  } catch (e) {
    warnings.push({ severity: 'fail', code: 'own-unreadable', message: `The PDF could not be prepared for ${spec.displayName} (${e instanceof Error ? e.message : String(e)}). Make the PDF again, or add the blank pages at the end yourself.` });
    return result('', 0, 0, 0, { w: 0, h: 0 }, null);
  }
  use.changes = describeOwnPdfChanges(prepared.changes, spec.displayName);
  await host.mkdirp(outFile.slice(0, outFile.lastIndexOf('/')));
  await host.writeBinary(outFile, prepared.bytes);
  const first = read.pages[0];
  const done = result(outFile, count + prepared.changes.blankPagesAdded, count, prepared.changes.blankPagesAdded, { w: Math.round((first.width / 72) * 1000) / 1000, h: Math.round((first.height / 72) * 1000) / 1000 }, read.pdfx, Boolean(prepared.changes.reversed));
  if (!opts.outFile) done.moved = await retireOlderExports(host, [outFile, outFile.replace(/_interior\.pdf$/, '_preflight.txt')]);
  return done;
}

/**
 * Make the copy of your own interior PDF for printers that ask for reverse
 * page order (right-to-left books at IngramSpark) with the pages reversed, or
 * stop doing so. The choice is kept with the format; the book is saved.
 */
export async function setOwnInteriorReversed(ctx: BuildContext, formatId: string, reverse: boolean): Promise<void> {
  const own = ownInteriorInUse(getFormat(ctx.project.book, formatId));
  if (!own) throw new Error('This format is typeset from the manuscript, so there is no PDF of your own to put in reverse order.');
  own.reverseForPrinter = reverse;
  await ctx.project.saveBook();
}

/** Where a PDF of the publisher's own is kept in the book folder. */
export function ownPdfPath(formatId: string, what: 'interior' | { platform: PlatformId; kind: CoverKind }): string {
  if (what === 'interior') return `${OWN_PDF_DIR}/${formatId}_interior.pdf`;
  const suffix = what.kind === 'paperback' ? 'cover' : what.kind === 'case-laminate' ? 'case-cover' : 'dust-jacket';
  return `${OWN_PDF_DIR}/${formatId}_${what.platform}_${suffix}.pdf`;
}

/**
 * Copy a PDF of the publisher's own into the book folder and read what the
 * app needs to know about it: pages, page size, and for an interior whether
 * its last page is blank. A file that cannot be read, or is locked, is not
 * copied; the answer then says why.
 */
async function takeOwnPdf(ctx: BuildContext, source: string, rel: string, interior: boolean): Promise<{ ok: true; own: OwnPdf } | { ok: false; problem: string }> {
  const bytes = await ctx.host.readBinary(source);
  const summary = await readPdfPages(bytes);
  if (!summary.ok) return { ok: false, problem: summary.problem ?? 'The file could not be read as a PDF.' };
  if (summary.locked) return { ok: false, problem: PDF_LOCKED };
  const count = summary.pages.length;
  const read = await inspectPdf(bytes, interior ? { pages: [count] } : { shallow: true });
  const first = read.pages[0];
  await ctx.host.mkdirp(ctx.project.path(OWN_PDF_DIR));
  await ctx.host.writeBinary(ctx.project.path(rel), bytes);
  return {
    ok: true,
    own: {
      use: true, file: rel, name: basename(source), pages: count,
      widthIn: Math.round((first.width / 72) * 1000) / 1000, heightIn: Math.round((first.height / 72) * 1000) / 1000,
      lastPageBlank: interior ? read.pages[count - 1]?.ink === null : false,
    },
  };
}

/** Use a finished interior PDF of the publisher's own for a print edition. The book is saved. */
export async function chooseOwnInterior(ctx: BuildContext, formatId: string, source: string): Promise<{ ok: boolean; problem?: string; own?: OwnPdf }> {
  const format = getFormat(ctx.project.book, formatId);
  if (format.type === 'ebook') throw new Error('An ebook is made from the manuscript. Choose a paperback or hardcover format for an interior PDF.');
  const res = await takeOwnPdf(ctx, source, ownPdfPath(formatId, 'interior'), true);
  if (!res.ok) return res;
  format.ownInterior = res.own;
  await ctx.project.saveBook();
  return { ok: true, own: res.own };
}

/** Use a finished cover PDF of the publisher's own for an edition, platform and cover kind. The book is saved. */
export async function chooseOwnCover(ctx: BuildContext, target: { formatId: string; platform: PlatformId; kind: CoverKind }, source: string): Promise<{ ok: boolean; problem?: string; own?: OwnPdf }> {
  const format = getFormat(ctx.project.book, target.formatId);
  if (format.type === 'ebook') throw new Error('An ebook has no print cover. Choose a paperback or hardcover format.');
  const res = await takeOwnPdf(ctx, source, ownPdfPath(target.formatId, { platform: target.platform, kind: target.kind }), false);
  if (!res.ok) return res;
  format.ownCovers = { ...(format.ownCovers ?? {}), [`${target.platform}/${target.kind}`]: res.own };
  await ctx.project.saveBook();
  return { ok: true, own: res.own };
}

/**
 * Check the interior PDF of the publisher's own for one platform without
 * touching the exports folder: the copy for the printer is made in the build
 * folder and checked there.
 */
export async function checkOwnInterior(ctx: BuildContext, formatId: string, platform: PlatformId): Promise<{ interior: InteriorExport; report: PreflightReport }> {
  if (!ownInteriorInUse(getFormat(ctx.project.book, formatId))) throw new Error('This format is typeset from the manuscript; it has no interior PDF of your own to check.');
  const outFile = ctx.project.path(LAYOUT.buildDir, `own-${formatId}-${platform}`, 'interior.pdf');
  const interior = await exportInterior(ctx, { formatId, platform, outFile });
  return { interior, report: await preflightInteriorFile(ctx, interior, platform) };
}

export interface InteriorPreviewRequest {
  formatId: string;
  /** Platforms whose rules the preview should respect. Defaults to every print platform of the edition. */
  platforms?: PlatformId[];
  from: number;
  to: number;
  ppi?: number;
  criticView?: CriticView;
}

export interface InteriorPreviewExport extends InteriorPreview {
  platforms: PlatformId[];
  rules: InteriorRules;
  problems: string[];
}

/**
 * Draw pages of an edition for the design screen. When the edition goes to
 * several platforms the strictest rule of each kind is used, which is what a
 * single design has to satisfy.
 */
export async function previewInterior(ctx: BuildContext, req: InteriorPreviewRequest): Promise<InteriorPreviewExport> {
  const { project, specs, host } = ctx;
  const format = getFormat(project.book, req.formatId);
  if (format.type === 'ebook') throw new Error('The ebook has no pages to preview. Choose a paperback or hardcover format.');
  const type = format.type;
  const ticked = (req.platforms ?? format.platforms).filter((p) => specs.platforms[p]?.print?.formats[type]);
  // A platform that does not accept the book's language for this format will not print it: its rules and its name are left out.
  const platforms = ticked.filter((p) => platformAcceptsLanguage(specs.platforms[p], type, project.book.language));
  const refused = ticked.filter((p) => !platforms.includes(p)).map((p) => specs.platforms[p]!.displayName);
  const rules = combinedRules(specs, platforms, type);
  const problems: string[] = [];
  let trim: { id: string; widthIn: number; heightIn: number } | null = null;
  for (const p of platforms) {
    const avail = trimAvailability(specs.platforms[p]!, format);
    if (avail.problem) problems.push(avail.problem);
    if (avail.trim && !trim) trim = { id: avail.trim.id, widthIn: avail.trim.widthIn, heightIn: avail.trim.heightIn };
  }
  if (!trim) {
    // No platform offers this size: still show the pages, so the design can be judged.
    const m = /^([\d.]+)x([\d.]+)$/.exec(format.trim);
    trim = { id: format.trim, widthIn: m ? Number(m[1]) : 6, heightIn: m ? Number(m[2]) : 9 };
    if (platforms.length === 0) {
      problems.push(refused.length
        ? `${refused.join(' and ')} ${refused.length === 1 ? 'does' : 'do'} not accept ${type}s in ${languageInWords(project.book.language)}, so general print rules are used for the preview.`
        : 'No print platform is ticked for this format, so general print rules are used for the preview.');
    }
  }
  const assembled = await assembleProject(ctx, { formatId: req.formatId, criticView: req.criticView }, true);
  const known = platforms.length ? await lastPageCount(ctx, req.formatId, platforms[0]) : null;
  const res = await renderInteriorPreview(host, assembled, {
    projectDir: project.dir,
    buildDir: project.path(LAYOUT.buildDir, `preview-${req.formatId}`),
    outFile: '',
    trim, rules,
    typstLibDir: joinPath(ctx.resourcesDir, 'typst', 'lib'),
    fontDirs: fontDirs(ctx),
    greyscaleImages: format.ink === 'bw' && assembled.design.greyscaleImages,
    from: req.from, to: req.to, ppi: req.ppi, pageCount: known ?? undefined,
  });
  return { ...res, platforms, rules, problems };
}

/** Rules strict enough for several platforms at once, used by the live preview. */
export function combinedRules(specs: SpecSet, platforms: PlatformId[], type: 'paperback' | 'hardcover'): InteriorRules {
  const list: InteriorRules[] = [];
  for (const p of platforms) {
    const spec = specs.platforms[p];
    if (spec?.print?.formats[type]) list.push(interiorRules(spec, type));
  }
  return strictestRules(list);
}

/* ------------------------------------------------------------------ */
/* EPUB                                                                */
/* ------------------------------------------------------------------ */

export interface EpubExport {
  ok: boolean;
  epubPath: string;
  result: EpubResult;
  check: EpubCheckResult;
  assembled: AssembledBook;
  warnings: BuildWarning[];
  sizeBytes: number;
  /** Earlier files that this file replaces, moved to exports/older. */
  moved?: MovedExports;
}

export interface EpubExportOptions extends ExportCommon {
  outFile?: string;
  /** Skip validation (used while typing, for the live previewer). */
  skipCheck?: boolean;
  /** Put the cover inside the reading flow. Retailers add their own, so this is off for store uploads. */
  coverPage?: boolean;
  description?: string;
  subjects?: string[];
  modified?: string;
}

async function loadImages(ctx: BuildContext, paths: string[], warnings: BuildWarning[]): Promise<Map<string, EpubImage>> {
  const out = new Map<string, EpubImage>();
  for (const src of paths) {
    const abs = /^([A-Za-z]:)?\//.test(src) ? src : ctx.project.path(src);
    const mediaType = mediaTypeForImage(src);
    if (!mediaType) {
      warnings.push({ severity: 'fail', code: 'image-type', message: `The picture "${src}" is not a JPEG, PNG, GIF or SVG file, which is what ebooks accept.` });
      continue;
    }
    if (!(await ctx.host.exists(abs))) continue; // buildEpub reports the missing file
    out.set(src, { data: await ctx.host.readBinary(abs), mediaType });
  }
  return out;
}

/** Locate the ebook cover image produced by the cover builder, or a front cover placed in cover/art. */
export async function findEbookCover(ctx: BuildContext): Promise<EpubImage | undefined> {
  const candidates = ['cover/ebook-cover.jpg', 'cover/art/front.jpg', 'cover/art/front.jpeg', 'cover/art/front.png'];
  for (const rel of candidates) {
    const p = ctx.project.path(rel);
    if (await ctx.host.exists(p)) return { data: await ctx.host.readBinary(p), mediaType: mediaTypeForImage(rel) ?? 'image/jpeg' };
  }
  return undefined;
}

/** The built-in mark as a picture for ebooks: 600 x 600 pixels, opaque, on white (made by scripts/make-brand-assets.ts). */
export const EBOOK_LOGO_RESOURCE = 'brand/publisher-logo.png';

/**
 * The publisher logo for the title page of an ebook, or nothing when the
 * book has no logo or the logo is switched off for the ebook. A picture of
 * the book's own that has a transparent background is flattened onto white:
 * Kindle does the same when it converts the file, and Apple Books shows
 * transparent areas in black in night mode.
 */
export async function loadEbookLogo(ctx: BuildContext, warnings: BuildWarning[]): Promise<EpubImage | undefined> {
  const book = ctx.project.book;
  if (book.imprintLogo?.ebook === false) return undefined;
  const logo = resolveImprintLogo(book);
  if (logo.kind === 'none') return undefined;
  if (logo.kind === 'built-in') {
    const p = joinPath(ctx.resourcesDir, EBOOK_LOGO_RESOURCE);
    if (!(await ctx.host.exists(p))) {
      warnings.push({ severity: 'warn', code: 'logo-missing', message: 'The picture of the publisher logo for ebooks is missing from the app files, so this ebook has no logo on its title page.' });
      return undefined;
    }
    return { data: await ctx.host.readBinary(p), mediaType: 'image/png' };
  }
  const abs = /^([A-Za-z]:)?\//.test(logo.file) ? logo.file : ctx.project.path(logo.file);
  if (!(await ctx.host.exists(abs))) {
    warnings.push({ severity: 'fail', code: 'logo-missing', message: `The publisher logo picture "${logo.file}" was not found in the book folder. Choose it again on the Book screen, under Details.` });
    return undefined;
  }
  const bytes = await ctx.host.readBinary(abs);
  const info = imageInfo(bytes);
  if (info.format !== 'png' && info.format !== 'jpeg') {
    warnings.push({ severity: 'fail', code: 'logo-type', message: `The publisher logo picture "${logo.file}" must be a PNG or JPEG file.` });
    return undefined;
  }
  if (info.width * info.height > 3_200_000) {
    warnings.push({ severity: 'warn', code: 'logo-size', message: `The publisher logo picture is ${info.width} x ${info.height} pixels. Stores refuse pictures of more than 3.2 million pixels inside an ebook; 600 x 600 is plenty for a logo.` });
  }
  if (info.format === 'png' && (info.hasAlpha || (info.bitsPerChannel ?? 8) > 8)) {
    return { data: encodePng(flattenAlpha(decodePng(bytes))), mediaType: 'image/png' };
  }
  return { data: bytes, mediaType: info.format === 'png' ? 'image/png' : 'image/jpeg' };
}

/**
 * The files of a font for the ebook: a shipped font or one from the book's fonts folder. A font whose
 * maker has marked it "no embedding" is left out, with a note: the ebook is then read in the reading
 * app's own font.
 */
async function loadFonts(ctx: BuildContext, family: string, warnings: BuildWarning[]): Promise<EpubFont[]> {
  const info = fontInfo(family);
  if (!info) return [];
  if (info.mayEmbed === false) {
    warnings.push({
      severity: 'warn', code: 'font-no-embedding',
      message: `${info.family} is not put inside the ebook: its maker has marked the font "no embedding". Readers see the ebook in the font of their reading app. Choose another font in Design to keep the look.`,
    });
    return [];
  }
  return (await loadFontFiles(ctx.host, ctx.resourcesDir, info)).map((f) => ({ family: info.family, fileName: f.fileName, data: f.data, style: f.style, weight: f.weight }));
}

/** Build the EPUB for an ebook format, write it to exports/, and validate it with EPUBCheck. */
export async function exportEpub(ctx: BuildContext, opts: EpubExportOptions): Promise<EpubExport> {
  const { project, host } = ctx;
  const format = getFormat(project.book, opts.formatId);
  if (format.type !== 'ebook') throw new Error('Choose the ebook format to build an EPUB.');
  const assembled = await assembleProject(ctx, opts, true);
  const warnings: BuildWarning[] = [...assembled.warnings];
  const images = await loadImages(ctx, assembled.stats.images, warnings);
  const cover = await findEbookCover(ctx);
  const fonts = format.ebook.embedFonts ? await loadFonts(ctx, assembled.design.bodyFont, warnings) : [];
  // Typed passages bring their typewriter face too, only in the styles they use (fonts/typewriter.ts).
  const typed = assembled.sections.flatMap((s) => findBlocks(s.blocks, 'typed'));
  if (format.ebook.embedFonts && typed.length && assembled.design.typedFont !== assembled.design.bodyFont) {
    const used = typedStylesUsed(typed);
    fonts.push(...(await loadFonts(ctx, assembled.design.typedFont, warnings)).filter((f) => used.has(`${f.style}-${f.weight}`)));
  }
  const publisherLogo = await loadEbookLogo(ctx, warnings);
  const result = buildEpub(assembled, {
    images, cover, publisherLogo, coverPage: opts.coverPage ?? false, fonts,
    description: opts.description, subjects: opts.subjects, modified: opts.modified,
    fallbackUuid: `urn:uuid:${uuidFromId(project.book.id)}`,
  });
  for (const w of result.warnings) warnings.push({ severity: w.severity, code: w.code, message: w.message });
  if (!cover) {
    warnings.push({ severity: 'warn', code: 'no-cover', message: 'The ebook has no cover picture. Design the cover on the Cover screen and press "Ebook cover" there, then build the ebook again.' });
  }
  const outFile = opts.outFile ?? project.path(LAYOUT.exportsDir, `${exportBaseName(ctx, opts)}.epub`);
  await host.mkdirp(outFile.slice(0, outFile.lastIndexOf('/')));
  await host.writeBinary(outFile, result.bytes);
  const moved = opts.outFile ? undefined : await retireOlderExports(host, [outFile, ...format.platforms.map((p) => outFile.replace(/\.epub$/, `_${p}_preflight.txt`))]);
  const check: EpubCheckResult = opts.skipCheck
    ? { ran: false, passed: false, errors: 0, warnings: 0, issues: [], checker: '', problem: 'Validation was skipped.' }
    : await runEpubCheck(host, outFile, result.map);
  if (!opts.skipCheck && !check.ran) {
    warnings.push({ severity: 'warn', code: 'epubcheck-missing', message: check.problem ?? 'EPUBCheck could not be run.' });
  }
  const ok = !warnings.some((w) => w.severity === 'fail') && (opts.skipCheck || !check.ran || check.passed);
  return { ok, epubPath: outFile, result, check, assembled, warnings, sizeBytes: result.bytes.length, moved };
}

/** A stable UUID shaped string derived from the book id (so rebuilding never changes the identifier). */
function uuidFromId(id: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const hex: string[] = [];
  for (let round = 0; round < 4; round++) {
    for (let i = 0; i < id.length; i++) {
      h1 = Math.imul(h1 ^ id.charCodeAt(i), 0x01000193) >>> 0;
      h2 = Math.imul(h2 + id.charCodeAt(i) + round, 0x85ebca6b) >>> 0;
    }
    hex.push((h1 >>> 0).toString(16).padStart(8, '0'), (h2 >>> 0).toString(16).padStart(8, '0'));
  }
  const s = hex.join('').slice(0, 32).split('');
  s[12] = '4';
  s[16] = ['8', '9', 'a', 'b'][parseInt(s[16], 16) % 4];
  const j = s.join('');
  return `${j.slice(0, 8)}-${j.slice(8, 12)}-${j.slice(12, 16)}-${j.slice(16, 20)}-${j.slice(20, 32)}`;
}

/* ------------------------------------------------------------------ */
/* Preflight                                                           */
/* ------------------------------------------------------------------ */

async function manuscriptDocs(ctx: BuildContext): Promise<ManuscriptDoc[]> {
  const docs = await ctx.project.readAllDocs();
  return textNodes(ctx.project.binder)
    .filter((n) => n.include !== false)
    .map((n) => ({ nodeId: n.id, title: n.title, text: docs.get(n.id) ?? '' }));
}

/**
 * Open a finished interior PDF and check it against the platform's rules.
 * The report is also written next to the PDF as a text file.
 */
export async function preflightInteriorFile(ctx: BuildContext, res: InteriorExport, platform: PlatformId): Promise<PreflightReport> {
  const spec = ctx.specs.platforms[platform];
  if (!spec?.print) throw new Error(missingRulesMessage(platform, 'print'));
  const format = res.assembled.format;
  let report: PreflightReport;
  if (!res.pdfPath) {
    report = summarise(`${format.label || format.type} interior for ${spec.displayName}`, 'interior', platform, format.id,
      res.warnings.filter((w) => w.severity !== 'info').map((w) => remarkCheck(w, 'book', { supplied: Boolean(res.own) })));
  } else if (res.own) {
    // A PDF of the publisher's own: the file is checked against the printer's rules. The manuscript and
    // large print checks are left out, because they are about text the app typesets, not this file.
    const bytes = await ctx.host.readBinary(res.pdfPath);
    report = preflightInterior({
      report: await inspectPdf(bytes), spec, rules: res.rules, book: ctx.project.book, format,
      trim: { widthIn: res.page.trimWidthIn, heightIn: res.page.trimHeightIn },
      pageLimits: trimAvailability(spec, format).pages ?? null,
      fileSizeBytes: bytes.length, buildWarnings: res.warnings, isbnRegister: ctx.isbnRegister,
      supplied: { name: res.own.name, changes: res.own.changes }, reversed: res.reversed, otherPlatforms: otherPlatforms(ctx, platform),
    });
    await ctx.host.writeText(res.pdfPath.replace(/_interior\.pdf$|\.pdf$/, '_preflight.txt'), formatPreflight(report));
  } else {
    const bytes = await ctx.host.readBinary(res.pdfPath);
    const pdf = await inspectPdf(bytes);
    report = preflightInterior({
      report: pdf, spec, rules: res.rules, book: ctx.project.book, format,
      trim: { widthIn: res.page.trimWidthIn, heightIn: res.page.trimHeightIn },
      pageLimits: trimAvailability(spec, format).pages ?? null,
      fileSizeBytes: bytes.length, buildWarnings: res.warnings, images: res.images, isbnRegister: ctx.isbnRegister,
      reversed: res.reversed, otherPlatforms: otherPlatforms(ctx, platform),
    });
    const extra = manuscriptChecks(await manuscriptDocs(ctx), ctx.project.book);
    // A large print edition is also held against the accessible format guidance in specs/large-print.json.
    if (format.largePrint) {
      const rules = await loadLargePrintSpec(ctx.host, bundledSpecsDir(ctx.resourcesDir), ctx.userSpecsDir);
      if (rules) {
        let italicPassages = 0;
        let typedPassages = 0;
        for (const sec of res.assembled.sections) {
          if (sec.zone === 'body') walkInlines(sec.blocks, (n) => { if (n.t === 'em') italicPassages++; });
          typedPassages += findBlocks(sec.blocks, 'typed').length;
        }
        extra.push(...largePrintChecks({ spec: rules, design: res.assembled.design, format, italicPassages, typedPassages, pdf }));
      }
    }
    report = summarise(report.target, report.kind, platform, format.id, [...report.checks, ...extra]);
    await ctx.host.writeText(res.pdfPath.replace(/_interior\.pdf$|\.pdf$/, '_preflight.txt'), formatPreflight(report));
  }
  return report;
}

/** Check a finished EPUB against one platform's ebook rules. */
export async function preflightEpubFile(ctx: BuildContext, res: EpubExport, platform: PlatformId): Promise<PreflightReport> {
  const spec = ctx.specs.platforms[platform];
  if (!spec) throw new Error(missingRulesMessage(platform));
  // The cover made for this store, when there is one; otherwise the one inside the EPUB.
  const own = ctx.project.path(LAYOUT.exportsDir, `${slugify(ctx.project.book.title, 40)}_ebook-cover_${platform}.jpg`);
  const made = await ctx.host.exists(own);
  const cover = made ? { data: await ctx.host.readBinary(own), mediaType: 'image/jpeg' } : await findEbookCover(ctx);
  const report = preflightEpub({
    spec, book: ctx.project.book, format: res.assembled.format, check: res.check, fileSizeBytes: res.sizeBytes,
    cover: cover ? { info: imageInfo(cover.data), sizeBytes: cover.data.length } : null,
    coverSource: made ? await ebookCoverSource(ctx, platform) : null,
    buildWarnings: res.warnings, isbnRegister: ctx.isbnRegister, otherPlatforms: otherPlatforms(ctx, platform),
    bodyWords: res.assembled.stats.words,
    printFromOwnPdf: ctx.project.book.formats.some((f) => f.enabled && f.type !== 'ebook' && Boolean(ownInteriorInUse(f))),
  });
  const extra = manuscriptChecks(await manuscriptDocs(ctx), ctx.project.book);
  const full = summarise(report.target, report.kind, platform, res.assembled.format.id, [...report.checks, ...extra]);
  if (res.epubPath) await ctx.host.writeText(res.epubPath.replace(/\.epub$/, `_${platform}_preflight.txt`), formatPreflight(full));
  return full;
}

/* ------------------------------------------------------------------ */
/* Covers                                                              */
/* ------------------------------------------------------------------ */

/** The cover design of the book (cover/cover.json), or the default design when none was saved yet. */
export async function loadCoverDesign(project: Project): Promise<CoverDesign> {
  return CoverDesignSchema.parse(await project.readData<unknown>(LAYOUT.cover, {}));
}

export async function saveCoverDesign(project: Project, design: CoverDesign): Promise<void> {
  await project.writeData(LAYOUT.cover, CoverDesignSchema.parse(design));
}

/**
 * Page count of the last interior built for an edition and platform, or null when none was built yet.
 * For an edition with an interior PDF of the publisher's own it is the page count of that PDF, with the
 * blank pages the platform needs at the end.
 */
export async function lastPageCount(ctx: BuildContext, formatId: string, platform: PlatformId): Promise<number | null> {
  const format = ctx.project.book.formats.find((f) => f.id === formatId);
  const own = format ? ownInteriorInUse(format) : null;
  if (format && own && own.pages > 0) {
    const spec = ctx.specs.platforms[platform];
    const type = format.type as 'paperback' | 'hardcover';
    return own.pages + (spec?.print?.formats[type] ? blankPagesNeeded(own.pages, own.lastPageBlank, interiorRules(spec, type)) : 0);
  }
  const last = await ctx.project.readData<{ pageCount?: number } | null>(`${LAYOUT.buildDir}/${formatId}-${platform}/last.json`, null);
  return last?.pageCount && last.pageCount > 0 ? last.pageCount : null;
}

export interface CoverTarget {
  formatId: string;
  platform: PlatformId;
  kind?: CoverKind;
  /** Page count to use for the spine. Defaults to the last interior build, building the interior first when there is none. */
  pages?: number;
  /** Cover screen preview only: draw an estimated spine while the platform's template width is not entered (never for a file). */
  estimateSpine?: boolean;
}

export interface CoverPlan extends CoverGeometryResult {
  pages: number;
  kind: CoverKind;
  design: CoverDesign;
}

/** Work out the cover layout for an edition on a platform. */
export async function planCover(ctx: BuildContext, target: CoverTarget): Promise<CoverPlan> {
  await readyFonts(ctx);
  const format = getFormat(ctx.project.book, target.formatId);
  const spec = ctx.specs.platforms[target.platform];
  if (!spec?.print) throw new Error(missingRulesMessage(target.platform, 'print'));
  if (format.type === 'ebook') throw new Error('Choose a paperback or hardcover format for a print cover.');
  let pages = target.pages ?? (await lastPageCount(ctx, target.formatId, target.platform));
  if (!pages) {
    const interior = await exportInterior(ctx, { formatId: target.formatId, platform: target.platform });
    pages = interior.pageCount;
  }
  const kind = target.kind ?? coverKindsFor(spec, format)[0];
  const po = format.platformOptions[target.platform] ?? {};
  const design = await loadCoverDesign(ctx.project);
  const res = coverGeometry(spec, format, pages, {
    kind, direction: readingDirection(ctx.project.book.language),
    templateSpineIn: po.spineWidthIn ?? null, templateWidthIn: po.templateWidthIn ?? null, templateHeightIn: po.templateHeightIn ?? null,
    estimateSpineIn: target.estimateSpine ? estimatedSpineIn(format, pages) : null,
  });
  if (pages <= 0) res.problems.unshift('The interior could not be built, so the page count for the spine is unknown.');
  return { ...res, pages, kind, design };
}

function coverEnv(ctx: BuildContext, target: CoverTarget, kind: CoverKind): CoverEnv {
  return {
    host: ctx.host, projectDir: ctx.project.dir,
    buildDir: ctx.project.path(LAYOUT.buildDir, `cover-${target.formatId}-${target.platform}-${kind}`),
    typstLibDir: joinPath(ctx.resourcesDir, 'typst', 'lib'), fontDirs: fontDirs(ctx),
  };
}

function coverInput(ctx: BuildContext, plan: CoverPlan, format: ReturnType<typeof getFormat>): CoverBuildInput {
  const book = ctx.project.book;
  return {
    book, format, design: plan.design, geometry: plan.geometry!,
    isbnDisplay: format.isbn ? displayIsbn(ctx.isbnRegister ?? null, format.isbn) : undefined,
    imprint: book.imprint, website: bookWebsite(book, ctx.publisherWebsite),
    // IngramSpark names its rich black; other platforms get the converter's own dark mix.
    richBlack: plan.geometry!.platform === 'ingramspark' ? [60, 40, 40, 100] : null,
  };
}

export interface CoverExport extends CoverPdfResult {
  plan: CoverPlan;
  kind: CoverKind;
  /** Set when the cover is the publisher's own PDF (from a designer), copied instead of built. */
  own?: OwnFileUse;
  /** Earlier files that this file replaces, moved to exports/older. */
  moved?: MovedExports;
}

/** Build the print cover PDF for an edition and platform and write it to exports/. */
export async function exportCover(ctx: BuildContext, target: CoverTarget & { outFile?: string }): Promise<CoverExport> {
  const plan = await planCover(ctx, target);
  const format = getFormat(ctx.project.book, target.formatId);
  const failed = (problems: string[]): CoverExport => ({
    ok: false, pdfPath: '', widthIn: 0, heightIn: 0, pdfStandard: null, barcodeBox: null, barcodeMagnification: null, log: '', plan, kind: plan.kind,
    // The missing spine width of a platform that gives it in a template is named as such in the checks.
    warnings: problems.map((message) => ({ severity: 'fail' as const, code: message === plan.spineMissing ? 'spine-width' : 'cover-layout', message })),
  });
  if (!plan.geometry || plan.problems.length) return failed(plan.problems.length ? plan.problems : ['The cover could not be laid out.']);
  const g = plan.geometry;
  // A cover PDF of the publisher's own is copied exactly as it is: it is checked, never converted.
  const own = ownCoverInUse(format, target.platform, plan.kind);
  if (own) {
    const use: OwnFileUse = { file: own.file, name: own.name || basename(own.file), changes: [] };
    const abs = ctx.project.path(own.file);
    if (!(await ctx.host.exists(abs))) {
      return { ...failed([`Your own cover PDF "${use.name}" is no longer in the book folder (${own.file}). Choose it again on the Cover screen, or switch back to the cover made here.`]), own: use };
    }
    const bytes = await ctx.host.readBinary(abs);
    const summary = await readPdfPages(bytes);
    if (!summary.ok || summary.locked) return { ...failed([summary.locked ? PDF_LOCKED : (summary.problem ?? 'The PDF could not be read.')]), own: use };
    const outFile = target.outFile ?? ctx.project.path(LAYOUT.exportsDir, `${exportBaseName(ctx, { formatId: target.formatId }, target.platform)}_${coverSuffix(plan.kind)}.pdf`);
    await ctx.host.mkdirp(outFile.slice(0, outFile.lastIndexOf('/')));
    await ctx.host.writeBinary(outFile, bytes);
    const read = await inspectPdf(bytes, { shallow: true });
    const r3 = (v: number): number => Math.round(v * 1000) / 1000;
    return {
      ok: true, pdfPath: outFile, widthIn: r3(read.pages[0].width / 72), heightIn: r3(read.pages[0].height / 72), pdfStandard: read.pdfx,
      barcodeBox: null, barcodeMagnification: null, log: '', plan, kind: plan.kind, own: use,
      warnings: plan.cautions.map((message) => ({ severity: 'info' as const, code: 'cover-note', message })),
      moved: target.outFile ? undefined : await retireOlderExports(ctx.host, [outFile, outFile.replace(/\.pdf$/, '_preflight.txt')]),
    };
  }
  const spec = ctx.specs.platforms[target.platform]!;
  const coverRules = spec.print!.formats[format.type as 'paperback' | 'hardcover']!.cover;
  // PDF/X and CMYK conversion where the platform's cover rules ask for them.
  const wantsX = coverRules.pdfStandards.some((s) => /^PDF\/X-1a/i.test(s));
  let toCmyk: ((r: number, gg: number, b: number) => [number, number, number, number]) | undefined;
  let pdfx: PdfxOptions | null = null;
  const profilePath = joinPath(ctx.resourcesDir, PRINT_PROFILE);
  if ((wantsX || coverRules.colorSpace === 'cmyk') && (await ctx.host.exists(profilePath))) {
    const conv = rgbToCmykConverter(await ctx.host.readBinary(profilePath), { inkLimit: (coverRules.maxInkPercent ?? 240) / 100 });
    toCmyk = (r, gg, b) => conv.color(r, gg, b);
    if (wantsX) pdfx = { rgbToCmyk: (rgb) => conv.pixels(rgb, 3) };
  } else if (await ctx.host.exists(profilePath)) {
    // Platforms that take RGB or CMYK still get CMYK text and flat colours, for predictable print.
    const conv = rgbToCmykConverter(await ctx.host.readBinary(profilePath), { inkLimit: 2.4 });
    toCmyk = (r, gg, b) => conv.color(r, gg, b);
  }
  const outFile = target.outFile ?? ctx.project.path(LAYOUT.exportsDir, `${exportBaseName(ctx, { formatId: target.formatId }, target.platform)}_${coverSuffix(plan.kind)}.pdf`);
  const res = await buildCoverPdf(coverEnv(ctx, target, plan.kind), coverInput(ctx, plan, format), outFile, { toCmyk, pdfx });
  for (const c of plan.cautions) res.warnings.push({ severity: 'info', code: 'cover-note', message: c });
  if (res.ok) {
    await ctx.project.writeData(`${LAYOUT.buildDir}/cover-${target.formatId}-${target.platform}-${plan.kind}/last.json`, {
      pages: plan.pages, spineWidthIn: g.spineWidthIn, widthIn: g.widthIn, heightIn: g.heightIn, builtAt: new Date().toISOString(),
    });
  }
  const moved = !target.outFile && res.pdfPath ? await retireOlderExports(ctx.host, [outFile, outFile.replace(/\.pdf$/, '_preflight.txt')]) : undefined;
  return { ...res, plan, kind: plan.kind, moved };
}

/** The end of the file name of a cover file: "cover", "case-cover" or "dust-jacket". */
function coverSuffix(kind: CoverKind): string {
  return kind === 'paperback' ? 'cover' : kind === 'case-laminate' ? 'case-cover' : 'dust-jacket';
}

/**
 * Check the cover PDF of the publisher's own for an edition, platform and
 * cover kind without touching the exports folder: the copy is made in the
 * build folder and checked there.
 */
export async function checkOwnCover(ctx: BuildContext, target: CoverTarget & { kind: CoverKind }): Promise<{ cover: CoverExport; report: PreflightReport }> {
  if (!ownCoverInUse(getFormat(ctx.project.book, target.formatId), target.platform, target.kind)) throw new Error('This cover is made by the cover builder; there is no cover PDF of your own to check.');
  const outFile = ctx.project.path(LAYOUT.buildDir, `own-${target.formatId}-${target.platform}-${target.kind}`, 'cover.pdf');
  const cover = await exportCover(ctx, { ...target, outFile });
  return { cover, report: await preflightCoverFile(ctx, cover, target) };
}

/** Render the cover as a picture with trim, fold and safe zone guides, for the cover builder screen. */
export async function previewCover(ctx: BuildContext, target: CoverTarget & { guides?: boolean; ppi?: number; design?: CoverDesign }): Promise<{ ok: boolean; pngPath: string; plan: CoverPlan; warnings: BuildWarning[] }> {
  const plan = await planCover(ctx, target);
  if (target.design) plan.design = target.design;
  if (!plan.geometry) {
    return { ok: false, pngPath: '', plan, warnings: plan.problems.map((message) => ({ severity: 'fail' as const, code: 'cover-layout', message })) };
  }
  const format = getFormat(ctx.project.book, target.formatId);
  const env = coverEnv(ctx, target, plan.kind);
  // A cover PDF of the publisher's own is shown as it is, under the guides of the cover it should be.
  const own = ownCoverInUse(format, target.platform, plan.kind);
  if (own) {
    const out = joinPath(env.buildDir, `preview-own${target.guides === false ? '-clean' : ''}.png`);
    const res = await renderSuppliedCoverPreview(env, plan.geometry, { path: ctx.project.path(own.file), widthIn: own.widthIn, heightIn: own.heightIn }, out, { guides: target.guides, ppi: target.ppi });
    return { ...res, plan };
  }
  const out = joinPath(env.buildDir, `preview${target.guides === false ? '-clean' : ''}.png`);
  const res = await renderCoverPreview(env, coverInput(ctx, plan, format), out, { guides: target.guides, ppi: target.ppi });
  return { ...res, plan };
}

/**
 * Build the ebook cover in the pixel size a store asks for. The file for the
 * first platform is also saved as cover/ebook-cover.jpg, which is the picture
 * the EPUB export embeds.
 */
export async function exportEbookCover(ctx: BuildContext, opts: { formatId?: string; platform?: PlatformId; design?: CoverDesign } = {}): Promise<EbookCoverResult & { platform: PlatformId; moved?: MovedExports }> {
  const book = ctx.project.book;
  const format = opts.formatId ? getFormat(book, opts.formatId) : book.formats.find((f) => f.type === 'ebook' && f.enabled) ?? book.formats.find((f) => f.type === 'ebook');
  if (!format) throw new Error('This book has no ebook format. Add one under Book, Formats.');
  const platform = opts.platform ?? format.platforms.find((p) => ctx.specs.platforms[p]?.ebook) ?? 'kdp';
  const rules = ctx.specs.platforms[platform]?.ebook;
  if (!rules) throw new Error(missingRulesMessage(platform, 'ebook'));
  await readyFonts(ctx);
  const design = opts.design ?? (await loadCoverDesign(ctx.project));
  const env: CoverEnv = {
    host: ctx.host, projectDir: ctx.project.dir, buildDir: ctx.project.path(LAYOUT.buildDir, `cover-ebook-${platform}`),
    typstLibDir: joinPath(ctx.resourcesDir, 'typst', 'lib'), fontDirs: fontDirs(ctx),
  };
  // The front layout needs no print geometry; a neutral one keeps the types simple.
  const blank = { x: 0, y: 0, w: 0, h: 0 };
  const input: CoverBuildInput = {
    book, format, design, imprint: book.imprint, website: bookWebsite(book, ctx.publisherWebsite),
    geometry: {
      platform, platformName: ctx.specs.platforms[platform]!.displayName, kind: 'paperback', direction: readingDirection(book.language), pages: 0, trimWidthIn: 5, trimHeightIn: 8,
      widthIn: 5, heightIn: 8, art: { x: 0, y: 0, w: 5, h: 8 }, onSheet: false, bleedIn: 0, trim: blank, back: blank, spine: blank, front: blank, backFlap: null, frontFlap: null, hinges: [],
      safe: { back: blank, front: blank, spine: null, backFlap: null, frontFlap: null }, barcode: blank, barcodeRequired: false, platformAddsBarcode: false,
      spineWidthIn: 0, spineBasis: '', spineTextAllowed: false, maxInkPercent: null, colorSpace: 'rgb-or-cmyk', minImageDpi: 300, notes: [],
    },
  };
  const out = ctx.project.path(LAYOUT.exportsDir, `${slugify(book.title, 40)}_ebook-cover_${platform}.jpg`);
  const res = await buildEbookCover(env, input, out, { widthPx: rules.cover.idealWidthPx, heightPx: rules.cover.idealHeightPx });
  // A front picture smaller than the cover is enlarged, and looks soft on the shop page: say so, with the size to use.
  const source = res.ok ? await ebookCoverSource(ctx, platform, design) : null;
  const small = source ? ebookCoverSourceProblem(source) : null;
  if (small) res.warnings.push({ severity: 'warn', code: 'ebook-cover-small', message: `${small.detail} ${small.fix}` });
  // The EPUB embeds cover/ebook-cover.jpg; keep it in step with the first store of the edition.
  if (res.ok && platform === (format.platforms.find((p) => ctx.specs.platforms[p]?.ebook) ?? platform)) {
    await ctx.host.copy(out, ctx.project.path(LAYOUT.coverDir, 'ebook-cover.jpg'));
  }
  const moved = res.ok ? await retireOlderExports(ctx.host, [out]) : undefined;
  return { ...res, platform, moved };
}

/**
 * The front picture an ebook cover is made from, with its size and the size
 * of the cover, or null when the cover has no front picture (or it cannot be
 * read: the cover build reports that).
 */
export async function ebookCoverSource(ctx: BuildContext, platform: PlatformId, design?: CoverDesign): Promise<EbookCoverSource | null> {
  const rules = ctx.specs.platforms[platform]?.ebook;
  if (!rules) return null;
  const d = design ?? (await loadCoverDesign(ctx.project));
  const front = d.art.front;
  if (!front) return null;
  const abs = /^([A-Za-z]:)?\//.test(front) ? front : ctx.project.path(front);
  if (!(await ctx.host.exists(abs))) return null;
  const info = imageInfo(await ctx.host.readBinary(abs));
  if (!info.width || !info.height) return null;
  return {
    name: basename(front), widthPx: info.width, heightPx: info.height,
    coverWidthPx: rules.cover.idealWidthPx, coverHeightPx: rules.cover.idealHeightPx,
    // Only the classic layout can put the picture in the upper part of the front.
    mode: d.layout === 'classic' && d.art.frontMode === 'top' ? 'top' : 'full',
  };
}

/**
 * The ebook cover as a picture for the Cover screen, in the proportions of
 * the store's cover (with the safe area shown when guides are on). Used for a
 * book that has no printed format, where the front cover is all there is to
 * design. Nothing is written to the exports folder.
 */
export async function previewEbookCover(
  ctx: BuildContext, opts: { platform?: PlatformId; design?: CoverDesign; guides?: boolean; ppi?: number } = {},
): Promise<{ ok: boolean; pngPath: string; platform: PlatformId; widthPx: number; heightPx: number; warnings: BuildWarning[] }> {
  const book = ctx.project.book;
  const format = book.formats.find((f) => f.type === 'ebook' && f.enabled) ?? book.formats.find((f) => f.type === 'ebook') ?? book.formats[0];
  if (!format) throw new Error('This book has no formats yet. Add one on the Book screen, under Formats.');
  const platform = opts.platform ?? format.platforms.find((p) => ctx.specs.platforms[p]?.ebook) ?? 'kdp';
  const spec = ctx.specs.platforms[platform];
  if (!spec?.ebook) throw new Error(`The platform rules have no ebook cover size for ${spec?.displayName ?? platform}.`);
  await readyFonts(ctx);
  const design = opts.design ?? (await loadCoverDesign(ctx.project));
  const env: CoverEnv = {
    host: ctx.host, projectDir: ctx.project.dir, buildDir: ctx.project.path(LAYOUT.buildDir, `cover-ebook-${platform}`),
    typstLibDir: joinPath(ctx.resourcesDir, 'typst', 'lib'), fontDirs: fontDirs(ctx),
  };
  const size = { widthPx: spec.ebook.cover.idealWidthPx, heightPx: spec.ebook.cover.idealHeightPx };
  const out = joinPath(env.buildDir, `preview${opts.guides === false ? '-clean' : ''}.png`);
  const res = await renderEbookCoverPreview(env, ebookCoverInput(book, format, platform, spec.displayName, design), out, size, { guides: opts.guides, ppi: opts.ppi });
  return { ...res, platform, ...size };
}

/** Open a finished cover PDF and check it against the platform's cover rules. */
export async function preflightCoverFile(ctx: BuildContext, res: CoverExport, target: CoverTarget): Promise<PreflightReport> {
  const spec = ctx.specs.platforms[target.platform];
  if (!spec?.print) throw new Error(missingRulesMessage(target.platform, 'print'));
  const format = getFormat(ctx.project.book, target.formatId);
  const g = res.plan.geometry;
  if (!res.pdfPath || !g) {
    return summarise(`${format.label || format.type} cover for ${spec.displayName}`, 'cover', target.platform, format.id,
      res.warnings.filter((w) => w.severity !== 'info').map((w) => ({ ...remarkCheck(w, 'cover', { supplied: Boolean(res.own) }), nodeId: undefined })));
  }
  const bytes = await ctx.host.readBinary(res.pdfPath);
  const report = preflightCover({
    report: await inspectPdf(bytes), spec, book: ctx.project.book, format, geometry: g, fileSizeBytes: bytes.length,
    interiorPages: await lastPageCount(ctx, target.formatId, target.platform),
    barcodeBox: res.barcodeBox, barcodeMagnification: res.barcodeMagnification, maxInkConverted: res.pdfx?.maxInkConverted ?? null,
    buildWarnings: res.warnings, isbnRegister: ctx.isbnRegister,
    supplied: res.own ? { name: res.own.name, changes: res.own.changes } : null,
    otherPlatforms: otherPlatforms(ctx, target.platform),
  });
  await ctx.host.writeText(res.pdfPath.replace(/\.pdf$/, '_preflight.txt'), formatPreflight(report));
  return report;
}

/**
 * Make a three dimensional mock-up picture of an edition (front cover and
 * spine at an angle). Written to exports/ as a PNG with a transparent
 * background, and as a second PNG on white for places that need one.
 */
export async function exportMockup(ctx: BuildContext, target: CoverTarget & { size?: number; angle?: number }): Promise<{ ok: boolean; pngPath: string; whitePath: string; warnings: BuildWarning[]; moved?: MovedExports }> {
  const ppi = 150;
  const flat = await previewCover(ctx, { ...target, guides: false, ppi });
  if (!flat.ok || !flat.plan.geometry) return { ok: false, pngPath: '', whitePath: '', warnings: flat.warnings };
  const picture = decodePng(await ctx.host.readBinary(flat.pngPath));
  const base = ctx.project.path(LAYOUT.exportsDir, `${exportBaseName(ctx, { formatId: target.formatId })}_mockup`);
  const clear = bookMockup(picture, flat.plan.geometry, ppi, { size: target.size, angle: target.angle, background: null });
  await ctx.host.mkdirp(ctx.project.path(LAYOUT.exportsDir));
  await ctx.host.writeBinary(`${base}.png`, encodePng(clear));
  // The same picture on white, without drawing it twice.
  await ctx.host.writeBinary(`${base}_white.png`, encodePng(flattenAlpha(clear, [255, 255, 255])));
  const moved = await retireOlderExports(ctx.host, [`${base}.png`, `${base}_white.png`]);
  return { ok: true, pngPath: `${base}.png`, whitePath: `${base}_white.png`, warnings: flat.warnings, moved };
}

/* ------------------------------------------------------------------ */
/* Word files                                                          */
/* ------------------------------------------------------------------ */

export interface DocxExport {
  ok: boolean;
  docxPath: string;
  sizeBytes: number;
  footnotes: number;
  warnings: BuildWarning[];
  /** Earlier files that this file replaces, moved to exports/older. */
  moved?: MovedExports;
}

/**
 * Write the book as a Word file: "manuscript" is the standard submission
 * format, "retail" is a clean file for stores that convert Word files
 * themselves (Draft2Digital).
 */
export async function exportDocx(ctx: BuildContext, opts: ExportCommon & { layout: DocxLayout; contact?: string[]; outFile?: string }): Promise<DocxExport> {
  // The file for a store is a finished book; the manuscript for an editor is not.
  const assembled = await assembleProject(ctx, opts, opts.layout === 'retail');
  const images = new Map<string, Uint8Array>();
  for (const src of assembled.stats.images) {
    const abs = /^([A-Za-z]:)?\//.test(src) ? src : ctx.project.path(src);
    if (await ctx.host.exists(abs)) images.set(src, await ctx.host.readBinary(abs));
  }
  const res = buildDocx(assembled, { layout: opts.layout, images, contact: opts.contact });
  const warnings: BuildWarning[] = assembled.warnings.filter((w) => w.severity === 'fail');
  for (const m of res.missingImages) warnings.push({ severity: 'warn', code: 'docx-image', message: `The picture "${m}" was not found and is replaced by a note in the Word file.` });
  const suffix = opts.layout === 'manuscript' ? 'manuscript' : 'retail';
  const outFile = opts.outFile ?? ctx.project.path(LAYOUT.exportsDir, `${slugify(ctx.project.book.title, 40)}_${suffix}.docx`);
  await ctx.host.mkdirp(outFile.slice(0, outFile.lastIndexOf('/')));
  await ctx.host.writeBinary(outFile, res.bytes);
  const moved = opts.outFile ? undefined : await retireOlderExports(ctx.host, [outFile]);
  return { ok: !warnings.some((w) => w.severity === 'fail'), docxPath: outFile, sizeBytes: res.bytes.length, footnotes: res.footnotes, warnings, moved };
}
