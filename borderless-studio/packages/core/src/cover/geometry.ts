/**
 * Cover geometry: the size of the cover file and where each panel, fold and
 * safe zone lies, worked out from the platform's spec file.
 *
 * All measurements are inches. The origin is the top left corner of the
 * cover file; x runs to the right and y runs down. A cover is laid out as
 * a reader sees the outside of an open book lying face down:
 *
 *   left to right books:  [back flap] back cover | spine | front cover [front flap]
 *   right to left books:  [front flap] front cover | spine | back cover [back flap]
 *
 * A right-to-left cover is the mirror image of the left-to-right one in
 * where things go (panels, folds, hinges, safe areas, the barcode area);
 * nothing drawn on it is mirrored.
 */
import type { BookFormat, PlatformId } from '../model/book';
import { findTrim, printFormat, spineWidth } from '../specs';
import type { PlatformSpec } from '../specs/schema';
import { roundIn } from '../calc/units';
import { rightToLeftBarcodeCorner, rightToLeftRules, type ReadingDirection } from './direction';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type CoverKind = 'paperback' | 'case-laminate' | 'dust-jacket';

export const COVER_KIND_LABEL: Record<CoverKind, string> = {
  paperback: 'Paperback cover',
  'case-laminate': 'Hardcover case',
  'dust-jacket': 'Dust jacket',
};

export interface CoverGeometry {
  platform: PlatformId;
  platformName: string;
  kind: CoverKind;
  /** Reading direction of the book. Right to left puts the front cover on the left of the spine. */
  direction: ReadingDirection;
  pages: number;
  trimWidthIn: number;
  trimHeightIn: number;
  /** Size of the cover file. Normally the cover with its bleed; the platform's template sheet when one was entered. */
  widthIn: number;
  heightIn: number;
  /** The cover itself inside the file, including bleed or wrap. Equal to the whole file unless a template sheet is used. */
  art: Rect;
  /** True when the cover sits in the centre of a larger template sheet. */
  onSheet: boolean;
  /** Paper beyond the fold or trim lines on the outer edges: bleed, or the wrap of a hardcover case. */
  bleedIn: number;
  /** What stays visible: inside the trim lines (paperback, jacket) or the outer fold lines (case). */
  trim: Rect;
  back: Rect;
  spine: Rect;
  front: Rect;
  backFlap: Rect | null;
  frontFlap: Rect | null;
  /** Strips next to the spine of a hardcover where the cover bends; nothing important goes here. */
  hinges: Rect[];
  /** Where text and important art are safe. */
  safe: { back: Rect; front: Rect; spine: Rect | null; backFlap: Rect | null; frontFlap: Rect | null };
  /** The barcode box in its default position on the back cover (for right-to-left books, the corner the platform asks for). */
  barcode: Rect;
  barcodeRequired: boolean;
  platformAddsBarcode: boolean;
  spineWidthIn: number;
  /** How the spine width was obtained ("204 pages x 0.0025 in"). */
  spineBasis: string;
  /**
   * True when the platform gives the spine width in its template, none was
   * entered yet, and the preview draws an estimate instead (see
   * CoverGeometryOptions.estimateSpineIn). A cover file is never made from it.
   */
  spineEstimated?: boolean;
  spineTextAllowed: boolean;
  /** Why spine text is not allowed, when it is not. */
  spineTextReason?: string;
  /**
   * Smallest type allowed anywhere on this cover, in points: the platform's
   * minimum, or the app's own floor of 7 pt where the platform states none.
   * Spine text that cannot be set this large is left off.
   */
  minTypePt?: number;
  /** Largest type the spine has room for across its width, in points (0 when spine text is not allowed). */
  spineTypePt?: number;
  maxInkPercent: number | null;
  colorSpace: 'cmyk' | 'rgb-or-cmyk';
  minImageDpi: number;
  notes: string[];
}

export interface CoverGeometryResult {
  geometry: CoverGeometry | null;
  /** Reasons the cover cannot be laid out or exported yet. */
  problems: string[];
  /** Things to double check. */
  cautions: string[];
  /**
   * The reason the spine width is not known yet, when the platform gives it in
   * its template and none was entered (also one of the problems), so a screen
   * can show it once, beside the fields where it is entered.
   */
  spineMissing?: string;
  /** The cautions that are about the platform's template (spine width and sheet size), also in `cautions`. */
  templateCautions?: string[];
  /** Where the cover lies on the platform's template sheet, when its size was entered (also in `cautions`). */
  sheetNote?: string;
}

