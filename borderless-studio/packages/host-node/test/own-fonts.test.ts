/**
 * Fonts of the publisher's own: reading font files, listing the fonts of the
 * computer, copying a font into a book, and building the pages and the ebook
 * with it. Also the typewriter faces that came later (X Typewriter, Veteran
 * Typewriter, Another Typewriter) and the signs such a face has no key for.
 *
 * The test fonts are made here from shipped ones: a copy of Courier Prime
 * under the name "Courier Trial", so that the app meets a font it does not
 * ship. Nothing of that is kept after the tests.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  FONT_CATALOG, TYPEWRITER_BODY, TYPEWRITER_FONTS, addFontFiles, addInstalledFont, bookFonts, bundledSpecsDir, createBook, designForTypeface, designFromTemplate,
  exportEpub, exportInterior, extractFontFace, fontInfo, fontNotes, fontStyles, inspectPdf, isFontCollection, isKnownFont, knownFonts, listInstalledFonts,
  loadBookFonts, loadFontFiles, loadSpecs, mayEmbedFont, parseTypstFonts, readFontFaces, setBookFonts, typeSigns, typedSigns, typedSignsPattern,
  type BuildContext, type Design, type EpubExport, type FontFamilyFiles, type InteriorExport,
} from '@borderless/core';
import { NodeHost } from '../src/nodeHost';

const host = new NodeHost();
const parent = path.join(os.tmpdir(), `borderless-own-fonts-${process.pid}`).replace(/\\/g, '/');
const made = `${parent}/made-fonts`;
const out = (name: string): string => `${parent}/out/${name}`;
let haveTypst = false;
let haveEpubCheck = false;
let ctx: BuildContext;
let resources = '';

const shipped = (dir: string, file: string): Uint8Array => new Uint8Array(fs.readFileSync(path.join(resources, 'fonts', dir, file)));

/** A copy of a font under another name of the same length (the names inside a font are plain text, in one or two bytes a letter). */
function renamed(data: Uint8Array, changes: [string, string][]): Uint8Array {
  const copy = new Uint8Array(data);
  for (const [from, to] of changes) {
    if (from.length !== to.length) throw new Error('names must be equally long');
    for (const wide of [false, true]) {
      const bytes = (s: string): number[] => [...s].flatMap((ch) => (wide ? [0, ch.charCodeAt(0)] : [ch.charCodeAt(0)]));
      const a = bytes(from);
      const b = bytes(to);
      for (let i = 0; i + a.length <= copy.length; i++) {
        if (a.every((v, k) => copy[i + k] === v)) copy.set(b, i);
      }
    }
  }
  return copy;
}

/** Where a table of a single font file starts. */
function tableOffset(data: Uint8Array, tag: string): number {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (let t = 0; t < dv.getUint16(4); t++) {
    const rec = 12 + 16 * t;
    if (String.fromCharCode(...data.subarray(rec, rec + 4)) === tag) return dv.getUint32(rec + 8);
  }
  throw new Error(`no ${tag} table`);
}

/** The same font with another embedding permission (OS/2 fsType). */
function withPermission(data: Uint8Array, fsType: number): Uint8Array {
  const copy = new Uint8Array(data);
  new DataView(copy.buffer).setUint16(tableOffset(copy, 'OS/2') + 8, fsType);
  return copy;
}

/** Several fonts in one collection file (.ttc), as operating systems ship many of theirs. */
function collection(fonts: Uint8Array[]): Uint8Array {
  let total = 12 + 4 * fonts.length;
  const starts = fonts.map((f) => { const s = total; total += (f.length + 3) & ~3; return s; });
  const outBytes = new Uint8Array(total);
  const dv = new DataView(outBytes.buffer);
  outBytes.set([0x74, 0x74, 0x63, 0x66]);
  dv.setUint32(4, 0x00010000);
  dv.setUint32(8, fonts.length);
  fonts.forEach((f, i) => {
    dv.setUint32(12 + 4 * i, starts[i]);
    outBytes.set(f, starts[i]);
    // Inside a collection every table is found from the start of the file.
    for (let t = 0; t < dv.getUint16(starts[i] + 4); t++) {
      const rec = starts[i] + 12 + 16 * t;
      dv.setUint32(rec + 8, dv.getUint32(rec + 8) + starts[i]);
    }
  });
  return outBytes;
}

