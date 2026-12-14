/**
 * Export screen card for the manuscript for submission: the standard
 * manuscript format as a PDF in Courier Prime, with the author's contact
 * details on the first page. The contact lines and the paper size are
 * remembered on this computer, since they are the same for every book.
 */
import { useState } from 'react';
import { FileText, Keyboard, Loader2, Play } from 'lucide-react';
import { exportManuscriptPdf, type CriticView, type ManuscriptPaper, type ManuscriptPdfExport } from '@borderless/core';
import { useStore } from '../state/store';
import { FailNotice, fmtNumber } from '../ui/kit';
import { describeFailure } from '../ui/errors';
import { saveBookNow } from '../ui/useBook';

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

export function ManuscriptCard(props: { criticView: CriticView }) {
  const project = useStore((s) => s.project)!;
  const host = useStore((s) => s.host);
  const buildContext = useStore((s) => s.buildContext);
  const author = project.book.contributors.find((c) => c.role === 'author')?.name ?? project.book.contributors[0]?.name ?? '';
  const [contact, setContact] = useState(() => remembered().contact ?? author);
  const [paper, setPaper] = useState<ManuscriptPaper>(() => remembered().paper ?? 'us-letter');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; details: string } | null>(null);
  const [result, setResult] = useState<ManuscriptPdfExport | null>(null);

  const build = async () => {
    setBusy(true);
    setError(null);
    remember({ contact, paper });
    try {
      saveBookNow();
      const ctx = await buildContext();
      const formatId = (project.book.formats.find((f) => f.type === 'ebook') ?? project.book.formats[0]).id;
      const res = await exportManuscriptPdf(ctx, { formatId, criticView: props.criticView, contact: contact.split('\n'), paper });
      setResult(res);
      if (!res.ok) setError(describeFailure('The manuscript was not made.', res.warnings.map((w) => w.message).join(' ')));
    } catch (e) {
      setError(describeFailure('The manuscript was not made.', e));
    } finally {
      setBusy(false);
    }
  };
  const path = result?.ok ? result.pdfPath : '';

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
      <div className="target-block" style={{ marginTop: 10 }}>
        <div className="target">
          <div className="row" style={{ gap: 8 }}><FileText size={15} className="dim" /><div><b>Manuscript for submission (typewriter style)</b> <span className="dim">as a PDF</span></div></div>
          <div className="row">
            {path && (
              <>
                <button className="btn small" onClick={() => void host.ui?.openPath(path)}>Open</button>
                <button className="btn small" onClick={() => void host.ui?.revealPath(path)}>Show in folder</button>
              </>
            )}
            <button className="btn small primary" disabled={busy} onClick={() => void build()}>
              {busy ? <Loader2 size={13} className="spin" /> : <Play size={13} />} {path ? 'Rebuild' : 'Build'}
            </button>
          </div>
        </div>
        <FailNotice failure={error} style={{ marginTop: 8 }} />
        {result?.ok && <div className="small dim" style={{ marginTop: 6 }}>{fmtNumber(result.pageCount)} pages, about {fmtNumber(result.words)} words</div>}
        {path && <div className="small faint selectable" style={{ marginTop: 4 }}>{path}</div>}
      </div>
    </div>
  );
}
