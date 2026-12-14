/**
 * PDFs of the publisher's own: a finished interior (typeset in Word or
 * InDesign) or a finished cover from a designer, used for a print edition
 * instead of the files the app makes.
 *
 * The app reads these files, checks them against the printer's rules and
 * copies them into the exports folder. It never changes what is printed on a
 * page and never converts colours. Three things a printer asks for that touch
 * no page content may be done to the copy: blank pages added at the end (an
 * even page count, a blank last page), links, comments and bookmarks
 * removed, and, when the publisher asks for it, the pages put in reverse
 * order for a book read from right to left (IngramSpark). The file in the
 * book folder itself is never changed.
 */
import { PDFArray, PDFDocument, PDFName } from 'pdf-lib';
import { appendBlankPages, setPdfVersion } from './finalize';

/** Folder inside the book folder that holds the PDFs of the publisher's own. */
export const OWN_PDF_DIR = 'own-pdfs';

export interface PdfPageSize {
  /** Visible size of the page (its crop box), inches. */
  widthIn: number;
  heightIn: number;
}

export interface PdfFileSummary {
  ok: boolean;
  /** The file is encrypted: it has a password, or security settings that limit what may be done with it. */
  locked: boolean;
  pages: PdfPageSize[];
  /** What is wrong and what to do, when the file cannot be used. */
  problem?: string;
}

export const PDF_UNREADABLE = 'This file could not be read as a PDF. Open it on your computer to check that it is complete, or ask for the file again.';
export const PDF_LOCKED = 'This PDF is locked with a password or security settings. Printers do not accept locked files, and the app cannot check them. Ask for a copy without security (in Adobe Acrobat: File, Properties, Security, No Security) and choose that copy.';
export const PDF_PASSWORD = 'This PDF is protected with a password, so the app cannot open it. Ask for a copy without a password (in Adobe Acrobat: File, Properties, Security, No Security) and choose that copy.';
export const PDF_EMPTY = 'This PDF has no pages. Ask for the file again.';

const round3 = (v: number): number => Math.round(v * 1000) / 1000;

/**
 * Page count and page sizes of a PDF. A file that cannot be parsed, or has no
 * pages, comes back with a problem. A locked file comes back with its pages
 * (the sizes can be read without the password) and `locked` set; whether it
 * can be used depends on what it is for.
 */
export async function readPdfPages(bytes: Uint8Array): Promise<PdfFileSummary> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
  } catch {
    return { ok: false, locked: false, pages: [], problem: PDF_UNREADABLE };
  }
  const pages = doc.getPages().map((p) => {
    const box = p.getCropBox();
    return { widthIn: round3(box.width / 72), heightIn: round3(box.height / 72) };
  });
  if (pages.length === 0) return { ok: false, locked: doc.isEncrypted, pages, problem: PDF_EMPTY };
  return { ok: true, locked: doc.isEncrypted, pages };
}

/**
 * Blank pages to add at the end so that the page count suits the printer: a
 * multiple of the printer's page multiple (an even number), and a blank last
 * page where the printer needs one (IngramSpark).
 */
export function blankPagesNeeded(pages: number, lastPageBlank: boolean, rules: { pageMultiple: number; lastPageBlank: boolean }): number {
  if (pages <= 0) return 0;
  let add = rules.lastPageBlank && !lastPageBlank ? 1 : 0;
  const multiple = Math.max(1, rules.pageMultiple);
  while ((pages + add) % multiple !== 0) add++;
  return add;
}

export interface OwnPdfChanges {
  blankPagesAdded: number;
  /** Link, comment and form annotations removed. */
  linksRemoved: number;
  bookmarksRemoved: boolean;
  /** The pages were put in reverse order (the last page of the book first). Set only when they were. */
  reversed?: boolean;
}

