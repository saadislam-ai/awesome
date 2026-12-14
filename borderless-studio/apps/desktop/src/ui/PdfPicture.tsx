/**
 * Choosing a picture that may be a PDF. Designers often deliver cover
 * artwork, and publishers their logo, as a PDF: a page of it is turned into a
 * PNG picture at 300 dots per inch of its printed size and used like any
 * other picture. When the PDF has more than one page, a dialog with a small
 * picture of each page asks which one.
 */
import { useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { basename, copyPdfIntoBook, extname, joinPath, pdfThumbnails, pictureFromPdf, slugify, type PdfPageSize, type PdfPictureUse, type PrintedSize } from '@borderless/core';
import { useStore } from '../state/store';
import { FileImage } from './FileImage';
import { describeFailure } from './errors';
import { Modal } from './kit';

/** File types a picture may be chosen from. */
export const PICTURE_TYPES = ['png', 'jpg', 'jpeg', 'pdf'];

interface Asking {
  projectDir: string;
  pdf: string;
  name: string;
  pages: PdfPageSize[];
  thumbs: string[] | null;
  problem?: string;
  resolve: (page: number | null) => void;
}

export interface PictureChoice {
  /** Title of the file dialog. */
  title: string;
  /** Folder inside the book folder for the copy, "cover/art" or "images". */
  folder: string;
  /** Put in front of the file name of the copy, for example "publisher-logo-". */
  prefix?: string;
  use: PdfPictureUse;
  /** The size the picture is printed at, for the resolution of a PDF page. */
  printed?: PrintedSize | null;
  /** What the picture becomes, for the message afterwards: "the front cover picture". */
  label: string;
}

/**
 * The picture chooser: `choose` asks for a PNG, JPEG or PDF file, copies it
 * into the book folder and resolves to the picture's path inside the book
 * folder (null when nothing was chosen or it failed, with a message).
 * `dialog` must be placed in the screen; it shows the page chooser.
 */
export function usePictureChooser(): { choose: (opts: PictureChoice) => Promise<string | null>; dialog: ReactNode; busy: boolean } {
  const project = useStore((s) => s.project)!;
  const host = useStore((s) => s.host);
  const toast = useStore((s) => s.toast);
  const toastError = useStore((s) => s.toastError);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);

  const askPage = (projectDir: string, pdf: string, name: string, pages: PdfPageSize[]): Promise<number | null> => new Promise((resolve) => {
    setAsking({ projectDir, pdf, name, pages, thumbs: null, resolve });
    void pdfThumbnails(host, { projectDir, pdf, pages: pages.length }).then(
      (r) => setAsking((a) => (a && a.pdf === pdf ? { ...a, thumbs: r.files, problem: r.problem } : a)),
      (e) => setAsking((a) => (a && a.pdf === pdf ? { ...a, thumbs: [], problem: describeFailure('The pages could not be drawn, but a page can still be chosen by its number.', e).text } : a)),
    );
  });
  const answer = (page: number | null) => {
    asking?.resolve(page);
    setAsking(null);
  };

  const choose = async (opts: PictureChoice): Promise<string | null> => {
    const file = await host.ui?.pickFile(opts.title, [{ name: 'Pictures and PDF files', extensions: PICTURE_TYPES }]);
    if (!file) return null;
    const ext = extname(file).toLowerCase().replace(/^\./, '');
    if (!PICTURE_TYPES.includes(ext)) {
      toast('fail', 'Choose a PNG or JPEG picture, or a PDF file.');
      return null;
    }
    setBusy(true);
    try {
      if (ext !== 'pdf') {
        // The picture is copied into the book folder, so the book stays complete when it is moved or backed up.
        const rel = `${opts.folder}/${opts.prefix ?? ''}${slugify(basename(file).replace(/\.[^.]+$/, ''), 40) || 'picture'}.${ext}`;
        await host.mkdirp(joinPath(project.dir, opts.folder));
        await host.copy(file, joinPath(project.dir, rel));
        return rel;
      }
      const { pdf, summary, existed } = await copyPdfIntoBook(host, project.dir, file, opts.folder, opts.prefix ?? '');
      if (!summary.ok) {
        toast('fail', summary.problem ?? 'The PDF could not be read.');
        return null;
      }
      // A copy that gives no picture (cancelled, locked) is not kept, unless a file of that name was there before.
      const discard = async () => {
        if (!existed) await host.remove(joinPath(project.dir, pdf)).catch(() => undefined);
      };
      let page = 1;
      if (summary.pages.length > 1) {
        setBusy(false);
        const chosen = await askPage(project.dir, pdf, basename(file), summary.pages);
        if (chosen === null) {
          await discard();
          return null;
        }
        page = chosen;
        setBusy(true);
      }
      const res = await pictureFromPdf(host, { projectDir: project.dir, pdf, page, use: opts.use, printed: opts.printed });
      if (!res.ok) {
        await discard();
        toast('fail', res.problem ?? 'The PDF page could not be turned into a picture.');
        return null;
      }
      const which = summary.pages.length > 1 ? `Page ${page} of ${basename(file)}` : basename(file);
      const sharp = res.printedDpi ? `, ${Math.round(res.printedDpi)} dots per inch where it is printed` : '';
      toast('ok', `${which} is now ${opts.label}: a picture of ${res.widthPx} x ${res.heightPx} pixels${sharp}.`);
      return res.picture;
    } catch (e) {
      toastError('The file could not be copied into the book folder.', e);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const dialog = asking ? (
    <Modal title="Which page is the picture?" wide onClose={() => answer(null)} footer={<button className="btn" onClick={() => answer(null)}>Cancel</button>}>
      <p className="small dim" style={{ marginTop: 0 }}>{asking.name} has {asking.pages.length} pages. Click the page to use.</p>
      {asking.problem && <div className="notice fail small">{asking.problem}</div>}
      {!asking.thumbs && !asking.problem && <div className="row small dim"><Loader2 size={14} className="spin" /> Drawing the pages...</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10, marginTop: 8 }}>
        {asking.pages.map((p, i) => (
          <button key={i} className="template" style={{ alignItems: 'center' }} onClick={() => answer(i + 1)} aria-label={`Page ${i + 1}`}>
            <div style={{ height: 150, display: 'grid', placeItems: 'center', width: '100%' }}>
              {asking.thumbs?.[i] && <FileImage path={asking.thumbs[i]} alt={`Page ${i + 1}`} style={{ maxHeight: 150, maxWidth: '100%', boxShadow: '0 1px 3px rgba(0,0,0,0.25)' }} />}
            </div>
            <b>Page {i + 1}</b>
            <span>{p.widthIn} x {p.heightIn} in</span>
          </button>
        ))}
      </div>
      {asking.pages.length > 40 && <p className="small dim">Only the first 40 pages are drawn; the others can still be chosen.</p>}
    </Modal>
  ) : null;

  return { choose, dialog, busy };
}
