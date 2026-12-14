/**
 * PDF import, step 1: open a PDF with PDF.js and take out its text as
 * positioned fragments (where each piece of text sits, how big it is and in
 * which font). No layout is guessed here; that is pdf-lines.ts and
 * pdf-rebuild.ts.
 */
import { cMapReaderClass, loadPdfJs, pdfJsSetup } from './pdfjs';

export interface PdfFont {
  /** The font's name in the PDF without the subset prefix: "EBGaramond-Italic". */
  name: string;
  italic: boolean;
  bold: boolean;
  mono: boolean;
}

/** One run of text as the PDF draws it. Coordinates in points, origin at the top left of the page, y is the baseline. */
export interface PdfFrag {
  str: string;
  x: number;
  y: number;
  w: number;
  /** Font size in points (after all scaling). */
  size: number;
  /** Index into PdfText.fonts. */
  font: number;
  rtl: boolean;
  /** PDF.js saw the end of a line after this fragment. */
  eol: boolean;
  /** Slanted by the drawing matrix rather than by the font (a faked italic). */
  skew: boolean;
}

export interface PdfPageText {
  number: number;
  width: number;
  height: number;
  frags: PdfFrag[];
  /** Fragments left out because they are rotated (watermarks, text up the side of the page). */
  rotated: number;
  /** Pictures of a useful size on the page (at least 150 pixels each way). They are not imported. */
  pictures: number;
  /** Anything drawn from pixels at all, however small. */
  hasImage: boolean;
  /** The page carries one large picture (1,000 pixels or more on its long side): what a scanned page looks like. */
  pageSizedPicture: boolean;
  /** The drawing operations of this page were looked at (pictures and hidden hyphens are only known for such pages). */
  drawn: boolean;
}

export interface PdfText {
  pages: PdfPageText[];
  /** Pages in the file. Larger than pages.length when reading stopped early (a scan). */
  pageCount: number;
  fonts: PdfFont[];
  title: string;
  author: string;
  language: string;
  producer: string;
  /** Of the pages without text whose drawing was looked at, how many hold a picture. */
  picturePagesSampled: number;
  pagesSampledForPictures: number;
  /** Of the pages with text whose drawing was looked at, how many also carry one page-sized picture (a scan with a hidden text layer). */
  ocrLayerPages: number;
  pagesSampledForOcr: number;
  /** Hyphens the PDF marks as line-end hyphens (soft hyphens). The words around them are joined without guessing. */
  softHyphens: number;
  /** Real hyphens that PDF.js left out of the text and that were put back from the drawing operations. */
  restoredHyphens: number;
  /** Fonts whose character maps were not available, so their text may be missing. */
  missingCMaps: number;
}

/**
 * Why a PDF cannot be imported: it is locked, it is not a PDF, it is damaged, the reader
 * would not start, it holds no text (a scan), or something in it could not be read at all.
 */
export type PdfOpenFailure = 'password' | 'not-a-pdf' | 'damaged' | 'no-reader' | 'scan' | 'unreadable';

/** What an import stopped part way (the import window was closed) throws. Nobody sees it. */
export const STOPPED = 'The import was stopped.';

/** A PDF that cannot be imported. The message is meant for the person at the screen. */
export class PdfOpenError extends Error {
  constructor(public readonly reason: PdfOpenFailure, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'PdfOpenError';
  }
}

export const PDF_MESSAGES: Record<Exclude<PdfOpenFailure, 'scan'>, string> = {
  password: 'This PDF is locked with a password, so the app cannot read it. Ask the author to send it again without a password. If you know the password, open the PDF with it in a PDF program, save a copy without the password, and import that copy.',
  'not-a-pdf': 'This file is not a PDF, although its name ends in .pdf. Ask the sender for the file again.',
  damaged: 'This PDF is damaged and could not be opened. It may not have been sent or downloaded completely. Ask the sender for the file again.',
  'no-reader': 'The PDF reader of the app could not be started. Close the app, open it again and try once more.',
  unreadable: 'The app could not read the text of this PDF. Ask the author for the Word file, or for the PDF again.',
};

