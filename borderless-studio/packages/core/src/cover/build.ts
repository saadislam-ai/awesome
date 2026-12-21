/**
 * Building cover files: the print cover PDF for a platform, preview pictures
 * with guides, and the ebook cover.
 */
import type { BuildWarning } from '../build/assemble';
import type { Cmyk } from '../color/cmyk';
import { embeddingCautions, fontCaps, fontStack, fontStyles, typedSignsPattern } from '../fonts/catalog';
import type { Host } from '../host';
import { imageInfo } from '../image/info';
import { encodeJpeg } from '../image/jpeg';
import { decodeImage } from '../image/prepare';
import { decodePng, encodePng, flattenAlpha } from '../image/png';
import type { Inline } from '../markdown/ir';
import { parseMarkdown } from '../markdown/parse';
import { bookTextStyle, smartenBlocks, smartenText } from '../markdown/typography';
import { authorsLine, bookWebsite, resolveImprintLogo, websiteShown, type Book, type BookFormat } from '../model/book';
import { finalizePrint } from '../pdf/finalize';
import type { PdfxOptions, PdfxSummary } from '../pdf/pdfx';
import { typstCompile, parseTypstLog } from '../typeset/interior';
import { extname, joinPath } from '../util/paths';
import { hashString } from '../util/text';
import { PDFDocument } from 'pdf-lib';
import { formatCalled, isbnMistakeOnCover, isbnMistakeStopsCover, layoutBarcode, priceAddon, startSentence } from './barcode';
import { COVER_KIND_LABEL, COVER_MIN_TYPE_PT, SPINE_SHARE, inset, type CoverGeometry, type Rect } from './geometry';
import { LOGO_RULES, logoColours, planBackLogo, planSpineLogo, type LogoArt, type PlacedLogo } from './logo';
import { contrastRatio, hexToRgb, type CoverDesign } from './model';
import { readingDirection } from './direction';

export interface CoverBuildInput {
  book: Book;
  format: BookFormat;
  design: CoverDesign;
  geometry: CoverGeometry;
  /** Hyphenated ISBN for the line above the barcode. */
  isbnDisplay?: string;
  /** Imprint and website for the back cover and spine. */
  imprint?: string;
  website?: string;
  /** Rich black for large dark areas, as ink percentages, when the platform names one. */
  richBlack?: [number, number, number, number] | null;
}

