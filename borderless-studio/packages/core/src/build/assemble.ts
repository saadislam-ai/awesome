/**
 * Assembly: turn a book project (binder + Markdown files + metadata) into an
 * ordered list of sections that every exporter can render. This is where
 * chapter numbers are assigned, scenes are joined with scene breaks, and the
 * generated pages (half title, title page, copyright page, contents) are
 * produced from metadata.
 */
import {
  DEFAULT_EDITION_STATEMENT, DEFAULT_RIGHTS_STATEMENT, authorsLine, baseLanguage, bookWebsite, getFormat, primaryAuthor, resolveImprintLogo, websiteHref,
  type Binder, type BinderNode, type Book, type BookFormat, type SectionKind,
} from '../model/book';
import { applyDesignOverride, type Design } from '../model/design';
import type { CriticView } from '../markdown/critic';
import { countCritic } from '../markdown/critic';
import type { Block, Inline, ParseWarning } from '../markdown/ir';
import { blocksText, collectImages, walkInlines } from '../markdown/ir';
import { parseMarkdown } from '../markdown/parse';
import { bookTextStyle, countDashes, smartenBlocks, smartenText } from '../markdown/typography';
import { countWords } from '../util/text';
import { DASH_FIX } from '../editor/cleaner';
import { alsoByTitle, bookDigits, chapterLabel, englishWordsNote, partLabel, stringsFor, type BookStrings } from './strings';
import { languageInfo } from '../i18n/languages';
import { designForLanguage } from '../i18n/design';
import { designForTypeface } from '../fonts/typewriter';

export type Zone = 'front' | 'body' | 'back';

export interface SectionOrigin {
  /** Binder node the blocks came from. */
  nodeId: string;
  title: string;
  /** Index range [from, to) into the section's blocks. */
  from: number;
  to: number;
}

export interface AssembledSection {
  id: string;
  kind: SectionKind;
  zone: Zone;
  title: string;
  subtitle: string;
  /** "Chapter One", "Part II" ... Empty when the section has no label. */
  label: string;
  number: number | null;
  /** Short label for the contents page ("1"). */
  tocLabel: string;
  /** Text for the running head. */
  head: string;
  blocks: Block[];
  /** Structured data for generated sections (title page, also by ...). */
  data: Record<string, unknown>;
  /** List in the table of contents. */
  toc: boolean;
  /** Start on a right hand page (print). */
  recto: boolean;
  origins: SectionOrigin[];
}

export interface BuildWarning {
  severity: 'info' | 'warn' | 'fail';
  code: string;
  message: string;
  /** Where in the manuscript, when known. */
  nodeId?: string;
  line?: number;
}

export interface AssembledBook {
  book: Book;
  format: BookFormat;
  design: Design;
  strings: BookStrings;
  sections: AssembledSection[];
  warnings: BuildWarning[];
  stats: {
    words: number;
    chapters: number;
    notes: number;
    images: string[];
    indexMarkers: number;
    pendingChanges: number;
    comments: number;
    emDashes: number;
    enDashes: number;
    typedDashes: number;
  };
}

export interface AlsoByGroup {
  label: string;
  titles: string[];
}

export interface AssembleOptions {
  formatId: string;
  /** How pending tracked changes are read: "original" ignores suggestions, "accepted" applies them. */
  criticView?: CriticView;
  /** Display form of an ISBN (hyphenated when the publisher prefix is known). */
  isbnDisplay?: (isbn: string) => string;
  /** Other books for the "Also by" page (series manager supplies this). */
  alsoBy?: AlsoByGroup[];
  /** Sample builder: keep only the first N body chapters. */
  sampleChapters?: number;
  /** Sample builder: text for a closing page that says where the whole book can be found. */
  sampleEnding?: string;
  /** List every format's ISBN on the copyright page instead of only this format's. */
  listAllIsbns?: boolean;
  /** Extra notice printed on the copyright page (advance reader copies). */
  notice?: string;
  /** The publisher's website from Settings, Publisher, used when the book has none of its own. */
  publisherSite?: string;
  /**
   * This is a finished book for readers (not a manuscript, a script or a sample): it ends with the page that gives
   * the publisher's name and website, when the book's own setting asks for that page in this format.
   */
  publisherPage?: boolean;
}

