/**
 * The words and rules of the Export screen's checks: one plain message for
 * each ISBN situation, languages named in words with the platform that takes
 * them, no repeated remarks, the ebook cover made from a small picture, the
 * earlier files that a new build moves out of the way, and the Word
 * manuscript numbered from its first page of text.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import {
  BinderSchema, BookSchema, assembleBook, bookChecks, buildDocx, changedSince, ebookCoverEnlargement, ebookCoverSourceProblem, ebookPictureNote, exportNameTail,
  fingerprint, parsePlatformSpec, parseTypstLog, remarkCheck, retireOlderExports, stampFor, summarise, verdictText, withoutRepeats,
  type Book, type Check, type DirEntry, type Host,
} from '../src/index';

const specsDir = path.resolve(__dirname, '..', '..', '..', 'specs');
const spec = (name: string) => parsePlatformSpec(fs.readFileSync(path.join(specsDir, `${name}.json`), 'utf8')).value!;
const kdp = spec('kdp');
const ingram = spec('ingramspark');
const d2d = spec('draft2digital');

function book(overrides: Record<string, unknown> = {}): Book {
  return BookSchema.parse({
    id: 'bk_test', title: 'A Test Book', contributors: [{ name: 'A. Writer', role: 'author' }], language: 'en-AU',
    formats: [
      { id: 'paperback', type: 'paperback', label: 'Paperback', trim: '5.5x8.5', platforms: ['kdp', 'ingramspark'] },
      { id: 'ebook', type: 'ebook', label: 'Ebook', platforms: ['kdp', 'draft2digital'] },
    ],
    ...overrides,
  });
}
const isbnCheck = (checks: Check[]) => checks.find((c) => c.id === 'isbn')!;

describe('a format without an ISBN', () => {
  const b = book();
  it('a Kindle ebook needs none: information only, nothing to do', () => {
    const c = isbnCheck(bookChecks(kdp, b, b.formats[1], null));
    expect(c.status).toBe('info');
    expect(c.detail).toBe('No ISBN. A Kindle ebook does not need one. Nothing to do.');
    expect(c.fix).toBeUndefined();
  });
  it('a KDP paperback can take the free KDP ISBN, which works only at Amazon', () => {
    const c = isbnCheck(bookChecks(kdp, b, b.formats[0], null));
    expect(c.status).toBe('warn');
    expect(c.detail).toMatch(/free one from KDP .*works only at Amazon/);
    expect(c.fix).toBe('To use your own, choose one of your ISBNs under Publish, ISBNs. In Australia ISBNs are bought from Thorpe-Bowker (MyIdentifiers).');
  });
  it('a mistyped ISBN is named with the digit that is wrong, in two sentences', () => {
    const typed = book();
    typed.formats[0].isbn = '9781234567890';
    const c = isbnCheck(bookChecks(kdp, typed, typed.formats[0], null));
    expect(c.status).toBe('fail');
    expect(c.detail).toBe('The ISBN "9781234567890" is not valid. The check digit is wrong (the last digit should be 7). One of the digits was probably mistyped.');
  });
  it('IngramSpark needs your own, bought in Australia from Thorpe-Bowker', () => {
    const c = isbnCheck(bookChecks(ingram, b, b.formats[0], null));
    expect(c.status).toBe('fail');
    expect(c.detail).toBe('No ISBN. IngramSpark needs your own ISBN before you can upload.');
    expect(c.fix).toMatch(/Publish, ISBNs/);
    expect(c.fix).toMatch(/Thorpe-Bowker/);
  });
});

describe('a language a platform does not take', () => {
  it('is named in words, and the platform that takes it is named in what to do', () => {
    const b = book({ language: 'bn-BD' });
    const c = bookChecks(kdp, b, b.formats[0], null, { otherPlatforms: [ingram, d2d] }).find((x) => x.id === 'language')!;
    expect(c.status).toBe('fail');
    expect(c.detail).toMatch(/^Amazon KDP does not accept paperbacks in Bangla\./);
    expect(c.detail).not.toMatch(/"bn"/);
    expect(c.fix).toBe('Untick Amazon KDP for this format under Book, Formats, and sell it through IngramSpark.');
  });
  it('passes with the language in words', () => {
    const b = book({ language: 'bn-BD' });
    const c = bookChecks(ingram, b, b.formats[0], null).find((x) => x.id === 'language')!;
    expect(c.status).toBe('pass');
    expect(c.detail).toBe('IngramSpark accepts paperbacks in Bangla.');
  });
});

describe('remarks made while building', () => {
  it('have a title that says what they are about, never "Reported while building"', () => {
    const c = remarkCheck({ severity: 'fail', code: 'page-count', message: 'Amazon KDP needs at least 24 pages.' }, 'book');
    expect(c.title).toBe('Page count');
    expect(remarkCheck({ severity: 'warn', code: 'something-new', message: 'x' }, 'book').title).toBe('The file');
    expect(remarkCheck({ severity: 'warn', code: 'something-new', message: 'x' }, 'book', { supplied: true }).title).toBe('Your own PDF');
  });
  it('are left out when a named check says the same', () => {
    const checks: Check[] = [
      { id: 'page-count', group: 'pages', title: 'Page count', status: 'fail', detail: '12 pages; at least 24 are needed.', fix: 'Add pages.' },
      remarkCheck({ severity: 'fail', code: 'page-count', message: 'Amazon KDP needs at least 24 pages.' }, 'book'),
      remarkCheck({ severity: 'warn', code: 'dashes', message: 'Long dashes.' }, 'book'),
    ];
    expect(withoutRepeats(checks).map((c) => c.id)).toEqual(['page-count', 'build-dashes']);
    // The report counts one problem, not two.
    expect(summarise('t', 'interior', 'kdp', 'paperback', checks).counts.fail).toBe(1);
  });
  it('name a file the typesetting could not find as the book names it, without the build folder', () => {
    const [w] = parseTypstLog('error: file not found (searched at /Users/sam/Books/Salt Road/.borderless/build/paperback-kdp/images/horizon.png)\n');
    expect(w).toMatchObject({ severity: 'fail', code: 'typst', message: 'Typesetting stopped because a file the book uses is missing: images/horizon.png.' });
    expect(parseTypstLog('error: file not found (searched at C:\\Books\\Salt\\.borderless\\build\\ebook-kdp\\images\\map.png)\n')[0].message).toBe('Typesetting stopped because a file the book uses is missing: images/map.png.');
  });
  it('the verdict is one plain sentence', () => {
    expect(verdictText({ ready: false, counts: { fail: 2, warn: 1, pass: 30, info: 0 } })).toBe('Not ready: 2 problems to fix before you upload.');
    expect(verdictText({ ready: true, counts: { fail: 0, warn: 1, pass: 30, info: 0 } })).toBe('You can upload this file. 1 optional thing to look at.');
    expect(verdictText({ ready: true, counts: { fail: 0, warn: 0, pass: 30, info: 2 } })).toBe('Ready to upload: all 30 checks passed.');
  });
});

describe('an ebook cover made from a small picture', () => {
  const cover = { coverWidthPx: 1600, coverHeightPx: 2560 };
  it('a picture as large as the cover is fine', () => {
    expect(ebookCoverSourceProblem({ name: 'front.jpg', widthPx: 1600, heightPx: 2560, ...cover, mode: 'full' })).toBeNull();
    expect(ebookCoverSourceProblem({ name: 'front.jpg', widthPx: 1500, heightPx: 2400, ...cover, mode: 'full' })).toBeNull();
  });
  it('an enlarged picture is named with its size, how much it was enlarged and the size to use', () => {
    const p = ebookCoverSourceProblem({ name: 'front.jpg', widthPx: 800, heightPx: 1280, ...cover, mode: 'full' })!;
    expect(p.detail).toBe('The front picture "front.jpg" is 800 x 1280 pixels. To fill the 1600 x 2560 pixel ebook cover it was enlarged 2 times, so it will look blurred on the shop page.');
    expect(p.fix).toBe('Use a larger original picture: at least 1,600 x 2,560 pixels. Choose it as the front picture on the Cover screen, then build the ebook again.');
    const soft = ebookCoverSourceProblem({ name: 'f.png', widthPx: 1200, heightPx: 1920, ...cover, mode: 'full' })!;
    expect(soft.detail).toMatch(/enlarged by 33 %, so it will look soft/);
  });
  it('asks for the same size of picture as the Cover screen, in the picture\'s own proportions', () => {
    const p = ebookCoverSourceProblem({ name: 'square.jpg', widthPx: 1000, heightPx: 1000, ...cover, mode: 'full' })!;
    const screen = ebookPictureNote('square.jpg', { widthPx: 1000, heightPx: 1000 }, { widthPx: 1600, heightPx: 2560 }).text;
    expect(p.fix).toMatch(/at least 2,560 x 2,560 pixels\./);
    expect(screen).toMatch(/at least 2,560 x 2,560 pixels\.$/);
  });
  it('a picture in the upper part of the front needs only that part of the height', () => {
    const s = { name: 'top.jpg', widthPx: 1600, heightPx: 1408, ...cover, mode: 'top' as const };
    expect(ebookCoverEnlargement(s)).toBeCloseTo(1, 5);
    expect(ebookCoverSourceProblem(s)).toBeNull();
  });
});

/** A folder tree in memory, with what retireOlderExports and the fingerprint use. */
function memoryHost(files: string[]): Host & { files: Set<string> } {
  const set = new Set(files);
  const dirs = new Set<string>();
  const entries = (dir: string): DirEntry[] => {
    const out = new Map<string, DirEntry>();
    for (const f of set) {
      if (!f.startsWith(dir + '/')) continue;
      const rest = f.slice(dir.length + 1);
      const name = rest.split('/')[0];
      const isDir = rest.includes('/');
      out.set(name, { name, isFile: !isDir, isDir, size: 1, mtimeMs: 0 });
    }
    return [...out.values()];
  };
  return {
    files: set,
    list: async (dir: string) => entries(dir),
    exists: async (p: string) => set.has(p) || dirs.has(p),
    mkdirp: async (p: string) => void dirs.add(p),
    remove: async (p: string) => void set.delete(p),
    rename: async (from: string, to: string) => {
      set.delete(from);
      set.add(to);
    },
  } as unknown as Host & { files: Set<string> };
}

