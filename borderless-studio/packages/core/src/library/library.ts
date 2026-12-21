/**
 * The library: one folder that holds everything belonging to the publisher.
 *
 *   Borderless Studio/            (default: inside Documents)
 *     library.json                which book folders belong to the library
 *     publisher.json              imprint, default author, currency
 *     isbns.json                  the ISBN register
 *     specs/                      your edited copies of the platform spec files
 *     books/<book folder>/        new books are created here (books can live elsewhere too)
 *
 * All of it is plain JSON. The SQLite database in the app's data folder is
 * only an index over these files (for a fast book list and library search);
 * deleting it loses nothing.
 */
import type { Host } from '../host';
import { readJson, writeJson } from '../host';
import { emptyRegister, type IsbnRegister } from '../isbn';
import { BookSchema, HOUSE_WEBSITE, isHouseImprint, isRestoredCopyTitle, primaryAuthor, textNodes, type Book } from '../model/book';
import { LAYOUT } from '../project/layout';
import { createBook, openBook, type NewBookOptions, type Project } from '../project/store';
import { bundledSpecsDir, loadSpecs, type SpecSet } from '../specs';
import { maskMarkdown } from '../markdown/mask';
import { basename, dirname, joinPath, normPath } from '../util/paths';
import { countWords } from '../util/text';

export interface AppSettings {
  schema: 1;
  /** Folder of the library. Empty until the first start has chosen one. */
  libraryDir: string;
  theme: 'light' | 'dark' | 'sepia';
  editorFont: string;
  editorFontSizePx: number;
  editorWidthEm: number;
  typewriterScrolling: boolean;
  focusMode: boolean;
  spellcheck: boolean;
  autosaveSeconds: number;
  /** Tool locations set by hand (tool id to path). */
  toolPaths: Record<string, string>;
  /** Book opened last, to return to it on start. */
  lastBook: string;
  /** Backups of books as zip files. */
  backup: {
    /** Folder for the zip files. Empty means "backups" inside the library folder. */
    dir: string;
    /** Make a backup once a day when a book has changed. */
    auto: boolean;
    /** How many automatic backups to keep for each book. Backups made by hand are never removed. */
    keep: number;
    /** The question about keeping backups on another drive was asked once, after the first automatic backup. */
    askedWhere?: boolean;
  };
  /** Book folders in which the user has switched Git version history on. Git is never run anywhere else. */
  gitBooks: string[];
  /**
   * Screen choices remembered for each book (open tab, last listing sheet and
   * the like), keyed by the book's id. Kept here, never in book.json.
   */
  bookMemory: Record<string, Record<string, unknown>>;
  /** Optional AI assistant. Off unless switched on here. */
  ai: {
    enabled: boolean;
    provider: 'ollama' | 'claude';
    ollamaUrl: string;
    ollamaModel: string;
    claudeModel: string;
    /**
     * No longer used: the key is kept in the operating system's keychain (see Host.secrets).
     * A key found here from an earlier version is moved there and this field is emptied.
     */
    claudeApiKey: string;
  };
}

export const DEFAULT_SETTINGS: AppSettings = {
  schema: 1,
  libraryDir: '',
  theme: 'light',
  editorFont: 'EB Garamond',
  editorFontSizePx: 19,
  editorWidthEm: 34,
  typewriterScrolling: false,
  focusMode: false,
  spellcheck: true,
  autosaveSeconds: 1.5,
  toolPaths: {},
  lastBook: '',
  backup: { dir: '', auto: true, keep: 10 },
  gitBooks: [],
  bookMemory: {},
  ai: { enabled: false, provider: 'ollama', ollamaUrl: 'http://localhost:11434', ollamaModel: 'llama3.1', claudeModel: 'claude-opus-5-5', claudeApiKey: '' },
};

export interface PublisherProfile {
  schema: 1;
  imprint: string;
  city: string;
  country: string;
  website: string;
  defaultAuthor: string;
  authorBio: string;
  defaultLanguage: string;
  baseCurrency: string;
}

