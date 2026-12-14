/**
 * The publisher logo: which logo a book gets, what the title page is told,
 * and where the cover builder puts it on the spine and the back cover. The
 * expected sizes are worked out by hand from the rules in cover/logo.ts and
 * from the spine formula KDP publishes (cream paper: 0.0025 in for a page).
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  BookSchema, CoverDesignSchema, LOGO_RULES, MARK_INK, buildCoverSpec, contrastRatio, coverGeometry, defaultCoverDesign, isHouseImprint, logoColours, markForm,
  parsePlatformSpec, rectInside, rectsOverlap, resolveImprintLogo, titlePageLogo, type Book, type BookFormat, type CoverDesign, type Rect,
} from '../src/index';

const specsDir = path.resolve(__dirname, '..', '..', '..', 'specs');
const kdp = parsePlatformSpec(fs.readFileSync(path.join(specsDir, 'kdp.json'), 'utf8')).value!;
const format = { id: 'paperback', type: 'paperback', trim: '6x9', paper: 'cream', ink: 'bw', binding: 'case-laminate' } as BookFormat;

/** A book file as it was written before the logo setting existed. */
const oldBookFile = (imprint?: string): Record<string, unknown> => ({
  schema: 1, id: 'book-1', title: 'The Salt Road', contributors: [{ role: 'author', name: 'A. Writer' }],
  ...(imprint === undefined ? {} : { imprint }),
});
const bookWith = (change: (b: Book) => void = () => {}): Book => {
  const b = BookSchema.parse(oldBookFile());
  change(b);
  return b;
};

interface SpecLogo {
  kind: 'mark' | 'file'; small: boolean; form: 'standard' | 'small'; turned: boolean; size: number; box: Rect; file: string | null;
  page: number[]; lines: number[]; pageHex: string; linesHex: string; gap?: number;
}
interface Built {
  spineLogo: SpecLogo | null; spineText: Rect | null; backLogo: SpecLogo | null;
  notes: { severity: string; code: string; message: string }[];
  g: NonNullable<ReturnType<typeof coverGeometry>['geometry']>;
}

function cover(pages: number, opts: { book?: Book; design?: (d: CoverDesign) => void; logo?: { path: string; widthPx: number; heightPx: number } | null; wrap?: string | null } = {}): Built {
  const g = coverGeometry(kdp, format, pages).geometry!;
  const design = defaultCoverDesign();
  opts.design?.(design);
  const built = buildCoverSpec(
    { book: opts.book ?? bookWith(), format, design, geometry: g },
    { mode: 'rgb', guides: false, images: { front: null, wrap: opts.wrap ?? null, logo: opts.logo ?? null } },
  );
  const spec = built.spec as { spine: { logo: SpecLogo | null; text: Rect | null }; back: { logo: SpecLogo | null } };
  return { spineLogo: spec.spine.logo, spineText: spec.spine.text, backLogo: spec.back.logo, notes: built.warnings.filter((w) => w.code.endsWith('-logo')), g };
}

const light = (d: CoverDesign): void => {
  d.colors.background = '#f7f3ea';
  d.colors.text = '#14213d';
  d.colors.accent = '#c8963e';
};

describe('which logo a book gets', () => {
  it('loads a book file written before the setting existed as "auto"', () => {
    const book = BookSchema.parse(oldBookFile());
    expect(book.imprint).toBe('Borderless Publishing');
    expect(book.imprintLogo).toEqual({ source: 'auto', file: null, titlePage: true, ebook: true });
    // The built-in mark for the house imprint, nothing for any other imprint.
    expect(resolveImprintLogo(book)).toEqual({ kind: 'built-in' });
    expect(resolveImprintLogo(BookSchema.parse(oldBookFile('Harbour Lane Press')))).toEqual({ kind: 'none' });
    // A book object that never went through the schema resolves the same way.
    expect(resolveImprintLogo({ imprint: 'Borderless Publishing' })).toEqual({ kind: 'built-in' });
  });

  it('reads the imprint name without regard to case or stray spaces', () => {
    expect(isHouseImprint('  borderless   PUBLISHING ')).toBe(true);
    expect(isHouseImprint('Borderless Publishing Pty Ltd')).toBe(false);
    expect(isHouseImprint('')).toBe(false);
    expect(resolveImprintLogo(bookWith((b) => { b.imprint = ' BORDERLESS publishing'; }))).toEqual({ kind: 'built-in' });
  });

  it('follows the four choices', () => {
    const other = (change: (b: Book) => void) => resolveImprintLogo(bookWith((b) => { b.imprint = 'Harbour Lane Press'; change(b); }));
    expect(other((b) => { b.imprintLogo.source = 'built-in'; })).toEqual({ kind: 'built-in' });
    expect(other((b) => { b.imprintLogo.source = 'file'; b.imprintLogo.file = 'images/publisher-logo-harbour.png'; })).toEqual({ kind: 'file', file: 'images/publisher-logo-harbour.png' });
    // "My own picture" with no picture chosen yet is no logo, not an error.
    expect(other((b) => { b.imprintLogo.source = 'file'; })).toEqual({ kind: 'none' });
    expect(resolveImprintLogo(bookWith((b) => { b.imprintLogo.source = 'none'; }))).toEqual({ kind: 'none' });
  });

  it('turns the logo on for the spine and the back cover of an old cover design, and still reads the unused art.logo', () => {
    const old = CoverDesignSchema.parse({ art: { logo: 'cover/art/old-logo.png' }, spine: { showImprint: false }, back: { showWebsite: false } });
    expect(old.spine.showLogo).toBe(true);
    expect(old.back.showLogo).toBe(true);
    expect(old.art.logo).toBe('cover/art/old-logo.png');
  });
});

