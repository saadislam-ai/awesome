import { useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { AlertTriangle, ArchiveRestore, FileUp, FolderOpen, FolderPlus, Library as LibraryIcon, Plus, Search } from 'lucide-react';
import { isStale, joinPath, type BookSummary } from '@borderless/core';
import { useStore } from '../state/store';
import { Field, Menu, Modal, ShowDetails, fmtNumber, onMenuKey, timeAgo, type MenuItem } from '../ui/kit';
import { ImportWizard } from './ImportWizard';
import { SeriesManager } from './SeriesManager';
import { LanguageSelect } from '../ui/language';
import { BookSetupFields, useBookSetup } from './NewBookParts';
import { RestoreDialog } from './RestoreBackup';
import { PathText } from '../ui/PathText';
import { useFileUrl } from '../ui/FileImage';

const FORMAT_SHORT: Record<string, string> = { paperback: 'Paperback', hardcover: 'Hardcover', ebook: 'Ebook' };
/** The name of an edition with its page size, unless the name already says the size ("Paperback 6 x 9"). */
function editionChip(label: string, type: string, trim: string): string {
  if (type === 'ebook') return label;
  const size = trim.replace('x', ' x ');
  const plain = (t: string) => t.toLowerCase().replace(/[\s\u00D7x]/g, '');
  return plain(label).includes(plain(trim)) ? label : `${label} ${size}`;
}

/** The five steps of making a book, in the order of the buttons on the left. */
export const FIVE_STEPS = 'A book goes through five steps, top to bottom on the left: Write, Book (details and page design), Cover, Export (make the files), Publish (prices, ISBNs, checklist).';

export function LibraryView() {
  const books = useStore((s) => s.books);
  const specs = useStore((s) => s.specs);
  const library = useStore((s) => s.library);
  const host = useStore((s) => s.host);
  const openBook = useStore((s) => s.openBook);
  const refreshBooks = useStore((s) => s.refreshBooks);
  const toast = useStore((s) => s.toast);
  const toastError = useStore((s) => s.toastError);
  const setView = useStore((s) => s.setView);
  const [wizard, setWizard] = useState(false);
  const [importing, setImporting] = useState(false);
  const [seriesOpen, setSeriesOpen] = useState(false);
  const [restoring, setRestoring] = useState<{ book?: BookSummary } | null>(null);
  const [filter, setFilter] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number; book: BookSummary } | null>(null);

  // Whenever the Library is shown, the card of the book that was open shows its latest word count and edit time.
  useEffect(() => {
    const { project, library: lib } = useStore.getState();
    void (async () => {
      if (project && lib) await lib.reindexBook(project);
      await refreshBooks();
    })();
  }, [refreshBooks]);

  // Once ever, after the first automatic backups: where they are kept, and the offer to choose a safer folder.
  // Asked here rather than when a book is opened, so it never comes in the middle of starting a book.
  useEffect(() => {
    const t = window.setTimeout(() => void useStore.getState().askBackupPlaceOnce(), 800);
    return () => window.clearTimeout(t);
  }, []);

  const stale = useMemo(() => Object.values(specs?.platforms ?? {}).filter((s) => s && isStale(s)), [specs]);
  const shown = books.filter((b) => !filter || `${b.title} ${b.subtitle} ${b.author} ${b.series}`.toLowerCase().includes(filter.toLowerCase()));

  const addExisting = async () => {
    const dir = await host.ui?.pickFolder('Choose a book folder (the folder that contains book.json)', library?.booksDir);
    if (!dir || !library) return;
    try {
      await library.addBook(dir);
      await refreshBooks();
      toast('ok', 'Book added to the library.');
    } catch (e) {
      toastError('The folder was not added to the library.', e, { todo: 'Choose the folder of a book: the one that holds its book.json file.' });
    }
  };

  const bookMenu = (b: BookSummary): MenuItem[] => {
    const remove: MenuItem = {
      label: 'Remove from library (keeps the folder)',
      onClick: async () => {
        await library?.forgetBook(b.path);
        await refreshBooks();
        toast('info', `"${b.title}" was removed from the list. Its folder is untouched.`);
      },
    };
    if (b.problemKind === 'missing') return [remove];
    const restore: MenuItem = { label: 'Restore from a backup...', onClick: () => setRestoring({ book: b }) };
    const show: MenuItem = { label: 'Show in folder', onClick: () => void host.ui?.revealPath(b.path) };
    if (b.problem) return [restore, show, { separator: true }, remove];
    return [{ label: 'Open', onClick: () => void openBook(b.path) }, show, restore, { separator: true }, remove];
  };
  const menuAt = (b: BookSummary) => (x: number, y: number) => setMenu({ x, y, book: b });

  return (
    <>
      <div className="topbar">
        <span className="title">Library</span>
        <span className="sub">{books.length} {books.length === 1 ? 'book' : 'books'}</span>
        <div className="grow" />
        <div style={{ position: 'relative' }}>
          <Search size={14} style={{ position: 'absolute', left: 8, top: 8 }} className="faint" />
          <input className="input library-filter" aria-label="Filter books" placeholder="Filter books" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <button className="btn" onClick={() => setSeriesOpen(true)} title="Series: reading order, numbering and names across books"><LibraryIcon size={15} /> Series</button>
        <button className="btn" onClick={() => setImporting(true)} title="Make a new book from a Word, PDF, Markdown, text, EPUB or Scrivener file"><FileUp size={15} /> Bring in a manuscript</button>
        <button className="btn" onClick={() => setRestoring({})} title="Make a book again from one of its backups, as a separate copy"><ArchiveRestore size={15} /> Restore from a backup...</button>
        <button className="btn" onClick={addExisting} title="Add a book folder that is somewhere else on this computer"><FolderPlus size={15} /> Add existing folder</button>
        <button className="btn primary" onClick={() => setWizard(true)}><Plus size={15} /> New book</button>
      </div>
      <div className="page">
        {stale.length > 0 && (
          <div className="notice warn" style={{ marginBottom: 14 }}>
            <AlertTriangle size={16} />
            <div>
              The platform rules for {stale.map((s) => s!.displayName).join(', ')} were last checked more than six months ago.
              Printing costs and file rules change, so please review them. <a href="#" onClick={(e) => { e.preventDefault(); useStore.getState().goTo({ view: 'settings', field: 'settings.platformRules' }); }}>Open Settings, Platform rules</a>
            </div>
          </div>
        )}
        {books.length === 0 ? (
          <div className="empty library-start">
            <h2>Start your first book</h2>
            <div className="start-choices">
              <button className="btn primary start-choice" onClick={() => setWizard(true)}>
                <Plus size={18} /><span><b>Start a new book</b><span className="small">Begin with an empty book and write in the app.</span></span>
              </button>
              <button className="btn primary start-choice" onClick={() => setImporting(true)}>
                <FileUp size={18} /><span><b>Bring in a manuscript</b><span className="small">From a Word file, a PDF, an EPUB, Markdown, plain text or Scrivener.</span></span>
              </button>
            </div>
            <p className="five-steps">{FIVE_STEPS}</p>
            <p className="small faint" style={{ marginTop: 18 }}>Library folder: <PathText className="selectable" path={library?.dir ?? ''} /></p>
          </div>
        ) : (
          <div className="books">
            {shown.map((b) => <BookCard key={b.path} book={b} onOpen={() => void openBook(b.path)} onMenu={menuAt(b)} onRestore={() => setRestoring({ book: b })} />)}
          </div>
        )}
        {books.length > 0 && (
          <p className="small faint" style={{ marginTop: 18 }}>
            <FolderOpen size={12} style={{ verticalAlign: -2 }} /> Library folder: <PathText className="selectable" path={library?.dir ?? ''} />
          </p>
        )}
      </div>
      {wizard && <NewBookWizard onClose={() => setWizard(false)} />}
      {importing && <ImportWizard onClose={() => setImporting(false)} />}
      {seriesOpen && <SeriesManager onClose={() => setSeriesOpen(false)} />}
      {restoring && <RestoreDialog book={restoring.book} onClose={() => setRestoring(null)} />}
      {menu && <Menu x={menu.x} y={menu.y} items={bookMenu(menu.book)} label={`${menu.book.title}`} onClose={() => setMenu(null)} />}
    </>
  );
}

