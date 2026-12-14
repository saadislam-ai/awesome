/**
 * CodeMirror extensions for manuscript editing. The document in the editor is
 * the Markdown file itself, so nothing is ever converted back and forth: what
 * is on screen is exactly what is saved.
 */
import { Compartment, EditorState, Facet, StateField, type Extension, type Range, type TransactionSpec } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { tags as t } from '@lezer/highlight';
import { parseCritic, readPictureLine, type PictureSpec } from '@borderless/core';
import { lineParagraphs } from './paragraphs';

/* ------------------------------------------------------------------ */
/* Markdown look                                                       */
/* ------------------------------------------------------------------ */

const markdownStyle = HighlightStyle.define([
  { tag: t.heading1, class: 'cm-md-heading cm-md-h1' },
  { tag: t.heading2, class: 'cm-md-heading cm-md-h2' },
  { tag: t.heading3, class: 'cm-md-heading cm-md-h3' },
  { tag: [t.heading4, t.heading5, t.heading6], class: 'cm-md-heading' },
  { tag: t.emphasis, class: 'cm-md-em' },
  { tag: t.strong, class: 'cm-md-strong' },
  { tag: t.quote, class: 'cm-md-quote' },
  { tag: t.monospace, class: 'cm-md-code' },
  { tag: [t.link, t.url], class: 'cm-md-link' },
  { tag: [t.processingInstruction, t.meta, t.contentSeparator], class: 'cm-md-mark' },
]);

export const markdownSupport: Extension = [markdown({ base: markdownLanguage, addKeymap: true, extensions: [lineParagraphs] }), syntaxHighlighting(markdownStyle)];

/* ------------------------------------------------------------------ */
/* Settings that can change while the editor is open                   */
/* ------------------------------------------------------------------ */

export interface ProseOptions {
  /** Highlight em and en dashes (and typed "--") when the house style avoids them. */
  flagDashes: boolean;
  /** Dim everything except the paragraph being written. */
  focusMode: boolean;
  /** Names from the story bible to underline in the text. */
  entityNames: string[];
  /** Misspelled words found by the spell checker, exactly as written (with plain apostrophes). */
  misspelled: Set<string>;
}

export const proseOptions = Facet.define<ProseOptions, ProseOptions>({
  combine: (values) => values[values.length - 1] ?? { flagDashes: false, focusMode: false, entityNames: [], misspelled: new Set() },
});

export const proseOptionsCompartment = new Compartment();
export const suggestingCompartment = new Compartment();
export const typewriterCompartment = new Compartment();

/* ------------------------------------------------------------------ */
/* Decorations                                                         */
/* ------------------------------------------------------------------ */

const SCENE_BREAK = /^\s{0,3}([*\-_])(\s*\1){2,}\s*$/;
const DIRECTIVE = /^:{2,3}[\w-]*/;
const FOOTNOTE_DEF = /^\[\^[^\]]+\]:/;
const FENCE_OPEN = /^\s{0,3}:{3,}\s*([\w-]+)/;
const FENCE_CLOSE = /^\s{0,3}:{3,}\s*$/;

/**
 * Line numbers inside :::typed passages (not the fences themselves), so the
 * editor can show them in the typewriter face the book prints them in.
 */
function typedLineNumbers(doc: EditorView['state']['doc']): Set<number> {
  return fencedLineNumbers(doc, ['typed', 'typewriter']);
}