export const DEFAULT_PUBLISHER: PublisherProfile = {
  schema: 1,
  imprint: 'Borderless Publishing',
  city: 'Sydney',
  country: 'Australia',
  website: HOUSE_WEBSITE,
  defaultAuthor: 'Dr Saad Islam',
  authorBio: '',
  defaultLanguage: 'en-AU',
  baseCurrency: 'AUD',
};

export interface BookSummary {
  path: string;
  id: string;
  title: string;
  subtitle: string;
  author: string;
  genre: string;
  language: string;
  /** Series name and number as one line for display ("The Delta Books 2"). */
  series: string;
  /** Series name alone; empty for a standalone book. */
  seriesName: string;
  seriesNumber: number | null;
  formats: { id: string; type: string; label: string; enabled: boolean; isbn: string; trim: string; platforms: string[] }[];
  words: number;
  /** The last change: to the settings (book.json) or to the text (the newest file in the manuscript folder). */
  updatedAt: string;
  /** A copy restored from a backup whose title still says so ("... (restored copy, 14 Dec 2026)"). */
  restoredCopy?: boolean;
  /** Set when the folder is missing or its book.json cannot be read: what happened, in plain words. */
  problem?: string;
  /** "missing": the folder is not there. "damaged": book.json is not a readable settings file. "unreadable": it could not be read. */
  problemKind?: 'missing' | 'damaged' | 'unreadable';
  /** The technical text behind a problem, for "Show details". */
  problemDetails?: string;
}

/** The message on the card of a book whose settings file (book.json) is damaged. */
export const DAMAGED_BOOK_MESSAGE = "This book's settings file is damaged, so the book cannot open. Your chapters are safe in its folder.";
const UNREADABLE_BOOK_MESSAGE = "This book's settings file could not be read, so the book cannot open. Your chapters are safe in its folder.";
const MISSING_BOOK_MESSAGE = "This book's folder was not found. It may have been moved or renamed, or its drive is not connected. Connect the drive, or remove the book from the library and add its folder again.";


interface LibraryFile {
  schema: 1;
  books: { path: string; addedAt: string }[];
}

const SETTINGS_FILE = 'settings.json';

