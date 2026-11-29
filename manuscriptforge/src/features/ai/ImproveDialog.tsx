import { Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAi } from '../../app/ai';
import { useApp } from '../../app/context';
import { childrensLimits, wordsToAdd, type ExpansionTarget } from '../../core/edit/expand';
import { EDIT_LEVELS, EDIT_STRENGTHS, type EditLevel, type EditStrength } from '../../core/edit/types';
import type { Book, ChapterHead } from '../../core/model/book';
import { languageName } from '../../core/text/language';
import { formatCount } from '../../core/text/words';
import { Button, Modal } from '../../ui/components';
import { LanguageNotice } from './LanguageNotice';

type Scope = 'chapter' | 'selection' | 'book' | 'choose';

interface Props {
  book: Book;
  chapters: ChapterHead[];
  currentChapterId: string | null;
  /** Paragraphs selected in the editor, when the dialog is opened from there with a selection. */
  selection?: { from: number; to: number; words: number } | null;
  /** The kind of edit to offer first. */
  initialLevel?: EditLevel;
  onClose(): void;
  onStarted(): void;
}

function duration(seconds: number): string {
  if (seconds < 90) return `about ${Math.max(5, Math.round(seconds / 5) * 5)} seconds`;
  if (seconds < 5400) return `about ${Math.round(seconds / 60)} minutes`;
  return `about ${(seconds / 3600).toFixed(1)} hours`;
}