export interface CoverRenderOptions {
  /** cmyk for print files, rgb for previews and the ebook cover. */
  mode: 'cmyk' | 'rgb';
  guides?: boolean;
  /** Converts a screen colour to inks (needed for cmyk mode). */
  toCmyk?: (r: number, g: number, b: number) => Cmyk;
  /**
   * Staged picture paths, relative to the build folder. `logo` is the
   * publisher's own logo picture with its size in pixels, when the book uses
   * a picture file as its logo; the built-in mark needs no file.
   */
  images: { front: string | null; wrap: string | null; logo?: { path: string; widthPx: number; heightPx: number } | null };
  /** Render only the front cover on a page of this size (ebook cover), inches. */
  frontOnly?: { widthIn: number; heightIn: number };
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

/**
 * The paragraphs of a cover text. Headings become paragraphs, and each item
 * of a list becomes a paragraph of its own with a bullet (a description taken
 * from the listing often has one), so no words are lost on the cover.
 */
export function paragraphsOf(text: string, book: Book): Inline[][] {
  if (!text.trim()) return [];
  const blocks = smartenBlocks(parseMarkdown(text).blocks, bookTextStyle(book));
  const out: Inline[][] = [];
  const visit = (list: typeof blocks, bullet: string | null): void => {
    for (const b of list) {
      if (b.t === 'p' || b.t === 'h') out.push(bullet ? [{ t: 'text', v: bullet }, ...b.c] : b.c);
      else if (b.t === 'quote' || b.t === 'align') visit(b.c, bullet);
      else if (b.t === 'list') b.items.forEach((item, i) => item.forEach((part, j) => visit([part], j === 0 ? (b.ordered ? `${b.start + i}. ` : '\u2022 ') : null)));
    }
  };
  visit(blocks, null);
  return out;
}

/**
 * The barcode an edition gets on a platform: drawn, left to the platform (the
 * area is kept free of text), or absent. Without an ISBN, or with an ISBN
 * that has a typing mistake, the area is kept free and the reason says why
 * ("barcode-isbn" for a typing mistake: the print file is then refused, so a
 * wrong barcode can never be printed).
 */
export function barcodePlan(design: CoverDesign, geometry: CoverGeometry, format: BookFormat): { mode: 'own' | 'placeholder' | 'none'; reason?: string; code?: 'barcode' | 'barcode-isbn' } {
  if (geometry.kind === 'dust-jacket' || geometry.kind === 'paperback' || geometry.kind === 'case-laminate') {
    if (design.barcode.mode === 'none' && !geometry.barcodeRequired) return { mode: 'none' };
    if (design.barcode.mode === 'platform' && geometry.platformAddsBarcode && !geometry.barcodeRequired) return { mode: 'placeholder' };
    if (!(format.isbn ?? '').trim()) {
      const name = formatCalled(format);
      return geometry.platformAddsBarcode && !geometry.barcodeRequired
        ? { mode: 'placeholder', code: 'barcode', reason: `${startSentence(name)} has no ISBN yet, so the barcode area is left free for ${geometry.platformName} to print its own.` }
        : { mode: 'placeholder', code: 'barcode', reason: `${geometry.platformName} needs a barcode, but ${name} has no ISBN yet. The barcode area is left empty until the ISBN is added.` };
    }
    const mistake = isbnMistakeOnCover(format);
    if (mistake) return { mode: 'placeholder', code: 'barcode-isbn', reason: mistake };
    return { mode: 'own' };
  }
  return { mode: 'none' };
}

/** Everything the Typst cover library needs, as plain data. */
export function buildCoverSpec(input: CoverBuildInput, opts: CoverRenderOptions): { spec: Record<string, unknown>; warnings: BuildWarning[] } {
  const { book, format, design, geometry: g } = input;
  const warnings: BuildWarning[] = [];
  const cmyk = opts.mode === 'cmyk';
  const colour = (hex: string, use: 'text' | 'area'): number[] => {
    const [r, gg, b] = hexToRgb(hex);
    if (!cmyk) return [r, gg, b];
    if (r === 255 && gg === 255 && b === 255) return [0, 0, 0, 0];
    const dark = r < 26 && gg < 26 && b < 26;
    // Small black type prints in black ink only; a mix of four inks blurs when the plates are slightly off.
    if (dark && use === 'text') return [0, 0, 0, 100];
    if (dark && use === 'area' && input.richBlack) return [...input.richBlack];
    const c = opts.toCmyk ? opts.toCmyk(r, gg, b) : ([1 - r / 255, 1 - gg / 255, 1 - b / 255, 0] as Cmyk);
    return c.map((v) => round1(v * 100));
  };
  const background = design.colors.background;
  const backBackground = design.colors.backBackground ?? background;
  const backText = design.colors.backText ?? design.colors.text;
  if (contrastRatio(design.colors.text, background) < 3 && !design.art.front && !design.art.wrap) {
    warnings.push({ severity: 'warn', code: 'cover-contrast', message: 'The front cover text and background colours are very close; the title may be hard to read.' });
  }
  if (contrastRatio(backText, backBackground) < 4.5 && !design.art.wrap) {
    warnings.push({ severity: 'warn', code: 'cover-contrast-back', message: 'The back cover text has weak contrast against its background; small type needs strong contrast to be readable in print.' });
  }

  const title = smartenText(design.front.title.trim() || book.title, bookTextStyle(book));
  const subtitle = design.front.showSubtitle ? smartenText(design.front.subtitle.trim() || book.subtitle, bookTextStyle(book)) : '';
  const author = design.front.author.trim() || authorsLine(book);
  const imprint = input.imprint ?? book.imprint;
  // A right-to-left book has its front cover on the left of the spine (the geometry is already mirrored).
  const rtl = g.direction === 'rtl';

  let page = { w: g.widthIn, h: g.heightIn };
  let panels: Record<string, unknown>;
  // The cover area inside the file: the whole file, or the middle of a template sheet.
  let full: Rect = g.art;
  if (opts.frontOnly) {
    page = { w: opts.frontOnly.widthIn, h: opts.frontOnly.heightIn };
    const whole: Rect = { x: 0, y: 0, w: page.w, h: page.h };
    full = whole;
    const margin = Math.min(page.w, page.h) * 0.06;
    panels = {
      trim: whole, back: whole, spine: { x: 0, y: 0, w: 0, h: page.h }, front: whole, backFlap: null, frontFlap: null, hinges: [],
      safeBack: whole, safeFront: inset(whole, margin), safeSpine: null, safeBackFlap: null, safeFrontFlap: null, frontBleed: whole,
    };
  } else {
    // The front picture runs off the top, bottom and outer edge; at the spine side it stops at the fold.
    // The outer edge is the edge of the file, or the fold of the front flap of a jacket.
    const outer = g.frontFlap ? (rtl ? g.frontFlap.x + g.frontFlap.w : g.frontFlap.x) : (rtl ? full.x : full.x + full.w);
    const frontBleed: Rect = rtl
      ? { x: outer, y: full.y, w: g.front.x + g.front.w - outer, h: full.h }
      : { x: g.front.x, y: full.y, w: outer - g.front.x, h: full.h };
    panels = {
      trim: g.trim, back: g.back, spine: g.spine, front: g.front, backFlap: g.backFlap, frontFlap: g.frontFlap, hinges: g.hinges,
      safeBack: g.safe.back, safeFront: g.safe.front, safeSpine: g.safe.spine, safeBackFlap: g.safe.backFlap, safeFrontFlap: g.safe.frontFlap,
      frontBleed,
    };
  }

  // Barcode. The reserved area lies in a lower corner of the back cover; which one depends on the reading direction and the platform.
  const barcodeOnRight = g.barcode.x + g.barcode.w / 2 >= g.back.x + g.back.w / 2;
  let barcode: Record<string, unknown> | null = null;
  if (!opts.frontOnly) {
    const plan = barcodePlan(design, g, format);
    // No barcode where one is required, or an ISBN with a typing mistake: the print file cannot go ahead.
    if (plan.reason) warnings.push({ severity: plan.code === 'barcode-isbn' || g.barcodeRequired ? 'fail' : 'warn', code: plan.code ?? 'barcode', message: plan.reason });
    if (plan.mode === 'placeholder') {
      barcode = { box: g.barcode, bars: [], texts: [], placeholder: true };
    } else if (plan.mode === 'own') {
      const addon = design.barcode.addon === 'none' ? null : design.barcode.addon === 'price' ? priceAddon(design.barcode.currency, design.barcode.price ?? undefined) : '90000';
      let layout = layoutBarcode(format.isbn, { addon, isbnDisplay: input.isbnDisplay, fitWidthIn: g.barcode.w, fitHeightIn: g.barcode.h });
      if (!layout && addon) {
        layout = layoutBarcode(format.isbn, { addon: null, isbnDisplay: input.isbnDisplay, fitWidthIn: g.barcode.w, fitHeightIn: g.barcode.h });
        if (layout) warnings.push({ severity: 'warn', code: 'barcode-addon', message: 'The price add-on does not fit the barcode area at a scannable size, so the barcode is printed without it.' });
      }
      if (!layout) {
        warnings.push({ severity: 'fail', code: 'barcode-size', message: 'The barcode does not fit its area at the smallest scannable size (80 %).' });
      } else {
        // Sitting on the bottom edge of the reserved area, against its side nearer the edge of the back cover it is measured from.
        const bx = barcodeOnRight ? g.barcode.x + g.barcode.w - layout.widthIn : g.barcode.x;
        const by = g.barcode.y + g.barcode.h - layout.heightIn;
        barcode = {
          box: { x: bx, y: by, w: layout.widthIn, h: layout.heightIn },
          bars: layout.bars.map((b) => [bx + b.x, by + b.y, b.w, b.h]),
          texts: layout.texts.map((t) => ({ x: bx + t.x, y: by + t.y, t: t.text, s: t.sizePt, a: t.anchor })),
          placeholder: false,
          magnification: layout.magnification,
        };
      }
    }
  }

  const wrapOnly = Boolean(opts.images.wrap) && design.art.wrapHasText && !opts.frontOnly;

  // Publisher logo: the built-in mark or the book's own picture, on the spine and the back cover.
  // A finished wrap picture with its own text gets no logo, like the other text; the ebook cover has neither panel.
  let spineLogo: Record<string, unknown> | null = null;
  let spineText: Rect | null = null;
  let backLogo: Record<string, unknown> | null = null;
  // The turned line of spine text: clockwise for a left-to-right book, so it reads from the head of the spine down.
  // A right-to-left book turns it counter-clockwise, so the tops of the letters face the front cover (on the left);
  // the Cover screen can turn it the other way. The logo, when it is turned with the text, turns the same way.
  const spineTurn = rtl && design.spine.rightToLeftText !== 'bottom-up' ? -90 : 90;
  // The foot of the back cover (logo, imprint, website) takes the side away from the barcode area.
  const footSide: 'left' | 'right' = barcodeOnRight ? 'left' : 'right';
  const resolved = resolveImprintLogo(book);
  const staged = opts.images.logo ?? null;
  const logoArt: LogoArt | null = resolved.kind === 'built-in' ? { kind: 'mark' } : resolved.kind === 'file' && staged ? { kind: 'file', ...staged } : null;
  if (logoArt && !wrapOnly && !opts.frontOnly) {
    // Spine and back cover share one background and one text colour.
    const tones = logoColours(backText, design.colors.accent, backBackground);
    const forTypst = (l: PlacedLogo): Record<string, unknown> => ({
      kind: l.kind, small: l.form === 'small', form: l.form, turned: l.turned, size: l.sizeIn, box: l.box, file: l.file,
      page: colour(tones.page, 'text'), lines: colour(tones.lines, 'text'), pageHex: tones.page, linesHex: tones.lines,
    });
    if (design.spine.showLogo) {
      const plan = planSpineLogo(g, logoArt);
      if (plan.logo) {
        spineLogo = forTypst(plan.logo);
        spineText = plan.textArea;
      } else if (plan.reason) {
        warnings.push({ severity: 'info', code: 'spine-logo', message: plan.reason });
      }
    }
    if (design.back.showLogo) {
      // The foot of the back cover: level with the lower edge of the barcode, or just above the safe edge when there is none.
      const drawn = barcode ? (barcode.box as Rect) : null;
      const footBottom = drawn ? drawn.y + drawn.h : g.safe.back.y + g.safe.back.h - 0.1;
      // The area kept for the barcode stays clear even when the barcode is not drawn (a platform may print its own there).
      const plan = planBackLogo(g, logoArt, footBottom, g.barcode, footSide);
      if (plan.logo) backLogo = { ...forTypst(plan.logo), gap: LOGO_RULES.backCoverGapIn };
      else if (plan.reason) warnings.push({ severity: 'info', code: 'back-logo', message: plan.reason });
    }
  }

  // The author's name and the imprint are set smaller than the title on the spine (cover.typ). A part that would
  // fall below the smallest type allowed is left off rather than printed too small to read.
  const spineParts = { author: design.spine.showAuthor && Boolean(author), imprint: design.spine.showImprint && Boolean(imprint) };
  if (g.spineTextAllowed && !opts.frontOnly && !wrapOnly) {
    const minPt = g.minTypePt ?? COVER_MIN_TYPE_PT;
    const largest = g.spineTypePt ?? 0;
    const dropped: string[] = [];
    if (spineParts.author && largest * SPINE_SHARE.author + 1e-6 < minPt) { spineParts.author = false; dropped.push("the author's name"); }
    if (spineParts.imprint && largest * SPINE_SHARE.imprint + 1e-6 < minPt) { spineParts.imprint = false; dropped.push('the imprint'); }
    if (dropped.length) {
      warnings.push({
        severity: 'info', code: 'spine-text-part',
        message: `The spine is ${g.spineWidthIn} in wide: ${dropped.join(' and ')} would be smaller than ${minPt} pt there, so ${dropped.length === 1 ? 'it is' : 'they are'} left off the spine. A book with more pages has a wider spine.`,
      });
    }
  }
  const spec = {
    meta: { title: book.subtitle ? `${book.title}: ${book.subtitle}` : book.title, author: authorsLine(book), kind: COVER_KIND_LABEL[g.kind] },
    lang: book.language.split(/[-_]/)[0],
    dir: g.direction ?? 'ltr',
    mode: opts.mode,
    guides: Boolean(opts.guides),
    only: opts.frontOnly ? 'front' : null,
    page,
    panels,
    layout: design.layout,
    colors: {
      background: colour(background, 'area'),
      text: colour(design.colors.text, 'text'),
      accent: colour(design.colors.accent, 'text'),
      backBackground: colour(backBackground, 'area'),
      backText: colour(backText, 'text'),
      band: colour(design.colors.band ?? background, 'area'),
    },
    fonts: {
      title: fontStack(design.fonts.title), body: fontStack(design.fonts.body), sans: fontStack('Source Sans 3', 'sans'),
      titleCase: design.fonts.titleCase, titleWeight: design.fonts.titleWeight,
      // A face without small capitals of its own (the typewriter faces) gets capitals made smaller instead.
      titleSmallCaps: fontCaps(design.fonts.title).smcp,
    },
    /** What each face lacks, so a typewriter face without curly marks types straight ones (lib/signs.typ). */
    fontStyles: fontStyles([design.fonts.title, design.fonts.body]),
    typedSigns: typedSignsPattern([design.fonts.title, design.fonts.body]),
    front: { title, subtitle, author, tagline: smartenText(design.front.tagline, bookTextStyle(book)) },
    spine: {
      textAllowed: g.spineTextAllowed,
      title: design.spine.showTitle ? title : '',
      author: spineParts.author ? author : '',
      imprint: spineParts.imprint ? imprint : '',
      /** Largest type size across the spine, and the smallest allowed, in points: no part of the row is set smaller. */
      largest: g.spineTypePt ?? 0,
      minSize: g.minTypePt ?? COVER_MIN_TYPE_PT,
      authorShare: SPINE_SHARE.author,
      imprintShare: SPINE_SHARE.imprint,
      /** Where the turned row of text runs when a logo takes the foot end; null means the whole safe area. */
      text: spineText,
      logo: spineLogo,
      /** Degrees the row of text (and a turned logo) is rotated: 90 is clockwise, -90 counter-clockwise. */
      turn: spineTurn,
    },
    back: {
      headline: smartenText(design.back.headline, bookTextStyle(book)),
      blurb: paragraphsOf(design.back.blurb, book),
      bio: paragraphsOf(design.back.bio, book),
      imprint: design.back.showImprint ? imprint : '',
      website: design.back.showWebsite ? websiteShown(input.website ?? bookWebsite(book)) : '',
      logo: backLogo,
      align: design.back.align,
      /** Side of the back cover the logo, imprint and website stand on. */
      foot: footSide,
    },
    flaps: { front: paragraphsOf(design.flaps.front, book), back: paragraphsOf(design.flaps.back, book) },
    art: { front: opts.images.front, frontMode: design.art.frontMode, wrap: opts.frontOnly ? null : opts.images.wrap, wrapOnly },
    barcode,
    full,
  };
  for (const message of embeddingCautions([design.fonts.title, design.fonts.body])) warnings.push({ severity: 'warn', code: 'font-no-embedding', message });
  if (!g.spineTextAllowed && g.spineTextReason && !opts.frontOnly) warnings.push({ severity: 'info', code: 'spine-text', message: `No text on the spine: ${g.spineTextReason}` });
  return { spec, warnings };
}

/* ------------------------------------------------------------------ */
/* Running Typst                                                       */
/* ------------------------------------------------------------------ */

export interface CoverEnv {
  host: Host;
  /** Folder of the book project. */
  projectDir: string;
  /** Build folder for cover work (created if needed). */
  buildDir: string;
  typstLibDir: string;
  fontDirs: string[];
}

const COVER_MAIN = '#import "lib/cover.typ": render-cover\n#render-cover(json("cover.json"))\n';

async function prepareEnv(env: CoverEnv): Promise<void> {
  const { host } = env;
  await host.mkdirp(joinPath(env.buildDir, 'lib'));
  await host.mkdirp(joinPath(env.buildDir, 'img'));
  for (const e of await host.list(env.typstLibDir)) {
    if (!e.isFile || !e.name.endsWith('.typ')) continue;
    const text = await host.readText(joinPath(env.typstLibDir, e.name));
    const dest = joinPath(env.buildDir, 'lib', e.name);
    if (!(await host.exists(dest)) || (await host.readText(dest)) !== text) await host.writeText(dest, text);
  }
  await host.writeText(joinPath(env.buildDir, 'cover-main.typ'), COVER_MAIN);
}

/**
 * Copy a cover picture into the build folder. Transparent pictures are
 * flattened onto the given background colour, because print files may not
 * contain transparency. Returns the path relative to the build folder.
 */
export async function stageCoverImage(env: CoverEnv, relPath: string | null, background: [number, number, number], warnings: BuildWarning[]): Promise<string | null> {
  return (await stagePicture(env, relPath, background, warnings, 'cover'))?.path ?? null;
}

/**
 * Stage the book's own logo picture for the spine and the back cover, when
 * the book uses a picture file as its publisher logo. The built-in mark is
 * drawn by the cover library and needs no file. The picture is flattened
 * onto the colour of the back cover and spine, where it is placed.
 */
export async function stageCoverLogo(env: CoverEnv, input: CoverBuildInput, warnings: BuildWarning[]): Promise<{ path: string; widthPx: number; heightPx: number } | null> {
  const logo = resolveImprintLogo(input.book);
  if (logo.kind !== 'file') return null;
  const { design } = input;
  if (!design.spine.showLogo && !design.back.showLogo) return null;
  if (design.art.wrap && design.art.wrapHasText) return null;
  return stagePicture(env, logo.file, hexToRgb(design.colors.backBackground ?? design.colors.background), warnings, 'logo');
}

async function stagePicture(
  env: CoverEnv, relPath: string | null, background: [number, number, number], warnings: BuildWarning[], what: 'cover' | 'logo',
): Promise<{ path: string; widthPx: number; heightPx: number } | null> {
  if (!relPath) return null;
  const { host } = env;
  const abs = /^([A-Za-z]:)?\//.test(relPath) ? relPath : joinPath(env.projectDir, relPath);
  const stat = await host.stat(abs);
  if (!stat || !stat.isFile) {
    warnings.push(what === 'logo'
      ? { severity: 'fail', code: 'logo-missing', message: `The publisher logo picture "${relPath}" was not found in the book folder. Choose it again on the Book screen, under Details.` }
      : { severity: 'fail', code: 'cover-art-missing', message: `The cover picture "${relPath}" was not found.` });
    return null;
  }
  const bytes = await host.readBinary(abs);
  const info = imageInfo(bytes);
  if (info.format !== 'png' && info.format !== 'jpeg') {
    warnings.push(what === 'logo'
      ? { severity: 'fail', code: 'logo-type', message: `The publisher logo picture "${relPath}" must be a PNG or JPEG file.` }
      : { severity: 'fail', code: 'cover-art-type', message: `The cover picture "${relPath}" must be a PNG or JPEG file.` });
    return null;
  }
  const key = hashString(`${relPath}|${stat.size}|${Math.round(stat.mtimeMs)}|${background.join(',')}`);
  let name = `img/${key}${extname(abs).toLowerCase() || '.png'}`;
  if (info.format === 'png' && (info.hasAlpha || (info.bitsPerChannel ?? 8) > 8)) {
    name = `img/${key}.png`;
    if (!(await host.exists(joinPath(env.buildDir, name)))) {
      await host.writeBinary(joinPath(env.buildDir, name), encodePng(flattenAlpha(decodePng(bytes), background), info.dpiX));
    }
  } else if (!(await host.exists(joinPath(env.buildDir, name)))) {
    await host.copy(abs, joinPath(env.buildDir, name));
  }
  return { path: name, widthPx: info.width, heightPx: info.height };
}

export interface CoverPdfResult {
  ok: boolean;
  pdfPath: string;
  widthIn: number;
  heightIn: number;
  pdfStandard: string | null;
  pdfx?: PdfxSummary;
  /** Where the barcode was drawn, inches from the top left of the file; null when the file has none. */
  barcodeBox: Rect | null;
  barcodeMagnification: number | null;
  warnings: BuildWarning[];
  log: string;
}

async function runTypst(env: CoverEnv, spec: Record<string, unknown>, out: string, extra: string[], warnings: BuildWarning[]): Promise<{ ok: boolean; log: string }> {
  await prepareEnv(env);
  await env.host.writeText(joinPath(env.buildDir, 'cover.json'), JSON.stringify(spec));
  const res = await typstCompile(env.host, env.buildDir, env.fontDirs, 'cover-main.typ', out, extra);
  if (res.code !== 0) {
    const parsed = parseTypstLog(res.stderr).filter((w) => w.severity === 'fail');
    warnings.push(...(parsed.length ? parsed : [{
      severity: 'fail' as const, code: 'typst',
      message: res.code === -1 ? 'The typesetting engine (Typst), the part of the app that makes the cover, could not be started. Please reinstall Borderless Studio, then press this button again.' : 'The cover could not be typeset. Try again. If it keeps happening, restart Borderless Studio.',
    }]));
    return { ok: false, log: res.stderr };
  }
  return { ok: true, log: res.stderr };
}

/** Build the print cover PDF. With `pdfx` the file becomes PDF/X-1a and pictures are converted to CMYK. */
export async function buildCoverPdf(
  env: CoverEnv, input: CoverBuildInput, outFile: string,
  opts: { toCmyk?: (r: number, g: number, b: number) => Cmyk; pdfx?: PdfxOptions | null },
): Promise<CoverPdfResult> {
  const warnings: BuildWarning[] = [];
  const g = input.geometry;
  const bg = hexToRgb(input.design.colors.background);
  const images = {
    front: await stageCoverImage(env, input.design.art.front, bg, warnings),
    wrap: await stageCoverImage(env, input.design.art.wrap, bg, warnings),
    logo: await stageCoverLogo(env, input, warnings),
  };
  const built = buildCoverSpec(input, { mode: 'cmyk', toCmyk: opts.toCmyk, images });
  // An ISBN with a typing mistake stops the print file: a cover with a wrong barcode, or with none where one belongs, must never be uploaded.
  const stop = built.warnings.some((w) => w.code === 'barcode-isbn') ? isbnMistakeStopsCover(input.format) : null;
  warnings.push(...built.warnings.map((w) => (stop && w.code === 'barcode-isbn' ? { ...w, message: stop } : w)));
  if (stop) return { ok: false, pdfPath: '', widthIn: g.widthIn, heightIn: g.heightIn, pdfStandard: null, barcodeBox: null, barcodeMagnification: null, warnings, log: '' };
  const tmp = joinPath(env.buildDir, 'cover.pdf');
  const run = await runTypst(env, built.spec, tmp, ['--no-pdf-tags', '--pdf-standard', '1.4'], warnings);
  const bc = built.spec.barcode as { box: Rect; placeholder: boolean; magnification?: number } | null;
  const barcodeBox = bc && !bc.placeholder ? bc.box : null;
  const barcodeMagnification = bc && !bc.placeholder ? (bc.magnification ?? 1) : null;
  const fail = (): CoverPdfResult => ({ ok: false, pdfPath: '', widthIn: g.widthIn, heightIn: g.heightIn, pdfStandard: null, barcodeBox, barcodeMagnification, warnings, log: run.log });
  if (!run.ok) return fail();
  // State where the cover is trimmed (or folded), then finish like any print file.
  const doc = await PDFDocument.load(await env.host.readBinary(tmp), { updateMetadata: false });
  const page = doc.getPage(0);
  const H = g.heightIn * 72;
  page.setTrimBox(g.trim.x * 72, H - (g.trim.y + g.trim.h) * 72, g.trim.w * 72, g.trim.h * 72);
  page.setBleedBox(g.art.x * 72, H - (g.art.y + g.art.h) * 72, g.art.w * 72, g.art.h * 72);
  const withBoxes = await doc.save({ useObjectStreams: false });
  const finished = await finalizePrint(withBoxes, {
    removeAnnotations: true, removeOutline: true, removeXmp: true,
    title: `${input.book.title} (${COVER_KIND_LABEL[g.kind].toLowerCase()})`, author: authorsLine(input.book),
    version: [1, 4], pdfx: opts.pdfx ?? undefined,
  });
  for (const problem of finished.pdfx?.problems ?? []) warnings.push({ severity: 'fail', code: 'pdfx', message: `The cover does not meet PDF/X-1a: ${problem}` });
  if (finished.pdfx && g.maxInkPercent && finished.pdfx.maxInkConverted * 100 > g.maxInkPercent + 1) {
    warnings.push({ severity: 'fail', code: 'ink-limit', message: `A cover picture reaches ${Math.round(finished.pdfx.maxInkConverted * 100)} % total ink; ${g.platformName} allows ${g.maxInkPercent} %.` });
  }
  await env.host.mkdirp(outFile.slice(0, outFile.lastIndexOf('/')));
  await env.host.writeBinary(outFile, finished.bytes);
  return {
    ok: !warnings.some((w) => w.severity === 'fail'), pdfPath: outFile, widthIn: g.widthIn, heightIn: g.heightIn,
    pdfStandard: finished.pdfx ? 'PDF/X-1a:2001' : null, pdfx: finished.pdfx, barcodeBox, barcodeMagnification, warnings, log: run.log,
  };
}

/** Render the whole cover as a PNG picture for the screen, optionally with trim, fold and safe zone guides. */
export async function renderCoverPreview(env: CoverEnv, input: CoverBuildInput, outFile: string, opts: { guides?: boolean; ppi?: number } = {}): Promise<{ ok: boolean; pngPath: string; warnings: BuildWarning[] }> {
  const warnings: BuildWarning[] = [];
  const bg = hexToRgb(input.design.colors.background);
  const images = {
    front: await stageCoverImage(env, input.design.art.front, bg, warnings),
    wrap: await stageCoverImage(env, input.design.art.wrap, bg, warnings),
    logo: await stageCoverLogo(env, input, warnings),
  };
  const built = buildCoverSpec(input, { mode: 'rgb', guides: opts.guides ?? true, images });
  warnings.push(...built.warnings);
  await env.host.mkdirp(outFile.slice(0, outFile.lastIndexOf('/')));
  const run = await runTypst(env, built.spec, outFile, ['--format', 'png', '--ppi', String(opts.ppi ?? 110)], warnings);
  return { ok: run.ok, pngPath: run.ok ? outFile : '', warnings };
}

const SUPPLIED_MAIN = [
  '#import "lib/cover.typ": guides',
  '#let spec = json("own-cover.json")',
  '#set page(width: spec.page.w * 1in, height: spec.page.h * 1in, margin: 0pt, fill: rgb(236, 236, 236))',
  '#place(top + left, dx: spec.pdf.x * 1in, dy: spec.pdf.y * 1in, image(spec.pdf.path, page: 1, width: spec.pdf.w * 1in, height: spec.pdf.h * 1in))',
  '#if spec.guides { guides(spec) }',
  '',
].join('\n');

/**
 * Show a finished cover PDF of the publisher's own (from a designer) as a
 * picture, under the guides of the cover it should be: trim, folds of the
 * spine, safe areas and the barcode area. When the file is not the size it
 * should be, the two are centred on each other, so a spine that is too narrow
 * or too wide shows on both sides of the folds.
 */
export async function renderSuppliedCoverPreview(
  env: CoverEnv, g: CoverGeometry, pdf: { path: string; widthIn: number; heightIn: number }, outFile: string, opts: { guides?: boolean; ppi?: number } = {},
): Promise<{ ok: boolean; pngPath: string; warnings: BuildWarning[] }> {
  const warnings: BuildWarning[] = [];
  const { host } = env;
  if (!(await host.exists(pdf.path))) {
    warnings.push({ severity: 'fail', code: 'own-missing', message: 'Your own cover PDF is no longer in the book folder. Choose it again under "Cover file" on the Cover screen, or click "Made here".' });
    return { ok: false, pngPath: '', warnings };
  }
  await prepareEnv(env);
  const bytes = await host.readBinary(pdf.path);
  let { widthIn, heightIn } = pdf;
  if (!(widthIn > 0 && heightIn > 0)) {
    const page = (await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true })).getPage(0).getSize();
    widthIn = page.width / 72;
    heightIn = page.height / 72;
  }
  const staged = `img/own-${hashString(`${pdf.path}|${bytes.length}`)}.pdf`;
  if (!(await host.exists(joinPath(env.buildDir, staged)))) await host.writeBinary(joinPath(env.buildDir, staged), bytes);
  // Without guides (the picture the 3D picture is made from) the page is the cover as it should be, so a file of the wrong size is cut to it.
  const clean = opts.guides === false;
  const W = clean ? g.widthIn : Math.max(g.widthIn, widthIn);
  const H = clean ? g.heightIn : Math.max(g.heightIn, heightIn);
  const gx = (W - g.widthIn) / 2;
  const gy = (H - g.heightIn) / 2;
  const mv = (r: Rect): Rect => ({ x: r.x + gx, y: r.y + gy, w: r.w, h: r.h });
  const opt = (r: Rect | null): Rect | null => (r ? mv(r) : null);
  const spec = {
    page: { w: W, h: H },
    full: mv(g.art),
    panels: {
      trim: mv(g.trim), back: mv(g.back), spine: mv(g.spine), front: mv(g.front), backFlap: opt(g.backFlap), frontFlap: opt(g.frontFlap), hinges: g.hinges.map(mv),
      safeBack: mv(g.safe.back), safeFront: mv(g.safe.front), safeSpine: opt(g.safe.spine), safeBackFlap: opt(g.safe.backFlap), safeFrontFlap: opt(g.safe.frontFlap),
    },
    // The area kept for the barcode, drawn as an outline so the barcode in the file can be compared with it.
    barcode: { box: mv(g.barcode) },
    guides: opts.guides ?? true,
    pdf: { path: '/' + staged, x: (W - widthIn) / 2, y: (H - heightIn) / 2, w: widthIn, h: heightIn },
  };
  await host.writeText(joinPath(env.buildDir, 'own-cover.json'), JSON.stringify(spec));
  await host.writeText(joinPath(env.buildDir, 'own-cover-main.typ'), SUPPLIED_MAIN);
  await host.mkdirp(outFile.slice(0, outFile.lastIndexOf('/')));
  const res = await typstCompile(host, env.buildDir, [], 'own-cover-main.typ', outFile, ['--format', 'png', '--ppi', String(opts.ppi ?? 110)]);
  if (res.code !== 0) {
    const text = res.stderr;
    warnings.push({
      severity: 'fail', code: 'own-preview',
      message: res.code === -1
        ? 'The typesetting engine (Typst), the part of the app that makes the cover, could not be started. Please reinstall Borderless Studio, then press this button again.'
        : /encrypted|password/i.test(text)
          ? 'Your own cover PDF is protected with a password, so it cannot be shown. Ask your designer for a copy without a password.'
          : 'Your own cover PDF could not be shown. The file may be damaged: choose it again, or ask your designer for a new copy.',
    });
    return { ok: false, pngPath: '', warnings };
  }
  return { ok: true, pngPath: outFile, warnings };
}

