/**
 * Application state. The opened book (a `Project` from the engine) is a
 * mutable object owned by this store; `rev` is bumped whenever it changes so
 * that React components re-render.
 */
import { create } from 'zustand';
import {
  DEFAULT_SETTINGS, FONT_FILE_EXTENSIONS, Library, addFontFiles, addInstalledFont, alsoByFromLibrary, autoBackupIfDue, defaultLibraryDir, fontInfo, libraryFolderState, listBackups,
  listInstalledFonts, loadBookFonts, loadSettings, primaryAuthor, saveSettings, setBookFonts,
  type AddedFonts, type AppSettings, type BookSummary, type BuildContext, type FontFamilyFiles, type Host, type Project, type PublisherProfile, type SpecSet,
} from '@borderless/core';
import { createHost, isTauri } from '../host';
import { pushToolPaths } from '../host/tauriHost';
import { loadEditorFonts } from '../editor/fonts';
import { describeFailure, specProblemText } from '../ui/errors';
import { addToList, toastDuration, type ToastKind } from './toastRules';
import { recall, remember } from './bookMemory';
import { resetSaving } from './saving';
import { BACKUP_PLACE_QUESTION, backupsBesideBooks, shouldAskBackupPlace } from './backupPlace';

export type View = 'library' | 'write' | 'book' | 'cover' | 'export' | 'publish' | 'settings';
export type { ToastKind };

/** A button on a message: "Undo", "Put it back", "Open it". The message closes when it is pressed. */
export interface ToastAction {
  label: string;
  run: () => void | Promise<void>;
}

export interface ToastOptions {
  action?: ToastAction;
  /** Technical text, shown only behind "Show details", with "Copy details". */
  details?: string;
  /** Stay until closed (failures always do). */
  sticky?: boolean;
}

export interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
  action?: ToastAction;
  details?: string;
  /** Null: stays until closed. */
  durationMs: number | null;
}

export interface Jump {
  nodeId: string;
  from: number;
  to: number;
  /** 1 based line to go to when offsets are not known. */
  line?: number;
}

/**
 * A place in the app: a screen, a tab of it (Book and Publish keep theirs in
 * `tabs`), and a field to put the cursor in. Fields are found by the `name`
 * of their Field (ui/kit.tsx), or by a data-field attribute.
 */
export interface GoTarget {
  view: View;
  tab?: string;
  field?: string;
}

/** Why the library could not be opened at start. */
export interface LibraryProblem {
  dir: string;
  /** "missing": nothing at that place. "file": a file where the folder should be. */
  state: 'missing' | 'file';
  /** How many times "Look again" found it still missing. */
  tries: number;
}

interface State {
  host: Host;
  booting: boolean;
  bootError: string | null;
  bootErrorDetails: string;
  libraryProblem: LibraryProblem | null;
  settings: AppSettings;
  library: Library | null;
  publisher: PublisherProfile | null;
  books: BookSummary[];
  specs: SpecSet | null;
  project: Project | null;
  rev: number;
  view: View;
  /** The open tab of screens that have tabs (book, publish, and later others), remembered per book. */
  tabs: Partial<Record<View, string>>;
  /** A field to focus once it is on screen (see goTo). */
  focusRequest: { field: string; n: number } | null;
  activeDocId: string | null;
  zen: boolean;
  jump: Jump | null;
  toasts: Toast[];
  help: { open: boolean; topic: string | null; n: number };
  /** The fonts installed on this computer (without the ones the app ships); null until they have been listed. */
  installedFonts: FontFamilyFiles[] | null;

