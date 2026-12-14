/**
 * The manuscript editor: CodeMirror showing one Markdown document of the book.
 * Saving is automatic (a short pause after typing, when the window loses
 * focus, before another document is opened, and before the window closes).
 * The save itself is crash safe and snapshots are taken by the engine's
 * project store. Between saves a copy of the text is kept on this computer
 * (unsaved.ts), and offered back if the app stopped before it was saved.
 *
 * Enter starts a new paragraph; Shift+Enter a new line inside the paragraph.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView, drawSelection, keymap, placeholder as placeholderText } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { countWords, maskMarkdown, type Project } from '@borderless/core';
import {
  baseTheme, directionCompartment, focusClass, markdownSupport, pictureField, pictureHooks, proseDecorations, proseOptions, proseOptionsCompartment, quietMarks, rightToLeftText,
  suggestingCompartment, suggestingFilter, typewriterCompartment, typewriterScrolling, type PictureHooks, type ProseOptions,
} from './extensions';
import { pasteHandler } from './paste';
import { wrapChange } from './wrap';
import { dropUnsavedCopy, keepUnsavedCopy, readUnsavedCopy } from './unsaved';
import { saveBeforeClose } from './closeGuard';
import { fmtNumber } from '../ui/kit';
import { useStore } from '../state/store';

export interface EditorStats {
  words: number;
  characters: number;
  selectionWords: number;
}

/** Which document a save report is about, and how it came about. */
export interface SaveInfo {
  nodeId: string;
  /** The reason a save failed. */
  message?: string;
  /** The document was just opened. `offered`: words kept from an earlier failed save are offered back ("Put them back"). */
  loaded?: { offered: boolean };
  /** The owner chose "Leave them out" for the words offered back. */
  leftOut?: boolean;
}

export interface EditorHandle {
  /** Write any unsaved text to disk now. Resolves to true when the text on disk is the text in the editor. */
  flush(): Promise<boolean>;
  view(): EditorView | null;
  /** Replace the whole document (used by accept/reject and the typography cleaner). One undo step. */
  setText(text: string): void;
  getText(): string;
  wrapSelection(before: string, after: string): void;
  insert(text: string): void;
  reveal(from: number, to: number): void;
  focus(): void;
  /** True while words kept from an earlier save that failed are offered back ("Put them back"). */
  offering(): boolean;
  /** Put the words offered back into the document and save it. Resolves to true when saved. */
  putBack(): Promise<boolean>;
}

interface Props {
  project: Project;
  nodeId: string;
  autosaveMs: number;
  typewriter: boolean;
  suggesting: boolean;
  /** True for a book in a language written from right to left (Arabic, Hebrew, Persian, Urdu). */
  rightToLeft?: boolean;
  options: ProseOptions;
  onStats(stats: EditorStats): void;
  /** How saving goes. Reports can come for a document after another one is opened (its last save, as it closes). */
  onSaveState(state: 'saved' | 'saving' | 'unsaved' | 'error', info: SaveInfo): void;
  onTextChanged?(text: string): void;
  /** Called once the document is loaded and shown. */
  onReady?(): void;
  /** Right click on a word the spell checker marked. Position is in window coordinates. */
  onMisspelledMenu?(info: { word: string; from: number; to: number; x: number; y: number }): void;
  /** Grey hint shown while the document is empty. */
  placeholder?: string;
  /** Showing pictures under their lines, and opening a picture's form. */
  pictures?: PictureHooks;
  /** Ctrl or Cmd + F: find in this document (the Search tab), starting with the selected words. */
  onFind?(selected: string): void;
}

/** CodeMirror's own find bar is not used: Ctrl or Cmd + F opens the Search tab instead (onFind). */
const FIND_KEYS = new Set(['Mod-f', 'F3', 'Mod-g', 'Shift-F3', 'Shift-Mod-g', 'Escape']);
const keptSearchKeys = searchKeymap.filter((k) => !FIND_KEYS.has(k.key ?? ''));

/** Shift+Enter: a new line inside the paragraph (a backslash at the end of the line), for an address or a poem. */
const lineBreakInParagraph = (view: EditorView) => {
  view.dispatch(view.state.replaceSelection('\\\n'), { userEvent: 'input.type', scrollIntoView: true });
  return true;
};