export interface EbookCoverResult {
  ok: boolean;
  jpgPath: string;
  widthPx: number;
  heightPx: number;
  sizeBytes: number;
  warnings: BuildWarning[];
}

/**
 * What the ebook cover is built from: the book, the design and a neutral
 * geometry (the front layout of an ebook cover needs no print sizes).
 */
export function ebookCoverInput(book: Book, format: BookFormat, platform: CoverGeometry['platform'], platformName: string, design: CoverDesign): CoverBuildInput {
  const blank = { x: 0, y: 0, w: 0, h: 0 };
  return {
    book, format, design, imprint: book.imprint, website: bookWebsite(book),
    geometry: {
      platform, platformName, kind: 'paperback', direction: readingDirection(book.language), pages: 0, trimWidthIn: 5, trimHeightIn: 8,
      widthIn: 5, heightIn: 8, art: { x: 0, y: 0, w: 5, h: 8 }, onSheet: false, bleedIn: 0, trim: blank, back: blank, spine: blank, front: blank, backFlap: null, frontFlap: null, hinges: [],
      safe: { back: blank, front: blank, spine: null, backFlap: null, frontFlap: null }, barcode: blank, barcodeRequired: false, platformAddsBarcode: false,
      spineWidthIn: 0, spineBasis: '', spineTextAllowed: false, maxInkPercent: null, colorSpace: 'rgb-or-cmyk', minImageDpi: 300, notes: [],
    },
  };
}

