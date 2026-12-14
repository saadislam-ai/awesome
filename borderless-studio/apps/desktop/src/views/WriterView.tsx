/**
 * The writing screen: binder on the left, the manuscript editor in the
 * middle, the inspector on the right.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorView } from '@codemirror/view';
import {
  Bold, Columns2, Focus, Highlighter, ImagePlus, Italic, Keyboard, Maximize2, MessageSquarePlus, Minimize2, Minus, Moon, PanelRight, Pilcrow, SquarePen, Sun, Superscript, Coffee, Flame,
} from 'lucide-react';
import {
  KIND_TITLES, addPictureToBook, bibleWords, findNode, joinPath, onlySceneOf, pictureLine, placeInBook, readingDirection, textNodes, walkBinder, writingStreak, isoDate,
  type BinderNode, type PictureSpec, type WritingLog,
} from '@borderless/core';
import { useStore } from '../state/store';
import { BookTitle } from '../App';
import { Binder } from './Binder';
import { Inspector, type InspectorTab } from './Inspector';
import { CorkboardView, OutlineView } from './plan/PlanViews';
import { BibleView } from './plan/BibleView';
import { ReferencePane } from './ReferencePane';
import { MarkdownEditor, type EditorHandle, type EditorStats, type SaveInfo } from '../editor/MarkdownEditor';
import { failedNow, forgetFailedSave, noteFailedSave, retryFailedSave, retryFailedSaves, saveFromCopy, setSaveAgain, useFailedSaves } from '../state/failedSaves';
import { editorEmphasisVars, editorFontStack, loadTypedFont } from '../editor/fonts';
import type { PictureHooks, ProseOptions } from '../editor/extensions';
import { Menu, Seg, fmtNumber, type MenuItem } from '../ui/kit';
import { addPersonalWord, readPersonalWords, spellService, wordsOf, type SpellStatus } from '../editor/spell';
import { PictureDialog, type PictureForm } from './PictureDialog';

/** The grey hint in an empty document. */
const START_HINT = 'Start writing here. Press Enter for a new paragraph, or Shift and Enter for a new line inside one, as in an address or a poem.';

type SaveState = 'saved' | 'saving' | 'unsaved' | 'error';
/** No document left unsaved. */
const NONE_FAILED: ReadonlyMap<string, string> = new Map();
/** What the middle of the Write screen shows: the text, or one of the planning views. */
type WriterMode = 'text' | 'outline' | 'cards' | 'bible';

