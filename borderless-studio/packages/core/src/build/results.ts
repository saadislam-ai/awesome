/**
 * What the Export screen remembers between visits.
 *
 * - The result of the last build of each file, saved in the exports folder
 *   beside the files (exports/.build-results.json), so that the results are
 *   still there after leaving the screen or closing the app.
 * - A fingerprint of the book (text, settings, cover, pictures), saved with
 *   each result, that tells whether the book changed after a file was built.
 * - The tidying of earlier files: when a file is built again under a new
 *   name (the title changed), the earlier file of the same format and
 *   platform is moved to exports/older/<date>, so that it cannot be uploaded
 *   by mistake.
 */
import type { Host } from '../host';
import type { EpubIssue } from '../epub/epubcheck';
import type { Binder, BinderNode } from '../model/book';
import type { PreflightReport } from '../preflight/index';
import { LAYOUT } from '../project/layout';
import type { Project } from '../project/store';
import { basename, joinPath } from '../util/paths';
import { isoDate } from '../util/text';

/** The file inside the exports folder that keeps the results. */
export const BUILD_RESULTS_FILE = '.build-results.json';
/** The folder inside the exports folder that earlier files are moved to. */
export const OLDER_EXPORTS_DIR = 'older';

/* ------------------------------------------------------------------ */
/* Fingerprint of the book                                             */
/* ------------------------------------------------------------------ */

/** What a file is made from. Each part is a short fingerprint; a file is out of date when one of its parts changed. */
export interface SourceStamp {
  /** The manuscript: the text of every page and the order, titles and settings of the sections. */
  text?: string;
  /** The book settings (details, formats, design), without the writing goals and the history. */
  settings?: string;
  /** The cover design. */
  cover?: string;
  /** The pictures, cover art and PDFs of the book folder (names, sizes and dates). */
  files?: string;
}

export type StampPart = keyof SourceStamp;

/** Which parts of the book each kind of file is made from. */
export const STAMP_PARTS: Record<'interior' | 'cover' | 'ebook' | 'ebook-cover' | 'docx', StampPart[]> = {
  interior: ['text', 'settings', 'files'],
  cover: ['settings', 'cover', 'files'],
  ebook: ['text', 'settings', 'cover', 'files'],
  'ebook-cover': ['settings', 'cover', 'files'],
  docx: ['text', 'settings', 'files'],
};

/** A short fingerprint of a text (two 32 bit FNV-1a hashes and the length). */
export function fingerprint(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
    b = (b ^ (b >>> 13)) >>> 0;
  }
  return `${a.toString(36)}${b.toString(36)}-${text.length.toString(36)}`;
}

/** The binder without what only helps the writer (synopsis, status, labels, colours, goals). */
function binderShape(nodes: BinderNode[]): unknown[] {
  return nodes.map((n) => ({
    id: n.id, type: n.type, role: n.role, kind: n.kind, title: n.title, subtitle: n.subtitle, file: n.file,
    generated: n.generated, numbered: n.numbered, include: n.include, onlyFormats: n.onlyFormats, data: n.data,
    children: n.children ? binderShape(n.children) : undefined,
  }));
}

/** The files of the included pages of the manuscript, in binder order. */
function includedFiles(binder: Binder): { id: string; file: string }[] {
  const out: { id: string; file: string }[] = [];
  const visit = (nodes: BinderNode[]) => {
    for (const n of nodes) {
      if (n.include === false) continue;
      if (n.file) out.push({ id: n.id, file: n.file });
      if (n.children) visit(n.children);
    }
  };
  visit(binder.roots);
  return out;
}

/** Names, sizes and dates of the files in a folder of the book, three folders deep. */
async function listing(host: Host, dir: string, depth = 3): Promise<string[]> {
  if (depth < 0 || !(await host.exists(dir))) return [];
  const out: string[] = [];
  let entries;
  try {
    entries = await host.list(dir);
  } catch {
    return [];
  }
  for (const e of entries.sort((x, y) => x.name.localeCompare(y.name))) {
    if (e.name.startsWith('.')) continue;
    if (e.isDir) out.push(...(await listing(host, joinPath(dir, e.name), depth - 1)).map((s) => `${e.name}/${s}`));
    else out.push(`${e.name}:${e.size}:${Math.round(e.mtimeMs)}`);
  }
  return out;
}