describe('the title page', () => {
  it('is told to draw the built-in mark for the house imprint', () => {
    expect(titlePageLogo(bookWith(), true)).toEqual({ kind: 'mark' });
  });

  it('is told to place the picture when the book has its own', () => {
    const book = bookWith((b) => { b.imprintLogo.source = 'file'; b.imprintLogo.file = 'images/publisher-logo-own.png'; });
    expect(titlePageLogo(book, true)).toEqual({ kind: 'file', file: 'images/publisher-logo-own.png' });
  });

  it('carries no logo for another imprint, when the title page is switched off, or in an ebook edition', () => {
    expect(titlePageLogo(bookWith((b) => { b.imprint = 'Harbour Lane Press'; }), true)).toBeNull();
    expect(titlePageLogo(bookWith((b) => { b.imprintLogo.titlePage = false; }), true)).toBeNull();
    expect(titlePageLogo(bookWith((b) => { b.imprintLogo.source = 'none'; }), true)).toBeNull();
    // The ebook gets its logo as a picture of its own from the EPUB builder.
    expect(titlePageLogo(bookWith(), false)).toBeNull();
  });
});

describe('the mark', () => {
  it('changes to the small-size form below 0.28 in', () => {
    expect(LOGO_RULES.smallBelowIn).toBe(0.28);
    expect(markForm(0.2799)).toBe('small');
    expect(markForm(0.28)).toBe('standard');
    expect(markForm(0.36)).toBe('standard');
  });

  it('takes the accent colour for its lines only when the accent is clear against the background', () => {
    // Gold on navy is clear (more than 3 to 1); the same gold on cream paper is not.
    expect(contrastRatio('#c8a45c', '#1f3a5f')).toBeGreaterThan(3);
    expect(logoColours('#ffffff', '#c8a45c', '#1f3a5f')).toEqual({ page: '#ffffff', lines: '#c8a45c' });
    expect(contrastRatio('#c8963e', '#f7f3ea')).toBeLessThan(3);
    expect(logoColours('#14213d', '#c8963e', '#f7f3ea')).toEqual({ page: '#14213d', lines: '#14213d' });
  });
});

