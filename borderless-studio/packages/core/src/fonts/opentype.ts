/**
 * Reads what the app needs to know from a font file: TrueType (.ttf),
 * OpenType (.otf) or a collection of several fonts in one file (.ttc, .otc).
 *
 * Only facts are read (names, styles, which characters the font has, what its
 * maker allows); no outlines are drawn. The one thing written is a single
 * font taken out of a collection, because ebooks and the editor need one
 * font per file.
 *
 * The layout of these files is described in the OpenType specification
 * (https://learn.microsoft.com/typography/opentype/spec/).
 */

export interface FaceInfo {
  /** Position in a collection file; 0 for a file with one font. */
  index: number;
  /** The family as the font names it (name 1), for example "Helvetica Neue". */
  family: string;
  /** The family that groups every style (name 16), when the font gives one. */
  typographicFamily: string;
  /** "Regular", "Bold Italic" ... */
  subfamily: string;
  fullName: string;
  /** A name without spaces, used for file names. */
  postscriptName: string;
  /** The licence line inside the font, when it has one. */
  licence: string;
  /** 100 (thin) to 900 (black); 400 is regular, 700 bold. */
  weight: number;
  italic: boolean;
  /** Every letter has the same width (measured from the letters, not taken from the font's own flag). */
  fixedPitch: boolean;
  /** The maker's embedding permissions (OS/2 fsType). */
  fsType: number;
  /** Height of a capital letter as a fraction of the font size. */
  capHeightEm?: number;
  /** Height of the small letters as a fraction of the font size. */
  xHeightEm?: number;
  /** OpenType substitution features, for example "smcp" (small capitals) and "onum" (old style figures). */
  features: string[];
  /** The font says it is a sans serif (from its classification), when it says anything. */
  sans?: boolean;
  /** PostScript outlines (.otf) instead of TrueType outlines (.ttf). */
  cff: boolean;
  /** One file that holds a whole range of weights; only its standard weight can be used. */
  variable: boolean;
  /** Whether the font has a letter for this character. */
  has(codePoint: number): boolean;
}

class Reader {
  private readonly view: DataView;
  constructor(readonly data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }
  get length(): number { return this.data.byteLength; }
  ok(offset: number, size: number): boolean { return offset >= 0 && size >= 0 && offset + size <= this.data.byteLength; }
  u8(o: number): number { return this.view.getUint8(o); }
  u16(o: number): number { return this.view.getUint16(o); }
  i16(o: number): number { return this.view.getInt16(o); }
  u32(o: number): number { return this.view.getUint32(o); }
  tag(o: number): string { return String.fromCharCode(this.u8(o), this.u8(o + 1), this.u8(o + 2), this.u8(o + 3)); }
}

interface TableRecord { tag: string; checksum: number; offset: number; length: number }

const SFNT_TRUETYPE = 0x00010000;
const SFNT_CFF = 0x4f54544f; // "OTTO"
const SFNT_APPLE = 0x74727565; // "true"

function isSfnt(version: number): boolean {
  return version === SFNT_TRUETYPE || version === SFNT_CFF || version === SFNT_APPLE;
}

/** Where each font of the file starts: several for a collection, one otherwise. Empty when this is not a font file. */
function faceOffsets(r: Reader): number[] {
  if (!r.ok(0, 12)) return [];
  if (r.tag(0) === 'ttcf') {
    const count = r.u32(8);
    if (count > 4096 || !r.ok(12, count * 4)) return [];
    return Array.from({ length: count }, (_, i) => r.u32(12 + i * 4));
  }
  return isSfnt(r.u32(0)) ? [0] : [];
}

function tableRecords(r: Reader, start: number): TableRecord[] | null {
  if (!r.ok(start, 12) || !isSfnt(r.u32(start))) return null;
  const count = r.u16(start + 4);
  if (!r.ok(start + 12, count * 16)) return null;
  const out: TableRecord[] = [];
  for (let i = 0; i < count; i++) {
    const o = start + 12 + i * 16;
    const rec = { tag: r.tag(o), checksum: r.u32(o + 4), offset: r.u32(o + 8), length: r.u32(o + 12) };
    if (!r.ok(rec.offset, rec.length)) return null;
    out.push(rec);
  }
  return out;
}

/** Whether the file holds several fonts (.ttc, .otc). */
export function isFontCollection(data: Uint8Array): boolean {
  return data.byteLength >= 4 && data[0] === 0x74 && data[1] === 0x74 && data[2] === 0x63 && data[3] === 0x66;
}

