/** The Publish screen: what is left before the upload, prices, the retail listing, ISBNs, the publishing checklist, the marketing kit and audiobook preparation. */
import { BookTitle } from '../../App';
import { useStore } from '../../state/store';
import { SaveSign } from '../../ui/SaveSign';
import { TabRow, tabPanel } from '../../ui/Tabs';
import { PricingTab } from './PricingTab';
import { ListingTab } from './ListingTab';
import { IsbnTab } from './IsbnTab';
import { ChecklistTab } from './ChecklistTab';
import { AudiobookTab } from './AudiobookTab';
import { MarketingTab } from './MarketingTab';
import { ReadyTab } from './ReadyTab';

const TABS = [
  { id: 'ready', label: 'Ready?' },
  { id: 'prices', label: 'Prices' },
  { id: 'listing', label: 'Listing' },
  { id: 'isbn', label: 'ISBNs' },
  { id: 'checklist', label: 'Checklist' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'audiobook', label: 'Audiobook' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export function PublishView() {
  // The open tab is kept in the store and remembered for each book, so it comes back after a restart.
  const saved = useStore((s) => s.tabs.publish);
  const tab: TabId = TABS.some((t) => t.id === saved) ? (saved as TabId) : 'ready';
  const setTabIn = useStore((s) => s.setTab);
  const setTab = (t: TabId) => setTabIn('publish', t);
  return (
    <>
      <div className="topbar">
        <BookTitle />
        <div className="grow" />
        <TabRow label="Publish" name="publish" tabs={TABS} value={tab} onChange={setTab} />
        <SaveSign />
      </div>
      {/* A tab opens at its top (unless a link goes to a field further down): each tab has its own scrolling page. */}
      <div className="page" key={tab} {...tabPanel('publish', tab)}>
        {tab === 'ready' && <ReadyTab />}
        {tab === 'prices' && <PricingTab />}
        {tab === 'listing' && <ListingTab />}
        {tab === 'isbn' && <IsbnTab />}
        {tab === 'checklist' && <ChecklistTab />}
        {tab === 'marketing' && <MarketingTab />}
        {tab === 'audiobook' && <AudiobookTab />}
      </div>
    </>
  );
}