/** Line numbers inside the named ::: blocks (not the fences themselves). */
function fencedLineNumbers(doc: EditorView['state']['doc'], names: string[]): Set<number> {
  const inside = new Set<number>();
  const text = doc.toString();
  if (!new RegExp(`:{3,}\\s*(${names.join('|')})\\b`).test(text)) return inside;
  let depth = 0;
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n).text;
    const open = FENCE_OPEN.exec(line);
    if (depth === 0) {
      if (open && names.includes(open[1])) depth = 1;
      continue;
    }
    if (FENCE_CLOSE.test(line)) {
      depth -= 1;
      continue;
    }
    if (open) depth += 1;
    inside.add(n);
  }
  return inside;
}
const WORD = /[\p{L}\p{M}]+(?:['\u2019][\p{L}\p{M}]+)*/gu;

const lineDeco = (cls: string) => Decoration.line({ class: cls });
const markDeco = (cls: string, attrs?: Record<string, string>) => Decoration.mark({ class: cls, attributes: attrs });
const delim = markDeco('cm-critic-delim');
const footnoteMark = markDeco('cm-fnref', { title: 'Footnote. Its text is at the end of this document.' });
/** A line that ends in a line break inside its paragraph (Shift+Enter): a backslash, or two spaces. */
const HARD_BREAK_END = /(?:\\| {2,})$/;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildDecorations(view: EditorView): DecorationSet {
  const opts = view.state.facet(proseOptions);
  const doc = view.state.doc;
  const decos: ReturnType<Decoration['range']>[] = [];
  const entityRe = opts.entityNames.length
    ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...opts.entityNames].sort((a, b) => b.length - a.length).map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, 'gu')
    : null;

  // Paragraph that holds the cursor (for focus mode). Every line is a paragraph, so this is the line,
  // with the lines it runs on to through a line break (a backslash or two spaces at the end).
  let paraFrom = -1;
  let paraTo = -1;
  if (opts.focusMode) {
    const head = view.state.selection.main.head;
    let line = doc.lineAt(head);
    paraFrom = line.from;
    paraTo = line.to;
    while (line.number > 1 && HARD_BREAK_END.test(doc.line(line.number - 1).text)) {
      line = doc.line(line.number - 1);
      paraFrom = line.from;
    }
    line = doc.lineAt(head);
    while (line.number < doc.lines && HARD_BREAK_END.test(line.text)) {
      line = doc.line(line.number + 1);
      paraTo = line.to;
    }
  }

  const typed = typedLineNumbers(doc);
  const verse = fencedLineNumbers(doc, ['verse', 'poem']);

  for (const { from, to } of view.visibleRanges) {
    // Extend to whole lines, and a little beyond so tokens that start off screen are still found.
    const start = doc.lineAt(Math.max(0, from - 2000)).from;
    const end = doc.lineAt(Math.min(doc.length, to + 2000)).to;
    const text = doc.sliceString(start, end);

    for (let pos = start; pos <= end; ) {
      const line = doc.lineAt(pos);
      if (SCENE_BREAK.test(line.text)) decos.push(lineDeco('cm-scene-break').range(line.from));
      else if (DIRECTIVE.test(line.text)) decos.push(lineDeco('cm-directive').range(line.from));
      else if (FOOTNOTE_DEF.test(line.text)) decos.push(lineDeco('cm-fndef').range(line.from));
      if (typed.has(line.number)) decos.push(lineDeco('cm-typed').range(line.from));
      // Lines that print as one paragraph or one poem get no paragraph space between them.
      if (verse.has(line.number) || (HARD_BREAK_END.test(line.text) && line.number < doc.lines)) decos.push(lineDeco('cm-runs-on').range(line.from));
      if (opts.focusMode && line.from >= paraFrom && line.to <= paraTo) decos.push(lineDeco('cm-active-para').range(line.from));
      pos = line.to + 1;
    }

    // Tracked changes, comments and highlights.
    const covered: [number, number][] = [];
    for (const s of parseCritic(text)) {
      const a = start + s.start;
      const b = start + s.end;
      covered.push([a, b]);
      if (b - a < 6) continue;
      decos.push(delim.range(a, a + 3), delim.range(b - 3, b));
      if (s.kind === 'insert') decos.push(markDeco('cm-critic-ins').range(a + 3, b - 3));
      else if (s.kind === 'delete') decos.push(markDeco('cm-critic-del').range(a + 3, b - 3));
      else if (s.kind === 'highlight') decos.push(markDeco('cm-critic-highlight').range(a + 3, b - 3));
      else if (s.kind === 'comment') decos.push(markDeco('cm-critic-comment').range(a + 3, b - 3));
      else if (s.kind === 'substitute') {
        const mid = a + 3 + s.text.length;
        if (mid > a + 3) decos.push(markDeco('cm-critic-del').range(a + 3, mid));
        decos.push(delim.range(mid, mid + 2));
        if (b - 3 > mid + 2) decos.push(markDeco('cm-critic-ins').range(mid + 2, b - 3));
      }
      if (s.endWithMeta > s.end) {
        const m0 = start + s.end;
        const m1 = start + s.endWithMeta;
        // A bare signature ("who suggested this") is drawn small, so a passage with many changes stays readable.
        decos.push(markDeco(s.note ? 'cm-critic-comment' : 'cm-critic-sign').range(m0, m1));
        covered.push([m0, m1]);
      }
    }

    for (const m of text.matchAll(/\[\^[^\]\n]+\](?!:)/g)) decos.push(footnoteMark.range(start + m.index, start + m.index + m[0].length));
    for (const m of text.matchAll(/:(?:index|idx)\[[^\]\n]*\]/g)) decos.push(markDeco('cm-indexmark').range(start + m.index, start + m.index + m[0].length));
    if (opts.flagDashes) {
      for (const m of text.matchAll(/[\u2013\u2014]|(?<![-{~>+<=])-{2,3}(?![-}~>+<=])/g)) {
        const a = start + m.index;
        // "--" inside CriticMarkup braces is markup, not a dash.
        if (covered.some(([x, y]) => (a >= x && a < x + 3) || (a >= y - 3 && a < y))) continue;
        if (SCENE_BREAK.test(doc.lineAt(a).text)) continue;
        decos.push(markDeco('cm-dash-flag', { title: 'Dash (your house style avoids these)' }).range(a, a + m[0].length));
      }
    }
    if (entityRe) {
      for (const m of text.matchAll(entityRe)) decos.push(markDeco('cm-entity', { 'data-entity': m[0] }).range(start + m.index, start + m.index + m[0].length));
    }
    if (opts.misspelled.size) {
      for (const m of text.matchAll(WORD)) {
        if (opts.misspelled.has(m[0].replace(/\u2019/g, "'"))) {
          decos.push(markDeco('cm-misspelled').range(start + m.index, start + m.index + m[0].length));
        }
      }
    }
  }
  return Decoration.set(decos, true);
}