// The Mac Roman characters 128 to 255, for names stored the old Macintosh way.
const MAC_ROMAN_HIGH =
  'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®\u00A9™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆\u00AB\u00BB\u2026\u00a0ÀÃÕŒœ\u2013\u2014\u201C\u201D\u2018\u2019÷◊ÿŸ⁄€\u2039\u203Aﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\uf8ffÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';

function readNames(r: Reader, t: TableRecord): Map<number, string> {
  const out = new Map<number, string>();
  const rank = new Map<number, number>();
  if (t.length < 6) return out;
  const count = r.u16(t.offset + 2);
  const strings = t.offset + r.u16(t.offset + 4);
  for (let i = 0; i < count; i++) {
    const o = t.offset + 6 + i * 12;
    if (!r.ok(o, 12)) break;
    const platform = r.u16(o);
    const encoding = r.u16(o + 2);
    const language = r.u16(o + 4);
    const id = r.u16(o + 6);
    const length = r.u16(o + 8);
    const start = strings + r.u16(o + 10);
    if (id > 17 || !r.ok(start, length)) continue;
    // English in the Windows form first, then any Windows or Unicode name, then the old Macintosh form.
    let score = 0;
    if (platform === 3 && (encoding === 1 || encoding === 10)) score = language === 0x409 ? 5 : (language & 0x3ff) === 0x09 ? 4 : 3;
    else if (platform === 0) score = 2;
    else if (platform === 1 && encoding === 0) score = language === 0 ? 1.5 : 1;
    if (score === 0 || score <= (rank.get(id) ?? 0)) continue;
    let text = '';
    if (platform === 1) {
      for (let k = 0; k < length; k++) {
        const b = r.u8(start + k);
        text += b < 128 ? String.fromCharCode(b) : MAC_ROMAN_HIGH[b - 128] ?? '';
      }
    } else {
      for (let k = 0; k + 1 < length; k += 2) text += String.fromCharCode(r.u16(start + k));
    }
    text = text.replace(/\u0000/g, '').trim();
    if (!text) continue;
    out.set(id, text);
    rank.set(id, score);
  }
  return out;
}

/** A function from character to glyph number (0: the font has no such letter). */
function readCmap(r: Reader, t: TableRecord): (cp: number) => number {
  const none = () => 0;
  if (t.length < 4) return none;
  const count = r.u16(t.offset + 2);
  let best = -1;
  let bestScore = 0;
  for (let i = 0; i < count; i++) {
    const o = t.offset + 4 + i * 8;
    if (!r.ok(o, 8)) break;
    const platform = r.u16(o);
    const encoding = r.u16(o + 2);
    const sub = t.offset + r.u32(o + 4);
    if (!r.ok(sub, 4)) continue;
    const format = r.u16(sub);
    let score = 0;
    if (format === 12 && ((platform === 3 && encoding === 10) || platform === 0)) score = 5;
    else if (format === 4 && ((platform === 3 && encoding === 1) || platform === 0)) score = 4;
    else if (format === 4 && platform === 3 && encoding === 0) score = 2; // symbol fonts
    else if ((format === 6 || format === 0) && platform === 1 && encoding === 0) score = 1;
    if (score > bestScore) { bestScore = score; best = sub; }
  }
  if (best < 0) return none;
  const sub = best;
  const format = r.u16(sub);
  if (format === 12) {
    if (!r.ok(sub, 16)) return none;
    const groups = r.u32(sub + 12);
    if (!r.ok(sub + 16, groups * 12)) return none;
    return (cp) => {
      let lo = 0;
      let hi = groups - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const g = sub + 16 + mid * 12;
        const start = r.u32(g);
        const end = r.u32(g + 4);
        if (cp < start) hi = mid - 1;
        else if (cp > end) lo = mid + 1;
        else return r.u32(g + 8) + (cp - start);
      }
      return 0;
    };
  }
  if (format === 4) {
    if (!r.ok(sub, 14)) return none;
    const segs = r.u16(sub + 6) / 2;
    const ends = sub + 14;
    const starts = ends + segs * 2 + 2;
    const deltas = starts + segs * 2;
    const ranges = deltas + segs * 2;
    if (!r.ok(ranges, segs * 2)) return none;
    return (cp) => {
      if (cp > 0xffff) return 0;
      for (let i = 0; i < segs; i++) {
        if (cp > r.u16(ends + i * 2)) continue;
        const start = r.u16(starts + i * 2);
        if (cp < start) return 0;
        const rangeOffset = r.u16(ranges + i * 2);
        if (rangeOffset === 0) return (cp + r.u16(deltas + i * 2)) & 0xffff;
        const at = ranges + i * 2 + rangeOffset + (cp - start) * 2;
        if (!r.ok(at, 2)) return 0;
        const glyph = r.u16(at);
        return glyph === 0 ? 0 : (glyph + r.u16(deltas + i * 2)) & 0xffff;
      }
      return 0;
    };
  }
  // The old Macintosh forms hold Mac Roman codes: only plain ASCII is the same in Unicode.
  if (format === 0) return (cp) => (cp < 128 && r.ok(sub + 6 + cp, 1) ? r.u8(sub + 6 + cp) : 0);
  if (format === 6) {
    const first = r.u16(sub + 6);
    const n = r.u16(sub + 8);
    return (cp) => (cp < 128 && cp >= first && cp < first + n && r.ok(sub + 10 + (cp - first) * 2, 2) ? r.u16(sub + 10 + (cp - first) * 2) : 0);
  }
  return none;
}