describe('earlier files', () => {
  it('the part after the title is what names a file', () => {
    expect(exportNameTail('the-salt-road_paperback_kdp_interior.pdf')).toBe('_paperback_kdp_interior.pdf');
    expect(exportNameTail('manuscript.md')).toBeNull();
  });
  it('a file built under an earlier title is moved to older/<date>; other files stay', async () => {
    const dir = '/books/salt/exports';
    const host = memoryHost([
      `${dir}/old-title_paperback_kdp_interior.pdf`,
      `${dir}/old-title_paperback_kdp_preflight.txt`,
      `${dir}/old-title_paperback_ingramspark_interior.pdf`,
      `${dir}/the-salt-road_paperback_kdp_interior.pdf`,
      `${dir}/the-salt-road_paperback_kdp_sample_interior.pdf`,
      `${dir}/.build-results.json`,
    ]);
    const res = await retireOlderExports(host, [`${dir}/the-salt-road_paperback_kdp_interior.pdf`, `${dir}/the-salt-road_paperback_kdp_preflight.txt`], '2026-12-14');
    expect(res.files.sort()).toEqual(['old-title_paperback_kdp_interior.pdf', 'old-title_paperback_kdp_preflight.txt']);
    expect(res.folder).toBe(`${dir}/older/2026-12-14`);
    expect([...host.files].sort()).toEqual([
      `${dir}/.build-results.json`,
      `${dir}/old-title_paperback_ingramspark_interior.pdf`,
      `${dir}/older/2026-12-14/old-title_paperback_kdp_interior.pdf`,
      `${dir}/older/2026-12-14/old-title_paperback_kdp_preflight.txt`,
      `${dir}/the-salt-road_paperback_kdp_interior.pdf`,
      `${dir}/the-salt-road_paperback_kdp_sample_interior.pdf`,
    ]);
  });
  it('a second build under the same name moves nothing', async () => {
    const dir = '/books/salt/exports';
    const host = memoryHost([`${dir}/the-salt-road_ebook.epub`]);
    expect((await retireOlderExports(host, [`${dir}/the-salt-road_ebook.epub`])).files).toEqual([]);
  });
});

