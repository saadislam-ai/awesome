/**
 * The PDF import, end to end: the sample book is typeset as a KDP paperback
 * interior, that PDF is imported the way the app imports a manuscript, and
 * the result is compared word by word with the sample book's own text.
 *
 * Both sides become streams of words, paragraph ends, scene breaks and
 * footnote marks, and a shortest-edit diff pairs them up. Counted:
 *   lost / added  words of the book missing from the import, and words the import has in excess
 *   broken        words that came through in pieces or glued together
 *   merged / split  paragraph ends that went missing, or appeared where the book has none
 * The numbers this test finds are printed in one line.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { bundledSpecsDir, cleanTitle, exportInterior, importFile, loadSpecs, openBook, type BuildContext, type ImportedBook, type PdfImportResult } from '@borderless/core';
import { NodeHost, REPO_ROOT } from '../src/nodeHost';

const host = new NodeHost();
const sampleDir = path.join(REPO_ROOT, 'sample-book').replace(/\\/g, '/');
const tmp = path.join(os.tmpdir(), `borderless-pdf-import-${process.pid}`).replace(/\\/g, '/');

/* ---------------------------------------------------------------- */
/* The sample book's own text, in the order of the binder            */
/* ---------------------------------------------------------------- */

interface Item { title: string; kind: string; text: string }
interface BinderNode { type: string; title: string; file?: string; include?: boolean; children?: BinderNode[] }

function bookText(): Item[] {
  const binder = JSON.parse(fs.readFileSync(`${sampleDir}/manuscript/binder.json`, 'utf8')) as { roots: (BinderNode & { role: string })[] };
  const read = (n: BinderNode): string => (n.file && n.include !== false ? fs.readFileSync(`${sampleDir}/manuscript/${n.file}`, 'utf8').trim() : '');
  const items: Item[] = [];
  for (const root of binder.roots) {
    for (const n of root.children ?? []) {
      if (n.include === false) continue;
      if (root.role !== 'body') {
        if (n.file) items.push({ title: n.title, kind: root.role, text: read(n) });
        continue;
      }
      if (n.type === 'part') items.push({ title: n.title, kind: 'part', text: '' });
      for (const ch of n.type === 'part' ? n.children ?? [] : [n]) {
        // A chapter is its scenes with a scene break between them; footnote texts go to the end, as in print.
        const notes: string[] = [];
        const scenes = (ch.children ?? []).map(read).filter(Boolean).map((s) => s.split(/\n{2,}/).filter((p) => (/^\[\^[^\]]+\]:/.test(p) ? (notes.push(p), false) : true)).join('\n\n'));
        items.push({ title: ch.title, kind: 'chapter', text: [scenes.join('\n\n***\n\n'), ...notes].join('\n\n') });
      }
    }
  }
  return items;
}

/* ---------------------------------------------------------------- */
/* Comparing two texts                                               */
/* ---------------------------------------------------------------- */

const PARA = '¶';
const SCENE = '⁂';
const NOTE = '†';
interface Tok { key: string; raw: string; italic: boolean }