/** The book settings that change a file: book.json without goals, history, dates and what the app reads from your own PDFs. */
function settingsShape(project: Project): unknown {
  const { targets: _targets, history: _history, createdAt: _created, updatedAt: _updated, ...rest } = project.book;
  return {
    ...rest,
    formats: rest.formats.map((f) => {
      const strip = (o: typeof f.ownInterior) => (o ? { use: o.use, file: o.file, name: o.name, reverseForPrinter: o.reverseForPrinter } : o);
      return {
        ...f,
        ownInterior: strip(f.ownInterior),
        ownCovers: f.ownCovers ? Object.fromEntries(Object.entries(f.ownCovers).map(([k, v]) => [k, strip(v)])) : f.ownCovers,
      };
    }),
  };
}

/** The fingerprint of the book as it is now (the saved files: unsaved typing is not in it yet). */
export async function sourceStamp(project: Project): Promise<SourceStamp> {
  const docs = await project.readAllDocs();
  const texts = includedFiles(project.binder).map((d) => `${d.id}\n${docs.get(d.id) ?? ''}`);
  const cover = await project.readData<unknown>(LAYOUT.cover, {});
  const files: string[] = [];
  for (const dir of [LAYOUT.imagesDir, LAYOUT.coverArtDir, 'own-pdfs', 'fonts']) {
    files.push(...(await listing(project.host, project.path(dir))).map((s) => `${dir}/${s}`));
  }
  return {
    text: fingerprint(JSON.stringify(binderShape(project.binder.roots)) + '\u0000' + texts.join('\u0000')),
    settings: fingerprint(JSON.stringify(settingsShape(project))),
    cover: fingerprint(JSON.stringify(cover)),
    files: fingerprint(files.join('\n')),
  };
}

/** The parts of the book that changed since a file was built (empty when nothing changed, or when it cannot be told). */
export function changedSince(built: SourceStamp | undefined, now: SourceStamp | null | undefined): StampPart[] {
  if (!built || !now) return [];
  return (Object.keys(built) as StampPart[]).filter((k) => built[k] !== undefined && now[k] !== undefined && built[k] !== now[k]);
}

/** The parts of a fingerprint that a kind of file is made from. */
export function stampFor(kind: keyof typeof STAMP_PARTS, stamp: SourceStamp): SourceStamp {
  const out: SourceStamp = {};
  for (const k of STAMP_PARTS[kind]) out[k] = stamp[k];
  return out;
}

/* ------------------------------------------------------------------ */
/* Saved results                                                       */
/* ------------------------------------------------------------------ */

/** The result of building one file, as the Export screen shows it. */
export interface ExportRecord {
  /** What was built, for example "interior:paperback:kdp", "cover:paperback:kdp:paperback" or "epub:ebook". */
  key: string;
  /** The file, relative to the book folder; empty when nothing was written. */
  file: string;
  /** When the build finished (ISO date and time). */
  builtAt: string;
  /** How long it took. */
  seconds?: number;
  ok: boolean;
  /** Not built, and why (for example: the inside pages could not be made). */
  skipped?: string;
  /** The build stopped with an error: the message in plain words, and the technical text for Show details. */
  failure?: { text: string; details?: string };
  /** The fingerprint of the book when the file was built. */
  stamp?: SourceStamp;
  /** The checks of the file, one report per platform (an ebook is checked for each store). */
  reports: PreflightReport[];
  /** Short facts shown beside the file: pages, size, standard. */
  facts?: Record<string, string | number | boolean | null>;
  /** Remarks of EPUBCheck, with what they mean in plain words. */
  epubIssues?: EpubIssue[];
  /** Notes to show beside the file (for example: the pages are in reverse order, as the printer asks). */
  notes?: string[];
  /** The file is the publisher's own PDF, and what was done to the copy. */
  own?: { name: string; changes: string[] };
  /** The page count of the inside pages a cover was built for. */
  pages?: number;
}

