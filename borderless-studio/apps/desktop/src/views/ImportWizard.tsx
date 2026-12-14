/**
 * Bring in a manuscript: choose a Word, PDF, Markdown, text, EPUB or
 * Scrivener file, look at what was found, and make a new book from it, set up
 * like the New book dialog (kind of book, platforms, page size). The same
 * window adds the chapters of a file to the open book (Write, "Add to
 * manuscript", "Add chapters from a file..."). The original file is only
 * read. A long PDF is read page by page, with the page shown on screen, and
 * everything found is shown before anything is made.
 */
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FileUp, Loader2 } from 'lucide-react';
import {
  IMPORT_EXTENSIONS, PdfOpenError, SHORT_IMPORT_ITEM_WORDS, addChaptersToBook, applyImportChoices, cleanTitle, fillNewBookFromImport, importFile, languageChoices,
  type ImportChoice, type ImportedBook, type PdfImportResult, type Project,
} from '@borderless/core';
import { useStore } from '../state/store';
import { describeFailure } from '../ui/errors';
import { FailNotice, Field, Modal, fmtNumber, type MenuItem } from '../ui/kit';
import { LanguageSelect } from '../ui/language';
import { BookSetupFields, useBookSetup } from './NewBookParts';

const CHOICE_LABEL: Record<ImportChoice, string> = { part: 'Part', chapter: 'Chapter', front: 'Front matter', back: 'Back matter', omit: 'Leave out' };
const LANGUAGES = languageChoices().map(([tag]) => tag);
const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** The language the file says it is in, when the app knows it; otherwise the publisher's default. */
function languageFor(found: string, fallback: string): string {
  const exact = LANGUAGES.find((t) => t.toLowerCase() === found.toLowerCase());
  if (exact) return exact;
  const base = found.split('-')[0].toLowerCase();
  return (base && LANGUAGES.find((t) => t.toLowerCase() === base)) || fallback;
}

/** The entry in Write's "Add to manuscript" menu that adds the chapters of a file to the open book. */
export function chapterImportMenuItem(): MenuItem {
  return { label: 'Add chapters from a file...', icon: <FileUp size={14} />, onClick: () => openChapterImport() };
}

/** Open the window that adds the chapters of a file to the open book, over the screen that asked for it. */
export function openChapterImport(): void {
  const project = useStore.getState().project;
  if (!project) return;
  const box = document.createElement('div');
  document.body.appendChild(box);
  const root = createRoot(box);
  const close = () => {
    root.unmount();
    box.remove();
  };
  root.render(<ImportWizard into={project} onClose={close} />);
}

