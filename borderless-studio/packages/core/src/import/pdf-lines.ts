/**
 * Step 2 of the PDF import: from positioned fragments to lines in reading
 * order, for each page. Handles drop capitals, raised note numbers, text in
 * two columns, and removes what repeats at the top and bottom of pages
 * (running heads and page numbers).
 */
import type { PdfFont, PdfFrag, PdfPageText, PdfText } from './pdf-text';

export const ITALIC = 1;
export const BOLD = 2;

export interface Part {
  text: string;
  /** Bit 1 italic, bit 2 bold. */
  style: number;
  /** Raised small text (a note number, "th" in 4th). */
  sup: boolean;
  size: number;
}

export interface Line {
  page: number;
  /** Baseline, points from the top of the page. */
  y: number;
  x0: number;
  x1: number;
  /** Size of most of its letters. */
  size: number;
  parts: Part[];
  text: string;
  /** Column on a page set in columns (0 is the first). */
  col: number;
  /** Left and right edge of the text block this line belongs to (filled in by measure()). */
  left: number;
  right: number;
  /** Distance to the baseline of the line before on the same page and column; Infinity for the first. */
  gap: number;
  gapAfter: number;
  first: boolean;
  last: boolean;
  rtl: boolean;
  /** Number of wide gaps inside the line (tab stops, table cells). */
  holes: number;
  /** The line cut at gaps of about a letter's height or more: the cells, if this is a row of a table. */
  cells: { x0: number; x1: number; text: string; bold: boolean }[];
  /** Width of the first word, for "would it have fitted on the line before". */
  firstWordWidth: number;
  /** Set on lines that sit beside a drop capital: where the paragraph really starts. */
  shiftedFrom?: number;
  /** Set on the first line beside a drop capital: the baseline of the capital, which can hang below a short paragraph. */
  capBase?: number;
  /** Centred between the margins (and not simply a full line of a block that is indented on both sides). */
  centred: boolean;
}

export interface PageLines {
  number: number;
  width: number;
  height: number;
  lines: Line[];
  columns: number;
  /** Text removed as running heads or page numbers. */
  removed: { text: string; kind: 'head' | 'number' }[];
}

const median = (v: number[]): number => {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

export function modeOf(values: number[], bucket: number): number {
  const counts = new Map<number, number>();
  let best = 0;
  let bestN = 0;
  for (const v of values) {
    const k = Math.round(v / bucket);
    const n = (counts.get(k) ?? 0) + 1;
    counts.set(k, n);
    if (n > bestN) { bestN = n; best = k; }
  }
  return best * bucket;
}

/** The size most of the text is set in. */
export function bodySizeOf(text: PdfText): number {
  const weight = new Map<number, number>();
  for (const p of text.pages) for (const f of p.frags) {
    const k = Math.round(f.size * 4);
    weight.set(k, (weight.get(k) ?? 0) + f.str.trim().length);
  }
  let best = 48;
  let bestN = -1;
  for (const [k, n] of weight) if (n > bestN) { bestN = n; best = k; }
  return best / 4;
}

/** Odd characters PDFs carry: ligatures PDF.js did not split, soft hyphens in the middle of lines, exotic spaces. */
export function cleanChars(s: string): string {
  return s
    .replace(/\uFB00/g, 'ff').replace(/\uFB01/g, 'fi').replace(/\uFB02/g, 'fl').replace(/\uFB03/g, 'ffi').replace(/\uFB04/g, 'ffl').replace(/\uFB05|\uFB06/g, 'st')
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000\t]/g, ' ')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/[\u0000-\u0008\u000B-\u001F]/g, '');
}

interface Row { y: number; size: number; frags: PdfFrag[] }

function styleOf(f: PdfFrag, fonts: PdfFont[]): number {
  const font = fonts[f.font];
  return (font?.italic || f.skew ? ITALIC : 0) | (font?.bold ? BOLD : 0);
}