const TRIAL: [string, string][] = [['Courier Prime', 'Courier Trial'], ['CourierPrime', 'CourierTrial']];
const LOCKED: [string, string][] = [['Courier Prime', 'Courier Shut.'], ['CourierPrime', 'CourierShut.']];

async function pageText(file: string): Promise<{ str: string; font: string }[][]> {
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise;
  const pages: { str: string; font: string }[][] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const p = await doc.getPage(n);
    const tc = await p.getTextContent();
    await p.getOperatorList();
    pages.push(tc.items.filter((i) => 'str' in i && i.str.trim() !== '').map((i) => {
      const item = i as { str: string; fontName: string };
      let font = '';
      try { font = String((p.commonObjs.get(item.fontName) as { name?: string }).name ?? ''); } catch { font = ''; }
      return { str: item.str, font: font.replace(/^[A-Z]{6}\+/, '') };
    }));
  }
  await doc.destroy();
  return pages;
}

const epubFiles = (e: EpubExport): Record<string, Uint8Array> => unzipSync(e.result.bytes);
const epubText = (e: EpubExport, re: RegExp): string => {
  const files = epubFiles(e);
  return Object.keys(files).filter((k) => re.test(k)).map((k) => strFromU8(files[k])).join('\n');
};

async function setDesign(change: (d: Design) => void, embedFonts: boolean): Promise<void> {
  const book = ctx.project.book;
  book.design = designFromTemplate('literary');
  change(book.design);
  book.formats.find((f) => f.type === 'ebook')!.ebook.embedFonts = embedFonts;
  await ctx.project.saveBook();
}

const SAID = 'The letter had come in the spring. \u201CDon\u2019t come before the first of April,\u201D she had written \u2014 it\u2019s a well-known road\u2026 and the pages 12\u201314 were *missing*, **all** of them.';
const LETTER = ':::typed\nDear Noor,\n\nThe river is higher than ever \u2014 don\u2019t come\u2026\n:::';

beforeAll(async () => {
  haveTypst = (await host.toolInfo('typst')).found;
  haveEpubCheck = (await host.toolInfo('epubcheck')).found;
  resources = (await host.paths()).resources;
  fs.mkdirSync(made, { recursive: true });
  for (const style of ['Regular', 'Italic', 'Bold', 'BoldItalic']) {
    const file = shipped('CourierPrime', `CourierPrime-${style}.ttf`);
    fs.writeFileSync(`${made}/CourierTrial-${style}.ttf`, renamed(file, TRIAL));
  }
  fs.writeFileSync(`${made}/CourierShut-Regular.ttf`, withPermission(renamed(shipped('CourierPrime', 'CourierPrime-Regular.ttf'), LOCKED), 2));
  // One collection with two families in it: Courier Trial (regular and bold) and a second family.
  fs.writeFileSync(`${made}/Trial.ttc`, collection([
    renamed(shipped('CourierPrime', 'CourierPrime-Regular.ttf'), TRIAL),
    renamed(shipped('CourierPrime', 'CourierPrime-Bold.ttf'), TRIAL),
    renamed(shipped('CourierPrime', 'CourierPrime-Regular.ttf'), [['Courier Prime', 'Courier Other'], ['CourierPrime', 'CourierOther']]),
  ]));

  const project = await createBook(host, { parentDir: parent, title: 'The Baker\u2019s Daughter', author: 'Ann Writer', genre: 'novel', trim: '5.5x8.5', paper: 'cream' });
  const body = project.binder.roots.find((r) => r.role === 'body')!;
  for (const child of [...(body.children ?? [])]) await project.removeNode(child.id);
  for (let c = 0; c < 3; c++) {
    const chapter = await project.addNode(body.id, { type: 'chapter', kind: 'chapter', title: c ? `The year ${c + 1}` : 'The Baker\u2019s \u201CDaughter\u201D', numbered: true });
    const scenes = Array.from({ length: 60 }, () => SAID).join('\n\n');
    await project.addNode(chapter.id, { type: 'doc', kind: 'scene', title: 'Scene', text: c === 0 ? `${SAID}\n\n${LETTER}\n\n${scenes}\n` : `${scenes}\n` });
  }
  project.book.formats.find((f) => f.id === 'paperback')!.platforms = ['kdp'];
  project.book.style.dashes = 'keep';
  await project.saveBook();
  ctx = { host, project, specs: await loadSpecs(host, bundledSpecsDir(resources)), resourcesDir: resources };
});