describe('whether the book changed since a file was built', () => {
  it('compares only the parts the file is made from', () => {
    const then = { text: fingerprint('chapter one'), settings: fingerprint('6x9'), cover: fingerprint('blue'), files: fingerprint('') };
    const coverOnly = { ...then, cover: fingerprint('red') };
    expect(changedSince(stampFor('interior', then), coverOnly)).toEqual([]);
    expect(changedSince(stampFor('cover', then), coverOnly)).toEqual(['cover']);
    expect(changedSince(stampFor('ebook', then), { ...then, text: fingerprint('chapter one, revised') })).toEqual(['text']);
    expect(changedSince(undefined, then)).toEqual([]);
  });
  it('the fingerprint changes with one letter', () => {
    expect(fingerprint('The ferry left her on the jetty.')).not.toBe(fingerprint('The ferry left him on the jetty.'));
  });
});

describe('the Word manuscript', () => {
  it('numbers its pages from the first page of text, as the manuscript PDF does', () => {
    const b = book();
    const binder = BinderSchema.parse({
      roots: [
        { id: 'front', type: 'group', role: 'front', title: 'Front matter', children: [] },
        { id: 'body', type: 'group', role: 'body', title: 'Body', children: [{ id: 'c1', type: 'chapter', title: 'One', file: 'manuscript/c1.md' }] },
        { id: 'back', type: 'group', role: 'back', title: 'Back matter', children: [] },
      ],
    });
    const assembled = assembleBook(b, binder, new Map([['c1', 'The ferry left her on the jetty.']]), { formatId: 'ebook' });
    const xml = strFromU8(unzipSync(buildDocx(assembled, { layout: 'manuscript', images: new Map() }).bytes)['word/document.xml']);
    const sections = xml.match(/<w:sectPr>.*?<\/w:sectPr>/g)!;
    expect(sections).toHaveLength(2);
    // The title page is a section of its own, without a header and without a page number.
    expect(sections[0]).not.toContain('headerReference');
    expect(sections[0]).toContain('<w:type w:val="nextPage"/>');
    // The text starts at page 1, with the header on every page.
    expect(sections[1]).toContain('<w:headerReference w:type="default" r:id="rId3"/>');
    expect(sections[1]).toContain('<w:pgNumType w:start="1"/>');
    expect(sections[1]).not.toContain('<w:titlePg/>');
  });
});