/** The page the ebook cover is laid out on: 5 in wide, in the proportions of the store's pixel size. */
const ebookPage = (size: { widthPx: number; heightPx: number }): { widthIn: number; heightIn: number } => ({ widthIn: 5, heightIn: (5 * size.heightPx) / size.widthPx });

/**
 * The ebook cover as a picture for the screen, in the proportions of the
 * store's pixel size, optionally with the safe area shown. Used by the Cover
 * screen for a book that has only an ebook. Nothing goes to the exports folder.
 */
export async function renderEbookCoverPreview(
  env: CoverEnv, input: CoverBuildInput, outFile: string, size: { widthPx: number; heightPx: number }, opts: { guides?: boolean; ppi?: number } = {},
): Promise<{ ok: boolean; pngPath: string; warnings: BuildWarning[] }> {
  const warnings: BuildWarning[] = [];
  const bg = hexToRgb(input.design.colors.background);
  const images = { front: await stageCoverImage(env, input.design.art.front, bg, warnings), wrap: null as string | null };
  if (input.design.art.wrap && input.design.art.wrapHasText && !images.front) {
    warnings.push({ severity: 'warn', code: 'ebook-cover-wrap', message: 'The cover is a finished wrap picture. Add the front cover picture on its own (Pictures, Front cover picture) to make the ebook cover.' });
  }
  const built = buildCoverSpec(input, { mode: 'rgb', guides: opts.guides ?? true, images, frontOnly: ebookPage(size) });
  warnings.push(...built.warnings.filter((w) => w.code.startsWith('cover-contrast')));
  await env.host.mkdirp(outFile.slice(0, outFile.lastIndexOf('/')));
  const run = await runTypst(env, built.spec, outFile, ['--format', 'png', '--ppi', String(opts.ppi ?? 110)], warnings);
  return { ok: run.ok, pngPath: run.ok ? outFile : '', warnings };
}

