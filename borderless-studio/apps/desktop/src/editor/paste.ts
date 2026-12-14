/**
 * Pasting into the manuscript editor. Text copied from Word, Google Docs, a
 * web page or an email keeps its paragraphs, italics and bold, and loses
 * everything else (see pastedHtmlToManuscript in the engine).
 *
 * Plain text (from a PDF reader, a plain-text email or a text file) often has
 * its paragraphs broken into lines at the width of the page. In the editor
 * every line is a paragraph, so those lines are joined again into one
 * paragraph each, exactly as Import reads a text file (plainTextAsManuscript
 * in the engine): a short line ends its paragraph, even with no blank line
 * after it, and short lines such as verse or an address keep their breaks.
 * Text copied inside the editor itself is pasted exactly as it was.
 */
import { EditorView } from '@codemirror/view';
import { pastedHtmlToManuscript, pastedTextToManuscript, plainTextAsManuscript, type PasteNode } from '@borderless/core';

/** The text last copied or cut in the editor, so that pasting it back changes nothing. */
let copiedHere: string | null = null;
const same = (a: string, b: string): boolean => a.replace(/\r\n?/g, '\n').trim() === b.replace(/\r\n?/g, '\n').trim();

/**
 * Manuscript text for pasted plain text: Windows line ends made plain, and
 * paragraphs that were broken into lines at a fixed width joined again. Text
 * copied in the editor itself (`fromEditor`) keeps its lines.
 */
export function manuscriptFromPlain(text: string, fromEditor = false): string {
  const plain = pastedTextToManuscript(text);
  if (fromEditor || !plain.includes('\n')) return plain;
  return plainTextAsManuscript(plain);
}

/** The browser's copy of the pasted HTML as the engine's small tree. */
function toPasteTree(node: Node): PasteNode {
  if (node.nodeType === Node.TEXT_NODE) return { tag: '#text', text: node.nodeValue ?? '' };
  if (node.nodeType !== Node.ELEMENT_NODE) return { tag: '#other' };
  const el = node as Element;
  return {
    tag: el.tagName.toLowerCase(),
    style: el.getAttribute('style') ?? undefined,
    children: [...el.childNodes].map(toPasteTree),
  };
}

/** Manuscript text for pasted HTML, or null when the plain text should be pasted as it is. */
export function manuscriptFromHtml(html: string): string | null {
  if (!html.trim()) return null;
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const text = pastedHtmlToManuscript(toPasteTree(doc.body));
    return text || null;
  } catch {
    return null;
  }
}

/** What a copy or cut in the editor puts on the clipboard: the selection, or the whole line when nothing is selected. */
function copiedText(view: EditorView): string {
  const { state } = view;
  const ranges = state.selection.ranges;
  if (ranges.every((r) => r.empty)) return ranges.map((r) => `${state.doc.lineAt(r.head).text}\n`).join('');
  return ranges.filter((r) => !r.empty).map((r) => state.sliceDoc(r.from, r.to)).join(state.lineBreak);
}

export const pasteHandler = EditorView.domEventHandlers({
  copy(_event, view) {
    copiedHere = copiedText(view);
    return false;
  },
  cut(_event, view) {
    copiedHere = copiedText(view);
    return false;
  },
  paste(event, view) {
    const data = event.clipboardData;
    if (!data) return false;
    const html = data.getData('text/html');
    const md = html ? manuscriptFromHtml(html) : null;
    if (md === null) {
      // Plain text: the line ends are made the same as the editor's, and lines wrapped at a fixed width joined again.
      const plain = data.getData('text/plain');
      if (!plain) return false;
      const text = manuscriptFromPlain(plain, copiedHere !== null && same(plain, copiedHere));
      if (text === plain) return false;
      event.preventDefault();
      view.dispatch(view.state.replaceSelection(text), { userEvent: 'input.paste', scrollIntoView: true });
      return true;
    }
    event.preventDefault();
    view.dispatch(view.state.replaceSelection(md), { userEvent: 'input.paste', scrollIntoView: true });
    return true;
  },
});
