/**
 * Markdown to IR. Parsing is done by micromark/mdast (a well tested CommonMark
 * implementation) with three extensions: footnotes, tables and "directives"
 * for the few things plain Markdown cannot say:
 *
 *   :::callout[Title]        a call-out box (also: note, tip, warning)
 *   :::verse                 poetry, line breaks kept
 *   :::center  /  :::right   alignment
 *   :::typed                 a letter, telegram or note set as if typed
 *   ::image[Caption]{src="images/map.png" width="80%" bleed="page" alt="..."}
 *   ::pagebreak
 *   :index[Term]             invisible index marker (sub entries: Term!Sub)
 *   :sc[small capitals]
 *   :sup[2] and :sub[2]
 *
 * Unknown directives are kept as literal text, so a stray colon in prose can
 * never make words disappear.
 *
 * Paragraphs follow the way people type, not strict Markdown: every line of
 * prose is a paragraph of its own, whether or not a blank line follows it, so
 * pressing Enter once (as in Word) starts a new paragraph in print, in the
 * ebook, in Word files and in audiobook scripts alike. A line that ends with a
 * backslash (Shift+Enter in the editor) or two spaces is a line break inside
 * the paragraph instead, for an address or a letter's sign-off. Verse and
 * typed passages keep every line break, as before.
 *
 * Because every line is a paragraph, an italic or bold mark pairs only with
 * a mark on its own line: a star left open on one line ("*very slowly *and")
 * never turns the following paragraphs into italics. Such a mark is printed
 * as typed, and a remark names its line.
 */
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFootnote } from 'micromark-extension-gfm-footnote';
import { gfmFootnoteFromMarkdown } from 'mdast-util-gfm-footnote';
import { gfmTable } from 'micromark-extension-gfm-table';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { directive } from 'micromark-extension-directive';
import { directiveFromMarkdown } from 'mdast-util-directive';
import { resolveCritic, toSourceOffset, type CriticView } from './critic';
import type { Block, Inline, ParsedDoc, ParseWarning } from './ir';
import { slugify } from '../util/paths';

/* mdast node shapes we use (kept loose: the tree comes from a library). */
interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  position?: { start: { line: number; offset?: number }; end: { line: number; offset?: number } };
  [k: string]: unknown;
}

const CALLOUT_KINDS = new Set(['callout', 'note', 'tip', 'warning', 'box', 'key', 'exercise', 'summary']);

/** A line that is a block directive such as ::image[...]{...} or ::pagebreak. */
const LEAF_LINE = /^::[A-Za-z][\w-]*(?:\[.*\])?(?:\{.*\})?$/;

/** Inline wrappers whose text can run across a line end (and is split there into one piece per line). */
const WRAPPERS = new Set(['emphasis', 'strong', 'delete', 'link', 'textDirective']);
/** Stretches made by pairing marks (* _ ~~), which never pair across a line end. */
const PAIRED = new Set(['emphasis', 'strong', 'delete']);
/** A line that ends a line break inside its paragraph: an odd number of backslashes, or two spaces or more. */
const BREAK_AT_END = /(?:^|[^\\])(?:\\\\)*\\$| {2,}$/;
/** Markdown extensions of the manuscript. */
const MD_OPTIONS = {
  extensions: [gfmFootnote(), gfmTable(), directive()],
  mdastExtensions: [gfmFootnoteFromMarkdown(), gfmTableFromMarkdown(), directiveFromMarkdown()],
};

/** A line of a paragraph without the spaces at its two ends; a line with no visible content at all is dropped. */
function trimInlines(c: Inline[]): Inline[] {
  const out = [...c];
  const first = out[0];
  if (first && first.t === 'text') out[0] = { t: 'text', v: first.v.replace(/^[ \t]+/, '') };
  const lastIndex = out.length - 1;
  const last = out[lastIndex];
  if (last && last.t === 'text') out[lastIndex] = { t: 'text', v: last.v.replace(/[ \t]+$/, '') };
  const kept = out.filter((x) => !(x.t === 'text' && x.v === ''));
  return kept.some((x) => x.t !== 'br') ? kept : [];
}

