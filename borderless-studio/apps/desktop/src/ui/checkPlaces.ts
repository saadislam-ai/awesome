/**
 * Where to put a check right: the screen, tab and field a "What to do" sends
 * the publisher to, as a button. Field names are those of ui/kit.tsx Field
 * (name) or data-field, found by FieldFocuser.
 */
import type { Check, PreflightReport } from '@borderless/core';
import type { GoTarget } from '../state/store';

export interface CheckPlace {
  /** The words on the button, naming the place as the screens name it. */
  label: string;
  /** A field to open. */
  go?: GoTarget;
  /** A page of the manuscript to open. */
  doc?: string;
  /** Something the Export screen does itself. */
  action?: 'reverse-own';
}

type ReportWhere = Pick<PreflightReport, 'kind' | 'formatId' | 'platform'>;

/** Whether the report is about a PDF of the publisher's own (design settings do not change it). */
export function isSupplied(report: PreflightReport): boolean {
  return report.checks.some((c) => c.id === 'own-file');
}

const formats = (formatId: string, field: string): CheckPlace => ({ label: 'Open Book, Formats', go: { view: 'book', tab: 'editions', field: `edition.${formatId}.${field}` } });
const design = (field: string): CheckPlace => ({ label: 'Open Book, Interior design', go: { view: 'book', tab: 'design', field: `design.${field}` } });
const details = (field: string): CheckPlace => ({ label: 'Open Book, Details', go: { view: 'book', tab: 'details', field: `book.${field}` } });
const cover = (field: string): CheckPlace => ({ label: 'Open Cover', go: { view: 'cover', field: `cover.${field}` } });
const isbns = (formatId: string): CheckPlace => ({ label: 'Open Publish, ISBNs', go: { view: 'publish', tab: 'isbn', field: `publish.isbn.${formatId}` } });

/**
 * The place to put a check right, or null when there is none to open (the
 * check is passed, or the fix is to build again or to ask the designer).
 * `supplied`: the file is the publisher's own PDF, so design settings do not
 * change it.
 */
export function placeOf(c: Check, where: ReportWhere, opts: { supplied?: boolean } = {}): CheckPlace | null {
  if (c.status === 'pass') return null;
  if (c.nodeId) return { label: 'Show in manuscript', doc: c.nodeId };
  const id = c.id;
  const f = where.formatId;
  const supplied = Boolean(opts.supplied);
  const ownSource = (): CheckPlace => (where.kind === 'cover' ? cover('frontPicture') : formats(f, 'interior'));
  switch (id) {
    case 'isbn':
      return /^No ISBN/.test(c.detail) ? (c.status === 'info' ? null : isbns(f)) : { label: 'Open Book, Formats', go: { view: 'book', tab: 'editions', field: `edition.${f}.isbn` } };
    case 'isbn-reuse':
    case 'build-no-isbn':
      return isbns(f);
    case 'barcode':
      if (supplied) return null;
      return /ISBN for this format under Publish, ISBNs/.test(c.fix ?? '') ? isbns(f) : cover('barcode');
    case 'build-barcode':
      // Made while building: the format has no ISBN yet.
      return isbns(f);
    case 'build-barcode-isbn':
      // The ISBN has a typing mistake, so the cover is not made.
      return formats(f, 'isbn');
    case 'build-barcode-size':
    case 'build-barcode-addon':
      return cover('barcode');
    case 'build-spine-width':
      return formats(f, 'spineWidth');
    case 'language':
    case 'right-to-left':
      return formats(f, 'platforms');
    case 'right-to-left-ink':
      return formats(f, 'ink');
    case 'title':
      return details('title');
    case 'running-head':
      return details('runningTitle');
    case 'author':
      return details('author');
    case 'build-logo-missing':
    case 'build-logo-type':
    case 'build-logo-size':
      return details('logo');
    case 'margin-inside':
    case 'margin-outer':
    case 'text-edge':
    case 'build-gutter':
      return supplied ? null : design('margins');
    case 'font-size':
      return supplied ? null : design('fontSize');
    case 'picture-colour':
      return supplied ? null : design('greyscale');
    case 'page-size':
    case 'trim-box':
      return supplied ? formats(f, 'interior') : where.kind === 'interior' ? formats(f, 'trim') : null;
    case 'build-trim-unavailable':
    case 'inside-page-count':
      return formats(f, 'trim');
    case 'bleed':
      return /Pictures run to the page edge/.test(c.fix ?? '') ? formats(f, 'bleed') : null;
    case 'cover-spine':
      return /spine width/.test(c.fix ?? '') ? formats(f, 'spineWidth') : null;
    case 'cover':
    case 'build-no-cover':
    case 'build-ebook-cover-wrap':
    case 'build-ebook-cover-small':
      return cover('frontPicture');
    case 'build-cover-contrast':
    case 'build-cover-contrast-back':
      return cover('colours');
    case 'build-cover-art-missing':
    case 'build-cover-art-type':
      return cover('frontPicture');
    case 'picture-dpi':
      return where.kind === 'cover' && !supplied ? cover('frontPicture') : null;
    case 'epubcheck':
      // Settings, Tools helps only when the checker could not run because Java was not found. The problems it finds
      // are listed on the ebook's card on Export, each with its place in the manuscript.
      return /\bJava\b/.test(c.detail) ? { label: 'Open Settings, Tools', go: { view: 'settings', field: 'settings.tools' } } : null;
    case 'build-own-page-order':
      return { label: 'Put the pages in reverse order', action: 'reverse-own' };
    case 'build-own-missing':
    case 'build-own-unreadable':
    case 'own-file':
      return ownSource();
    case 'lp-size':
      return formats(f, 'fontSize');
    case 'lp-leading':
      return formats(f, 'lineHeight');
    case 'lp-typeface':
      return design('bodyFont');
    case 'lp-typed':
      return design('typedFont');
    case 'lp-align':
      return design('justify');
    case 'lp-hyphens':
      return design('hyphenate');
    case 'lp-cover':
      return formats(f, 'coverFinish');
    default:
      return null;
  }
}