export const proseDecorations = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }
    update(u: ViewUpdate) {
      const optsChanged = u.startState.facet(proseOptions) !== u.state.facet(proseOptions);
      if (u.docChanged || u.viewportChanged || optsChanged || (u.selectionSet && u.state.facet(proseOptions).focusMode)) {
        this.decorations = buildDecorations(u.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

/** Adds a class to the editor while focus mode is on, so CSS can dim other paragraphs. */
export const focusClass = EditorView.editorAttributes.compute([proseOptions], (state) => ({
  class: state.facet(proseOptions).focusMode ? 'cm-focus-mode' : '',
}));

/* ------------------------------------------------------------------ */
/* Typewriter scrolling                                                */
/* ------------------------------------------------------------------ */

/** Keeps the line being typed at the same height in the window, like paper in a typewriter. */
export const typewriterScrolling: Extension = ViewPlugin.fromClass(
  class {
    private pending = false;
    update(u: ViewUpdate) {
      const typing = u.transactions.some((tr) => tr.isUserEvent('input') || tr.isUserEvent('delete') || tr.isUserEvent('move') || tr.isUserEvent('select'));
      if (!typing || (!u.docChanged && !u.selectionSet) || this.pending) return;
      this.pending = true;
      const view = u.view;
      requestAnimationFrame(() => {
        this.pending = false;
        if (!view.dom.isConnected) return;
        view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: 'center' }) });
      });
    }
  },
);

/* ------------------------------------------------------------------ */
/* Suggesting mode (tracked changes)                                    */
/* ------------------------------------------------------------------ */