  boot(opts?: { create?: boolean }): Promise<void>;
  /** Ask for the folder where the library is now, and open it. */
  chooseLibraryFolder(): Promise<void>;
  /** Open (or, with create, start) the library in another folder and remember it. */
  switchLibrary(dir: string, opts?: { create?: boolean }): Promise<void>;
  refreshBooks(): Promise<void>;
  openBook(path: string): Promise<void>;
  closeBook(): Promise<void>;
  setView(v: View): void;
  setTab(view: View, tab: string): void;
  goTo(target: GoTarget): void;
  clearFocusRequest(): void;
  selectDoc(id: string | null, jump?: Jump): void;
  clearJump(): void;
  touch(): void;
  setZen(z: boolean): void;
  /** Show a message. Returns its id. */
  toast(kind: ToastKind, text: string, opts?: ToastOptions): number;
  /** Show a failure: `what` did not happen (a sentence), the reason in plain words, what to do, and the raw text under Show details. */
  toastError(what: string, error: unknown, opts?: ToastOptions & { todo?: string }): number;
  dismissToast(id: number): void;
  pauseToast(id: number): void;
  resumeToast(id: number): void;
  openHelp(topic?: string | null): void;
  closeHelp(): void;
  toggleHelp(): void;
  updateSettings(patch: Partial<AppSettings>): Promise<void>;
  /** Remember a screen choice for the open book (kept in the app settings, keyed by the book's id). */
  rememberForBook(key: string, value: unknown): void;
  /** A screen choice remembered for the open book, or the fallback. */
  recallForBook<T>(key: string, fallback: T): T;
  reloadSpecs(): Promise<void>;
  /** Everything the engine needs to build files for the open book. */
  buildContext(): Promise<BuildContext>;
  /** List the fonts installed on this computer, once (again with `again`, after a font was installed while the app was open). */
  listFonts(again?: boolean): Promise<void>;
  /**
   * A font was chosen for the open book. A font of this computer that the book does not have yet is
   * copied into the book's fonts folder first. Returns the name to keep in the design, or null when
   * the font could not be used (a message has then been shown).
   */
  chooseFont(family: string): Promise<string | null>;
  /** Ask for font files on the disk and copy them into the open book. Returns the names of the fonts added. */
  addFontFiles(): Promise<string[]>;
  /**
   * Once ever: when automatic backups have been made and they sit beside the
   * books, say so on the Library screen and offer to choose another folder.
   */
  askBackupPlaceOnce(): Promise<void>;
  /** Ask for the folder where backups go from now on, and remember it. */
  chooseBackupFolder(): Promise<void>;
}

let toastId = 0;
let focusSeq = 0;
let helpSeq = 0;
/** Timers of the messages on screen: what is left of their time, and the running timeout. */
const timers = new Map<number, { remaining: number; started: number; handle: number | null }>();

/** Tests and development can point the app at a throwaway library with ?library=/some/folder. Read once. */
let overrideDir: string | null = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('library') : null;
/** The library folder as saved in the settings file (kept apart from a ?library= folder, which is never saved). */
let savedLibraryDir = '';
let settingsTimer: number | null = null;
/** The backup question is being looked into (so it is never asked twice at once). */
let askingBackupPlace = false;

/** Write the settings; a ?library= folder from development never replaces the saved one. */
function persist(host: Host, settings: AppSettings): Promise<void> {
  return saveSettings(host, overrideDir ? { ...settings, libraryDir: savedLibraryDir } : settings);
}

