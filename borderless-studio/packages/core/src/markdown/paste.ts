/**
 * Text pasted from Word, Google Docs, a web page or an email, turned into
 * manuscript text. Paragraphs, italics and bold are kept (as *italic* and
 * **bold**); everything else (fonts, colours, sizes, tables, pictures, links)
 * is dropped, so a pasted chapter looks like the rest of the book.
 *
 * The editor hands over the pasted HTML as a small tree (PasteNode), so this
 * works the same in the app and in the tests, without a browser.
 *
 * Each paragraph ends up on a line of its own: in a manuscript every line is
 * a paragraph (see parse.ts). A single <br> inside a paragraph, as in an
 * address or a poem typed in Word with Shift+Enter, becomes a line break
 * inside the paragraph (a backslash at the end of the line).
 */

export interface PasteNode {
  /** Lower case tag name, or "#text" for text. */
  tag: string;
  /** The text of a "#text" node. */
  text?: string;
  /** The style attribute, where the source sets one. */
  style?: string;
  children?: PasteNode[];
}

const BLOCKS = new Set([
  'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre', 'tr', 'section', 'article', 'header', 'footer',
  'figure', 'figcaption', 'ul', 'ol', 'table', 'dt', 'dd', 'address', 'aside', 'main', 'nav', 'dl', 'hr', 'center',
]);
const SKIP = new Set(['script', 'style', 'head', 'title', 'meta', 'link', 'template', 'noscript', 'img', 'svg', 'video', 'audio', 'iframe', 'object', 'button', 'select', 'input', 'textarea']);
const ITALIC_TAGS = new Set(['em', 'i', 'cite', 'dfn', 'var']);
const BOLD_TAGS = new Set(['strong', 'b']);

interface Run {
  text: string;
  italic: boolean;
  bold: boolean;
}

function styleValue(style: string | undefined, prop: string): string | null {
  if (!style) return null;
  const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i').exec(style);
  return m ? m[1].trim().toLowerCase() : null;
}