const CHAPTER_LIKE: ReadonlySet<SectionKind> = new Set<SectionKind>([
  'chapter', 'scene', 'interlude', 'prologue', 'epilogue', 'foreword', 'preface', 'introduction', 'afterword',
  'acknowledgements', 'about-author', 'note-to-readers', 'reading-group', 'bibliography', 'appendix', 'glossary', 'generic',
]);

const FRONT_RECTO: ReadonlySet<SectionKind> = new Set<SectionKind>([
  'half-title', 'title-page', 'dedication', 'epigraph', 'toc', 'foreword', 'preface', 'introduction', 'prologue',
]);

const text = (v: string): Inline => ({ t: 'text', v });
const para = (...c: (Inline | string)[]): Block => ({ t: 'p', c: c.map((x) => (typeof x === 'string' ? text(x) : x)) });

function formatName(format: BookFormat, s: BookStrings): string {
  if (format.largePrint) return s.formatNames.largePrint;
  return s.formatNames[format.type];
}

/** The copyright (imprint) page, built from metadata. */
export function copyrightBlocks(book: Book, format: BookFormat, opts: AssembleOptions, design: Design): Block[] {
  const s = stringsFor(book.language);
  const year = bookDigits(book.copyright.year, book.language, book.style.digits);
  const isbnText = opts.isbnDisplay ?? ((x: string) => x);
  const out: Block[] = [];
  const place = [book.publisherCity, book.publisherCountry].filter(Boolean).join(', ');
  out.push(para(`${s.publishedBy} ${book.imprint}${place ? ', ' + place : ''}`));
  // The website can be pressed in an ebook; in print it is plain text.
  const site = bookWebsite(book, opts.publisherSite);
  if (site) out.push(para({ t: 'link', href: websiteHref(site), c: [text(site)] }));
  const holder = book.copyright.holder || primaryAuthor(book);
  out.push(para(`${s.copyrightWord} \u00A9 ${year} ${holder}`));
  if (s.moralRight) out.push(para(s.moralRight));
  // A book that still holds the English sentences the app started it with prints them in its own language, where the app has the words.
  const rights = s.rights && book.copyright.rightsStatement === DEFAULT_RIGHTS_STATEMENT ? s.rights : book.copyright.rightsStatement;
  const editionStatement = s.firstEdition && book.editionStatement === DEFAULT_EDITION_STATEMENT ? s.firstEdition : book.editionStatement;
  if (rights) out.push(para(rights));
  if (opts.notice) out.push(para({ t: 'strong', c: [text(opts.notice)] }));
  if (book.copyright.nlaCatalogueLine && s.nlaLine) out.push(para(s.nlaLine));
  const formats = opts.listAllIsbns ? [format, ...book.formats.filter((f) => f.id !== format.id && f.enabled && f.isbn)] : [format];
  const isbnLines: Inline[] = [];
  for (const f of formats) {
    if (!f.isbn) continue;
    if (isbnLines.length) isbnLines.push({ t: 'br' });
    isbnLines.push(text(`ISBN ${isbnText(f.isbn)} (${formatName(f, s)})`));
  }
  if (isbnLines.length) out.push({ t: 'p', c: isbnLines });
  const edition = editionStatement || `${s.firstPublished} ${year}`;
  out.push(para(/[\p{Nd}]{4}/u.test(edition) ? edition : `${edition} ${year}`));
  for (const line of book.copyright.extraLines) if (line.trim()) out.push(para(line));
  if (format.type !== 'ebook' && s.typesetIn) out.push(para(`${s.typesetIn} ${design.bodyFont}`));
  return smartenBlocks(out, bookTextStyle(book));
}

/** Does this format of the book end with the publisher's page (name and website)? */
export function wantsPublisherPage(book: Book, format: BookFormat): boolean {
  if (book.publisherPage === 'all') return true;
  return book.publisherPage === 'ebook' && format.type === 'ebook';
}