export const useStore = create<State>((set, get) => ({
  host: createHost(),
  booting: true,
  bootError: null,
  bootErrorDetails: '',
  libraryProblem: null,
  settings: structuredClone(DEFAULT_SETTINGS),
  library: null,
  publisher: null,
  books: [],
  specs: null,
  project: null,
  rev: 0,
  view: 'library',
  tabs: {},
  focusRequest: null,
  activeDocId: null,
  zen: false,
  jump: null,
  toasts: [],
  installedFonts: null,
  help: { open: false, topic: null, n: 0 },

  async boot(opts = {}) {
    const { host } = get();
    const before = get().libraryProblem;
    set({ booting: true, bootError: null, bootErrorDetails: '', libraryProblem: null });
    try {
      const settings = await loadSettings(host);
      savedLibraryDir = settings.libraryDir;
      const chosen = overrideDir || settings.libraryDir;
      // The first start ever (no folder saved yet) makes the library in Documents, as always.
      const firstStart = !chosen;
      const dir = chosen || (await defaultLibraryDir(host));
      settings.libraryDir = dir;
      // An API key that an earlier version kept in the settings file moves to the system keychain.
      if (settings.ai.claudeApiKey && host.secrets) {
        await host.secrets.set('claude-api-key', settings.ai.claudeApiKey).then(() => { settings.ai.claudeApiKey = ''; }, () => undefined);
      }
      document.documentElement.dataset.theme = settings.theme;
      set({ settings });
      if (isTauri()) await pushToolPaths(settings.toolPaths).catch(() => undefined);
      // A saved folder that is not there (moved, renamed, a drive not connected, a synced folder not
      // downloaded yet) is never replaced by a new empty library: the start screen asks what to do.
      const state = firstStart || opts.create ? 'library' : await libraryFolderState(host, dir);
      if (state === 'missing' || state === 'file') {
        set({ booting: false, libraryProblem: { dir, state, tries: before?.dir === dir ? before.tries + 1 : 0 } });
        return;
      }
      const library = await Library.open(host, dir);
      if (!overrideDir) {
        savedLibraryDir = dir;
        await saveSettings(host, settings).catch(() => undefined);
      }
      const [publisher, specs, books] = await Promise.all([library.publisher(), library.specs(), library.listBooks()]);
      set({ settings, library, publisher, specs, books, booting: false });
      void loadEditorFonts(host, settings.editorFont);
      void get().listFonts();
      for (const p of specs.problems) {
        const f = specProblemText(p);
        get().toast('warn', f.text, { details: f.details, action: { label: 'Open Settings', run: () => get().setView('settings') } });
      }
    } catch (e) {
      const f = describeFailure('The library could not be opened.', e, 'Your book folders are not affected. Check that the library folder exists and can be written to, then press Try again.');
      set({ booting: false, bootError: f.text, bootErrorDetails: f.details });
    }
  },

  async chooseLibraryFolder() {
    const { host, libraryProblem, settings } = get();
    const start = libraryProblem?.dir ?? settings.libraryDir;
    const parent = start ? start.replace(/\/[^/]*\/?$/, '') : undefined;
    let dir: string | null;
    try {
      dir = (await host.ui?.pickFolder('Show where your library folder is now', parent || undefined)) ?? null;
    } catch (e) {
      get().toastError('The folder chooser could not be opened.', e);
      return;
    }
    if (!dir) return;
    const state = await libraryFolderState(host, dir).catch(() => 'missing' as const);
    if (state === 'missing' || state === 'file') {
      get().toast('fail', `"${dir}" was not found, or it is a file and not a folder. Choose the folder that holds your library (it has a folder called "books" in it).`);
      return;
    }
    if (state === 'folder' && !window.confirm(`There is no Borderless Studio library in "${dir}" yet. Start a new empty library in this folder?`)) return;
    await get().switchLibrary(dir, { create: true });
  },

  async switchLibrary(dir, opts = {}) {
    const { host, settings } = get();
    if (overrideDir) overrideDir = dir;
    else {
      try {
        await saveSettings(host, { ...settings, libraryDir: dir });
      } catch (e) {
        get().toastError('The new library folder could not be remembered.', e);
        return;
      }
    }
    set({ project: null, view: 'library', activeDocId: null, zen: false, library: null, books: [] });
    resetSaving();
    await get().boot({ create: opts.create });
  },

  async refreshBooks() {
    const { library } = get();
    if (library) set({ books: await library.listBooks() });
  },

  async openBook(path) {
    const { library, settings, host } = get();
    if (!library) return;
    try {
      const project = await library.openBook(path);
      // The fonts in the book's own fonts folder, so every screen knows them like the shipped ones.
      await loadBookFonts(host, project).catch(() => setBookFonts([]));
      const firstDoc = findFirstDoc(project);
      // Tabs chosen for this book last time (Book, Publish), from the app settings.
      const tabs: Partial<Record<View, string>> = {};
      for (const [key, value] of Object.entries(settings.bookMemory?.[project.book.id] ?? {})) {
        if (key.startsWith('tab:') && typeof value === 'string') tabs[key.slice(4) as View] = value;
      }
      resetSaving();
      set({ project, view: 'write', activeDocId: firstDoc, rev: get().rev + 1, jump: null, tabs });
      const next = { ...settings, lastBook: project.dir };
      set({ settings: next });
      void persist(host, next).catch(() => undefined);
      // The daily safety net: one backup a day when the book has changed. A failure is reported, never hidden.
      if (settings.backup.auto) {
        const backupDir = settings.backup.dir || library.backupsDir;
        // Where the backups go is asked once, later, on the Library screen (askBackupPlaceOnce): never while a book is being opened.
        void autoBackupIfDue(project, backupDir, { keep: settings.backup.keep }).then(() => undefined, (e) => {
          const f = describeFailure('The daily backup could not be made.', e, 'Your book is not affected. Make a backup by hand under Book, Backups, or choose another backup folder there.');
          get().toast('warn', f.text, { details: f.details, action: { label: 'Open Backups', run: () => get().goTo({ view: 'book', tab: 'backup' }) } });
        });
      }
    } catch (e) {
      get().toastError('The book could not be opened.', e);
    }
  },

  async closeBook() {
    const { project, library } = get();
    if (project && library) void library.reindexBook(project).then(() => get().refreshBooks());
    setBookFonts([]);
    set({ project: null, view: 'library', activeDocId: null, zen: false, tabs: {} });
  },

  setView(view) {
    set({ view });
  },

  setTab(view, tab) {
    set({ tabs: { ...get().tabs, [view]: tab } });
    get().rememberForBook(`tab:${view}`, tab);
  },

  goTo(target) {
    const { project } = get();
    if (!project && target.view !== 'library' && target.view !== 'settings') return;
    if (target.tab) get().setTab(target.view, target.tab);
    set({ view: target.view, zen: false, focusRequest: target.field ? { field: target.field, n: ++focusSeq } : null });
  },

  clearFocusRequest() {
    set({ focusRequest: null });
  },

  selectDoc(id, jump) {
    set({ activeDocId: id, jump: jump ?? null, view: 'write' });
  },

  clearJump() {
    set({ jump: null });
  },

  touch() {
    set({ rev: get().rev + 1 });
  },

  setZen(zen) {
    set({ zen });
  },

  toast(kind, text, opts = {}) {
    const id = ++toastId;
    const durationMs = toastDuration(kind, text, { action: Boolean(opts.action), sticky: opts.sticky });
    const { list, removed } = addToList(get().toasts, { id, kind, text, action: opts.action, details: opts.details || undefined, durationMs });
    for (const r of removed) {
      const t = timers.get(r);
      if (t?.handle) window.clearTimeout(t.handle);
      timers.delete(r);
    }
    set({ toasts: list });
    if (durationMs !== null) {
      timers.set(id, { remaining: durationMs, started: Date.now(), handle: window.setTimeout(() => get().dismissToast(id), durationMs) });
    }
    return id;
  },

  toastError(what, error, opts = {}) {
    const f = describeFailure(what, error, opts.todo);
    return get().toast('fail', f.text, { ...opts, details: [opts.details, f.details].filter(Boolean).join('\n\n') || undefined });
  },

  dismissToast(id) {
    const t = timers.get(id);
    if (t?.handle) window.clearTimeout(t.handle);
    timers.delete(id);
    set({ toasts: get().toasts.filter((x) => x.id !== id) });
  },

  pauseToast(id) {
    const t = timers.get(id);
    if (!t || t.handle === null) return;
    window.clearTimeout(t.handle);
    t.remaining = Math.max(0, t.remaining - (Date.now() - t.started));
    t.handle = null;
  },

  resumeToast(id) {
    const t = timers.get(id);
    if (!t || t.handle !== null) return;
    // At least 2 seconds after the pointer or the focus leaves, so a message is never snatched away.
    t.remaining = Math.max(t.remaining, 2000);
    t.started = Date.now();
    t.handle = window.setTimeout(() => get().dismissToast(id), t.remaining);
  },

  openHelp(topic = null) {
    set({ help: { open: true, topic: topic ?? null, n: ++helpSeq } });
  },

  closeHelp() {
    set({ help: { ...get().help, open: false } });
  },

  toggleHelp() {
    if (get().help.open) get().closeHelp();
    else get().openHelp(null);
  },

  async updateSettings(patch) {
    const { host, settings } = get();
    const next = { ...settings, ...patch };
    set({ settings: next });
    document.documentElement.dataset.theme = next.theme;
    if (patch.editorFont) void loadEditorFonts(host, next.editorFont);
    if (patch.toolPaths && isTauri()) await pushToolPaths(next.toolPaths).catch(() => undefined);
    try {
      await persist(host, next);
    } catch (e) {
      get().toastError('The settings could not be saved, so this change is lost when the app is closed.', e);
    }
  },

  rememberForBook(key, value) {
    const { project, settings, host } = get();
    if (!project) return;
    if (settings.bookMemory?.[project.book.id]?.[key] === value) return;
    set({ settings: { ...settings, bookMemory: remember(settings.bookMemory, project.book.id, key, value) } });
    // Written after a short pause, so that quick changes make one write.
    if (settingsTimer !== null) window.clearTimeout(settingsTimer);
    settingsTimer = window.setTimeout(() => {
      settingsTimer = null;
      void persist(host, get().settings).catch(() => undefined);
    }, 400);
  },

  recallForBook(key, fallback) {
    const { project, settings } = get();
    return project ? recall(settings.bookMemory, project.book.id, key, fallback) : fallback;
  },

  async reloadSpecs() {
    const { library } = get();
    if (library) set({ specs: await library.specs() });
  },

  async buildContext() {
    const { host, project, specs, library, publisher } = get();
    if (!project || !specs) throw new Error('No book is open.');
    const { resources } = await host.paths();
    // The "Also by" page can be kept up to date from the library (set on the page itself, under Book, Front and back matter).
    const alsoByNode = project.binder.roots.flatMap((r) => r.children ?? []).find((n) => n.kind === 'also-by');
    const alsoBy = alsoByNode?.data?.auto && library
      ? alsoByFromLibrary({ id: project.book.id, series: project.book.series, author: primaryAuthor(project.book) }, await library.listBooks())
      : undefined;
    return { host, project, specs, resourcesDir: resources, isbnRegister: library ? await library.isbnRegister() : null, alsoBy, publisherWebsite: publisher?.website, userSpecsDir: library?.specsDir };
  },

  async listFonts(again = false) {
    const { host, installedFonts } = get();
    if (installedFonts && !again) return;
    if (listingFonts) return listingFonts;
    listingFonts = listInstalledFonts(host)
      .then((fonts) => {
        set({ installedFonts: fonts });
        // Asked for by hand ("Look for new fonts"): say what was found.
        if (again) get().toast('ok', fonts.length === 1 ? '1 font was found on this computer. It is in the typeface lists under "On this computer".' : `${fonts.length} fonts were found on this computer. They are in the typeface lists under "On this computer".`);
      }, (e) => {
        set({ installedFonts: get().installedFonts ?? [] });
        if (again) get().toastError('The fonts of this computer could not be listed.', e, { todo: 'The fonts that come with the app can still be used.' });
      })
      .finally(() => { listingFonts = null; });
    return listingFonts;
  },

  async chooseFont(family) {
    const { host, project } = get();
    if (fontInfo(family)) return fontInfo(family)!.family;
    if (!project) return null;
    await get().listFonts();
    const installed = get().installedFonts ?? [];
    const found = installed.find((f) => f.family.toLowerCase() === family.toLowerCase());
    if (!found) {
      get().toast('warn', `${family} was not found among the fonts of this computer. Install it, or use "Add a font from a file" under Book, Design.`);
      return null;
    }
    try {
      const added = await addInstalledFont(host, project, found, installed);
      return fontAdded(get, added, family);
    } catch (e) {
      get().toastError(`${family} could not be copied into the book.`, e, { todo: 'Nothing was changed. Choose another font, or try again.' });
      return null;
    }
  },

  async addFontFiles() {
    const { host, project } = get();
    if (!project) return [];
    let paths: string[] = [];
    try {
      paths = (await host.ui?.pickFiles('Choose font files (TrueType or OpenType)', [{ name: 'Fonts', extensions: FONT_FILE_EXTENSIONS }])) ?? [];
    } catch (e) {
      get().toastError('The file chooser could not be opened.', e);
      return [];
    }
    if (!paths.length) return [];
    try {
      const added = await addFontFiles(host, project, paths);
      fontAdded(get, added, '');
      return added.fonts.map((f) => f.family);
    } catch (e) {
      get().toastError('The font could not be added to the book.', e, { todo: 'Nothing was changed. The app reads TrueType and OpenType fonts (.ttf, .otf, .ttc).' });
      return [];
    }
  },

  async askBackupPlaceOnce() {
    const { host, library, settings } = get();
    if (!library || !settings.backup.auto || settings.backup.askedWhere || askingBackupPlace) return;
    const backupDir = settings.backup.dir || library.backupsDir;
    if (!backupsBesideBooks(backupDir, library.dir)) return;
    askingBackupPlace = true;
    try {
      const made = await listBackups(host, backupDir).catch(() => []);
      const now = get().settings.backup;
      if (!shouldAskBackupPlace({ auto: now.auto, askedWhere: Boolean(now.askedWhere), backupDir, libraryDir: library.dir, automaticMade: made.some((b) => b.automatic) })) return;
      await get().updateSettings({ backup: { ...now, askedWhere: true } });
      get().toast('info', BACKUP_PLACE_QUESTION, {
        action: { label: 'Choose a folder', run: () => get().chooseBackupFolder() },
      });
    } finally {
      askingBackupPlace = false;
    }
  },

  async chooseBackupFolder() {
    const { host, library, settings } = get();
    if (!library) return;
    const dir = settings.backup.dir || library.backupsDir;
    let chosen: string | null;
    try {
      chosen = (await host.ui?.pickFolder('Choose the folder for backups (an external drive or a synced folder is a good choice)', dir)) ?? null;
    } catch (e) {
      get().toastError('The folder chooser could not be opened.', e, { todo: 'Choose the backup folder later under Book, Backups.' });
      return;
    }
    if (!chosen) return;
    await get().updateSettings({ backup: { ...get().settings.backup, dir: chosen } });
    get().toast('ok', `From now on the backups go to "${chosen}". The backups made so far stay where they are.`);
  },
}));