/** Characters that would otherwise be read as formatting, written so that they print as typed. */
function escapeText(s: string): string {
  return s
    .replace(/[\\*_`]/g, (c) => `\\${c}`)
    // A note mark "[^1]", a link "[text](...)" and a tag "<b>" would not print as typed.
    .replace(/\[(?=\^)/g, '\\[')
    .replace(/\](?=[([])/g, '\\]')
    .replace(/<(?=[A-Za-z/!?])/g, '\\<')
    // Tracked changes and comments: {++ {-- {~~ {== {>>
    .replace(/\{(?=\+\+|--|~~|==|>>)/g, '\\{')
    // Small capitals, index marks and the like: ":sc[".
    .replace(/(^|[^\\\w]):(?=[A-Za-z][\w-]*\[)/g, '$1\\:');
}

/** A line that starts like a heading, a quotation, a list or a block would not print as typed. */
function escapeLineStart(line: string): string {
  return line
    .replace(/^(#{1,6}|>|[-+]|\d{1,9}[.)])(?=\s|$)/, (m) => (/^\d/.test(m) ? m.replace(/([.)])$/, '\\$1') : `\\${m}`))
    .replace(/^(:{2,})/, (m) => `\\${m}`)
    .replace(/^(\s{0,3}[-*_](\s*[-*_]){2,}\s*)$/, (m) => `\\${m.trimStart()}`);
}

/** Wrap a run in its markers, keeping spaces outside them (Markdown needs the markers next to the words). */
function emitRun(r: Run): string {
  const text = escapeText(r.text);
  const marker = r.bold && r.italic ? '***' : r.bold ? '**' : r.italic ? '*' : '';
  if (!marker) return text;
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  return m[2] ? `${m[1]}${marker}${m[2]}${marker}${m[3]}` : text;
}

/**
 * The pasted HTML as manuscript text, one paragraph on each line. Returns an
 * empty string when there is no text in it (only a picture, say).
 */
export function pastedHtmlToManuscript(root: PasteNode): string {
  const paragraphs: Run[][] = [];
  let current: Run[] = [];
  /** Line breaks in a row: one is a break inside the paragraph, two start a new paragraph. */
  let breaks = 0;

  const endParagraph = () => {
    // Trim the paragraph: no spaces at its two ends, nor around a line break.
    if (current.some((r) => r.text.trim() && r.text !== '\n')) paragraphs.push(current);
    current = [];
    breaks = 0;
  };
  const push = (text: string, italic: boolean, bold: boolean) => {
    if (!text) return;
    breaks = 0;
    const last = current[current.length - 1];
    if (last && last.text !== '\n' && last.italic === italic && last.bold === bold) last.text += text;
    else current.push({ text, italic, bold });
  };

  const walk = (n: PasteNode, italic: boolean, bold: boolean, pre: boolean) => {
    const tag = n.tag.toLowerCase();
    if (tag === '#text') {
      let t = (n.text ?? '').replace(/\u00A0/g, ' ');
      if (pre) {
        t.split(/\r\n?|\n/).forEach((line, i) => {
          if (i > 0) endParagraph();
          push(line, italic, bold);
        });
        return;
      }
      t = t.replace(/[\s\u200B]+/g, ' ');
      // Collapse a space after another space or at the start of a paragraph, as a browser would show it.
      const last = current[current.length - 1];
      if (t.startsWith(' ') && (!last || last.text === '\n' || /\s$/.test(last.text))) t = t.slice(1);
      push(t, italic, bold);
      return;
    }
    if (tag.startsWith('#') || SKIP.has(tag) || tag.includes(':')) return; // comments, Word's <o:p>, pictures
    if (tag === 'br') {
      breaks++;
      if (breaks >= 2) endParagraph();
      else {
        // Spaces before a line break are not wanted.
        const last = current[current.length - 1];
        if (last && last.text !== '\n') last.text = last.text.replace(/\s+$/, '');
        current.push({ text: '\n', italic: false, bold: false });
        breaks = 1;
      }
      return;
    }
    const block = BLOCKS.has(tag);
    if (block) endParagraph();
    if (tag === 'hr') return;
    let i = italic || ITALIC_TAGS.has(tag);
    let b = bold || BOLD_TAGS.has(tag);
    const fontStyle = styleValue(n.style, 'font-style');
    if (fontStyle === 'italic' || fontStyle === 'oblique') i = true;
    else if (fontStyle === 'normal') i = false;
    const weight = styleValue(n.style, 'font-weight');
    if (weight === 'bold' || weight === 'bolder' || (weight && /^\d+$/.test(weight) && Number(weight) >= 600)) b = true;
    else if (weight === 'normal' || weight === 'lighter' || (weight && /^\d+$/.test(weight) && Number(weight) < 600)) b = false;
    for (const c of n.children ?? []) walk(c, i, b, pre || tag === 'pre');
    if (block) endParagraph();
  };
  walk(root, false, false, false);
  endParagraph();

  const lines = paragraphs.map((runs) => {
    // Line breaks inside the paragraph, and the spaces around them.
    const parts: Run[][] = [[]];
    for (const r of runs) {
      if (r.text === '\n') parts.push([]);
      else parts[parts.length - 1].push(r);
    }
    const text = parts
      .map((p) => {
        const out = p.map((r) => ({ ...r }));
        if (out.length) {
          out[0].text = out[0].text.replace(/^\s+/, '');
          out[out.length - 1].text = out[out.length - 1].text.replace(/\s+$/, '');
        }
        return escapeLineStart(out.filter((r) => r.text).map(emitRun).join(''));
      })
      .filter((line, i, all) => line || (i > 0 && i < all.length - 1));
    return text.join('\\\n');
  });
  return lines.filter(Boolean).join('\n');
}

/** Plain pasted text: Windows line ends become plain ones; nothing else changes. */
export function pastedTextToManuscript(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}
