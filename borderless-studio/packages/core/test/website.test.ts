/**
 * The publisher's website in a book: every book of the house imprint carries
 * it (copyright page, back cover, last page of the ebook) without anything
 * being typed, a website typed for the book or in Settings wins, and the
 * closing page appears only in finished books of the formats that ask for it.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  BinderSchema, BookSchema, HOUSE_WEBSITE, ListingSchema, assembleBook, blocksText, bookWebsite, buildCoverSpec, buildOnix, copyrightBlocks,
  coverGeometry, defaultCoverDesign, parsePlatformSpec, websiteHref, websiteShown, type Block, type Inline,
} from '../src/index';

const kdp = parsePlatformSpec(fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'specs', 'kdp.json'), 'utf8')).value!;

const formats = [
  { id: 'paperback', type: 'paperback', label: 'Paperback', isbn: '9781234567897', platforms: ['kdp'] },
  { id: 'ebook', type: 'ebook', label: 'Ebook', platforms: ['kdp'] },
];
const book = (extra: Record<string, unknown> = {}) =>
  BookSchema.parse({ id: 'bk_w', title: 'The Crossing', contributors: [{ name: 'A. Writer', role: 'author' }], language: 'en-AU', formats, ...extra });
const binder = () =>
  BinderSchema.parse({
    roots: [
      { id: 'front', type: 'group', role: 'front', title: 'Front matter', children: [{ id: 'cp', type: 'doc', kind: 'copyright', title: 'Copyright', generated: true }] },
      { id: 'body', type: 'group', role: 'body', title: 'Manuscript', children: [{ id: 'c1', type: 'chapter', kind: 'chapter', title: 'The River', file: 'manuscript/c1.md' }] },
      { id: 'back', type: 'group', role: 'back', title: 'Back matter', children: [{ id: 'about', type: 'doc', kind: 'about-author', title: 'About the Author', file: 'back/about.md' }] },
    ],
  });
const docs = new Map([['c1', 'The ferry left her on the jetty.'], ['about', 'A. Writer lives by the sea.']]);

/** Every link in a list of blocks, as [text, address]. */
function links(blocks: Block[]): [string, string][] {
  const out: [string, string][] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!n || typeof n !== 'object') return;
    const o = n as Inline & { c?: unknown; items?: unknown };
    if (o.t === 'link') out.push([blocksText([{ t: 'p', c: o.c }]), o.href]);
    walk((o as { c?: unknown }).c);
    walk((o as { items?: unknown }).items);
  };
  walk(blocks);
  return out;
}

describe('the website a book carries', () => {
  it('is the house website for a house imprint book with nothing typed', () => {
    expect(HOUSE_WEBSITE).toBe('www.borderlesspublishing.com.au');
    expect(bookWebsite(book())).toBe(HOUSE_WEBSITE);
    expect(bookWebsite(book({ imprint: '  borderless   publishing ' }))).toBe(HOUSE_WEBSITE);
  });

  it('is the one typed for the book, then the one in Settings, before the house website', () => {
    expect(bookWebsite(book({ publisherWebsite: 'https://books.example.org/' }), 'www.settings.example')).toBe('books.example.org');
    expect(bookWebsite(book(), 'www.settings.example')).toBe('www.settings.example');
    expect(bookWebsite(book(), '   ')).toBe(HOUSE_WEBSITE);
  });

  it('is nothing for another imprint that has none', () => {
    expect(bookWebsite(book({ imprint: 'Harbour Press' }))).toBe('');
    expect(bookWebsite(book({ imprint: 'Harbour Press' }), 'harbour.example')).toBe('harbour.example');
  });

  it('is shown without the address prefix and opens with it', () => {
    expect(websiteShown(' https://www.borderlesspublishing.com.au/ ')).toBe(HOUSE_WEBSITE);
    expect(websiteHref(HOUSE_WEBSITE)).toBe('https://www.borderlesspublishing.com.au');
    expect(websiteHref('http://old.example')).toBe('http://old.example');
    expect(websiteHref('  ')).toBe('');
  });
});