/** Italic, bold and the other marks; pressing again ends them (see wrap.ts). */
const wrapWith = (before: string, after: string) => (view: EditorView) => {
  view.dispatch(wrapChange(view.state, before, after));
  return true;
};

export const MarkdownEditor = forwardRef<EditorHandle, Props>(function MarkdownEditor(props, ref) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const dirty = useRef(false);
  const saveTimer = useRef<number | null>(null);
  const statsTimer = useRef<number | null>(null);
  const loadedFor = useRef<string | null>(null);

  const copyTimer = useRef<number | null>(null);
  /** Text that came back from an earlier session that was not saved, waiting for "Put them back" or "Leave them out". */
  const [recovered, setRecovered] = useState<{ text: string; words: number; fileChanged: boolean } | null>(null);
  const recoveredRef = useRef(false);

  /** Keep the copy on this computer now (no waiting), unless an older copy is still being offered back. */
  const keepCopyNow = () => {
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = null;
    const view = viewRef.current;
    const nodeId = loadedFor.current;
    if (!view || !nodeId || !dirty.current || recoveredRef.current) return;
    keepUnsavedCopy(propsRef.current.project, nodeId, view.state.doc.toString());
  };

  /** The save being written now, if any. */
  const writing = useRef<Promise<boolean> | null>(null);

  /** Save now. True when the text on disk is the text in the editor. */
  const save = async (): Promise<boolean> => {
    // A save already under way (leaving the editor starts one) is waited for, so its result is not taken for granted.
    const running = writing.current;
    if (running) {
      const ok = await running;
      if (!dirty.current) return ok;
    }
    const view = viewRef.current;
    const nodeId = loadedFor.current;
    if (!view || !nodeId || !dirty.current) return true;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const text = view.state.doc.toString();
    dirty.current = false;
    propsRef.current.onSaveState('saving', { nodeId });
    const job = (async () => {
      try {
        await propsRef.current.project.writeDoc(nodeId, text);
        if (!dirty.current) {
          propsRef.current.onSaveState('saved', { nodeId });
          if (!recoveredRef.current) dropUnsavedCopy(propsRef.current.project, nodeId);
        }
        return true;
      } catch (e) {
        dirty.current = true;
        keepCopyNow();
        propsRef.current.onSaveState('error', { nodeId, message: e instanceof Error ? e.message : String(e) });
        return false;
      }
    })();
    writing.current = job;
    try {
      return await job;
    } finally {
      if (writing.current === job) writing.current = null;
    }
  };

  const reportStats = (state: EditorState) => {
    const text = state.doc.toString();
    const { from, to } = state.selection.main;
    propsRef.current.onStats({
      words: countWords(maskMarkdown(text)),
      characters: text.length,
      selectionWords: from === to ? 0 : countWords(maskMarkdown(state.sliceDoc(from, to))),
    });
  };

  useImperativeHandle(ref, () => ({
    flush: () => save(),
    view: () => viewRef.current,
    getText: () => viewRef.current?.state.doc.toString() ?? '',
    setText: (text) => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, userEvent: 'input.replace' });
    },
    wrapSelection: (before, after) => {
      if (viewRef.current) wrapWith(before, after)(viewRef.current);
      viewRef.current?.focus();
    },
    insert: (text) => {
      const view = viewRef.current;
      if (!view) return;
      const { from, to } = view.state.selection.main;
      view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: 'input.insert', scrollIntoView: true });
      view.focus();
    },
    reveal: (from, to) => {
      const view = viewRef.current;
      if (!view) return;
      const max = view.state.doc.length;
      const a = Math.min(from, max);
      const b = Math.min(to, max);
      view.dispatch({ selection: { anchor: a, head: b }, effects: EditorView.scrollIntoView(a, { y: 'center' }) });
      view.focus();
    },
    focus: () => viewRef.current?.focus(),
    offering: () => recoveredRef.current,
    putBack: () => putBack(),
  }));

  // Create the editor for a document; tear it down (after saving) when another document is chosen.
  useEffect(() => {
    let alive = true;
    const parent = hostRef.current!;
    const { project, nodeId } = props;

    void (async () => {
      const text = await project.readDoc(nodeId);
      // Words typed before the app stopped, that never reached the file, are offered back. When the file was
      // written after them (on another computer, or put back from a backup), they are still offered, never
      // dropped unseen; the owner is told, and the saved text is kept in History before they go back in.
      const copy = readUnsavedCopy(project, nodeId);
      let offer: { text: string; words: number; fileChanged: boolean } | null = null;
      if (copy && copy.text !== text) {
        const node = project.node(nodeId);
        const stat = node.file ? await project.host.stat(project.docPath(node)).catch(() => null) : null;
        offer = { text: copy.text, words: countWords(maskMarkdown(copy.text)) - countWords(maskMarkdown(text)), fileChanged: Boolean(stat && stat.mtimeMs >= copy.at) };
      } else if (copy) {
        dropUnsavedCopy(project, nodeId);
      }
      return { text, offer };
    })().then(({ text, offer }) => {
      if (!alive) return;
      recoveredRef.current = Boolean(offer);
      setRecovered(offer);
      const hint = propsRef.current.placeholder;
      const state = EditorState.create({
        doc: text,
        extensions: [
          history(),
          drawSelection(),
          EditorView.lineWrapping,
          EditorState.allowMultipleSelections.of(false),
          search({ top: true }),
          highlightSelectionMatches({ minSelectionLength: 3 }),
          markdownSupport,
          baseTheme,
          proseOptionsCompartment.of(proseOptions.of(propsRef.current.options)),
          proseDecorations,
          quietMarks,
          pictureField,
          pictureHooks.of({
            load: (src) => propsRef.current.pictures?.load(src) ?? Promise.resolve(null),
            open: (line, picture) => propsRef.current.pictures?.open(line, picture),
          }),
          focusClass,
          typewriterCompartment.of(propsRef.current.typewriter ? typewriterScrolling : []),
          suggestingCompartment.of(propsRef.current.suggesting ? suggestingFilter : []),
          directionCompartment.of(propsRef.current.rightToLeft ? rightToLeftText : []),
          hint ? placeholderText(hint) : [],
          pasteHandler,
          keymap.of([
            { key: 'Mod-i', run: wrapWith('*', '*') },
            { key: 'Mod-b', run: wrapWith('**', '**') },
            { key: 'Mod-s', run: () => (void save(), true) },
            { key: 'Shift-Enter', run: lineBreakInParagraph },
            {
              key: 'Mod-f',
              run: (v) => {
                const { from, to } = v.state.selection.main;
                const selected = v.state.sliceDoc(from, to);
                propsRef.current.onFind?.(selected.includes('\n') ? '' : selected);
                return Boolean(propsRef.current.onFind);
              },
            },
            ...keptSearchKeys,
            ...historyKeymap,
            ...defaultKeymap,
          ]),
          EditorView.domEventHandlers({
            contextmenu: (event, view) => {
              const handler = propsRef.current.onMisspelledMenu;
              if (!handler) return false;
              const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
              if (pos === null) return false;
              const line = view.state.doc.lineAt(pos);
              for (const m of line.text.matchAll(/[\p{L}\p{M}]+(?:['\u2019][\p{L}\p{M}]+)*/gu)) {
                const from = line.from + m.index;
                const to = from + m[0].length;
                if (pos < from || pos > to) continue;
                const word = m[0].replace(/\u2019/g, "'");
                if (!propsRef.current.options.misspelled.has(word)) return false;
                event.preventDefault();
                handler({ word, from, to, x: event.clientX, y: event.clientY });
                return true;
              }
              return false;
            },
          }),
          EditorView.contentAttributes.of({ spellcheck: 'false', autocorrect: 'off', autocapitalize: 'sentences', 'aria-label': 'Manuscript text' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) {
              dirty.current = true;
              propsRef.current.onSaveState('unsaved', { nodeId });
              if (saveTimer.current) window.clearTimeout(saveTimer.current);
              saveTimer.current = window.setTimeout(() => void save(), propsRef.current.autosaveMs);
              // The copy on this computer follows every change (a few times a second at most while typing fast).
              if (!copyTimer.current) copyTimer.current = window.setTimeout(keepCopyNow, 150);
              propsRef.current.onTextChanged?.(u.state.doc.toString());
            }
            if (u.docChanged || u.selectionSet) {
              if (statsTimer.current) window.clearTimeout(statsTimer.current);
              statsTimer.current = window.setTimeout(() => reportStats(u.state), 220);
            }
          }),
          EditorView.domEventHandlers({ blur: () => void save() }),
        ],
      });
      const view = new EditorView({ state, parent });
      viewRef.current = view;
      // When the keyboard focus was lost on the way here (a new book made, an import finished), it goes into the text.
      const active = document.activeElement;
      if (!active || active === document.body) view.focus();
      loadedFor.current = nodeId;
      dirty.current = false;
      propsRef.current.onSaveState('saved', { nodeId, loaded: { offered: Boolean(offer) } });
      reportStats(state);
      propsRef.current.onReady?.();
    });

    // The page going away (a reload, or the browser closing): the copy is written at once, then a save is tried.
    const beforeUnload = () => {
      keepCopyNow();
      void save();
    };
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('pagehide', keepCopyNow);
    const unguard = saveBeforeClose(save);
    return () => {
      alive = false;
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('pagehide', keepCopyNow);
      unguard();
      keepCopyNow();
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = null;
      // Save what is in the editor before it goes away. The text is captured
      // now, so the save completes even though the view is destroyed below.
      const view = viewRef.current;
      const id = loadedFor.current;
      if (view && id && dirty.current) {
        const text = view.state.doc.toString();
        dirty.current = false;
        const offered = recoveredRef.current;
        // A failure is reported for this document by its id, so the screen keeps saying so after another one is open.
        void project.writeDoc(id, text).then(
          () => {
            if (!offered) dropUnsavedCopy(project, id);
            propsRef.current.onSaveState('saved', { nodeId: id });
          },
          (e) => propsRef.current.onSaveState('error', { nodeId: id, message: e instanceof Error ? e.message : String(e) }),
        );
      }
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      if (statsTimer.current) window.clearTimeout(statsTimer.current);
      view?.destroy();
      viewRef.current = null;
      loadedFor.current = null;
    };
    // The editor is rebuilt only when the document (or the book) changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.project, props.nodeId]);

  // Live settings: applied without rebuilding the editor (cursor and undo history stay).
  useEffect(() => {
    viewRef.current?.dispatch({ effects: proseOptionsCompartment.reconfigure(proseOptions.of(props.options)) });
  }, [props.options]);
  useEffect(() => {
    viewRef.current?.dispatch({ effects: typewriterCompartment.reconfigure(props.typewriter ? typewriterScrolling : []) });
  }, [props.typewriter]);
  useEffect(() => {
    viewRef.current?.dispatch({ effects: suggestingCompartment.reconfigure(props.suggesting ? suggestingFilter : []) });
  }, [props.suggesting]);
  useEffect(() => {
    viewRef.current?.dispatch({ effects: directionCompartment.reconfigure(props.rightToLeft ? rightToLeftText : []) });
  }, [props.rightToLeft]);

  const putBack = async (): Promise<boolean> => {
    const view = viewRef.current;
    const nodeId = loadedFor.current;
    if (!view || !nodeId || !recovered) return save();
    // The saved text is kept as a version first, so putting the words back can always be undone from History.
    try {
      await props.project.snapshotDoc(nodeId, 'before putting back unsaved words');
    } catch (e) {
      useStore.getState().toastError('The words were not put back, because a version of the saved text could not be kept first. Try again.', e);
      return false;
    }
    if (!viewRef.current || loadedFor.current !== nodeId) return false;
    recoveredRef.current = false;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: recovered.text }, userEvent: 'input.restore' });
    setRecovered(null);
    keepCopyNow();
    view.focus();
    return save();
  };
  const leaveOut = () => {
    const nodeId = loadedFor.current;
    recoveredRef.current = false;
    if (nodeId) dropUnsavedCopy(props.project, nodeId);
    setRecovered(null);
    keepCopyNow();
    if (nodeId) props.onSaveState('saved', { nodeId, leftOut: true });
    viewRef.current?.focus();
  };

  return (
    <>
      {recovered && (
        <div className="notice warn recovered-note" role="alert">
          <div className="grow">
            Some words you typed in this document earlier were not saved
            {recovered.words > 0 ? ` (${fmtNumber(recovered.words)} more word${recovered.words === 1 ? '' : 's'} than the saved text)` : ''}.
            {recovered.fileChanged ? ' The saved text was changed after that, perhaps on another computer or from a backup. ' : ' '}
            Put them back into this document? The saved text is kept in the History tab first.
          </div>
          <button className="btn small primary" onClick={() => void putBack()}>Put them back</button>
          <button className="btn small" onClick={leaveOut}>Leave them out</button>
        </div>
      )}
      <div className="editor-host" ref={hostRef} />
    </>
  );
});
