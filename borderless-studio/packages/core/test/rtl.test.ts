/**
 * Books read from right to left (Arabic, Hebrew, Persian, Urdu): the cover is
 * mirrored, with the front on the left of the spine and the back on the
 * right, and IngramSpark gets the interior in reverse page order. Left-to-right
 * covers must not change at all (see the "cover.test.ts" numbers).
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  BookSchema, ChecklistFileSchema, bookChecks, bookMockup, buildCoverSpec, checklistFor, coverGeometry, defaultCoverDesign, parsePlatformSpec,
  readingDirection, rectInside, rectsOverlap, reversePageOrder, reversesPages, rightToLeftSetupStep, setPdfVersion,
  type Book, type BookFormat, type CoverGeometry, type Rect, type RasterImage,
} from '../src/index';

const specsDir = path.resolve(__dirname, '..', '..', '..', 'specs');
const spec = (name: string) => parsePlatformSpec(fs.readFileSync(path.join(specsDir, `${name}.json`), 'utf8')).value!;
const kdp = spec('kdp');
const ingram = spec('ingramspark');
const fmt = (o: Partial<BookFormat>): BookFormat =>
  ({ id: 'x', type: 'paperback', trim: '6x9', paper: 'white', ink: 'bw', binding: 'case-laminate', isbn: '9781234567897', platformOptions: {}, ...o } as BookFormat);

const right = (r: Rect) => r.x + r.w;
const mirror = (r: Rect, W: number): Rect => ({ x: W - r.x - r.w, y: r.y, w: r.w, h: r.h });
const close = (a: Rect | null | undefined, b: Rect | null | undefined) => {
  expect(a).toBeTruthy();
  expect(b).toBeTruthy();
  for (const k of ['x', 'y', 'w', 'h'] as const) expect(a![k]).toBeCloseTo(b![k], 4);
};

/** Both layouts of one cover, and checks that hold for every mirrored cover. */
function both(s: typeof kdp, f: BookFormat, pages: number, opts: Record<string, unknown> = {}) {
  const ltr = coverGeometry(s, f, pages, { ...opts, direction: 'ltr' });
  const rtl = coverGeometry(s, f, pages, { ...opts, direction: 'rtl' });
  expect(ltr.problems).toEqual([]);
  expect(rtl.problems).toEqual([]);
  return { l: ltr.geometry!, r: rtl.geometry!, cautions: rtl.cautions };
}

function mirroredPanels(l: CoverGeometry, r: CoverGeometry) {
  expect(r.direction).toBe('rtl');
  expect(l.direction).toBe('ltr');
  // Same size of file, the same art area and trim; only the panels change sides.
  expect([r.widthIn, r.heightIn, r.spineWidthIn]).toEqual([l.widthIn, l.heightIn, l.spineWidthIn]);
  expect(r.art).toEqual(l.art);
  close(r.trim, l.trim);
  const W = l.art.x * 2 + l.art.w;
  for (const k of ['front', 'back', 'spine'] as const) close(r[k], mirror(l[k], W));
  for (const k of ['front', 'back', 'spine'] as const) close(r.safe[k], mirror(l.safe[k], W));
  // Front on the left of the spine, back on the right (an IngramSpark case cover has a hinge between board and spine).
  expect(right(r.front)).toBeLessThanOrEqual(r.spine.x + 1e-9);
  expect(r.back.x).toBeGreaterThanOrEqual(right(r.spine) - 1e-9);
  expect(r.spine.x - right(r.front)).toBeCloseTo(r.back.x - right(r.spine), 4);
  // Every safe area inside its panel and inside the trim; the barcode inside the back cover's safe area.
  for (const k of ['front', 'back', 'spine'] as const) {
    expect(rectInside(r.safe[k], r[k])).toBe(true);
    expect(rectInside(r.safe[k], r.trim)).toBe(true);
  }
  expect(rectInside(r.barcode, r.safe.back)).toBe(true);
  expect(rectInside(r.barcode, r.trim)).toBe(true);
}

