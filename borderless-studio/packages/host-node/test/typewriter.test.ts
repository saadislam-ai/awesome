/**
 * Typewriter faces from start to finish: the catalogue facts of the bundled
 * faces, the design a typewriter body face brings, typed passages in a book
 * set in EB Garamond, a book set in Courier Prime and one in Special Elite
 * (print and ebook, with EPUBCheck), and the manuscript for submission.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  FONT_CATALOG, TEMPLATE_IDS, TYPEWRITER_FONTS, bundledSpecsDir, createBook, designForTypeface, designFromTemplate, designWithBodyFont,
  exportEpub, exportInterior, exportManuscriptPdf, fontStack, genericFamily, inspectPdf, loadSpecs, manuscriptShortTitle, parseMarkdown, typedScale,
  type BuildContext, type Design, type EpubExport, type InteriorExport, type ManuscriptPdfExport, type PdfReport,
} from '@borderless/core';
import { NodeHost } from '../src/nodeHost';

const host = new NodeHost();
const parent = path.join(os.tmpdir(), `borderless-typewriter-${process.pid}`).replace(/\\/g, '/');
const out = (name: string): string => `${parent}/out/${name}`;
let haveTypst = false;
let haveEpubCheck = false;
let ctx: BuildContext;
let resources = '';

const LETTER = [
  'The letter had come in the spring.',
  '',
  ':::typed',
  'Khulna, 14 March',
  '',
  'Dear Noor,',
  '',
  'The river is higher than it has been in *eleven years*. Do not come before the **first of April**.',
  '',
  'With love, and in haste,',
  'F.',
  ':::',
  '',
  'She read it twice.',
].join('\n');

/** Text lines of a PDF page: the words and the baseline (points from the bottom) and whether the font is a fixed width one. */
async function pageLines(file: string, page: number): Promise<{ str: string; y: number; mono: boolean }[]> {
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise;
  const p = await doc.getPage(page);
  const tc = await p.getTextContent();
  const lines = tc.items
    .filter((i) => 'str' in i && i.str.trim() !== '')
    .map((i) => {
      const item = i as { str: string; transform: number[]; fontName: string };
      return { str: item.str, y: Math.round(item.transform[5] * 100) / 100, mono: tc.styles[item.fontName]?.fontFamily === 'monospace' };
    });
  await doc.destroy();
  return lines;
}

async function pageCountOf(file: string): Promise<number> {
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise;
  const n = doc.numPages;
  await doc.destroy();
  return n;
}

/** The first page whose text contains `needle`. */
async function findPage(file: string, needle: string): Promise<number> {
  const n = await pageCountOf(file);
  for (let p = 1; p <= n; p++) if ((await pageLines(file, p)).some((l) => l.str.includes(needle))) return p;
  return 0;
}

const fontNames = (r: PdfReport): string[] => r.fonts.map((f) => f.name.replace(/^[A-Z]{6}\+/, ''));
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

beforeAll(async () => {
  haveTypst = (await host.toolInfo('typst')).found;
  haveEpubCheck = (await host.toolInfo('epubcheck')).found;
  resources = (await host.paths()).resources;
  const project = await createBook(host, { parentDir: parent, title: 'The Lighthouse Year', author: 'Ann Writer', genre: 'novel', trim: '5.5x8.5', paper: 'cream' });
  const body = project.binder.roots.find((r) => r.role === 'body')!;
  for (const child of [...(body.children ?? [])]) await project.removeNode(child.id);
  const para = 'The keeper climbed the stairs at dusk and lit the lamp, as she had every evening since the spring, and the beam went out over the water.';
  for (let c = 0; c < 3; c++) {
    const chapter = await project.addNode(body.id, { type: 'chapter', kind: 'chapter', title: `The year ${c + 1}`, numbered: true });
    const scenes = Array.from({ length: 30 }, () => para).join('\n\n');
    const text = c === 1 ? `${scenes}\n\n${LETTER}\n\n***\n\n${scenes}\n` : `${scenes}\n\n***\n\n${scenes}\n`;
    await project.addNode(chapter.id, { type: 'doc', kind: 'scene', title: 'Scene', text });
  }
  // The dedication and the back matter have text, so they are printed (a page with nothing written on it is left out).
  for (const root of project.binder.roots.filter((r) => r.role !== 'body')) {
    for (const n of root.children ?? []) if (n.file && !n.generated) await project.writeDoc(n.id, n.kind === 'dedication' ? 'For the keepers of the light.' : 'With thanks to the keepers of the light.');
  }
  const paperback = project.book.formats.find((f) => f.id === 'paperback')!;
  paperback.platforms = ['kdp'];
  await project.saveBook();
  ctx = { host, project, specs: await loadSpecs(host, bundledSpecsDir(resources)), resourcesDir: resources };
});

