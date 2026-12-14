/**
 * The platform rules files for people who do not read code: what is wrong
 * with a file, in words and with its line number, and the numbers that
 * change most often (currency rates, printing costs, royalty rates) as rows
 * that can be changed without touching the rest of the text. A change made
 * through the rows replaces only that number, so the layout of the file and
 * everything else in it stay exactly as they were.
 *
 * The JSON reader here is our own and does not use the error messages of the
 * browser, which differ between Windows and the Mac and give no line there.
 */

export type JsonPath = (string | number)[];

export interface JsonSpot {
  /** Offsets of the value in the text: text.slice(start, end) is the value as written. */
  start: number;
  end: number;
  /** Line of the value, counted from 1. */
  line: number;
}

const pathKey = (path: JsonPath): string => JSON.stringify(path);

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}

function lineOf(starts: number[], pos: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/* ------------------------------------------------------------------ */
/* Reading the text, with the place of every value                     */
/* ------------------------------------------------------------------ */

type Fault =
  | 'quote-before-name' | 'comma-too-many' | 'colon-missing' | 'open-text' | 'comma-missing'
  | 'value-missing' | 'text-without-quotes' | 'bad-number' | 'ends-early' | 'text-after-end' | 'bad-backslash' | 'stray-character';

class Stop {
  constructor(readonly fault: Fault, readonly pos: number, readonly detail = '') {}
}

const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const NUMBER_CHARS = /[-+0-9.eE]/;

/** Read the whole text. Returns the place of every value, or the first fault. */
function readJson(text: string): { spots: Map<string, JsonSpot> } | { stop: Stop } {
  const starts = lineStarts(text);
  const spots = new Map<string, JsonSpot>();
  const n = text.length;
  let i = 0;
  // Where the last value ended, for "a comma is missing at the end of this line".
  let lastEnd = 0;

  const ws = () => { while (i < n && (text[i] === ' ' || text[i] === '\n' || text[i] === '\r' || text[i] === '\t')) i++; };

  const str = (): string => {
    const open = i;
    i++;
    let out = '';
    while (i < n && text[i] !== '"') {
      const c = text[i];
      if (c === '\n' || c === '\r') throw new Stop('open-text', open);
      if (c === '\\') {
        const e = text[i + 1];
        if (e === undefined) throw new Stop('ends-early', n);
        if ('"\\/bfnrt'.includes(e)) { out += e === 'n' ? '\n' : e === 't' ? '\t' : e === 'b' || e === 'f' || e === 'r' ? '' : e; i += 2; continue; }
        if (e === 'u' && /^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) { out += String.fromCharCode(parseInt(text.slice(i + 2, i + 6), 16)); i += 6; continue; }
        throw new Stop('bad-backslash', i);
      }
      out += c;
      i++;
    }
    if (i >= n) throw new Stop('open-text', open);
    i++;
    return out;
  };

  const value = (path: JsonPath): void => {
    ws();
    if (i >= n) throw new Stop('ends-early', n);
    const start = i;
    const c = text[i];
    if (c === '{') {
      i++;
      ws();
      if (text[i] === '}') { i++; }
      else {
        for (;;) {
          ws();
          if (i >= n) throw new Stop('ends-early', n);
          if (text[i] === '}') throw new Stop('comma-too-many', lastEnd, '}');
          if (text[i] !== '"') throw new Stop(/[A-Za-z0-9_]/.test(text[i]) ? 'quote-before-name' : 'stray-character', i, text[i]);
          const key = str();
          ws();
          if (text[i] !== ':') throw new Stop(i >= n ? 'ends-early' : 'colon-missing', i >= n ? n : i);
          i++;
          value([...path, key]);
          ws();
          if (text[i] === ',') { i++; continue; }
          if (text[i] === '}') { i++; break; }
          if (i >= n) throw new Stop('ends-early', n);
          throw new Stop(text[i] === '"' ? 'comma-missing' : 'stray-character', text[i] === '"' ? lastEnd : i, text[i]);
        }
      }
    } else if (c === '[') {
      i++;
      ws();
      if (text[i] === ']') { i++; }
      else {
        for (let index = 0; ; index++) {
          ws();
          if (text[i] === ']') throw new Stop('comma-too-many', lastEnd, ']');
          value([...path, index]);
          ws();
          if (text[i] === ',') { i++; continue; }
          if (text[i] === ']') { i++; break; }
          if (i >= n) throw new Stop('ends-early', n);
          throw new Stop(/["{[\d-]/.test(text[i]) ? 'comma-missing' : 'stray-character', /["{[\d-]/.test(text[i]) ? lastEnd : i, text[i]);
        }
      }
    } else if (c === '"') {
      str();
    } else if (c === '-' || (c >= '0' && c <= '9')) {
      let j = i;
      while (j < n && NUMBER_CHARS.test(text[j])) j++;
      NUMBER.lastIndex = i;
      const m = NUMBER.exec(text);
      if (!m || m[0].length !== j - i) throw new Stop('bad-number', i, text.slice(i, j));
      i = j;
    } else if (text.startsWith('true', i) || text.startsWith('null', i)) {
      i += 4;
    } else if (text.startsWith('false', i)) {
      i += 5;
    } else if (c === ',' || c === '}' || c === ']') {
      throw new Stop('value-missing', i);
    } else if (/[A-Za-z]/.test(c)) {
      throw new Stop('text-without-quotes', i);
    } else {
      throw new Stop('stray-character', i, c);
    }
    lastEnd = i;
    spots.set(pathKey(path), { start, end: i, line: lineOf(starts, start) });
  };

  try {
    value([]);
    ws();
    if (i < n) throw new Stop('text-after-end', i);
    return { spots };
  } catch (e) {
    if (e instanceof Stop) return { stop: e };
    throw e;
  }
}

const FAULT_WORDS: Record<Fault, (detail: string) => string> = {
  'quote-before-name': () => 'a quotation mark is missing before the name. Every name is written in quotation marks, like "rate".',
  'comma-too-many': (d) => `there is a comma too many at the end of this line, before the ${d === ']' ? ']' : '}'}. Remove it.`,
  'colon-missing': () => 'a colon (:) is missing after the name, or a quotation mark is missing at the end of the name.',
  'open-text': () => 'a quotation mark is missing at the end of the text on this line.',
  'comma-missing': () => 'a comma is missing at the end of this line.',
  'value-missing': () => 'a value is missing here: after a colon comes a number, or a text in quotation marks.',
  'text-without-quotes': () => 'this text needs quotation marks around it, like "cream". Only numbers, true, false and null are written without them.',
  'bad-number': (d) => `the number ${d} is not written correctly. Use a full stop for decimals and no spaces or commas, like 0.012.`,
  'ends-early': () => 'the file ends too early: a closing } or ] is missing at the end.',
  'text-after-end': () => 'there is more text after the last closing }. Remove it.',
  'bad-backslash': () => 'a backslash (\\) cannot stand here. Remove it, or write two of them (\\\\).',
  'stray-character': (d) => `the character ${d ? `"${d}" ` : ''}cannot stand here.`,
};

/** The place of every value in a valid text, by path; null when the text cannot be read. */
export function jsonSpots(text: string): Map<string, JsonSpot> | null {
  const res = readJson(text);
  return 'spots' in res ? res.spots : null;
}

/** The first mistake in the way the text is written, in words with its line, or null when it can be read. */
export function jsonMistake(text: string): { line: number; text: string } | null {
  const res = readJson(text);
  if ('spots' in res) return null;
  const line = lineOf(lineStarts(text), Math.min(res.stop.pos, Math.max(0, text.length - 1)));
  return { line, text: `Line ${line}: ${FAULT_WORDS[res.stop.fault](res.stop.detail)}` };
}

/* ------------------------------------------------------------------ */
/* What is wrong with a file, in words                                 */
/* ------------------------------------------------------------------ */

export interface PlainProblem {
  /** Line in the text, counted from 1; null when no line can be named. */
  line: number | null;
  text: string;
}

const KIND_WORDS: Record<string, string> = {
  number: 'a number (without quotation marks)',
  string: 'a text in quotation marks',
  boolean: 'true or false',
  object: 'a group in { }',
  array: 'a list in [ ]',
  null: 'empty (null)',
  undefined: 'missing',
  nan: 'not a number',
};

function messageInWords(message: string): string {
  if (message === 'Required') return 'this is missing.';
  let m = /^Expected (\w+), received (\w+)$/.exec(message);
  if (m) return m[2] === 'undefined' ? `this is missing; it must be ${KIND_WORDS[m[1]] ?? m[1]}.` : `this must be ${KIND_WORDS[m[1]] ?? m[1]}, not ${KIND_WORDS[m[2]] ?? m[2]}.`;
  m = /^Invalid enum value\. Expected (.+), received '(.*)'$/.exec(message);
  if (m) return `this must be one of ${m[1].replace(/'/g, '"').replace(/ \| /g, ', ')} (it says "${m[2]}").`;
  m = /^Number must be (greater|less) than( or equal to)? (\S+)$/.exec(message);
  if (m) return m[2] ? `this must be ${m[3]} or ${m[1] === 'greater' ? 'more' : 'less'}.` : `this must be ${m[1] === 'greater' ? 'more' : 'less'} than ${m[3]}.`;
  m = /^String must contain at least (\d+) character/.exec(message);
  if (m) return m[1] === '1' ? 'this must not be empty.' : `this must have at least ${m[1]} characters.`;
  if (/^Expected integer, received float$/.test(message)) return 'this must be a whole number.';
  return /[.!?]$/.test(message) ? message : `${message}.`;
}

/** A path in words: "pricing > print > marketplaces > entry 3 > rate". */
export function pathInWords(path: JsonPath): string {
  return path.map((p) => (typeof p === 'number' ? `entry ${p + 1}` : p)).join(' > ');
}

/**
 * The problems of a rules file in words, each with its line. `errors` are
 * the lines the app's own check gives ("pricing.print.rateModel: Required",
 * or "Not valid JSON: ..."); a text that cannot be read at all gets one line
 * from our own reader instead, the same on every computer.
 */
export function specProblemsInWords(text: string, errors: string[]): PlainProblem[] {
  const mistake = jsonMistake(text);
  if (mistake) return [mistake];
  const spots = jsonSpots(text);
  return errors.map((e) => {
    const m = /^([^:]+): (.*)$/s.exec(e);
    if (!m || /^Not valid JSON/.test(e)) return { line: null, text: e };
    const where = m[1] === '(top level)' ? [] : m[1].split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p));
    // A missing entry has no line of its own: name the line of the group it belongs in.
    let line: number | null = null;
    for (let k = where.length; k >= 0 && line === null; k--) line = spots?.get(pathKey(where.slice(0, k)))?.line ?? null;
    const place = where.length ? ` (${pathInWords(where)})` : '';
    return { line, text: `${line ? `Line ${line}` : 'In the file'}${place}: ${messageInWords(m[2])}` };
  });
}

/* ------------------------------------------------------------------ */
/* Changing one number                                                 */
/* ------------------------------------------------------------------ */

/** Write a number the way the files do: no trailing zeros, at most 6 decimals. */
function numberText(v: number): string {
  return String(Math.round(v * 1e6) / 1e6);
}

/**
 * Replace the number at `path` with `value`, leaving the rest of the text as
 * it was. Throws when the path does not hold a number.
 */
export function setJsonNumber(text: string, path: JsonPath, value: number): string {
  if (!Number.isFinite(value)) throw new Error('This is not a number.');
  const spot = jsonSpots(text)?.get(pathKey(path));
  if (!spot) throw new Error(`The file has no ${pathInWords(path)}. Change it in the text below.`);
  const old = text.slice(spot.start, spot.end);
  if (!/^-?\d/.test(old)) throw new Error(`${pathInWords(path)} is not a number in this file. Change it in the text below.`);
  return text.slice(0, spot.start) + numberText(value) + text.slice(spot.end);
}

/* ------------------------------------------------------------------ */
/* The numbers that change most                                        */
/* ------------------------------------------------------------------ */

export interface QuickNumber {
  /** What the number is, in words. */
  label: string;
  value: number;
  path: JsonPath;
  /** The number is stored as a share (0.6) and shown as a percentage (60). */
  percent?: boolean;
}

export interface QuickCurrencies {
  base: string;
  rows: (QuickNumber & { code: string })[];
}

function parse(text: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The currency rates of currencies.json: one row for each currency other than the base. */
export function quickCurrencies(text: string): QuickCurrencies | null {
  const raw = parse(text);
  const rates = raw?.rates;
  if (!raw || !rates || typeof rates !== 'object') return null;
  const base = typeof raw.base === 'string' ? raw.base : '';
  const rows = Object.entries(rates as Record<string, unknown>)
    .filter(([code, v]) => code !== base && isNum(v))
    .map(([code, v]) => ({ code, label: `1 ${base} = ${v as number} ${code}`, value: v as number, path: ['rates', code] }));
  return { base, rows };
}

export interface QuickCostGroup {
  id: string;
  label: string;
}

/** The ink and paper groups a platform prices for a format, named as the platform names them. */
export function quickCostGroups(text: string, type: 'paperback' | 'hardcover'): QuickCostGroup[] {
  const raw = parse(text);
  const pricing = (raw?.pricing as Record<string, unknown> | undefined)?.print as Record<string, unknown> | undefined;
  const markets = Array.isArray(pricing?.marketplaces) ? (pricing!.marketplaces as Record<string, unknown>[]) : [];
  const ids = new Set<string>();
  for (const m of markets) for (const g of Object.keys(((m.costs as Record<string, unknown> | undefined)?.[type] as Record<string, unknown> | undefined) ?? {})) ids.add(g);
  const inkPaper = Array.isArray((raw?.print as Record<string, unknown> | undefined)?.inkPaper) ? ((raw!.print as Record<string, unknown>).inkPaper as Record<string, unknown>[]) : [];
  return [...ids].map((id) => {
    const [group, extra] = id.split('@');
    const names = inkPaper.filter((o) => o.costGroup === group && typeof o.label === 'string').map((o) => o.label as string);
    const label = (names.length ? [...new Set(names)].join(', or ') : group) + (extra ? `, with ${extra.replace(/-/g, ' ')}` : '');
    return { id, label };
  });
}

export interface QuickCostBand {
  market: string;
  /** The marketplace as the platform names it: "Amazon.com". */
  marketLabel: string;
  currency: string;
  /** The page counts this cost is for: "110 to 828 pages". */
  pages: string;
  perBook: QuickNumber;
  perPage: QuickNumber;
}

/** Printing costs for a format, ink and paper group, and page size, for every marketplace. */
export function quickCosts(text: string, type: 'paperback' | 'hardcover', group: string, size: 'regular' | 'large'): QuickCostBand[] {
  const raw = parse(text);
  const pricing = (raw?.pricing as Record<string, unknown> | undefined)?.print as Record<string, unknown> | undefined;
  const markets = Array.isArray(pricing?.marketplaces) ? (pricing!.marketplaces as Record<string, unknown>[]) : [];
  const out: QuickCostBand[] = [];
  markets.forEach((m, mi) => {
    const bands = (((m.costs as Record<string, unknown> | undefined)?.[type] as Record<string, unknown> | undefined)?.[group] as Record<string, unknown> | undefined)?.[size];
    if (!Array.isArray(bands)) return;
    bands.forEach((b: Record<string, unknown>, bi) => {
      if (!isNum(b.fixed) || !isNum(b.perPage)) return;
      const base: JsonPath = ['pricing', 'print', 'marketplaces', mi, 'costs', type, group, size, bi];
      const pages = isNum(b.minPages) && isNum(b.maxPages) ? `${b.minPages} to ${b.maxPages} pages` : isNum(b.minPages) ? `${b.minPages} pages or more` : 'every page count';
      out.push({
        market: String(m.id ?? mi),
        marketLabel: String(m.label ?? m.id ?? ''),
        currency: String(m.currency ?? ''),
        pages,
        perBook: { label: 'Per book', value: b.fixed, path: [...base, 'fixed'] },
        perPage: { label: 'Per page', value: b.perPage, path: [...base, 'perPage'] },
      });
    });
  });
  return out;
}

export interface QuickRates {
  market: string;
  marketLabel: string;
  currency: string;
  numbers: QuickNumber[];
}

/** What the publisher is paid for a printed copy, for every marketplace: royalty rates, or discount and fee. */
export function quickRates(text: string, type: 'paperback' | 'hardcover'): QuickRates[] {
  const raw = parse(text);
  const pricing = (raw?.pricing as Record<string, unknown> | undefined)?.print as Record<string, unknown> | undefined;
  const markets = Array.isArray(pricing?.marketplaces) ? (pricing!.marketplaces as Record<string, unknown>[]) : [];
  return markets.map((m, mi) => {
    const base: JsonPath = ['pricing', 'print', 'marketplaces', mi];
    const currency = String(m.currency ?? '');
    const numbers: QuickNumber[] = [];
    const tiers = (m.royaltyTiers as Record<string, unknown> | undefined)?.[type];
    if (Array.isArray(tiers)) {
      tiers.forEach((t: Record<string, unknown>, ti) => {
        if (!isNum(t.rate)) return;
        const prev = ti > 0 ? (tiers[ti - 1] as Record<string, unknown>).below : undefined;
        const label = isNum(t.below) ? `Royalty below ${currency} ${t.below}` : isNum(prev) ? `Royalty from ${currency} ${prev}` : 'Royalty';
        numbers.push({ label, value: Math.round(t.rate * 10000) / 100, path: [...base, 'royaltyTiers', type, ti, 'rate'], percent: true });
      });
    }
    if (isNum(m.fixedRate)) numbers.push({ label: 'Royalty', value: Math.round(m.fixedRate * 10000) / 100, path: [...base, 'fixedRate'], percent: true });
    const discount = m.discount as Record<string, unknown> | undefined;
    if (discount && isNum(discount.min)) numbers.push({ label: 'Lowest wholesale discount (%)', value: discount.min, path: [...base, 'discount', 'min'] });
    if (isNum(m.feePercentOfList) && m.feePercentOfList > 0) numbers.push({ label: 'Fee (% of the list price)', value: m.feePercentOfList, path: [...base, 'feePercentOfList'] });
    return { market: String(m.id ?? mi), marketLabel: String(m.label ?? m.id ?? ''), currency, numbers };
  }).filter((r) => r.numbers.length > 0);
}

/** Store a number typed in a quick row: percentages go back to shares. */
export function setQuickNumber(text: string, q: QuickNumber, typed: number): string {
  return setJsonNumber(text, q.path, q.percent ? Math.round(typed * 100) / 10000 : typed);
}
