/**
 * The words the app prints into a book: every language that has its own
 * words has the whole copyright page, and a book in another language is told
 * that these words stay in English.
 */
import { describe, expect, it } from 'vitest';
import { BookSchema, blocksText, bookDigits, copyrightBlocks, englishWordsNote, languageInfo, parseMarkdown, stringsFor, TRANSLATED_LANGUAGES } from '../src/index';
import { renderBlocks, type XhtmlContext } from '../src/epub/xhtml';

const english = stringsFor('en');

describe('the printed words of each language', () => {
  it('include the right-to-left languages the app typesets', () => {
    for (const code of ['ar', 'he', 'fa', 'ur']) expect(TRANSLATED_LANGUAGES).toContain(code);
  });

  it.each(TRANSLATED_LANGUAGES.filter((c) => c !== 'en'))('%s has the whole copyright page in its own words', (code) => {
    const s = stringsFor(code);
    expect(s.rights, 'rights statement').toBeTruthy();
    expect(s.firstEdition, 'first edition').toBeTruthy();
    expect(s.nlaLine).not.toBe(english.nlaLine);
    expect(s.rights).not.toBe(english.rights);
    expect(s.chapter).not.toBe(english.chapter);
    expect(Object.keys(s.kinds).length).toBeGreaterThanOrEqual(18);
  });

  it('says when a book prints English words, and names its language', () => {
    expect(englishWordsNote('sw')).toMatch(/no translation for Swahili/);
    expect(englishWordsNote('ja')).toMatch(/in English/);
    for (const code of ['en-AU', 'he', 'fa', 'ur', 'bn-BD']) expect(englishWordsNote(code)).toBeNull();
  });
});

describe('the copyright page', () => {
  const page = (language: string, extra: Record<string, unknown> = {}): string => {
    const book = BookSchema.parse({
      id: 'b', title: 'T', language, contributors: [{ name: 'A Writer', role: 'author' }],
      formats: [{ id: 'paperback', type: 'paperback', label: 'Paperback', isbn: '9781234567897' }], ...extra,
    });
    return copyrightBlocks(book, book.formats[0], { formatId: 'paperback' }, book.design).map((b) => blocksText([b])).join('\n');
  };

  it('prints the English sentences the book started with in the book\'s own language', () => {
    // A Bangla book made before the app had these words still holds the English ones.
    const bn = page('bn');
    expect(bn).toMatch(/সর্বস্বত্ব সংরক্ষিত/);
    expect(bn).toMatch(/প্রথম সংস্করণ ২০/);
    expect(bn).not.toMatch(/All rights reserved|First edition/);
    const he = page('he');
    expect(he).toMatch(/כל הזכויות שמורות/);
    expect(he).not.toMatch(/Copyright|moral right/);
    expect(languageInfo('he').dir).toBe('rtl');
  });

  it('keeps sentences the author wrote', () => {
    const own = page('bn', { copyright: { year: 2026, rightsStatement: 'Text of my own.' }, editionStatement: 'Second printing' });
    expect(own).toMatch(/Text of my own\./);
    expect(own).toMatch(/Second printing/);
  });
});

describe('note numbers in the ebook', () => {
  const page = (digits?: (n: number) => string) => {
    const ctx: XhtmlContext = { idPrefix: 's1', imageHref: () => null, notes: [], indexAnchors: [], headings: [], missingAlt: [], hasImages: false, spaced: false, digits };
    const html = renderBlocks(parseMarkdown('The last boat left at seven.[^a]\n\n[^a]: In the evening.').blocks, ctx).lines.map((l) => l.html).join('');
    return { html, notes: ctx.notes.map((n) => n.html).join('') };
  };

  it('are written in the digits of the book, in the text and in the note', () => {
    const arabic = page((n) => bookDigits(n, 'ar'));
    expect(arabic.html).toMatch(/class="noteref">١</);
    expect(arabic.notes).toMatch(/class="note-number">١\./);
    const bangla = page((n) => bookDigits(n, 'bn'));
    expect(bangla.html).toMatch(/class="noteref">১</);
  });

  it('stay plain digits in a book written in Latin digits', () => {
    expect(page().html).toMatch(/class="noteref">1</);
    expect(page((n) => bookDigits(n, 'en-AU')).html).toMatch(/class="noteref">1</);
  });
});
