import { useState, type ReactNode } from 'react';
import { APP_NAME, BYLINE } from '../../app/brand';
import { Modal } from '../../ui/components';
import { MOD } from '../../ui/format';

interface Topic {
  id: string;
  title: string;
  body: ReactNode;
}

const TOPICS: Topic[] = [
  {
    id: 'start', title: 'Getting started',
    body: (
      <>
        <p>ManuscriptForge improves books on your own computer. Nothing is sent anywhere unless you switch on cloud mode yourself.</p>
        <ol>
          <li><strong>Set up the AI.</strong> Under Settings, AI editor, install a model that fits your computer and press Load. The app recommends one.</li>
          <li><strong>Import a manuscript.</strong> In the Library, press Import manuscript or drop a file on the window. Word, text, Markdown, RTF, EPUB and text-based PDF are read.</li>
          <li><strong>Check the chapters</strong> on the import screen. Split, join or rename them, then add the book.</li>
          <li><strong>Open the book</strong> and choose what to do: Analysis to understand it, Improve with AI to edit it.</li>
        </ol>
        <p>The original file is kept untouched, and the original text is saved as a locked first version. You can always go back.</p>
      </>
    ),
  },
  {
    id: 'analysis', title: 'Analysis and the Book Bible',
    body: (
      <>
        <p><strong>The quick check</strong> runs by itself at import and needs no AI: length, reading level, pace, and language findings such as repeated words.</p>
        <p><strong>The full analysis</strong> has the AI read the whole book, passage by passage. It reports on structure, plot, characters and consistency, and it fills in the <strong>Book Bible</strong>: who is who, places, the timeline, special terms and how the author writes.</p>
        <p>Correct the Book Bible where it is wrong. Every later edit is told what it says, so that names, facts and voice stay consistent. Your corrections are kept when the analysis runs again.</p>
        <p>Each finding has a <strong>Show in text</strong> button. The Report tab saves everything as PDF or Word.</p>
      </>
    ),
  },
  {
    id: 'editing', title: 'Four kinds of AI editing',
    body: (
      <>
        <p>Press <strong>Improve with AI</strong> in the editor.</p>
        <ul>
          <li><strong>Proofread:</strong> spelling, grammar and punctuation only.</li>
          <li><strong>Line and copy edit:</strong> clarity, flow and word choice, in the author's voice.</li>
          <li><strong>Developmental edit:</strong> structure, pacing, plot and character. It needs the full analysis first, and it shows you a plan before it rewrites anything.</li>
          <li><strong>Expand and lengthen:</strong> you set a target length. It proposes where to add what, and writes only what you approve.</li>
        </ul>
        <p>Light, medium and heavy set how far it may go. Rules for one book go under Rules in the editor's side panel. Rules for all your books go in the style guide under Settings.</p>
      </>
    ),
  },
  {
    id: 'review', title: 'Reviewing changes',
    body: (
      <>
        <p>The AI never changes a book. It makes <strong>suggestions</strong>, shown in Review as tracked changes. Accept or reject each one, a whole paragraph, or everything of one kind (all spelling fixes, say) in a chapter.</p>
        <p>You can edit a suggestion by hand, or ask the AI to redo it with a note such as "less formal". Every decision can be undone with Reopen, and the whole review can be undone from the version history.</p>
        <p>A warning on a suggestion means the app noticed something: a changed name or number, lost italics, a new character, a passage much longer than planned. Look at those yourself.</p>
        <p>For a developmental edit or an expansion, the <strong>Plans</strong> tab comes first: reword, resize, skip or add steps, then approve.</p>
      </>
    ),
  },
  {
    id: 'facts', title: 'Non-fiction and the fact check',
    body: (
      <>
        <p>For non-fiction the AI is told never to invent facts, figures, quotations or sources. Text it writes that states something checkable carries a visible <strong>[VERIFY]</strong> mark.</p>
        <p>The Fact check tab in Review lists every mark. Check the claim against a real source, correct the text if needed, then remove the mark. Export warns you while any are left.</p>
        <p>The marks catch claims with numbers, dates, quotations or source phrases. A false statement with none of these is not marked, so read AI-written non-fiction with care.</p>
      </>
    ),
  },
  {
    id: 'submissions', title: 'Submissions from new authors',
    body: (
      <>
        <p>Import a manuscript onto the <strong>New Author Submissions</strong> shelf. Its full analysis ends with an <strong>assessment</strong>: a score, strengths, weaknesses, notes on fit, the editing effort and a recommendation.</p>
        <p>The decision is yours. Set it on the Assessment tab, then write to the author from the Letter tab: from a plain template, or drafted by the AI. Every letter can be edited, and is checked for mixed messages.</p>
        <p>The app never sends anything. Copy the letter or save it as a file, and tick "I have sent this letter" to keep the record straight.</p>
      </>
    ),
  },
  {
    id: 'overnight', title: 'The overnight run',
    body: (
      <>
        <p>In the Library, press <strong>Overnight run</strong>. Choose books and what to do with each: a full analysis, a proofread, a line edit, or the analysis followed by a line edit.</p>
        <p>The run uses the largest model you have, works through the books one after another, and keeps the computer awake. If the app is closed or the computer restarts, the run continues when the app is opened again.</p>
        <p>In the morning the results wait in Analysis and Review. Nothing in any book has been changed.</p>
      </>
    ),
  },
  {
    id: 'cloud', title: 'Local and cloud AI, and privacy',
    body: (
      <>
        <p><strong>Local AI</strong> is the default. The model runs on your computer and nothing leaves it. The internet is only used when you download a model.</p>
        <p><strong>Cloud AI</strong> is optional, with your own API key, for Claude or another service. It gives you stronger models, and the passages you ask the AI to work on are then sent to that provider.</p>
        <ul>
          <li>The sidebar always shows which mode is on.</li>
          <li>You are asked before a book is sent to a provider for the first time.</li>
          <li>Tick "Never send this book to a cloud AI" under Rules in the editor to lock a book. A locked book is refused even if a job for it is already waiting.</li>
          <li>The key is kept in the keychain of your operating system, not in the library folder.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'languages', title: 'Other languages',
    body: (
      <>
        <p>The language of a book is detected at import and can be changed under Details. Every edit stays in the language of the passage, including a chapter or a long quotation in another language than the rest.</p>
        <p>Models differ a great deal outside English. The app warns you when the loaded model is weak in the language of the book. Gemma 3 covers the most languages among local models.</p>
        <p>The <strong>Translate</strong> button in the editor makes a rough working translation of a chapter into a separate draft book. It is for reading, or as a start for a translator, never for publishing as it is.</p>
      </>
    ),
  },
  {
    id: 'safety', title: 'Versions, backups and project files',
    body: (
      <>
        <p><strong>Versions.</strong> The History tab in the editor holds the locked original, snapshots you name ({MOD}+Shift+S), and automatic ones. Compare any two, or restore one.</p>
        <p><strong>Backups.</strong> The whole library is backed up once a day into the backups folder shown under Settings. Copy that folder somewhere else from time to time.</p>
        <p><strong>Project files.</strong> "Save as a project file" on a book's menu in the Library writes the book with all its versions, notes, Book Bible and record into one file. Import that file on another computer to continue there.</p>
      </>
    ),
  },
  {
    id: 'trouble', title: 'When something goes wrong',
    body: (
      <>
        <ul>
          <li><strong>The AI is slow.</strong> Use a smaller model, or check under Settings that it runs on the graphics card and not on the processor only.</li>
          <li><strong>A job is on hold.</strong> The strip in Review or Analysis says why. Fix the cause and press Resume.</li>
          <li><strong>Suggestions are poor.</strong> Small models are limited. Try a larger one, a lighter strength, or clearer rules for the book.</li>
          <li><strong>Something failed.</strong> Settings has a log of what happened and a self-check that tests storage, backups and export on this computer.</li>
        </ul>
        <p>Whatever happens, the original manuscript and your saved versions are not touched by any AI job.</p>
      </>
    ),
  },
];

/** A short guide to the app, one screen per subject. */
export function HelpDialog({ onClose }: { onClose(): void }) {
  const [topic, setTopic] = useState(TOPICS[0].id);
  const current = TOPICS.find((t) => t.id === topic)!;
  return (
    <Modal title="Help" size="lg" onClose={onClose} footer={<span className="push-left muted">{APP_NAME} · {BYLINE}</span>}>
      <div className="help" data-testid="help">
        <nav aria-label="Help topics">
          {TOPICS.map((t) => (
            <button key={t.id} className={t.id === topic ? 'is-active' : ''} aria-current={t.id === topic ? 'true' : undefined} onClick={() => setTopic(t.id)}>{t.title}</button>
          ))}
        </nav>
        <article data-testid="help-topic">
          <h3>{current.title}</h3>
          {current.body}
        </article>
      </div>
    </Modal>
  );
}
