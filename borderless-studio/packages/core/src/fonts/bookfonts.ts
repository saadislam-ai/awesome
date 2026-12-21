/**
 * Fonts from the computer in a book.
 *
 * The app ships a small set of fonts, and a book can also be set in any font
 * that is installed on the computer. A font chosen that way is copied into
 * the book's own "fonts" folder, and the book uses that copy from then on.
 * So the book still prints the same on any computer, a backup of the book
 * folder holds everything the book needs, and nothing changes when the font
 * is later removed from the computer.
 *
 *   - listInstalledFonts asks Typst which fonts the computer has. Typst is
 *     the program that sets the pages, so the names in the list are exactly
 *     the names it will find later, and it names the file of every style.
 *   - addInstalledFont copies the files of one family into the book. A font
 *     kept in a collection file (.ttc) is taken out as a file of its own,
 *     because ebooks and the editor need one font per file.
 *   - loadBookFonts reads the fonts folder of a book and tells the catalogue
 *     (fonts/catalog.ts) what each font is: its kind, its styles, the scripts
 *     it prints and what its maker allows. It runs when a book is opened and
 *     before every build.
 */
import type { Host } from '../host';
import type { Script } from '../i18n/languages';
import { basename, joinPath, normPath } from '../util/paths';
import { FONT_CATALOG, TYPED_SIGN_CHARS, bookFonts, fontStack, setBookFonts, type FontInfo, type FontKind } from './catalog';
import { extractFontFace, isFontCollection, mayEmbedFont, readFontFaces, type FaceInfo } from './opentype';

/** The folder inside a book that holds the book's own fonts. */
export const BOOK_FONTS_DIR = 'fonts';

/** The font files the app reads. */
export const FONT_FILE_EXTENSIONS = ['ttf', 'otf', 'ttc', 'otc'];
const FONT_FILE = /\.(ttf|otf|ttc|otc)$/i;

export interface FontVariant {
  /** The file that holds this style. A collection file holds several. */
  path: string;
  style: 'normal' | 'italic';
  /** 100 (thin) to 900 (black); 400 is regular, 700 bold. */
  weight: number;
  /** Width in per cent: 100 is the normal width, less is condensed, more is wide. */
  stretch: number;
}

/** One family and the file of each of its styles, as Typst reports them. */
export interface FontFamilyFiles {
  family: string;
  variants: FontVariant[];
}

/** Anything with a folder: the open book. */
interface HasFolder {
  path(...rel: string[]): string;
}

/**
 * Read the list `typst fonts --variants` prints:
 *
 *     Family Name
 *       ├ /folder/File-Bold.ttf
 *       │   Style: Normal, Weight: 700, Stretch: 100%
 *       └ /folder/File-Regular.ttf
 *           Style: Normal, Weight: 400, Stretch: 100%
 *
 * Fonts built into Typst are listed as "(Embedded)" and are left out.
 */
export function parseTypstFonts(stdout: string): FontFamilyFiles[] {
  const out: FontFamilyFiles[] = [];
  let family: FontFamilyFiles | null = null;
  let path: string | null = null;
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) {
      family = { family: line.trim(), variants: [] };
      out.push(family);
      path = null;
      continue;
    }
    if (!family) continue;
    const style = /Style:\s*(\w+),\s*Weight:\s*(\d+)(?:,\s*Stretch:\s*([\d.]+)\s*%)?/.exec(line);
    if (style) {
      if (path) family.variants.push({ path, style: /^normal$/i.test(style[1]) ? 'normal' : 'italic', weight: Number(style[2]), stretch: style[3] ? Number(style[3]) : 100 });
      continue;
    }
    // The line that says where the font is, after the lines of the little tree.
    const where = line.replace(/^[\s\u2500-\u257f]+/u, '').trim();
    path = where && !where.startsWith('(') ? normPath(where) : null;
  }
  return out.filter((f) => f.variants.length > 0);
}