/** Split an epigraph into the quotation and its source ("- Author, Work" on the last line). */
function splitEpigraph(blocks: Block[], node: BinderNode): { blocks: Block[]; source: string } {
  const given = typeof node.data?.source === 'string' ? (node.data.source as string) : '';
  if (given) return { blocks, source: given };
  const last = blocks[blocks.length - 1];
  // "- Author, Work" on the last line. Markdown reads a line that starts with a
  // hyphen as a one item list, so both shapes are recognised.
  if (last && last.t === 'list' && !last.ordered && last.items.length === 1 && blocks.length > 1) {
    return { blocks: blocks.slice(0, -1), source: blocksText(last.items[0]).trim() };
  }
  if (last && last.t === 'p') {
    const t = blocksText([last]).trim();
    const m = /^(?:-{1,3}|~|\u2014|\u2013)\s*(.+)$/.exec(t);
    if (m && blocks.length > 1) return { blocks: blocks.slice(0, -1), source: m[1] };
  }
  return { blocks, source: '' };
}

export function assembleBook(
  book: Book,
  binder: Binder,
  docs: Map<string, string>,
  opts: AssembleOptions,
): AssembledBook {
  const format = getFormat(book, opts.formatId);
  const chosen = applyDesignOverride(book.design, format.designOverride);
  // A typewriter body face brings its own size, spacing and ragged right edge (fonts/typewriter.ts).
  const typeface = designForTypeface(chosen, book.language);
  const local = designForLanguage(typeface.design, book.language);
  const design = local.design;
  const s = stringsFor(book.language);
  const warnings: BuildWarning[] = [
    ...typeface.notes.map((message) => ({ severity: 'info' as const, code: 'typewriter-design', message })),
    ...local.notes.map((message) => ({ severity: 'info' as const, code: 'language-fonts', message })),
  ];
  const untranslated = englishWordsNote(book.language);
  if (untranslated) warnings.push({ severity: 'info', code: 'language-words', message: untranslated });
  const sections: AssembledSection[] = [];
  const isPrint = format.type !== 'ebook';
  const stats: AssembledBook['stats'] = {
    words: 0, chapters: 0, notes: 0, images: [], indexMarkers: 0,
    pendingChanges: 0, comments: 0, emDashes: 0, enDashes: 0, typedDashes: 0,
  };
  const images = new Set<string>();
  let chapterNo = 0;
  let partNo = 0;
  let bodyChapters = 0;
  let afterPart = false;
  /** Front and back matter pages left out because nothing is written on them yet. */
  const leftOut: string[] = [];

  const included = (n: BinderNode): boolean =>
    n.include !== false && (!n.onlyFormats || n.onlyFormats.length === 0 || n.onlyFormats.includes(format.id));

  const smart = (t: string) => smartenText(t, bookTextStyle(book));

  /** Parse one document and collect its statistics. */
  const parseDoc = (node: BinderNode): Block[] => {
    if (!node.file) return [];
    const src = docs.get(node.id) ?? '';
    const critic = countCritic(src);
    stats.pendingChanges += critic.changes;
    stats.comments += critic.comments;
    const parsed = parseMarkdown(src, { criticView: opts.criticView ?? 'original' });
    for (const w of parsed.warnings as ParseWarning[]) {
      warnings.push({ severity: 'warn', code: 'markdown', message: w.message, nodeId: node.id, line: w.line });
    }
    const plain = blocksText(parsed.blocks);
    const d = countDashes(plain, book.style.dashPolicy.includeTypedHyphens);
    stats.emDashes += d.em;
    stats.enDashes += d.en;
    stats.typedDashes += d.typed;
    return smartenBlocks(parsed.blocks, bookTextStyle(book));
  };

  const finish = (sec: AssembledSection): void => {
    for (const img of collectImages(sec.blocks)) images.add(img);
    walkInlines(sec.blocks, (n) => {
      if (n.t === 'fn') stats.notes++;
      if (n.t === 'index') stats.indexMarkers++;
    });
    if (sec.zone === 'body') stats.words += countWords(blocksText(sec.blocks));
    sections.push(sec);
  };

  const base = (node: BinderNode, zone: Zone, kind: SectionKind): AssembledSection => {
    const title = smart(node.title || s.kinds[kind] || '');
    return {
      id: node.id, kind, zone, title, subtitle: smart(node.subtitle ?? ''), label: '', number: null, tocLabel: '',
      head: title, blocks: [], data: {}, toc: false, recto: false, origins: [],
    };
  };

  /** Chapter text: its own file, then each child document, separated by scene breaks. */
  const gather = (node: BinderNode, sec: AssembledSection): void => {
    const pieces: { node: BinderNode; blocks: Block[] }[] = [];
    if (node.file) pieces.push({ node, blocks: parseDoc(node) });
    for (const child of node.children ?? []) {
      if (!included(child) || !child.file) continue;
      pieces.push({ node: child, blocks: parseDoc(child) });
    }
    for (const p of pieces) {
      if (p.blocks.length === 0) continue;
      if (sec.blocks.length > 0 && sec.blocks[sec.blocks.length - 1].t !== 'scenebreak' && p.blocks[0].t !== 'scenebreak') {
        sec.blocks.push({ t: 'scenebreak' });
      }
      const from = sec.blocks.length;
      sec.blocks.push(...p.blocks);
      sec.origins.push({ nodeId: p.node.id, title: p.node.title, from, to: sec.blocks.length });
    }
  };

  const chapterLike = (node: BinderNode, zone: Zone): void => {
    const kind = node.kind === 'scene' ? 'chapter' : node.kind;
    const sec = base(node, zone, kind);
    gather(node, sec);
    const numbered = zone === 'body' && kind === 'chapter' && node.numbered !== false;
    if (numbered) {
      chapterNo++;
      sec.number = chapterNo;
      sec.label = smart(chapterLabel(chapterNo, design.chapterOpener.numberStyle, book.language, undefined, book.style.digits));
      sec.tocLabel = bookDigits(chapterNo, book.language, book.style.digits);
      // A chapter with a number but no title of its own is known by its label.
      if (/^chapter title$/i.test(node.title) || node.title.trim() === '') sec.title = '';
      sec.head = sec.title || sec.label || `${s.chapter} ${sec.tocLabel}`;
    }
    // A page of the front or back matter with nothing written on it (Acknowledgements, About the Author) is left out.
    if (zone !== 'body' && sec.blocks.length === 0) {
      leftOut.push(sec.title || s.kinds[kind] || kind);
      return;
    }
    if (zone === 'body') {
      bodyChapters++;
      if (kind === 'chapter') stats.chapters++;
    }
    sec.toc = true;
    sec.recto = design.chapterOpener.startOn === 'recto' || afterPart || (zone === 'front' && FRONT_RECTO.has(kind));
    afterPart = false;
    if (sec.blocks.length === 0) {
      warnings.push({
        severity: 'warn', code: 'empty-section', nodeId: node.id,
        message: `"${node.title || sec.label || kind}" has no text yet. Stores flag empty chapters: write it, or leave it out of exports (right click it in the binder on the Write screen).`,
      });
    }
    finish(sec);
  };

  const generated = (node: BinderNode, zone: Zone): void => {
    const sec = base(node, zone, node.kind);
    switch (node.kind) {
      case 'half-title':
        sec.data = { title: smart(book.title) };
        sec.recto = true;
        if (!isPrint) return; // ebooks do not need a half title
        break;
      case 'title-page': {
        const others = book.contributors
          .filter((c) => c.role !== 'author')
          .map((c) => `${roleLabel(c.role)} ${c.name}`);
        sec.data = {
          title: smart(book.title),
          subtitle: smart(book.subtitle),
          author: authorsLine(book),
          contributors: others,
          imprint: book.imprint,
          imprintPlace: book.publisherCity,
          series: book.series ? smart(seriesLine(book)) : '',
          logo: titlePageLogo(book, isPrint),
          titleSizePt: book.title.length > 34 ? 24 : book.title.length > 20 ? 28 : 32,
        };
        sec.title = smart(book.title);
        sec.recto = true;
        break;
      }
      case 'copyright':
        sec.blocks = copyrightBlocks(book, format, opts, design);
        break;
      case 'toc':
        sec.title = smart(node.title && node.title !== 'Contents' ? node.title : s.contents);
        sec.recto = true;
        break;
      case 'also-by': {
        const groups = opts.alsoBy ?? ((node.data?.groups as AlsoByGroup[] | undefined) ?? []);
        if (groups.every((g) => g.titles.length === 0)) return;
        const author = primaryAuthor(book);
        sec.title = smart(node.title && node.title !== 'Also by the Author' ? node.title : alsoByTitle(s, author));
        sec.data = { groups: groups.map((g) => ({ label: smart(g.label), titles: g.titles.map(smart) })) };
        sec.recto = design.chapterOpener.startOn === 'recto';
        break;
      }
      case 'index':
        sec.title = smart(node.title || s.index);
        sec.data = { rangeMark: book.style.dashPolicy.mode === 'allow' ? '\u2013' : '-' };
        sec.toc = true;
        sec.recto = design.chapterOpener.startOn === 'recto';
        break;
      case 'endnotes':
        sec.title = smart(node.title || s.notes);
        sec.toc = true;
        sec.recto = design.chapterOpener.startOn === 'recto';
        break;
      default:
        return;
    }
    sec.head = sec.title;
    finish(sec);
  };

  const display = (node: BinderNode, zone: Zone): void => {
    // Dedication and epigraph: short text on a page of its own.
    const sec = base(node, zone, node.kind);
    const from = 0;
    // The "For ..." that older versions of the app put on a new book's dedication page counts as nothing written.
    const starter = node.kind === 'dedication' && /^For\s*(\.\.\.|\u2026)$/.test((docs.get(node.id) ?? '').trim());
    sec.blocks = starter ? [] : parseDoc(node);
    if (sec.blocks.length === 0) {
      // Nothing written yet: the page is left out, and the build says so once.
      if (node.file) leftOut.push(sec.title || s.kinds[node.kind] || node.kind);
      return;
    }
    if (node.kind === 'epigraph') {
      const split = splitEpigraph(sec.blocks, node);
      sec.blocks = split.blocks;
      sec.data = { source: smart(split.source) };
    }
    sec.origins.push({ nodeId: node.id, title: node.title, from, to: sec.blocks.length });
    sec.recto = true;
    finish(sec);
  };

  const visit = (node: BinderNode, zone: Zone): void => {
    if (!included(node)) return;
    // A sample stops after its last chapter: no title pages of later parts, and of the back matter only the pages that help a reader find more.
    if (opts.sampleChapters && zone === 'body' && bodyChapters >= opts.sampleChapters) return;
    if (opts.sampleChapters && zone === 'back' && !['about-author', 'also-by'].includes(node.kind)) return;
    if (node.type === 'part') {
      partNo++;
      const sec = base(node, zone, 'part');
      sec.number = partNo;
      sec.label = smart(partLabel(partNo, design.partNumberStyle, book.language, book.style.digits));
      sec.head = sec.title || sec.label;
      sec.toc = true;
      sec.recto = true;
      if (node.file) {
        sec.blocks = parseDoc(node);
        sec.origins.push({ nodeId: node.id, title: node.title, from: 0, to: sec.blocks.length });
      }
      finish(sec);
      afterPart = true;
      for (const c of node.children ?? []) visit(c, zone);
      return;
    }
    // A page set to be built automatically is built from the book's details, even when it still has a
    // text file from a time it was written by hand: the file is kept for "Write this page by hand instead".
    if (node.generated) return generated(node, zone);
    if (node.kind === 'dedication' || node.kind === 'epigraph') return display(node, zone);
    if (node.type === 'chapter' || CHAPTER_LIKE.has(node.kind) || node.file) {
      return chapterLike(node, zone);
    }
  };

  for (const root of binder.roots) {
    const zone: Zone = root.role ?? 'body';
    for (const child of root.children ?? []) visit(child, zone);
    if (zone === 'body' && opts.sampleChapters && opts.sampleEnding?.trim()) {
      // The last page of a sample says where the rest of the book can be found.
      const sec = base({ id: 'sample-ending', type: 'doc', kind: 'generic', title: '' } as BinderNode, 'body', 'generic');
      sec.title = '';
      sec.head = '';
      // Each line is a paragraph, as in the manuscript.
      sec.blocks = [{ t: 'align', align: 'center', c: opts.sampleEnding.trim().split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line) => para(smart(line))) }];
      finish(sec);
    }
  }

  // The last page of a finished book: the publisher's name and website, where the book asks for it in this format.
  const site = bookWebsite(book, opts.publisherSite);
  if (opts.publisherPage && !opts.sampleChapters && site && wantsPublisherPage(book, format)) {
    const sec = base({ id: 'publisher-page', type: 'doc', kind: 'generic', title: '' } as BinderNode, 'back', 'generic');
    sec.title = '';
    sec.head = '';
    // The page has no heading; the ebook names it by the imprint for screen readers.
    sec.data = { name: smart(book.imprint), publisherPage: true };
    sec.blocks = [{
      t: 'align', align: 'center',
      c: [para({ t: 'strong', c: [text(smart(book.imprint))] }), para({ t: 'link', href: websiteHref(site), c: [text(site)] })],
    }];
    finish(sec);
  }

  // The first page of the body always starts on a right hand page as page 1.
  const firstBody = sections.find((x) => x.zone === 'body');
  if (firstBody) firstBody.recto = true;

  // Drop an index that has nothing to list, and a contents page with nothing to show.
  const tocEntries = sections.filter((x) => x.toc).length;
  const cleaned = sections.filter((sec) => {
    if (sec.kind === 'index' && stats.indexMarkers === 0) {
      warnings.push({ severity: 'info', code: 'empty-index', message: 'The index was left out because no terms are tagged yet. Tag terms with :index[Term].' });
      return false;
    }
    if (sec.kind === 'toc' && tocEntries < 2) return false;
    return true;
  });

  if (leftOut.length) {
    const names = leftOut.length === 1 ? leftOut[0] : `${leftOut.slice(0, -1).join(', ')} and ${leftOut[leftOut.length - 1]}`;
    warnings.push({
      severity: 'info', code: 'empty-pages',
      message: `${names} ${leftOut.length === 1 ? 'is' : 'are'} empty, so ${leftOut.length === 1 ? 'it was' : 'they were'} left out.`,
    });
  }
  if (stats.pendingChanges > 0) {
    warnings.push({
      severity: 'warn', code: 'pending-changes',
      message: `${stats.pendingChanges} tracked change${stats.pendingChanges === 1 ? ' is' : 's are'} still pending. This export uses the ${
        (opts.criticView ?? 'original') === 'original' ? 'original text (suggestions ignored)' : 'text with every suggestion accepted'
      }.`,
    });
  }
  // With "Replace them" the dashes are replaced in the book as it is built, so only "Flag them" has something to say.
  if (book.style.dashPolicy.mode === 'flag') {
    const total = stats.emDashes + stats.enDashes + stats.typedDashes;
    if (total > 0) {
      warnings.push({
        severity: 'warn', code: 'dashes',
        message: `Your house style flags long dashes, and the text still has ${total} (${stats.emDashes} em, ${stats.enDashes} en, ${stats.typedDashes} typed as "--"). They are printed as they are. ${DASH_FIX}`,
      });
    }
  }
  stats.images = [...images];
  const lang = languageInfo(book.language);
  if (!lang.hyphenate && chosen.hyphenate) {
    warnings.push({ severity: 'info', code: 'no-hyphenation', message: `Words are not hyphenated in ${lang.name}; lines break between words.` });
  }
  return { book, format, design, strings: s, sections: cleaned, warnings, stats };
}