function fontFromName(raw: string, flags: { bold?: boolean; italic?: boolean; black?: boolean; isMonospace?: boolean }): PdfFont {
  const name = raw.replace(/^[A-Z]{6}\+/, '').replace(/-Identity-[HV]$/, '');
  // The style is read from the name ("Garamond-Italic", "Arial,BoldItalic", "CourierNewPS-BoldMT"); the flags inside PDFs are too often wrong.
  const italic = Boolean(flags.italic) || /italic|oblique|kursiv|[-_, ](it|ita|obl)\b|[a-z](It|Ital)(MT)?$/.test(name.replace(/Italic|Oblique/gi, (m) => m.toLowerCase()));
  const bold = Boolean(flags.bold) || Boolean(flags.black) || /bold|black|heavy|semibold|demibold|[-_, ](bd|blk|sb|demi)\b/i.test(name);
  const mono = Boolean(flags.isMonospace) || /courier|mono|typewriter|consolas|menlo|prestige|elite|pica|fixed/i.test(name);
  return { name, italic, bold, mono };
}

export interface ReadPdfOptions {
  /** Called after each page is read, for a progress bar. */
  onProgress?: (done: number, total: number) => void;
  /** Stops the reading (the person closed the import window). */
  signal?: AbortSignal;
}

/** A hyphen PDF.js leaves out of the text, or reports as an ordinary one although the PDF says it only breaks a word at a line end. */
interface HyphenDraw { x: number; y: number; w: number; size: number; fontId: string; kind: 'hidden-soft' | 'hidden-real' | 'shown-soft' }

type Matrix = number[];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
/** The matrix that applies b first, then a (the same order as PDF.js Util.transform). */
const mul = (a: Matrix, b: Matrix): Matrix => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];

/**
 * Hyphens that need a second look. A PDF can say of a hyphen glyph that it
 * stands for a soft hyphen (U+00AD): the hyphen a typesetter puts in when it
 * breaks a word at the end of a line. PDF.js drops such glyphs from the text
 * or reports them inconsistently, so "tomor-" + "row" can arrive as two words
 * with nothing between them. Worse, when the font's table says "soft hyphen"
 * for the glyph, the real hyphens drawn with it ("north-facing") are affected
 * too; the PDF marks those with a replacement text (a marked span without a
 * content number) that PDF.js does not pass on. The drawing operations still
 * hold every one of them, with enough to work out where on the page it sits.
 * Typst, which also makes this app's own PDFs, writes hyphens this way.
 */
