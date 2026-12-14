/**
 * Italic, bold, highlight and comment marks put around text: Ctrl or Cmd + I
 * and B, and the buttons above the editor.
 *
 * Pressing the shortcut again works as in a word processor:
 * - with wrapped text selected, the marks are taken away;
 * - with nothing selected, just before the closing mark (after typing the
 *   words in italics), the cursor steps over the mark, so that what is typed
 *   next is no longer in italics. A second pair of marks is never typed in.
 *   After a space ("very slowly |*"), the closing mark goes before the space
 *   ("*very slowly* "), because a mark after a space cannot end italics.
 *
 * Every line is a paragraph of its own, so italics and bold never run from
 * one line to the next: text selected over several lines has each line
 * wrapped on its own, and spaces at the ends of a selection stay outside the
 * marks ("*word* ", never "*word *").
 */
import { EditorSelection, type ChangeSpec, type EditorState, type TransactionSpec } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import { markdownLanguage } from '@codemirror/lang-markdown';

/** The syntax tree of a text, as the editor reads it. */
type Tree = ReturnType<typeof syntaxTree>;

/** Italic and bold: the marks the Markdown reader pairs by its own rules. */
const emphasis = (mark: string): boolean => mark === '*' || mark === '**';

/** The start of the italic or bold stretch whose closing `mark` is at `pos` of the tree, or -1 when there is none. */
function stretchClosedAt(tree: Tree, pos: number, mark: string): number {
  const node = tree.resolveInner(pos, 1);
  if (node.name !== 'EmphasisMark' || node.from !== pos || node.to - node.from !== mark.length) return -1;
  const parent = node.parent;
  if (!parent || parent.name !== (mark === '*' ? 'Emphasis' : 'StrongEmphasis')) return -1;
  return parent.to === node.to && parent.from < node.from ? parent.from : -1;
}

/** True when the text at `pos` of the tree is the closing `mark` of an italic or bold stretch. */
const closingIn = (tree: Tree, pos: number, mark: string): boolean => stretchClosedAt(tree, pos, mark) >= 0;

/** True when the text at `pos` is the closing `mark` of an italic or bold stretch that the cursor is inside. */
function closingEmphasisAt(state: EditorState, pos: number, mark: string): boolean | null {
  if (!emphasis(mark)) return null;
  return closingIn(syntaxTree(state), pos, mark);
}

/** For marks the Markdown reader does not know ({== ==}): more opening than closing marks before the cursor on its line. */
function insidePairOnLine(state: EditorState, pos: number, before: string, after: string): boolean {
  if (!before || before === after) return false;
  const line = state.doc.lineAt(pos);
  const head = line.text.slice(0, pos - line.from);
  const count = (s: string) => head.split(s).length - 1;
  return count(before) > count(after);
}

/**
 * Nothing selected, after a space, just before the closing mark of italics or
 * bold ("*very slowly |*"): the mark cannot end them there, so it goes before
 * the space ("*very slowly* |"). An empty pair with only a space between them
 * ("* |*") is taken away, and the space stays. Null when neither applies.
 */
function closeBeforeSpace(state: EditorState, pos: number, mark: string): TransactionSpec | null {
  if (!emphasis(mark)) return null;
  const line = state.doc.lineAt(pos);
  const head = line.text.slice(0, pos - line.from);
  const space = /[ \t]+$/.exec(head)?.[0];
  // The mark after the cursor is a run of stars of its own, not part of the end of bold ("**bold |**" and Ctrl + I starts italics).
  if (!space || state.sliceDoc(pos + mark.length, pos + mark.length + 1) === '*') return null;
  const at = pos - space.length;
  const rest = line.text.slice(pos + mark.length - line.from);
  const tried = head.slice(0, head.length - space.length) + mark + space + rest;
  const start = stretchClosedAt(markdownLanguage.parser.parse(tried), at - line.from, mark);
  // The stretch it ends opens with the same mark, not with part of a longer run of stars.
  if (start >= 0 && tried.slice(start, start + mark.length) === mark && tried[start + mark.length] !== '*' && tried[start - 1] !== '*') {
    return {
      changes: [{ from: at, insert: mark }, { from: pos, to: pos + mark.length }],
      selection: EditorSelection.cursor(pos + mark.length),
      scrollIntoView: true,
      userEvent: 'input.format',
    };
  }
  // "* |*": the opening mark right before the space, and not the end of a longer run of stars.
  const open = at - mark.length;
  if (open >= line.from && state.sliceDoc(open, at) === mark && state.sliceDoc(open - 1, open) !== '*') {
    return {
      changes: [{ from: open, to: at }, { from: pos, to: pos + mark.length }],
      selection: EditorSelection.cursor(pos - mark.length),
      scrollIntoView: true,
      userEvent: 'input.format',
    };
  }
  return null;
}