/**
 * While suggesting is on, typing and deleting are recorded as CriticMarkup
 * instead of changing the text: new text goes inside {++ ++}, removed text is
 * kept inside {-- --}. Undo, redo, paste from the app itself and text input
 * that is still being composed (as with Bangla keyboards) pass through
 * untouched until the composition is finished.
 */
export const suggestingFilter: Extension = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged) return tr;
  if (!(tr.isUserEvent('input') || tr.isUserEvent('delete'))) return tr;
  if (tr.isUserEvent('input.type.compose')) return tr;
  let count = 0;
  tr.changes.iterChanges(() => count++);
  if (count !== 1) return tr;

  const doc = tr.startState.doc;
  const text = doc.toString();
  const spans = parseCritic(text);
  let spec: TransactionSpec | null = null;

  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const ins = inserted.toString();
    const del = doc.sliceString(fromA, toA);
    const within = (kind: string) => spans.find((s) => s.kind === kind && fromA >= s.start + 3 && toA <= s.end - 3);

    // Editing inside one of the suggested insertions: it is still only a suggestion, so edit it directly.
    if (within('insert')) return;
    // Deleting text that is already marked as deleted: nothing to record, just move over it.
    if (!ins && del && within('delete')) {
      spec = { selection: { anchor: tr.isUserEvent('delete.backward') ? fromA : toA } };
      return;
    }
    if (ins && !del) {
      // Typing right after an insertion token continues that token.
      const prev = spans.find((s) => s.kind === 'insert' && s.end === fromA && s.endWithMeta === s.end);
      if (prev) {
        spec = { changes: { from: fromA - 3, to: fromA, insert: ins + '++}' }, selection: { anchor: fromA - 3 + ins.length } };
      } else {
        spec = { changes: { from: fromA, to: toA, insert: `{++${ins}++}` }, selection: { anchor: fromA + 3 + ins.length } };
      }
      return;
    }
    if (del && !ins) {
      const after = spans.find((s) => s.kind === 'delete' && s.start === toA);
      const before = spans.find((s) => s.kind === 'delete' && s.end === fromA && s.endWithMeta === s.end);
      if (after) {
        // Backspacing into text that sits just before a deletion: grow that deletion to the left.
        spec = { changes: { from: fromA, to: toA + 3, insert: '{--' + del }, selection: { anchor: fromA } };
      } else if (before) {
        // Forward delete just after a deletion: grow it to the right.
        spec = { changes: { from: fromA - 3, to: toA, insert: del + '--}' }, selection: { anchor: fromA + del.length } };
      } else {
        const token = `{--${del}--}`;
        spec = { changes: { from: fromA, to: toA, insert: token }, selection: { anchor: tr.isUserEvent('delete.backward') ? fromA : fromA + token.length } };
      }
      return;
    }
    if (del && ins) {
      const token = `{--${del}--}{++${ins}++}`;
      spec = { changes: { from: fromA, to: toA, insert: token }, selection: { anchor: fromA + token.length - 3 } };
    }
  });
  if (!spec) return tr;
  return [{ ...(spec as TransactionSpec), userEvent: 'input.suggest', scrollIntoView: true }];
});

/* ------------------------------------------------------------------ */
/* Base look                                                           */
/* ------------------------------------------------------------------ */

export const baseTheme = EditorView.theme({
  '&': { height: '100%' },
  '.cm-content': { fontVariantLigatures: 'common-ligatures' },
  // Emphasis follows the editor typeface: a typewriter face with no italic or
  // bold underlines instead (see editorEmphasisVars in fonts.ts).
  '.cm-md-em': { fontStyle: 'var(--editor-em-style, italic)', textDecoration: 'var(--editor-em-line, none)', textUnderlineOffset: '0.2em' },
  '.cm-md-strong': { fontWeight: 'var(--editor-strong-weight, 700)', textDecoration: 'var(--editor-strong-line, none)', textUnderlineOffset: '0.2em' },
  // Typed passages (:::typed) in the face the book prints them in, set in from the left.
  '.cm-line.cm-typed': { fontFamily: 'var(--editor-typed-font, "Courier Prime", "Courier New", monospace)', fontSize: '0.9em', paddingLeft: '1.6em' },
});

