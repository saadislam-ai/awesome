/** The Book screen: details, formats (paperback, hardcover, ebook), interior design, front and back matter, and backups. */
import { BookTitle } from '../../App';
import { useStore } from '../../state/store';
import { SaveSign } from '../../ui/SaveSign';
import { DetailsTab } from './DetailsTab';
import { EditionsTab } from './EditionsTab';
import { DesignTab } from './DesignTab';
import { MatterTab } from './MatterTab';
import { BackupTab } from './BackupTab';

const TABS = [
  { id: 'details', label: 'Details' },
  { id: 'editions', label: 'Formats' },
  { id: 'design', label: 'Interior design' },
  { id: 'matter', label: 'Front and back matter' },
  { id: 'backup', label: 'Backups' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export function BookView() {
  // The open tab is kept in the store and remembered for each book, so it comes back after a restart.
  const saved = useStore((s) => s.tabs.book);
  const tab: TabId = TABS.some((t) => t.id === saved) ? (saved as TabId) : 'details';
  const setTabIn = useStore((s) => s.setTab);
  const setTab = (t: TabId) => setTabIn('book', t);
  return (
    <>
      <div className="topbar">
        <BookTitle />
        <div className="grow" />
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>
        <SaveSign />
      </div>
      {tab === 'design' ? <DesignTab /> : (
        <div className="page">
          {tab === 'details' && <DetailsTab />}
          {tab === 'editions' && <EditionsTab />}
          {tab === 'matter' && <MatterTab />}
          {tab === 'backup' && <BackupTab />}
        </div>
      )}
    </>
  );
}