/** Smallest type the app prints on a cover when the platform states no minimum: the same floor as inside the book. */
export const COVER_MIN_TYPE_PT = 7;

/**
 * The largest type the spine has room for, in points, from the width of its
 * safe area in inches: capital letters fill about two thirds of the type size
 * and are centred across the spine, so the type may be a little larger than
 * the width (at most 15 pt). cover.typ sets the spine with this size.
 */
export function spineTypeSize(safeWidthIn: number): number {
  return Math.max(0, Math.min(15, safeWidthIn * 72 * 1.05));
}

/** Size of the author's name and of the imprint on the spine, as a share of the size of the title. */
export const SPINE_SHARE = { author: 0.8, imprint: 0.7 } as const;

const r4 = (v: number): number => roundIn(v, 4);
const rect = (x: number, y: number, w: number, h: number): Rect => ({ x: r4(x), y: r4(y), w: r4(w), h: r4(h) });
export const inset = (r: Rect, left: number, top = left, right = left, bottom = top): Rect =>
  rect(r.x + left, r.y + top, Math.max(0, r.w - left - right), Math.max(0, r.h - top - bottom));

/** Which cover files an edition needs on a platform. A jacketed hardcover needs the case and the jacket. */
export function coverKindsFor(spec: PlatformSpec, format: Pick<BookFormat, 'type' | 'binding'>): CoverKind[] {
  if (format.type === 'ebook') return [];
  if (format.type === 'paperback') return ['paperback'];
  const offered = printFormat(spec, 'hardcover')?.bindings ?? [];
  if (format.binding === 'dust-jacket' && offered.includes('dust-jacket')) return ['case-laminate', 'dust-jacket'];
  return ['case-laminate'];
}

export interface CoverGeometryOptions {
  kind?: CoverKind;
  /** Reading direction of the book (see readingDirection); left to right when not given. */
  direction?: ReadingDirection;
  /** Spine width from the platform's template, for platforms that publish no formula. */
  templateSpineIn?: number | null;
  /**
   * Document size of the platform's template (IngramSpark prints it at the
   * bottom left of the template). When it is larger than the cover, the file
   * is made in that size with the cover in the centre.
   */
  templateWidthIn?: number | null;
  templateHeightIn?: number | null;
  /**
   * For the preview on the Cover screen only: a spine width to draw while the
   * platform's template value has not been entered (see estimatedSpineIn).
   * The geometry is then marked spineEstimated and the missing width stays
   * among the problems, so no cover file is made from the estimate.
   */
  estimateSpineIn?: number | null;
}

/**
 * A rough spine width for a preview while a platform's own figure is not
 * known: the usual thickness of print on demand paper (0.0025 in a page for
 * cream, 0.00225 in for white or colour), and at least 0.25 in for a
 * hardcover, whose spine includes the boards. Never used for a file.
 */
export function estimatedSpineIn(format: Pick<BookFormat, 'type' | 'paper' | 'ink'>, pages: number): number {
  const perPage = format.paper === 'cream' && format.ink === 'bw' ? 0.0025 : 0.00225;
  const paper = Math.max(0, pages) * perPage;
  return roundIn(format.type === 'hardcover' ? Math.max(0.25, paper + 0.06) : Math.max(0.06, paper), 3);
}