export function WriterView() {
  const project = useStore((s) => s.project)!;
  const settings = useStore((s) => s.settings);
  const activeId = useStore((s) => s.activeDocId);
  const jump = useStore((s) => s.jump);
  const clearJump = useStore((s) => s.clearJump);
  const zen = useStore((s) => s.zen);
  const setZen = useStore((s) => s.setZen);
  const updateSettings = useStore((s) => s.updateSettings);
  const toast = useStore((s) => s.toast);
  const toastError = useStore((s) => s.toastError);
  // Documents whose last save failed, with the reason. They stay listed after another document is opened, and after
  // leaving Write, until each is saved (state/failedSaves.ts); their words are kept on this computer until then.
  const failedAll = useFailedSaves((s) => s.failed);
  const failedBook = useFailedSaves((s) => s.bookDir);
  const failed = failedBook === project.dir ? failedAll : NONE_FAILED;
  const closeBook = useStore((s) => s.closeBook);
  const rev = useStore((s) => s.rev);

  const editor = useRef<EditorHandle | null>(null);
  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  const [stats, setStats] = useState<EditorStats>({ words: 0, characters: 0, selectionWords: 0 });
  const [saveState, setSaveState] = useState<{ state: SaveState; message?: string }>({ state: 'saved' });
  const [suggesting, setSuggesting] = useState(false);
  const [tab, setTab] = useState<InspectorTab>('details');
  const host = useStore((s) => s.host);
  const library = useStore((s) => s.library);
  // Typed passages show in the typewriter face the book prints them in.
  const typedFont = project.book.design.typedFont;
  useEffect(() => { void loadTypedFont(host, typedFont); }, [host, typedFont]);
  const [misspelled, setMisspelled] = useState<Set<string>>(new Set());
  const [spellStatus, setSpellStatus] = useState<SpellStatus>({ language: '', ready: false });
  const [spellMenu, setSpellMenu] = useState<{ word: string; from: number; to: number; x: number; y: number; suggestions: string[] | null } | null>(null);
  // In a narrow (or zoomed in) window the inspector opens over the text, so it starts closed there.
  const [showInspector, setShowInspector] = useState(() => typeof window === 'undefined' || window.innerWidth > 900);
  const [text, setText] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [ready, setReady] = useState(false);
  const [log, setLog] = useState<WritingLog | null>(null);
  const textTimer = useRef<number | null>(null);
  const [mode, setModeState] = useState<WriterMode>('text');
  // Split screen: undefined means closed, null means open with no document chosen yet.
  const [splitId, setSplitId] = useState<string | null | undefined>(undefined);
  const [splitRefresh, setSplitRefresh] = useState(0);
  // Bumped when the story bible changes, so the spellchecker learns new names.
  const [bibleRev, setBibleRev] = useState(0);
  const selectDocInStore = useStore((s) => s.selectDoc);
  const session = useRef({ startTotal: -1, lastLogged: -1, lastTick: Date.now(), activeMs: 0, lastTyped: 0, started: false });

  const node: BinderNode | null = useMemo(() => (activeId ? findNode(project.binder, activeId) : null), [project, activeId, rev]);
  // The text that is open: the chosen item, or the only scene of a chapter made of one scene.
  const editNode: BinderNode | null = useMemo(() => onlySceneOf(node) ?? node, [node]);
  // A page built automatically from the book details is never edited here, even when it has text from a time it was written by hand.
  const writable = Boolean(editNode?.file && !editNode.generated);
  const editId = writable ? editNode!.id : null;
  const editIdRef = useRef(editId);
  editIdRef.current = editId;
  // Where the open text sits in the book, for the header: "The Crossing, The River".
  const docPath = useMemo(() => (node ? placeInBook(project.binder, node.id) : []), [project, node, rev]);
  // Ctrl or Cmd + F and Ctrl or Cmd + Shift + H open the Search tab.
  const [find, setFind] = useState<{ query: string; n: number; scope: 'doc' | 'book' } | null>(null);
  const openFind = useCallback((query: string, scope: 'doc' | 'book') => {
    setShowInspector(true);
    setTab('search');
    setFind((f) => ({ query, scope, n: (f?.n ?? 0) + 1 }));
  }, []);
  const [pictureForm, setPictureForm] = useState<(PictureForm & { line?: number }) | null>(null);
  // After "Insert the picture" or "Remove", the cursor goes back into the text (not to the button that opened the form).
  const textAfterPicture = useRef(false);
  const pictureUrls = useRef(new Map<string, string>());
  useEffect(() => {
    const urls = pictureUrls.current;
    return () => {
      for (const u of urls.values()) URL.revokeObjectURL(u);
      urls.clear();
    };
  }, [project]);
  const pictures: PictureHooks = useMemo(
    () => ({
      load: async (src) => {
        const kept = pictureUrls.current.get(src);
        if (kept) return kept;
        try {
          const bytes = await host.readBinary(project.path(src));
          const type = /\.png$/i.test(src) ? 'image/png' : 'image/jpeg';
          const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type }));
          pictureUrls.current.set(src, url);
          return url;
        } catch {
          return null;
        }
      },
      open: (line, picture) => setPictureForm({ picture, editing: true, line }),
    }),
    [host, project],
  );

  // Word counts for every document, loaded once per book and kept up to date from the editor.
  useEffect(() => {
    let alive = true;
    void project.wordCounts().then((c) => alive && setCounts(c));
    void project.readWritingLog().then((l) => alive && setLog(l));
    return () => {
      alive = false;
    };
  }, [project, reloadKey]);

  const manuscriptTotal = useMemo(() => {
    let total = 0;
    const body = project.binder.roots.find((r) => r.role === 'body');
    if (body) {
      walkBinder([body], (n) => {
        if (n.include === false) return false;
        if (n.file) total += counts.get(n.id) ?? 0;
      });
    }
    return total;
  }, [project, counts, rev]);

  const onStats = useCallback(
    (s: EditorStats) => {
      setStats(s);
      session.current.lastTyped = Date.now();
      if (editId) {
        setCounts((prev) => {
          if (prev.get(editId) === s.words) return prev;
          const next = new Map(prev);
          next.set(editId, s.words);
          return next;
        });
      }
    },
    [editId],
  );

  // Writing log: every 20 seconds, record today's progress if the total changed.
  const totalRef = useRef(manuscriptTotal);
  totalRef.current = manuscriptTotal;
  useEffect(() => {
    const tick = window.setInterval(() => {
      const s = session.current;
      const now = Date.now();
      // Time counts as writing time while keys were pressed in the last minute.
      if (now - s.lastTyped < 60_000) s.activeMs += now - s.lastTick;
      s.lastTick = now;
      const total = totalRef.current;
      if (s.startTotal < 0) {
        if (counts.size === 0) return;
        s.startTotal = total;
        s.lastLogged = total;
        return;
      }
      if (total !== s.lastLogged) {
        const minutes = s.activeMs / 60000;
        s.activeMs = 0;
        const first = !s.started;
        s.started = true;
        s.lastLogged = total;
        void project.logWriting(total, minutes, first).then(setLog).catch(() => undefined);
      }
    }, 20_000);
    return () => window.clearInterval(tick);
  }, [project, counts.size]);

  // Jump to a search hit or a validation message once the right document is open.
  useEffect(() => {
    if (!jump || !ready || jump.nodeId !== editId) return;
    const view = editor.current?.view();
    if (!view) return;
    if (jump.line && jump.from === 0 && jump.to === 0) {
      const line = view.state.doc.line(Math.min(Math.max(1, jump.line), view.state.doc.lines));
      editor.current?.reveal(line.from, line.to);
    } else {
      editor.current?.reveal(jump.from, jump.to);
    }
    clearJump();
  }, [jump, ready, editId, clearJump]);

  useEffect(() => {
    setReady(false);
    setText('');
  }, [editId, reloadKey]);

  // Keyboard: Escape leaves distraction free mode, F11 or Ctrl/Cmd+Shift+F toggles it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && zen) setZen(false);
      if ((e.key === 'F11' || ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f'))) {
        e.preventDefault();
        setZen(!zen);
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        openFind('', 'book');
      }
      // Ctrl or Cmd + F away from the editor (the editor handles its own): the Search tab, never the browser's find bar.
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f' && !e.defaultPrevented) {
        e.preventDefault();
        openFind('', editIdRef.current ? 'doc' : 'book');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zen, setZen, openFind]);

  // Spelling: load the dictionary of the book's language, then check the open document after each pause in typing.
  const spelling = project.book.style.spelling;
  useEffect(() => {
    if (!settings.spellcheck) {
      setMisspelled(new Set());
      return;
    }
    let alive = true;
    void (async () => {
      const { resources } = await host.paths();
      const personal = await readPersonalWords(host, [...(library ? [joinPath(library.dir, 'dictionary.txt')] : []), project.path('metadata/dictionary.txt')]);
      // Names on the title page are never spelling mistakes.
      for (const c of project.book.contributors) personal.push(...c.name.split(/\s+/).filter((w) => w.length > 1));
      // Nor are the names in the story bible.
      personal.push(...bibleWords(project.bible));
      const status = await spellService.load(host, resources, library?.dir ?? null, spelling, personal);
      if (alive) setSpellStatus({ ...status });
    })();
    return () => {
      alive = false;
    };
  }, [host, library, project, spelling, settings.spellcheck, bibleRev]);
  useEffect(() => {
    if (!settings.spellcheck || !spellStatus.ready) return;
    let alive = true;
    void spellService.check(wordsOf(text)).then((wrong) => alive && setMisspelled(new Set(wrong)));
    return () => {
      alive = false;
    };
  }, [text, spellStatus, settings.spellcheck]);

  const options: ProseOptions = useMemo(
    () => ({ flagDashes: project.book.style.dashPolicy.mode !== 'allow', focusMode: settings.focusMode, entityNames: [], misspelled }),
    [project, settings.focusMode, rev, misspelled],
  );

  const openSpellMenu = (info: { word: string; from: number; to: number; x: number; y: number }) => {
    setSpellMenu({ ...info, suggestions: null });
    void spellService.suggest(info.word).then((list) => setSpellMenu((m) => (m && m.word === info.word ? { ...m, suggestions: list } : m)));
  };
  const acceptWord = async (word: string, scope: 'book' | 'library' | 'session') => {
    await spellService.add(word);
    setMisspelled((prev) => {
      const next = new Set(prev);
      next.delete(word);
      return next;
    });
    try {
      if (scope === 'book') await addPersonalWord(host, project.path('metadata/dictionary.txt'), word);
      if (scope === 'library' && library) await addPersonalWord(host, joinPath(library.dir, 'dictionary.txt'), word);
    } catch (e) {
      toastError('The word is accepted for now, but it could not be kept in the dictionary, so it will be marked again next time.', e);
    }
  };
  const spellItems = (): MenuItem[] => {
    if (!spellMenu) return [];
    const m = spellMenu;
    const items: MenuItem[] = [{ heading: m.suggestions === null ? 'Looking for suggestions...' : m.suggestions.length ? 'Did you mean' : 'No suggestions' }];
    for (const sug of m.suggestions ?? []) {
      items.push({ label: sug, onClick: () => editor.current?.view()?.dispatch({ changes: { from: m.from, to: m.to, insert: sug }, userEvent: 'input.spell' }) });
    }
    items.push({ separator: true });
    items.push({ label: `Add "${m.word}" to this book's dictionary`, onClick: () => void acceptWord(m.word, 'book') });
    items.push({ label: 'Add to my dictionary for all books', onClick: () => void acceptWord(m.word, 'library') });
    items.push({ label: 'Ignore until the app is closed', onClick: () => void acceptWord(m.word, 'session') });
    return items;
  };

  const insertFootnote = () => {
    const view = editor.current?.view();
    if (!view) return;
    const doc = view.state.doc.toString();
    let max = 0;
    for (const m of doc.matchAll(/\[\^(\d+)\]/g)) max = Math.max(max, Number(m[1]));
    const id = max + 1;
    const pos = view.state.selection.main.to;
    const tail = `${doc.endsWith('\n') ? '' : '\n'}\n[^${id}]: `;
    view.dispatch({
      changes: [{ from: pos, insert: `[^${id}]` }, { from: doc.length, insert: tail }],
      selection: { anchor: doc.length + `[^${id}]`.length + tail.length },
      scrollIntoView: true,
      userEvent: 'input.footnote',
    });
    view.focus();
  };

  /**
   * Wrap the selected paragraphs (or the paragraph holding the cursor: one
   * line, or lines joined by Shift + Enter) in a :::typed block, which the
   * book prints in a typewriter face. On an empty line it opens an empty
   * block and puts the cursor inside.
   */
  const insertTypedPassage = () => {
    const view = editor.current?.view();
    if (!view) return;
    const { state } = view;
    const doc = state.doc;
    const sel = state.selection.main;
    const blank = (n: number) => n < 1 || n > doc.lines || doc.line(n).text.trim() === '';
    let first = doc.lineAt(sel.from).number;
    let last = doc.lineAt(sel.empty ? sel.to : Math.max(sel.from, sel.to - 1)).number;
    if (sel.empty) {
      // No selection: take the paragraph around the cursor. Every line is a paragraph, unless it ends in a line break (Shift + Enter).
      const joined = (n: number) => n >= 1 && n <= doc.lines && /(?:\\| {2,})$/.test(doc.line(n).text);
      while (!blank(first - 1) && joined(first - 1)) first -= 1;
      while (!blank(last + 1) && joined(last)) last += 1;
    }
    const from = doc.line(first).from;
    const to = doc.line(last).to;
    const before = `${blank(first - 1) ? '' : '\n'}:::typed\n`;
    const after = `\n:::${blank(last + 1) ? '' : '\n'}`;
    const empty = doc.sliceString(from, to).trim() === '';
    if (empty) {
      view.dispatch({
        changes: { from, to, insert: `${before}${after}` },
        selection: { anchor: from + before.length },
        scrollIntoView: true,
        userEvent: 'input.typed',
      });
    } else {
      view.dispatch({
        changes: [{ from, insert: before }, { from: to, insert: after }],
        selection: { anchor: to + before.length },
        scrollIntoView: true,
        userEvent: 'input.typed',
      });
    }
    view.focus();
  };

  /** Ask for a PNG or JPEG file and copy it into the book's images folder. Resolves to its path in the book, or null. */
  const choosePictureFile = async (): Promise<string | null> => {
    const file = await host.ui?.pickFile('Choose a picture to put in the text (PNG or JPEG)', [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg'] }]);
    if (!file) return null;
    try {
      return (await addPictureToBook(project, file)).src;
    } catch (e) {
      toastError('The picture was not added.', e);
      return null;
    }
  };
  const insertPicture = async () => {
    const src = await choosePictureFile();
    if (src) setPictureForm({ picture: { src, alt: '', caption: '', width: 'full' }, editing: false });
  };
  /** Put the picture's line into the text: in place of the picture clicked, or on its own line after the cursor's line. */
  const savePicture = (picture: PictureSpec) => {
    const form = pictureForm;
    setPictureForm(null);
    const view = editor.current?.view();
    if (!view || !form) return;
    textAfterPicture.current = true;
    const doc = view.state.doc;
    const text = pictureLine(picture);
    if (form.editing && form.line && form.line <= doc.lines) {
      const line = doc.line(form.line);
      view.dispatch({ changes: { from: line.from, to: line.to, insert: text }, userEvent: 'input.picture' });
    } else {
      const line = doc.lineAt(view.state.selection.main.head);
      const insert = line.text.trim() === '' ? `${text}\n` : `\n${text}\n`;
      const from = line.text.trim() === '' ? line.from : line.to;
      view.dispatch({
        changes: { from, to: line.to, insert },
        selection: { anchor: from + insert.length },
        scrollIntoView: true,
        userEvent: 'input.picture',
      });
    }
  };
  const removePicture = () => {
    const form = pictureForm;
    setPictureForm(null);
    const view = editor.current?.view();
    if (!view || !form?.line || form.line > view.state.doc.lines) return;
    textAfterPicture.current = true;
    const doc = view.state.doc;
    const line = doc.line(form.line);
    const from = line.to < doc.length ? line.from : Math.max(0, line.from - 1);
    const to = line.to < doc.length ? line.to + 1 : line.to;
    view.dispatch({ changes: { from, to }, selection: { anchor: from }, userEvent: 'delete.picture' });
    toast('info', 'The picture was taken out of the text. Undo (Ctrl or Cmd + Z) puts it back; its file stays in the book\'s images folder.');
  };

  /* Saving that failed. Each document is followed on its own, by its id. */
  const titleOf = (id: string): string => {
    const n = findNode(project.binder, id);
    return n?.title || (n ? KIND_TITLES[n.kind] : '') || 'A document';
  };
  const forgetFailure = forgetFailedSave;
  const noteFailure = (id: string, message: string) => {
    const what = id === editIdRef.current
      ? 'This document could not be saved. Your text is still in the editor.'
      : `"${titleOf(id)}" could not be saved. The words you typed in it are kept on this computer until it is.`;
    // "Try again" works from any screen: from the editor while it shows the document, else from the copy on this computer.
    noteFailedSave(project.dir, id, message, toastError(what, message, { action: { label: 'Try again', run: () => void retryFailedSave(id) } }));
  };
  /**
   * Save a document whose save failed: the open one from the editor, any other
   * from the copy of its words kept on this computer. True when it is saved.
   */
  const retrySave = async (id: string): Promise<boolean> => {
    const open = id === editIdRef.current ? editor.current : null;
    if (open) {
      const ok = open.offering() ? await open.putBack() : await open.flush();
      if (ok) forgetFailure(id);
      return ok;
    }
    const problem = await saveFromCopy(id);
    if (problem !== null) noteFailure(id, problem);
    return problem === null;
  };
  const retryAll = retryFailedSaves;
  // While Write shows, a save is tried again from the editor for the open document. Closing the window tries every
  // one again and stays open while one still fails, whichever screen is showing (state/failedSaves.ts).
  const retrySaveRef = useRef(retrySave);
  retrySaveRef.current = retrySave;
  useEffect(() => {
    setSaveAgain((id) => retrySaveRef.current(id));
    return () => setSaveAgain(null);
  }, []);
  const onSaveState = (state: SaveState, info: SaveInfo) => {
    if (info.nodeId === editIdRef.current) setSaveState({ state, message: info.message });
    if (state === 'error') noteFailure(info.nodeId, info.message ?? '');
    // A document opened with its unsaved words offered back stays "Not saved" until they are put back or left out.
    else if (state === 'saved' && !info.loaded?.offered) forgetFailure(info.nodeId);
  };
  /** Close the book once everything is saved. */
  const closeTheBook = async () => {
    const saved = (await editor.current?.flush()) ?? true;
    if (!saved || !(await retryAll())) {
      const names = [...failedNow(project.dir).keys()].map((id) => `"${titleOf(id)}"`);
      toast('fail', `The book is still open, because ${names.length ? names.join(' and ') : 'a document'} could not be saved. Press Try again in the message about it, or close the book anyway: the words are kept on this computer and offered back when the document is opened again.`, {
        action: { label: 'Close the book anyway', run: () => closeBook() },
      });
      return;
    }
    await closeBook();
  };
  // The documents not saved, other than the open one (which has its own sign).
  const othersFailed = [...failed.keys()].filter((id) => id !== editId);
  const openFailed = Boolean(editId && failed.has(editId)) || saveState.state === 'error';

  const today = isoDate();
  const todayWords = log?.days.find((d) => d.date === today)?.words ?? 0;
  const goal = project.book.targets.dailyWords;
  const streak = log ? writingStreak(log, goal, today) : 0;
  const themeNext = settings.theme === 'light' ? 'sepia' : settings.theme === 'sepia' ? 'dark' : 'light';
  const ThemeIcon = settings.theme === 'light' ? Sun : settings.theme === 'sepia' ? Coffee : Moon;
  // Choosing a document anywhere (the binder, a search result, a check) brings the text back.
  const lastActive = useRef(activeId);
  useEffect(() => {
    if (lastActive.current !== activeId || jump) setModeState('text');
    lastActive.current = activeId;
  }, [activeId, jump]);

  /** Leave the text only after it is safely saved. */
  const setMode = async (next: WriterMode) => {
    if (next === mode) return;
    if (mode === 'text') await editor.current?.flush();
    if (next !== 'text') void project.wordCounts().then(setCounts);
    setModeState(next);
  };
  /** Open a document from a planning view: a chapter opens at its first document. */
  const openFromPlan = (id: string, at?: number) => {
    const target = findNode(project.binder, id);
    if (!target) return;
    const doc = target.file ? target : textNodes({ ...project.binder, roots: [target] })[0];
    if (!doc) {
      toast('info', 'There is no text in this part of the book yet. Add a document in the binder.');
      return;
    }
    selectDocInStore(doc.id, at !== undefined ? { nodeId: doc.id, from: at, to: at } : undefined);
    setModeState('text');
  };
  const swapSplit = async () => {
    if (!splitId || !editNode) return;
    await editor.current?.flush();
    const previous = editNode.id;
    selectDocInStore(splitId);
    setSplitId(previous);
    setSplitRefresh((n) => n + 1);
  };

  const editorStyle = {
    '--editor-font': editorFontStack(settings.editorFont),
    ...editorEmphasisVars(settings.editorFont),
    '--editor-typed-font': editorFontStack(typedFont),
    '--editor-size': `${settings.editorFontSizePx}px`,
    '--editor-width': `${settings.editorWidthEm}em`,
  } as React.CSSProperties;

  return (
    <>
      <div className="topbar">
        <BookTitle />
        <div className="grow" />
        <Seg<WriterMode> value={mode} onChange={(m) => void setMode(m)} options={[
          { value: 'text', label: 'Write', title: 'Write and edit the text' },
          { value: 'outline', label: 'Outline', title: 'Every chapter and scene in a table, with synopsis, status and targets' },
          { value: 'cards', label: 'Cards', title: 'Index cards you can drag into a new order' },
          { value: 'bible', label: 'Story bible', title: 'Characters, places, things and events' },
        ]} />
        <span className="sub">{fmtNumber(manuscriptTotal)} words in the manuscript</span>
        <button className="btn ghost small" onClick={() => void closeTheBook()}>Close book</button>
      </div>
      <div className="content">
        <div className="writer">
          <Binder counts={counts} />
          {mode === 'outline' && <OutlineView counts={counts} onOpen={openFromPlan} />}
          {mode === 'cards' && <CorkboardView counts={counts} onOpen={openFromPlan} />}
          {mode === 'bible' && <BibleView onOpen={openFromPlan} onChanged={() => setBibleRev((n) => n + 1)} />}
          {mode === 'text' && <div className="pane editor-pane" style={editorStyle}>
            <div className="editor-toolbar">
              <span className="doc-title" title={docPath.length > 1 ? `Open: ${docPath.join(', ')}` : undefined}>
                {docPath.length === 0 ? (
                  'No document selected'
                ) : (
                  <>
                    {docPath.length > 1 && <span className="doc-path">{docPath.slice(0, -1).join(', ')},&nbsp;</span>}
                    <span className="doc-name">{docPath[docPath.length - 1]}</span>
                  </>
                )}
              </span>
              <div className="grow" />
              {writable && (
                <>
                  <button aria-label="Italic (Ctrl or Cmd + I)" className="btn ghost icon" title="Italic (Ctrl or Cmd + I)" onClick={() => editor.current?.wrapSelection('*', '*')}><Italic size={15} /></button>
                  <button aria-label="Bold (Ctrl or Cmd + B)" className="btn ghost icon" title="Bold (Ctrl or Cmd + B)" onClick={() => editor.current?.wrapSelection('**', '**')}><Bold size={15} /></button>
                  <button aria-label="Footnote" className="btn ghost icon" title="Footnote: a number here, and its text at the end of this document" onClick={insertFootnote}><Superscript size={15} /></button>
                  <button aria-label="Insert a picture" className="btn ghost icon" title="Insert a picture" onClick={() => void insertPicture()}><ImagePlus size={15} /></button>
                  <button aria-label="Scene break" className="btn ghost icon" title="Scene break" onClick={() => editor.current?.insert('\n\n***\n\n')}><Minus size={15} /></button>
                  <button aria-label="Typed passage: print the selected paragraphs in a typewriter face, for a letter, a note or a document" className="btn ghost icon" title="Typed passage: print the selected paragraphs in a typewriter face, for a letter, a note or a document" onClick={insertTypedPassage}><Keyboard size={15} /></button>
                  <button aria-label="Comment on the selection" className="btn ghost icon" title="Comment on the selection" onClick={() => editor.current?.wrapSelection('', '{>><<}')}><MessageSquarePlus size={15} /></button>
                  <button aria-label="Highlight (for quote cards)" className="btn ghost icon" title="Highlight (for quote cards)" onClick={() => editor.current?.wrapSelection('{==', '==}')}><Highlighter size={15} /></button>
                  <span style={{ width: 8 }} />
                  <button className={`btn small${suggesting ? ' on' : ''}`} title="Record your edits as tracked changes" onClick={() => setSuggesting(!suggesting)}>
                    <SquarePen size={14} /> Suggest
                  </button>
                </>
              )}
              <button aria-label="Focus: dim everything except the paragraph you are writing" className={`btn ghost icon${settings.focusMode ? ' on' : ''}`} title="Focus: dim everything except the paragraph you are writing" onClick={() => void updateSettings({ focusMode: !settings.focusMode })}><Focus size={15} /></button>
              <button aria-label="Typewriter scrolling: keep the line you are typing in the middle" className={`btn ghost icon${settings.typewriterScrolling ? ' on' : ''}`} title="Typewriter scrolling: keep the line you are typing in the middle" onClick={() => void updateSettings({ typewriterScrolling: !settings.typewriterScrolling })}><Pilcrow size={15} /></button>
              <button aria-label={`Theme: ${settings.theme}. Click for ${themeNext}.`} className="btn ghost icon" title={`Theme: ${settings.theme}. Click for ${themeNext}.`} onClick={() => void updateSettings({ theme: themeNext })}><ThemeIcon size={15} /></button>
              <button aria-label="Distraction free writing (F11, Escape to leave)" className="btn ghost icon" title="Distraction free writing (F11, Escape to leave)" onClick={() => setZen(!zen)}>{zen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
              <button aria-label="Split screen: keep a second document in view while you write" className={`btn ghost icon${splitId !== undefined ? ' on' : ''}`} title="Split screen: keep a second document in view while you write" onClick={() => setSplitId(splitId === undefined ? null : undefined)}><Columns2 size={15} /></button>
              <button aria-label="Show or hide the inspector" className={`btn ghost icon${showInspector ? ' on' : ''}`} title="Show or hide the inspector" onClick={() => setShowInspector(!showInspector)}><PanelRight size={15} /></button>
            </div>
            {writable && editNode ? (
              <MarkdownEditor
                key={`${editNode.id}:${reloadKey}`}
                ref={editor}
                project={project}
                nodeId={editNode.id}
                placeholder={editNode.kind === 'dedication' ? 'For ...' : START_HINT}
                pictures={pictures}
                onFind={(selected) => openFind(selected, 'doc')}
                autosaveMs={Math.max(500, settings.autosaveSeconds * 1000)}
                typewriter={settings.typewriterScrolling}
                suggesting={suggesting}
                rightToLeft={readingDirection(project.book.language) === 'rtl'}
                options={options}
                onStats={onStats}
                onSaveState={onSaveState}
                onTextChanged={(t) => {
                  if (textTimer.current) window.clearTimeout(textTimer.current);
                  textTimer.current = window.setTimeout(() => setText(t), 350);
                }}
                onReady={() => {
                  setReady(true);
                  setText(editor.current?.getText() ?? '');
                }}
                onMisspelledMenu={openSpellMenu}
              />
            ) : (
              <NodeInfo node={node} />
            )}
            <div className="statusbar">
              {writable && editNode && (
                <>
                  <span>{fmtNumber(stats.words)} words{stats.selectionWords > 0 ? ` (${fmtNumber(stats.selectionWords)} selected)` : ''}</span>
                  {editNode.target ? <span>target {fmtNumber(editNode.target)}</span> : null}
                </>
              )}
              <span className="grow" />
              <span title="Words written today in this book">
                Today {todayWords >= 0 ? '+' : ''}{fmtNumber(todayWords)}{goal > 0 ? ` of ${fmtNumber(goal)}` : ''}
              </span>
              {goal > 0 && <div className="progress" title="Daily goal"><div style={{ width: `${Math.max(0, Math.min(100, (todayWords / goal) * 100))}%` }} /></div>}
              {streak > 0 && <span title="Days in a row on which you met your goal"><Flame size={12} style={{ verticalAlign: -2 }} /> {streak} day{streak === 1 ? '' : 's'}</span>}
              {othersFailed.length > 0 && (
                <button
                  type="button"
                  className="save-sign fail"
                  title={`${othersFailed.map((id) => `"${titleOf(id)}"`).join(', ')} could not be saved. The words are kept on this computer. Press to try again.`}
                  onClick={() => void retryAll()}
                >
                  Not saved: {othersFailed.length === 1 ? titleOf(othersFailed[0]) : `${othersFailed.length} documents`}
                </button>
              )}
              {writable && editId && openFailed && (
                <button
                  type="button"
                  className="save-sign fail"
                  title="This document could not be saved. Your text is still in the editor. Press to try again."
                  onClick={() => void retrySave(editId)}
                >
                  Not saved
                </button>
              )}
              {writable && !openFailed && (
                <span
                  className={saveState.state === 'saved' ? 'saved' : 'saving'}
                  title={saveState.state === 'unsaved' ? 'Your words are saved a moment after you stop typing. Until then a copy is kept on this computer.' : undefined}
                >
                  {saveState.state === 'saved' ? 'Saved' : saveState.state === 'saving' ? 'Saving...' : 'Saving soon'}
                </span>
              )}
            </div>
          </div>}
          {mode === 'text' && splitId !== undefined && !zen && (
            <ReferencePane docId={splitId} activeId={editNode?.id ?? null} fontFamily={editorFontStack(settings.editorFont)} fontSizePx={settings.editorFontSizePx}
              onPick={(id) => setSplitId(id || null)} onSwap={() => void swapSplit()} onClose={() => setSplitId(undefined)} refreshKey={splitRefresh} />
          )}
          {mode === 'text' && showInspector && (
            <Inspector node={node} doc={writable ? editNode : null} find={find} tab={tab} onTab={setTab} editor={editor} text={text} words={stats.words} onReload={() => setReloadKey((k) => k + 1)} misspelled={misspelled} spellStatus={spellStatus} selectionWords={stats.selectionWords} />
          )}
          {spellMenu && <Menu x={spellMenu.x} y={spellMenu.y} items={spellItems()} onClose={() => setSpellMenu(null)} />}
          {pictureForm && (
            <PictureDialog
              form={pictureForm}
              onSave={savePicture}
              onRemove={removePicture}
              onChooseFile={choosePictureFile}
              onClose={() => setPictureForm(null)}
              returnFocus={() => {
                if (!textAfterPicture.current) return false;
                textAfterPicture.current = false;
                const view = editor.current?.view();
                if (!view) return false;
                view.focus();
                view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head) });
                return true;
              }}
            />
          )}
        </div>
      </div>
    </>
  );
}

