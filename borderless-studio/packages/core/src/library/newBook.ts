/**
 * Choices for a new book that depend on the platform rules: which platform
 * gets which format when a platform does not accept the book's language, and
 * the paperback page sizes in groups by who prints them. Used by the New book
 * dialog and the import of a manuscript, so both make the same book.
 *
 * The facts come from the platform spec files (specs/*.json, "languages"),
 * read through the same check that Export uses (languageProblem), so the
 * dialog and the checks never disagree.
 */
import type { BookFormat, PlatformId } from '../model/book';
import { languageInfo } from '../i18n/languages';
import { languageProblem } from '../preflight/index';
import type { PlatformSpec } from '../specs/schema';

type Specs = Partial<Record<PlatformId, PlatformSpec>>;
type FormatType = BookFormat['type'];

/** The platforms that print books for this app (Draft2Digital is used for ebooks only). */
export const PRINT_PLATFORMS: readonly PlatformId[] = ['kdp', 'ingramspark'];
const ALL_PLATFORMS: readonly PlatformId[] = ['kdp', 'ingramspark', 'draft2digital'];

/** The kinds of book a platform makes for a new book: a paperback (when it prints) and an ebook. */
const servedTypes = (p: PlatformId): FormatType[] => (PRINT_PLATFORMS.includes(p) ? ['paperback', 'ebook'] : ['ebook']);

const refuses = (specs: Specs, p: PlatformId, type: FormatType, language: string): boolean => {
  const spec = specs[p];
  return Boolean(spec && languageProblem(spec, type, language));
};