describe('the reading direction', () => {
  it('is right to left for Arabic, Hebrew, Persian and Urdu, and left to right for other languages', () => {
    for (const t of ['ar', 'ar-EG', 'he', 'fa', 'ur']) expect(readingDirection(t)).toBe('rtl');
    for (const t of ['en-AU', 'fr', 'bn', 'zh-Hans']) expect(readingDirection(t)).toBe('ltr');
  });

  it('decides the order of the interior pages from the spec files: reversed at IngramSpark only', () => {
    expect(reversesPages(ingram, 'rtl')).toBe(true);
    expect(reversesPages(ingram, 'ltr')).toBe(false);
    expect(reversesPages(kdp, 'rtl')).toBe(false);
  });

  it('names the step on each platform website for right-to-left print books', () => {
    expect(rightToLeftSetupStep(kdp, { type: 'paperback' }, 'rtl')).toBe('At KDP, choose Right to left as the reading direction when you set up the paperback.');
    expect(rightToLeftSetupStep(ingram, { type: 'paperback' }, 'rtl')).toBe('At IngramSpark, tick Right-to-Left Content under Print Options when you set up the title.');
    expect(rightToLeftSetupStep(ingram, { type: 'hardcover' }, 'rtl')).toBe('At IngramSpark, tick Right-to-Left Content under Print Options when you set up the title.');
    // KDP prints no right-to-left hardcovers; left-to-right books and ebooks need no step.
    expect(rightToLeftSetupStep(kdp, { type: 'hardcover' }, 'rtl')).toBe('');
    expect(rightToLeftSetupStep(kdp, { type: 'paperback' }, 'ltr')).toBe('');
    expect(rightToLeftSetupStep(kdp, { type: 'ebook' }, 'rtl')).toBe('');
  });
});

describe('a right-to-left KDP paperback cover', () => {
  const { l, r, cautions } = both(kdp, fmt({}), 300);

  it('is the left-to-right cover mirrored: front on the left, back on the right', () => {
    mirroredPanels(l, r);
    expect(r.front).toEqual({ x: 0.125, y: 0.125, w: 6, h: 9 });
    expect(r.spine.x).toBeCloseTo(6.125, 4);
    expect(r.back.x).toBeCloseTo(6.8006, 4);
    expect(cautions).toEqual([]);
  });

  it('has the 2 x 1.2 in barcode area 0.25 in from the spine fold and 0.25 in above the trim', () => {
    expect([r.barcode.w, r.barcode.h]).toEqual([2, 1.2]);
    expect(r.barcode.x - right(r.spine)).toBeCloseTo(0.25, 4);
    expect(right(r.back) - right(r.barcode)).toBeGreaterThan(3);
    expect(right(r.back) === right(r.trim)).toBe(true);
    expect(r.back.y + r.back.h - (r.barcode.y + r.barcode.h)).toBeCloseTo(0.25, 4);
    // The left-to-right barcode is the same distance from its spine fold.
    expect(l.spine.x - right(l.barcode)).toBeCloseTo(r.barcode.x - right(r.spine), 4);
  });
});

describe('a right-to-left IngramSpark paperback cover', () => {
  const { l, r, cautions } = both(ingram, fmt({ trim: '5.5x8.5', paper: 'cream' }), 206, { templateSpineIn: 0.47 });

  it('is mirrored, with the barcode in the outer corner of the back cover', () => {
    mirroredPanels(l, r);
    expect(r.front.x).toBeCloseTo(0.125, 4);
    expect(cautions.some((c) => /right to left/.test(c))).toBe(false);
    // IngramSpark: lower outer corner, as far from the trim as the left-to-right barcode is from the spine fold.
    expect(right(r.back) - right(r.barcode)).toBeCloseTo(l.spine.x - right(l.barcode), 4);
    expect(r.barcode.x - right(r.spine)).toBeGreaterThan(3);
    expect(r.barcode.y).toBeCloseTo(l.barcode.y, 4);
    expect([r.barcode.w, r.barcode.h]).toEqual([l.barcode.w, l.barcode.h]);
  });

  it('is mirrored inside the template sheet, which keeps its size', () => {
    const s = both(ingram, fmt({ trim: '5.5x8.5' }), 206, { templateSpineIn: 0.47, templateWidthIn: 15, templateHeightIn: 12 });
    expect(s.r.onSheet).toBe(true);
    expect([s.r.widthIn, s.r.heightIn]).toEqual([15, 12]);
    mirroredPanels(s.l, s.r);
    expect(s.r.front.x).toBeCloseTo(s.r.art.x + 0.125, 4);
  });
});