const byName = (a: { family: string }, b: { family: string }): number => a.family.localeCompare(b.family, undefined, { sensitivity: 'base' });

/**
 * The fonts installed on this computer, one entry per family, without the
 * fonts the app ships itself (those are always there) and without the hidden
 * fonts an operating system keeps for its own screens (their names start
 * with a full stop).
 */
export async function listInstalledFonts(host: Host): Promise<FontFamilyFiles[]> {
  const res = await host.runTool('typst', ['fonts', '--variants', '--ignore-embedded-fonts'], { timeoutMs: 90_000 });
  if (res.code !== 0) throw new Error(`The fonts of this computer could not be listed. ${(res.stderr || res.stdout).trim().split('\n')[0] ?? ''}`.trim());
  const shipped = new Set(FONT_CATALOG.map((f) => f.family.toLowerCase()));
  return parseTypstFonts(res.stdout)
    .map((f) => ({ family: f.family, variants: f.variants.filter((v) => FONT_FILE.test(v.path)) }))
    .filter((f) => f.variants.length > 0 && !f.family.startsWith('.') && !shipped.has(f.family.toLowerCase()))
    .sort(byName);
}

/* ------------------------------------------------------------------ */
/* What a font is                                                      */
/* ------------------------------------------------------------------ */

const SCRIPT_PROBES: [Script, number[]][] = [
  ['latin', [0x41, 0x61, 0x7a]],
  ['cyrillic', [0x0410, 0x044f]],
  ['greek', [0x0391, 0x03c9]],
  ['arabic', [0x0627, 0x0644]],
  ['hebrew', [0x05d0, 0x05ea]],
  ['bengali', [0x0995, 0x09be]],
  ['devanagari', [0x0915, 0x093e]],
  ['cjk', [0x4e00, 0x7684]],
];

const TYPEWRITER_NAME = /typewriter|type writer|typist|courier|\bmono\b|monospace/i;
const SANS_NAME = /\b(sans|gothic|grotesk|grotesque|helvetica|arial|futura|avenir|verdana|calibri|segoe|tahoma|roboto|lato|inter)\b/i;

/** Serif, sans serif or typewriter, from what the font says about itself and from its name. */
function kindOf(family: string, face: FaceInfo): FontKind {
  if (face.fixedPitch || TYPEWRITER_NAME.test(family)) return 'typewriter';
  if (face.sans === true) return 'sans';
  if (face.sans === undefined && SANS_NAME.test(family)) return 'sans';
  return 'serif';
}

/** A face of a file, picked by style: the only one, or the one of this family that fits best. */
function faceFor(faces: FaceInfo[], family: string, style: 'normal' | 'italic', weight: number): FaceInfo | undefined {
  if (faces.length <= 1) return faces[0];
  const key = family.toLowerCase();
  const own = faces.filter((f) => f.family.toLowerCase().startsWith(key) || f.typographicFamily.toLowerCase() === key);
  const slanted = (f: FaceInfo) => f.italic || /italic|oblique/i.test(f.subfamily);
  const pool = own.length ? own : faces;
  return [...pool].sort((a, b) => {
    const sa = (slanted(a) === (style === 'italic') ? 0 : 1000) + Math.abs(a.weight - weight);
    const sb = (slanted(b) === (style === 'italic') ? 0 : 1000) + Math.abs(b.weight - weight);
    return sa - sb;
  })[0];
}