/** One row of fragments as a line: fragments in reading order, spaces where the PDF leaves a gap. */
function buildLine(frags: PdfFrag[], page: number, fonts: PdfFont[], hostSize: number, baseline: number): Line {
  const rtl = frags.filter((f) => f.rtl).length > frags.length / 2;
  const sorted = [...frags].sort((a, b) => (rtl ? b.x + b.w - (a.x + a.w) : a.x - b.x));
  const parts: Part[] = [];
  let prev: PdfFrag | null = null;
  let holes = 0;
  const cells: Line['cells'] = [];
  for (const f of sorted) {
    const text = cleanChars(f.str);
    if (!text) continue;
    const sup = f.size < hostSize * 0.8 && f.y < baseline - hostSize * 0.12 && text.trim().length <= 6;
    const style = styleOf(f, fonts);
    let glue = '';
    if (prev) {
      const gapWidth = rtl ? prev.x - (f.x + f.w) : f.x - (prev.x + prev.w);
      const lastText = parts[parts.length - 1]?.text ?? '';
      if (gapWidth > Math.max(f.size, prev.size) * 0.2 && !/\s$/.test(lastText) && !/^\s/.test(text)) glue = ' ';
      if (gapWidth > Math.max(f.size, prev.size) * 1.8) holes++;
      if (text.trim() && gapWidth > Math.max(f.size, prev.size) * 0.9) cells.push({ x0: f.x, x1: f.x + f.w, text: '', bold: true });
    }
    if (text.trim()) {
      if (!cells.length) cells.push({ x0: f.x, x1: f.x + f.w, text: '', bold: true });
      const cell = cells[cells.length - 1];
      cell.text += (glue && cell.text ? ' ' : '') + text;
      cell.x0 = Math.min(cell.x0, f.x);
      cell.x1 = Math.max(cell.x1, f.x + f.w);
      cell.bold &&= (style & BOLD) !== 0;
    }
    const last = parts[parts.length - 1];
    if (last && last.style === style && last.sup === sup) last.text += glue + text;
    else {
      if (glue && last) last.text += glue;
      parts.push({ text, style, sup, size: f.size });
    }
    if (text.trim()) prev = f;
  }
  const inked = sorted.filter((f) => f.str.trim());
  const x0 = Math.min(...inked.map((f) => f.x));
  const x1 = Math.max(...inked.map((f) => f.x + f.w));
  const text = parts.map((p) => p.text).join('').replace(/\s+/g, ' ').trim();
  // Width of the first word, from the share of the line's letters it takes up.
  const firstWord = text.split(' ')[0] ?? '';
  const firstWordWidth = text.length ? ((x1 - x0) * firstWord.length) / text.length : 0;
  return { page, y: baseline, x0, x1, size: hostSize, parts, text, col: 0, left: x0, right: x1, gap: Infinity, gapAfter: Infinity, first: false, last: false, rtl, holes, cells: cells.map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() })), firstWordWidth, centred: false };
}

