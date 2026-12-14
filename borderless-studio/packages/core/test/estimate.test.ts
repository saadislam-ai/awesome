/**
 * Estimates made without building the interior (pages for the Prices tab,
 * the running head warning on Details), and the drop capital of a chapter
 * that opens with speech.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  BinderSchema, BookSchema, DesignSchema, buildInteriorSpec, countSections, estimateFormatPages, estimatePages, interiorRules, markOpening, parsePlatformSpec, parseTrim,
  runningHeadFit, takeCap,
  type AssembledBook, type Block, type Inline,
} from '../src/index';
import { splitWords } from '../src/typeset/interior';

describe('page estimate', () => {
  it('reads a page size', () => {
    expect(parseTrim('5.5x8.5')).toEqual({ widthIn: 5.5, heightIn: 8.5 });
    expect(parseTrim('6 x 9')).toEqual({ widthIn: 6, heightIn: 9 });
    expect(parseTrim('A5')).toBeNull();
  });

  it('comes close to the built sample novel (62,498 words, 33 sections: 204 pages at 5.5 x 8.5, 11 pt)', () => {
    const pages = estimatePages({ words: 62498, widthIn: 5.5, heightIn: 8.5, fontSizePt: 11, lineHeight: 1.3, sections: 33 });
    expect(pages % 2).toBe(0);
    expect(Math.abs(pages - 204)).toBeLessThanOrEqual(12);
  });

  it('does not pad a short book to the smallest size the printers make, so the price tables can say it is too short', () => {
    // A ten page book: about 100 words and 7 pages that start on their own (front pages and one chapter).
    expect(estimatePages({ words: 108, widthIn: 5, heightIn: 8, fontSizePt: 11, lineHeight: 1.3, sections: 7 })).toBe(10);
    expect(estimatePages({ words: 0, widthIn: 6, heightIn: 9, fontSizePt: 11, lineHeight: 1.3, sections: 0 })).toBe(2);
  });

  it('counts what starts on a new page, not the scenes inside a chapter', () => {
    const binder = BinderSchema.parse({
      schema: 1,
      roots: [
        { id: 'f', type: 'group', role: 'front', title: 'Front', children: [{ id: 'h', type: 'doc', kind: 'half-title', title: 'Half title' }, { id: 'x', type: 'doc', kind: 'dedication', title: 'Dedication', include: false }] },
        { id: 'b', type: 'group', role: 'body', title: 'Body', children: [
          { id: 'p1', type: 'part', kind: 'part', title: 'One', children: [
            { id: 'c1', type: 'chapter', kind: 'chapter', title: 'A', children: [{ id: 's1', type: 'doc', kind: 'scene', title: 's' }, { id: 's2', type: 'doc', kind: 'scene', title: 's' }] },
            { id: 'c2', type: 'chapter', kind: 'chapter', title: 'B' },
          ] },
        ] },
        { id: 'k', type: 'group', role: 'back', title: 'Back', children: [{ id: 'a', type: 'doc', kind: 'about-author', title: 'About' }] },
      ],
    });
    // Half title, the part, two chapters, About the Author. The left out dedication does not count.
    expect(countSections(binder)).toBe(5);
  });

  it('works for a print format and not for an ebook', () => {
    const book = BookSchema.parse({ id: 'bk', title: 'T', formats: [
      { id: 'paperback', type: 'paperback', trim: '5.5x8.5', platforms: ['kdp'] },
      { id: 'ebook', type: 'ebook', platforms: ['kdp'] },
    ] });
    expect(estimateFormatPages(book, 'paperback', 60000, 30)).toBeGreaterThan(150);
    expect(estimateFormatPages(book, 'ebook', 60000, 30)).toBeNull();
  });
});

describe('running head', () => {
  const make = (title: string, runningTitle = '') => BookSchema.parse({ id: 'bk', title, runningTitle, formats: [{ id: 'paperback', type: 'paperback', trim: '5.5x8.5', platforms: ['kdp'] }] });

  it('fits a short title', () => {
    const book = make('The Salt Road');
    expect(runningHeadFit(book, book.formats[0])).toMatchObject({ shown: true, fits: true, text: 'The Salt Road' });
  });

  it('cuts a long title at a whole word, without a comma before the ellipsis, as the interior does', () => {
    const book = make('The Salt Road: A Novel of the River Mouth, the Night Market, the Customs House and the Long White Road That Runs from Khulna to the Sydney Wharves');
    const fit = runningHeadFit(book, book.formats[0]);
    expect(fit.fits).toBe(false);
    // The built interior printed exactly this at 5.5 x 8.5 in (checked by eye at high zoom).
    expect(fit.cut).toBe('The Salt Road: A Novel of the River Mouth, the Night Market\u2026');
  });

  it('uses the short title for the tops of pages when there is one', () => {
    const book = make('The Salt Road: A Novel of the River Mouth, the Night Market, the Customs House and the Long White Road', 'Salt Road');
    expect(runningHeadFit(book, book.formats[0])).toMatchObject({ fits: true, text: 'Salt Road' });
  });

  it('says nothing when the design does not print the title at the tops of pages', () => {
    const book = BookSchema.parse({ ...make('A very long title '.repeat(10)), design: { ...DesignSchema.parse({}), runningHeads: { ...DesignSchema.parse({}).runningHeads, verso: 'author', recto: 'chapter' } } });
    expect(runningHeadFit(book, book.formats[0]).shown).toBe(false);
  });

  it('hands the short title to the interior, and the title when there is none', () => {
    const assembled = (book: ReturnType<typeof make>) => ({ book, format: book.formats[0], design: book.design, strings: {}, sections: [], warnings: [], stats: { words: 0 } }) as unknown as AssembledBook;
    const kdp = parsePlatformSpec(fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'specs', 'kdp.json'), 'utf8')).value!;
    const opts = { trim: { id: '5.5x8.5', widthIn: 5.5, heightIn: 8.5 }, rules: interiorRules(kdp, 'paperback') };
    const meta = (book: ReturnType<typeof make>) => (buildInteriorSpec(assembled(book), opts, 200).spec.cfg as { meta: Record<string, string> }).meta;
    expect(meta(make('The Salt Road: A Novel', 'Salt Road')).runningTitle).toBe('Salt Road');
    expect(meta(make('The Salt Road: A Novel')).runningTitle).toBe('The Salt Road: A Novel');
  });
});

describe('drop capital after an opening quotation mark', () => {
  const para = (text: string): Block => ({ t: 'p', c: [{ t: 'text', v: text } as Inline] }) as Block;
  const design = DesignSchema.parse({ chapterOpener: { dropCap: { enabled: true, lines: 3 }, leadIn: 'words', leadInWords: 4 } });

  it('keeps the mark apart instead of dropping it', () => {
    const taken = takeCap(splitWords([{ t: 'text', v: '\u201CIt was never about the money,\u201D she said.' } as Inline]))!;
    expect(taken.cap).toBe('I');
    expect(taken.quote).toBe('\u201C');
    expect(JSON.stringify(taken.words[0])).toContain('t');
  });

  it('gives the opening paragraph the mark to print beside the capital', () => {
    const [first] = markOpening([para('\u201CIt was never about the money,\u201D she said.')], design);
    const open = (first as unknown as { open: Record<string, unknown> }).open;
    expect(open.cap).toBe('I');
    expect(open.capQuote).toBe('\u201C');
  });

  it('adds no mark to a chapter that opens without one', () => {
    const [first] = markOpening([para('The smell of rain came in.')], design);
    const open = (first as unknown as { open: Record<string, unknown> }).open;
    expect(open.cap).toBe('T');
    expect(open.capQuote).toBeUndefined();
  });
});