/** The four styles a book uses, chosen from everything the family has. Condensed and wide cuts are left alone when the family has a normal width. */
function fourStyles(all: FontVariant[]): { regular: FontVariant; italic?: FontVariant; bold?: FontVariant; boldItalic?: FontVariant } {
  const nearest = Math.min(...all.map((v) => Math.abs(v.stretch - 100)));
  const variants = all.filter((v) => Math.abs(v.stretch - 100) === nearest);
  const closest = (list: FontVariant[], target: number): FontVariant | undefined =>
    [...list].sort((a, b) => Math.abs(a.weight - target) - Math.abs(b.weight - target))[0];
  const upright = variants.filter((v) => v.style === 'normal');
  const slanted = variants.filter((v) => v.style === 'italic');
  // The regular: the upright style nearest to 400 among the lighter ones; a family that only has a bold uses it as its regular.
  const regular = closest(upright.filter((v) => v.weight < 600), 400) ?? closest(upright, 400) ?? closest(variants, 400)!;
  const heavier = (list: FontVariant[]) => closest(list.filter((v) => v.weight >= 600 && v.weight > regular.weight), 700);
  return {
    regular,
    italic: regular.style === 'normal' ? closest(slanted.filter((v) => v.weight < 600), regular.weight) : undefined,
    bold: heavier(upright),
    boldItalic: heavier(slanted),
  };
}

/**
 * The styles of a family that are copied into a book: regular, italic, bold
 * and bold italic, and the semibold pair when the family has one (a few
 * headings ask for it). A family can have twenty weights and widths, and a
 * font for Chinese or Japanese is many megabytes a style, so the rest stays
 * on the computer.
 */
function stylesToCopy(variants: FontVariant[]): FontVariant[] {
  const four = fourStyles(variants);
  const out = [four.regular, four.italic, four.bold, four.boldItalic].filter((v): v is FontVariant => Boolean(v));
  for (const style of ['normal', 'italic'] as const) {
    const semibold = variants.find((v) => v.style === style && v.weight === 600 && v.stretch === four.regular.stretch);
    if (semibold && !out.includes(semibold)) out.push(semibold);
  }
  return out;
}

/** The facts of one family whose files lie in `dir`. `faces` holds what was read from each file, by path. */
function infoFor(fam: FontFamilyFiles, dir: string, faces: Map<string, FaceInfo[]>): FontInfo | null {
  const readable = fam.variants.filter((v) => (faces.get(v.path)?.length ?? 0) > 0);
  if (!readable.length) return null;
  const styles = fourStyles(readable);
  const face = faceFor(faces.get(styles.regular.path)!, fam.family, styles.regular.style, styles.regular.weight);
  if (!face) return null;
  const every = readable.map((v) => faceFor(faces.get(v.path)!, fam.family, v.style, v.weight)).filter((f): f is FaceInfo => Boolean(f));
  const kind = kindOf(fam.family, face);
  const relative = (v?: FontVariant): string | undefined => (v ? v.path.slice(dir.length + 1) : undefined);
  const lacks = kind === 'typewriter' ? [...TYPED_SIGN_CHARS].filter((ch) => !face.has(ch.codePointAt(0)!)).join('') : '';
  const info: FontInfo = {
    family: fam.family,
    dir: '',
    origin: 'book',
    folder: dir,
    kind,
    fixedPitch: face.fixedPitch,
    scripts: SCRIPT_PROBES.filter(([, probes]) => probes.every((cp) => face.has(cp))).map(([script]) => script),
    smcp: face.features.includes('smcp'),
    onum: face.features.includes('onum'),
    capHeightEm: face.capHeightEm ?? 0.68,
    xHeightEm: face.xHeightEm,
    hasItalic: Boolean(styles.italic),
    hasBold: Boolean(styles.bold),
    license: face.licence.replace(/\s+/g, ' ').slice(0, 160),
    source: '',
    description: 'A font of your own, kept in the fonts folder of this book.',
    files: { regular: relative(styles.regular)!, italic: relative(styles.italic), bold: relative(styles.bold), boldItalic: relative(styles.boldItalic) },
    mayEmbed: every.every((f) => mayEmbedFont(f.fsType)),
    variable: every.some((f) => f.variable),
  };
  if (styles.regular.style === 'italic') info.slantedOnly = true;
  if (lacks) info.lacks = lacks;
  return info;
}

