/**
 * The "Ready?" tab of the Publish screen: for each platform and format, what
 * is still left before the upload, made only from checks the app already
 * runs (the saved results of Export, the book checks, the listing checks and
 * the price plan). Kept apart from the screen so its rules can be tested.
 */
import {
  bookChecks, changedSince, checkListing, coverKindsFor, usablePlatforms,
  type Book, type ExportRecord, type IsbnRegister, type Listing, type ListingIssue, type PlatformId, type PlatformSpec, type PreflightReport,
  type ReachPlan, type SourceStamp,
} from '@borderless/core';
import { isSupplied, placeOf, type CheckPlace } from '../../ui/checkPlaces';

export interface ReadyItem {
  text: string;
  place: CheckPlace | null;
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
      const add = (text: string, place: CheckPlace | null) => {
        if (seen.has(text)) return;
        seen.add(text);
        items.push({ text, place });
      };
      // The files: built, up to date, and passed by their checks.
      const keys = recordKeys(format, platform, spec);
      const recs = keys.map((k) => records[k]);
      const missing = recs.filter((r) => !r || (!r.file && !r.failure && !r.skipped && !r.reports.some((p) => p.checks.some((c) => c.status === 'fail'))));
      if (missing.length) add(missing.length === keys.length ? 'The files are not built yet.' : 'Some of the files are not built yet.', EXPORT);
      for (const r of recs) {
        if (!r) continue;
        if (r.failure) add(`A file could not be made: ${r.failure.text}`, EXPORT);
        if (r.skipped) add(`A file was not built: ${r.skipped.replace(/^Not built[,.]?\s*/, '')}`, EXPORT);
      }
      if (recs.some((r) => r && r.file && !r.failure && !r.skipped && changedSince(r.stamp, stamp).length > 0)) add('The files are older than your last change. Build them again.', EXPORT);
      for (const r of recs) {
        for (const p of r?.reports ?? []) {
          if (p.platform !== platform) continue;
          const supplied = isSupplied(p);
          for (const c of p.checks) if (c.status === 'fail') add(checkLine(c), placeOf(c, p, { supplied }) ?? EXPORT);
        }
      }
      // The book itself: ISBN, title and author.
      const where: Pick<PreflightReport, 'kind' | 'formatId' | 'platform'> = { kind: format.type === 'ebook' ? 'ebook' : 'interior', formatId: format.id, platform };
      for (const c of bookChecks(spec, book, format, input.register)) {
        if (c.status === 'fail' && c.id !== 'language') add(checkLine(c), placeOf(c, where));
      }
      // The listing: what the store's form will refuse or what readers will miss.
      if (input.listing) {
        for (const issue of checkListing(input.listing, book, spec)) {
          if (issue.severity === 'fail' || issue.severity === 'warn') add(issue.message, listingPlace(issue));
        }
      }
      // The prices.
      const blocked = input.plan?.blocked.find((b) => b.formatId === format.id && b.platform === platform);
      if (blocked) add(blocked.text, blocked.reason === 'no-pages' ? PRICES : { label: 'Open Book, Formats', go: { view: 'book', tab: 'editions', field: `edition.${format.id}.platforms` } });
      else {
        const rows = (input.plan?.rows ?? []).filter((r) => r.formatId === format.id && r.platform === platform);
        for (const problem of new Set(rows.flatMap((r) => r.problems.map((p) => `${r.marketLabel}: ${p}`)))) add(problem, PRICES);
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
