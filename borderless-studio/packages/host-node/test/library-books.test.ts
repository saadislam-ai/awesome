/**
 * The Library side of the app: what a manuscript import reads as the title
 * and the author, choosing what each part of an import becomes, adding the
 * chapters of a file to a book that exists, the book list (a copied library,
 * a damaged book, a book whose text changed), and restoring backups.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import {
  DAMAGED_BOOK_MESSAGE, Library, addChaptersToBook, applyImportChoices, createBackup, createBook, importDocx, importFile, importMarkdown, openBook,
  restoreBackupAsCopy, restoreBookFile, restoredCopyTitle, textNodes,
} from '@borderless/core';
import { NodeHost, REPO_ROOT } from '../src/nodeHost';

let tmp: string;
let host: NodeHost;

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bstudio-librarybooks-')).replace(/\\/g, '/');
  host = new NodeHost({ userDataDir: `${tmp}/userdata` });
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

/* ------------------------------------------------------------------ */
/* A Word file made by hand                                            */
/* ------------------------------------------------------------------ */

interface P { text: string; style?: string; breakBefore?: boolean }
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const STYLES = `<?xml version="1.0"?><w:styles ${W}>` +
  '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style></w:styles>';
function word(paras: P[], opts: { author?: string; title?: string; styles?: boolean } = {}): Uint8Array {
  const body = paras.map((p) => `<w:p><w:pPr>${p.style ? `<w:pStyle w:val="${p.style}"/>` : ''}${p.breakBefore ? '<w:pageBreakBefore/>' : ''}</w:pPr><w:r><w:t xml:space="preserve">${p.text}</w:t></w:r></w:p>`).join('');
  const files: Record<string, Uint8Array> = { 'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`) };
  if (opts.styles !== false) files['word/styles.xml'] = strToU8(STYLES);
  if (opts.author !== undefined || opts.title !== undefined) {
    files['docProps/core.xml'] = strToU8(`<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${opts.title ?? ''}</dc:title><dc:creator>${opts.author ?? ''}</dc:creator></cp:coreProperties>`);
  }
  return zipSync(files);
}
const text = 'The harbour was quiet in the morning and the boats lay on their sides in the mud.';
const chapters: P[] = [
  { text: 'Chapter One', style: 'Heading1' }, { text: 'The Tide Comes In', style: 'Heading2' }, { text }, { text },
  { text: 'Chapter Two', style: 'Heading1' }, { text: 'A Letter from Home', style: 'Heading2' }, { text },
];

describe('the title and author of an imported Word file', () => {
  it('takes the title from the "Title" style and the author from the "by" line under it, not from the hidden details', () => {
    const book = importDocx(word([{ text: 'The Quiet Harbour', style: 'Title' }, { text: 'by Mara Example' }, ...chapters], { author: 'python-docx', title: '' }), 'quiet harbour.docx');
    expect(book).toMatchObject({ title: 'The Quiet Harbour', titleFrom: 'document', author: 'Mara Example', authorFrom: 'document' });
    // The title line is not an empty first chapter: the real chapters are One and Two.
    expect(book.items.map((i) => `${i.kind}:${i.title}`)).toEqual(['chapter:Chapter One: The Tide Comes In', 'chapter:Chapter Two: A Letter from Home']);
  });

  it('prefers the title typed in the document to the file name and the hidden title, and joins a subtitle', () => {
    const book = importDocx(word([{ text: 'The Quiet Harbour', style: 'Title' }, { text: 'A Novel of the Coast', style: 'Subtitle' }, ...chapters], { title: 'Draft for Ed', author: 'Office User' }), 'qh-final-v3.docx');
    expect(book.title).toBe('The Quiet Harbour: A Novel of the Coast');
    expect(book.titleFrom).toBe('document');
    // No "by" line: the hidden author is used, and the import says so.
    expect(book).toMatchObject({ author: 'Office User', authorFrom: 'properties' });
  });

  it('counts the hidden author as named by the document when the title page shows it', () => {
    const book = importDocx(word([{ text: 'The Quiet Harbour', style: 'Title' }, { text: 'A short line' }, { text: 'Mara Example' }, { ...chapters[0], breakBefore: true }, ...chapters.slice(1)], { author: 'Mara Example' }), 'x.docx');
    expect(book).toMatchObject({ author: 'Mara Example', authorFrom: 'document' });
    expect(book.items.map((i) => i.kind)).toEqual(['chapter', 'chapter']);
  });

  it('works without a styles part, and keeps the "Title" style as the chapter style when every chapter uses it', () => {
    const plain = importDocx(word([{ text: 'Salt', style: 'Title' }, { text: 'by A. Writer' }, ...chapters], { styles: false }), 'salt.docx');
    expect(plain).toMatchObject({ title: 'Salt', author: 'A. Writer' });
    expect(plain.items.filter((i) => i.kind === 'chapter')).toHaveLength(2);
    const asChapters = importDocx(word([{ text: 'One', style: 'Title' }, { text }, { text: 'Two', style: 'Title' }, { text }, { text: 'Three', style: 'Title' }, { text }]), 'story.docx');
    expect(asChapters.items.map((i) => i.title)).toEqual(['One', 'Two', 'Three']);
    expect(asChapters).toMatchObject({ title: 'story', titleFrom: 'file-name' });
  });

  it('reads the author of a PDF from its title page before the hidden details', async () => {
    const doc = await PDFDocument.load(fs.readFileSync(path.join(REPO_ROOT, 'packages/core/test/fixtures/pdf/manuscript.pdf')));
    doc.setAuthor('Office User');
    fs.writeFileSync(`${tmp}/tide.pdf`, await doc.save());
    const book = await importFile(host, `${tmp}/tide.pdf`);
    expect(book).toMatchObject({ title: 'The Tide Clock', author: 'Mara Quill', authorFrom: 'document' });
  });

  it('gives the command line tool the character maps for old East Asian PDFs', async () => {
    const book = await importFile(host, path.join(REPO_ROOT, 'packages/core/test/fixtures/pdf/cjk.pdf'));
    expect(book.items[0].text).toContain('こんにちは、海。');
  });
});

describe('choosing what the parts of an import become', () => {
  it('changes kinds and leaves parts out', () => {
    const imported = importMarkdown('# Opening\n\nA few words.\n\n# Chapter One\n\nText one.\n\n# Notes\n\nTo self.\n');
    expect(imported.items.map((i) => i.kind)).toEqual(['chapter', 'chapter', 'back']);
    const chosen = applyImportChoices(imported, ['front', undefined, 'omit']);
    expect(chosen.items.map((i) => `${i.kind}:${i.title}`)).toEqual(['front:Opening', 'chapter:Chapter One']);
    expect(imported.items).toHaveLength(3);
  });

  it('adds the chapters of a file to a book, in place of its empty starter chapter only', async () => {
    const project = await createBook(host, { parentDir: `${tmp}/add`, title: 'Lighthouse Year', author: 'A. Writer', genre: 'novel' });
    const body = () => project.binder.roots.find((r) => r.role === 'body')!;
    const starter = body().children!.map((c) => c.title);
    const first = await addChaptersToBook(project, importMarkdown('# Chapter One: Ferry\n\nText one.\n\n# Chapter Two: Rain\n\nText two.\n'));
    expect(first.replaced).toEqual(starter);
    expect(first.chapters).toBe(2);
    expect(body().children!.map((c) => c.title)).toEqual(['Ferry', 'Rain']);
    // Now the manuscript has text: a second file is added after it and nothing is replaced.
    const second = await addChaptersToBook(project, importMarkdown('# Chapter Three: Fog\n\nText three.\n'));
    expect(second.replaced).toEqual([]);
    expect(body().children!.map((c) => c.title)).toEqual(['Ferry', 'Rain', 'Fog']);
  });
});

describe('the book list', () => {
  it('lists each book once after the library folder was copied, and tidies the list', async () => {
    const lib = await Library.open(host, `${tmp}/old/Borderless Studio`);
    const made = await lib.createBook({ title: 'Copied Book', author: 'A. Writer', genre: 'novel' });
    fs.cpSync(`${tmp}/old/Borderless Studio`, `${tmp}/new/Borderless Studio`, { recursive: true });
    const copy = await Library.open(host, `${tmp}/new/Borderless Studio`);
    const books = await copy.listBooks();
    expect(books.map((b) => b.path)).toEqual([`${tmp}/new/Borderless Studio/books/${path.basename(made.dir)}`]);
    const listed = JSON.parse(fs.readFileSync(`${tmp}/new/Borderless Studio/library.json`, 'utf8')) as { books: { path: string }[] };
    expect(listed.books.map((b) => b.path)).toEqual(books.map((b) => b.path));
    // The same when the old place is gone (the library was moved, not copied).
    fs.cpSync(`${tmp}/old/Borderless Studio`, `${tmp}/moved/Borderless Studio`, { recursive: true });
    fs.rmSync(`${tmp}/old`, { recursive: true, force: true });
    expect((await (await Library.open(host, `${tmp}/moved/Borderless Studio`)).listBooks()).map((b) => b.problem ?? 'ok')).toEqual(['ok']);
  });

  it('keeps a book added from its own folder outside the library', async () => {
    const lib = await Library.open(host, `${tmp}/keep/Borderless Studio`);
    const outside = await createBook(host, { parentDir: `${tmp}/elsewhere`, title: 'Outside', author: 'A. Writer', genre: 'novel' });
    await lib.addBook(outside.dir);
    await lib.createBook({ title: 'Inside', author: 'A. Writer', genre: 'novel' });
    expect((await lib.listBooks()).map((b) => b.title).sort()).toEqual(['Inside', 'Outside']);
  });

  it('shows the new word count and edit time after the text changed, and explains a damaged book', async () => {
    const lib = await Library.open(host, `${tmp}/words/Borderless Studio`);
    const project = await lib.createBook({ title: 'Counting', author: 'A. Writer', genre: 'novel' });
    const before = (await lib.listBooks())[0];
    expect(before.words).toBe(0);
    await new Promise((r) => setTimeout(r, 20));
    const scene = textNodes(project.binder).find((n) => n.kind === 'scene')!;
    await project.writeDoc(scene.id, 'Seven new words were written here today.\n');
    const after = (await lib.listBooks())[0];
    expect(after.words).toBe(7);
    expect(after.updatedAt > before.updatedAt).toBe(true);

    const book = JSON.parse(fs.readFileSync(project.path('book.json'), 'utf8')) as { title: string };
    fs.writeFileSync(project.path('book.json'), JSON.stringify(book, null, 2).slice(0, 200));
    const damaged = (await lib.listBooks())[0];
    expect(damaged).toMatchObject({ problem: DAMAGED_BOOK_MESSAGE, problemKind: 'damaged', title: 'Counting' });
    expect(damaged.problemDetails).toMatch(/not valid JSON/);
  });
});

describe('restoring backups', () => {
  it('makes a restored copy a book of its own: new id, a title that says so, no series number', async () => {
    const lib = await Library.open(host, `${tmp}/restore/Borderless Studio`);
    const project = await lib.createBook({ title: 'The Salt Road', author: 'A. Writer', genre: 'novel' });
    project.book.series = { id: 'delta', name: 'The Delta Books', number: 3 };
    await project.saveBook();
    const made = await createBackup(project, { destDir: lib.backupsDir, now: new Date(2026, 11, 14, 9, 12, 0) });
    const copy = await restoreBackupAsCopy(host, made.path, lib.booksDir, { now: new Date(2026, 11, 15, 10, 0, 0) });
    expect(copy.title).toBe('The Salt Road (restored copy, 14 Dec 2026)');
    const restored = await openBook(host, copy.dir);
    expect(restored.book.id).not.toBe(project.book.id);
    expect(restored.book.series).toMatchObject({ name: 'The Delta Books', number: null });
    expect(restored.book.history.at(-1)!.change).toBe('Restored as a separate copy from the backup of 14 Dec 2026, 09:12.');
    await lib.addBook(copy.dir);
    const cards = await lib.listBooks();
    expect(cards.find((b) => b.path === copy.dir)!.restoredCopy).toBe(true);
    expect(cards.find((b) => b.path === project.dir)!.restoredCopy).toBe(false);
    // A copy of a copy does not say it twice.
    expect(restoredCopyTitle(copy.title, new Date(2026, 11, 20))).toBe('The Salt Road (restored copy, 20 Dec 2026)');
  });

  it('puts back only the settings file of a damaged book, and keeps the damaged one', async () => {
    const lib = await Library.open(host, `${tmp}/repair/Borderless Studio`);
    const project = await lib.createBook({ title: 'Harbour Lights', author: 'A. Writer', genre: 'novel' });
    const made = await createBackup(project, { destDir: lib.backupsDir, now: new Date(2026, 11, 14, 9, 12, 0) });
    const scene = textNodes(project.binder).find((n) => n.kind === 'scene')!;
    await project.writeDoc(scene.id, 'Written after the backup.\n');
    fs.writeFileSync(project.path('book.json'), '{"id": "bk_x", "title": "Harb');
    const res = await restoreBookFile(host, made.path, project.dir, { now: new Date(2026, 11, 15, 8, 0, 0) });
    expect(res.title).toBe('Harbour Lights');
    expect(fs.readFileSync(path.join(project.dir, res.keptAs), 'utf8')).toBe('{"id": "bk_x", "title": "Harb');
    const back = await openBook(host, project.dir);
    expect(back.book.id).toBe(project.book.id);
    // The chapters written after the backup are still there.
    expect(await back.readDoc(scene.id)).toBe('Written after the backup.\n');
    expect((await lib.listBooks())[0].problem).toBeUndefined();
    // A backup whose own settings file is damaged is refused with a plain sentence.
    fs.writeFileSync(`${tmp}/bad.zip`, zipSync({ 'x/book.json': strToU8('{"title": ') }));
    await expect(restoreBookFile(host, `${tmp}/bad.zip`, project.dir)).rejects.toThrow(/damaged as well/);
  });
});
