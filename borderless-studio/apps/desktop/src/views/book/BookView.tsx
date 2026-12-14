/** The Book screen: details, formats (paperback, hardcover, ebook), interior design, front and back matter, and backups. */
import { BookTitle } from '../../App';
import { useStore } from '../../state/store';
import { SaveSign } from '../../ui/SaveSign';
import { TabRow, tabPanel } from '../../ui/Tabs';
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
        <TabRow label="Book" name="book" tabs={TABS} value={tab} onChange={setTab} />
        <SaveSign />
      </div>
      {tab === 'design' ? <div className="design-panel" {...tabPanel('book', tab)}><DesignTab /></div> : (
        // A tab opens at its top (unless a link goes to a field further down): each tab has its own scrolling page.
        <div className="page" key={tab} {...tabPanel('book', tab)}>
          {tab === 'details' && <DetailsTab />}
          {tab === 'editions' && <EditionsTab />}
          {tab === 'matter' && <MatterTab />}
          {tab === 'backup' && <BackupTab />}
        </div>
      )}
    </>
  );
}