/** Rows of one page: fragments that share a baseline. Small raised or lowered fragments join the row they touch. */
function rowsOf(frags: PdfFrag[]): Row[] {
  const rows: Row[] = [];
  for (const f of frags) {
    if (!f.str.trim() && !rows.length) continue;
    let host: Row | null = null;
    // Usually the fragment continues the row before it.
    for (let i = rows.length - 1; i >= 0 && i >= rows.length - 400; i--) {
      const r = rows[i];
      const tol = 0.25 * Math.max(r.size, f.size);
      if (Math.abs(f.y - r.y) <= tol) { host = r; break; }
    }
    if (host) {
      host.frags.push(f);
      if (f.size > host.size && f.str.trim()) { host.size = f.size; host.y = f.y; }
    } else rows.push({ y: f.y, size: f.str.trim() ? f.size : 0, frags: [f] });
  }
  // The size and baseline of a row are those of most of its letters (a stray space in another size does not count).
  for (const r of rows) {
    const weight = new Map<number, { n: number; y: number }>();
    for (const f of r.frags) {
      const n = f.str.trim().length;
      if (!n) continue;
      const k = Math.round(f.size * 4);
      const w = weight.get(k) ?? { n: 0, y: f.y };
      w.n += n;
      weight.set(k, w);
    }
    const best = [...weight].sort((a, b) => b[1].n - a[1].n)[0];
    if (best) { r.size = best[0] / 4; r.y = best[1].y; }
  }
  // A row of nothing but a small number or mark next to a bigger row is a note number set above or below the line.
  const out: Row[] = [];
  const used = new Set<Row>();
  for (const r of rows) {
    const inked = r.frags.filter((f) => f.str.trim());
    if (!inked.length) { used.add(r); continue; }
    const tiny = inked.map((f) => f.str.trim()).join('').length <= 5;
    if (!tiny) continue;
    const x0 = Math.min(...inked.map((f) => f.x));
    const x1 = Math.max(...inked.map((f) => f.x + f.w));
    let best: Row | null = null;
    for (const h of rows) {
      if (h === r || used.has(h) || h.size * 0.8 <= r.size) continue;
      const dy = h.y - r.y; // positive: r is above the baseline of h
      if (dy < -0.35 * h.size || dy > 0.75 * h.size) continue;
      const hi = h.frags.filter((f) => f.str.trim());
      if (hi.map((f) => f.str.trim()).join('').length <= 5) continue;
      // It must touch the text of the row: just before its start, just after its end, or in a gap inside.
      const touches = hi.some((f) => Math.abs(f.x + f.w - x0) < h.size * 0.6 || Math.abs(f.x - x1) < h.size * 0.6);
      if (touches && (!best || Math.abs(dy) < Math.abs(best.y - r.y))) best = h;
    }
    if (best) {
      best.frags.push(...r.frags);
      used.add(r);
    }
  }
  for (const r of rows) if (!used.has(r)) out.push(r);
  return out;
}

interface DropCap { text: string; x: number; x1: number; y: number; size: number; style: number }