describe('the copyright page', () => {
  const page = (b: ReturnType<typeof book>, formatId: string, publisherSite?: string) =>
    copyrightBlocks(b, b.formats.find((f) => f.id === formatId)!, { formatId, publisherSite }, b.design);

  it('gives the website right under the publisher, in print and in the ebook', () => {
    for (const id of ['paperback', 'ebook']) {
      const lines = page(book(), id).map((b) => blocksText([b]));
      expect(lines[0]).toMatch(/^Published by Borderless Publishing/);
      expect(lines[1]).toBe(HOUSE_WEBSITE);
    }
  });

  it('makes it a link that opens the site', () => {
    expect(links(page(book(), 'ebook'))).toEqual([[HOUSE_WEBSITE, 'https://www.borderlesspublishing.com.au']]);
  });

  it('uses the website from Settings for a book that has none, and prints none where there is none', () => {
    expect(page(book({ imprint: 'Harbour Press' }), 'ebook', 'harbour.example').map((b) => blocksText([b]))).toContain('harbour.example');
    expect(links(page(book({ imprint: 'Harbour Press' }), 'ebook'))).toEqual([]);
  });
});

describe("the publisher's page at the end", () => {
  const last = (b: ReturnType<typeof book>, formatId: string, opts: Record<string, unknown> = {}) => {
    const a = assembleBook(b, binder(), docs, { formatId, publisherPage: true, ...opts });
    return a.sections[a.sections.length - 1];
  };

  it('ends the ebook with the imprint and the website as a link', () => {
    const sec = last(book(), 'ebook');
    expect(sec.id).toBe('publisher-page');
    expect(sec.zone).toBe('back');
    expect(sec.title).toBe('');
    expect(sec.toc).toBe(false);
    expect(sec.data).toMatchObject({ name: 'Borderless Publishing', publisherPage: true });
    expect(blocksText(sec.blocks)).toMatch(/Borderless Publishing\s+www\.borderlesspublishing\.com\.au/);
    expect(links(sec.blocks)).toEqual([[HOUSE_WEBSITE, 'https://www.borderlesspublishing.com.au']]);
  });

  it('adds no page to the printed book unless the book asks for it', () => {
    expect(last(book(), 'paperback').id).toBe('about');
    expect(last(book({ publisherPage: 'all' }), 'paperback').id).toBe('publisher-page');
    expect(last(book({ publisherPage: 'none' }), 'ebook').id).toBe('about');
  });

  it('is left out of manuscripts, scripts and samples, and of a book with no website', () => {
    // Not a finished book: the Word manuscript, the audiobook script, the fact sheets.
    const plain = assembleBook(book(), binder(), docs, { formatId: 'ebook' });
    expect(plain.sections.map((s) => s.id)).not.toContain('publisher-page');
    // A sample already ends with a page that says where the book is found.
    expect(last(book(), 'ebook', { sampleChapters: 1, sampleEnding: 'The end of the sample.' }).id).not.toBe('publisher-page');
    expect(last(book({ imprint: 'Harbour Press' }), 'ebook').id).toBe('about');
  });

  it('does not count as words of the story', () => {
    const withPage = assembleBook(book(), binder(), docs, { formatId: 'ebook', publisherPage: true });
    const without = assembleBook(book(), binder(), docs, { formatId: 'ebook' });
    expect(withPage.stats.words).toBe(without.stats.words);
  });
});

describe('the back cover and the listing', () => {
  it('puts the website at the foot of the back cover, unless it is switched off there', () => {
    const b = book();
    const f = b.formats[0];
    const g = coverGeometry(kdp, f, 200, {}).geometry!;
    const make = (show: boolean) => {
      const design = defaultCoverDesign();
      design.back.showWebsite = show;
      return buildCoverSpec(
        { book: b, format: f, design, geometry: g, imprint: b.imprint },
        { mode: 'rgb', guides: false, images: { front: null, wrap: null, logo: null } },
      ).spec as { back: { website: string } };
    };
    expect(make(true).back.website).toBe(HOUSE_WEBSITE);
    expect(make(false).back.website).toBe('');
  });

  it('gives the website to the trade listing (ONIX)', () => {
    const b = book();
    const xml = buildOnix({ book: b, listing: ListingSchema.parse({}), editions: [{ format: b.formats[0] }] });
    expect(xml).toContain('<WebsiteLink>https://www.borderlesspublishing.com.au</WebsiteLink>');
  });
});