/** The part of from..to without spaces at its two ends, or null when there is nothing else. */
function trimmed(state: EditorState, from: number, to: number): { from: number; to: number } | null {
  const text = state.sliceDoc(from, to);
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (!m || !m[2]) return null;
  return { from: from + m[1].length, to: to - m[3].length };
}

/** True when the text from..to is the inside of an italic (or bold) stretch with its marks just outside it. */
function wrappedBy(state: EditorState, from: number, to: number, mark: string): boolean {
  if (state.sliceDoc(from - mark.length, from) !== mark || state.sliceDoc(to, to + mark.length) !== mark) return false;
  if (!emphasis(mark)) return true;
  return closingIn(syntaxTree(state), to, mark);
}

/** Selected text without the marks at its ends, when it was selected with them ("*word*" selected whole). */
function insideMarks(state: EditorState, piece: { from: number; to: number }, mark: string): { from: number; to: number } {
  let { from, to } = piece;
  if (to - from > mark.length && state.sliceDoc(from, from + mark.length) === mark) from += mark.length;
  if (to - from > mark.length && state.sliceDoc(to - mark.length, to) === mark) to -= mark.length;
  return { from, to };
}

/**
 * Text selected over several lines: each line is wrapped on its own, the
 * spaces at its ends left outside the marks; when every line is wrapped
 * already, the marks are taken away from each.
 */
function wrapLines(state: EditorState, from: number, to: number, mark: string): TransactionSpec {
  const pieces: { from: number; to: number }[] = [];
  for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) {
    const line = state.doc.line(n);
    const piece = trimmed(state, Math.max(from, line.from), Math.min(to, line.to));
    if (piece) pieces.push(piece);
  }
  const inner = pieces.map((p) => insideMarks(state, p, mark));
  const unwrap = inner.length > 0 && inner.every((p) => wrappedBy(state, p.from, p.to, mark));
  const changes: ChangeSpec[] = unwrap
    ? inner.flatMap((p) => [{ from: p.from - mark.length, to: p.from }, { from: p.to, to: p.to + mark.length }])
    : pieces.flatMap((p) => [{ from: p.from, insert: mark }, { from: p.to, insert: mark }]);
  const set = state.changes(changes);
  return {
    changes: set,
    selection: EditorSelection.range(set.mapPos(from, 1), set.mapPos(to, -1)),
    userEvent: 'input.format',
  };
}

/** The change for pressing a mark's shortcut or button with the current selection. */
export function wrapChange(state: EditorState, before: string, after: string): TransactionSpec {
  const main = state.selection.main;
  let { from, to } = main;
  // Italics and bold over several lines: each line (each paragraph) on its own.
  if (emphasis(before) && before === after && state.sliceDoc(from, to).includes('\n')) return wrapLines(state, from, to, before);
  // Spaces at either end of the selected words stay outside the marks.
  if (emphasis(before) && from !== to) {
    const inner = trimmed(state, from, to);
    if (inner) ({ from, to } = inner);
  }
  const sel = state.sliceDoc(from, to);
  // Pressing the shortcut again on wrapped text removes the wrapping.
  const outerFrom = from - before.length;
  const outerTo = to + after.length;
  if (outerFrom >= 0 && state.sliceDoc(outerFrom, from) === before && state.sliceDoc(to, outerTo) === after) {
    return { changes: [{ from: outerFrom, to: from }, { from: to, to: outerTo }], userEvent: 'input.format' };
  }
  // Nothing selected, just before the closing mark: step over it to end the italics (or bold, or highlight).
  if (from === to && after && state.sliceDoc(from, from + after.length) === after) {
    const closing = closingEmphasisAt(state, from, after) ?? insidePairOnLine(state, from, before, after);
    if (closing) return { selection: EditorSelection.cursor(from + after.length), scrollIntoView: true, userEvent: 'select.format' };
    // After a space the mark cannot end the italics where it is: it goes before the space.
    const moved = before === after ? closeBeforeSpace(state, from, after) : null;
    if (moved) return moved;
  }
  return {
    changes: { from, to, insert: before + sel + after },
    selection: { anchor: from + before.length, head: from + before.length + sel.length },
    userEvent: 'input.format',
  };
}