function hyphenDraws(ops: { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> }, OPS: Record<string, number>, toDevice: Matrix): HyphenDraw[] {
  const out: HyphenDraw[] = [];
  let ctm: Matrix = IDENTITY;
  let tm: Matrix = IDENTITY;
  let tlm: Matrix = IDENTITY;
  let fontId = '';
  let fontSize = 0;
  let charSpacing = 0;
  let wordSpacing = 0;
  let hScale = 1;
  let rise = 0;
  let leading = 0;
  type State = { ctm: Matrix; fontId: string; fontSize: number; charSpacing: number; wordSpacing: number; hScale: number; rise: number; leading: number };
  const stack: State[] = [];
  const save = (): State => ({ ctm, fontId, fontSize, charSpacing, wordSpacing, hScale, rise, leading });
  const restore = (st: State | undefined): void => { if (st) ({ ctm, fontId, fontSize, charSpacing, wordSpacing, hScale, rise, leading } = st); };
  /** Open marked spans: true for each one that carries a replacement text (a "Span" without a content number). */
  const spans: boolean[] = [];
  /** What the innermost replacement span has drawn so far, to recognise a span that holds one hyphen and nothing else. */
  let spanGlyphs = 0;
  let spanHyphen: HyphenDraw | null = null;
  const six = (v: unknown): Matrix => Array.from({ length: 6 }, (_, i) => Number((v as Record<number, number>)[i]));
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const a = (ops.argsArray[i] ?? []) as unknown[];
    if (fn === OPS.save) stack.push(save());
    else if (fn === OPS.restore) restore(stack.pop());
    else if (fn === OPS.transform) ctm = mul(ctm, a.length >= 6 ? (a as number[]) : six(a[0]));
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(save()); if (a[0]) ctm = mul(ctm, six(a[0])); }
    else if (fn === OPS.paintFormXObjectEnd) restore(stack.pop());
    else if (fn === OPS.beginText) { tm = IDENTITY; tlm = IDENTITY; }
    else if (fn === OPS.setTextMatrix) { tm = a.length >= 6 ? (a as number[]) : six(a[0]); tlm = tm; }
    else if (fn === OPS.moveText || fn === OPS.setLeadingMoveText) { if (fn === OPS.setLeadingMoveText) leading = -Number(a[1]); tlm = mul(tlm, [1, 0, 0, 1, Number(a[0]), Number(a[1])]); tm = tlm; }
    else if (fn === OPS.setLeading) leading = Number(a[0]);
    else if (fn === OPS.nextLine) { tlm = mul(tlm, [1, 0, 0, 1, 0, -leading]); tm = tlm; }
    else if (fn === OPS.setFont) { fontId = String(a[0]); fontSize = Number(a[1]); }
    else if (fn === OPS.setCharSpacing) charSpacing = Number(a[0]);
    else if (fn === OPS.setWordSpacing) wordSpacing = Number(a[0]);
    else if (fn === OPS.setHScale) hScale = Number(a[0]) / 100;
    else if (fn === OPS.setTextRise) rise = Number(a[0]);
    else if (fn === OPS.beginMarkedContentProps) {
      // PDF.js passes the content number of a span when it has one; a span with a replacement text has none.
      const replacement = a[0] === 'Span' && typeof a[1] !== 'number';
      spans.push(replacement);
      if (replacement) { spanGlyphs = 0; spanHyphen = null; }
    } else if (fn === OPS.beginMarkedContent) spans.push(false);
    else if (fn === OPS.endMarkedContent) {
      // A replacement span that holds a single visible hyphen: the replacement is the soft hyphen.
      if (spans.pop() && spanGlyphs === 1 && spanHyphen) out.push(spanHyphen);
      spanHyphen = null;
    } else if (fn === OPS.showText) {
      const inSpan = spans.length > 0 && spans[spans.length - 1];
      for (const g of (a[0] ?? []) as unknown[]) {
        if (typeof g === 'number') { tm = mul(tm, [1, 0, 0, 1, -g * 0.001 * fontSize * hScale, 0]); continue; }
        const glyph = g as { unicode?: string; width?: number; isSpace?: boolean } | null;
        if (!glyph) continue;
        const advance = ((glyph.width ?? 0) * 0.001 * fontSize + charSpacing + (glyph.isSpace ? wordSpacing : 0)) * hScale;
        const soft = glyph.unicode === '\u00AD';
        const plainHyphen = glyph.unicode === '-' || glyph.unicode === '\u2010';
        if (soft || (plainHyphen && inSpan)) {
          const m = mul(toDevice, mul(ctm, tm));
          const draw: HyphenDraw = { x: m[2] * rise + m[4], y: m[3] * rise + m[5], w: Math.abs(advance) * Math.hypot(m[0], m[1]), size: Math.abs(fontSize) * Math.hypot(m[2], m[3]), fontId, kind: soft ? (inSpan ? 'hidden-real' : 'hidden-soft') : 'shown-soft' };
          if (soft) out.push(draw);
          else spanHyphen = draw;
        }
        if (inSpan) spanGlyphs++;
        tm = mul(tm, [1, 0, 0, 1, advance, 0]);
      }
    }
  }
  return out;
}

/** How many pages without text have their drawing looked at, to tell a scan from blank pages. */
const TEXTLESS_SAMPLE = 6;
/** When this many pages in a row from the start have no text, the file is a scan and the rest is not read. */
const SCAN_PROBE = 12;
/** Pages with text looked at before deciding that every page carries a scanned picture behind its text. */
const OCR_PROBE = 6;