/** The app's Markdown as a stream of words and marks. What print does not show (index marks, picture files) is left out. */
function tokens(md: string): Tok[] {
  const paras: string[] = [];
  const notes: string[] = [];
  for (let chunk of md.replace(/\r/g, '').split(/\n{2,}/)) {
    chunk = chunk.trim()
      .replace(/^:::(?:verse)?\s*$/gm, '').replace(/^:::(?:note|callout|tip|warning)(?:\[([^\]]*)\])?\s*$/gm, (_, t: string | undefined) => t ?? '').replace(/^::pagebreak\s*$/gm, '')
      .replace(/\s*:index\[[^\]]*\]/g, '').replace(/::image\[([^\]]*)\]\{[^}]*\}/g, '$1').replace(/:(?:sc|sup|sub)\[([^\]]*)\]/g, '$1')
      .replace(/!\[[^\]]*\]\([^)"]*(?:"([^"]*)")?\)/g, (_, cap: string | undefined) => cap ?? '');
    if (!chunk) continue;
    if (/^\|.*\|\s*$/m.test(chunk)) chunk = chunk.split('\n').filter((row) => !/^\|[\s:|-]+\|\s*$/.test(row)).map((row) => row.replace(/^\||\|\s*$/g, '').replace(/\s*\|\s*/g, ' ').trim()).join('\n');
    const def = /^\[\^([^\]]+)\]:\s*([\s\S]*)$/.exec(chunk);
    if (def) { notes.push(def[2]); continue; }
    for (const line of chunk.split('\n')) {
      const t = line.trim();
      if (/^(\*\s*){3,}$/.test(t)) paras.push(SCENE);
      else if (t) paras.push(t.replace(/^>\s?/, '').replace(/^#{1,6}\s+/, '').replace(/^(?:[-+]|\d+[.)])\s+/, '').replace(/\\$/, ''));
    }
  }
  const out: Tok[] = [];
  for (const p of [...paras, ...notes]) {
    if (p === SCENE) { out.push({ key: SCENE, raw: SCENE, italic: false }); continue; }
    let italic = false;
    let word = '';
    let wordItalic = false;
    const flush = () => {
      if (word) out.push({ key: word.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"'), raw: word, italic: wordItalic });
      word = '';
      wordItalic = false;
    };
    for (let i = 0; i < p.length; i++) {
      const ch = p[i];
      if (ch === '\\' && i + 1 < p.length) { word += p[++i]; wordItalic ||= italic; continue; }
      if (ch === '[' && p[i + 1] === '^' && p.indexOf(']', i) > 0) { flush(); out.push({ key: NOTE, raw: NOTE, italic: false }); i = p.indexOf(']', i); continue; }
      if (ch === '*' || ch === '_') {
        let n = 1;
        while (p[i + n] === ch) n++;
        if (ch === '_' && /\w/.test(p[i - 1] ?? '') && /\w/.test(p[i + n] ?? '')) { word += ch; continue; }
        if (n !== 2) italic = !italic;
        i += n - 1;
        continue;
      }
      if (/\s/.test(ch)) { flush(); continue; }
      word += ch;
      wordItalic ||= italic;
    }
    flush();
    out.push({ key: PARA, raw: PARA, italic: false });
  }
  return out;
}

/** Shortest edit script between two lists (Myers): the pairs of positions that match. */
function matches(a: string[], b: string[]): [number, number][] {
  const max = a.length + b.length;
  const off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < a.length && y < b.length && a[x] === b[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= a.length && y >= b.length) { found = d; break; }
    }
  }
  const out: [number, number][] = [];
  let x = a.length;
  let y = b.length;
  for (let d = found; d > 0; d--) {
    const at = (k: number) => trace[d][k + d + 1];
    const k = x - y;
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const prevX = at(prevK);
    while (x > prevX && y > prevX - prevK) out.push([--x, --y]);
    x = prevX;
    y = prevX - prevK;
  }
  while (x > 0 && y > 0) out.push([--x, --y]);
  return out.reverse();
}

interface Tally {
  words: number; lost: string[]; added: string[]; broken: string[]; paragraphs: number; merged: number; split: number;
  italic: number; italicKept: number; italicExtra: number; notes: number; notesKept: number; scenes: number; scenesKept: number;
}

function compare(expected: string, actual: string, t: Tally): void {
  const A = tokens(expected);
  const B = tokens(actual);
  const mark = (k: string) => k === PARA || k === SCENE || k === NOTE;
  t.words += A.filter((x) => !mark(x.key)).length;
  t.paragraphs += A.filter((x) => x.key === PARA).length;
  t.notes += A.filter((x) => x.key === NOTE).length;
  t.scenes += A.filter((x) => x.key === SCENE).length;
  const letters = (l: Tok[]) => l.map((x) => x.raw).join('').toLowerCase().replace(/[-­\u2010]/g, '');
  let ia = 0;
  let ib = 0;
  for (const [x, y] of [...matches(A.map((k) => k.key), B.map((k) => k.key)), [A.length, B.length]]) {
    // What lies between two matches is a change: words lost and added, or one word broken differently.
    const wa = A.slice(ia, x).filter((k) => !mark(k.key));
    const wb = B.slice(ib, y).filter((k) => !mark(k.key));
    if (wa.length && wb.length && letters(wa) === letters(wb)) t.broken.push(`${wa.map((k) => k.raw).join(' ')} > ${wb.map((k) => k.raw).join(' ')}`);
    else { t.lost.push(...wa.map((k) => k.raw)); t.added.push(...wb.map((k) => k.raw)); }
    const pa = A.slice(ia, x).filter((k) => k.key === PARA).length;
    const pb = B.slice(ib, y).filter((k) => k.key === PARA).length;
    if (pa > pb) t.merged += pa - pb; else t.split += pb - pa;
    if (x < A.length) {
      const [ta, tb] = [A[x], B[y]];
      if (ta.key === NOTE) t.notesKept++;
      else if (ta.key === SCENE) t.scenesKept++;
      else if (ta.key !== PARA) {
        if (ta.italic) t.italic++;
        if (ta.italic && tb.italic) t.italicKept++;
        if (!ta.italic && tb.italic) t.italicExtra++;
      }
    }
    ia = x + 1;
    ib = y + 1;
  }
}

/* ---------------------------------------------------------------- */

let imported: PdfImportResult;
let pages = 0;
const progress: number[] = [];

