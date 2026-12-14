/**
 * The "Ready?" tab of the Publish screen: for each platform and format, what
 * is still left before the upload, made only from checks the app already
 * runs (the saved results of Export, the book checks, the listing checks and
 * the price plan). Kept apart from the screen so its rules can be tested.
 */
import {
  bookChecks, changedSince, checkListing, coverKindsFor, usablePlatforms, validateIsbn,
  type Book, type ExportRecord, type IsbnRegister, type Listing, type ListingIssue, type PlatformId, type PlatformSpec, type PreflightReport,
  type ReachPlan, type SourceStamp,
} from '@borderless/core';
import { isSupplied, placeOf, type CheckPlace } from '../../ui/checkPlaces';

/** What a thing left is about: the files, a check of a file, the book details, the listing or the prices. */
export type ReadyKind = 'files' | 'check' | 'book' | 'listing' | 'prices';

export interface ReadyItem {
  text: string;
  place: CheckPlace | null;
  kind: ReadyKind;
}

export interface ReadyBlock {
  key: string;
  /** "Amazon KDP paperback" */
  title: string;
  items: ReadyItem[];
  /** When the files of this block were last built (the latest of them), when all are built. */
  builtAt: string | null;
}

export interface ReadinessInput {
  book: Book;
  platforms: Partial<Record<PlatformId, PlatformSpec>>;
  register: IsbnRegister | null;
  listing: Listing | null;
  plan: ReachPlan | null;
  records: Record<string, ExportRecord>;
  stamp: SourceStamp | null;
}

const EXPORT: CheckPlace = { label: 'Open Export', go: { view: 'export' } };

/** One check as a line: its detail alone when that already names the check ("No ISBN. ..."), else "Title: detail". */
export function checkLine(c: { title: string; detail: string }): string {
  const detail = c.detail.trim();
  if (!detail) return c.title;
  return detail.toLowerCase().includes(c.title.toLowerCase()) ? detail : `${c.title}: ${detail}`;
}
const PRICES: CheckPlace = { label: 'Open Publish, Prices', go: { view: 'publish', tab: 'prices' } };

const LISTING_FIELD: Record<ListingIssue['field'], string> = {
  title: 'book.title', description: 'listing.description', keywords: 'listing.keywords', categories: 'listing.bisac', audience: 'listing.audience', general: 'listing.description',
};

function listingPlace(issue: ListingIssue): CheckPlace {
  if (issue.field === 'title') return { label: 'Open Book, Details', go: { view: 'book', tab: 'details', field: 'book.title' } };
  const field = issue.field === 'categories' && /KDP|categories\.$/.test(issue.message) && !/BISAC/.test(issue.message) ? 'listing.kdpCategories' : LISTING_FIELD[issue.field];
  return { label: 'Open Publish, Listing', go: { view: 'publish', tab: 'listing', field } };
}

/** The keys of the export results that make up one platform's files of one format. */
export function recordKeys(format: Book['formats'][number], platform: PlatformId, spec: PlatformSpec): string[] {
  if (format.type === 'ebook') return [`ebook:${format.id}`];
  return [`interior:${format.id}:${platform}`, ...coverKindsFor(spec, format).map((kind) => `cover:${format.id}:${platform}:${kind}`)];
}

export function readiness(input: ReadinessInput): ReadyBlock[] {
  const { book, platforms, records, stamp } = input;
  const blocks: ReadyBlock[] = [];
  for (const format of book.formats) {
    if (!format.enabled) continue;
    for (const platform of usablePlatforms(book, format, platforms)) {
      const spec = platforms[platform]!;
      if (format.type !== 'ebook' && !spec.print?.formats[format.type]) continue;
      if (format.type === 'ebook' && !spec.ebook) continue;
      const items: ReadyItem[] = [];
      const seen = new Set<string>();
      const add = (text: string, place: CheckPlace | null, kind: ReadyKind) => {
        if (seen.has(text)) return;
        seen.add(text);
        items.push({ text, place, kind });
      };
      // The files: built, up to date, and passed by their checks.
      const keys = recordKeys(format, platform, spec);
      const recs = keys.map((k) => records[k]);
      const missing = recs.filter((r) => !r || (!r.file && !r.failure && !r.skipped && !r.reports.some((p) => p.checks.some((c) => c.status === 'fail'))));
      if (missing.length) add(missing.length === keys.length ? 'The files are not built yet.' : 'Some of the files are not built yet.', EXPORT, 'files');
      for (const r of recs) {
        if (!r) continue;
        if (r.failure) add(`A file could not be made: ${r.failure.text}`, EXPORT, 'files');
        if (r.skipped) add(`A file was not built: ${r.skipped.replace(/^Not built[,.]?\s*/, '')}`, EXPORT, 'files');
      }
      if (recs.some((r) => r && r.file && !r.failure && !r.skipped && changedSince(r.stamp, stamp).length > 0)) add('The files are older than your last change. Build them again.', EXPORT, 'files');
      for (const r of recs) {
        for (const p of r?.reports ?? []) {
          if (p.platform !== platform) continue;
          const supplied = isSupplied(p);
          for (const c of p.checks) if (c.status === 'fail') add(checkLine(c), placeOf(c, p, { supplied }) ?? EXPORT, 'check');
        }
      }
      // The book itself: ISBN, title and author.
      const where: Pick<PreflightReport, 'kind' | 'formatId' | 'platform'> = { kind: format.type === 'ebook' ? 'ebook' : 'interior', formatId: format.id, platform };
      for (const c of bookChecks(spec, book, format, input.register)) {
        if (c.status === 'fail' && c.id !== 'language') add(checkLine(c), placeOf(c, where), 'book');
      }
      // The listing: what the store's form will refuse or what readers will miss.
      if (input.listing) {
        for (const issue of checkListing(input.listing, book, spec)) {
          if (issue.severity === 'fail' || issue.severity === 'warn') add(issue.message, listingPlace(issue), 'listing');
        }
      }
      // The prices.
      const blocked = input.plan?.blocked.find((b) => b.formatId === format.id && b.platform === platform);
      if (blocked) add(blocked.text, blocked.reason === 'no-pages' ? PRICES : { label: 'Open Book, Formats', go: { view: 'book', tab: 'editions', field: `edition.${format.id}.platforms` } }, 'prices');
      else {
        const rows = (input.plan?.rows ?? []).filter((r) => r.formatId === format.id && r.platform === platform);
        for (const problem of new Set(rows.flatMap((r) => r.problems.map((p) => `${r.marketLabel}: ${p}`)))) add(problem, PRICES, 'prices');
      }
      const built = recs.every((r) => r && r.file) ? recs.map((r) => r!.builtAt).sort().pop() ?? null : null;
      blocks.push({ key: `${format.id}|${platform}`, title: `${spec.displayName} ${(format.label || format.type).toLowerCase()}`, items, builtAt: built });
    }
  }
  return blocks;
}