afterAll(() => {
  if (!process.env.KEEP_TYPEWRITER_BOOK) fs.rmSync(parent, { recursive: true, force: true });
});

describe('the typewriter faces in the catalogue', () => {
  it('lists Courier Prime and Special Elite first among the typewriter faces', () => {
    expect(TYPEWRITER_FONTS.slice(0, 2)).toEqual(['Courier Prime', 'Special Elite']);
    expect(FONT_CATALOG.filter((f) => f.kind === 'typewriter').map((f) => f.family)).toEqual(TYPEWRITER_FONTS);
  });

  it('ships every file and licence it names', () => {
    for (const f of FONT_CATALOG) {
      for (const file of Object.values(f.files)) expect(fs.existsSync(path.join(resources, 'fonts', f.dir, file!)), `${f.dir}/${file}`).toBe(true);
    }
    expect(fs.existsSync(path.join(resources, 'fonts', 'CourierPrime', 'OFL.txt'))).toBe(true);
    expect(fs.existsSync(path.join(resources, 'fonts', 'SpecialElite', 'LICENSE.txt'))).toBe(true);
    expect(fs.readFileSync(path.join(resources, 'fonts', 'SpecialElite', 'LICENSE.txt'), 'utf8')).toMatch(/Apache License\s+Version 2\.0/);
    expect(fs.readFileSync(path.join(resources, 'fonts', 'CourierPrime', 'OFL.txt'), 'utf8')).toMatch(/SIL OPEN FONT LICENSE Version 1\.1/i);
  });

  it('states the styles each face really has', () => {
    const courier = FONT_CATALOG.find((f) => f.family === 'Courier Prime')!;
    const elite = FONT_CATALOG.find((f) => f.family === 'Special Elite')!;
    expect(courier).toMatchObject({ kind: 'typewriter', fixedPitch: true, hasItalic: true, hasBold: true, smcp: false, onum: false, license: 'SIL OFL 1.1' });
    expect(Object.keys(courier.files).sort()).toEqual(['bold', 'boldItalic', 'italic', 'regular']);
    expect(elite).toMatchObject({ kind: 'typewriter', fixedPitch: false, hasItalic: false, hasBold: false, smcp: false, onum: false, license: 'Apache License 2.0' });
    expect(Object.keys(elite.files)).toEqual(['regular']);
    // Every face states whether it has italic and bold in step with its files.
    for (const f of FONT_CATALOG) {
      expect(Boolean(f.files.italic), f.family).toBe(f.hasItalic);
      expect(Boolean(f.files.bold), f.family).toBe(f.hasBold);
    }
  });

  it('falls back to other fixed width faces', () => {
    expect(fontStack('Special Elite').slice(0, 3)).toEqual(['Special Elite', 'Courier Prime', 'DejaVu Sans Mono']);
    expect(genericFamily('Courier Prime')).toBe('monospace');
    expect(genericFamily('EB Garamond')).toBe('serif');
  });
});

