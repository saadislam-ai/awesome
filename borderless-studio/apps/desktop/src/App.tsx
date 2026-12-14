import { useEffect } from 'react';
import { BookOpen, BookType, CircleHelp, FileOutput, Image as ImageIcon, Library as LibraryIcon, PenLine, Send, Settings as SettingsIcon } from 'lucide-react';
import { useStore, type LibraryProblem, type View } from './state/store';
import { LibraryView } from './views/LibraryView';
import { WriterView } from './views/WriterView';
import { ExportView } from './views/ExportView';
import { BookView } from './views/book/BookView';
import { CoverView } from './views/CoverView';
import { PublishView } from './views/publish/PublishView';
import { SettingsView } from './views/SettingsView';
import { BrandMark } from './ui/BrandMark';
import { ShowDetails } from './ui/kit';
import { Toasts } from './ui/Toasts';
import { FieldFocuser } from './ui/FieldFocuser';
import { HelpPanel } from './help/HelpPanel';
import { PathText } from './ui/PathText';
import { useExportRun } from './views/exportRun';
import { useReadyCount, useReadyWatcher } from './views/publish/readyLoad';
import { railNote, railTitle } from './ui/rail';
import { useFailedSaves } from './state/failedSaves';

/** The buttons of the rail, top to bottom in the order of work (ui/rail.ts says what each one is). */
const NAV: { id: View; label: string; icon: typeof PenLine; needsBook: boolean }[] = [
  { id: 'library', label: 'Library', icon: LibraryIcon, needsBook: false },
  { id: 'write', label: 'Write', icon: PenLine, needsBook: true },
  { id: 'book', label: 'Book', icon: BookType, needsBook: true },
  { id: 'cover', label: 'Cover', icon: ImageIcon, needsBook: true },
  { id: 'export', label: 'Export', icon: FileOutput, needsBook: true },
  { id: 'publish', label: 'Publish', icon: Send, needsBook: true },
];

export function App() {
  const booting = useStore((s) => s.booting);
  const bootError = useStore((s) => s.bootError);
  const view = useStore((s) => s.view);
  const project = useStore((s) => s.project);
  const zen = useStore((s) => s.zen);
  const setView = useStore((s) => s.setView);
  const boot = useStore((s) => s.boot);
  const bootErrorDetails = useStore((s) => s.bootErrorDetails);
  const libraryProblem = useStore((s) => s.libraryProblem);
  const helpOpen = useStore((s) => s.help.open);
  const toggleHelp = useStore((s) => s.toggleHelp);
  const openHelp = useStore((s) => s.openHelp);
  const ready = useReadyCount();
  const progress = useExportRun((s) => s.progress);
  // Documents not saved, shown on the Write button from any screen.
  const unsaved = useFailedSaves((s) => (project && s.bookDir === project.dir ? s.failed.size : 0));
  useReadyWatcher();

  useEffect(() => {
    void boot();
  }, [boot]);

  // Help: Ctrl + / (Cmd + / on a Mac) opens and closes it, F1 opens it. Caught before the editor sees the keys.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === '/' || e.code === 'Slash')) {
        e.preventDefault();
        e.stopPropagation();
        toggleHelp();
      } else if (e.key === 'F1' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        openHelp(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [toggleHelp, openHelp]);

  if (booting) {
    return (
      <div className="empty" style={{ paddingTop: '30vh' }}>
        <h2>Borderless Studio</h2>
        <div role="status">Opening your library...</div>
      </div>
    );
  }
  if (libraryProblem) return <><LibraryMissing problem={libraryProblem} /><Toasts /></>;
  if (bootError) {
    return (
      <div className="empty" style={{ paddingTop: '22vh', maxWidth: 640, margin: '0 auto' }}>
        <h1 className="start-title">The library could not be opened</h1>
        <div className="notice fail selectable" role="alert" style={{ textAlign: 'left', marginTop: 12 }}>{bootError}</div>
        <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
          <button className="btn primary" onClick={() => void boot()}>Try again</button>
        </div>
        <ShowDetails text={bootErrorDetails} className="start-details" />
      </div>
    );
  }

  const current: View = !project && view !== 'library' && view !== 'settings' ? 'library' : view;
  return (
    <div className={`app${zen ? ' zen' : ''}`}>
      <nav className="rail" aria-label="Main">
        <div className="brand" title="Borderless Studio"><BrandMark /></div>
        {NAV.map((n) => {
          const note = project ? railNote(n.id, { left: ready.bookDir === project.dir ? ready.left : null, any: ready.any, building: progress, unsaved }) : { tip: null, badge: null, spoken: null };
          return (
            <button key={n.id} className={current === n.id ? 'active' : ''} aria-current={current === n.id ? 'page' : undefined} disabled={n.needsBook && !project} onClick={() => setView(n.id)} title={railTitle(n.id, note)} aria-label={note.spoken ? `${n.label}, ${note.spoken}` : undefined}>
              <span className="rail-icon">
                <n.icon size={19} aria-hidden="true" />
                {note.badge && <span className="rail-badge" aria-hidden="true">{note.badge}</span>}
                {n.id === 'export' && progress && <span className="rail-busy" aria-hidden="true" />}
              </span>
              {n.label}
            </button>
          );
        })}
        <div className="spacer" />
        <button className={helpOpen ? 'active' : ''} aria-pressed={helpOpen} onClick={toggleHelp} title={`Help (${/Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? 'Cmd' : 'Ctrl'} + / or F1)`}>
          <CircleHelp size={19} />
          Help
        </button>
        <button className={current === 'settings' ? 'active' : ''} aria-current={current === 'settings' ? 'page' : undefined} onClick={() => setView('settings')} title="Settings">
          <SettingsIcon size={19} />
          Settings
        </button>
      </nav>
      <div className="main">
        {current === 'library' && <LibraryView />}
        {current === 'write' && project && <WriterView />}
        {current === 'book' && project && <BookView />}
        {current === 'cover' && project && <CoverView />}
        {current === 'export' && project && <ExportView />}
        {current === 'publish' && project && <PublishView />}
        {current === 'settings' && <SettingsView />}
      </div>
      {helpOpen && <HelpPanel />}
      <Toasts />
      <FieldFocuser />
    </div>
  );
}