/** Group fonts by the names inside the files, for when Typst cannot be asked. */
function groupByOwnNames(faces: Map<string, FaceInfo[]>): FontFamilyFiles[] {
  const groups = new Map<string, FontFamilyFiles>();
  for (const [path, list] of faces) {
    for (const f of list) {
      const family = f.typographicFamily || f.family;
      const g = groups.get(family.toLowerCase()) ?? { family, variants: [] };
      g.variants.push({ path, style: f.italic || /italic|oblique/i.test(f.subfamily) ? 'italic' : 'normal', weight: f.weight, stretch: 100 });
      groups.set(family.toLowerCase(), g);
    }
  }
  return [...groups.values()];
}

interface FoundFile {
  /** Full path, with forward slashes. */
  path: string;
  size: number;
  mtimeMs: number;
}

/** The font files of a folder and of the folders inside it (Typst looks into those too). */
async function fontFilesIn(host: Host, dir: string, depth = 0): Promise<FoundFile[]> {
  const out: FoundFile[] = [];
  let entries: Awaited<ReturnType<Host['list']>> = [];
  try {
    entries = await host.list(dir);
  } catch {
    return out;
  }
  for (const e of [...entries].sort((x, y) => x.name.localeCompare(y.name))) {
    if (e.name.startsWith('.')) continue;
    const path = joinPath(dir, e.name);
    if (e.isFile && FONT_FILE.test(e.name)) out.push({ path, size: e.size, mtimeMs: e.mtimeMs });
    else if (e.isDir && depth < 3) out.push(...(await fontFilesIn(host, path, depth + 1)));
  }
  return out;
}

async function readFolder(host: Host, dir: string, files: FoundFile[]): Promise<FontInfo[]> {
  const faces = new Map<string, FaceInfo[]>();
  for (const f of files) {
    try {
      faces.set(f.path, readFontFaces(await host.readBinary(f.path)));
    } catch {
      /* a file that cannot be read is left out; Typst would not use it either */
    }
  }
  // Typst may write the same path with other capitals or slashes than the listing of the folder does,
  // or by another road (a link): then the name of the file alone decides, when only one file has it.
  const mine = new Map<string, string>([...faces.keys()].map((p) => [p.toLowerCase(), p]));
  const names = new Map<string, string[]>();
  for (const p of faces.keys()) names.set(basename(p).toLowerCase(), [...(names.get(basename(p).toLowerCase()) ?? []), p]);
  const found = (path: string): string | undefined => {
    const direct = mine.get(path.toLowerCase());
    if (direct) return direct;
    const same = names.get(basename(path).toLowerCase()) ?? [];
    return same.length === 1 ? same[0] : undefined;
  };
  // Typst names and groups the fonts, so the name kept in the design is the name Typst finds at build time.
  let families: FontFamilyFiles[] = [];
  try {
    const res = await host.runTool('typst', ['fonts', '--variants', '--ignore-system-fonts', '--ignore-embedded-fonts', '--font-path', dir], { timeoutMs: 90_000 });
    if (res.code === 0) {
      families = parseTypstFonts(res.stdout)
        .map((f) => ({ family: f.family, variants: f.variants.flatMap((v) => (found(v.path) ? [{ ...v, path: found(v.path)! }] : [])) }))
        .filter((f) => f.variants.length > 0);
    }
  } catch {
    /* without Typst the names inside the files are used */
  }
  if (!families.length) families = groupByOwnNames(faces);
  return families.map((f) => infoFor(f, dir, faces)).filter((f): f is FontInfo => f !== null).sort(byName);
}

const folderCache = new Map<string, { signature: string; fonts: FontInfo[] }>();

/**
 * Read the fonts folder of a book and make its fonts known to the catalogue.
 * Cheap when nothing in the folder changed since the last call. Returns the
 * book's fonts.
 */