describe('the design a typewriter face brings', () => {
  it('sets Courier Prime at 10 pt, ragged right, without hyphens or drop capital', () => {
    const literary = designFromTemplate('literary');
    const { design, notes } = designForTypeface({ ...literary, bodyFont: 'Courier Prime' }, 'en-AU');
    expect(design).toMatchObject({ fontSizePt: 10, lineHeight: 1.4, justify: false, hyphenate: false });
    expect(design.chapterOpener.dropCap.enabled).toBe(false);
    expect(design.chapterOpener.leadIn).toBe('none');
    expect(notes.join(' ')).toMatch(/Courier Prime.*typewriter face/);
  });

  it('gives Special Elite 10 pt with more space between lines', () => {
    const { design } = designForTypeface({ ...designFromTemplate('classic'), bodyFont: 'Special Elite' });
    expect(design).toMatchObject({ fontSizePt: 10, lineHeight: 1.45, justify: false, hyphenate: false });
  });

  it('keeps each setting the owner changed by hand and says what it changed', () => {
    const own = { ...designFromTemplate('literary'), bodyFont: 'Courier Prime', fontSizePt: 11.5 };
    own.chapterOpener = { ...own.chapterOpener, dropCap: { ...own.chapterOpener.dropCap, enabled: true } };
    const { design, notes } = designForTypeface(own);
    expect(design).toMatchObject({ fontSizePt: 11.5, lineHeight: 1.4, justify: false, hyphenate: false });
    expect(design.chapterOpener.dropCap.enabled).toBe(true);
    expect(notes).toEqual([
      'Courier Prime is a typewriter face, so the text is set at 11.5 pt with a line height of 1.4, ragged right, without hyphens and small capital opening words. Change any of these in Design to use your own settings.',
    ]);
    // Nothing left to change: no note.
    const all = { ...design, fontSizePt: 12, lineHeight: 1.5 };
    expect(designForTypeface({ ...all, justify: true, hyphenate: true }).notes.length).toBe(1);
    expect(designForTypeface(designFromTemplate('typewriter')).notes).toEqual([]);
  });

  it('leaves a book in a script the face cannot print alone', () => {
    const d = { ...designFromTemplate('literary'), bodyFont: 'Courier Prime' };
    expect(designForTypeface(d, 'bn').design.fontSizePt).toBe(d.fontSizePt);
  });

  it('moves the Design tab settings with the face, both ways, unless they were changed by hand', () => {
    const literary = designFromTemplate('literary');
    const typed = designWithBodyFont(literary, 'Courier Prime');
    expect(typed).toMatchObject({ bodyFont: 'Courier Prime', fontSizePt: 10, lineHeight: 1.4, justify: false, hyphenate: false });
    const elite = designWithBodyFont(typed, 'Special Elite');
    expect(elite).toMatchObject({ fontSizePt: 10, lineHeight: 1.45 });
    const back = designWithBodyFont(elite, 'EB Garamond');
    expect(back).toEqual({ ...literary, bodyFont: 'EB Garamond' });
    // A size chosen by hand stays, and comes back unchanged.
    const own = designWithBodyFont({ ...literary, fontSizePt: 12 }, 'Courier Prime');
    expect(own).toMatchObject({ bodyFont: 'Courier Prime', fontSizePt: 12, lineHeight: 1.4, justify: false, hyphenate: false });
    expect(designWithBodyFont(own, 'EB Garamond')).toEqual({ ...literary, fontSizePt: 12, bodyFont: 'EB Garamond' });
    // Between two book faces nothing but the face changes.
    expect(designWithBodyFont({ ...literary, fontSizePt: 12 }, 'Crimson Pro')).toEqual({ ...literary, fontSizePt: 12, bodyFont: 'Crimson Pro' });
  });

  it('has a Typewriter template', () => {
    expect(TEMPLATE_IDS).toContain('typewriter');
    const d = designFromTemplate('typewriter');
    expect(d).toMatchObject({ bodyFont: 'Courier Prime', headingFont: 'Special Elite', typedFont: 'Courier Prime', fontSizePt: 10, lineHeight: 1.4, justify: false, hyphenate: false });
    // A template made for a typewriter face is already what the face asks for: nothing is changed at build time.
    expect(designForTypeface(d).notes).toEqual([]);
  });

  it('sizes typed passages so their small letters match the text around them', () => {
    expect(typedScale('EB Garamond', 'Courier Prime')).toBe(0.9);
    expect(typedScale('Courier Prime', 'Courier Prime')).toBe(1);
  });
});

describe('typed passages in the manuscript', () => {
  it('reads :::typed as a typed passage and keeps its lines', () => {
    const { blocks, warnings } = parseMarkdown(LETTER);
    expect(warnings).toEqual([]);
    const typed = blocks.find((b) => b.t === 'typed');
    expect(typed).toBeDefined();
    if (typed?.t !== 'typed') return;
    expect(typed.c.length).toBe(4);
    const signOff = typed.c[3];
    expect(signOff.t === 'p' && signOff.c.some((n) => n.t === 'br')).toBe(true);
  });

  it('also accepts :::typewriter', () => {
    expect(parseMarkdown(':::typewriter\nSTOP\n:::').blocks[0].t).toBe('typed');
  });
});