/** What stands above the imprint name on a printed title page: the built-in mark, a picture file, or nothing. */
export type TitlePageLogo = { kind: 'mark' } | { kind: 'file'; file: string } | null;

/**
 * The logo of a printed title page, from the book's logo setting. Ebooks get
 * their logo as a picture of their own (see the EPUB builder), so the title
 * page data of an ebook edition carries none.
 */
export function titlePageLogo(book: Book, isPrint: boolean): TitlePageLogo {
  if (!isPrint || book.imprintLogo?.titlePage === false) return null;
  const logo = resolveImprintLogo(book);
  if (logo.kind === 'built-in') return { kind: 'mark' };
  if (logo.kind === 'file') return { kind: 'file', file: logo.file };
  return null;
}

function roleLabel(role: string): string {
  switch (role) {
    case 'editor': return 'Edited by';
    case 'illustrator': return 'Illustrated by';
    case 'translator': return 'Translated by';
    case 'foreword': return 'Foreword by';
    case 'photographer': return 'Photographs by';
    case 'narrator': return 'Read by';
    default: return 'With';
  }
}

export function seriesLine(book: Book): string {
  if (!book.series) return '';
  const n = book.series.number;
  if (n === null || n === undefined) return book.series.name;
  const num = bookDigits(n, book.language, book.style.digits);
  return `${book.series.name}, Book ${num}`;
}