/* ------------------------------------------------------------------ */
/* Quiet marks: italics and bold look like italics and bold            */
/* ------------------------------------------------------------------ */

/** The little mark that stands for a line break inside a paragraph (Shift+Enter) on lines away from the cursor. */
class LineBreakWidget extends WidgetType {
  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-linebreak-sign';
    el.textContent = '↵';
    el.title = 'Line break inside the paragraph (Shift + Enter)';
    el.setAttribute('aria-hidden', 'true');
    return el;
  }
  override eq(): boolean {
    return true;
  }
}
const hiddenMark = Decoration.replace({});
const lineBreakSign = Decoration.replace({ widget: new LineBreakWidget() });
/** A picture line whose text is hidden: kept low, as the picture under it says what it is. */
const quietPictureLine = Decoration.line({ class: 'cm-picture-quiet' });
/** True for a line whose ::image text is hidden: a picture line the cursor is not on. */
export const quietPicture = (text: string, cursorOnLine: boolean): boolean => !cursorOnLine && text.includes('::') && readPictureLine(text) !== null;

/**
 * The * and ** around italic and bold words, the backslash of a line
 * break, and the ::image line of a picture (the picture itself shows under
 * it) are hidden on every line except the ones the cursor or the selection
 * is on. There they show, so they can be seen, changed and deleted on
 * purpose.
 */
function buildQuietMarks(view: EditorView): DecorationSet {
  const { state } = view;
  const sel = state.selection.main;
  const fromLine = state.doc.lineAt(sel.from).number;
  const toLine = state.doc.lineAt(sel.to).number;
  const near = (pos: number) => {
    const n = state.doc.lineAt(pos).number;
    return n >= fromLine && n <= toLine;
  };
  const out: Range<Decoration>[] = [];
  // Picture lines away from the cursor: their text is hidden as a whole.
  const quiet: { from: number; to: number }[] = [];
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = state.doc.lineAt(pos);
      if (quietPicture(line.text, near(line.from))) {
        quiet.push({ from: line.from, to: line.to });
        out.push(quietPictureLine.range(line.from));
        if (line.to > line.from) out.push(hiddenMark.range(line.from, line.to));
      }
      pos = line.to + 1;
    }
  }
  const hidden = (pos: number) => quiet.some((l) => pos >= l.from && pos <= l.to);
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        if ((node.name === 'EmphasisMark' || node.name === 'HardBreak') && hidden(node.from)) return undefined;
        if (node.name === 'EmphasisMark') {
          if (!near(node.from)) out.push(hiddenMark.range(node.from, node.to));
        } else if (node.name === 'HardBreak') {
          // Only the backslash form: two spaces are invisible anyway.
          if (state.doc.sliceString(node.from, node.from + 1) === '\\' && !near(node.from)) out.push(lineBreakSign.range(node.from, node.from + 1));
        } else if (node.name === 'FencedCode' || node.name === 'CodeBlock' || node.name === 'InlineCode') {
          return false;
        }
        return undefined;
      },
    });
  }
  return Decoration.set(out, true);
}