export function coverGeometry(
  spec: PlatformSpec,
  format: Pick<BookFormat, 'type' | 'trim' | 'paper' | 'ink' | 'binding'>,
  pages: number,
  opts: CoverGeometryOptions = {},
): CoverGeometryResult {
  const problems: string[] = [];
  const cautions: string[] = [];
  const name = spec.displayName;
  if (format.type === 'ebook') return { geometry: null, problems: ['An ebook has no print cover. Use the ebook cover export.'], cautions };
  const pf = printFormat(spec, format.type);
  const trim = pf ? findTrim(spec, format.type, format.trim) : null;
  if (!pf || !trim) {
    return { geometry: null, problems: [`${name} does not offer ${format.type} books in the trim size ${format.trim}.`], cautions };
  }
  const kind: CoverKind = opts.kind ?? (format.type === 'paperback' ? 'paperback' : 'case-laminate');
  const direction: ReadingDirection = opts.direction ?? 'ltr';
  const c = pf.cover;
  const tw = trim.widthIn;
  const th = trim.heightIn;
  if (kind === 'dust-jacket' && !c.dustJacket) {
    return { geometry: null, problems: [`${name} does not make dust jackets (its platform rules have no dust jacket section).`], cautions };
  }

  let spineRes = spineWidth(spec, format, pages, opts.templateSpineIn ?? null);
  let spineMissing: string | undefined;
  if (spineRes.widthIn === null && spineRes.mode === 'template') spineMissing = spineRes.problem ?? 'The spine width is not known.';
  if (spineRes.widthIn === null && spineMissing && opts.estimateSpineIn && opts.estimateSpineIn > 0) {
    // A preview with an estimated spine: the missing width stays a problem, so no file is made from it.
    problems.push(spineMissing);
    const textMin = spineRes.minPagesForText;
    spineRes = { ...spineRes, widthIn: roundIn(opts.estimateSpineIn, 4), basis: 'an estimate for the preview', textAllowed: textMin === null || pages >= textMin };
  }
  if (spineRes.widthIn === null) {
    return { geometry: null, problems: [spineRes.problem ?? 'The spine width is not known.'], cautions, spineMissing };
  }
  const s = spineRes.widthIn;
  const sp = pf.spine;
  // Narrow spines get a smaller text margin on some platforms.
  const spineMargin = sp.narrowBelowIn !== null && sp.narrowTextMarginIn !== null && s < sp.narrowBelowIn ? sp.narrowTextMarginIn : (sp.textMarginIn ?? 0.0625);
  let spineTextAllowed = spineRes.textAllowed;
  let spineTextReason: string | undefined;
  if (!spineTextAllowed && spineRes.minPagesForText !== null) {
    spineTextReason = `${name} allows spine text from ${spineRes.minPagesForText} pages; this book has ${pages}.`;
  }
  if (spineTextAllowed && s - 2 * spineMargin < 0.08) {
    spineTextAllowed = false;
    spineTextReason = `The spine is only ${s} in wide, too narrow for readable text.`;
  }
  // No type smaller than the platform's minimum (or the app's own 7 pt) goes on the spine: when even the
  // title cannot be set that large across the spine, the spine stays blank.
  const minTypePt = c.minFontSizePt ?? COVER_MIN_TYPE_PT;
  let spineTypePt = spineTextAllowed ? spineTypeSize(s - 2 * spineMargin) : 0;
  if (spineTextAllowed && spineTypePt + 1e-6 < minTypePt) {
    spineTextAllowed = false;
    spineTypePt = 0;
    spineTextReason = `The spine is only ${s} in wide: type on it would be smaller than ${minTypePt} pt, the smallest ${c.minFontSizePt ? `${name} accepts` : 'the app prints'}.`;
  }

  let g: CoverGeometry;
  const base = {
    platform: spec.platform, platformName: name, kind, direction, pages, trimWidthIn: tw, trimHeightIn: th,
    spineWidthIn: s, spineBasis: spineRes.basis, spineEstimated: spineMissing ? true : undefined, spineTextAllowed, spineTextReason,
    minTypePt, spineTypePt: Math.round(spineTypePt * 100) / 100,
    barcodeRequired: c.barcode.required, platformAddsBarcode: c.barcode.platformAdds,
    maxInkPercent: c.maxInkPercent, colorSpace: c.colorSpace, minImageDpi: c.minImageDpi, notes: [...c.notes],
  };
  const m = c.safeMarginIn;
  // Distance of the barcode box from the side edge of the back cover (the spine fold, or the outer edge) and from its bottom edge.
  const fromSide = c.barcode.fromSpineIn ?? Math.max(0.375, m + 0.125);
  const barcodeBox = (back: Rect, spineSideClear: number, bottomClear: number): Rect => {
    const fromBottom = c.barcode.fromBottomIn ?? Math.max(0.375, m + 0.125);
    return rect(back.x + back.w - spineSideClear - fromSide - c.barcode.widthIn, back.y + back.h - bottomClear - fromBottom - c.barcode.heightIn, c.barcode.widthIn, c.barcode.heightIn);
  };

  if (kind === 'paperback') {
    const b = c.bleedIn;
    const back = rect(b, b, tw, th);
    const spine = rect(b + tw, b, s, th);
    const front = rect(b + tw + s, b, tw, th);
    g = {
      ...base,
      widthIn: r4(2 * b + 2 * tw + s), heightIn: r4(2 * b + th), bleedIn: b, art: rect(0, 0, 2 * b + 2 * tw + s, 2 * b + th), onSheet: false,
      trim: rect(b, b, 2 * tw + s, th), back, spine, front, backFlap: null, frontFlap: null, hinges: [],
      safe: { back: inset(back, m), front: inset(front, m), spine: spineTextAllowed ? inset(spine, spineMargin, m) : null, backFlap: null, frontFlap: null },
      barcode: barcodeBox(back, 0, 0),
    };
  } else if (kind === 'case-laminate') {
    const wrap = c.wrapIn;
    const hinge = c.hingeIn;
    const bw = tw + c.boardExtraWidthIn;
    const bh = th + c.boardExtraHeightIn;
    const gap = c.hingeInsidePanel ? 0 : hinge;
    const back = rect(wrap, wrap, bw, bh);
    const spine = rect(wrap + bw + gap, wrap, s, bh);
    const front = rect(wrap + bw + gap + s + gap, wrap, bw, bh);
    const hinges = hinge > 0 ? [rect(spine.x - hinge, wrap, hinge, bh), rect(spine.x + s, wrap, hinge, bh)] : [];
    // When the hinge lies inside the panel, the safe zone stops at the hinge.
    const inner = c.hingeInsidePanel ? hinge + m : m;
    g = {
      ...base,
      widthIn: r4(2 * wrap + 2 * bw + 2 * gap + s), heightIn: r4(2 * wrap + bh), bleedIn: wrap, art: rect(0, 0, 2 * wrap + 2 * bw + 2 * gap + s, 2 * wrap + bh), onSheet: false,
      trim: rect(wrap, wrap, 2 * bw + 2 * gap + s, bh), back, spine, front, backFlap: null, frontFlap: null, hinges,
      safe: { back: inset(back, m, m, inner, m), front: inset(front, inner, m, m, m), spine: spineTextAllowed ? inset(spine, spineMargin, m) : null, backFlap: null, frontFlap: null },
      barcode: barcodeBox(back, c.hingeInsidePanel ? hinge : 0, 0),
    };
    if (c.boardExtraWidthIn < 0) cautions.push(`${name} boards are ${Math.abs(c.boardExtraWidthIn)} in narrower than the page; the art is laid out for the board, not the page.`);
  } else {
    const dj = c.dustJacket!;
    const b = dj.bleedIn;
    const pw = tw + dj.panelExtraWidthIn;
    const ph = th + dj.panelExtraHeightIn;
    const backFlap = rect(b, b, dj.flapIn, ph);
    const back = rect(b + dj.flapIn + dj.flapWrapIn, b, pw, ph);
    const spine = rect(back.x + pw, b, s, ph);
    const front = rect(spine.x + s, b, pw, ph);
    const frontFlap = rect(front.x + pw + dj.flapWrapIn, b, dj.flapIn, ph);
    const jm = dj.safeMarginIn;
    g = {
      ...base,
      widthIn: r4(2 * b + 2 * dj.flapIn + 2 * dj.flapWrapIn + 2 * pw + s), heightIn: r4(2 * b + ph), bleedIn: b, art: rect(0, 0, 2 * b + 2 * dj.flapIn + 2 * dj.flapWrapIn + 2 * pw + s, 2 * b + ph), onSheet: false,
      trim: rect(b, b, 2 * dj.flapIn + 2 * dj.flapWrapIn + 2 * pw + s, ph), back, spine, front, backFlap, frontFlap, hinges: [],
      safe: { back: inset(back, jm), front: inset(front, jm), spine: spineTextAllowed ? inset(spine, spineMargin, jm) : null, backFlap: inset(backFlap, jm), frontFlap: inset(frontFlap, jm) },
      barcode: barcodeBox(back, 0, 0),
    };
    if ((dj.maxTrimWidthIn && tw > dj.maxTrimWidthIn + 1e-6) || (dj.maxTrimHeightIn && th > dj.maxTrimHeightIn + 1e-6)) {
      problems.push(`${name} makes dust jackets up to ${dj.maxTrimWidthIn} x ${dj.maxTrimHeightIn} in; this book is ${tw} x ${th} in.`);
    }
  }

  if (direction === 'rtl') {
    // Everything that depends on the side is mirrored; the barcode area then lies next to the spine.
    g = mirrorLayout(g);
    const rules = rightToLeftRules(spec);
    if (rightToLeftBarcodeCorner(spec) === 'outer') {
      // The lower outer corner of the back cover, as the platform's right-to-left template has it.
      g.barcode = rect(g.back.x + g.back.w - fromSide - g.barcode.w, g.barcode.y, g.barcode.w, g.barcode.h);
    }
    if (!rules) {
      cautions.push(`The ${name} platform rules say nothing about books read from right to left. The cover has the front on the left of the spine, as KDP and IngramSpark ask for these books; check with ${name} before you upload it.`);
    } else if (!rules.formats.includes(format.type)) {
      cautions.push(`${name} does not print ${format.type}s that read from right to left. Sell this ${format.type} through a platform that does.`);
    }
  }

  // The platform's own template sheet, when its document size was entered.
  const before = cautions.length;
  let sheetNote: string | undefined;
  if (opts.templateWidthIn && opts.templateHeightIn) {
    const dw = opts.templateWidthIn - g.widthIn;
    const dh = opts.templateHeightIn - g.heightIn;
    if (dw < -0.02 || dh < -0.02) {
      // With an estimated spine the comparison means nothing: the real width is still to come.
      if (!spineMissing) problems.push(`The template size you entered (${opts.templateWidthIn} x ${opts.templateHeightIn} in) is smaller than the cover worked out from the spine width (${g.widthIn} x ${g.heightIn} in). Check the template size, the spine width, the page count and the trim size.`);
    } else if (dw > 0.02 || dh > 0.02) {
      g = placeOnSheet(g, opts.templateWidthIn, opts.templateHeightIn);
      sheetNote = `The cover (${g.art.w} x ${g.art.h} in with bleed) is placed in the centre of the ${name} template sheet of ${g.widthIn} x ${g.heightIn} in. Lay the result over your template once to confirm that the trim marks line up.`;
      cautions.push(sheetNote);
    }
  } else if (spineRes.mode === 'template') {
    cautions.push(`${name} asks for the cover in the document size of its template (printed at the bottom left of the template). Enter that size for this format to export the cover on the template sheet; without it the file has the size of the cover with bleed.`);
  }
  if (spineRes.mode === 'template' && !spineMissing) cautions.push(`The spine width (${s} in) comes from the ${name} template you entered. Generate a new template whenever the page count or paper changes.`);
  if (g.barcode.x < g.back.x + m - 1e-6 || g.barcode.y < g.back.y + m - 1e-6) problems.push('The back cover is too small for the barcode box.');
  return { geometry: g, problems, cautions, spineMissing, templateCautions: cautions.slice(before), sheetNote };
}

