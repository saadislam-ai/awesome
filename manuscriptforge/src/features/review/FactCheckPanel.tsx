import { Check, MapPin, ShieldQuestion } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAi } from '../../app/ai';
import { useApp } from '../../app/context';
import { findVerifyMarks, removeVerifyMark, VERIFY, type VerifyItem } from '../../core/edit/verify';
import type { Book } from '../../core/model/book';
import { Button, EmptyState, Spinner } from '../../ui/components';

/**
 * Every claim the AI marked [VERIFY], in one list. The publisher checks
 * each one against a real source and then removes its mark. Nothing is
 * removed automatically: a mark is a promise that someone looked.
 */
export function FactCheckPanel({ book }: { book: Book }) {
  const { library, openBook, reportError, refreshBooks, notify } = useApp();
  const { edits, suggestionsVersion, touchSuggestions, setReviewTab } = useAi();
  const [marks, setMarks] = useState<VerifyItem[] | null>(null);
  const [waiting, setWaiting] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [chapters, suggestions] = await Promise.all([library.getAllChapters(book.id), edits.listSuggestions(book.id)]);
    setMarks(findVerifyMarks(chapters));
    setWaiting(suggestions.filter((s) => s.status === 'pending' && s.flags.includes('verify')).length);
  }, [library, edits, book.id]);

  useEffect(() => {
    load().catch((e) => reportError('review', e, 'The fact-check list could not be loaded.'));
  }, [load, suggestionsVersion, book.updatedAt, reportError]);

  const clear = async (mark: VerifyItem) => {
    const key = `${mark.chapterId}:${mark.blockIndex}:${mark.occurrence}`;
    setBusy(key);
    try {
      const chapter = await library.getChapter(mark.chapterId);
      if (!chapter) throw new Error('This chapter no longer exists.');
      await library.saveChapter(mark.chapterId, chapter.blocks.map((block, index) => (index === mark.blockIndex ? removeVerifyMark(block, mark.occurrence) : block)));
      await load();
      touchSuggestions();
      void refreshBooks();
      notify('success', 'Marked as checked.');
    } catch (e) {
      reportError('review', e, 'The mark could not be removed.');
    } finally {
      setBusy(null);
    }
  };

  if (marks === null) return <div className="review-scroll"><Spinner label="Looking for claims to check…" /></div>;

  return (
    <div className="review-scroll fact-check" data-testid="fact-check">
      <p className="muted fact-intro">
        In non-fiction the AI is told never to invent facts. Where text it wrote states something that must be checked (a figure, a date, a quotation, a study), the sentence carries a visible{' '}
        <span className="verify-mark">{VERIFY}</span> mark. Check each claim against a real source, correct the text if needed, then remove the mark here.
      </p>
      {waiting > 0 && (
        <p className="notice notice-info">
          {waiting} suggestion{waiting === 1 ? '' : 's'} still waiting for your decision also contain{waiting === 1 ? 's' : ''} claims to check.{' '}
          <button className="link-btn inline" onClick={() => setReviewTab('changes')}>Go to the suggested changes</button>
        </p>
      )}
      {marks.length === 0 ? (
        <EmptyState icon={<ShieldQuestion size={28} />} title="No claims are waiting to be checked">
          {book.bookType === 'nonfiction'
            ? 'Marks appear here when you accept text the AI wrote for this book that states something checkable.'
            : `Marks are added to non-fiction. This book is not marked as non-fiction, so the AI does not add them, but any ${VERIFY} you type yourself is listed here too.`}
        </EmptyState>
      ) : (
        <>
          <p className="result-count" data-testid="fact-count">{marks.length} claim{marks.length === 1 ? '' : 's'} to check</p>
          <ul className="findings">
            {marks.map((mark) => {
              const key = `${mark.chapterId}:${mark.blockIndex}:${mark.occurrence}`;
              return (
                <li key={key} className="finding" data-testid="fact-item">
                  <div className="finding-head">
                    <span className="verify-mark">{VERIFY}</span>
                    <span className="muted">{mark.chapterTitle}</span>
                  </div>
                  <blockquote className="finding-quote">{mark.sentence}</blockquote>
                  {mark.note && <p className="muted">The AI's note: {mark.note}</p>}
                  <div className="finding-actions">
                    <Button size="sm" icon={<MapPin size={14} />} onClick={() => void openBook(book.id, mark.chapterId, { blockIndex: mark.blockIndex, quote: mark.sentence.split(/\s+/).slice(0, 8).join(' ') })}>
                      Show in text
                    </Button>
                    <Button size="sm" icon={<Check size={14} />} disabled={busy === key} onClick={() => void clear(mark)} data-testid="fact-clear">
                      I have checked this: remove the mark
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