export interface ExportResults {
  schema: 1;
  savedAt: string;
  records: Record<string, ExportRecord>;
  /** Earlier files moved out of the way by the last build. */
  moved?: { folder: string; files: string[]; at: string };
}

function emptyResults(): ExportResults {
  return { schema: 1, savedAt: '', records: {} };
}

/**
 * The saved results of the book. A result whose file is no longer in the
 * exports folder (deleted or moved by hand) is left out.
 */
export async function loadExportResults(project: Project): Promise<ExportResults> {
  const rel = `${LAYOUT.exportsDir}/${BUILD_RESULTS_FILE}`;
  let raw: unknown;
  try {
    raw = await project.readData<unknown>(rel, null);
  } catch {
    return emptyResults();
  }
  if (!raw || typeof raw !== 'object' || (raw as { schema?: unknown }).schema !== 1) return emptyResults();
  const data = raw as ExportResults;
  const records: Record<string, ExportRecord> = {};
  for (const [key, r] of Object.entries(data.records ?? {})) {
    if (!r || typeof r !== 'object' || !Array.isArray(r.reports)) continue;
    if (r.file && !(await project.host.exists(project.path(r.file)))) continue;
    records[key] = r;
  }
  return { schema: 1, savedAt: data.savedAt ?? '', records, moved: data.moved };
}

export async function saveExportResults(project: Project, results: ExportResults): Promise<void> {
  await project.writeData(`${LAYOUT.exportsDir}/${BUILD_RESULTS_FILE}`, { ...results, schema: 1, savedAt: new Date().toISOString() });
}

/** A path inside the book folder, relative to it (a path outside it stays as it is). */
export function relativeToBook(project: Project, abs: string): string {
  const dir = project.dir.replace(/[\\/]+$/, '');
  return abs.startsWith(dir + '/') || abs.startsWith(dir + '\\') ? abs.slice(dir.length + 1).replace(/\\/g, '/') : abs;
}

/* ------------------------------------------------------------------ */
/* Earlier files                                                       */
/* ------------------------------------------------------------------ */

/**
 * The part of an export file name after the title: "_paperback_kdp_interior.pdf"
 * for "the-salt-road_paperback_kdp_interior.pdf". The title part never holds
 * an underscore (slugify turns them into hyphens), so the first underscore
 * ends it. Null for a name without one.
 */
export function exportNameTail(name: string): string | null {
  const i = name.indexOf('_');
  return i > 0 ? name.slice(i) : null;
}

/**
 * Move the earlier files that the files just written replace: files in the
 * same folder whose names differ only in the title part (the book was
 * renamed since they were built). They go to older/<date> in that folder.
 * A file of the same name is not touched: the new file has already replaced
 * it. Returns the names of the files moved.
 */
export async function retireOlderExports(host: Host, written: string[], today: string = isoDate()): Promise<{ folder: string; files: string[] }> {
  const moved: string[] = [];
  let folder = '';
  const byDir = new Map<string, Set<string>>();
  for (const file of written) {
    if (!file) continue;
    const cut = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
    const dir = file.slice(0, cut);
    (byDir.get(dir) ?? byDir.set(dir, new Set()).get(dir)!).add(basename(file));
  }
  for (const [dir, names] of byDir) {
    const tails = new Map<string, string>();
    for (const n of names) {
      const t = exportNameTail(n);
      if (t) tails.set(t, n);
    }
    if (!tails.size) continue;
    let entries;
    try {
      entries = await host.list(dir);
    } catch {
      continue;
    }
    for (const e of entries) {
      if (!e.isFile || names.has(e.name) || e.name.startsWith('.')) continue;
      const t = exportNameTail(e.name);
      if (!t || !tails.has(t)) continue;
      const target = joinPath(dir, OLDER_EXPORTS_DIR, today);
      await host.mkdirp(target);
      const to = joinPath(target, e.name);
      if (await host.exists(to)) await host.remove(to);
      await host.rename(joinPath(dir, e.name), to);
      moved.push(e.name);
      folder = target;
    }
  }
  return { folder, files: moved };
}