export async function readPdfText(bytes: Uint8Array, opts: ReadPdfOptions = {}): Promise<PdfText> {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  if (!head.includes('%PDF-')) throw new PdfOpenError('not-a-pdf', PDF_MESSAGES['not-a-pdf']);
  let pdfjs: Awaited<ReturnType<typeof loadPdfJs>>;
  try {
    pdfjs = await loadPdfJs();
  } catch {
    throw new PdfOpenError('no-reader', PDF_MESSAGES['no-reader']);
  }
  const setup = pdfJsSetup();
  let missingCMaps = 0;
  const readCMap = setup.cMap;
  const task = pdfjs.getDocument({
    // PDF.js takes over the buffer it is given, so it gets a copy.
    data: bytes.slice(),
    // Nothing is drawn: no fonts are installed into the page and none are looked up on the computer.
    disableFontFace: true,
    useSystemFonts: false,
    // Needed to learn the real font names (for italics and bold).
    fontExtraProperties: true,
    // Never run or fetch anything a PDF asks for.
    isEvalSupported: false,
    enableXfa: false,
    stopAtErrors: false,
    verbosity: 0,
    ...(readCMap ? { CMapReaderFactory: cMapReaderClass(async (name) => { const d = await readCMap(name); if (!d) missingCMaps++; return d; }), cMapPacked: true, useWorkerFetch: false } : {}),
  } as Parameters<typeof pdfjs.getDocument>[0]);
  let doc: Awaited<typeof task.promise>;
  try {
    doc = await task.promise;
  } catch (e) {
    await task.destroy().catch(() => undefined);
    // PDF.js asks for a password both when none was given and when it was wrong; the app never gives one.
    if ((e as { name?: string }).name === 'PasswordException') throw new PdfOpenError('password', PDF_MESSAGES.password);
    throw new PdfOpenError('damaged', PDF_MESSAGES.damaged);
  }
  try {
    const out: PdfText = { pages: [], pageCount: doc.numPages, fonts: [], title: '', author: '', language: '', producer: '', picturePagesSampled: 0, pagesSampledForPictures: 0, ocrLayerPages: 0, pagesSampledForOcr: 0, softHyphens: 0, restoredHyphens: 0, missingCMaps: 0 };
    try {
      const meta = await doc.getMetadata();
      const info = (meta.info ?? {}) as Record<string, unknown>;
      const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
      out.title = str(info.Title);
      out.author = str(info.Author);
      out.language = str(info.Language);
      out.producer = [str(info.Creator), str(info.Producer)].filter(Boolean).join(' / ');
    } catch { /* a PDF without readable details is still a PDF */ }

    const fontIndex = new Map<string, number>();
    const fonts: PdfFont[] = [];
    const OPS = pdfjs.OPS as Record<string, number>;
    const imageOps = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat].filter((v) => v !== undefined));
    let textless = 0;
    let withText = 0;
    let ocrLayerAssumed = false;
    for (let n = 1; n <= doc.numPages; n++) {
      if (opts.signal?.aborted) throw new Error(STOPPED);
      const rec: PdfPageText = { number: n, width: 0, height: 0, frags: [], rotated: 0, pictures: 0, hasImage: false, pageSizedPicture: false, drawn: false };
      out.pages.push(rec);
      let page: Awaited<ReturnType<typeof doc.getPage>>;
      try {
        page = await doc.getPage(n);
      } catch {
        opts.onProgress?.(n, doc.numPages);
        continue;
      }
      const vp = page.getViewport({ scale: 1 });
      rec.width = vp.width;
      rec.height = vp.height;
      try {
        const content = await page.getTextContent({ includeMarkedContent: false, disableNormalization: false });
        for (const item of content.items) {
          if (!('str' in item)) continue;
          if (item.str === '') {
            if (item.hasEOL && rec.frags.length) rec.frags[rec.frags.length - 1].eol = true;
            continue;
          }
          const m = pdfjs.Util.transform(vp.transform, item.transform) as number[];
          const angle = Math.atan2(m[1], m[0]);
          if (Math.abs(angle) > 0.09) { // about 5 degrees
            if (item.str.trim()) rec.rotated++;
            continue;
          }
          const size = Math.hypot(m[2], m[3]) || Math.hypot(m[0], m[1]);
          if (!fontIndex.has(item.fontName)) fontIndex.set(item.fontName, fontIndex.size);
          rec.frags.push({
            str: item.str, x: m[4], y: m[5], w: item.width, size, font: fontIndex.get(item.fontName)!,
            rtl: item.dir === 'rtl', eol: Boolean(item.hasEOL),
            skew: Math.abs(m[2]) > 0.12 * Math.abs(m[3]) && Math.abs(m[1]) < 0.01 * Math.abs(m[0]),
          });
        }
      } catch { /* a page that cannot be read stays empty and is counted as a page without text */ }
      const hasText = rec.frags.some((f) => f.str.trim());
      // The drawing operations: which pictures a page carries, hyphens PDF.js left out, and the real names of the fonts
      // (PDF.js only hands those out after it has worked through a page for drawing). Working through a page decodes its
      // pictures, which is slow for scans, so pages without text are only sampled, and once it is clear that every page
      // is a scan behind a text layer, the rest are not drawn.
      const draw = hasText ? !ocrLayerAssumed : textless < TEXTLESS_SAMPLE;
      if (draw) {
        try {
          const ops = await page.getOperatorList();
          rec.drawn = true;
          let large = 0;
          for (let i = 0; i < ops.fnArray.length; i++) {
            const fn = ops.fnArray[i];
            if (!imageOps.has(fn)) continue;
            rec.hasImage = true;
            const a = ops.argsArray[i] as unknown[] | null;
            const w = typeof a?.[1] === 'number' ? a[1] : 0;
            const h = typeof a?.[2] === 'number' ? a[2] : 0;
            if (fn === OPS.paintImageXObject && w >= 150 && h >= 150) rec.pictures++;
            if (fn === OPS.paintImageXObject && Math.max(w, h) >= 1000) large++;
          }
          rec.pageSizedPicture = large === 1 && rec.pictures === 1;
          if (hasText) {
            for (const h of hyphenDraws(ops, OPS, vp.transform as number[])) {
              if (!fontIndex.has(h.fontId)) fontIndex.set(h.fontId, fontIndex.size);
              // The same hyphen as PDF.js reported it, if it did: a fragment of nothing but a hyphen at the same place, or a
              // space as wide as the hyphen (PDF.js turns some of these hyphens into spaces).
              const same = rec.frags.find((x) => Math.abs(x.x - h.x) <= 1.5 && Math.abs(x.y - h.y) <= 1.5 && (/^[-\u2010\u00AD]$/.test(x.str.trim()) || (!x.str.trim() && Math.abs(x.w - h.w) <= Math.max(0.5, h.w * 0.15))));
              const str = h.kind === 'hidden-real' ? '-' : '\u00AD';
              if (same) same.str = str;
              else rec.frags.push({ str, x: h.x, y: h.y, w: h.w, size: h.size, font: fontIndex.get(h.fontId)!, rtl: false, eol: false, skew: false });
              if (h.kind === 'hidden-real') out.restoredHyphens++; else out.softHyphens++;
            }
            for (const [id, index] of fontIndex) {
              if (fonts[index]?.name || !page.commonObjs.has(id)) continue;
              const f = page.commonObjs.get(id) as { name?: string; bold?: boolean; italic?: boolean; black?: boolean; isMonospace?: boolean; fallbackName?: string };
              fonts[index] = fontFromName(f.name ?? '', f);
              if (!fonts[index].name) fonts[index].name = f.fallbackName ?? '';
              if (f.fallbackName === 'monospace') fonts[index].mono = true;
            }
          }
        } catch { /* fonts keep an empty name: their text is still read, only italics and bold may be missed */ }
      }
      if (hasText) {
        withText++;
        if (rec.drawn) { out.pagesSampledForOcr++; if (rec.pageSizedPicture) out.ocrLayerPages++; }
        if (!ocrLayerAssumed && out.pagesSampledForOcr >= OCR_PROBE && out.ocrLayerPages >= out.pagesSampledForOcr * 0.8) ocrLayerAssumed = true;
      } else {
        textless++;
        if (rec.drawn) { out.pagesSampledForPictures++; if (rec.hasImage) out.picturePagesSampled++; }
      }
      page.cleanup();
      opts.onProgress?.(n, doc.numPages);
      // A file whose first pages are all pictures without text is a scan: there is nothing to read in the rest.
      if (withText === 0 && n >= SCAN_PROBE && n < doc.numPages && out.picturePagesSampled > 0) {
        opts.onProgress?.(doc.numPages, doc.numPages);
        break;
      }
    }

    out.fonts = Array.from({ length: fontIndex.size }, (_, i) => fonts[i] ?? { name: '', italic: false, bold: false, mono: false });
    out.missingCMaps = missingCMaps;
    return out;
  } finally {
    await task.destroy().catch(() => undefined);
  }
}
