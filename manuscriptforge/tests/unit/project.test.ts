import { unzipSync, zipSync, strToU8 } from 'fflate';
import initSqlJs from 'sql.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { detectChapters } from '../../src/core/import';
import { blocksPlainText, type Block } from '../../src/core/model/blocks';
import { AnalysisStore } from '../../src/data/analysis';
import { Library } from '../../src/data/library';
import { exportProject, importProject, PROJECT_EXTENSION } from '../../src/data/project';
import { SubmissionStore } from '../../src/data/submissions';
import { MemoryFiles } from '../../src/platform/memory';
import { createSqlJsDb } from '../../src/platform/sqljs';
import type { Db } from '../../src/platform/types';
import { fixture, importFixture } from './helpers';

async function open(): Promise<{ db: Db; library: Library }> {
  const SQL = await initSqlJs();
  const db = createSqlJsDb(new SQL.Database());
  const library = new Library(db, new MemoryFiles());
  await library.init();
  return { db, library };
}

const p = (text: string): Block => ({ type: 'paragraph', runs: [{ text }] });
const textOf = (chapters: { blocks: Block[] }[]) => chapters.map((c) => blocksPlainText(c.blocks)).join('\n\n');

let from: { db: Db; library: Library };
let to: { db: Db; library: Library };

beforeEach(async () => {
  from = await open();
  to = await open();
});

