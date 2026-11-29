import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Block } from '../core/model/blocks';
import type { Book } from '../core/model/book';
import { newId } from '../core/util/id';
import type { Db } from '../platform/types';
import type { Library } from './library';

/**
 * Project files: one book with everything that belongs to it, in a single
 * file. For moving a book to another computer, handing it to a colleague
 * who uses ManuscriptForge, or keeping an archive copy.
 *
 * A project file holds the current text, every saved version including the
 * untouched original, the original file that was imported, the Book Bible,
 * the notes and rules, and for a submission its assessment, letters and
 * record. It does not hold AI jobs or suggestions still waiting for review:
 * decide those first, or run the job again after opening the file.
 */
export const PROJECT_EXTENSION = 'mfbook';
const FORMAT = 'manuscriptforge-project';

interface Draft {
  title: string;
  blocks: Block[];
}

interface ProjectVersion {
  name: string;
  kind: string;
  note: string;
  createdAt: string;
  chapters: Draft[];
}

interface Manifest {
  format: string;
  version: number;
  exportedAt: string;
  title: string;
}

const json = (value: unknown) => strToU8(JSON.stringify(value));

export async function exportProject(db: Db, library: Library, bookId: string): Promise<{ fileName: string; bytes: Uint8Array }> {
  const book = await library.getBook(bookId);
  if (!book) throw new Error('This book no longer exists.');
  const chapters: Draft[] = (await library.getAllChapters(bookId)).map((c) => ({ title: c.title, blocks: c.blocks }));
  const versions: ProjectVersion[] = [];
  for (const v of [...(await library.listVersions(bookId))].reverse()) {
    versions.push({ name: v.name, kind: v.kind, note: v.note, createdAt: v.createdAt, chapters: (await library.getVersionChapters(v.id)).map((c) => ({ title: c.title, blocks: c.blocks })) });
  }
  const one = async (sql: string) => (await db.select<Record<string, unknown>>(sql, [bookId]))[0] ?? null;
  const files: Record<string, Uint8Array> = {
    'manifest.json': json({ format: FORMAT, version: 1, exportedAt: new Date().toISOString(), title: book.title } satisfies Manifest),
    'book.json': json(book),
    'chapters.json': json(chapters),
    'versions.json': json(versions),
    'bible.json': json(await one('SELECT data FROM bibles WHERE book_id = ?')),
    'assessment.json': json(await one('SELECT data, created_at, updated_at FROM assessments WHERE book_id = ?')),
    'letters.json': json(await db.select('SELECT purpose, tone, body, source, model, created_at, updated_at, sent_at FROM letters WHERE book_id = ? ORDER BY created_at', [bookId])),
    'events.json': json(await db.select('SELECT ts, kind, detail FROM submission_events WHERE book_id = ? ORDER BY ts, id', [bookId])),
  };
  const original = await library.readOriginal(book).catch(() => null);
  if (original && book.sourceName) files[`original/${book.sourceName.replace(/[\\/]/g, '_')}`] = original;
  const base = book.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Book';
  return { fileName: `${base}.${PROJECT_EXTENSION}`, bytes: zipSync(files, { level: 6 }) };
}

/** Opens a project file as a new book in the library. Nothing that is already in the library is touched. */
export async function importProject(db: Db, library: Library, bytes: Uint8Array): Promise<Book> {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error('This is not a ManuscriptForge project file, or it is damaged.');
  }
  const read = <T>(name: string): T | null => {
    try {
      return files[name] ? (JSON.parse(strFromU8(files[name])) as T) : null;
    } catch {
      return null;
    }
  };
  const manifest = read<Manifest>('manifest.json');
  const stored = read<Book>('book.json');
  const chapters = read<Draft[]>('chapters.json');
  if (manifest?.format !== FORMAT || !stored || !chapters) throw new Error('This is not a ManuscriptForge project file, or it is damaged.');
  if (manifest.version > 1) throw new Error('This project file was made by a newer version of ManuscriptForge. Update the app to open it.');

  const versions = read<ProjectVersion[]>('versions.json') ?? [];
  const first = versions.find((v) => v.kind === 'original');
  const originalName = Object.keys(files).find((name) => name.startsWith('original/'));
  // The book is created from the untouched original, so that its first, locked version is the true one.
  const book = await library.createBook({
    category: stored.category, title: stored.title, author: stored.author, bookType: stored.bookType, genre: stored.genre, language: stored.language, tags: stored.tags,
    chapters: first?.chapters.length ? first.chapters : chapters, authorContact: stored.authorContact, receivedAt: stored.receivedAt,
    ...(originalName && stored.sourceFormat ? { source: { name: originalName.slice('original/'.length), format: stored.sourceFormat, bytes: files[originalName] } } : {}),
  });
  try {
    // Every later version is rebuilt in order, with the date it was first saved.
    for (const version of versions) {
      if (version.kind === 'original' || !version.chapters.length) continue;
      await library.setChapters(book.id, version.chapters);
      const made = await library.createSnapshot(book.id, version.name, version.kind as 'manual', version.note);
      if (made) await db.execute('UPDATE versions SET created_at = ? WHERE id = ?', [version.createdAt, made.id]);
    }
    if (first) await db.execute("UPDATE versions SET created_at = ?, note = ? WHERE book_id = ? AND kind = 'original'", [first.createdAt, first.note, book.id]);
    await library.setChapters(book.id, chapters);
    await library.updateBook(book.id, { status: stored.status, notes: stored.notes, instructions: stored.instructions, neverCloud: stored.neverCloud, ...(stored.category === 'submission' && stored.decision ? { decision: stored.decision } : {}) });

    const bible = read<{ data: string } | null>('bible.json');
    if (bible?.data) await db.execute('INSERT INTO bibles (book_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(book_id) DO UPDATE SET data = excluded.data', [book.id, bible.data, new Date().toISOString()]);
    const assessment = read<{ data: string; created_at: string; updated_at: string } | null>('assessment.json');
    if (assessment?.data) await db.execute('INSERT INTO assessments (book_id, data, created_at, updated_at) VALUES (?,?,?,?)', [book.id, assessment.data, assessment.created_at, assessment.updated_at]);
    for (const l of read<Record<string, string | null>[]>('letters.json') ?? []) {
      await db.execute('INSERT INTO letters (id, book_id, purpose, tone, body, source, model, created_at, updated_at, sent_at) VALUES (?,?,?,?,?,?,?,?,?,?)', [newId('lt'), book.id, l.purpose, l.tone, l.body, l.source, l.model ?? '', l.created_at, l.updated_at, l.sent_at]);
    }
    for (const e of read<Record<string, string>[]>('events.json') ?? []) {
      await db.execute('INSERT INTO submission_events (book_id, ts, kind, detail) VALUES (?,?,?,?)', [book.id, e.ts, e.kind, e.detail ?? '']);
    }
  } catch (e) {
    // Half a book is worse than none: what was created is taken out again.
    await library.deleteBook(book.id).catch(() => undefined);
    throw e;
  }
  return (await library.getBook(book.id))!;
}