export async function loadSettings(host: Host): Promise<AppSettings> {
  const { userData } = await host.paths();
  const p = joinPath(userData, SETTINGS_FILE);
  if (!(await host.exists(p))) return structuredClone(DEFAULT_SETTINGS);
  try {
    const raw = await readJson<Partial<AppSettings>>(host, p);
    const memory = raw.bookMemory && typeof raw.bookMemory === 'object' && !Array.isArray(raw.bookMemory) ? raw.bookMemory : {};
    return {
      ...structuredClone(DEFAULT_SETTINGS), ...raw,
      ai: { ...DEFAULT_SETTINGS.ai, ...(raw.ai ?? {}) }, backup: { ...DEFAULT_SETTINGS.backup, ...(raw.backup ?? {}) },
      gitBooks: Array.isArray(raw.gitBooks) ? raw.gitBooks : [], bookMemory: memory,
    };
  } catch {
    // A damaged settings file must never stop the app from starting.
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export async function saveSettings(host: Host, settings: AppSettings): Promise<void> {
  const { userData } = await host.paths();
  await host.mkdirp(userData);
  await writeJson(host, joinPath(userData, SETTINGS_FILE), settings);
}

/**
 * What is at the place where a library should be:
 *  - "library": a folder with a library list (library.json) or a books folder,
 *  - "folder": a folder without a library in it yet (an empty folder is one),
 *  - "missing": nothing (moved, renamed, a drive not connected, a synced folder not downloaded),
 *  - "file": a file, not a folder.
 */
export type LibraryFolderState = 'library' | 'folder' | 'missing' | 'file';

export async function libraryFolderState(host: Host, dir: string): Promise<LibraryFolderState> {
  const d = normPath(dir);
  const st = await host.stat(d);
  if (!st) return 'missing';
  if (!st.isDir) return 'file';
  if ((await host.exists(joinPath(d, 'library.json'))) || (await host.exists(joinPath(d, 'books')))) return 'library';
  return 'folder';
}

/** Thrown by Library.open with { create: false } when the folder is not there. */
export class LibraryMissingError extends Error {
  constructor(readonly dir: string, readonly state: Exclude<LibraryFolderState, 'library' | 'folder'>) {
    super(state === 'file' ? `The library folder "${dir}" is a file, not a folder.` : `The library folder "${dir}" was not found.`);
    this.name = 'LibraryMissingError';
  }
}

export class Library {
  private constructor(
    readonly host: Host,
    readonly dir: string,
    private file: LibraryFile,
  ) {}

  /**
   * Open the library folder, creating it (and its files) when it does not
   * exist yet. With { create: false } a folder that is not there is never
   * made: the call throws a LibraryMissingError instead, so that a library
   * that was moved or sits on a drive that is not connected is not replaced
   * by a new empty one.
   */
  static async open(host: Host, dir: string, opts: { create?: boolean } = {}): Promise<Library> {
    const d = normPath(dir);
    if (opts.create === false) {
      const state = await libraryFolderState(host, d);
      if (state === 'missing' || state === 'file') throw new LibraryMissingError(d, state);
    }
    await host.mkdirp(joinPath(d, 'books'));
    await host.mkdirp(joinPath(d, 'specs'));
    const libPath = joinPath(d, 'library.json');
    let file: LibraryFile = { schema: 1, books: [] };
    if (await host.exists(libPath)) {
      try {
        file = await readJson<LibraryFile>(host, libPath);
        if (!Array.isArray(file.books)) file = { schema: 1, books: [] };
      } catch {
        // Keep the damaged file for inspection and start a fresh list; book folders are untouched.
        await host.copy(libPath, joinPath(d, `library.damaged-${Date.now()}.json`));
      }
    }
    const lib = new Library(host, d, file);
    // Book folders that sit in books/ but are not listed (copied in by hand) are picked up.
    for (const e of await host.list(joinPath(d, 'books'))) {
      const p = joinPath(d, 'books', e.name);
      if (e.isDir && (await host.exists(joinPath(p, LAYOUT.book))) && !file.books.some((b) => normPath(b.path) === p)) {
        file.books.push({ path: p, addedAt: new Date().toISOString() });
      }
    }
    await lib.save();
    if (!(await host.exists(joinPath(d, 'publisher.json')))) await writeJson(host, joinPath(d, 'publisher.json'), DEFAULT_PUBLISHER);
    if (!(await host.exists(joinPath(d, 'isbns.json')))) await writeJson(host, joinPath(d, 'isbns.json'), emptyRegister());
    return lib;
  }

  private async save(): Promise<void> {
    await writeJson(this.host, joinPath(this.dir, 'library.json'), this.file);
  }

  /** Where backups go when the settings do not name another folder. */
  get backupsDir(): string {
    return joinPath(this.dir, 'backups');
  }

  get booksDir(): string {
    return joinPath(this.dir, 'books');
  }

  get specsDir(): string {
    return joinPath(this.dir, 'specs');
  }

  bookPaths(): string[] {
    return this.file.books.map((b) => normPath(b.path));
  }

  async publisher(): Promise<PublisherProfile> {
    const raw: Partial<PublisherProfile> = await readJson<Partial<PublisherProfile>>(this.host, joinPath(this.dir, 'publisher.json')).catch(() => ({}));
    // Settings that older versions kept here and no longer exist are dropped. The IngramSpark discount is
    // chosen per book on the Pricing tab (pricing settings), so the old profile value is not read.
    const { donation: _old, ingramDiscountPercent: _discount, ...rest } = raw as Partial<PublisherProfile> & { donation?: unknown; ingramDiscountPercent?: unknown };
    const profile = { ...structuredClone(DEFAULT_PUBLISHER), ...rest };
    // The house imprint always has its website: an empty box from an older version reads as the house website.
    if (!profile.website.trim() && isHouseImprint(profile.imprint)) profile.website = HOUSE_WEBSITE;
    return profile;
  }

  async savePublisher(p: PublisherProfile): Promise<void> {
    await writeJson(this.host, joinPath(this.dir, 'publisher.json'), p);
  }

  async isbnRegister(): Promise<IsbnRegister> {
    const raw: Partial<IsbnRegister> = await readJson<Partial<IsbnRegister>>(this.host, joinPath(this.dir, 'isbns.json')).catch(() => ({}));
    return { ...emptyRegister(), ...raw, prefixes: raw.prefixes ?? [], records: raw.records ?? [] };
  }

  async saveIsbnRegister(reg: IsbnRegister): Promise<void> {
    await writeJson(this.host, joinPath(this.dir, 'isbns.json'), reg);
  }

  async specs(): Promise<SpecSet> {
    const { resources } = await this.host.paths();
    return loadSpecs(this.host, bundledSpecsDir(resources), this.specsDir);
  }

  /** Create a new book inside the library and list it. */
  async createBook(opts: Omit<NewBookOptions, 'parentDir'> & { parentDir?: string }): Promise<Project> {
    const project = await createBook(this.host, { ...opts, parentDir: opts.parentDir ?? this.booksDir });
    await this.addBook(project.dir);
    return project;
  }

  /** Add an existing book folder to the library list (the folder is not moved). */
  async addBook(path: string): Promise<void> {
    const p = normPath(path);
    if (!(await this.host.exists(joinPath(p, LAYOUT.book)))) {
      throw new Error(`"${p}" is not a Borderless Studio book folder (no book.json found).`);
    }
    if (!this.file.books.some((b) => normPath(b.path) === p)) {
      this.file.books.push({ path: p, addedAt: new Date().toISOString() });
      await this.save();
    }
  }

  /** Take a book off the list. The folder and everything in it stays on disk. */
  async forgetBook(path: string): Promise<void> {
    const p = normPath(path);
    this.file.books = this.file.books.filter((b) => normPath(b.path) !== p);
    await this.save();
    await this.host.db?.exec('DELETE FROM books WHERE path = ?', [p]).catch(() => undefined);
  }

  async openBook(path: string): Promise<Project> {
    return openBook(this.host, normPath(path));
  }

  /* ---------------------------------------------------------------- */
  /* Summaries and the index                                           */
  /* ---------------------------------------------------------------- */

  private async ensureIndex(): Promise<boolean> {
    if (!this.host.db) return false;
    try {
      await this.host.db.exec(
        'CREATE TABLE IF NOT EXISTS books (path TEXT PRIMARY KEY, id TEXT, title TEXT, summary TEXT, mtime REAL, indexed_at TEXT)',
      );
      await this.host.db.exec('CREATE VIRTUAL TABLE IF NOT EXISTS docs USING fts5(book_path UNINDEXED, node_id UNINDEXED, title, body)');
      return true;
    } catch {
      return false;
    }
  }

  private summarise(path: string, book: Book, words: number, changedMs = 0): BookSummary {
    const changed = changedMs > 0 ? new Date(changedMs).toISOString() : '';
    return {
      path,
      id: book.id,
      title: book.title,
      subtitle: book.subtitle,
      author: primaryAuthor(book),
      genre: book.genre,
      language: book.language,
      series: book.series ? `${book.series.name}${book.series.number !== null ? ' ' + book.series.number : ''}` : '',
      seriesName: book.series?.name ?? '',
      seriesNumber: book.series?.number ?? null,
      formats: book.formats.map((f) => ({ id: f.id, type: f.type, label: f.label || f.id, enabled: f.enabled, isbn: f.isbn, trim: f.trim, platforms: f.platforms })),
      words,
      updatedAt: changed > book.updatedAt ? changed : book.updatedAt,
      restoredCopy: isRestoredCopyTitle(book.title),
    };
  }

  /**
   * The time of the last change to a book: book.json, or the newest file
   * in its manuscript folder (chapters are saved there without touching
   * book.json). Used to tell whether a stored summary is still right.
   */
  private async changedAt(path: string, bookMtime: number): Promise<number> {
    let latest = bookMtime;
    try {
      for (const e of await this.host.list(joinPath(path, LAYOUT.manuscriptDir))) {
        if (e.isFile && e.mtimeMs > latest) latest = e.mtimeMs;
      }
    } catch {
      /* no manuscript folder: book.json alone */
    }
    return latest;
  }

  /**
   * Book list for the library screen. Summaries come from the index when
   * neither book.json nor the manuscript has changed since it was indexed,
   * so a large library opens at once; everything else is read from the
   * folders. A library folder that was copied or moved lists each book once.
   */
  async listBooks(): Promise<BookSummary[]> {
    const indexed = await this.ensureIndex();
    const out: BookSummary[] = [];
    const blank = (path: string): BookSummary => ({ path, id: '', title: basename(path) || path, subtitle: '', author: '', genre: '', language: '', series: '', seriesName: '', seriesNumber: null, formats: [], words: 0, updatedAt: '' });
    for (const path of this.bookPaths()) {
      const bookFile = joinPath(path, LAYOUT.book);
      const stat = await this.host.stat(bookFile);
      if (!stat) {
        out.push({ ...blank(path), problem: MISSING_BOOK_MESSAGE, problemKind: 'missing' });
        continue;
      }
      const changed = await this.changedAt(path, stat.mtimeMs);
      if (indexed) {
        const rows = await this.host.db!.query<{ summary: string; mtime: number }>('SELECT summary, mtime FROM books WHERE path = ?', [path]).catch(() => []);
        if (rows[0] && Math.abs(rows[0].mtime - changed) < 1) {
          try {
            const cached = JSON.parse(rows[0].summary) as BookSummary;
            // A summary stored by an older version lacks newer fields: it is rebuilt below.
            if (cached.seriesName !== undefined && cached.restoredCopy !== undefined) {
              out.push(cached);
              continue;
            }
          } catch {
            /* fall through and rebuild */
          }
        }
      }
      let raw: unknown;
      try {
        raw = await readJson(this.host, bookFile);
      } catch (e) {
        const details = (e as Error).message;
        const damaged = /not valid JSON/i.test(details);
        // The title can often still be read from the damaged file.
        const text = damaged ? await this.host.readText(bookFile).catch(() => '') : '';
        const title = /"title"\s*:\s*"((?:[^"\\]|\\.){1,200})"/.exec(text)?.[1]?.replace(/\\(.)/g, '$1');
        out.push({ ...blank(path), title: title || basename(path) || path, problem: damaged ? DAMAGED_BOOK_MESSAGE : UNREADABLE_BOOK_MESSAGE, problemKind: damaged ? 'damaged' : 'unreadable', problemDetails: details });
        continue;
      }
      const parsed = BookSchema.safeParse(raw);
      if (!parsed.success) {
        const title = (raw as { title?: unknown } | null)?.title;
        out.push({ ...blank(path), title: typeof title === 'string' && title ? title : basename(path) || path, problem: DAMAGED_BOOK_MESSAGE, problemKind: 'damaged', problemDetails: `${bookFile}: ${parsed.error.message}` });
        continue;
      }
      const book = parsed.data;
      const words = await this.countWords(path);
      const summary = this.summarise(path, book, words, changed);
      out.push(summary);
      if (indexed) {
        await this.host
          .db!.exec('INSERT OR REPLACE INTO books (path, id, title, summary, mtime, indexed_at) VALUES (?, ?, ?, ?, ?, ?)', [
            path, book.id, book.title, JSON.stringify(summary), changed, new Date().toISOString(),
          ])
          .catch(() => undefined);
      }
    }
    const listed = await this.dropOldCopies(out);
    return listed.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  }

  /**
   * After a library folder is copied or moved, library.json still names the
   * book folders at the old place, and the books in the new place are found
   * as well, so each book would be listed twice. A book folder outside this
   * library that sits in the "books" folder of another library, under the
   * same folder name as one of this library's books (and holds the same book,
   * or is gone), is the old place: it is left out and taken off the list.
   */
  private async dropOldCopies(list: BookSummary[]): Promise<BookSummary[]> {
    const inside = (p: string) => normPath(dirname(p)) === normPath(this.booksDir);
    const ours = new Map(list.filter((b) => inside(b.path)).map((b) => [basename(b.path), b]));
    const drop = new Set<string>();
    for (const b of list) {
      if (inside(b.path) || basename(dirname(b.path)) !== 'books') continue;
      const twin = ours.get(basename(b.path));
      if (!twin) continue;
      const sameBook = b.id !== '' && b.id === twin.id;
      if (sameBook || b.problemKind === 'missing') drop.add(b.path);
    }
    if (!drop.size) return list;
    this.file.books = this.file.books.filter((e) => !drop.has(normPath(e.path)));
    await this.save().catch(() => undefined);
    return list.filter((b) => !drop.has(b.path));
  }

  private async countWords(path: string): Promise<number> {
    try {
      const project = await openBook(this.host, path);
      return await project.manuscriptWords();
    } catch {
      return 0;
    }
  }

  /** Refresh the index entry of a book after it was edited (summary and searchable text). */
  async reindexBook(project: Project): Promise<void> {
    if (!(await this.ensureIndex())) return;
    const db = this.host.db!;
    const path = normPath(project.dir);
    try {
      const stat = await this.host.stat(joinPath(path, LAYOUT.book));
      const changed = await this.changedAt(path, stat?.mtimeMs ?? 0);
      const words = await project.manuscriptWords();
      await db.exec('INSERT OR REPLACE INTO books (path, id, title, summary, mtime, indexed_at) VALUES (?, ?, ?, ?, ?, ?)', [
        path, project.book.id, project.book.title, JSON.stringify(this.summarise(path, project.book, words, changed)), changed, new Date().toISOString(),
      ]);
      await db.exec('DELETE FROM docs WHERE book_path = ?', [path]);
      for (const node of textNodes(project.binder)) {
        const text = maskMarkdown(await project.readDoc(node.id));
        if (countWords(text) === 0) continue;
        await db.exec('INSERT INTO docs (book_path, node_id, title, body) VALUES (?, ?, ?, ?)', [path, node.id, node.title, text]);
      }
    } catch {
      /* the index is a convenience; a failure here must never affect the book */
    }
  }

  /** Search the text of every indexed book. Returns the best matches with a short excerpt. */
  async search(query: string, limit = 50): Promise<{ bookPath: string; nodeId: string; title: string; excerpt: string }[]> {
    if (!query.trim() || !(await this.ensureIndex())) return [];
    const terms = query.match(/[\p{L}\p{N}]+/gu);
    if (!terms) return [];
    const match = terms.map((t) => `"${t}"`).join(' ');
    return this.host
      .db!.query<{ bookPath: string; nodeId: string; title: string; excerpt: string }>(
        "SELECT book_path AS bookPath, node_id AS nodeId, title, snippet(docs, 3, '[', ']', ' ... ', 14) AS excerpt FROM docs WHERE docs MATCH ? ORDER BY rank LIMIT ?",
        [match, limit],
      )
      .catch(() => []);
  }
}

/** Default library location for a first start. */
export async function defaultLibraryDir(host: Host): Promise<string> {
  const { documents } = await host.paths();
  return joinPath(documents, 'Borderless Studio');
}