describe('a right-to-left hardcover', () => {
  it('at IngramSpark has the boards, hinges and wraps mirrored, and the barcode clear of the hinges', () => {
    const { l, r, cautions } = both(ingram, fmt({ type: 'hardcover' }), 184, { templateSpineIn: 0.5625 });
    mirroredPanels(l, r);
    expect(cautions.some((c) => /right to left/.test(c))).toBe(false);
    const W = l.art.x * 2 + l.art.w;
    expect(r.hinges.length).toBe(2);
    const hinges = [...r.hinges].sort((a, b) => a.x - b.x);
    const mirrored = l.hinges.map((h) => mirror(h, W)).sort((a, b) => a.x - b.x);
    hinges.forEach((h, i) => close(h, mirrored[i]));
    // One hinge between the front board and the spine, one between the spine and the back board.
    expect(right(hinges[0])).toBeCloseTo(r.spine.x, 4);
    expect(hinges[1].x).toBeCloseTo(right(r.spine), 4);
    for (const h of r.hinges) expect(rectsOverlap(r.barcode, h)).toBe(false);
    expect(right(r.back) - right(r.barcode)).toBeCloseTo(l.spine.x - right(l.barcode) - (l.spine.x - right(l.back)), 4);
  });

  it('at KDP is mirrored but says that KDP prints no right-to-left hardcovers', () => {
    const { l, r, cautions } = both(kdp, fmt({ type: 'hardcover', paper: 'cream' }), 182);
    mirroredPanels(l, r);
    expect(cautions.join(' ')).toMatch(/Amazon KDP does not print hardcovers that read from right to left/);
    expect(coverGeometry(kdp, fmt({ type: 'hardcover', paper: 'cream' }), 182).cautions.join(' ')).not.toMatch(/right to left/);
  });

  it('with a dust jacket at IngramSpark has the front flap on the left and the back flap on the right', () => {
    const { l, r } = both(ingram, fmt({ type: 'hardcover', binding: 'dust-jacket' }), 184, { kind: 'dust-jacket', templateSpineIn: 0.5625 });
    mirroredPanels(l, r);
    const W = l.art.x * 2 + l.art.w;
    close(r.frontFlap, mirror(l.frontFlap!, W));
    close(r.backFlap, mirror(l.backFlap!, W));
    close(r.safe.frontFlap, mirror(l.safe.frontFlap!, W));
    close(r.safe.backFlap, mirror(l.safe.backFlap!, W));
    // Front flap | front | spine | back | back flap.
    expect(right(r.frontFlap!)).toBeLessThan(r.front.x + 1e-9);
    expect(r.backFlap!.x).toBeGreaterThan(right(r.back) - 1e-9);
    expect(r.frontFlap!.x).toBeCloseTo(r.trim.x, 4);
    expect(right(r.backFlap!)).toBeCloseTo(right(r.trim), 4);
    for (const k of ['frontFlap', 'backFlap'] as const) {
      expect(rectInside(r.safe[k]!, r[k]!)).toBe(true);
      expect(rectInside(r.safe[k]!, r.trim)).toBe(true);
    }
    // The barcode in the outer corner, next to the back flap fold.
    expect(right(r.back) - right(r.barcode)).toBeCloseTo(l.spine.x - right(l.barcode), 4);
  });
});