beforeAll(async () => {
  fs.mkdirSync(tmp, { recursive: true });
  const { resources } = await host.paths();
  const ctx: BuildContext = { host, project: await openBook(host, sampleDir), specs: await loadSpecs(host, bundledSpecsDir(resources)), resourcesDir: resources };
  const interior = await exportInterior(ctx, { formatId: 'paperback', platform: 'kdp', outFile: `${tmp}/interior.pdf` });
  pages = interior.pageCount;
  const book: ImportedBook = await importFile(host, `${tmp}/interior.pdf`, { onProgress: (done) => progress.push(done) });
  imported = book as PdfImportResult;
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('PDF import of the sample book', () => {
  it('reads every page of the typeset interior', () => {
    expect(imported.pdf.pages).toBe(pages);
    expect(progress[progress.length - 1]).toBe(pages);
    expect(imported.title).toMatch(/^The Salt Road/);
    expect(imported.author).toBe('Dr Saad Islam');
  });

  it('finds the parts and chapters of the book, in order', () => {
    const want = bookText().filter((i) => i.kind === 'part' || i.kind === 'chapter');
    const got = imported.items.filter((i) => i.kind === 'part' || i.kind === 'chapter');
    expect(got.map((i) => [i.kind, cleanTitle(i.title)])).toEqual(want.map((i) => [i.kind, cleanTitle(i.title)]));
    expect(want.filter((i) => i.kind === 'chapter')).toHaveLength(19);
  });

  it('brings back the text of the book, word for word', () => {
    const want = bookText();
    const t: Tally = { words: 0, lost: [], added: [], broken: [], paragraphs: 0, merged: 0, split: 0, italic: 0, italicKept: 0, italicExtra: 0, notes: 0, notesKept: 0, scenes: 0, scenesKept: 0 };
    const unpaired: string[] = [];
    // Items are paired in order by kind and title ("Harbour Lights" is the name of a part and of a chapter).
    let from = 0;
    for (const w of want) {
      const at = imported.items.findIndex((i, n) => n >= from && i.kind === w.kind && cleanTitle(i.title).toLowerCase() === cleanTitle(w.title).toLowerCase());
      if (at < 0) { unpaired.push(w.title); continue; }
      from = at + 1;
      if (w.kind !== 'part') compare(w.text, imported.items[at].text, t);
    }
    console.log(
      `Sample book from its ${pages}-page PDF: ${t.words} words, ${t.lost.length} lost, ${t.added.length} added, ${t.broken.length} broken; `
      + `${t.paragraphs} paragraphs, ${t.merged} merged, ${t.split} split; italic words ${t.italicKept} of ${t.italic} kept, ${t.italicExtra} made italic wrongly; `
      + `footnotes ${t.notesKept} of ${t.notes}; scene breaks ${t.scenesKept} of ${t.scenes}.`
      + (t.lost.length + t.added.length + t.broken.length ? ` Lost: ${t.lost.join(' ')}. Added: ${t.added.join(' ')}. Broken: ${t.broken.join('; ')}.` : ''),
    );
    expect(unpaired).toEqual([]);
    expect(t.words).toBeGreaterThan(60000);
    // At the time of writing every word and paragraph comes back (0 lost, added, broken, merged or split). A little room
    // is left for changes to the book's design; more than this means the import has got worse.
    expect(t.lost.length).toBeLessThanOrEqual(5);
    expect(t.added.length).toBeLessThanOrEqual(5);
    expect(t.broken.length).toBeLessThanOrEqual(3);
    expect(t.merged + t.split).toBeLessThanOrEqual(3);
    expect(t.notesKept).toBe(t.notes);
    expect(t.notes).toBe(40);
    expect(t.scenesKept).toBe(t.scenes);
    expect(t.scenes).toBe(28);
    // The design sets picture captions in italics and the epigraph's attribution upright: those words differ from the
    // manuscript (25 made italic, 4 not), as print shows them.
    expect(t.italicKept / t.italic).toBeGreaterThan(0.98);
    expect(t.italicExtra).toBeLessThanOrEqual(40);
  });

  it('leaves out the page furniture and says so', () => {
    const all = imported.items.map((i) => i.text).join('\n\n');
    expect(all).not.toMatch(/^\s*\d{1,3}\s*$/m);
    expect(imported.pdf.runningHeadsRemoved).toBeGreaterThan(100);
    expect(imported.pdf.pageNumbersRemoved).toBeGreaterThan(100);
    expect(imported.pdf.footnotes).toBe(40);
    // The app makes its own copyright page and index, so those of the PDF are kept for reference only.
    expect(imported.items.filter((i) => i.excluded).map((i) => i.title)).toEqual(['Copyright page from the imported file', 'Index from the imported file']);
    expect(imported.notes[0]).toMatch(/^A PDF stores how each page looks/);
  });
});