export function ImproveDialog({ book, chapters, currentChapterId, selection, initialLevel, onClose, onStarted }: Props) {
  const { setView, notify } = useApp();
  const { model, settings, startJob, hasEngine, startPlan, plans, setReviewTab } = useAi();
  const current = chapters.find((c) => c.id === currentChapterId) ?? null;
  const [scope, setScope] = useState<Scope>(selection ? 'selection' : current ? 'chapter' : 'book');
  const [chosen, setChosen] = useState<Set<string>>(new Set(current ? [current.id] : []));
  const [level, setLevel] = useState<EditLevel>(initialLevel ?? 'proofread');
  // For an expansion: how long the book should become.
  const [targetType, setTargetType] = useState<ExpansionTarget['type']>('total');
  const [totalWords, setTotalWords] = useState(() => Math.round((book.wordCount * 1.3) / 100) * 100 || 500);
  const [percent, setPercent] = useState(20);
  const [newChapters, setNewChapters] = useState(book.bookType !== 'children');
  const [childrens, setChildrens] = useState<'format' | 'chapter-book'>('format');
  const [analysed, setAnalysed] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    plans.canPlanDevelopmental(book.id).then((ok) => !cancelled && setAnalysed(ok)).catch(() => !cancelled && setAnalysed(false));
    return () => {
      cancelled = true;
    };
  }, [plans, book.id]);

  const planned = EDIT_LEVELS.find((l) => l.value === level)?.plan === true;
  const limits = book.bookType === 'children' ? childrensLimits(book.wordCount) : null;
  const [strength, setStrength] = useState<EditStrength>('medium');
  const [useStyleGuide, setUseStyleGuide] = useState(true);
  const [starting, setStarting] = useState(false);

  const chapterIds = useMemo(() => {
    if (scope === 'book') return chapters.map((c) => c.id);
    if (scope === 'choose') return chapters.filter((c) => chosen.has(c.id)).map((c) => c.id);
    return current ? [current.id] : [];
  }, [scope, chapters, chosen, current]);
  // A plan works on whole chapters: a selection of paragraphs is too small a canvas for one.
  useEffect(() => {
    if (planned && scope === 'selection') setScope(current ? 'chapter' : 'book');
    if (level === 'expand' && targetType === 'total' && scope !== 'book') setTargetType('percent');
  }, [planned, level, scope, current, targetType]);

  const words = scope === 'selection' ? (selection?.words ?? 0) : chapters.filter((c) => chapterIds.includes(c.id)).reduce((n, c) => n + c.wordCount, 0);
  const speed = model.state === 'ready' ? model.speed : undefined;
  // A reply repeats the text and adds notes: roughly 1.6 tokens per word of manuscript.
  const estimate = speed ? duration((words * 1.6) / speed) : null;
  const canLoad = hasEngine && !!settings.lastModel;
  const ready = model.state === 'ready' || canLoad;

  const scopeWords = chapters.filter((c) => chapterIds.includes(c.id)).reduce((n, c) => n + c.wordCount, 0);
  const target: ExpansionTarget = targetType === 'total' ? { type: 'total', words: totalWords } : { type: 'percent', percent };
  const adding = level === 'expand' ? wordsToAdd(target, book.wordCount, scopeWords) : 0;
  const capped = level === 'expand' && limits && childrens === 'format' && book.wordCount + adding > limits.maxWords;
  const blocked = level === 'developmental' ? analysed === false : level === 'expand' ? adding < 30 : false;

  const plan = async () => {
    setStarting(true);
    const made = await startPlan(book.id, level === 'expand' ? 'expansion' : 'developmental', {
      strength, chapterIds, useStyleGuide,
      ...(level === 'expand' ? { target, newChapters: newChapters && scope === 'book', ...(limits ? { childrens } : {}) } : {}),
    });
    setStarting(false);
    if (made) {
      notify('success', 'The AI is drawing up a plan. Nothing in the book changes until you approve it.');
      onStarted();
      setReviewTab('plans');
      setView('review');
    }
  };

  const start = async () => {
    if (planned) return plan();
    setStarting(true);
    const job = await startJob({
      bookId: book.id, level, strength, useStyleGuide,
      scope: { chapterIds, ...(scope === 'selection' && selection ? { range: { from: selection.from, to: selection.to } } : {}) },
    });
    setStarting(false);
    if (job) {
      notify('success', 'Editing has started. Suggestions appear in Review as they are ready.');
      onStarted();
      setReviewTab('changes');
      setView('review');
    }
  };

  return (
    <Modal
      title="Improve with AI"
      size="md"
      onClose={onClose}
      footer={
        <>
          <span className="push-left muted">
            {level === 'expand' && adding >= 30
              ? `${formatCount(words)} words, plus about ${formatCount(capped && limits ? Math.max(0, limits.maxWords - book.wordCount) : adding)} new`
              : `${formatCount(words)} words${estimate && !planned ? ` · ${estimate}` : ''}`}
          </span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={<Sparkles size={16} />} disabled={starting || !ready || !chapterIds.length || !words || blocked} onClick={() => void start()} data-testid="improve-start">
            {starting ? 'Starting…' : planned ? 'Make a plan' : 'Start'}
          </Button>
        </>
      }
    >
      <div className="improve">
        <fieldset>
          <legend>What to edit</legend>
          {selection && !planned && (
            <label className="radio-row">
              <input type="radio" name="scope" checked={scope === 'selection'} onChange={() => setScope('selection')} />
              <span>The selected paragraphs <span className="muted">({formatCount(selection.words)} words)</span></span>
            </label>
          )}
          {current && (
            <label className="radio-row">
              <input type="radio" name="scope" checked={scope === 'chapter'} onChange={() => setScope('chapter')} />
              <span>This chapter: {current.title} <span className="muted">({formatCount(current.wordCount)} words)</span></span>
            </label>
          )}
          <label className="radio-row">
            <input type="radio" name="scope" checked={scope === 'book'} onChange={() => setScope('book')} />
            <span>The whole book <span className="muted">({formatCount(book.wordCount)} words)</span></span>
          </label>
          <label className="radio-row">
            <input type="radio" name="scope" checked={scope === 'choose'} onChange={() => setScope('choose')} />
            <span>Chosen chapters</span>
          </label>
          {scope === 'choose' && (
            <div className="chapter-picker">
              {chapters.map((c) => (
                <label key={c.id} className="check-row">
                  <input
                    type="checkbox"
                    checked={chosen.has(c.id)}
                    onChange={(e) => {
                      const next = new Set(chosen);
                      if (e.target.checked) next.add(c.id);
                      else next.delete(c.id);
                      setChosen(next);
                    }}
                  />
                  <span>{c.title} <span className="muted">({formatCount(c.wordCount)})</span></span>
                </label>
              ))}
            </div>
          )}
        </fieldset>

        <fieldset>
          <legend>Kind of edit</legend>
          {EDIT_LEVELS.map((l) => (
            <label key={l.value} className="radio-row">
              <input type="radio" name="level" checked={level === l.value} onChange={() => setLevel(l.value)} />
              <span><strong>{l.label}.</strong> {l.description}</span>
            </label>
          ))}
        </fieldset>

        {level === 'developmental' && (
          <div className={`notice ${analysed === false ? 'notice-warning' : 'notice-info'}`} data-testid="developmental-note">
            {analysed === false ? (
              <>
                A developmental edit starts from the full analysis of the book, and this book does not have one yet.{' '}
                <button className="link-btn inline" onClick={() => { onClose(); setView('analysis'); }}>Open Analysis to run it</button>
              </>
            ) : (
              'The AI turns the findings of the analysis into a list of steps, chapter by chapter. You can change, skip or add steps. Only the steps you approve are carried out, and every change is still yours to accept or reject.'
            )}
          </div>
        )}

        {level === 'expand' && (
          <fieldset data-testid="expand-options">
            <legend>How much longer</legend>
            {limits && (
              <div className="segmented" role="group" aria-label="Kind of expansion">
                <button type="button" className={childrens === 'format' ? 'is-active' : ''} onClick={() => setChildrens('format')}>Stay a {limits.format.toLowerCase()}</button>
                <button type="button" className={childrens === 'chapter-book' ? 'is-active' : ''} onClick={() => { setChildrens('chapter-book'); setScope('book'); setTargetType('total'); setTotalWords(Math.max(totalWords, limits.chapterBook[0])); setNewChapters(true); }} data-testid="extend-chapter-book">
                  Extend to chapter-book length
                </button>
              </div>
            )}
            <label className="radio-row">
              <input type="radio" name="target" checked={targetType === 'total'} disabled={scope !== 'book'} onChange={() => setTargetType('total')} />
              <span className="inline-field">
                Grow the whole book to
                <input className="num-input" type="number" min={0} step={100} value={totalWords} disabled={targetType !== 'total' || scope !== 'book'} aria-label="Target length in words" onChange={(e) => setTotalWords(Math.max(0, Number(e.target.value) || 0))} />
                words <span className="muted">(now {formatCount(book.wordCount)})</span>
              </span>
            </label>
            <label className="radio-row">
              <input type="radio" name="target" checked={targetType === 'percent'} onChange={() => setTargetType('percent')} />
              <span className="inline-field">
                Add
                <input className="num-input" type="number" min={1} max={300} step={5} value={percent} disabled={targetType !== 'percent'} aria-label="Percent to add" onChange={(e) => setPercent(Math.max(1, Math.min(300, Number(e.target.value) || 0)))} />
                % to each chosen chapter
              </span>
            </label>
            {scope === 'book' && (!limits || childrens === 'chapter-book') && (
              <label className="check-row">
                <input type="checkbox" checked={newChapters} onChange={(e) => setNewChapters(e.target.checked)} />
                <span>The plan may propose whole new chapters where the book has a gap</span>
              </label>
            )}
            {capped && limits && (
              <p className="notice notice-warning" data-testid="format-cap">
                A {limits.format.toLowerCase()} (ages {limits.ages}) is usually no longer than {formatCount(limits.maxWords)} words, so the plan stops there. To go further, choose "Extend to chapter-book length".
              </p>
            )}
            {limits && childrens === 'format' && <p className="fine-print">If the book only needs tidying, choose "Line and copy edit" above: it polishes without adding anything.</p>}
            {adding < 30 && <p className="notice notice-warning">That is not longer than the {scope === 'book' ? 'book' : 'chosen chapters'} are now. Set a higher target.</p>}
            <p className="fine-print">
              The AI first proposes where to add what, and how many words, without writing anything. You edit and approve that plan. Length must come from substance: the plan is told not to pad or repeat
              {book.bookType === 'nonfiction' ? ', and never to invent facts. Anything that needs checking is marked [VERIFY].' : '.'}
            </p>
          </fieldset>
        )}

        <fieldset>
          <legend>{planned ? 'How far the plan may go' : 'Strength'}</legend>
          <div className="segmented" role="group" aria-label="Strength">
            {EDIT_STRENGTHS.map((s) => (
              <button key={s.value} type="button" className={strength === s.value ? 'is-active' : ''} onClick={() => setStrength(s.value)} title={s.description}>
                {s.label}
              </button>
            ))}
          </div>
          <p className="fine-print">
            {planned
              ? strength === 'light' ? 'Only the most important changes.' : strength === 'heavy' ? 'A thorough plan that covers everything worth doing.' : 'The changes that matter.'
              : EDIT_STRENGTHS.find((s) => s.value === strength)?.description}
          </p>
        </fieldset>

        <div className="improve-context">
          <p>
            The editor is told the book is {book.bookType === 'children' ? "a children's book" : book.bookType === 'nonfiction' ? 'non-fiction' : 'fiction'}
            {book.language !== 'und' ? ` in ${languageName(book.language)}` : ''}
            {book.instructions.trim() ? ', and follows your instructions for this book.' : '.'}
          </p>
          {settings.styleGuide.trim() && (
            <label className="check-row">
              <input type="checkbox" checked={useStyleGuide} onChange={(e) => setUseStyleGuide(e.target.checked)} />
              <span>Also follow my style guide</span>
            </label>
          )}
        </div>

        <LanguageNotice language={book.language} />
        {model.state === 'ready' ? (
          <p className="notice notice-info">Using {model.name}{model.speed ? ` (${Math.round(model.speed)} tokens per second)` : ''}. The book is not changed: you review every suggestion first.</p>
        ) : canLoad ? (
          <p className="notice notice-info">The AI model will be loaded first, which can take up to a minute.</p>
        ) : (
          <p className="notice notice-warning">
            No AI model is set up yet.{' '}
            <button className="link-btn" onClick={() => { onClose(); setView('settings'); }}>Open Settings to set one up</button>
          </p>
        )}
      </div>
    </Modal>
  );
}