function readFeatures(r: Reader, t: TableRecord | undefined): string[] {
  if (!t || t.length < 10) return [];
  const list = t.offset + r.u16(t.offset + 6);
  if (!r.ok(list, 2)) return [];
  const count = r.u16(list);
  const out = new Set<string>();
  for (let i = 0; i < count && r.ok(list + 2 + i * 6, 6); i++) out.add(r.tag(list + 2 + i * 6));
  return [...out].sort();
}

function readFace(r: Reader, start: number, index: number): FaceInfo | null {
  const records = tableRecords(r, start);
  if (!records) return null;
  const table = (tag: string) => records.find((t) => t.tag === tag);
  const nameT = table('name');
  const head = table('head');
  const cmapT = table('cmap');
  if (!nameT || !head || !cmapT || head.length < 54) return null;
  const names = readNames(r, nameT);
  const family = names.get(1) ?? names.get(16) ?? '';
  if (!family) return null;
  const unitsPerEm = r.u16(head.offset + 18) || 1000;
  const macStyle = r.u16(head.offset + 44);
  const os2 = table('OS/2');
  const has2 = os2 && os2.length >= 78;
  const weight = has2 ? r.u16(os2.offset + 4) : macStyle & 1 ? 700 : 400;
  const fsSelection = has2 ? r.u16(os2.offset + 62) : 0;
  const familyClass = has2 ? r.i16(os2.offset + 30) >> 8 : 0;
  const panoseKind = has2 ? r.u8(os2.offset + 32) : 0;
  const panoseSerif = has2 ? r.u8(os2.offset + 33) : 0;
  const glyphOf = readCmap(r, cmapT);

  // Letter widths, to see whether every letter really has the same width.
  const hhea = table('hhea');
  const hmtx = table('hmtx');
  const metrics = hhea && hhea.length >= 36 ? r.u16(hhea.offset + 34) : 0;
  const advance = (glyph: number): number | null => {
    if (!hmtx || metrics === 0) return null;
    const at = hmtx.offset + Math.min(glyph, metrics - 1) * 4;
    return r.ok(at, 2) ? r.u16(at) : null;
  };
  const widths = new Set<number>();
  for (const ch of 'ilmwMW.0') {
    const g = glyphOf(ch.codePointAt(0)!);
    const w = g ? advance(g) : null;
    if (w !== null) widths.add(w);
  }
  const fixedPitch = widths.size === 1;

  // Heights: the font's own figures when it gives them, else measured from the outlines of H and x.
  const glyf = table('glyf');
  const loca = table('loca');
  const longLoca = r.i16(head.offset + 50) === 1;
  const top = (ch: string): number | undefined => {
    const g = glyphOf(ch.codePointAt(0)!);
    if (!g || !glyf || !loca) return undefined;
    const at = loca.offset + g * (longLoca ? 4 : 2);
    if (!r.ok(at, longLoca ? 8 : 4)) return undefined;
    const from = longLoca ? r.u32(at) : r.u16(at) * 2;
    const to = longLoca ? r.u32(at + 4) : r.u16(at + 2) * 2;
    if (to <= from || !r.ok(glyf.offset + from, 10)) return undefined;
    return r.i16(glyf.offset + from + 8);
  };
  const stated = (offset: number): number | undefined => {
    if (!os2 || os2.length < 90 || r.u16(os2.offset) < 2) return undefined;
    const v = r.i16(os2.offset + offset);
    return v > 0 ? v : undefined;
  };
  const em = (units: number | undefined): number | undefined => {
    if (units === undefined) return undefined;
    const v = Math.round((units / unitsPerEm) * 1000) / 1000;
    return v > 0.3 && v < 1 ? v : undefined;
  };

  return {
    index,
    family,
    typographicFamily: names.get(16) ?? '',
    subfamily: names.get(17) ?? names.get(2) ?? 'Regular',
    fullName: names.get(4) ?? family,
    postscriptName: (names.get(6) ?? '').replace(/[^A-Za-z0-9._-]/g, ''),
    licence: names.get(13) ?? '',
    weight: weight >= 1 && weight <= 1000 ? weight : 400,
    italic: Boolean(fsSelection & 1) || Boolean(macStyle & 2),
    fixedPitch,
    fsType: has2 ? r.u16(os2.offset + 8) : 0,
    capHeightEm: em(top('H') ?? stated(88)),
    xHeightEm: em(top('x') ?? stated(86)),
    features: readFeatures(r, table('GSUB')),
    sans: familyClass === 8 || (panoseKind === 2 && panoseSerif >= 11 && panoseSerif <= 13) ? true : familyClass >= 1 && familyClass <= 7 ? false : undefined,
    cff: r.u32(start) === SFNT_CFF,
    variable: Boolean(table('fvar')),
    has: (cp) => glyphOf(cp) !== 0,
  };
}

