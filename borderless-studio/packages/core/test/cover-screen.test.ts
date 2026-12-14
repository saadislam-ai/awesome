/**
 * Rules behind the Cover screen: an ISBN with a typing mistake, the spine
 * drawn while IngramSpark's width is not entered, the picture sizes, the
 * back cover texts taken from the book, the ebook cover alone and small
 * capitals for faces that have none.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  BinderSchema, BookSchema, barcodePlan, buildCoverPdf, buildCoverSpec, coverGeometry, defaultCoverDesign, ebookCoverInput, ebookPictureNote, estimatedSpineIn,
  fillBackCover, firstParagraph, aboutPageNode, frontPictureArea, isbnMistake, isbnMistakeOnCover, isbnMistakeStopsCover, judgeEbookPicture, judgePrintPicture,
  ownInteriorPages, paragraphsOf, parsePlatformSpec, pixelText, pixelsFor, printPictureNote, printedPictureSize, remarkCheck,
  type Book, type BookFormat, type CoverDesign, type CoverEnv, type Host,
} from '../src/index';

const specsDir = path.resolve(__dirname, '..', '..', '..', 'specs');
const spec = (name: string) => parsePlatformSpec(fs.readFileSync(path.join(specsDir, `${name}.json`), 'utf8')).value!;
const kdp = spec('kdp');
const ingram = spec('ingramspark');
const fmt = (o: Partial<BookFormat>): BookFormat => ({
  id: 'paperback', label: 'Paperback', type: 'paperback', trim: '5.5x8.5', paper: 'cream', ink: 'bw', binding: 'case-laminate', isbn: '', platforms: ['kdp', 'ingramspark'], platformOptions: {}, ...o,
} as BookFormat);
const book = BookSchema.parse({ schema: 1, id: 'b', title: 'The Salt Road', language: 'en-AU', contributors: [{ role: 'author', name: 'A. Writer' }] }) as Book;

describe('an ISBN with a typing mistake', () => {
  it('says what is wrong in a few words', () => {
    expect(isbnMistake('9781234567890')).toBe('the last digit should be 7');
    expect(isbnMistake('978-1-234-56789-0')).toBe('the last digit should be 7');
    expect(isbnMistake('978123456789')).toBe('it has 12 digits instead of 13');
    expect(isbnMistake('9771234567890')).toBe('an ISBN starts with 978 or 979');
    expect(isbnMistake('0306406153')).toBe('the last character should be 2');
    expect(isbnMistake('9781234567897')).toBeNull();
    expect(isbnMistake('')).toBeNull();
  });

  it('names the format and keeps the cover, with the barcode left out', () => {
    expect(isbnMistakeOnCover(fmt({ isbn: '9781234567890' }))).toBe('The paperback ISBN has a typing mistake (the last digit should be 7), so the barcode is left out until it is corrected.');
    expect(isbnMistakeOnCover(fmt({ isbn: '9781234567897' }))).toBeNull();
    expect(isbnMistakeStopsCover(fmt({ isbn: '9781234567890', label: 'Large print' }))).toMatch(/^The large print ISBN has a typing mistake \(the last digit should be 7\), so the cover file is not made/);
  });

  it('lays the cover out with an empty barcode box instead of giving up', () => {
    const g = coverGeometry(kdp, fmt({}), 200).geometry!;
    const plan = barcodePlan(defaultCoverDesign(), g, fmt({ isbn: '9781234567890' }));
    expect(plan.mode).toBe('placeholder');
    expect(plan.code).toBe('barcode-isbn');
    const built = buildCoverSpec({ book, format: fmt({ isbn: '9781234567890' }), design: defaultCoverDesign(), geometry: g }, { mode: 'rgb', guides: true, images: { front: null, wrap: null } });
    const barcode = built.spec.barcode as { placeholder: boolean } | null;
    expect(barcode?.placeholder).toBe(true);
    expect(built.warnings.find((w) => w.code === 'barcode-isbn')?.severity).toBe('fail');
  });

  it('refuses only the print file, before anything is typeset', async () => {
    const g = coverGeometry(kdp, fmt({}), 200).geometry!;
    const untouched = new Proxy({}, { get: () => { throw new Error('the cover file must not be made'); } }) as unknown as Host;
    const env: CoverEnv = { host: untouched, projectDir: '/book', buildDir: '/book/.build', typstLibDir: '/lib', fontDirs: [] };
    const res = await buildCoverPdf(env, { book, format: fmt({ isbn: '9781234567890' }), design: defaultCoverDesign(), geometry: g }, '/out.pdf', {});
    expect(res.ok).toBe(false);
    expect(res.warnings.find((w) => w.code === 'barcode-isbn')?.message).toMatch(/cover file is not made/);
  });

  it('keeps the barcode box free at IngramSpark when there is no ISBN yet', () => {
    const g = coverGeometry(ingram, fmt({}), 200, { templateSpineIn: 0.5 }).geometry!;
    const plan = barcodePlan(defaultCoverDesign(), g, fmt({ isbn: '' }));
    expect(plan).toMatchObject({ mode: 'placeholder', code: 'barcode' });
    expect(plan.reason).toBe('IngramSpark needs a barcode, but the paperback has no ISBN yet. The barcode area is left empty until the ISBN is added.');
  });

  it('names the subject of the remarks in the checks', () => {
    const title = (code: string) => remarkCheck({ severity: 'fail', code, message: 'x' }, 'cover').title;
    expect(title('barcode-isbn')).toBe('Barcode');
    expect(title('spine-width')).toBe('Spine width');
    expect(title('spine-logo')).toBe('Publisher logo');
  });
});

describe('the IngramSpark spine before its width is entered', () => {
  it('estimates the width from the paper for the preview only', () => {
    expect(estimatedSpineIn({ type: 'paperback', paper: 'cream', ink: 'bw' }, 200)).toBe(0.5);
    expect(estimatedSpineIn({ type: 'paperback', paper: 'white', ink: 'bw' }, 200)).toBe(0.45);
    expect(estimatedSpineIn({ type: 'paperback', paper: 'white', ink: 'bw' }, 10)).toBe(0.06);
    expect(estimatedSpineIn({ type: 'hardcover', paper: 'white', ink: 'bw' }, 24)).toBe(0.25);
  });

  it('draws the estimate but keeps the missing width as a problem, so no file is made', () => {
    const without = coverGeometry(ingram, fmt({}), 200);
    expect(without.geometry).toBeNull();
    expect(without.spineMissing).toMatch(/does not publish a spine formula/);
    const res = coverGeometry(ingram, fmt({}), 200, { estimateSpineIn: 0.5 });
    expect(res.geometry!.spineWidthIn).toBe(0.5);
    expect(res.geometry!.spineEstimated).toBe(true);
    expect(res.geometry!.spineBasis).toBe('an estimate for the preview');
    expect(res.spineMissing).toBe(without.spineMissing);
    expect(res.problems).toContain(res.spineMissing);
    // A template size entered before the spine width is not compared with the estimate.
    expect(coverGeometry(ingram, fmt({}), 200, { estimateSpineIn: 0.5, templateWidthIn: 11, templateHeightIn: 8 }).problems).toEqual([res.spineMissing]);
  });

  it('uses the entered width and says where the cover lies on the template sheet', () => {
    const res = coverGeometry(ingram, fmt({}), 200, { templateSpineIn: 0.47, templateWidthIn: 15, templateHeightIn: 10, estimateSpineIn: 0.5 });
    expect(res.spineMissing).toBeUndefined();
    expect(res.geometry!.spineWidthIn).toBe(0.47);
    expect(res.geometry!.spineEstimated).toBeUndefined();
    expect(res.sheetNote).toMatch(/placed in the centre of the IngramSpark template sheet of 15 x 10 in/);
    expect(res.templateCautions).toContain(res.sheetNote);
    expect(res.cautions).toContain(res.sheetNote);
  });

  it('asks for the page count of the publisher\'s own interior PDF, with the blank pages IngramSpark adds', () => {
    const own = { use: true, file: 'own-pdfs/interior.pdf', name: 'interior.pdf', pages: 203, widthIn: 5.5, heightIn: 8.5, lastPageBlank: false };
    const res = ownInteriorPages(ingram, fmt({ ownInterior: own }))!;
    expect(res.name).toBe('interior.pdf');
    expect(res.pages).toBe(203 + res.blanks);
    expect(res.pages % 2).toBe(0);
    expect(ownInteriorPages(ingram, fmt({ ownInterior: { ...own, use: false } }))).toBeNull();
    expect(ownInteriorPages(ingram, fmt({}))).toBeNull();
  });
});

describe('picture sizes', () => {
  const g = coverGeometry(kdp, fmt({}), 204).geometry!;
  const design = defaultCoverDesign();

  it('works out the area of the front picture and the pixels it needs', () => {
    const area = frontPictureArea(g, { layout: 'band', art: design.art });
    expect(area).toEqual(printedPictureSize('front', g));
    expect(area).toEqual({ widthIn: 5.625, heightIn: 8.75 });
    expect(pixelsFor(area)).toEqual({ widthPx: 1688, heightPx: 2625 });
    const top = frontPictureArea(g, { layout: 'classic', art: { ...design.art, frontMode: 'top' } });
    expect(top.widthIn).toBe(5.625);
    expect(top.heightIn).toBeLessThan(area.heightIn);
    expect(top.heightIn).toBeGreaterThan(area.heightIn / 2);
  });

  it('judges a print picture by the dots per inch it prints at', () => {
    const area = { widthIn: 5.625, heightIn: 8.75 };
    expect(judgePrintPicture({ widthPx: 600, heightPx: 900 }, area)).toEqual({ dpi: 103, verdict: 'poor' });
    expect(judgePrintPicture({ widthPx: 1500, heightPx: 2300 }, area).verdict).toBe('low');
    expect(judgePrintPicture({ widthPx: 3000, heightPx: 4500 }, area)).toEqual({ dpi: 514, verdict: 'enough' });
  });

  it('says the size of the picture and the size it needs, in its own proportions', () => {
    const area = { widthIn: 5.625, heightIn: 8.75 };
    expect(printPictureNote('dusk.png', { widthPx: 600, heightPx: 900 }, area)).toEqual({
      verdict: 'poor',
      text: 'dusk.png, 600 x 900 pixels: too small, it would print at 103 dots per inch and look blurred. Use a picture of at least 1,750 x 2,625 pixels.',
    });
    expect(printPictureNote('dusk.png', { widthPx: 3000, heightPx: 4500 }, area).text).toBe('dusk.png, 3,000 x 4,500 pixels: large enough (514 dots per inch in print).');
    expect(pixelText({ widthPx: 1600, heightPx: 2560 })).toBe('1,600 x 2,560 pixels');
  });

  it('judges a picture for the ebook cover by how much it is enlarged', () => {
    const cover = { widthPx: 1600, heightPx: 2560 };
    expect(judgeEbookPicture({ widthPx: 1600, heightPx: 2560 }, cover)).toEqual({ enlarged: 1, verdict: 'enough' });
    expect(judgeEbookPicture({ widthPx: 1200, heightPx: 1920 }, cover).verdict).toBe('low');
    expect(judgeEbookPicture({ widthPx: 600, heightPx: 900 }, cover).verdict).toBe('poor');
    expect(ebookPictureNote('a.png', { widthPx: 600, heightPx: 900 }, cover).text).toMatch(/enlarged 2\.8 times .* Use a picture of at least 1,707 x 2,560 pixels\.$/);
  });
});

describe('back cover texts taken from the book', () => {
  const sources = { description: 'A river story.', aboutPage: 'The author lives by a river.', listingBio: 'Listing bio.' };
  const blank = (): CoverDesign => {
    const d = defaultCoverDesign();
    d.back.blurb = '';
    d.back.bio = '';
    return d;
  };

  it('fills empty boxes and says where the words came from', () => {
    const d = fillBackCover(blank(), sources);
    expect(d.back).toMatchObject({ blurb: 'A river story.', blurbFrom: 'listing', bio: 'The author lives by a river.', bioFrom: 'about-page' });
    expect(fillBackCover(blank(), { ...sources, aboutPage: '' }).back).toMatchObject({ bio: 'Listing bio.', bioFrom: 'listing' });
  });

  it('never replaces typed words or a box emptied on purpose', () => {
    const typed = blank();
    typed.back.blurb = 'My own words.';
    expect(fillBackCover(typed, sources).back.blurb).toBe('My own words.');
    const emptied = blank();
    emptied.back.blurbFrom = 'none';
    emptied.back.bioFrom = 'none';
    expect(fillBackCover(emptied, sources)).toBe(emptied);
  });

  it('keeps a copy in step with its source until it is changed by hand', () => {
    const d = fillBackCover(blank(), sources);
    const later = fillBackCover(d, { ...sources, description: 'A longer river story.' });
    expect(later.back.blurb).toBe('A longer river story.');
    expect(fillBackCover(later, { ...sources, description: 'A longer river story.' })).toBe(later);
  });

  it('takes the first paragraph of the About the Author page', () => {
    // Each line of the manuscript is a paragraph of the book, so "by a river." is a paragraph of its own.
    expect(firstParagraph('# About the author\n\n![Photo](images/me.jpg)\n\nThe author lives\nby a river.\n\nA second paragraph.')).toBe('The author lives');
    expect(firstParagraph('The author lives\\\nby a river.\nA second paragraph.')).toBe('The author lives by a river.');
    expect(firstParagraph('')).toBe('');
  });

  it('takes one paragraph from a page typed with one line per paragraph, not the whole page', () => {
    const page = '# About the Author\nJane Doe grew up by the sea.\nShe has written three novels.\nShe lives with two cats and a very old dog.\n';
    expect(firstParagraph(page)).toBe('Jane Doe grew up by the sea.');
  });

  it('leaves out pictures, notes and comments before the first paragraph', () => {
    expect(firstParagraph('<!-- photo to come -->\n\n::image[Me]{src="images/me.jpg"}\n\nShe writes.[^1]\n\n[^1]: A note.')).toBe('She writes.');
  });

  it('finds the About the Author page that is part of the book', () => {
    const binder = (include: boolean) => BinderSchema.parse({
      roots: [
        { id: 'front', type: 'group', role: 'front', children: [] },
        { id: 'body', type: 'group', role: 'body', children: [] },
        { id: 'back', type: 'group', role: 'back', children: [{ id: 'about', type: 'doc', kind: 'about-author', file: 'about.md', include, children: [] }] },
      ],
    });
    expect(aboutPageNode(binder(true))).toBe('about');
    expect(aboutPageNode(binder(false))).toBeNull();
  });

  it('keeps the points of a list from the listing as lines on the back cover', () => {
    const lines = paragraphsOf('## A river story\n\nIntro.\n\n- one long season\n- one ledger', book).map((p) => p.map((i) => ('v' in i ? i.v : '')).join(''));
    expect(lines).toEqual(['A river story', 'Intro.', '• one long season', '• one ledger']);
  });
});

describe('the ebook cover alone, and small capitals', () => {
  it('lays out the front cover alone in the proportions of the store', () => {
    const input = ebookCoverInput(book, fmt({ type: 'ebook' }), 'kdp', 'Amazon KDP', defaultCoverDesign());
    const built = buildCoverSpec(input, { mode: 'rgb', guides: true, images: { front: null, wrap: null }, frontOnly: { widthIn: 5, heightIn: 8 } });
    const s = built.spec as { only: string; page: { w: number; h: number }; barcode: unknown };
    expect(s.only).toBe('front');
    expect(s.page).toEqual({ w: 5, h: 8 });
    expect(s.barcode).toBeNull();
  });

  it('tells the cover library whether the title face has small capitals of its own', () => {
    const g = coverGeometry(kdp, fmt({}), 200).geometry!;
    const fonts = (title: string) => {
      const d = defaultCoverDesign();
      d.fonts.title = title;
      d.fonts.titleCase = 'small-caps';
      return (buildCoverSpec({ book, format: fmt({}), design: d, geometry: g }, { mode: 'rgb', guides: false, images: { front: null, wrap: null } }).spec as { fonts: { titleSmallCaps: boolean } }).fonts;
    };
    expect(fonts('EB Garamond').titleSmallCaps).toBe(true);
    expect(fonts('Special Elite').titleSmallCaps).toBe(false);
  });
});