describe('the logo on the spine', () => {
  it('is left off a thin book, with a note that says why', () => {
    // 60 pages: KDP allows nothing on the spine below 80 pages.
    const thin = cover(60);
    expect(thin.g.spineTextAllowed).toBe(false);
    expect(thin.spineLogo).toBeNull();
    expect(thin.spineText).toBeNull();
    expect(thin.notes.filter((n) => n.code === 'spine-logo')).toHaveLength(1);
    expect(thin.notes[0].severity).toBe('info');
    expect(thin.notes[0].message).toMatch(/left off the spine/);
    // 100 pages: spine text is allowed, but the usable width is 0.25 - 2 x 0.0625 = 0.125 in, under 0.2 in.
    const narrow = cover(100);
    expect(narrow.g.safe.spine!.w).toBeCloseTo(0.125, 4);
    expect(narrow.spineLogo).toBeNull();
    expect(narrow.notes.find((n) => n.code === 'spine-logo')!.message).toMatch(/0\.125 in; the logo needs 0\.2 in/);
    // The back cover still carries the logo.
    expect(thin.backLogo).not.toBeNull();
    expect(narrow.backLogo).not.toBeNull();
  });

  it('is turned with the text on a narrow spine', () => {
    // 150 pages: spine 0.375 in, usable width 0.25 in, so the logo is 0.8 x 0.25 = 0.2 in, in the small-size form.
    const { spineLogo: l, spineText, g, notes } = cover(150);
    const safe = g.safe.spine!;
    expect(safe.w).toBeCloseTo(0.25, 4);
    expect(l).not.toBeNull();
    expect(l!.kind).toBe('mark');
    expect(l!.turned).toBe(true);
    expect(l!.size).toBeCloseTo(0.2, 4);
    expect(l!.form).toBe('small');
    expect(l!.small).toBe(true);
    // Turned: the height of the drawing lies across the spine and its width along it.
    expect(l!.box.w).toBeCloseTo(0.2 * MARK_INK.small.h, 3);
    expect(l!.box.h).toBeCloseTo(0.2 * MARK_INK.small.w, 3);
    expect(rectInside(l!.box, safe)).toBe(true);
    expect(l!.box.x + l!.box.w / 2).toBeCloseTo(safe.x + safe.w / 2, 3);
    // The last thing at the foot end: its lower edge is 0.4 in above the lower edge of the spine.
    expect(l!.box.y + l!.box.h).toBeCloseTo(g.spine.y + g.spine.h - 0.4, 3);
    // The row of text ends 0.15 in before the logo.
    expect(spineText!.y).toBeCloseTo(safe.y, 4);
    expect(spineText!.y + spineText!.h).toBeCloseTo(l!.box.y - 0.15, 3);
    expect(notes).toEqual([]);
  });

  it('stands upright on a spine of 0.3 in and more, in the small-size form while it is under 0.28 in', () => {
    // 180 pages: spine 0.45 in, usable width 0.325 in, so the logo is 0.85 x 0.325 = 0.276 in.
    const { spineLogo: l, g } = cover(180);
    expect(g.safe.spine!.w).toBeCloseTo(0.325, 4);
    expect(l!.turned).toBe(false);
    expect(l!.size).toBeCloseTo(0.2763, 3);
    expect(l!.form).toBe('small');
    expect(l!.box.w).toBeCloseTo(0.2763 * MARK_INK.small.w, 3);
    expect(rectInside(l!.box, g.safe.spine!)).toBe(true);
    // 204 pages: usable width 0.385 in, logo 0.85 x 0.385 = 0.327 in, standard form.
    const next = cover(204).spineLogo!;
    expect(next.size).toBeCloseTo(0.3273, 3);
    expect(next.form).toBe('standard');
    expect(next.small).toBe(false);
  });

  it('stops growing at 0.36 in on a wide spine and keeps its place at the foot', () => {
    // 350 pages: spine 0.875 in, usable width 0.75 in; 0.85 x 0.75 is more than 0.36 in.
    const { spineLogo: l, spineText, g } = cover(350);
    const safe = g.safe.spine!;
    expect(safe.w).toBeCloseTo(0.75, 4);
    expect(l!.turned).toBe(false);
    expect(l!.size).toBe(0.36);
    expect(l!.form).toBe('standard');
    expect(l!.box.w).toBeCloseTo(0.36 * MARK_INK.standard.w, 3);
    expect(l!.box.h).toBeCloseTo(0.36 * MARK_INK.standard.h, 3);
    expect(l!.box.x + l!.box.w / 2).toBeCloseTo(g.spine.x + g.spine.w / 2, 3);
    expect(l!.box.y + l!.box.h).toBeCloseTo(g.spine.y + g.spine.h - 0.4, 3);
    expect(rectInside(l!.box, safe)).toBe(true);
    expect(spineText!.y + spineText!.h).toBeCloseTo(l!.box.y - 0.15, 3);
    expect(spineText!.w).toBeCloseTo(safe.w, 4);
  });

  it('is drawn in the spine text colour, with accent lines only where they are clear', () => {
    const dark = cover(350).spineLogo!;
    expect(dark.pageHex).toBe('#ffffff');
    expect(dark.linesHex).toBe('#c8a45c');
    expect(dark.page).toEqual([255, 255, 255]);
    expect(dark.lines).toEqual([200, 164, 92]);
    const pale = cover(350, { design: light }).spineLogo!;
    expect(pale.pageHex).toBe('#14213d');
    expect(pale.linesHex).toBe('#14213d');
    // A back cover with colours of its own decides, not the front.
    const split = cover(350, { design: (d) => { d.colors.backBackground = '#f7f3ea'; d.colors.backText = '#14213d'; } }).spineLogo!;
    expect(split.pageHex).toBe('#14213d');
    expect(split.linesHex).toBe('#14213d');
  });

  it('is left off when the design says so, for another imprint, and on a finished wrap picture that has its own text', () => {
    const off = cover(350, { design: (d) => { d.spine.showLogo = false; } });
    expect(off.spineLogo).toBeNull();
    expect(off.spineText).toBeNull();
    expect(off.backLogo).not.toBeNull();
    const other = cover(60, { book: bookWith((b) => { b.imprint = 'Harbour Lane Press'; }) });
    expect(other.spineLogo).toBeNull();
    expect(other.backLogo).toBeNull();
    // No logo was asked for, so there is nothing to explain.
    expect(other.notes).toEqual([]);
    const wrap = cover(350, { wrap: 'img/wrap.png', design: (d) => { d.art.wrap = 'cover/art/wrap.png'; d.art.wrapHasText = true; } });
    expect(wrap.spineLogo).toBeNull();
    expect(wrap.backLogo).toBeNull();
    expect(wrap.notes).toEqual([]);
  });
});