/** Every font in the file. Empty when the bytes are not a font this app can read. */
export function readFontFaces(data: Uint8Array): FaceInfo[] {
  try {
    const r = new Reader(data);
    const out: FaceInfo[] = [];
    faceOffsets(r).forEach((start, i) => {
      const face = readFace(r, start, i);
      if (face) out.push(face);
    });
    return out;
  } catch {
    return [];
  }
}

/**
 * What the maker of a font allows, from its embedding permissions: false when
 * the font may not be put inside documents at all ("restricted licence"), or
 * only as pictures of its letters. Fonts that allow embedding for printing
 * and viewing, or for editing, or say nothing, are fine.
 */
export function mayEmbedFont(fsType: number): boolean {
  const restricted = Boolean(fsType & 0x0002) && !(fsType & 0x000c);
  const picturesOnly = Boolean(fsType & 0x0200);
  return !restricted && !picturesOnly;
}

function checksum(bytes: Uint8Array): number {
  let sum = 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const whole = bytes.byteLength & ~3;
  for (let i = 0; i < whole; i += 4) sum = (sum + view.getUint32(i)) >>> 0;
  if (whole < bytes.byteLength) {
    let last = 0;
    for (let i = whole; i < bytes.byteLength; i++) last |= bytes[i] << (24 - (i - whole) * 8);
    sum = (sum + (last >>> 0)) >>> 0;
  }
  return sum;
}

/**
 * One font of a collection as a file of its own. A file that already holds a
 * single font is returned as it is. Throws when the font cannot be read.
 */
export function extractFontFace(data: Uint8Array, index: number): Uint8Array {
  if (!isFontCollection(data)) {
    if (index !== 0) throw new Error('This file holds one font only.');
    return data;
  }
  const r = new Reader(data);
  const start = faceOffsets(r)[index];
  const records = start === undefined ? null : tableRecords(r, start);
  if (!records) throw new Error('The font could not be read from its collection file.');
  // The signature of the collection does not cover a single font: it is left behind.
  const tables = records.filter((t) => t.tag !== 'DSIG').sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
  const n = tables.length;
  const headerSize = 12 + n * 16;
  const total = headerSize + tables.reduce((sum, t) => sum + ((t.length + 3) & ~3), 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, r.u32(start!));
  view.setUint16(4, n);
  const power = 2 ** Math.floor(Math.log2(n));
  view.setUint16(6, power * 16);
  view.setUint16(8, Math.log2(power));
  view.setUint16(10, n * 16 - power * 16);
  let at = headerSize;
  let headAt = -1;
  tables.forEach((t, i) => {
    const o = 12 + i * 16;
    for (let k = 0; k < 4; k++) out[o + k] = t.tag.charCodeAt(k);
    out.set(data.subarray(t.offset, t.offset + t.length), at);
    if (t.tag === 'head' && t.length >= 12) {
      headAt = at;
      view.setUint32(at + 8, 0); // the checksum of the whole file is worked out last
    }
    view.setUint32(o + 4, checksum(out.subarray(at, at + ((t.length + 3) & ~3))));
    view.setUint32(o + 8, at);
    view.setUint32(o + 12, t.length);
    at += (t.length + 3) & ~3;
  });
  if (headAt >= 0) view.setUint32(headAt + 8, (0xb1b0afba - checksum(out)) >>> 0);
  return out;
}