/** The first document with text in the body (or anywhere), to open when a book is opened. */
/** One listing of the computer's fonts at a time. */
let listingFonts: Promise<void> | null = null;

/** Tell the owner what was copied into the book, and what to know about it. Returns the name to keep in the design. */
function fontAdded(get: () => State, added: AddedFonts, asked: string): string | null {
  const names = added.fonts.map((f) => f.family);
  if (!names.length) {
    get().toast('warn', `${asked || 'The font'} could not be read as a font, so it was not added.`);
    return null;
  }
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const text = `${list} ${names.length === 1 ? 'is' : 'are'} now in this book: a copy is kept in the book's "fonts" folder, so the book prints the same on any computer.`;
  get().toast(added.fonts.some((f) => f.mayEmbed === false) ? 'warn' : 'ok', [text, ...added.notes].join(' '));
  // The book's fonts changed: every screen that lists fonts draws again.
  get().touch();
  const wanted = asked.toLowerCase();
  return (added.fonts.find((f) => f.family.toLowerCase() === wanted) ?? added.fonts[0]).family;
}

function findFirstDoc(project: Project): string | null {
  let first: string | null = null;
  const visit = (nodes: Project['binder']['roots']) => {
    for (const n of nodes) {
      if (first) return;
      if (n.file) {
        first = n.id;
        return;
      }
      if (n.children) visit(n.children);
    }
  };
  const body = project.binder.roots.find((r) => r.role === 'body');
  if (body?.children) visit(body.children);
  if (!first) visit(project.binder.roots);
  return first;
}