/** The changes in plain words, for the preflight report and the screen. Empty when the copy is unchanged. */
export function describeOwnPdfChanges(c: OwnPdfChanges, printer: string): string[] {
  const out: string[] = [];
  if (c.blankPagesAdded) out.push(`${c.blankPagesAdded === 1 ? 'A blank page was' : `${c.blankPagesAdded} blank pages were`} added at the end${c.reversed ? ' of the book' : ''}, as ${printer} needs.`);
  if (c.reversed) out.push(`The pages were put in reverse order, as ${printer} asks for a book read from right to left: the last page of the book is the first page of the file. Nothing on the pages was changed.`);
  if (c.linksRemoved || c.bookmarksRemoved) {
    const links = c.linksRemoved === 1 ? '1 link or comment' : `${c.linksRemoved} links or comments`;
    const what = [c.linksRemoved ? links : '', c.bookmarksRemoved ? 'the bookmarks' : ''].filter(Boolean).join(' and ');
    const single = c.linksRemoved === 1 && !c.bookmarksRemoved;
    out.push(`${what.charAt(0).toUpperCase() + what.slice(1)} ${single ? 'was' : 'were'} removed, as ${printer} asks.`);
  }
  return out;
}

/**
 * The copy of an interior PDF of the publisher's own for one printer: the
 * same bytes when nothing is needed, otherwise the file with blank pages
 * added at the end and links, comments and bookmarks removed. Page content
 * is not touched, and the file keeps its PDF version (so a PDF/X file stays
 * the PDF version its standard requires).
 */
export async function prepareOwnPrintPdf(
  bytes: Uint8Array,
  opts: { addBlankPages: number; removeLinks: boolean; reverse?: boolean; rightToLeft?: boolean },
): Promise<{ bytes: Uint8Array; changes: OwnPdfChanges }> {
  const changes: OwnPdfChanges = { blankPagesAdded: 0, linksRemoved: 0, bookmarksRemoved: false };
  if (opts.addBlankPages <= 0 && !opts.removeLinks && !opts.reverse) return { bytes, changes };
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  if (opts.removeLinks) {
    for (const page of doc.getPages()) {
      const annots = page.node.lookup(PDFName.of('Annots'));
      const count = annots instanceof PDFArray ? annots.size() : 0;
      if (count > 0) {
        page.node.delete(PDFName.of('Annots'));
        changes.linksRemoved += count;
      }
    }
    if (doc.catalog.has(PDFName.of('Outlines'))) {
      doc.catalog.delete(PDFName.of('Outlines'));
      // A file that opens with the bookmarks panel would open with an empty one.
      doc.catalog.delete(PDFName.of('PageMode'));
      changes.bookmarksRemoved = true;
    }
  }
  // A file in reverse page order needs an even page count, so a blank page is added at the end of the book first.
  const add = Math.max(0, opts.addBlankPages) + (opts.reverse && (doc.getPageCount() + Math.max(0, opts.addBlankPages)) % 2 === 1 ? 1 : 0);
  if (add > 0) {
    appendBlankPages(doc, add, { rightToLeft: opts.rightToLeft });
    changes.blankPagesAdded = add;
  }
  if (opts.reverse && doc.getPageCount() > 1) {
    // The same page objects in the opposite order: their content is not touched.
    const pages = doc.getPages();
    for (let i = pages.length - 1; i >= 0; i--) doc.removePage(i);
    for (let i = pages.length - 1; i >= 0; i--) doc.addPage(pages[i]);
    changes.reversed = true;
  }
  if (!changes.blankPagesAdded && !changes.linksRemoved && !changes.bookmarksRemoved && !changes.reversed) return { bytes, changes };
  const out = await doc.save({ useObjectStreams: false, updateFieldAppearances: false, addDefaultPage: false });
  const version = /%PDF-(\d)\.(\d)/.exec(String.fromCharCode(...bytes.subarray(0, 12)));
  if (version) setPdfVersion(out, Number(version[1]), Number(version[2]));
  return { bytes: out, changes };
}