/** "Ready to upload. Files built today at 10:42." */
export function readyLine(block: ReadyBlock, now: Date = new Date()): string {
  if (block.items.length) return `${block.items.length} ${block.items.length === 1 ? 'thing' : 'things'} left.`;
  if (!block.builtAt) return 'Ready to upload.';
  const at = new Date(block.builtAt);
  const time = at.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });
  const sameDay = at.toDateString() === now.toDateString();
  const day = sameDay ? 'today' : `on ${at.toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' })}`;
  return `Ready to upload. Files built ${day} at ${time}.`;
}

/* ------------------------------------------------------------------ */
/* Checklist steps the app checks itself                               */
/* ------------------------------------------------------------------ */

/** A step of the publishing checklist that the app ticks by itself, from the same checks as Ready?. */
export interface AppStep {
  id: string;
  title: string;
  done: boolean;
  /** When it is not done: the first thing still wrong. */
  detail: string;
  /** Where it is put right. */
  place: CheckPlace | null;
}

const FORMATS: CheckPlace = { label: 'Open Book, Formats', go: { view: 'book', tab: 'editions' } };
const DESCRIPTION: CheckPlace = { label: 'Open Publish, Listing', go: { view: 'publish', tab: 'listing', field: 'listing.description' } };

/**
 * The steps the app can confirm: the files are built, up to date and pass
 * their checks; every price can be worked out; the description is written.
 * A step is done only when the app is sure of it.
 */
export function appSteps(blocks: ReadyBlock[], listing: Listing | null, plan: ReachPlan | null): AppStep[] {
  const items = blocks.flatMap((b) => b.items);
  const none = blocks.length === 0;
  const file = items.find((i) => i.kind === 'files' || i.kind === 'check');
  const price = items.find((i) => i.kind === 'prices');
  const described = Boolean(listing?.description.trim());
  const noFormat = 'No format is set up for a platform yet.';
  return [
    {
      id: 'app-files', title: 'Build the files and put right what their checks find',
      done: !none && !file, detail: none ? noFormat : file?.text ?? '', place: none ? FORMATS : file?.place ?? EXPORT,
    },
    {
      id: 'app-prices', title: 'Work out a price for every marketplace',
      done: !none && plan !== null && !price,
      detail: none ? noFormat : plan === null ? 'The prices could not be worked out.' : price?.text ?? '',
      place: none ? FORMATS : price?.place ?? PRICES,
    },
    {
      id: 'app-description', title: 'Write the description the shops show',
      done: described, detail: described ? '' : 'The description is empty.', place: DESCRIPTION,
    },
  ];
}

/**
 * True when every format that goes to a platform has a valid ISBN, and no two
 * share one: the checklist step "Assign a separate ISBN to this format" is
 * then done. An ebook without an ISBN (KDP does not need one) leaves the
 * step to be ticked by hand.
 */
export function isbnsAssigned(book: Book, blocks: ReadyBlock[]): boolean {
  const used = new Set(blocks.map((b) => b.key.slice(0, b.key.lastIndexOf('|'))));
  const formats = book.formats.filter((f) => f.enabled && used.has(f.id));
  if (!formats.length) return false;
  const numbers: string[] = [];
  for (const f of formats) {
    const v = validateIsbn(f.isbn ?? '');
    if (!v.valid || !v.isbn13) return false;
    numbers.push(v.isbn13);
  }
  return new Set(numbers).size === numbers.length;
}
