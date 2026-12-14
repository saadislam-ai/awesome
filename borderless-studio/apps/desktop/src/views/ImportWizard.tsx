/**
 * Import a manuscript as a new book: choose a Word, PDF, Markdown, text, EPUB
 * or Scrivener file, look at what was found, and create the book. The
 * original file is only read. A long PDF is read page by page, with the page
 * shown on screen, and everything found is shown before the book is made.
 */
import { useEffect, useRef, useState } from 'react';
import { FileUp, Loader2 } from 'lucide-react';
import { IMPORT_EXTENSIONS, cleanTitle, fillNewBookFromImport, importFile, type ImportedBook, type PdfImportResult } from '@borderless/core';
import { useStore } from '../state/store';
import { Field, Modal, fmtNumber } from '../ui/kit';

const KIND_LABEL: Record<string, string> = { part: 'Part', chapter: 'Chapter', front: 'Front matter', back: 'Back matter' };

export function ImportWizard(props: { onClose: () => void }) {
  const host = useStore((s) => s.host);
  const library = useStore((s) => s.library);
  const publisher = useStore((s) => s.publisher);
  const refreshBooks = useStore((s) => s.refreshBooks);
  const openBook = useStore((s) => s.openBook);
  const toast = useStore((s) => s.toast);
  const [source, setSource] = useState('');
  const [found, setFound] = useState<ImportedBook | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [author, setAuthor] = useState(publisher?.defaultAuthor ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Pages of a PDF read so far, while it is read. */
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  // Closing the window stops a PDF that is still being read.
  const reading = useRef<AbortController | null>(null);
  useEffect(() => () => reading.current?.abort(), []);

  const choose = async () => {
    const file = await host.ui?.pickFile('Choose a manuscript: Word (.docx), PDF, Markdown, text, EPUB, or the .scrivx file inside a Scrivener project', [{ name: 'Manuscripts', extensions: IMPORT_EXTENSIONS }]);
    if (!file) return;
    setBusy(true);
    setError(null);
    setFound(null);
    setSource(file);
    setProgress(null);
    const control = new AbortController();
    reading.current = control;
    try {
      const book = await importFile(host, file, { onProgress: (done, total) => setProgress({ done, total }), signal: control.signal });
      if (control.signal.aborted) return;
      setFound(book);
      // "Title: Subtitle" is offered as two fields; both can be changed before the book is made.
      const cut = book.title.indexOf(': ');
      setTitle(cut > 0 ? book.title.slice(0, cut) : book.title);
      setSubtitle(cut > 0 ? book.title.slice(cut + 2) : '');
      if (book.author) setAuthor(book.author);
    } catch (e) {
      if (control.signal.aborted) return;
      setFound(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (reading.current === control) reading.current = null;
      setBusy(false);
      setProgress(null);
    }
  };

  const create = async () => {
    if (!library || !found) return;
    setBusy(true);
    try {
      const language = /^(en|bn)/i.test(found.language) ? found.language : publisher?.defaultLanguage ?? 'en-AU';
      const project = await library.createBook({ title: title.trim() || 'Imported book', subtitle: subtitle.trim(), author: author.trim(), genre: 'novel', language, imprint: publisher?.imprint });
      const summary = await fillNewBookFromImport(project, found);
      await refreshBooks();
      toast('ok', `Imported ${summary.chapters} chapter${summary.chapters === 1 ? '' : 's'} and ${fmtNumber(summary.words)} words${summary.images ? `, with ${summary.images} picture${summary.images === 1 ? '' : 's'}` : ''}.`);
      props.onClose();
      await openBook(project.dir);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const words = found ? found.items.reduce((n, i) => n + i.text.split(/\s+/).filter(Boolean).length, 0) : 0;
  const footnotes = found ? found.items.reduce((n, i) => n + (i.text.match(/^\[\^[^\]]+\]:/gm)?.length ?? 0), 0) : 0;
  const pdf = found && 'pdf' in found ? (found as PdfImportResult).pdf : null;
  const chapters = found ? found.items.filter((i) => i.kind === 'chapter').length : 0;
  const parts = found ? found.items.filter((i) => i.kind === 'part').length : 0;
  return (
    <Modal
      title="Import a manuscript" onClose={props.onClose} wide
      footer={<>
        <button className="btn" onClick={props.onClose}>Cancel</button>
        <button className="btn primary" disabled={!found || busy || found.items.length === 0} onClick={() => void create()}>{busy && found ? <Loader2 size={14} className="spin" /> : null} Create the book</button>
      </>}
    >
      <p className="dim" style={{ marginTop: 0 }}>
        Word files keep their chapters (from the "Heading 1" style or lines such as "Chapter Seven"), italics, footnotes, pictures, and tracked changes and comments, which arrive as suggestions. Your original file is not changed.
      </p>
      <p className="dim small">
        A PDF works too: the app rebuilds the chapters, paragraphs, italics and footnotes from the look of the pages, and tells you what to check. If the author has the Word file, use that instead: it is always more exact. A scanned PDF has no text to import.
      </p>
      <div className="row">
        <button className="btn" disabled={busy} onClick={() => void choose()}><FileUp size={15} /> Choose a file</button>
        {source && <span className="small dim selectable">{source}</span>}
        {busy && !found && !progress && <Loader2 size={15} className="spin" />}
      </div>
      {busy && progress && (
        <div className="row small" style={{ marginTop: 10 }} role="status">
          <Loader2 size={15} className="spin" />
          <span>{progress.done < progress.total ? `Reading page ${fmtNumber(progress.done)} of ${fmtNumber(progress.total)}` : 'Putting the chapters together'}</span>
          <div className="progress" style={{ width: 200 }}><div style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }} /></div>
        </div>
      )}
      {error && <div className="notice fail selectable" style={{ marginTop: 10 }}>{error}</div>}
      {found && (
        <>
          <div className="grid2" style={{ marginTop: 14 }}>
            <Field label="Title"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
            <Field label="Author"><input className="input" value={author} onChange={(e) => setAuthor(e.target.value)} /></Field>
          </div>
          <Field label="Subtitle (optional)"><input className="input" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} /></Field>
          <div className="row wrap small" style={{ marginTop: 12 }}>
            <span className="badge accent">{chapters} {chapters === 1 ? 'chapter' : 'chapters'}</span>
            {parts > 0 && <span className="badge">{parts} {parts === 1 ? 'part' : 'parts'}</span>}
            <span className="badge">{fmtNumber(words)} words</span>
            {footnotes > 0 && <span className="badge">{fmtNumber(footnotes)} {footnotes === 1 ? 'footnote' : 'footnotes'}</span>}
            {found.images.length > 0 && <span className="badge">{found.images.length} {found.images.length === 1 ? 'picture' : 'pictures'}</span>}
            {pdf && <span className="badge">from {fmtNumber(pdf.pages)} {pdf.pages === 1 ? 'page' : 'pages'} of PDF</span>}
          </div>
          {pdf ? (
            // A PDF brings many notes: the warning first, then what was found and what to check, as one list.
            <>
              <div className="notice small warn" style={{ marginTop: 8 }}>{found.notes[0]}</div>
              {found.notes.length > 1 && (
                <div className="notice small" style={{ marginTop: 8 }}>
                  <ul style={{ margin: 0, paddingLeft: 18 }}>{found.notes.slice(1).map((n, i) => <li key={i} style={{ marginTop: i ? 5 : 0 }}>{n}</li>)}</ul>
                </div>
              )}
            </>
          ) : found.notes.map((n, i) => <div key={i} className="notice small" style={{ marginTop: 8 }}>{n}</div>)}
          <div className="import-list">
            {found.items.map((item, i) => (
              <div key={i} className="row small" style={{ padding: '3px 0' }}>
                <span className="badge" style={{ minWidth: 86, justifyContent: 'center' }}>{KIND_LABEL[item.kind]}</span>
                <span className="grow">{cleanTitle(item.title) || item.title || 'Chapter without a title'}{item.excluded ? <span className="faint"> (kept for reference, not printed)</span> : null}</span>
                <span className="faint">{item.kind === 'part' ? '' : `${fmtNumber(item.text.split(/\s+/).filter(Boolean).length)} words`}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}