export const quietMarks = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildQuietMarks(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || u.selectionSet || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = buildQuietMarks(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

/* ------------------------------------------------------------------ */
/* Pictures in the text                                                */
/* ------------------------------------------------------------------ */

export interface PictureHooks {
  /** A URL the web view can show for a picture path of the book (images/...), or null when the file is missing. */
  load(src: string): Promise<string | null>;
  /** The picture on a line was clicked: open its form. */
  open(lineNumber: number, picture: PictureSpec): void;
}

export const pictureHooks = Facet.define<PictureHooks, PictureHooks | null>({ combine: (v) => v[v.length - 1] ?? null });

const WIDTH_PCT = { full: 100, 'three-quarters': 75, half: 50 } as const;

class PictureWidget extends WidgetType {
  constructor(readonly picture: PictureSpec, readonly lineNumber: number) {
    super();
  }
  override eq(other: PictureWidget): boolean {
    return other.lineNumber === this.lineNumber && JSON.stringify(other.picture) === JSON.stringify(this.picture);
  }
  toDOM(view: EditorView): HTMLElement {
    const p = this.picture;
    const box = document.createElement('div');
    box.className = 'cm-picture';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cm-picture-frame';
    button.style.width = `${WIDTH_PCT[p.width]}%`;
    button.title = 'Change the description, caption or width of this picture';
    button.setAttribute('aria-label', `Picture: ${p.alt || 'no description yet'}. Change it`);
    const holder = document.createElement('span');
    holder.className = 'cm-picture-placeholder';
    holder.textContent = 'Loading the picture...';
    button.append(holder);
    const hooks = view.state.facet(pictureHooks);
    void hooks?.load(p.src).then((url) => {
      if (!url) {
        holder.textContent = `The picture "${p.src.replace(/^images\//, '')}" is not in the book's images folder. Click to choose it again.`;
        holder.classList.add('missing');
        return;
      }
      const img = document.createElement('img');
      img.alt = p.alt;
      img.src = url;
      img.onload = () => view.requestMeasure();
      holder.replaceWith(img);
    });
    button.addEventListener('mousedown', (e) => e.preventDefault());
    button.addEventListener('click', (e) => {
      e.preventDefault();
      view.state.facet(pictureHooks)?.open(this.lineNumber, p);
    });
    box.append(button);
    const note = document.createElement('div');
    note.className = 'cm-picture-note';
    note.textContent = p.alt ? (p.caption ? p.caption : `Description: ${p.alt}`) : 'No description yet. Click the picture to add one.';
    if (!p.alt) note.classList.add('missing');
    box.append(note);
    return box;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

function buildPictures(state: EditorState): DecorationSet {
  const out: Range<Decoration>[] = [];
  const text = state.doc.toString();
  if (!/::(image|figure)/.test(text)) return Decoration.none;
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    if (!line.text.includes('::')) continue;
    const picture = readPictureLine(line.text);
    if (picture) out.push(Decoration.widget({ widget: new PictureWidget(picture, n), block: true, side: 1 }).range(line.to));
  }
  return Decoration.set(out, true);
}

/** Shows each picture of the text under its line; a click on it opens its form. */
export const pictureField = StateField.define<DecorationSet>({
  create: (state) => buildPictures(state),
  update: (deco, tr) => (tr.docChanged ? buildPictures(tr.state) : deco),
  provide: (f) => EditorView.decorations.from(f),
});

/* ------------------------------------------------------------------ */
/* Books read from right to left                                       */
/* ------------------------------------------------------------------ */

/**
 * Every line finds its own direction from its first letters, so a line of
 * English in an Arabic book still reads left to right. A line without letters
 * (an empty line, a scene break) keeps the book's direction, so the cursor
 * starts on the right.
 */
const autoDirectionLine = Decoration.line({ attributes: { dir: 'auto' } });
const lineDirections = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view);
    }
    build(view: EditorView): DecorationSet {
      const marks: Range<Decoration>[] = [];
      for (const { from, to } of view.visibleRanges) {
        for (let pos = from; pos <= to; ) {
          const line = view.state.doc.lineAt(pos);
          if (/\p{L}/u.test(line.text)) marks.push(autoDirectionLine.range(line.from));
          pos = line.to + 1;
        }
      }
      return Decoration.set(marks, true);
    }
  },
  { decorations: (v) => v.decorations },
);

/** The text of a book in Arabic, Hebrew, Persian or Urdu: written and shown from right to left. */
export const rightToLeftText: Extension = [EditorView.contentAttributes.of({ dir: 'rtl' }), EditorView.perLineTextDirection.of(true), lineDirections];
export const directionCompartment = new Compartment();