describe('the cover file of an Arabic book', () => {
  const book = BookSchema.parse({
    schema: 1, id: 'b', title: 'طريق الملح', language: 'ar', contributors: [{ role: 'author', name: 'سعد إسلام' }],
    imprint: 'Borderless Publishing', publisherWebsite: 'example.com',
  }) as Book;
  const make = (s: typeof kdp, f: BookFormat, pages: number, opts: Record<string, unknown>, edit: (d: ReturnType<typeof defaultCoverDesign>) => void = () => {}) => {
    const g = coverGeometry(s, f, pages, { ...opts, direction: readingDirection(book.language) }).geometry!;
    const design = defaultCoverDesign();
    design.back.blurb = 'نص الغلاف الخلفي.';
    edit(design);
    const built = buildCoverSpec(
      { book, format: f, design, geometry: g, isbnDisplay: '978-1-234-56789-7', imprint: book.imprint, website: book.publisherWebsite },
      { mode: 'rgb', guides: false, images: { front: 'img/front.png', wrap: null, logo: null } },
    );
    return { g, spec: built.spec as any };
  };

  it('is marked right to left in Arabic, with the spine text turned counter-clockwise', () => {
    const { spec } = make(kdp, fmt({}), 300, {});
    expect(spec.lang).toBe('ar');
    expect(spec.dir).toBe('rtl');
    expect(spec.spine.turn).toBe(-90);
    expect(spec.spine.title).toBe('طريق الملح');
    // The switch on the Cover screen turns it the other way.
    expect(make(kdp, fmt({}), 300, {}, (d) => { d.spine.rightToLeftText = 'bottom-up'; }).spec.spine.turn).toBe(90);
  });

  it('runs the front picture from the outer edge of the file to the spine fold, not across the spine', () => {
    const { g, spec } = make(kdp, fmt({}), 300, {});
    const b = spec.panels.frontBleed;
    expect(b.x).toBeCloseTo(0, 4);
    expect(b.x + b.w).toBeCloseTo(right(g.front), 4);
    expect(b.y).toBe(0);
    expect(b.h).toBeCloseTo(g.heightIn, 4);
    // A jacket: from the front flap fold to the spine fold.
    const j = make(ingram, fmt({ type: 'hardcover', binding: 'dust-jacket' }), 184, { kind: 'dust-jacket', templateSpineIn: 0.5625 });
    const jb = j.spec.panels.frontBleed;
    expect(jb.x).toBeCloseTo(right(j.g.frontFlap!), 4);
    expect(jb.x + jb.w).toBeCloseTo(right(j.g.front), 4);
  });

  it('draws the barcode unmirrored inside its area, with the imprint line on the far side of the back cover', () => {
    const k = make(kdp, fmt({}), 300, {});
    const box = k.spec.barcode.box as Rect;
    expect(rectInside(box, k.g.barcode)).toBe(true);
    // Bars run from left to right in the order of the code: the first bar is at the left edge of the drawing.
    const bars = k.spec.barcode.bars as number[][];
    for (let i = 1; i < bars.length; i++) expect(bars[i][0]).toBeGreaterThan(bars[i - 1][0]);
    expect(k.spec.barcode.texts[0].t).toBe('9');
    expect(k.spec.barcode.texts[0].x).toBeLessThan(k.spec.barcode.texts[1].x);
    // KDP: barcode next to the spine, imprint and website at the outer side (the right).
    expect(k.spec.back.foot).toBe('right');
    // IngramSpark: barcode in the outer corner, imprint and website next to the spine (the left).
    const i = make(ingram, fmt({ trim: '5.5x8.5' }), 206, { templateSpineIn: 0.47 });
    expect(i.spec.back.foot).toBe('left');
    expect(right(i.spec.barcode.box)).toBeCloseTo(right(i.g.barcode), 4);
  });

  it('puts the publisher logo on the far side of the barcode, upright', () => {
    const logo = { path: 'img/logo.png', widthPx: 400, heightPx: 200 };
    const g = coverGeometry(kdp, fmt({}), 300, { direction: 'rtl' }).geometry!;
    const built = buildCoverSpec({ book, format: fmt({}), design: defaultCoverDesign(), geometry: g, imprint: book.imprint },
      { mode: 'rgb', guides: false, images: { front: null, wrap: null, logo } });
    const back = (built.spec as any).back.logo;
    expect(back).toBeTruthy();
    expect(back.turned).toBe(false);
    expect(back.box.x).toBeGreaterThan(right(g.barcode));
    expect(rectInside(back.box, g.safe.back)).toBe(true);
  });

  it('leaves a left-to-right book as it was', () => {
    const en = BookSchema.parse({ schema: 1, id: 'e', title: 'The Salt Road', language: 'en-AU', contributors: [{ role: 'author', name: 'A. Writer' }] }) as Book;
    const g = coverGeometry(kdp, fmt({}), 300, { direction: readingDirection(en.language) }).geometry!;
    const design = defaultCoverDesign();
    design.spine.rightToLeftText = 'bottom-up';
    const spec = buildCoverSpec({ book: en, format: fmt({}), design, geometry: g }, { mode: 'rgb', guides: false, images: { front: null, wrap: null } }).spec as any;
    expect([spec.dir, spec.spine.turn, spec.back.foot]).toEqual(['ltr', 90, 'left']);
    expect(spec.panels.frontBleed.x).toBeCloseTo(g.front.x, 4);
  });
});