export async function loadBookFonts(host: Host, project: HasFolder, opts: { force?: boolean } = {}): Promise<FontInfo[]> {
  const dir = project.path(BOOK_FONTS_DIR);
  let files: FoundFile[] = [];
  try {
    if (await host.exists(dir)) files = await fontFilesIn(host, dir);
  } catch {
    files = [];
  }
  const signature = files.map((f) => `${f.path}:${f.size}:${Math.round(f.mtimeMs)}`).join('|');
  let entry = folderCache.get(dir);
  if (!entry || entry.signature !== signature || opts.force) {
    entry = { signature, fonts: files.length ? await readFolder(host, dir, files) : [] };
    folderCache.set(dir, entry);
  }
  setBookFonts(entry.fonts);
  return bookFonts();
}

/* ------------------------------------------------------------------ */
/* Copying a font into a book                                          */
/* ------------------------------------------------------------------ */

export interface AddedFonts {
  /** The families now in the book that came from this call, as the catalogue knows them. */
  fonts: FontInfo[];
  /** Things the owner should know, in plain words (a font that may not be embedded, a missing bold ...). */
  notes: string[];
}

function safeFileName(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'font';
}

/** What to tell the owner about a font that has just been added. */
export function fontNotes(info: FontInfo): string[] {
  const notes: string[] = [];
  const name = info.family;
  if (info.mayEmbed === false) {
    notes.push(`The maker of ${name} has marked it "no embedding": it may not be put inside files such as PDFs and ebooks. Check its licence before you publish a book set in it. The ebook is built without it.`);
  }
  if (info.variable) notes.push(`${name} is a variable font (one file for every weight). Only its standard weight is used, so bold words may look like the rest.`);
  const typewriter = info.kind === 'typewriter';
  if (!info.hasItalic && info.scripts.includes('latin') && !info.slantedOnly) notes.push(typewriter ? `${name} has no italic, so words in italics are underlined, as on a typewriter.` : `${name} has no italic of its own, so words in italics stay upright.`);
  if (!info.hasBold && !info.variable) {
    const next = fontStack(name, info.kind)[1];
    notes.push(typewriter ? `${name} has no bold, so bold words are underlined, as on a typewriter.` : `${name} has no bold of its own, so bold words are set in the bold of ${next}.`);
  }
  return notes;
}

/** Write font files into the book and return what the book then has from them. */
async function finishAdding(host: Host, project: HasFolder, written: string[]): Promise<AddedFonts> {
  const all = await loadBookFonts(host, project, { force: true });
  const mine = all.filter((f) => Object.values(f.files).some((file) => file !== undefined && written.includes(file)));
  return { fonts: mine, notes: mine.flatMap(fontNotes) };
}

/**
 * Put the fonts of one file into the book's folder; a collection is split into its fonts. `choose` picks
 * the fonts of a collection to take (all of them when it picks none). Returns the names written.
 */
async function copyIn(host: Host, dir: string, path: string, choose: (faces: FaceInfo[]) => FaceInfo[]): Promise<string[]> {
  const data = await host.readBinary(path);
  const faces = readFontFaces(data);
  if (!faces.length) throw new Error(`"${basename(path)}" is not a font file this app can read (TrueType or OpenType).`);
  if (!isFontCollection(data)) {
    const name = basename(path);
    await host.writeBinary(joinPath(dir, name), data);
    return [name];
  }
  const written: string[] = [];
  const wanted = choose(faces);
  for (const face of wanted.length ? wanted : faces) {
    const name = `${safeFileName(face.postscriptName || `${face.family}-${face.subfamily}`)}.${face.cff ? 'otf' : 'ttf'}`;
    await host.writeBinary(joinPath(dir, name), extractFontFace(data, face.index));
    written.push(name);
  }
  return written;
}

/**
 * Copy one installed family into the book: the styles a book uses (see
 * stylesToCopy). `installed` is the whole list of listInstalledFonts: a
 * collection file can hold several families, and the list says which of its
 * fonts belong to this one.
 */
