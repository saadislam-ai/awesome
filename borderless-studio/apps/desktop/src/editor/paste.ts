/**
 * Pasting into the manuscript editor. Text copied from Word, Google Docs, a
 * web page or an email keeps its paragraphs, italics and bold, and loses
 * everything else (see pastedHtmlToManuscript in the engine). Text copied
 * inside the editor itself carries no HTML, so it is pasted exactly as it was.
 */
import { EditorView } from '@codemirror/view';
import { pastedHtmlToManuscript, type PasteNode } from '@borderless/core';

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

export const pasteHandler = EditorView.domEventHandlers({
  paste(event, view) {
    const data = event.clipboardData;
    if (!data) return false;
    const html = data.getData('text/html');
    const md = html ? manuscriptFromHtml(html) : null;
    if (md === null) {
      // Plain text: only the line ends are made the same as the editor's.
      const plain = data.getData('text/plain');
      if (!plain || !/\r/.test(plain)) return false;
      event.preventDefault();
      view.dispatch(view.state.replaceSelection(plain.replace(/\r\n?/g, '\n')), { userEvent: 'input.paste', scrollIntoView: true });
      return true;
    }
    event.preventDefault();
    view.dispatch(view.state.replaceSelection(md), { userEvent: 'input.paste', scrollIntoView: true });
    return true;
  },
});