describe('the 3D picture of a right-to-left book', () => {
  it('shows the spine on the right of the front cover', () => {
    const shot = (direction: 'ltr' | 'rtl') => {
      const g = coverGeometry(kdp, fmt({}), 300, { direction }).geometry!;
      const ppi = 20;
      const W = Math.round(g.widthIn * ppi);
      const H = Math.round(g.heightIn * ppi);
      // Front cover red, spine blue, back green.
      const data = new Uint8Array(W * H * 3);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const xi = x / ppi;
          const c = xi >= g.spine.x && xi < right(g.spine) ? [0, 0, 255] : xi >= g.front.x && xi < right(g.front) ? [255, 0, 0] : [0, 255, 0];
          data.set(c, (y * W + x) * 3);
        }
      }
      const img: RasterImage = { width: W, height: H, channels: 3, data };
      const out = bookMockup(img, g, ppi, { size: 300, background: [255, 255, 255] });
      // Mean x of strongly red and strongly blue pixels.
      let red = 0, nr = 0, blue = 0, nb = 0;
      for (let i = 0; i < out.width * out.height; i++) {
        const [rr, gg, bb] = [out.data[i * 4], out.data[i * 4 + 1], out.data[i * 4 + 2]];
        const x = i % out.width;
        if (rr > 120 && gg < 60 && bb < 60) { red += x; nr++; }
        if (bb > 100 && rr < 60 && gg < 60) { blue += x; nb++; }
      }
      expect(nr).toBeGreaterThan(1000);
      expect(nb).toBeGreaterThan(50);
      return { red: red / nr, blue: blue / nb };
    };
    const ltr = shot('ltr');
    const rtl = shot('rtl');
    expect(ltr.blue).toBeLessThan(ltr.red);
    expect(rtl.blue).toBeGreaterThan(rtl.red);
  });
});