describe('a book set in EB Garamond with a typed letter', () => {
  let pdf: InteriorExport;
  let report: PdfReport;
  let epub: EpubExport;
  let plainEpub: EpubExport;

  beforeAll(async () => {
    if (!haveTypst) return;
    await setDesign(() => {}, true);
    pdf = await exportInterior(ctx, { formatId: 'paperback', platform: 'kdp', outFile: out('garamond.pdf') });
    report = await inspectPdf(new Uint8Array(fs.readFileSync(pdf.pdfPath)));
    epub = await exportEpub(ctx, { formatId: 'ebook', outFile: out('garamond.epub') });
    await setDesign(() => {}, false);
    plainEpub = await exportEpub(ctx, { formatId: 'ebook', outFile: out('garamond-plain.epub') });
  });

  it('prints the letter, and only the letter, in Courier Prime', async () => {
    if (!haveTypst) return expect.soft(haveTypst, 'Typst is not installed: run "npm run fetch-tools"').toBe(true);
    expect(pdf.ok).toBe(true);
    const page = await findPage(pdf.pdfPath, 'Dear Noor');
    expect(page).toBeGreaterThan(0);
    const lines = await pageLines(pdf.pdfPath, page);
    for (const l of lines) {
      const inLetter = /Khulna|Dear Noor|river is higher|eleven years|first of April|With love|^F\.$/.test(l.str.trim());
      if (inLetter) expect(l.mono, l.str).toBe(true);
    }
    expect(lines.find((l) => l.str.includes('The letter had come'))?.mono).toBe(false);
    const courier = report.fonts.filter((f) => /CourierPrime/.test(f.name));
    expect(courier.map((f) => f.name.replace(/^[A-Z]{6}\+/, '')).sort()).toEqual(['CourierPrime-Bold', 'CourierPrime-Italic', 'CourierPrime-Regular']);
    expect([...new Set(courier.flatMap((f) => f.pages))]).toEqual([page]);
    expect(fontNames(report).some((n) => n.startsWith('EBGaramond-Regular'))).toBe(true);
  });

  it('marks the letter in the ebook, embeds the styles it uses and passes EPUBCheck', () => {
    if (!haveTypst) return;
    expect(epubText(epub, /\.xhtml$/)).toMatch(/<div class="typed">[\s\S]*Dear Noor/);
    expect(epubText(epub, /\.css$/)).toMatch(/div\.typed \{[^}]*font-family: "Courier Prime"/);
    const fonts = Object.keys(epubFiles(epub)).filter((k) => /fonts\//.test(k)).map((k) => k.split('/').pop()).sort();
    expect(fonts).toEqual(expect.arrayContaining(['CourierPrime-Bold.ttf', 'CourierPrime-Italic.ttf', 'CourierPrime-Regular.ttf']));
    expect(fonts).not.toContain('CourierPrime-BoldItalic.ttf');
    if (haveEpubCheck) expect(epub.check.issues).toEqual([]);
    if (haveEpubCheck) expect(epub.check.passed).toBe(true);
  });

  it('names a typewriter face the reader has when the fonts are not embedded', () => {
    if (!haveTypst) return;
    expect(epubText(plainEpub, /\.css$/)).toMatch(/div\.typed \{[^}]*font-family: "Courier Prime", "Courier New", Courier, monospace/);
    expect(Object.keys(epubFiles(plainEpub)).filter((k) => /fonts\//.test(k))).toEqual([]);
    if (haveEpubCheck) expect(plainEpub.check.passed).toBe(true);
  });
});

describe('a book set in Courier Prime', () => {
  let pdf: InteriorExport;
  let report: PdfReport;
  let epub: EpubExport;

  beforeAll(async () => {
    if (!haveTypst) return;
    await setDesign((d) => { d.bodyFont = 'Courier Prime'; }, true);
    pdf = await exportInterior(ctx, { formatId: 'paperback', platform: 'kdp', outFile: out('courier.pdf') });
    report = await inspectPdf(new Uint8Array(fs.readFileSync(pdf.pdfPath)));
    epub = await exportEpub(ctx, { formatId: 'ebook', outFile: out('courier.epub') });
  });

  it('gets the typewriter settings and says so', () => {
    if (!haveTypst) return;
    expect(pdf.ok).toBe(true);
    expect(pdf.assembled.design).toMatchObject({ bodyFont: 'Courier Prime', fontSizePt: 10, lineHeight: 1.4, justify: false, hyphenate: false });
    expect(pdf.assembled.design.chapterOpener.dropCap.enabled).toBe(false);
    expect(pdf.warnings.some((w) => w.code === 'typewriter-design' && w.severity === 'info')).toBe(true);
  });

  it('prints the text in Courier Prime with nothing below 7 pt', () => {
    if (!haveTypst) return;
    expect(fontNames(report)).toEqual(expect.arrayContaining(['CourierPrime-Regular', 'CourierPrime-Italic', 'CourierPrime-Bold']));
    const smallest = Math.min(...report.pages.map((p) => p.minFontPt ?? 99));
    expect(smallest).toBeGreaterThanOrEqual(6.95);
  });

  it('embeds Courier Prime in the ebook and passes EPUBCheck', () => {
    if (!haveTypst) return;
    const fonts = Object.keys(epubFiles(epub)).filter((k) => /fonts\//.test(k)).map((k) => k.split('/').pop()).sort();
    expect(fonts).toEqual(['CourierPrime-Bold.ttf', 'CourierPrime-BoldItalic.ttf', 'CourierPrime-Italic.ttf', 'CourierPrime-Regular.ttf']);
    expect(epubText(epub, /\.css$/)).toMatch(/font-family: "Courier Prime", monospace/);
    if (haveEpubCheck) expect(epub.check.issues).toEqual([]);
    if (haveEpubCheck) expect(epub.check.passed).toBe(true);
  });

  it('keeps settings the owner chose by hand', async () => {
    if (!haveTypst) return;
    await setDesign((d) => { d.bodyFont = 'Courier Prime'; d.fontSizePt = 10.5; d.justify = false; d.hyphenate = false; d.lineHeight = 1.5; d.chapterOpener.leadIn = 'none'; }, false);
    const own = await exportEpub(ctx, { formatId: 'ebook', outFile: out('courier-own.epub'), skipCheck: true });
    expect(own.assembled.design).toMatchObject({ fontSizePt: 10.5, lineHeight: 1.5, justify: false, hyphenate: false });
    // Every setting is the owner's or already right: nothing to change, nothing to report.
    expect(own.warnings.some((w) => w.code === 'typewriter-design')).toBe(false);
  });
});

describe('a book set in Special Elite, which has no italic or bold', () => {
  let pdf: InteriorExport;
  let report: PdfReport;
  let epub: EpubExport;

  beforeAll(async () => {
    if (!haveTypst) return;
    await setDesign((d) => { d.bodyFont = 'Special Elite'; }, true);
    pdf = await exportInterior(ctx, { formatId: 'paperback', platform: 'kdp', outFile: out('elite.pdf') });
    report = await inspectPdf(new Uint8Array(fs.readFileSync(pdf.pdfPath)));
    epub = await exportEpub(ctx, { formatId: 'ebook', outFile: out('elite.epub') });
  });

  it('prints with the one style it has, nothing slanted or thickened, nothing below 7 pt', () => {
    if (!haveTypst) return;
    expect(pdf.ok).toBe(true);
    expect(fontNames(report).filter((n) => /SpecialElite/.test(n))).toEqual(['SpecialElite-Regular']);
    expect(Math.min(...report.pages.map((p) => p.minFontPt ?? 99))).toBeGreaterThanOrEqual(6.95);
  });

  it('underlines emphasis in the ebook and passes EPUBCheck', () => {
    if (!haveTypst) return;
    const css = epubText(epub, /\.css$/);
    expect(css).toMatch(/body em, body i \{[^}]*text-decoration: underline/);
    expect(css).toMatch(/body strong, body b \{[^}]*text-decoration: underline/);
    if (haveEpubCheck) expect(epub.check.passed).toBe(true);
  });
});

describe('the manuscript for submission', () => {
  let letter: ManuscriptPdfExport;
  let a4: ManuscriptPdfExport;

  beforeAll(async () => {
    if (!haveTypst) return;
    await setDesign(() => {}, false);
    letter = await exportManuscriptPdf(ctx, { formatId: 'ebook', outFile: out('manuscript.pdf'), contact: ['Ann Writer', '1 Harbour Road', 'ann@example.com'] });
    a4 = await exportManuscriptPdf(ctx, { formatId: 'ebook', outFile: out('manuscript-a4.pdf'), paper: 'a4' });
  });

  it('shortens long titles for the header', () => {
    expect(manuscriptShortTitle('The Lighthouse Year')).toBe('THE LIGHTHOUSE YEAR');
    // At most 30 characters, cut after a whole word.
    expect(manuscriptShortTitle('A Very Long Title That Goes On, and On Past Thirty')).toBe('A VERY LONG TITLE THAT GOES');
    expect(manuscriptShortTitle('Supercalifragilisticexpialidocious Nights')).toBe('SUPERCALIFRAGILISTICEXPIALIDOCIOUS');
  });

  it('is typed in Courier Prime 12 pt on US Letter or A4', async () => {
    if (!haveTypst) return;
    expect(letter.warnings).toEqual([]);
    expect(letter.ok).toBe(true);
    const report = await inspectPdf(new Uint8Array(fs.readFileSync(letter.pdfPath)));
    expect(fontNames(report).every((n) => /^CourierPrime-/.test(n))).toBe(true);
    expect(report.pages[0]).toMatchObject({ width: 612, height: 792 });
    expect(new Set(report.pages.map((p) => p.minFontPt))).toEqual(new Set([12]));
    const a4Report = await inspectPdf(new Uint8Array(fs.readFileSync(a4.pdfPath)), { shallow: true });
    expect(Math.round(a4Report.pages[0].width)).toBe(595);
    expect(Math.round(a4Report.pages[0].height)).toBe(842);
  });

  it('has the contact details, the word count, the title and the author on the first page, and no header there', async () => {
    if (!haveTypst) return;
    const text = (await pageLines(letter.pdfPath, 1)).map((l) => l.str.trim());
    expect(text.slice(0, 3)).toEqual(['Ann Writer', '1 Harbour Road', 'ann@example.com']);
    expect(text).toContain(`about ${letter.words.toLocaleString('en-AU')} words`);
    expect(text).toContain('THE LIGHTHOUSE YEAR');
    expect(text).toContain('by Ann Writer');
    expect(text.some((t) => t.includes(' / '))).toBe(false);
    // The default contact is the author's name.
    expect((await pageLines(a4.pdfPath, 1))[0].str.trim()).toBe('Ann Writer');
  });

  it('puts surname, short title and page number at the top of every other page, half an inch down', async () => {
    if (!haveTypst) return;
    const pages = await pageCountOf(letter.pdfPath);
    expect(pages).toBe(letter.pageCount);
    for (let p = 2; p <= pages; p++) {
      const top = (await pageLines(letter.pdfPath, p))[0];
      expect(top.str).toBe(`Writer / THE LIGHTHOUSE YEAR / ${p - 1}`);
      expect(792 - top.y).toBeCloseTo(36, 0);
    }
  });

  it('is double spaced, three lines to the inch', async () => {
    if (!haveTypst) return;
    // A page of running text: 27 lines on the 9 in high text block of a Letter page.
    const page = (await findPage(letter.pdfPath, 'Chapter One')) + 1;
    const lines = (await pageLines(letter.pdfPath, page)).slice(1);
    const ys = [...new Set(lines.map((l) => l.y))].sort((a, b) => b - a);
    expect(ys.length).toBe(27);
    for (let i = 1; i < ys.length; i++) expect(ys[i - 1] - ys[i]).toBeCloseTo(24, 1);
  });

  it('starts each chapter on a new page, marks scene breaks with # and ends with THE END', async () => {
    if (!haveTypst) return;
    const pages = await pageCountOf(letter.pdfPath);
    const starts: number[] = [];
    let breaks = 0;
    let end = 0;
    for (let p = 2; p <= pages; p++) {
      const lines = await pageLines(letter.pdfPath, p);
      if (lines.some((l) => /^Chapter (One|Two|Three)$/.test(l.str.trim()))) starts.push(p);
      breaks += lines.filter((l) => l.str.trim() === '#').length;
      if (lines.some((l) => l.str.trim() === 'THE END')) end = p;
      // A chapter starts a third of the way down, below the header.
      const label = lines.find((l) => /^Chapter /.test(l.str.trim()));
      if (label) expect(lines[1].str).toBe(label.str);
    }
    expect(starts.length).toBe(3);
    expect(breaks).toBe(3);
    // THE END follows the last chapter; the back matter comes after it.
    expect(end).toBeGreaterThan(starts[2]);
    expect(end).toBeLessThan(pages);
  });
});
