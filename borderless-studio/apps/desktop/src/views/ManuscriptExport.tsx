/**
 * Export screen card for the manuscript for submission: the standard
 * manuscript format as a PDF in Courier Prime, with the author's contact
 * details on the first page. The contact lines and the paper size are
 * remembered on this computer, since they are the same for every book.
 */
import { useState, type ReactNode } from 'react';
import { Keyboard } from 'lucide-react';
import { exportManuscriptPdf, relativeToBook, retireOlderExports, type CriticView, type ManuscriptPaper } from '@borderless/core';
import { useStore } from '../state/store';
import type { ExportJob } from './exportRun';

const STORE_KEY = 'borderless.manuscript';

function remembered(): { contact?: string; paper?: ManuscriptPaper } {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as { contact?: string; paper?: ManuscriptPaper }) : {};
  } catch {
    return {};
  }
}

function remember(value: { contact: string; paper: ManuscriptPaper }): void {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(value));
  } catch {
    /* nothing is lost: the fields simply start empty next time */
  }
}

/**
 * The card with the contact details and the paper size. The row of the file
 * itself is drawn by the Export screen (`row`), so that its result is kept
 * with the others and is still there after a restart.
 */
export function ManuscriptCard(props: { criticView: CriticView; row: (job: ExportJob) => ReactNode }) {
  const project = useStore((s) => s.project)!;
  const author = project.book.contributors.find((c) => c.role === 'author')?.name ?? project.book.contributors[0]?.name ?? '';
  const [contact, setContact] = useState(() => remembered().contact ?? author);
  const [paper, setPaper] = useState<ManuscriptPaper>(() => remembered().paper ?? 'us-letter');

  const job: ExportJob = {
    key: 'manuscript/pdf', made: 'docx', label: 'Manuscript for submission',
    async build(ctx) {
      remember({ contact, paper });
      const formatId = (project.book.formats.find((f) => f.type === 'ebook') ?? project.book.formats[0]).id;
      const res = await exportManuscriptPdf(ctx, { formatId, criticView: props.criticView, contact: contact.split('\n'), paper });
      const moved = res.ok ? await retireOlderExports(ctx.host, [res.pdfPath]) : null;
      return {
        record: {
          file: res.ok ? relativeToBook(project, res.pdfPath) : '', ok: res.ok, reports: [],
          notes: res.ok ? undefined : res.warnings.filter((w) => w.severity === 'fail').map((w) => w.message),
          facts: { pages: res.pageCount, words: res.words },
        },
        moved: [moved && moved.files.length ? moved : undefined],
      };
    },
  };

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <div className="row"><Keyboard size={18} className="dim" /><h2 style={{ margin: 0 }}>Manuscript for agents and publishers</h2></div>
      <p className="dim small" style={{ margin: '6px 0 10px' }}>
        The standard manuscript format: Courier Prime at 12 pt, double spaced, one inch margins, each chapter on a new page and scene breaks
        marked with #. The first page has your contact details and the word count; every other page has your surname, the title and the page number.
      </p>
      <div className="row wrap small" style={{ gap: 14, alignItems: 'flex-start' }}>
        <label className="grow" style={{ minWidth: 280 }}>Contact details for the first page, one per line<br />
          <textarea className="textarea" rows={4} value={contact} placeholder={'Name\nStreet address\nTown, state and postcode\nEmail and phone'} onChange={(e) => setContact(e.target.value)} />
        </label>
        <label>Paper<br />
          <select className="select" value={paper} onChange={(e) => setPaper(e.target.value as ManuscriptPaper)}>
            <option value="us-letter">US Letter</option>
            <option value="a4">A4</option>
          </select>
        </label>
      </div>
      {props.row(job)}
    </div>
  );
}