describe('platform rules for right-to-left print books', () => {
  const he = (o: Partial<BookFormat>) => ({ book: BookSchema.parse({ schema: 1, id: 'h', title: 'דרך המלח', language: 'he', contributors: [{ role: 'author', name: 'נועה לוי' }] }) as Book, format: fmt(o) });
  const ids = (s: typeof kdp, o: Partial<BookFormat>) => {
    const { book, format } = he(o);
    return bookChecks(s, book, format, null).filter((c) => c.id.startsWith('right-to-left') || c.id === 'language').map((c) => `${c.id} ${c.status}`);
  };

  it('warns when a right-to-left hardcover is built for KDP', () => {
    expect(ids(kdp, { type: 'paperback' })).toEqual(['language pass', 'right-to-left pass']);
    expect(ids(kdp, { type: 'hardcover' })).toEqual(['language pass', 'right-to-left warn']);
    expect(ids(ingram, { type: 'hardcover' })).toEqual(['language pass', 'right-to-left pass']);
  });

  it('warns about standard colour at KDP, which has no right-to-left option for it', () => {
    expect(ids(kdp, { type: 'paperback', ink: 'standard-color' })).toEqual(['language pass', 'right-to-left pass', 'right-to-left-ink warn']);
    expect(ids(kdp, { type: 'paperback', ink: 'premium-color' })).toEqual(['language pass', 'right-to-left pass']);
  });

  it('adds nothing to a language that is refused already, and nothing for a left-to-right book', () => {
    const ar = BookSchema.parse({ schema: 1, id: 'a', title: 'طريق الملح', language: 'ar', contributors: [{ role: 'author', name: 'سعد إسلام' }] }) as Book;
    expect(bookChecks(kdp, ar, fmt({}), null).filter((c) => c.id.startsWith('right-to-left') || c.id === 'language').map((c) => `${c.id} ${c.status}`)).toEqual(['language fail']);
    const en = BookSchema.parse({ schema: 1, id: 'e', title: 'T', language: 'en-AU', contributors: [{ role: 'author', name: 'A' }] }) as Book;
    expect(bookChecks(kdp, en, fmt({ type: 'hardcover' }), null).some((c) => c.id.startsWith('right-to-left'))).toBe(false);
  });

  it('agrees with the language lists: KDP prints Hebrew and Yiddish paperbacks, and Arabic, Persian and Urdu only as ebooks or not at all', () => {
    expect(kdp.languages!.paperback.supported).toEqual(expect.arrayContaining(['he', 'yi']));
    for (const t of ['ar', 'fa', 'ur']) expect(kdp.languages!.paperback.supported).not.toContain(t);
    expect(kdp.languages!.ebook.supported).toEqual(expect.arrayContaining(['ar', 'fa', 'he']));
    expect(kdp.print!.rightToLeft!.formats).toEqual(['paperback']);
    expect(ingram.print!.rightToLeft!.formats).toEqual(['paperback', 'hardcover']);
  });
});

describe('the publishing checklist', () => {
  const file = ChecklistFileSchema.parse(JSON.parse(fs.readFileSync(path.join(specsDir, 'publishing-checklist.json'), 'utf8')));
  const formats = [{ type: 'paperback', enabled: true, platforms: ['kdp', 'ingramspark'] }];
  const titles = (language: string) => checklistFor(file, { language, formats }).map((i) => i.title);

  it('tells the owner of a right-to-left book which setting to choose at each platform', () => {
    expect(titles('he')).toEqual(expect.arrayContaining([
      'At KDP, choose Right to left as the reading direction when you set up the paperback',
      'At IngramSpark, tick Right-to-Left Content under Print Options when you set up the title',
    ]));
    expect(titles('en-AU').some((t) => /Right.to.Left/i.test(t))).toBe(false);
  });
});

describe('reverse page order', () => {
  it('puts the last page first and keeps the PDF version', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (let i = 1; i <= 4; i++) doc.addPage([300 + i, 400]).drawText(`Page ${i}`, { x: 20, y: 200, font, size: 12 });
    const bytes = await doc.save({ useObjectStreams: false });
    setPdfVersion(bytes, 1, 3);
    const out = await reversePageOrder(bytes);
    expect(new TextDecoder().decode(out.subarray(0, 8))).toBe('%PDF-1.3');
    const back = await PDFDocument.load(out);
    expect(back.getPages().map((p) => p.getWidth())).toEqual([304, 303, 302, 301]);
  });
});
