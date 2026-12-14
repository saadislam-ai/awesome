/**
 * The "Before you upload" card of the Export screen, worked out from the
 * saved results of each file (core build/results.ts). Kept apart from the
 * screen so that its rules can be tested.
 */
import { changedSince, type Check, type ExportRecord, type PreflightReport, type SourceStamp } from '@borderless/core';
import { isSupplied, placeOf } from '../ui/checkPlaces';
import type { ExportJob } from './exportRun';

/** Changed parts of the book since a file was built (empty: up to date, or not known). */
export function staleParts(r: ExportRecord | undefined, now: SourceStamp | null): string[] {
  return r && r.file && !r.failure && !r.skipped ? changedSince(r.stamp, now) : [];
}

/** Why a cover is not built after its inside pages, or null to build it. */
export function coverSkip(interior: ExportRecord): string | null {
  if (interior.failure) return 'Not built, because the inside pages could not be made. Build the inside pages again first; the message is on their row.';
  // No file of the inside pages was made because their checks failed (a picture missing, typesetting stopped): not a page count.
  if (!interior.file) return 'Not built, because no file of the inside pages was made. Put right what their checks show, then build them again.';
  const pages = Number(interior.facts?.pages ?? 0);
  const countFails = interior.reports.some((p) => p.checks.some((c) => (c.id === 'page-count' || c.id === 'build-page-count') && c.status === 'fail'));
  if (pages <= 0 || countFails) return 'Not built. Fix the page count of the inside pages first.';
  return null;
}

export interface UploadFile {
  key: string;
  /** As the row names it: "Amazon KDP: inside pages (interior)". */
  name: string;
  job: ExportJob;
}

export interface Todo {
  id: string;
  title: string;
  detail: string;
  fix?: string;
  files: string[];
  check?: Check;
  report?: PreflightReport;
  supplied?: boolean;
  /** Jobs to run from the item's own button. */
  jobs?: ExportJob[];
  jobsLabel?: string;
}

/** The size of picture a check asks for ("at least 2,093 x 3,155 pixels"), in pixels, or 0. */
export function pictureAskedFor(c: Check): number {
  const m = /at least ([\d,]+) x ([\d,]+) pixels/.exec(c.fix ?? '');
  return m ? Number(m[1].replace(/,/g, '')) * Number(m[2].replace(/,/g, '')) : 0;
}

/**
 * What is left to do before the files are uploaded, for the card at the top
 * of the Export screen: files not built or out of date, files that could not
 * be made, and each problem once, with the files it touches.
 */
export function collectTodos(files: UploadFile[], records: Record<string, ExportRecord>, stamp: SourceStamp | null): { must: Todo[]; optional: Todo[]; built: number } {
  const must: Todo[] = [];
  const optional = new Map<string, Todo>();
  const merged = new Map<string, Todo>();
  // A file refused by its checks is not "not built": its checks say why.
  const refused = (r: ExportRecord): boolean => r.reports.some((p) => p.checks.some((c) => c.status === 'fail'));
  const notBuilt = files.filter((f) => !records[f.key] || (!records[f.key].file && !records[f.key].failure && !records[f.key].skipped && !refused(records[f.key])));
  if (notBuilt.length) {
    must.push({ id: 'not-built', title: notBuilt.length === 1 ? 'Not built yet' : `${notBuilt.length} files are not built yet`, detail: '', files: notBuilt.map((f) => f.name), jobs: notBuilt.map((f) => f.job), jobsLabel: notBuilt.length === 1 ? 'Build it' : 'Build them' });
  }
  const stale = files.filter((f) => staleParts(records[f.key], stamp).length > 0);
  if (stale.length) {
    must.push({ id: 'stale', title: 'The book has changed since these files were built', detail: 'Build them again, so that you upload what the book is now.', files: stale.map((f) => f.name), jobs: stale.map((f) => f.job), jobsLabel: 'Build them again' });
  }
  for (const f of files) {
    const r = records[f.key];
    if (!r) continue;
    if (r.failure) must.push({ id: `failure:${f.key}`, title: 'Could not be made', detail: r.failure.text, files: [f.name], jobs: [f.job], jobsLabel: 'Try again' });
    if (r.skipped) {
      // "Not built, because ..." under the title "Not built": the reason as a sentence of its own, once for all the files it holds back.
      const why = r.skipped.replace(/^Not built[,.]?\s*/, '');
      const detail = why.charAt(0).toUpperCase() + why.slice(1);
      const same = must.find((t) => t.id.startsWith('skipped:') && t.detail === detail);
      if (same) same.files.push(f.name);
      else must.push({ id: `skipped:${f.key}`, title: 'Not built', detail, files: [f.name] });
    }
    for (const p of r.reports) {
      const supplied = isSupplied(p);
      for (const c of p.checks) {
        if (c.status !== 'fail' && c.status !== 'warn') continue;
        // A mistyped ISBN is one problem, whether the inside pages or the cover (whose barcode it stops) report it.
        // The same words about two formats are two things to do when each has its own place to put it right.
        const place = placeOf(c, p, { supplied });
        // One cover picture that is too small for two platforms is one thing to do: the larger size asked for covers both.
        const samePicture = c.id === 'build-ebook-cover-small' || (c.id === 'cover' && pictureAskedFor(c) > 0) || (c.id === 'picture-dpi' && p.kind === 'cover');
        // Too few or too many pages to print is one problem, whether the inside pages or a cover built on the Cover screen say so.
        const pageCount = c.status === 'fail' && (c.id === 'page-count' || c.id === 'build-page-count' || c.id === 'inside-page-count');
        const id = (c.id === 'isbn' && c.status === 'fail' && !/^No ISBN/.test(c.detail)) || c.id === 'build-barcode-isbn' ? `isbn-typo|${p.formatId}`
          : pageCount ? `page-count|${p.formatId}|${p.platform}`
          : samePicture ? `${c.id}|${p.kind}|${p.formatId}`
          : `${c.id}|${c.title}|${c.detail}|${place?.go?.field ?? place?.doc ?? place?.action ?? ''}`;
        const target = c.status === 'fail' ? merged : optional;
        const t = target.get(id);
        if (t) {
          if (!t.files.includes(f.name)) t.files.push(f.name);
          if (samePicture && t.check && pictureAskedFor(c) > pictureAskedFor(t.check)) Object.assign(t, { title: c.title, detail: c.detail, fix: c.fix, check: c, report: p });
        } else {
          target.set(id, { id, title: c.title, detail: c.detail, fix: c.fix, files: [f.name], check: c, report: p, supplied });
        }
      }
    }
  }
  must.push(...merged.values());
  const built = files.filter((f) => records[f.key]?.file).length;
  return { must, optional: [...optional.values()], built };
}