afterAll(() => {
  setBookFonts([]);
  if (!process.env.KEEP_OWN_FONTS_BOOK) fs.rmSync(parent, { recursive: true, force: true });
});

describe('reading a font file', () => {
  it('reads what a font says about itself', () => {
    const [garamond] = readFontFaces(shipped('EBGaramond', fontInfo('EB Garamond')!.files.regular));
    expect(garamond).toMatchObject({ family: 'EB Garamond', weight: 400, italic: false, fixedPitch: false });
    expect(garamond.features).toEqual(expect.arrayContaining(['smcp', 'onum']));
    expect(garamond.has(0x41)).toBe(true);
    expect(garamond.has(0x0995)).toBe(false);
    const [courier] = readFontFaces(shipped('CourierPrime', 'CourierPrime-BoldItalic.ttf'));
    expect(courier).toMatchObject({ family: 'Courier Prime', weight: 700, italic: true, fixedPitch: true });
  });

  it('measures the same heights the catalogue states for the shipped faces', () => {
    for (const f of FONT_CATALOG.filter((x) => x.kind === 'typewriter')) {
      const [face] = readFontFaces(shipped(f.dir, f.files.regular));
      expect(face.capHeightEm, f.family).toBeCloseTo(f.capHeightEm, 1);
      expect(face.fixedPitch, f.family).toBe(f.fixedPitch);
    }
  });

  it('says whether the maker allows the font inside a file', () => {
    expect(mayEmbedFont(0)).toBe(true);
    expect(mayEmbedFont(4)).toBe(true);
    expect(mayEmbedFont(8)).toBe(true);
    expect(mayEmbedFont(2)).toBe(false);
    expect(readFontFaces(new Uint8Array(fs.readFileSync(`${made}/CourierShut-Regular.ttf`)))[0].fsType).toBe(2);
  });

  it('is not fooled by a file that is no font', () => {
    expect(readFontFaces(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toEqual([]);
    expect(readFontFaces(new TextEncoder().encode('This is a text file, not a font.'.repeat(20)))).toEqual([]);
  });

  it('takes one font out of a collection as a file of its own', () => {
    const data = new Uint8Array(fs.readFileSync(`${made}/Trial.ttc`));
    expect(isFontCollection(data)).toBe(true);
    const faces = readFontFaces(data);
    expect(faces.map((f) => `${f.family} ${f.weight}`)).toEqual(['Courier Trial 400', 'Courier Trial 700', 'Courier Other 400']);
    const bold = extractFontFace(data, 1);
    expect(isFontCollection(bold)).toBe(false);
    const [again] = readFontFaces(bold);
    expect(again).toMatchObject({ family: 'Courier Trial', weight: 700, fixedPitch: true });
    // The same letters as the font it was made from.
    const original = readFontFaces(shipped('CourierPrime', 'CourierPrime-Bold.ttf'))[0];
    for (const cp of [0x41, 0x7a, 0xe9, 0x2019, 0x2014]) expect(again.has(cp)).toBe(original.has(cp));
  });
});

describe('the list of fonts Typst prints', () => {
  const LISTING = [
    'Courier Trial',
    '  \u251C /fonts/CourierTrial-Bold.ttf',
    '  \u2502   Style: Normal, Weight: 700, Stretch: 100%',
    '  \u251C /fonts/CourierTrial-Italic.ttf',
    '  \u2502   Style: Italic, Weight: 400, Stretch: 100%',
    '  \u2514 /fonts/CourierTrial-Regular.ttf',
    '      Style: Normal, Weight: 400, Stretch: 100%',
    'DejaVu Sans Mono',
    '  \u251C (Embedded)',
    '  \u2502   Style: Normal, Weight: 400, Stretch: 100%',
    '  \u2514 C:\\Windows\\Fonts\\DejaVuSansMono-Bold.ttf',
    '      Style: Oblique, Weight: 700, Stretch: 87.5%',
    'New Computer Modern',
    '  \u2514 (Embedded)',
    '      Style: Normal, Weight: 400, Stretch: 100%',
  ].join('\n');

  it('is read into families, styles and files', () => {
    const fonts = parseTypstFonts(LISTING);
    expect(fonts.map((f) => f.family)).toEqual(['Courier Trial', 'DejaVu Sans Mono']);
    expect(fonts[0].variants).toEqual([
      { path: '/fonts/CourierTrial-Bold.ttf', style: 'normal', weight: 700, stretch: 100 },
      { path: '/fonts/CourierTrial-Italic.ttf', style: 'italic', weight: 400, stretch: 100 },
      { path: '/fonts/CourierTrial-Regular.ttf', style: 'normal', weight: 400, stretch: 100 },
    ]);
    // Fonts built into Typst have no file and are left out; Windows paths are written with forward slashes.
    expect(fonts[1].variants).toEqual([{ path: 'C:/Windows/Fonts/DejaVuSansMono-Bold.ttf', style: 'italic', weight: 700, stretch: 87.5 }]);
  });

  it('lists the fonts of this computer without the ones the app ships', async () => {
    if (!haveTypst) return expect.soft(haveTypst, 'Typst is not installed: run "npm run fetch-tools"').toBe(true);
    const installed = await listInstalledFonts(host);
    const names = installed.map((f) => f.family.toLowerCase());
    for (const f of FONT_CATALOG) expect(names).not.toContain(f.family.toLowerCase());
    for (const f of installed) {
      expect(f.variants.length, f.family).toBeGreaterThan(0);
      expect(f.family.startsWith('.')).toBe(false);
    }
  });
});

describe('the typewriter faces that came later', () => {
  it('are offered with Courier Prime and Special Elite', () => {
    expect(TYPEWRITER_FONTS).toEqual(['Courier Prime', 'Special Elite', 'X Typewriter', 'Veteran Typewriter', 'Another Typewriter']);
    for (const name of TYPEWRITER_FONTS) expect(TYPEWRITER_BODY[name], name).toBeDefined();
  });

  it('ship their files with the note of their maker', () => {
    for (const [dir, licence, words] of [
      ['XTypewriter', 'OFL.txt', /SIL OPEN FONT LICENSE Version 1\.1/i],
      ['VeteranTypewriter', 'LICENSE.txt', /free to use/i],
      ['AnotherTypewriter', 'LICENSE.txt', /Johan Holmdahl/],
    ] as const) {
      expect(fs.readFileSync(path.join(resources, 'fonts', dir, licence), 'utf8'), dir).toMatch(words);
    }
    for (const f of FONT_CATALOG.filter((x) => TYPEWRITER_FONTS.includes(x.family))) {
      for (const file of Object.values(f.files)) expect(fs.existsSync(path.join(resources, 'fonts', f.dir, file!)), `${f.dir}/${file}`).toBe(true);
    }
  });

  it('state the signs each face really lacks', () => {
    for (const f of FONT_CATALOG.filter((x) => x.kind === 'typewriter')) {
      const [face] = readFontFaces(shipped(f.dir, f.files.regular));
      for (const ch of f.lacks ?? '') expect(face.has(ch.codePointAt(0)!), `${f.family} lacks ${ch}`).toBe(false);
      // What is typed instead is something the face can print.
      for (const typed of Object.values(typedSigns(f.family))) for (const ch of typed) expect(face.has(ch.codePointAt(0)!), `${f.family} types ${typed}`).toBe(true);
    }
  });

  it('get the settings of a typewriter face', () => {
    const { design } = designForTypeface({ ...designFromTemplate('literary'), bodyFont: 'X Typewriter' });
    expect(design).toMatchObject({ fontSizePt: 10, lineHeight: 1.4, justify: false, hyphenate: false });
    expect(designForTypeface({ ...designFromTemplate('literary'), bodyFont: 'Another Typewriter' }).design).toMatchObject({ fontSizePt: 10, lineHeight: 1.45 });
  });
});

describe('signs a typewriter face has no key for', () => {
  it('are typed as a typist would', () => {
    const another = typedSigns('Another Typewriter');
    expect(typeSigns('\u201CDon\u2019t,\u201D she said \u2014 well-known\u2026', another)).toBe('"Don\'t," she said \u2013 well\u2013known...');
    const veteran = typedSigns('Veteran Typewriter');
    expect(typeSigns('\u201CDon\u2019t,\u201D she said \u2014 pages 12\u201314\u2026', veteran)).toBe('\u201CDon\u2019t,\u201D she said -- pages 12-14...');
  });

  it('leave every other face alone', () => {
    for (const name of ['Courier Prime', 'Special Elite', 'X Typewriter', 'EB Garamond', 'Source Sans 3', 'No Such Font']) expect(typedSigns(name), name).toEqual({});
    const text = 'It\u2019s \u201Cfine\u201D \u2014 really\u2026';
    expect(typeSigns(text, {})).toBe(text);
    expect(typedSignsPattern(['EB Garamond', 'Courier Prime'])).toBe('');
  });

  it('are named to the page builder only for the faces in use', () => {
    const pattern = typedSignsPattern(['EB Garamond', 'Veteran Typewriter']);
    expect([...pattern].sort()).toEqual(['\u2010', '\u2011', '\u2013', '\u2014', '\u2026']);
    // The hyphen is written so that it cannot be read as "from ... to" inside the pattern.
    expect(typedSignsPattern(['Another Typewriter'])).toContain('\\-');
    expect(fontStyles(['Another Typewriter'])['another typewriter'].swaps).toMatchObject({ '\u2019': "'", '\u201C': '"' });
    expect(fontStyles(['EB Garamond'])['eb garamond'].swaps).toBeUndefined();
  });
});

describe('a font copied into a book', () => {
  it('is read from the book\u2019s fonts folder with its styles', async () => {
    if (!haveTypst) return expect.soft(haveTypst, 'Typst is not installed: run "npm run fetch-tools"').toBe(true);
    const added = await addFontFiles(host, ctx.project, ['Regular', 'Italic', 'Bold', 'BoldItalic'].map((s) => `${made}/CourierTrial-${s}.ttf`));
    expect(added.fonts.map((f) => f.family)).toEqual(['Courier Trial']);
    expect(added.notes).toEqual([]);
    const info = fontInfo('Courier Trial')!;
    expect(info).toMatchObject({ origin: 'book', kind: 'typewriter', fixedPitch: true, hasItalic: true, hasBold: true, mayEmbed: true, smcp: false });
    expect(info.files).toEqual({ regular: 'CourierTrial-Regular.ttf', italic: 'CourierTrial-Italic.ttf', bold: 'CourierTrial-Bold.ttf', boldItalic: 'CourierTrial-BoldItalic.ttf' });
    expect(info.scripts).toEqual(expect.arrayContaining(['latin']));
    expect(isKnownFont('courier trial')).toBe(true);
    expect(knownFonts().map((f) => f.family)).toContain('Courier Trial');
    expect(fs.readdirSync(ctx.project.path('fonts')).sort()).toEqual(['CourierTrial-Bold.ttf', 'CourierTrial-BoldItalic.ttf', 'CourierTrial-Italic.ttf', 'CourierTrial-Regular.ttf']);
  });

  it('is forgotten when its files are taken away, and found again when they are back', async () => {
    if (!haveTypst) return;
    const dir = ctx.project.path('fonts');
    const away = `${parent}/away`;
    fs.renameSync(dir, away);
    expect((await loadBookFonts(host, ctx.project)).map((f) => f.family)).toEqual([]);
    expect(isKnownFont('Courier Trial')).toBe(false);
    fs.renameSync(away, dir);
    expect((await loadBookFonts(host, ctx.project)).map((f) => f.family)).toEqual(['Courier Trial']);
  });

  it('never takes the place of a font the app ships', async () => {
    if (!haveTypst) return;
    fs.copyFileSync(path.join(resources, 'fonts', 'SpecialElite', 'SpecialElite-Regular.ttf'), ctx.project.path('fonts', 'SpecialElite-Regular.ttf'));
    await loadBookFonts(host, ctx.project);
    expect(bookFonts().map((f) => f.family)).toEqual(['Courier Trial']);
    expect(fontInfo('Special Elite')!.origin).not.toBe('book');
    fs.rmSync(ctx.project.path('fonts', 'SpecialElite-Regular.ttf'));
    await loadBookFonts(host, ctx.project);
  });

  it('sets the pages and the ebook', async () => {
    if (!haveTypst) return;
    await setDesign((d) => { d.bodyFont = 'Courier Trial'; }, true);
    const pdf: InteriorExport = await exportInterior(ctx, { formatId: 'paperback', platform: 'kdp', outFile: out('trial.pdf') });
    expect(pdf.warnings.filter((w) => w.severity === 'fail')).toEqual([]);
    expect(pdf.ok).toBe(true);
    // A typewriter face from the computer gets the typewriter settings too.
    expect(pdf.assembled.design).toMatchObject({ bodyFont: 'Courier Trial', justify: false, hyphenate: false });
    const report = await inspectPdf(new Uint8Array(fs.readFileSync(pdf.pdfPath)));
    const names = report.fonts.map((f) => f.name.replace(/^[A-Z]{6}\+/, ''));
    expect(names).toEqual(expect.arrayContaining(['CourierTrial-Regular', 'CourierTrial-Italic', 'CourierTrial-Bold']));
    expect(report.fonts.every((f) => f.embedded)).toBe(true);
    const epub = await exportEpub(ctx, { formatId: 'ebook', outFile: out('trial.epub') });
    const fonts = Object.keys(epubFiles(epub)).filter((k) => /fonts\//.test(k)).map((k) => k.split('/').pop()).sort();
    // The four styles of the body face, and the regular of the face the typed letter is in.
    expect(fonts).toEqual(['CourierPrime-Regular.ttf', 'CourierTrial-Bold.ttf', 'CourierTrial-BoldItalic.ttf', 'CourierTrial-Italic.ttf', 'CourierTrial-Regular.ttf']);
    expect(epubText(epub, /\.css$/)).toMatch(/font-family: "Courier Trial", monospace/);
    if (haveEpubCheck) expect(epub.check.issues).toEqual([]);
    if (haveEpubCheck) expect(epub.check.passed).toBe(true);
  });

  it('gives the editor and the ebook its four styles as single files', async () => {
    if (!haveTypst) return;
    const files = await loadFontFiles(host, resources, fontInfo('Courier Trial')!);
    expect(files.map((f) => `${f.fileName} ${f.style} ${f.weight}`)).toEqual([
      'CourierTrial-Regular.ttf normal 400', 'CourierTrial-Italic.ttf italic 400', 'CourierTrial-Bold.ttf normal 700', 'CourierTrial-BoldItalic.ttf italic 700',
    ]);
    // A shipped font is read the same way.
    expect((await loadFontFiles(host, resources, fontInfo('Special Elite')!)).map((f) => f.fileName)).toEqual(['SpecialElite-Regular.ttf']);
  });

  it('says so when a design names a font that is nowhere to be found', async () => {
    if (!haveTypst) return;
    await setDesign((d) => { d.headingFont = 'Nowhere Sans'; }, false);
    const pdf = await exportInterior(ctx, { formatId: 'paperback', platform: 'kdp', outFile: out('nowhere.pdf') });
    expect(pdf.warnings.map((w) => w.message).join('\n')).toMatch(/The font nowhere sans could not be found, so another font stands in its place/i);
  });
});

describe('a family taken from the fonts of the computer', () => {
  const family = (): FontFamilyFiles => ({
    family: 'Courier Trial',
    variants: [
      { path: `${made}/Trial.ttc`, style: 'normal', weight: 400, stretch: 100 },
      { path: `${made}/Trial.ttc`, style: 'normal', weight: 700, stretch: 100 },
    ],
  });
  const other = (): FontFamilyFiles => ({ family: 'Courier Other', variants: [{ path: `${made}/Trial.ttc`, style: 'normal', weight: 400, stretch: 100 }] });

  it('comes out of a collection as files of its own, without the other families in it', async () => {
    if (!haveTypst) return;
    fs.rmSync(ctx.project.path('fonts'), { recursive: true, force: true });
    const added = await addInstalledFont(host, ctx.project, family(), [family(), other()]);
    expect(added.fonts.map((f) => f.family)).toEqual(['Courier Trial']);
    expect(fs.readdirSync(ctx.project.path('fonts')).sort()).toEqual(['CourierTrial-Bold.ttf', 'CourierTrial-Regular.ttf']);
    expect(fontInfo('Courier Trial')).toMatchObject({ hasItalic: false, hasBold: true, files: { regular: 'CourierTrial-Regular.ttf', bold: 'CourierTrial-Bold.ttf' } });
    // A typewriter face without an italic underlines, and the owner is told.
    expect(added.notes.join(' ')).toMatch(/no italic, so words in italics are underlined/);
    expect(isKnownFont('Courier Other')).toBe(false);
  });

  it('copies the styles a book uses and leaves the other weights and widths on the computer', async () => {
    if (!haveTypst) return;
    fs.rmSync(ctx.project.path('fonts'), { recursive: true, force: true });
    const file = (style: string): string => `${made}/CourierTrial-${style}.ttf`;
    const wide: FontFamilyFiles = {
      family: 'Courier Trial',
      variants: [
        { path: file('Regular'), style: 'normal', weight: 400, stretch: 100 },
        { path: file('Italic'), style: 'italic', weight: 400, stretch: 100 },
        { path: file('Bold'), style: 'normal', weight: 700, stretch: 100 },
        // A condensed cut and a very heavy one, as large families have: not what a book is set in.
        { path: `${made}/CourierShut-Regular.ttf`, style: 'normal', weight: 400, stretch: 75 },
        { path: file('BoldItalic'), style: 'italic', weight: 900, stretch: 100 },
      ],
    };
    await addInstalledFont(host, ctx.project, wide);
    expect(fs.readdirSync(ctx.project.path('fonts')).sort()).toEqual(['CourierTrial-Bold.ttf', 'CourierTrial-BoldItalic.ttf', 'CourierTrial-Italic.ttf', 'CourierTrial-Regular.ttf']);
  });
});

describe('a font its maker does not allow inside files', () => {
  it('is named, and left out of the ebook', async () => {
    if (!haveTypst) return;
    fs.rmSync(ctx.project.path('fonts'), { recursive: true, force: true });
    const added = await addFontFiles(host, ctx.project, [`${made}/CourierShut-Regular.ttf`]);
    expect(added.fonts.map((f) => f.family)).toEqual(['Courier Shut.']);
    expect(added.fonts[0].mayEmbed).toBe(false);
    expect(added.notes.join(' ')).toMatch(/has marked it "no embedding"/);
    expect(fontNotes(fontInfo('Courier Shut.')!).length).toBeGreaterThan(0);
    await setDesign((d) => { d.bodyFont = 'Courier Shut.'; }, true);
    const epub = await exportEpub(ctx, { formatId: 'ebook', outFile: out('shut.epub'), skipCheck: true });
    // Only the face of the typed letter is inside the ebook; the body face is not.
    expect(Object.keys(epubFiles(epub)).filter((k) => /fonts\//.test(k))).toEqual(['OEBPS/fonts/CourierPrime-Regular.ttf']);
    expect(epubText(epub, /\.css$/)).not.toMatch(/Courier Shut/);
    expect(epub.warnings.find((w) => w.code === 'font-no-embedding')?.message).toMatch(/is not put inside the ebook/);
    // A print file always carries its fonts, so the owner is told there too.
    const pdf = await exportInterior(ctx, { formatId: 'paperback', platform: 'kdp', outFile: out('shut.pdf') });
    expect(pdf.warnings.find((w) => w.code === 'font-no-embedding')).toMatchObject({ severity: 'warn' });
    expect(pdf.warnings.find((w) => w.code === 'font-no-embedding')!.message).toMatch(/Check the licence of Courier Shut\. before you publish/);
  });
});

describe('a book set in a typewriter face without curly marks', () => {
  let pdf: InteriorExport;
  let pages: { str: string; font: string }[][];

  beforeAll(async () => {
    if (!haveTypst) return;
    await setDesign((d) => { d.bodyFont = 'Another Typewriter'; d.headingFont = 'EB Garamond'; d.typedFont = 'Veteran Typewriter'; }, true);
    pdf = await exportInterior(ctx, { formatId: 'paperback', platform: 'kdp', outFile: out('another.pdf') });
    pages = await pageText(pdf.pdfPath);
  });

  it('types straight marks in the text and keeps the real ones in a heading set in a book face', () => {
    if (!haveTypst) return;
    expect(pdf.ok).toBe(true);
    const all = pages.flat();
    const typed = all.filter((i) => /AnotherTypewriter/.test(i.font)).map((i) => i.str).join(' ');
    expect(typed).toMatch(/"Don't come before the first of April,"/);
    expect(typed).toMatch(/well\u2013known road\.\.\./);
    expect(typed).not.toMatch(/[\u2018\u2019\u201C\u201D\u2014\u2026]/);
    const heading = all.filter((i) => /EBGaramond/.test(i.font)).map((i) => i.str).join(' ');
    expect(heading).toMatch(/The Baker\u2019s \u201CDaughter\u201D/);
    // No sign is borrowed from Courier Prime any more.
    expect(all.filter((i) => /CourierPrime/.test(i.font)).map((i) => i.str).join('')).not.toMatch(/[\u2018\u2019\u201C\u201D\u2014\u2026]/);
  });

  it('lets the face of a typed passage decide inside the passage', () => {
    if (!haveTypst) return;
    const letter = pages.flat().filter((i) => /VeteranTypewriter/.test(i.font)).map((i) => i.str).join(' ');
    // Veteran Typewriter has the curly apostrophe but no long dash and no three dots.
    expect(letter).toMatch(/higher than ever -- don\u2019t come\.\.\./);
  });

  it('does the same in the ebook when the face is inside it, and nothing when it is not', async () => {
    if (!haveTypst) return;
    const epub = await exportEpub(ctx, { formatId: 'ebook', outFile: out('another.epub') });
    const text = epubText(epub, /text\/.*\.xhtml$/);
    expect(text).toMatch(/&quot;Don't come|"Don't come/);
    expect(text).toMatch(/higher than ever -- don\u2019t come\.\.\./);
    if (haveEpubCheck) expect(epub.check.passed).toBe(true);
    await setDesign((d) => { d.bodyFont = 'Another Typewriter'; d.typedFont = 'Veteran Typewriter'; }, false);
    const plain = epubText(await exportEpub(ctx, { formatId: 'ebook', outFile: out('another-plain.epub'), skipCheck: true }), /text\/.*\.xhtml$/);
    expect(plain).toMatch(/\u201CDon\u2019t come before the first of April,\u201D/);
    expect(plain).toMatch(/higher than ever \u2014 don\u2019t come\u2026/);
  });

  it('changes nothing in a book whose faces have every sign', async () => {
    if (!haveTypst) return;
    await setDesign(() => {}, false);
    const garamond = await exportInterior(ctx, { formatId: 'paperback', platform: 'kdp', outFile: out('garamond.pdf') });
    const text = (await pageText(garamond.pdfPath)).flat().map((i) => i.str).join(' ');
    expect(text).toMatch(/\u201CDon\u2019t come before the first of April,\u201D/);
    expect(text).toMatch(/don\u2019t come\u2026/);
  });
});