export function ImportWizard(props: { onClose: () => void; into?: Project }) {
  const host = useStore((s) => s.host);
  const library = useStore((s) => s.library);
  const publisher = useStore((s) => s.publisher);
  const refreshBooks = useStore((s) => s.refreshBooks);
  const openBook = useStore((s) => s.openBook);
  const toast = useStore((s) => s.toast);
  const touch = useStore((s) => s.touch);
  const selectDoc = useStore((s) => s.selectDoc);
  const into = props.into;
  const [source, setSource] = useState('');
  const [found, setFound] = useState<ImportedBook | null>(null);
  const [choices, setChoices] = useState<ImportChoice[]>([]);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [author, setAuthor] = useState(publisher?.defaultAuthor ?? '');
  const [language, setLanguage] = useState(publisher?.defaultLanguage ?? 'en-AU');
  const setupState = useBookSetup(language);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; details: string } | null>(null);
  /** Pages of a PDF read so far, while it is read. */
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  // Closing the window stops a PDF that is still being read.
  const reading = useRef<AbortController | null>(null);
  useEffect(() => () => reading.current?.abort(), []);
  // "Choose a file" is disabled while the file is read, which drops the keyboard to the page; it gets it back
  // once the file is read, so Tab goes on to what was found and to Create the book.
  const chooseButton = useRef<HTMLButtonElement | null>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (busy || !refocus.current) return;
    refocus.current = false;
    if (!document.activeElement || document.activeElement === document.body) chooseButton.current?.focus();
  }, [busy]);

  const choose = async () => {
    const file = await host.ui?.pickFile('Choose a manuscript: Word (.docx), PDF, Markdown, text, EPUB, or the .scrivx file inside a Scrivener project', [{ name: 'Manuscripts', extensions: IMPORT_EXTENSIONS }]);
    if (!file) return;
    refocus.current = true;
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
      setChoices(book.items.map((i) => i.kind));
      // "Title: Subtitle" is offered as two fields; both can be changed before the book is made.
      const cut = book.title.indexOf(': ');
      setTitle(cut > 0 ? book.title.slice(0, cut) : book.title);
      setSubtitle(cut > 0 ? book.title.slice(cut + 2) : '');
      setAuthor(book.author || publisher?.defaultAuthor || '');
      setLanguage(languageFor(book.language, publisher?.defaultLanguage ?? 'en-AU'));
    } catch (e) {
      if (control.signal.aborted) return;
      setFound(null);
      setError(describeFailure(e instanceof PdfOpenError ? '' : 'The file could not be read.', e, e instanceof PdfOpenError ? '' : 'Check that it is a manuscript in one of the kinds listed above, then choose it again.'));
    } finally {
      if (reading.current === control) reading.current = null;
      setBusy(false);
      setProgress(null);
    }
  };

  const chosen = found ? applyImportChoices(found, choices) : null;

  const create = async () => {
    if (!library || !chosen) return;
    setBusy(true);
    try {
      const { genre, trim, paper, platforms, formats } = setupState.setup;
      const project = await library.createBook({ title: title.trim() || 'Imported book', subtitle: subtitle.trim(), author: author.trim(), genre, language, trim, paper, platforms, formats, imprint: publisher?.imprint });
      const summary = await fillNewBookFromImport(project, chosen);
      await refreshBooks();
      toast('ok', `Made "${project.book.title}" with ${summary.chapters} chapter${summary.chapters === 1 ? '' : 's'} and ${fmtNumber(summary.words)} words${summary.images ? `, with ${summary.images} picture${summary.images === 1 ? '' : 's'}` : ''}.`);
      props.onClose();
      await openBook(project.dir);
    } catch (e) {
      setError(describeFailure('The book was not made.', e, 'Your file was not changed. Check that the library folder is there and can be written to, then try again.'));
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    if (!into || !chosen) return;
    setBusy(true);
    try {
      const body = into.binder.roots.find((r) => r.role === 'body');
      const before = new Set((body?.children ?? []).map((c) => c.id));
      const summary = await addChaptersToBook(into, chosen);
      touch();
      const added = (into.binder.roots.find((r) => r.role === 'body')?.children ?? []).find((c) => !before.has(c.id));
      const doc = added ? (added.file ? added : added.children?.find((c) => c.file)) : undefined;
      if (doc) selectDoc(doc.id);
      const replaced = summary.replaced.length ? ` The empty starter chapter${summary.replaced.length === 1 ? '' : 's'} ${summary.replaced.map((t) => `"${t}"`).join(', ')} ${summary.replaced.length === 1 ? 'was' : 'were'} moved to the trash.` : '';
      toast('ok', `Added ${summary.chapters} chapter${summary.chapters === 1 ? '' : 's'} and ${fmtNumber(summary.words)} words to the manuscript.${replaced}`);
      props.onClose();
    } catch (e) {
      setError(describeFailure('The chapters were not added.', e, 'Your file was not changed. Check that the book folder can be written to, then try again.'));
    } finally {
      setBusy(false);
    }
  };

  const words = chosen ? chosen.items.reduce((n, i) => n + wordsIn(i.text), 0) : 0;
  const footnotes = chosen ? chosen.items.reduce((n, i) => n + (i.text.match(/^\[\^[^\]]+\]:/gm)?.length ?? 0), 0) : 0;
  const pdf = found && 'pdf' in found ? (found as PdfImportResult).pdf : null;
  const chapters = chosen ? chosen.items.filter((i) => i.kind === 'chapter').length : 0;
  const parts = chosen ? chosen.items.filter((i) => i.kind === 'part').length : 0;
  const nothing = !chosen || chosen.items.length === 0;
  // Where the title and the author came from, said while the field still holds what was found.
  const foundTitle = found ? (found.title.indexOf(': ') > 0 ? found.title.slice(0, found.title.indexOf(': ')) : found.title) : '';
  const titleHint = !found || title !== foundTitle ? undefined
    : found.titleFrom === 'file-name' ? 'Taken from the file name. Check it.'
    : found.titleFrom === 'properties' ? "From the file's hidden details. Check it."
    : found.titleFrom === 'document' ? 'Found at the start of your file.' : undefined;
  const hiddenAuthor = found?.authorFrom === 'properties' && author === found.author;
  const defaultAuthor = publisher?.defaultAuthor ?? '';
  const authorHint = !found ? undefined
    : hiddenAuthor ? "From the file's hidden details, which often hold the name of whoever made the file. Check it."
    : found.authorFrom === 'document' && author === found.author ? 'Found under the title in your file.'
    : !found.author && author === defaultAuthor && author ? 'No author was found in the file, so your usual author name is filled in.'
    : !found.author && !author ? 'No author was found in the file.' : undefined;
  return (
    <Modal
      title={into ? 'Add chapters from a file' : 'Bring in a manuscript'} onClose={props.onClose} wide
      footer={<>
        <button className="btn" onClick={props.onClose}>Cancel</button>
        {into
          ? <button className="btn primary" disabled={!found || busy || nothing} onClick={() => void add()}>{busy && found ? <Loader2 size={14} className="spin" /> : null} Add to the book</button>
          : <button className="btn primary" disabled={!found || busy || nothing} onClick={() => void create()}>{busy && found ? <Loader2 size={14} className="spin" /> : null} Create the book</button>}
      </>}
    >
      <p style={{ marginTop: 0 }}>
        {into
          ? <><b>The chapters of your file are added at the end of the manuscript of "{into.book.title}".</b> Your original file is not changed.</>
          : <><b>This makes a new book from your file.</b> Your original file is not changed. To add chapters to a book you already have, open it and use Add to manuscript in Write.</>}
      </p>
      <p className="dim small">
        Word files keep their chapters (from the "Heading 1" style or lines such as "Chapter Seven"), italics, footnotes, pictures, and tracked changes and comments, which arrive as suggestions. A title in Word's "Title" style becomes the title of the book.
        {' '}A PDF works too: the app rebuilds the chapters, paragraphs, italics and footnotes from the look of the pages, and tells you what to check. If the author has the Word file, use that instead: it is always more exact. A scanned PDF has no text to import.
      </p>
      <div className="row">
        <button ref={chooseButton} className="btn" disabled={busy} onClick={() => void choose()}><FileUp size={15} /> Choose a file</button>
        {source && <span className="small dim selectable import-source">{source}</span>}
        {busy && !found && !progress && <Loader2 size={15} className="spin" />}
      </div>
      {busy && progress && (
        <div className="row small" style={{ marginTop: 10 }} role="status">
          <Loader2 size={15} className="spin" />
          <span>{progress.done < progress.total ? `Reading page ${fmtNumber(progress.done)} of ${fmtNumber(progress.total)}` : 'Putting the chapters together'}</span>
          <div className="progress" style={{ width: 200 }}><div style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }} /></div>
        </div>
      )}
      <FailNotice failure={error} style={{ marginTop: 10 }} />
      {found && chosen && (
        <>
          {!into && (
            <>
              <div className="grid2" style={{ marginTop: 14 }}>
                <Field label="Title" hint={titleHint}><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
                <Field label="Author" hint={authorHint ? (
                  <>{authorHint}
                    {hiddenAuthor && defaultAuthor && defaultAuthor !== author && <> <button type="button" className="link-button" onClick={() => setAuthor(defaultAuthor)}>Use {defaultAuthor}</button></>}
                  </>
                ) : undefined}><input className="input" value={author} onChange={(e) => setAuthor(e.target.value)} /></Field>
                <Field label="Subtitle (optional)"><input className="input" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} /></Field>
                <Field label="Language"><LanguageSelect value={language} onChange={setLanguage} /></Field>
              </div>
            </>
          )}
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
          <h3 className="import-heading">What was found</h3>
          <p className="small dim" style={{ margin: '0 0 6px' }}>Choose what each part becomes. Front matter goes before the story (a dedication, a preface), back matter after it (acknowledgements, notes).</p>
          <div className="import-list" role="list">
            {found.items.map((item, i) => {
              const n = wordsIn(item.text);
              const choice = choices[i] ?? item.kind;
              const name = cleanTitle(item.title) || item.title || 'Chapter without a title';
              const options: ImportChoice[] = item.kind === 'part' ? ['part', 'chapter', 'omit'] : ['chapter', 'front', 'back', 'omit'];
              return (
                <div key={i} className={`import-row${choice === 'omit' ? ' left-out' : ''}`} role="listitem">
                  <select className="select small" aria-label={`What "${name}" becomes`} value={choice} onChange={(e) => setChoices((cur) => { const next = [...cur]; next[i] = e.target.value as ImportChoice; return next; })}>
                    {options.map((o) => <option key={o} value={o}>{CHOICE_LABEL[o]}</option>)}
                  </select>
                  <span className="grow">
                    {name}
                    {item.excluded ? <span className="faint"> (kept for reference, not printed)</span> : null}
                    {choice === 'chapter' && item.kind !== 'part' && n < SHORT_IMPORT_ITEM_WORDS && <span className="badge warn short-mark">Very short. Is this a chapter?</span>}
                  </span>
                  <span className="faint">{item.kind === 'part' ? '' : `${fmtNumber(n)} words`}</span>
                </div>
              );
            })}
          </div>
          {!into && (
            <div className="col import-setup" style={{ gap: 14 }}>
              <h3 className="import-heading">The new book</h3>
              <BookSetupFields state={setupState} language={language} />
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