/**
 * The layout of a right-to-left book: every rectangle mirrored across the
 * cover, so the front cover and its flap lie on the left and the back cover
 * and its flap on the right. Used before the layout is placed on a template
 * sheet, when the cover fills the file.
 */
function mirrorLayout(g: CoverGeometry): CoverGeometry {
  const W = g.art.x * 2 + g.art.w;
  const mv = (r: Rect): Rect => rect(W - r.x - r.w, r.y, r.w, r.h);
  const opt = (r: Rect | null): Rect | null => (r ? mv(r) : null);
  return {
    ...g,
    art: mv(g.art), trim: mv(g.trim), back: mv(g.back), spine: mv(g.spine), front: mv(g.front),
    backFlap: opt(g.backFlap), frontFlap: opt(g.frontFlap), hinges: g.hinges.map(mv), barcode: mv(g.barcode),
    safe: { back: mv(g.safe.back), front: mv(g.safe.front), spine: opt(g.safe.spine), backFlap: opt(g.safe.backFlap), frontFlap: opt(g.safe.frontFlap) },
  };
}

/** Move a finished layout onto a larger sheet, centred. Every rectangle shifts by the same amount. */
export function placeOnSheet(g: CoverGeometry, sheetWidthIn: number, sheetHeightIn: number): CoverGeometry {
  const dx = (sheetWidthIn - g.widthIn) / 2;
  const dy = (sheetHeightIn - g.heightIn) / 2;
  const mv = (r: Rect): Rect => rect(r.x + dx, r.y + dy, r.w, r.h);
  const opt = (r: Rect | null): Rect | null => (r ? mv(r) : null);
  return {
    ...g,
    widthIn: r4(sheetWidthIn), heightIn: r4(sheetHeightIn), onSheet: true,
    art: mv(g.art), trim: mv(g.trim), back: mv(g.back), spine: mv(g.spine), front: mv(g.front),
    backFlap: opt(g.backFlap), frontFlap: opt(g.frontFlap), hinges: g.hinges.map(mv), barcode: mv(g.barcode),
    safe: { back: mv(g.safe.back), front: mv(g.safe.front), spine: opt(g.safe.spine), backFlap: opt(g.safe.backFlap), frontFlap: opt(g.safe.frontFlap) },
  };
}

/** Is rectangle `a` fully inside rectangle `b` (with a small tolerance)? */
export function rectInside(a: Rect, b: Rect, tol = 0.001): boolean {
  return a.x >= b.x - tol && a.y >= b.y - tol && a.x + a.w <= b.x + b.w + tol && a.y + a.h <= b.y + b.h + tol;
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