describe('the logo on the back cover', () => {
  it('stands at the foot, 0.32 in, inside the safe area and clear of the barcode', () => {
    const { backLogo: l, g } = cover(204);
    expect(l).not.toBeNull();
    expect(l!.kind).toBe('mark');
    expect(l!.size).toBe(0.32);
    expect(l!.form).toBe('standard');
    expect(l!.turned).toBe(false);
    expect(l!.gap).toBe(0.1);
    expect(l!.box.w).toBeCloseTo(0.32 * MARK_INK.standard.w, 3);
    expect(l!.box.h).toBeCloseTo(0.32 * MARK_INK.standard.h, 3);
    expect(rectInside(l!.box, g.safe.back)).toBe(true);
    // The left edge of the back cover text: 4 % of the safe width in from the safe area.
    expect(l!.box.x).toBeCloseTo(g.safe.back.x + g.safe.back.w * 0.04, 3);
    // Level with the lower edge of the barcode area, and at least 0.125 in away from it.
    expect(l!.box.y + l!.box.h).toBeCloseTo(g.barcode.y + g.barcode.h, 3);
    const clear = { x: g.barcode.x - 0.125, y: g.barcode.y - 0.125, w: g.barcode.w + 0.25, h: g.barcode.h + 0.25 };
    expect(rectsOverlap(l!.box, clear)).toBe(false);
    expect(l!.pageHex).toBe('#ffffff');
    expect(l!.linesHex).toBe('#c8a45c');
  });

  it('stays, alone, when the imprint name is switched off, and goes when the logo is switched off', () => {
    const alone = cover(204, { design: (d) => { d.back.showImprint = false; d.back.showWebsite = false; } });
    expect(alone.backLogo).not.toBeNull();
    expect(alone.backLogo!.size).toBe(0.32);
    const off = cover(204, { design: (d) => { d.back.showLogo = false; } });
    expect(off.backLogo).toBeNull();
    expect(off.spineLogo).not.toBeNull();
  });
});

describe('a picture file as the logo', () => {
  const own = bookWith((b) => { b.imprint = 'Harbour Lane Press'; b.imprintLogo.source = 'file'; b.imprintLogo.file = 'images/publisher-logo-harbour.png'; });

  it('is placed with the same sizes, keeps its shape and is not recoloured or redrawn small', () => {
    // A picture twice as wide as it is high.
    const { spineLogo, backLogo, g } = cover(350, { book: own, logo: { path: 'img/logo.png', widthPx: 1200, heightPx: 600 } });
    expect(spineLogo!.kind).toBe('file');
    expect(spineLogo!.file).toBe('img/logo.png');
    expect(spineLogo!.size).toBe(0.36);
    expect(spineLogo!.form).toBe('standard');
    expect(spineLogo!.box.w).toBeCloseTo(0.36, 3);
    expect(spineLogo!.box.h).toBeCloseTo(0.18, 3);
    expect(rectInside(spineLogo!.box, g.safe.spine!)).toBe(true);
    expect(backLogo!.kind).toBe('file');
    expect(backLogo!.file).toBe('img/logo.png');
    expect(backLogo!.box.w).toBeCloseTo(0.32, 3);
    expect(backLogo!.box.h).toBeCloseTo(0.16, 3);
    // A small picture stays a picture: only the built-in mark has a small-size form.
    const narrow = cover(150, { book: own, logo: { path: 'img/logo.png', widthPx: 600, heightPx: 600 } }).spineLogo!;
    expect(narrow.turned).toBe(true);
    expect(narrow.size).toBeCloseTo(0.2, 4);
    expect(narrow.form).toBe('standard');
    expect(narrow.small).toBe(false);
  });

  it('gives no logo while the picture has not been staged for the build', () => {
    const { spineLogo, backLogo } = cover(350, { book: own, logo: null });
    expect(spineLogo).toBeNull();
    expect(backLogo).toBeNull();
  });
});