/** "A", "A and B", "A, B and C". */
export function andList(items: string[]): string {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * Platforms that do not accept the language for any kind of book they would
 * make for a new book. The New book dialog unticks these when the language
 * is chosen (and ticks them again when another language is chosen).
 */
export function platformsRefusingLanguage(specs: Specs, language: string): PlatformId[] {
  return ALL_PLATFORMS.filter((p) => specs[p] && servedTypes(p).every((t) => refuses(specs, p, t, language)));
}

export interface PlatformPlan {
  /** The platforms of each format of the new book. */
  paperback: PlatformId[];
  hardcover: PlatformId[];
  ebook: PlatformId[];
  /** True when the book gets a printed format (a print platform takes its paperback). */
  print: boolean;
  /** Plain sentences about the language, for the dialog. Empty when every ticked platform accepts it. */
  notes: string[];
}

/**
 * Which platform gets which format. A platform that does not accept the
 * language for a format is left out of that format, unless it is in
 * `anyway` (ticked again by hand after the dialog unticked it).
 */
export function planPlatforms(specs: Specs, language: string, ticked: PlatformId[], anyway: PlatformId[] = []): PlatformPlan {
  const name = languageInfo(language).name;
  const display = (p: PlatformId) => specs[p]?.displayName ?? p;
  const keep = (p: PlatformId, type: FormatType) => anyway.includes(p) || !refuses(specs, p, type, language);
  const printTicked = ticked.filter((p) => PRINT_PLATFORMS.includes(p));
  const plan: PlatformPlan = {
    paperback: printTicked.filter((p) => keep(p, 'paperback')),
    hardcover: printTicked.filter((p) => keep(p, 'hardcover')),
    ebook: ticked.filter((p) => keep(p, 'ebook')),
    print: false,
    notes: [],
  };
  plan.print = plan.paperback.length > 0;

  const everywhere = platformsRefusingLanguage(specs, language);
  let changed = false;
  for (const p of ALL_PLATFORMS) {
    if (!specs[p]) continue;
    if (everywhere.includes(p)) {
      if (!ticked.includes(p)) {
        plan.notes.push(`${display(p)} does not accept ${name} books, so it is not ticked.`);
        changed = true;
      } else if (anyway.includes(p)) {
        plan.notes.push(`${display(p)} does not accept ${name} books, but you have ticked it anyway. Its files will be made, but ${display(p)} may refuse the book or take it off sale.`);
      }
      continue;
    }
    if (!ticked.includes(p)) continue;
    // Refused for some kinds of book only (Amazon KDP takes Arabic ebooks but not Arabic paperbacks).
    const refused = servedTypes(p).filter((t) => refuses(specs, p, t, language));
    if (refused.length) {
      const words = refused.map((t) => (t === 'ebook' ? 'ebooks' : 'paperbacks'));
      plan.notes.push(`${display(p)} does not accept ${name} ${andList(words)}, so it is left out of ${refused.length === 1 ? (refused[0] === 'ebook' ? 'the ebook' : 'the paperback') : 'those'}.`);
      changed = true;
    }
  }
  if (changed) {
    const where: string[] = [];
    if (plan.paperback.length) where.push(`your paperback goes to ${andList(plan.paperback.map(display))}`);
    if (plan.ebook.length) where.push(`your ebook to ${andList(plan.ebook.map(display))}`);
    if (where.length) {
      const sentence = where.join(', ');
      plan.notes.push(`${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`);
    }
  }
  return plan;
}

/**
 * The formats of a new book as changes to the default ones: platforms for
 * each, and no paperback or hardcover to publish when no print platform
 * takes the book (an ebook only book).
 */
export function newBookFormats(plan: PlatformPlan): Pick<BookFormat, 'id' | 'platforms' | 'enabled'>[] {
  return [
    { id: 'paperback', platforms: plan.paperback, enabled: plan.print },
    { id: 'hardcover', platforms: plan.hardcover, enabled: false },
    { id: 'ebook', platforms: plan.ebook, enabled: true },
  ];
}

export interface PageSizeChoice {
  /** The trim size id stored in the book ("5.5x8.5"). */
  id: string;
  widthIn: number;
  heightIn: number;
  /** "5.5 x 8.5 in", with the paper name for A4 and A5. */
  label: string;
  printedBy: PlatformId[];
}

export interface PageSizeGroup {
  label: string;
  sizes: PageSizeChoice[];
}

const PAPER_NAMES: [number, number, string][] = [[5.83, 8.27, 'A5'], [8.27, 11.69, 'A4']];

/**
 * The paperback page sizes of Amazon KDP and IngramSpark in three groups:
 * printed by both, by IngramSpark only, by Amazon KDP only. Smallest first.
 */
export function paperbackSizeGroups(specs: Specs): PageSizeGroup[] {
  const map = new Map<string, PageSizeChoice>();
  for (const p of PRINT_PLATFORMS) {
    for (const t of specs[p]?.print?.formats.paperback?.trimSizes ?? []) {
      const paper = PAPER_NAMES.find(([w, h]) => Math.abs(w - t.widthIn) < 0.02 && Math.abs(h - t.heightIn) < 0.02)?.[2];
      const e = map.get(t.id) ?? { id: t.id, widthIn: t.widthIn, heightIn: t.heightIn, label: `${t.widthIn} x ${t.heightIn} in${paper ? ` (${paper})` : ''}`, printedBy: [] };
      e.printedBy.push(p);
      map.set(t.id, e);
    }
  }
  const all = [...map.values()].sort((a, b) => a.widthIn - b.widthIn || a.heightIn - b.heightIn);
  const name = (p: PlatformId) => specs[p]?.displayName ?? p;
  const groups: PageSizeGroup[] = [
    { label: `Printed by both ${name('kdp')} and ${name('ingramspark')}`, sizes: all.filter((s) => s.printedBy.length === 2) },
    { label: `${name('ingramspark')} only`, sizes: all.filter((s) => s.printedBy.length === 1 && s.printedBy[0] === 'ingramspark') },
    { label: `${name('kdp')} only`, sizes: all.filter((s) => s.printedBy.length === 1 && s.printedBy[0] === 'kdp') },
  ];
  return groups.filter((g) => g.sizes.length > 0);
}

/** A sentence when a ticked print platform does not print the chosen page size, or null. */
export function pageSizeProblem(specs: Specs, sizeId: string, printPlatforms: PlatformId[]): string | null {
  const all = paperbackSizeGroups(specs).flatMap((g) => g.sizes);
  const size = all.find((s) => s.id === sizeId);
  if (!size) return null;
  const missing = printPlatforms.filter((p) => PRINT_PLATFORMS.includes(p) && specs[p] && !size.printedBy.includes(p));
  if (!missing.length) return null;
  // A4 and A5 are listed once for each platform, as each gives the size in its own rounding: name the other entry.
  const twin = /\(A\d\)$/.test(size.label) ? all.find((s) => s.id !== size.id && s.label.endsWith(size.label.slice(size.label.lastIndexOf('('))) && missing.every((p) => s.printedBy.includes(p))) : undefined;
  return `${andList(missing.map((p) => specs[p]!.displayName))} does not print ${size.label} paperbacks.${twin ? ` Its ${size.label.slice(-3, -1)} is ${twin.label.replace(/ \(A\d\)$/, '')}, the other ${size.label.slice(-3, -1)} entry in the list.` : ''} Choose a size printed by both, or untick ${missing.length === 1 ? 'it' : 'them'}.`;
}