export async function addInstalledFont(host: Host, project: HasFolder, family: FontFamilyFiles, installed: FontFamilyFiles[] = [family]): Promise<AddedFonts> {
  const dir = project.path(BOOK_FONTS_DIR);
  await host.mkdirp(dir);
  const written: string[] = [];
  const styles = stylesToCopy(family.variants);
  for (const path of [...new Set(styles.map((v) => v.path))]) {
    // The families Typst found in this file: a font belongs to the one whose name starts its own name most fully.
    const here = installed.filter((f) => f.variants.some((v) => v.path === path)).map((f) => f.family.toLowerCase());
    // (Typst names a family by the name inside the font without words such as "Light" or "Bold" at its end.)
    const startsWith = (name: string, fam: string): boolean => name === fam || (name.startsWith(fam) && /^[\s_-]/.test(name.slice(fam.length)));
    const ownerOf = (face: FaceInfo): string | undefined => {
      const names = [face.family.toLowerCase(), face.typographicFamily.toLowerCase()];
      return here.filter((h) => names.some((n) => startsWith(n, h))).sort((a, b) => b.length - a.length)[0];
    };
    written.push(...(await copyIn(host, dir, path, (faces) => {
      const wanted = styles.filter((v) => v.path === path);
      const own = faces.filter((face) => ownerOf(face) === family.family.toLowerCase());
      if (own.length) return [...new Set(wanted.map((v) => faceFor(own, family.family, v.style, v.weight)).filter((f): f is FaceInfo => Boolean(f)))];
      // No font of the file carries the family's name in a form this code knows: every font of a wanted
      // style and weight is taken, and Typst sorts them into families when the folder is read.
      const slanted = (f: FaceInfo): boolean => f.italic || /italic|oblique/i.test(f.subfamily);
      return faces.filter((f) => wanted.some((v) => (v.style === 'italic') === slanted(f) && Math.abs(v.weight - f.weight) <= 50));
    })));
  }
  return finishAdding(host, project, written);
}

/** Copy font files the owner picked from the disk into the book (every font of each file). */
export async function addFontFiles(host: Host, project: HasFolder, paths: string[]): Promise<AddedFonts> {
  const dir = project.path(BOOK_FONTS_DIR);
  await host.mkdirp(dir);
  const written: string[] = [];
  for (const path of paths) written.push(...(await copyIn(host, dir, normPath(path), (faces) => faces)));
  return finishAdding(host, project, written);
}

/* ------------------------------------------------------------------ */
/* The files of a font, for ebooks and the editor                      */
/* ------------------------------------------------------------------ */

export interface FontFileData {
  fileName: string;
  data: Uint8Array;
  style: 'normal' | 'italic';
  weight: 400 | 700;
}

/**
 * The regular, italic, bold and bold italic files of a font the catalogue
 * knows, shipped or the book's own, as single font files. `resourcesDir` is
 * the app's resources folder.
 */
export async function loadFontFiles(host: Host, resourcesDir: string, info: FontInfo): Promise<FontFileData[]> {
  const dir = info.origin === 'book' && info.folder ? info.folder : joinPath(resourcesDir, 'fonts', info.dir);
  const out: FontFileData[] = [];
  const add = async (file: string | undefined, style: 'normal' | 'italic', weight: 400 | 700) => {
    if (!file) return;
    const path = joinPath(dir, file);
    if (!(await host.exists(path))) return;
    let data = await host.readBinary(path);
    let fileName = basename(file);
    if (isFontCollection(data)) {
      const face = faceFor(readFontFaces(data), info.family, style, weight);
      if (!face) return;
      data = extractFontFace(data, face.index);
      fileName = `${safeFileName(face.postscriptName || `${info.family}-${style}-${weight}`)}.${face.cff ? 'otf' : 'ttf'}`;
    }
    out.push({ fileName, data, style, weight });
  };
  await add(info.files.regular, 'normal', 400);
  await add(info.files.italic, 'italic', 400);
  await add(info.files.bold, 'normal', 700);
  await add(info.files.boldItalic, 'italic', 700);
  return out;
}