describe('project files', () => {
  it('carries a whole book to another library: text, every version, the original file, notes and Book Bible', async () => {
    const { db, library } = from;
    const result = await importFixture('novel.docx');
    const { chapters } = detectChapters(result.blocks, 'auto', result.meta);
    const book = await library.createBook({
      category: 'mine', title: 'The Lighthouse at Marrow Point', author: 'Eleanor Vance', bookType: 'fiction', genre: 'Literary', language: 'en', tags: ['coast'], chapters,
      source: { name: 'novel.docx', format: 'docx', bytes: fixture('novel.docx') },
    });
    const originalText = textOf(await library.getAllChapters(book.id));
    const heads = await library.listChapters(book.id);
    // Two rounds of work, each saved as a version, and then one more change that is not in any version.
    await library.saveChapter(heads[0].id, [...(await library.getChapter(heads[0].id))!.blocks, p('A first added line.')]);
    await library.createSnapshot(book.id, 'After the first pass', 'manual', 'Read by hand');
    await library.saveChapter(heads[1].id, [p('The second chapter, rewritten.')]);
    await library.createSnapshot(book.id, 'After the second pass', 'manual');
    await library.saveChapter(heads[1].id, [p('The second chapter, rewritten twice.')]);
    await library.updateBook(book.id, { notes: 'Ask about the ending.', instructions: 'British spelling.', neverCloud: true, status: 'editing' });
    const analyses = new AnalysisStore(db, library);
    await db.execute('INSERT INTO bibles (book_id, data, updated_at) VALUES (?, ?, ?)', [book.id, JSON.stringify({ characters: [{ name: 'Mara Ellison', aliases: [], description: 'Keeper of the key', locked: true }] }), new Date().toISOString()]);
    const before = await library.listVersions(book.id);

    const project = await exportProject(db, library, book.id);
    expect(project.fileName).toBe(`The Lighthouse at Marrow Point.${PROJECT_EXTENSION}`);
    const inside = Object.keys(unzipSync(project.bytes));
    expect(inside).toEqual(expect.arrayContaining(['manifest.json', 'book.json', 'chapters.json', 'versions.json', 'bible.json', 'original/novel.docx']));

    const opened = await importProject(to.db, to.library, project.bytes);
    expect(opened.id).not.toBe(book.id);
    expect(opened).toMatchObject({ title: 'The Lighthouse at Marrow Point', author: 'Eleanor Vance', genre: 'Literary', language: 'en', tags: ['coast'], notes: 'Ask about the ending.', instructions: 'British spelling.', neverCloud: true, status: 'editing', sourceName: 'novel.docx' });
    // The current text is the latest, unsaved-as-version state.
    const now = await to.library.getAllChapters(opened.id);
    expect(now.map((c) => c.title)).toEqual((await library.getAllChapters(book.id)).map((c) => c.title));
    expect(textOf(now)).toBe(textOf(await library.getAllChapters(book.id)));
    expect(textOf(now)).toContain('rewritten twice');
    expect(opened.wordCount).toBe((await library.getBook(book.id))!.wordCount);

    // The versions are all there, in order, with their names, notes and dates, and each holds its own text.
    const versions = await to.library.listVersions(opened.id);
    expect(versions.map((v) => [v.name, v.kind, v.note, v.createdAt])).toEqual(before.map((v) => [v.name, v.kind, v.note, v.createdAt]));
    const original = versions.find((v) => v.kind === 'original')!;
    expect(textOf(await to.library.getVersionChapters(original.id))).toBe(originalText);
    const first = versions.find((v) => v.name === 'After the first pass')!;
    const firstText = textOf(await to.library.getVersionChapters(first.id));
    expect(firstText).toContain('A first added line.');
    expect(firstText).not.toContain('rewritten');
    // A version can be restored in the new library, as in the old one.
    await to.library.restoreVersion(opened.id, original.id);
    expect(textOf(await to.library.getAllChapters(opened.id))).toBe(originalText);

    // The original file and the Book Bible came along.
    expect(await to.library.readOriginal(opened)).toEqual(fixture('novel.docx'));
    expect((await new AnalysisStore(to.db, to.library).getBible(opened.id))?.characters[0]).toMatchObject({ name: 'Mara Ellison', locked: true });
    expect(await analyses.getBible(book.id)).not.toBeNull();
  });

  it('keeps the record of a submission: its assessment, letters, decision and history', async () => {
    const { db, library } = from;
    const submissions = new SubmissionStore(db, library);
    const book = await library.createBook({ category: 'submission', title: 'Salt Roads', author: 'Ines Okafor', language: 'en', chapters: [{ title: 'One', blocks: [p('The road ran white to the sea.')] }], authorContact: 'ines@example.org', receivedAt: '2026-10-02' });
    await submissions.addEvent(book.id, 'received', 'By post');
    await submissions.setDecision(book.id, 'needs_work');
    const stamp = '2026-10-05T09:00:00.000Z';
    await db.execute('INSERT INTO assessments (book_id, data, created_at, updated_at) VALUES (?,?,?,?)', [book.id, JSON.stringify({ score: 61, verdict: 'Promising but thin.', strengths: ['Voice'], weaknesses: ['Length'], recommendation: 'revise' }), stamp, stamp]);
    await db.execute('INSERT INTO letters (id, book_id, purpose, tone, body, source, model, created_at, updated_at, sent_at) VALUES (?,?,?,?,?,?,?,?,?,?)', ['lt_1', book.id, 'revise', 'kind', 'Dear Ines,\n\nThank you.', 'template', '', stamp, stamp, stamp]);

    const project = await exportProject(db, library, book.id);
    const opened = await importProject(to.db, to.library, project.bytes);
    expect(opened).toMatchObject({ category: 'submission', authorContact: 'ines@example.org', receivedAt: '2026-10-02', decision: 'needs_work' });
    const there = new SubmissionStore(to.db, to.library);
    expect(await to.db.select('SELECT data, created_at FROM assessments WHERE book_id = ?', [opened.id])).toEqual([{ data: expect.stringContaining('Promising but thin.'), created_at: stamp }]);
    const letters = await there.letters(opened.id);
    expect(letters).toHaveLength(1);
    expect(letters[0]).toMatchObject({ purpose: 'revise', tone: 'kind', body: 'Dear Ines,\n\nThank you.', sentAt: stamp });
    const kinds = (await there.events(opened.id)).map((e) => e.kind);
    expect(kinds).toEqual(expect.arrayContaining(['received', 'decision']));
    expect((await there.events(opened.id)).find((e) => e.kind === 'received')?.detail).toBe('By post');
  });

  it('opening the same file twice makes two separate books and never touches the first', async () => {
    const book = await from.library.createBook({ category: 'mine', title: 'Twice', language: 'en', chapters: [{ title: 'One', blocks: [p('Once upon a time.')] }] });
    const project = await exportProject(from.db, from.library, book.id);
    const a = await importProject(to.db, to.library, project.bytes);
    await to.library.saveChapter((await to.library.listChapters(a.id))[0].id, [p('Changed here.')]);
    const b = await importProject(to.db, to.library, project.bytes);
    expect(b.id).not.toBe(a.id);
    expect(textOf(await to.library.getAllChapters(a.id))).toBe('Changed here.');
    expect(textOf(await to.library.getAllChapters(b.id))).toBe('Once upon a time.');
    expect(await to.library.listBooks()).toHaveLength(2);
  });

  it('refuses files that are not project files, and leaves nothing behind', async () => {
    await expect(importProject(to.db, to.library, strToU8('This is a text file.'))).rejects.toThrow('not a ManuscriptForge project file');
    await expect(importProject(to.db, to.library, fixture('novel.docx'))).rejects.toThrow('not a ManuscriptForge project file');
    const newer = zipSync({ 'manifest.json': strToU8(JSON.stringify({ format: 'manuscriptforge-project', version: 9 })), 'book.json': strToU8('{"title":"X"}'), 'chapters.json': strToU8('[]') });
    await expect(importProject(to.db, to.library, newer)).rejects.toThrow('newer version');
    // A file that breaks half-way through is taken out again.
    const book = await from.library.createBook({ category: 'mine', title: 'Half', language: 'en', chapters: [{ title: 'One', blocks: [p('Text.')] }] });
    const files = unzipSync((await exportProject(from.db, from.library, book.id)).bytes);
    files['letters.json'] = strToU8(JSON.stringify([{ purpose: null, tone: null, body: null }]));
    await expect(importProject(to.db, to.library, zipSync(files))).rejects.toThrow();
    expect(await to.library.listBooks()).toHaveLength(0);
  });
});