/**
 * Shown at start when the saved library folder is not there. Nothing is
 * created and nothing is deleted until the person chooses.
 */
function LibraryMissing(props: { problem: LibraryProblem }) {
  const { dir, state, tries } = props.problem;
  const boot = useStore((s) => s.boot);
  const chooseLibraryFolder = useStore((s) => s.chooseLibraryFolder);
  const switchLibrary = useStore((s) => s.switchLibrary);
  const startHere = () => {
    if (window.confirm(`Start a new, empty library in "${dir}"?\n\nYour books are not in it. If your library is on a drive or in a synced folder that is not connected, press Cancel, connect it and press Look again.`)) {
      void switchLibrary(dir, { create: true });
    }
  };
  return (
    <main className="library-missing">
      <h1 className="start-title">Your library folder was not found</h1>
      <p>The app keeps your books in this folder, and it is not there now:</p>
      <div className="notice selectable mono"><PathText path={dir} /></div>
      {state === 'file' && <p>There is a file with that name where the folder should be.</p>}
      <p><b>Your books have not been deleted.</b> The folder may have been moved or renamed, or it may be on a drive or in a synced folder (such as iCloud Drive, OneDrive or Dropbox) that is not connected or not downloaded yet.</p>
      <div className="row wrap library-missing-actions">
        <button className="btn primary" autoFocus onClick={() => void boot()}>Look again</button>
        <button className="btn" onClick={() => void chooseLibraryFolder()}>Show where it is now</button>
        <button className="btn" disabled={state === 'file'} onClick={startHere}>Start a new empty library here</button>
      </div>
      <div role="status" className="small">{tries > 0 ? `Looked again ${tries === 1 ? 'once' : `${tries} times`}: the folder is still not there.` : ''}</div>
      <ul className="library-missing-help small dim">
        <li><b>Look again</b>: after you connect the drive, or put the folder back where it was.</li>
        <li><b>Show where it is now</b>: choose the folder in its new place. The app remembers it from then on.</li>
        <li><b>Start a new empty library here</b>: makes a new library with no books at the place above. Your old library stays wherever it is now.</li>
      </ul>
    </main>
  );
}

export function BookTitle() {
  const project = useStore((s) => s.project);
  useStore((s) => s.rev);
  if (!project) return null;
  const { title, subtitle } = project.book;
  // The title gives way first when the top bar is short of room: it is cut with "..." and shown whole on hover.
  return (
    <div className="book-title" title={subtitle ? `${title}: ${subtitle}` : title}>
      <BookOpen size={16} className="dim" aria-hidden="true" />
      <span className="title">{title}</span>
      {subtitle && <span className="sub">{subtitle}</span>}
    </div>
  );
}