/**
 * One book in the library. A book that opens is a button: Enter opens it,
 * the Menu key or Shift+F10 opens its menu (as a right click does). A book
 * that cannot open says why, with what to do.
 */
function BookCard(props: { book: BookSummary; onOpen: () => void; onMenu: (x: number, y: number) => void; onRestore: () => void }) {
  const host = useStore((s) => s.host);
  const b = props.book;
  const menuKey = onMenuKey<HTMLDivElement>(props.onMenu);
  const contextMenu = (e: ReactMouseEvent) => { e.preventDefault(); props.onMenu(e.clientX, e.clientY); };
  const cover = <CardCover book={b} />;
  if (b.problem) {
    const broken = b.problemKind === 'damaged' || b.problemKind === 'unreadable';
    return (
      <div className="book-card has-problem" role="group" aria-label={b.title} title={`Folder: ${b.path}`} tabIndex={0} onContextMenu={contextMenu} onKeyDown={menuKey}>
        {cover}
        <div className="grow">
          <h3>{b.title}</h3>
          <div className="notice fail small book-problem">
            <div>
              <div>{b.problem}</div>
              {b.problemDetails && <ShowDetails text={b.problemDetails} />}
            </div>
          </div>
          {broken && (
            <div className="row wrap book-problem-actions">
              <button className="btn small" onClick={props.onRestore}>Restore from a backup...</button>
              <button className="btn small" onClick={() => void host.ui?.revealPath(b.path)}>Show in folder</button>
            </div>
          )}
        </div>
      </div>
    );
  }
  return (
    <div
      className="book-card"
      role="button"
      tabIndex={0}
      title={`Folder: ${b.path}`}
      onClick={props.onOpen}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          props.onOpen();
        } else menuKey(e);
      }}
      onContextMenu={contextMenu}
    >
      {cover}
      <div className="grow">
        <h3>{b.title}</h3>
        {b.restoredCopy && <span className="badge warn restored-badge">Restored copy</span>}
        {b.subtitle && <div className="meta">{b.subtitle}</div>}
        <div className="meta">{b.author}{b.series ? `, ${b.series}` : ''}</div>
        <div className="meta" style={{ marginTop: 4 }}>{fmtNumber(b.words)} words{b.updatedAt ? `, edited ${timeAgo(b.updatedAt)}` : ''}</div>
        <div className="formats">
          {b.formats.filter((f) => f.enabled).map((f) => (
            <span key={f.id} className={`badge ${f.isbn ? 'accent' : ''}`} title={f.isbn ? `ISBN ${f.isbn}` : 'No ISBN assigned yet'}>
              {editionChip(f.label || FORMAT_SHORT[f.type], f.type, f.trim)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * The picture on a book card: the book's own front cover when one has been
 * made (the ebook cover the Cover screen and Export write to the cover
 * folder), otherwise a plain cover with the title and the author. Only one
 * small file is read, and only when it is there: nothing is built.
 */
function CardCover(props: { book: BookSummary }) {
  const host = useStore((s) => s.host);
  const b = props.book;
  const [found, setFound] = useState<{ path: string; at: number } | null>(null);
  useEffect(() => {
    let alive = true;
    setFound(null);
    if (!b.path || b.problem) return;
    const path = joinPath(b.path, 'cover', 'ebook-cover.jpg');
    void host.stat(path).then(
      (s) => { if (alive && s?.isFile && s.size > 0) setFound({ path, at: s.mtimeMs }); },
      () => undefined,
    );
    return () => { alive = false; };
  }, [host, b.path, b.problem, b.updatedAt]);
  const url = useFileUrl(found?.path ?? null, found?.at ?? 0);
  if (url) {
    return (
      <div className="book-cover has-picture" aria-hidden="true">
        <img src={url} alt="" draggable={false} />
      </div>
    );
  }
  return <div className="book-cover" aria-hidden="true"><div className="t">{b.title}</div><div className="a">{b.author}</div></div>;
}

function NewBookWizard(props: { onClose: () => void }) {
  const library = useStore((s) => s.library);
  const publisher = useStore((s) => s.publisher);
  const openBook = useStore((s) => s.openBook);
  const refreshBooks = useStore((s) => s.refreshBooks);
  const toastError = useStore((s) => s.toastError);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [author, setAuthor] = useState(publisher?.defaultAuthor ?? '');
  const [language, setLanguage] = useState(publisher?.defaultLanguage ?? 'en-AU');
  const setupState = useBookSetup(language);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (!library || !title.trim() || !author.trim()) return;
    setBusy(true);
    try {
      const { genre, trim, paper, platforms, formats } = setupState.setup;
      const project = await library.createBook({ title: title.trim(), subtitle: subtitle.trim(), author: author.trim(), genre, language, trim, paper, platforms, formats, imprint: publisher?.imprint });
      await refreshBooks();
      props.onClose();
      await openBook(project.dir);
    } catch (e) {
      toastError('The book was not created.', e, { todo: 'Check that the library folder is there and can be written to, then press Create book again.' });
      setBusy(false);
    }
  };

  return (
    <Modal
      title="New book"
      wide
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !title.trim() || !author.trim()} onClick={create}>Create book</button>
        </>
      }
    >
      <div className="col" style={{ gap: 14 }}>
        <div className="grid2">
          <Field label="Title"><input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="The title of the book" /></Field>
          <Field label="Subtitle (optional)"><input className="input" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} /></Field>
          <Field label="Author"><input className="input" value={author} onChange={(e) => setAuthor(e.target.value)} /></Field>
          <Field label="Language">
            <LanguageSelect value={language} onChange={setLanguage} />
          </Field>
        </div>
        <BookSetupFields state={setupState} language={language} />
        <div className="small faint">
          The book is created as a plain folder in <span className="selectable">{library?.booksDir}</span>. Each format (paperback, hardcover, ebook) will need its own ISBN.
        </div>
      </div>
    </Modal>
  );
}