/** Shown in place of the editor for items that have no text of their own. */
function NodeInfo({ node }: { node: BinderNode | null }) {
  const project = useStore((s) => s.project)!;
  const selectDoc = useStore((s) => s.selectDoc);
  const touch = useStore((s) => s.touch);
  if (!node) {
    return (
      <div className="editor-host">
        <div className="empty grow"><h2>Choose a document</h2><p>Pick a chapter or scene in the binder to start writing.</p></div>
      </div>
    );
  }
  const firstChild = node.children?.find((c) => c.file);
  const scenes = node.children?.length ?? 0;
  const handWritten = Boolean(node.file);
  return (
    <div className="editor-host">
      <div className="empty grow" style={{ maxWidth: 520, margin: '0 auto' }}>
        <h2>{node.title || KIND_TITLES[node.kind]}</h2>
        {node.generated ? (
          <>
            <p className="notice info built-page-note" role="note">
              {node.kind === 'toc'
                ? 'This page is built automatically from the titles of your chapters, with page numbers in print and links in the ebook. It updates itself for every format you export.'
                : node.kind === 'index'
                  ? 'This page is built automatically when you export. It updates itself for every format.'
                  : 'This page is built automatically from your book details (title, author, imprint, ISBN, edition). It updates itself for every format you export.'}
              {handWritten ? ' The text you wrote for it earlier is kept, but not printed while the page is built automatically.' : ''}
            </p>
            {node.kind !== 'toc' && node.kind !== 'index' && (
              <button className="btn" onClick={async () => { await project.setGenerated(node.id, false); touch(); selectDoc(node.id); }}>
                {handWritten ? 'Write this page by hand instead (bring back your text)' : 'Write this page by hand instead'}
              </button>
            )}
          </>
        ) : node.type === 'part' ? (
          <p>A part groups chapters and gets its own title page. Drag chapters onto it in the binder, or right click it to add one.</p>
        ) : node.type === 'chapter' ? (
          scenes === 0 ? (
            <p>This chapter has no text yet. Right click it in the binder and choose "New scene in this chapter".</p>
          ) : (
            <>
              <p>This chapter is made of {scenes} scenes. Each scene is its own piece of text that you can move about in the binder; a scene break is printed between them.</p>
              {firstChild && <button className="btn primary" onClick={() => selectDoc(firstChild.id)}>Open the first scene</button>}
            </>
          )
        ) : (
          <p>This item has no text.</p>
        )}
      </div>
    </div>
  );
}