/** Large first letters that hang down beside the first lines of a chapter. They are taken out and put back in front of their word. */
function takeDropCaps(frags: PdfFrag[], body: number, fonts: PdfFont[]): { rest: PdfFrag[]; caps: DropCap[] } {
  const caps: DropCap[] = [];
  const rest: PdfFrag[] = [];
  for (const f of frags) {
    const t = f.str.trim();
    // A quotation mark alone is never the capital itself; it is joined to the capital beside it below.
    const letters = t.replace(/[\u201C\u201D\u2018\u2019"'\u00AB\u00BB\u201E]/g, '');
    const big = f.size >= body * 1.7 && letters.length >= 1 && letters.length <= 2;
    if (big) {
      const beside = frags.filter((g) => g !== f && g.size <= body * 1.3 && g.str.trim().length > 3 && g.x >= f.x + f.w - 3 && g.x <= f.x + f.w + body * 2.5 && g.y > f.y - f.size * 0.95 && g.y <= f.y + 2);
      if (beside.length >= 1) {
        caps.push({ text: cleanChars(t), x: f.x, x1: f.x + f.w, y: f.y, size: f.size, style: styleOf(f, fonts) });
        continue;
      }
    }
    rest.push(f);
  }
  // An opening quotation mark set smaller just before a drop capital belongs to it: "It was...
  for (const cap of caps) {
    const at = rest.findIndex((g) => /^[\u201C\u2018"'\u00AB\u201E]$/.test(g.str.trim()) && g.size <= cap.size && g.size >= body * 0.8
      && g.x + g.w <= cap.x + 1 && g.x + g.w >= cap.x - body * 1.5 && g.y > cap.y - cap.size && g.y < cap.y);
    if (at < 0) continue;
    const [q] = rest.splice(at, 1);
    cap.text = q.str.trim() + cap.text;
    cap.x = q.x;
  }
  return { rest, caps };
}

/** Lines of one page in reading order. */
function pageLines(page: PdfPageText, index: number, body: number, fonts: PdfFont[], known: (w: string) => boolean): PageLines {
  const { rest, caps } = takeDropCaps(page.frags, body, fonts);
  const rows = rowsOf(rest);
  // Split rows at wide gaps into segments; a page of two columns has such a gap in every row at the same place.
  interface Seg { row: Row; frags: PdfFrag[]; x0: number; x1: number }
  const segs: Seg[] = [];
  for (const row of rows) {
    const inked = row.frags.filter((f) => f.str.trim()).sort((a, b) => a.x - b.x);
    if (!inked.length) continue;
    let cur: PdfFrag[] = [];
    let end = -Infinity;
    const push = () => { if (cur.length) segs.push({ row, frags: cur, x0: Math.min(...cur.map((f) => f.x)), x1: Math.max(...cur.map((f) => f.x + f.w)) }); };
    for (const f of [...row.frags].sort((a, b) => a.x - b.x)) {
      if (!f.str.trim()) { if (cur.length) cur.push(f); continue; }
      if (cur.length && f.x - end > Math.max(row.size * 1.6, 12)) { push(); cur = []; }
      cur.push(f);
      end = Math.max(end, f.x + f.w);
    }
    push();
  }
  // Is there a gutter? A band no body text crosses, with plenty of full lines on both sides at the same heights.
  const bodySegs = segs.filter((s) => s.row.size >= body * 0.75 && s.row.size <= body * 1.3);
  let gutter: [number, number] | null = null;
  if (bodySegs.length >= 16) {
    const X0 = Math.min(...bodySegs.map((s) => s.x0));
    const X1 = Math.max(...bodySegs.map((s) => s.x1));
    const W = X1 - X0;
    let best: [number, number] | null = null;
    let runStart: number | null = null;
    for (let x = X0 + W * 0.2; x <= X1 - W * 0.2 + 1; x += 1) {
      const crossing = bodySegs.filter((s) => s.x0 < x - 0.5 && s.x1 > x + 0.5).length;
      const free = crossing <= Math.max(1, bodySegs.length * 0.04) && x <= X1 - W * 0.2;
      if (free && runStart === null) runStart = x;
      if (!free && runStart !== null) {
        if (!best || x - runStart > best[1] - best[0]) best = [runStart, x];
        runStart = null;
      }
    }
    if (best && best[1] - best[0] >= 7) {
      const mid = (best[0] + best[1]) / 2;
      const left = bodySegs.filter((s) => s.x1 <= mid);
      const right = bodySegs.filter((s) => s.x0 >= mid);
      const full = (list: Seg[]) => {
        const w = Math.max(...list.map((s) => s.x1)) - Math.min(...list.map((s) => s.x0));
        return list.filter((s) => s.x1 - s.x0 >= w * 0.6).length / list.length;
      };
      const span = (list: Seg[]): [number, number] => [Math.min(...list.map((s) => s.row.y)), Math.max(...list.map((s) => s.row.y))];
      if (left.length >= 8 && right.length >= 8 && full(left) >= 0.5 && full(right) >= 0.5) {
        const [a0, a1] = span(left);
        const [b0, b1] = span(right);
        const overlap = Math.min(a1, b1) - Math.max(a0, b0);
        if (overlap > 0.5 * Math.min(a1 - a0, b1 - b0)) gutter = best;
      }
    }
  }
  const lines: Line[] = [];
  if (gutter) {
    const mid = (gutter[0] + gutter[1]) / 2;
    // Rows that cross the gutter (a heading over both columns) stay where they are; between them, the left column is read before the right.
    const byRow = new Map<Row, Seg[]>();
    for (const s of segs) byRow.set(s.row, [...(byRow.get(s.row) ?? []), s]);
    const ordered = [...byRow.keys()].sort((a, b) => a.y - b.y);
    let band: { left: Seg[]; right: Seg[] } = { left: [], right: [] };
    const flush = () => {
      for (const s of band.left) lines.push({ ...buildLine(s.frags, index, fonts, s.row.size, s.row.y), col: 0 });
      for (const s of band.right) lines.push({ ...buildLine(s.frags, index, fonts, s.row.size, s.row.y), col: 1 });
      band = { left: [], right: [] };
    };
    for (const row of ordered) {
      const list = byRow.get(row)!;
      const crosses = list.some((s) => s.x0 < mid - 2 && s.x1 > mid + 2);
      if (crosses) {
        flush();
        lines.push({ ...buildLine(list.flatMap((s) => s.frags), index, fonts, row.size, row.y), col: -1 });
      } else for (const s of list) (s.x1 <= mid + 2 ? band.left : band.right).push(s);
    }
    flush();
  } else {
    for (const row of [...rows].sort((a, b) => a.y - b.y)) {
      if (!row.frags.some((f) => f.str.trim())) continue;
      lines.push(buildLine(row.frags, index, fonts, row.size, row.y));
    }
  }
  // Put drop capitals back in front of the first line beside them.
  for (const cap of caps) {
    const beside = lines.filter((l) => l.x0 >= cap.x1 - 3 && l.x0 <= cap.x1 + body * 2.5 && l.y > cap.y - cap.size * 0.95 && l.y <= cap.y + 2).sort((a, b) => a.y - b.y);
    if (!beside.length) continue;
    const firstLine = beside[0];
    // "A" and "I" can be words of their own. The gap after a drop capital is the same either way, so the words decide:
    // "A" + "mina" is a word the book knows, "A" + "low" is not, but "low" is.
    const letter = cap.text.replace(/[^\p{L}]/gu, '');
    const token = (firstLine.text.split(' ')[0] ?? '').replace(/[^\p{L}'\u2019-]/gu, '').toLowerCase();
    const alone = /^[AI]$/.test(letter) && token.length > 0 && !known(letter.toLowerCase() + token) && known(token);
    // Many books leave the opening quotation mark out in front of a drop capital ("I" + "t was never about the
    // money," she said). A closing mark with no opening one before it shows that it belongs there.
    const besideText = beside.map((l) => l.text).join(' ');
    const close = besideText.indexOf('\u201D');
    const quote = /^\p{L}/u.test(cap.text) && close > 0 && !besideText.slice(0, close).includes('\u201C') ? '\u201C' : '';
    const capText = quote + (alone ? `${cap.text} ` : cap.text);
    firstLine.parts.unshift({ text: capText, style: firstLine.parts[0]?.style ?? 0, sup: false, size: firstLine.size });
    firstLine.text = capText + firstLine.text;
    firstLine.capBase = cap.y;
    for (const l of beside) { l.shiftedFrom = l.x0; l.x0 = cap.x; }
  }
  return { number: page.number, width: page.width, height: page.height, lines, columns: gutter ? 2 : 1, removed: [] };
}

const PAGE_NUMBER = /^[\s\-\u2013\u2014\u2022|.\u00B7[\](){}]*(?:page\s+|p\.\s*)?(?:\d{1,4}|[ivxlcdm]{1,8})(?:\s*(?:of|\/)\s*\d{1,4})?[\s\-\u2013\u2014\u2022|.\u00B7[\](){}]*$/i;

/** What a repeated line looks like with its page number taken out. */
function signature(text: string): string {
  if (PAGE_NUMBER.test(text)) return '#';
  return text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
}

/**
 * Remove running heads and page numbers: lines at the very top or very
 * bottom of pages, at the same height on page after page, whose text repeats
 * (apart from the number). A chapter title used as a running head repeats
 * only within its chapter, which is enough.
 */
function removeFurniture(pages: PageLines[]): void {
  for (const zone of ['top', 'bottom'] as const) {
    for (let round = 0; round < 3; round++) {
      const cands: { page: PageLines; line: Line; sig: string }[] = [];
      for (const page of pages) {
        if (!page.lines.length) continue;
        const line = page.lines.reduce((a, b) => (zone === 'top' ? (b.y < a.y ? b : a) : (b.y > a.y ? b : a)));
        const inZone = zone === 'top' ? line.y < page.height * 0.2 : line.y > page.height * 0.8;
        if (!inZone || line.text.length > 120) continue;
        cands.push({ page, line, sig: signature(line.text) });
      }
      // Group by height on the page.
      cands.sort((a, b) => a.line.y - b.line.y);
      const clusters: typeof cands[] = [];
      for (const c of cands) {
        const cur = clusters[clusters.length - 1];
        if (cur && c.line.y - cur[cur.length - 1].line.y <= 2.5) cur.push(c);
        else clusters.push([c]);
      }
      let removedAny = false;
      for (const cluster of clusters) {
        if (cluster.length < 3) continue;
        const counts = new Map<string, number>();
        for (const c of cluster) counts.set(c.sig, (counts.get(c.sig) ?? 0) + 1);
        const repeating = cluster.filter((c) => c.sig === '#' || (counts.get(c.sig) ?? 0) >= 2).length;
        if (repeating / cluster.length < 0.6) continue;
        for (const c of cluster) {
          // The body's own first or last line never sits at this height, so everything here goes.
          c.page.lines.splice(c.page.lines.indexOf(c.line), 1);
          c.page.removed.push({ text: c.line.text, kind: c.sig === '#' ? 'number' : 'head' });
          removedAny = true;
        }
      }
      if (!removedAny) break;
    }
  }
}

export interface Layout {
  pages: PageLines[];
  bodySize: number;
  bodyFont: PdfFont | null;
  /** Usual distance between the baselines of two lines of running text. */
  lead: number;
}

export function layoutOf(text: PdfText, isWord?: (w: string) => boolean): Layout {
  const bodySize = bodySizeOf(text);
  // Every word of the document in lower case, for the few places where spelling has to decide.
  const seen = new Set<string>();
  for (const p of text.pages) for (const f of p.frags) for (const w of f.str.toLowerCase().split(/[^\p{L}'\u2019-]+/u)) if (w.length > 1) seen.add(w);
  const known = (w: string): boolean => seen.has(w) || Boolean(isWord?.(w));
  const pages = text.pages.map((p, i) => pageLines(p, i, bodySize, text.fonts, known));
  removeFurniture(pages);
  // The font most of the text is set in.
  const fontWeight = new Map<number, number>();
  for (const p of text.pages) for (const f of p.frags) fontWeight.set(f.font, (fontWeight.get(f.font) ?? 0) + f.str.length);
  const bodyFontIndex = [...fontWeight].sort((a, b) => b[1] - a[1])[0]?.[0];
  const gaps: number[] = [];
  for (const page of pages) {
    for (let i = 0; i < page.lines.length; i++) {
      const l = page.lines[i];
      const prev = page.lines[i - 1];
      const next = page.lines[i + 1];
      l.first = !prev;
      l.last = !next;
      l.gap = prev && prev.col === l.col && l.y > prev.y ? l.y - prev.y : Infinity;
      l.gapAfter = next && next.col === l.col && next.y > l.y ? next.y - l.y : Infinity;
      if (Number.isFinite(l.gap) && Math.abs(l.size - bodySize) < bodySize * 0.08 && prev && Math.abs(prev.size - bodySize) < bodySize * 0.08) gaps.push(l.gap);
    }
  }
  const lead = gaps.length ? modeOf(gaps, 0.25) : bodySize * 1.2;
  measure(pages, bodySize);
  return { pages, bodySize, bodyFont: bodyFontIndex === undefined ? null : text.fonts[bodyFontIndex] ?? null, lead: lead || median(gaps) || bodySize * 1.2 };
}

/** Left and right edge of the text block for every line: by page, by column, and steadied by the pages of the same side (left or right hand). */
function measure(pages: PageLines[], body: number): void {
  const isBody = (l: Line) => Math.abs(l.size - body) < body * 0.08;
  const edges = (lines: Line[]): { left: number; right: number; n: number } | null => {
    const b = lines.filter(isBody);
    if (!b.length) return null;
    const xs = b.map((l) => l.x0).sort((a, c) => a - c);
    // The left edge: the smallest start that at least two lines share (one stray line further left is ignored).
    let left = xs[0];
    for (let i = 0; i < xs.length - 1; i++) if (xs[i + 1] - xs[i] <= 1) { left = xs[i]; break; }
    const right = Math.max(...b.map((l) => l.x1));
    return { left, right, n: b.length };
  };
  const perPage = pages.map((p) => (p.columns === 1 ? edges(p.lines) : null));
  // Pages of the same hand share their margins.
  const hand = [0, 1].map((parity) => {
    const list = perPage.filter((e, i) => e && e.n >= 8 && i % 2 === parity) as { left: number; right: number; n: number }[];
    if (!list.length) return null;
    const left = modeOf(list.map((e) => e.left), 1);
    const rights = list.filter((e) => Math.abs(e.left - left) <= 2).map((e) => e.right).sort((a, b) => a - b);
    return { left, right: rights.length ? rights[Math.min(rights.length - 1, Math.floor(rights.length * 0.97))] : 0 };
  });
  pages.forEach((page, i) => {
    if (page.columns > 1) {
      for (const col of [-1, 0, 1]) {
        const lines = page.lines.filter((l) => l.col === col);
        const e = edges(lines) ?? { left: Math.min(...lines.map((l) => l.x0)), right: Math.max(...lines.map((l) => l.x1)) };
        for (const l of lines) { l.left = e.left; l.right = e.right; }
      }
      return;
    }
    const own = perPage[i];
    const h = hand[i % 2] ?? hand[(i + 1) % 2];
    let left = own?.left ?? h?.left ?? Math.min(...page.lines.map((l) => l.x0), Infinity);
    let right = own?.right ?? h?.right ?? Math.max(...page.lines.map((l) => l.x1), 0);
    if (h) {
      // A page with only a few lines (a chapter's last page, a dedication) takes the margins of its hand.
      if (!own || own.n < 8 || Math.abs(own.left - h.left) <= 2) { left = h.left; right = Math.max(right, h.right); }
      // A page whose every line is indented or centred still belongs to the same text block.
      else if (own.left > h.left && own.right <= h.right + 2) { left = h.left; right = h.right; }
    }
    for (const l of page.lines) { l.left = left; l.right = right; }
  });
  // Centred lines. A full line of a quotation indented on both sides is also symmetrical, but its
  // neighbours start at the same place; centred lines of different lengths never do.
  // The middle is that of the text block, or of the page: where the right edge is ragged the block's
  // right edge is only known to within a word, while the page is usually laid out symmetrically.
  for (const page of pages) {
    const symmetrical = (l: Line): boolean => {
      const width = l.right - l.left;
      if (width <= 0) return false;
      const c = (l.x0 + l.x1) / 2;
      const free = l.x0 - l.left > body * 0.8 && l.right - l.x1 > body * 0.8;
      return free && (Math.abs(c - (l.left + l.right) / 2) <= 3.5 || Math.abs(c - page.width / 2) <= 2.5);
    };
    page.lines.forEach((l, i) => {
      if (!symmetrical(l)) return;
      const near = [page.lines[i - 1], page.lines[i + 1]].filter((n): n is Line => Boolean(n) && n.col === l.col && Math.abs(n.y - l.y) <= l.size * 2.6 && Math.abs(n.size - l.size) < 0.6);
      // Not centred: a neighbour that starts at the same place and is itself off centre, or one that starts and ends
      // at the same places (two full lines of a block set in from both margins; their ends can differ by a hanging comma).
      l.centred = !near.some((n) => Math.abs(n.x0 - l.x0) <= 1 && (!symmetrical(n) || Math.abs(n.x1 - l.x1) <= 3));
    });
  }
}