/**
 * Build the ebook cover: the front cover alone, as an RGB JPEG of the pixel
 * size the store asks for. The front design is laid out again for the
 * store's proportions, so nothing is stretched or cropped.
 */
export async function buildEbookCover(env: CoverEnv, input: CoverBuildInput, outFile: string, size: { widthPx: number; heightPx: number }, quality = 92): Promise<EbookCoverResult> {
  const warnings: BuildWarning[] = [];
  const bg = hexToRgb(input.design.colors.background);
  const result: EbookCoverResult = { ok: false, jpgPath: '', widthPx: size.widthPx, heightPx: size.heightPx, sizeBytes: 0, warnings };
  // A finished wrap picture already contains the front cover: crop it out instead of typesetting.
  const wrapPath = input.design.art.wrap && input.design.art.wrapHasText ? input.design.art.wrap : null;
  const images = { front: await stageCoverImage(env, input.design.art.front, bg, warnings), wrap: null as string | null };
  if (wrapPath && !images.front) {
    warnings.push({ severity: 'warn', code: 'ebook-cover-wrap', message: 'The cover is a finished wrap picture. Add the front cover picture on its own (cover art, front) to make the ebook cover.' });
    return result;
  }
  // Work on a page 5 inches wide; the resolution then gives the exact pixel size.
  const widthIn = 5;
  const heightIn = (widthIn * size.heightPx) / size.widthPx;
  const built = buildCoverSpec(input, { mode: 'rgb', guides: false, images, frontOnly: { widthIn, heightIn } });
  warnings.push(...built.warnings.filter((w) => w.code.startsWith('cover-contrast')));
  const png = joinPath(env.buildDir, 'ebook-cover.png');
  const run = await runTypst(env, built.spec, png, ['--format', 'png', '--ppi', String(size.widthPx / widthIn)], warnings);
  if (!run.ok) return result;
  let img = decodePng(await env.host.readBinary(png));
  if (img.channels === 2 || img.channels === 4) img = flattenAlpha(img, bg);
  const jpg = encodeJpeg(img, quality);
  await env.host.mkdirp(outFile.slice(0, outFile.lastIndexOf('/')));
  await env.host.writeBinary(outFile, jpg);
  return { ok: true, jpgPath: outFile, widthPx: img.width, heightPx: img.height, sizeBytes: jpg.length, warnings };
}

export { decodeImage };