export interface ParseOptions {
  /** How pending tracked changes are read. Default: as if none were accepted. */
  criticView?: CriticView;
}

export function parseMarkdown(source: string, opts: ParseOptions = {}): ParsedDoc {
  const resolved = resolveCritic(source.replace(/\r\n?/g, '\n'), opts.criticView ?? 'original');
  const warnings: ParseWarning[] = [];

  // Line lookup in the ORIGINAL source, so messages point at what the author sees.
  const lineStarts: number[] = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') lineStarts.push(i + 1);
  const lineOfSourceOffset = (off: number): number => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= off) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const lineOf = (n: MdNode): number | undefined => {
    const off = n.position?.start.offset;
    return off === undefined ? n.position?.start.line : lineOfSourceOffset(toSourceOffset(resolved, off));
  };

  const tree = fromMarkdown(resolved.text, MD_OPTIONS) as unknown as MdNode;

  // Collect footnote definitions first; references pull their text in.
  const footnotes = new Map<string, MdNode>();
  /** The names of link definitions ("[id]: address"), so a line read on its own knows them too. */
  const linkNames = new Set<string>();
  const collectDefs = (n: MdNode) => {
    if (n.type === 'footnoteDefinition') footnotes.set(String(n.identifier), n);
    if (n.type === 'definition') linkNames.add(String(n.identifier));
    n.children?.forEach(collectDefs);
  };
  collectDefs(tree);
  const usedFootnotes = new Set<string>();
  const headingIds = new Map<string, number>();
  /** Inside a typed passage every line break the author typed is kept, like a typist's carriage return. */
  let keepLineBreaks = false;

  const literalDirective = (n: MdNode): string => {
    const colons = n.type === 'textDirective' ? ':' : n.type === 'leafDirective' ? '::' : ':::';
    const label = n.children?.length ? `[${mdText(n.children)}]` : '';
    return `${colons}${String(n.name ?? '')}${label}`;
  };

  function mdText(nodes: MdNode[]): string {
    let out = '';
    for (const n of nodes) {
      if (typeof n.value === 'string') out += n.value;
      else if (n.children) out += mdText(n.children);
    }
    return out;
  }

  function inlines(nodes: MdNode[]): Inline[] {
    const out: Inline[] = [];
    const pushText = (v: string) => {
      if (!v) return;
      const last = out[out.length - 1];
      if (last && last.t === 'text') last.v += v;
      else out.push({ t: 'text', v });
    };
    for (const n of nodes) {
      switch (n.type) {
        case 'text': {
          const value = String(n.value ?? '');
          // A note marker with no note text is left as typed by the parser; tell the author.
          for (const m of value.matchAll(/\[\^([^\]\s]+)\]/g)) {
            warnings.push({ message: `Footnote [^${m[1]}] has no matching note text.`, line: lineOf(n) });
          }
          if (keepLineBreaks) {
            value.split('\n').forEach((part, i) => {
              if (i > 0) out.push({ t: 'br' });
              pushText(part);
            });
          } else {
            // A single newline inside a paragraph is just a space.
            pushText(value.replace(/\n/g, ' '));
          }
          break;
        }
        case 'emphasis':
          out.push({ t: 'em', c: inlines(n.children ?? []) });
          break;
        case 'strong':
          out.push({ t: 'strong', c: inlines(n.children ?? []) });
          break;
        case 'inlineCode':
          out.push({ t: 'code', v: String(n.value ?? '') });
          break;
        case 'break':
          out.push({ t: 'br' });
          break;
        case 'link':
          out.push({ t: 'link', href: String(n.url ?? ''), c: inlines(n.children ?? []) });
          break;
        case 'image':
          out.push({ t: 'img', src: String(n.url ?? ''), alt: String(n.alt ?? '') });
          break;
        case 'footnoteReference': {
          const id = String(n.identifier);
          const def = footnotes.get(id);
          if (!def) {
            warnings.push({ message: `Footnote [^${id}] has no matching note text.`, line: lineOf(n) });
            pushText(`[^${id}]`);
          } else {
            usedFootnotes.add(id);
            out.push({ t: 'fn', id, c: blocks(def.children ?? []) });
          }
          break;
        }
        case 'textDirective': {
          const name = String(n.name ?? '');
          const kids = n.children ?? [];
          if (name === 'index' || name === 'idx') {
            const raw = mdText(kids).trim();
            if (raw) {
              const [term, sub] = raw.split('!').map((s) => s.trim());
              out.push(sub ? { t: 'index', term, sub } : { t: 'index', term });
            }
          } else if (name === 'sc') out.push({ t: 'sc', c: inlines(kids) });
          else if (name === 'sup') out.push({ t: 'sup', c: inlines(kids) });
          else if (name === 'sub') out.push({ t: 'sub', c: inlines(kids) });
          else pushText(literalDirective(n));
          break;
        }
        case 'html':
          warnings.push({ message: 'Raw HTML is not supported in manuscripts and was left out.', line: lineOf(n) });
          break;
        case 'delete':
          out.push(...inlines(n.children ?? []));
          break;
        default:
          if (n.children) out.push(...inlines(n.children));
          else if (typeof n.value === 'string') pushText(n.value);
      }
    }
    return out;
  }

  /**
   * The lines of a paragraph, each as the nodes that make it up. A newline in
   * the text ends a line; emphasis, links and other wrappers that run across
   * a newline are split into one piece on each line, so "*one\ntwo*" gives two
   * italic lines. Code, notes and pictures are never split.
   */
  function splitLines(nodes: MdNode[]): MdNode[][] {
    const lines: MdNode[][] = [[]];
    const hasNewline = (n: MdNode): boolean =>
      n.type === 'text' ? String(n.value ?? '').includes('\n') : WRAPPERS.has(n.type) && (n.children ?? []).some(hasNewline);
    for (const n of nodes) {
      if (n.type === 'text' && hasNewline(n)) {
        String(n.value ?? '').split('\n').forEach((part, i) => {
          if (i > 0) lines.push([]);
          if (part) lines[lines.length - 1].push({ ...n, value: part });
        });
      } else if (hasNewline(n)) {
        splitLines(n.children ?? []).forEach((part, i) => {
          if (i > 0) lines.push([]);
          if (part.length) lines[lines.length - 1].push({ ...n, children: part });
        });
      } else {
        lines[lines.length - 1].push(n);
      }
    }
    return lines;
  }

  /** The italic, bold or struck-through stretches of a paragraph that run across a line end (the outermost ones). */
  function crossingStretches(nodes: MdNode[]): MdNode[] {
    return nodes.flatMap((n) => (PAIRED.has(n.type) && mdText([n]).includes('\n') ? [n] : n.children ? crossingStretches(n.children) : []));
  }

  /** The nodes of a line read on its own, placed at the start of that line in the text (for the line numbers of remarks). */
  function placedAt(nodes: MdNode[], offset: number): MdNode[] {
    const at = { start: { line: 0, offset }, end: { line: 0, offset } };
    return nodes.map((n) => ({ ...n, position: at, ...(n.children ? { children: placedAt(n.children, offset) } : {}) }));
  }

  /**
   * The lines of a paragraph, each read on its own by the Markdown reader, so
   * that a mark pairs only with a mark on its own line. Lines joined by a line
   * break inside the paragraph (a backslash or two spaces at the end) are read
   * together. Null when a line read on its own is not a line of text (the
   * reader then keeps the paragraph as it read it).
   */
  function ownLines(n: MdNode): MdNode[][] | null {
    const a = n.position?.start.offset;
    const b = n.position?.end.offset;
    if (a === undefined || b === undefined) return null;
    const raw = resolved.text.slice(a, b).split('\n');
    // Each line without the marks of a quotation or the indent of a list or note around it.
    const units: { text: string; start: number }[] = [];
    let offset = a;
    let joined = false;
    raw.forEach((r, i) => {
      const text = i === 0 ? r : r.replace(/^(?:[ \t]*>)*[ \t]*/, '');
      if (joined) units[units.length - 1].text += `\n${text}`;
      else units.push({ text, start: offset });
      joined = BREAK_AT_END.test(text);
      offset += r.length + 1;
    });
    // A backslash at the very end has no line to break to (see withoutEndBackslash).
    const last = units[units.length - 1];
    if (last && /(?:^|[^\\])(?:\\\\)*\\$/.test(last.text)) last.text = last.text.slice(0, -1);
    // The notes and link definitions of the document, so that a line read on its own finds them.
    const defs = [...[...footnotes.keys()].map((id) => `[^${id}]: .`), ...[...linkNames].map((id) => `[${id}]: #`)].join('\n\n');
    const read = (text: string): MdNode[] | null => {
      const doc = fromMarkdown(defs ? `${text}\n\n${defs}` : text, MD_OPTIONS) as unknown as MdNode;
      const [first, ...rest] = doc.children ?? [];
      if (!first || first.type !== 'paragraph' || rest.some((r) => r.type !== 'footnoteDefinition' && r.type !== 'definition')) return null;
      return first.children ?? [];
    };
    const out: MdNode[][] = [];
    for (const u of units) {
      const text = u.text.trim();
      if (!text) continue;
      // "::image[...]{...}" on a line of its own stays a line of text here; blocks() makes it the picture.
      if (LEAF_LINE.test(text)) {
        out.push([{ type: 'text', value: text, position: { start: { line: 0, offset: u.start }, end: { line: 0, offset: u.start } } }]);
        continue;
      }
      // A line that would start a list, a quotation or a heading on its own ("1986. That year") is text here.
      const kids = read(text) ?? read(text.replace(/^(\d{1,9})([.)])/, '$1\\$2').replace(/^([!-\/:-@[-`{-~])/, '\\$1'));
      if (!kids) return null;
      out.push(placedAt(kids, u.start));
    }
    return out;
  }

  /**
   * The lines of a paragraph, each as the nodes that make it up (see splitLines). When an italic, bold or
   * struck-through stretch runs from one line into the next, the marks were paired across a line end; the
   * lines are then read one by one, and a remark names the line of the mark left open.
   */
  function paragraphLines(n: MdNode): MdNode[][] {
    const kids = n.children ?? [];
    const crossing = crossingStretches(kids);
    if (!crossing.length) return splitLines(kids);
    const own = ownLines(n);
    if (!own) return splitLines(kids);
    for (const line of new Set(crossing.map(lineOf))) {
      warnings.push({
        message: 'An italic or bold mark (* or _) on this line has no partner on the same line, so it is printed as typed. Each line is a paragraph of its own: put the mark that ends the italics or bold on the line where they start.',
        line,
      });
    }
    return own;
  }

  /**
   * The lines of a paragraph that are block directives on their own ("::image[...]{...}"), read from the
   * paragraph's text as written, in order. The Markdown reader takes them for text when no blank line comes first.
   */
  function leafLines(n: MdNode): MdNode[] {
    const a = n.position?.start.offset;
    const b = n.position?.end.offset;
    if (a === undefined || b === undefined) return [];
    const out: MdNode[] = [];
    for (const src of resolved.text.slice(a, b).split('\n')) {
      if (!LEAF_LINE.test(src.trim())) continue;
      const tree = fromMarkdown(src.trim(), { extensions: [directive()], mdastExtensions: [directiveFromMarkdown()] }) as unknown as MdNode;
      const leaf = tree.children?.[0];
      if (leaf?.type === 'leafDirective') out.push(leaf);
    }
    return out;
  }

  /** A paragraph that holds nothing but one image becomes a figure. */
  function loneImage(n: MdNode): MdNode | null {
    const kids = (n.children ?? []).filter((k) => !(k.type === 'text' && !String(k.value).trim()));
    return kids.length === 1 && kids[0].type === 'image' ? kids[0] : null;
  }

  function parseWidth(v: unknown): number | undefined {
    if (v === undefined || v === null || v === '') return undefined;
    const s = String(v).trim();
    const pct = /^(\d+(?:\.\d+)?)\s*%$/.exec(s);
    const num = pct ? Number(pct[1]) / 100 : Number(s);
    if (!Number.isFinite(num) || num <= 0) return undefined;
    return Math.min(1, num > 1 ? num / 100 : num);
  }

  /**
   * A paragraph whose last line ends in a backslash with nothing after it. The backslash is how the editor marks
   * a line break inside a paragraph (Shift+Enter); at the end of a paragraph there is no next line to break to,
   * and the Markdown reader keeps it as a character, so the book would print "Dear Sir,\". The backslash is
   * dropped. A backslash the author doubled ("C:\\") is a typed backslash and stays.
   */
  function withoutEndBackslash(n: MdNode): MdNode {
    const kids = n.children ?? [];
    const last = kids[kids.length - 1];
    if (!last || last.type !== 'text' || !String(last.value ?? '').endsWith('\\')) return n;
    const a = last.position?.start.offset;
    const b = last.position?.end.offset;
    if (a === undefined || b === undefined) return n;
    const run = /\\+$/.exec(resolved.text.slice(a, b))?.[0].length ?? 0;
    if (run % 2 === 0) return n;
    return { ...n, children: [...kids.slice(0, -1), { ...last, value: String(last.value).slice(0, -1) }] };
  }

  function verse(nodes: MdNode[]): Inline[][][] {
    // Each paragraph is a stanza; each source line is a line of verse.
    const stanzas: Inline[][][] = [];
    for (const para of nodes) {
      if (para.type !== 'paragraph') continue;
      const n = withoutEndBackslash(para);
      const lines: Inline[][] = [[]];
      const flat = inlinesKeepNewlines(n.children ?? []);
      for (const item of flat) {
        if (item === '\n') lines.push([]);
        else lines[lines.length - 1].push(item);
      }
      stanzas.push(lines.filter((l) => l.length > 0));
    }
    return stanzas;
  }

  /** Like inlines(), but newlines and hard breaks come back as "\n" markers. */
  function inlinesKeepNewlines(nodes: MdNode[]): (Inline | '\n')[] {
    const out: (Inline | '\n')[] = [];
    for (const n of nodes) {
      if (n.type === 'text') {
        const parts = String(n.value ?? '').split('\n');
        parts.forEach((p, i) => {
          if (i > 0) out.push('\n');
          if (p) out.push({ t: 'text', v: p });
        });
      } else if (n.type === 'break') {
        out.push('\n');
      } else {
        out.push(...inlines([n]));
      }
    }
    return out;
  }

  function blocks(nodes: MdNode[]): Block[] {
    const out: Block[] = [];
    for (const node of nodes) {
      const line = lineOf(node);
      const n = node.type === 'paragraph' ? withoutEndBackslash(node) : node;
      switch (n.type) {
        case 'paragraph': {
          // Inside a typed passage the line breaks stay inside one paragraph; elsewhere each line is a paragraph.
          const lines = keepLineBreaks ? [n.children ?? []] : paragraphLines(n);
          const leaves = keepLineBreaks ? [] : leafLines(n);
          lines.forEach((kids, i) => {
            const at = line === undefined ? undefined : line + i;
            // "::image[...]{...}" or "::pagebreak" on a line straight after a line of text (no blank line between)
            // is read by the Markdown reader as text; it is the picture or page break the author meant.
            if (leaves.length && kids.length === 1 && kids[0].type === 'text' && LEAF_LINE.test(String(kids[0].value))) {
              const leaf = leaves.shift()!;
              out.push(...blocks([{ ...leaf, position: undefined }]).map((b) => ({ ...b, line: at })));
              return;
            }
            const piece: MdNode = { ...n, children: kids };
            const img = loneImage(piece);
            if (img) {
              const title = String(img.title ?? '');
              out.push({
                t: 'figure',
                src: String(img.url ?? ''),
                alt: String(img.alt ?? ''),
                caption: title ? [{ t: 'text', v: title }] : undefined,
                line: at,
              });
            } else {
              const c = trimInlines(inlines(kids));
              if (c.length) out.push({ t: 'p', c, line: at });
            }
          });
          break;
        }
        case 'heading': {
          const c = inlines(n.children ?? []);
          const level = Math.min(3, Math.max(1, Number(n.depth ?? 1))) as 1 | 2 | 3;
          const base = slugify(mdText(n.children ?? []), 40) || 'section';
          const seen = headingIds.get(base) ?? 0;
          headingIds.set(base, seen + 1);
          out.push({ t: 'h', level, c, id: seen ? `${base}-${seen + 1}` : base, line });
          break;
        }
        case 'thematicBreak':
          out.push({ t: 'scenebreak', line });
          break;
        case 'blockquote':
          out.push({ t: 'quote', c: blocks(n.children ?? []), line });
          break;
        case 'list':
          out.push({
            t: 'list',
            ordered: Boolean(n.ordered),
            start: typeof n.start === 'number' ? n.start : 1,
            items: (n.children ?? []).map((li) => blocks(li.children ?? [])),
            line,
          });
          break;
        case 'table': {
          const rows = (n.children ?? []).map((row) => (row.children ?? []).map((cell) => inlines(cell.children ?? [])));
          out.push({
            t: 'table',
            align: ((n.align as (string | null)[]) ?? []).map((a) => (a === 'left' || a === 'center' || a === 'right' ? a : null)),
            head: rows[0] ?? [],
            rows: rows.slice(1),
            line,
          });
          break;
        }
        case 'code':
          out.push({ t: 'code', v: String(n.value ?? ''), line });
          break;
        case 'footnoteDefinition':
          break; // pulled in at the reference
        case 'html':
          warnings.push({ message: 'Raw HTML is not supported in manuscripts and was left out.', line });
          break;
        case 'leafDirective': {
          const name = String(n.name ?? '');
          const attrs = (n.attributes ?? {}) as Record<string, string | null | undefined>;
          if (name === 'pagebreak') {
            out.push({ t: 'pagebreak', line });
          } else if (name === 'image' || name === 'figure') {
            const src = String(attrs.src ?? '');
            if (!src) {
              warnings.push({ message: 'An ::image directive needs a src, for example {src="images/map.png"}.', line });
              break;
            }
            const cap = inlines(n.children ?? []);
            out.push({
              t: 'figure',
              src,
              alt: String(attrs.alt ?? mdText(n.children ?? [])),
              caption: cap.length ? cap : undefined,
              width: parseWidth(attrs.width),
              bleed: attrs.bleed === 'page' || attrs.bleed === 'full' ? 'page' : undefined,
              line,
            });
          } else {
            out.push({ t: 'p', c: [{ t: 'text', v: literalDirective(n) }], line });
          }
          break;
        }
        case 'containerDirective': {
          const name = String(n.name ?? '');
          const kids = n.children ?? [];
          const labelNode = kids.find((k) => (k.data as { directiveLabel?: boolean } | undefined)?.directiveLabel);
          const body = kids.filter((k) => k !== labelNode);
          const title = labelNode ? inlines(labelNode.children ?? []) : undefined;
          if (CALLOUT_KINDS.has(name)) {
            out.push({ t: 'callout', kind: name === 'box' ? 'callout' : name, title, c: blocks(body), line });
          } else if (name === 'verse' || name === 'poem') {
            out.push({ t: 'verse', stanzas: verse(body), line });
          } else if (name === 'center' || name === 'centre') {
            out.push({ t: 'align', align: 'center', c: blocks(body), line });
          } else if (name === 'right') {
            out.push({ t: 'align', align: 'right', c: blocks(body), line });
          } else if (name === 'typed' || name === 'typewriter') {
            const outer = keepLineBreaks;
            keepLineBreaks = true;
            const c = blocks(body);
            keepLineBreaks = outer;
            out.push({ t: 'typed', c, line });
          } else {
            warnings.push({ message: `Unknown block ":::${name}" was treated as ordinary text.`, line });
            out.push(...blocks(body));
          }
          break;
        }
        default:
          if (n.children) out.push(...blocks(n.children));
      }
    }
    return out;
  }

  const result = blocks(tree.children ?? []);
  for (const [id, def] of footnotes) {
    if (!usedFootnotes.has(id)) warnings.push({ message: `Note text [^${id}] is never referenced.`, line: lineOf(def) });
  }
  return { blocks: result, warnings };
}
