import { AlertTriangle, Check, CircleHelp, ClipboardList, Pause, Play, Plus, Sparkles, Square, Trash2, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAi } from '../../app/ai';
import { useApp } from '../../app/context';
import { developmentalKinds, expansionKinds, ITEM_KINDS, type ItemKind } from '../../core/edit/expand';
import type { Book, ChapterHead } from '../../core/model/book';
import { formatCount } from '../../core/text/words';
import type { Plan, PlanItem } from '../../data/plans';
import { Button, ConfirmDialog, EmptyState, Pill, Spinner } from '../../ui/components';
import { formatDateTime } from '../../ui/format';

const START = '__start__';

function duration(seconds: number): string {
  if (seconds < 90) return `about ${Math.max(10, Math.round(seconds / 10) * 10)} seconds`;
  if (seconds < 5400) return `about ${Math.round(seconds / 60)} minutes`;
  return `about ${(seconds / 3600).toFixed(1)} hours`;
}

/** The strip that shows a plan being drawn up, with pause, resume and stop. */
function PlanningStrip({ plan }: { plan: Plan }) {
  const { runner } = useAi();
  const active = plan.status === 'running' || plan.status === 'queued';
  const percent = plan.words ? Math.round((plan.wordsDone / plan.words) * 100) : 0;
  const done = plan.tasksDone + plan.tasksFailed;
  return (
    <div className={`job-strip job-${plan.status}`} data-testid="plan-strip" data-status={plan.status}>
      <div className="job-line">
        <strong>{plan.kind === 'expansion' ? 'Planning the expansion' : 'Planning the developmental edit'}</strong>
        <span className="muted">
          {plan.status === 'running' && `Step ${Math.min(done + 1, plan.tasks)} of ${plan.tasks}`}
          {plan.status === 'queued' && 'Waiting to start'}
          {plan.status === 'paused' && `On hold after ${done} of ${plan.tasks} steps`}
          {plan.model && ` · ${plan.model}`}
        </span>
        <span className="grow" />
        {active && <Button size="sm" icon={<Pause size={14} />} onClick={() => void runner.pause(plan.id)}>Pause</Button>}
        {plan.status === 'paused' && <Button size="sm" variant="primary" icon={<Play size={14} />} onClick={() => void runner.resume(plan.id)}>Resume</Button>}
        <Button size="sm" icon={<Square size={13} />} onClick={() => void runner.cancel(plan.id)}>Stop here</Button>
      </div>
      <div className="progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Planning progress">
        <div style={{ width: `${percent}%` }} />
      </div>
      {plan.error && plan.status === 'paused' && <p className="job-problem"><AlertTriangle size={14} /> {plan.error}</p>}
      <p className="fine-print">Steps appear below as the AI proposes them. Nothing is written until you approve the plan.</p>
    </div>
  );
}

interface ItemProps {
  item: PlanItem;
  plan: Plan;
  kinds: ItemKind[];
  heads: ChapterHead[];
  editable: boolean;
  onChange(patch: Parameters<ReturnType<typeof useAi>['plans']['updateItem']>[1]): void;
  onRemove(): void;
}

/** One step of a plan. Text boxes save when you leave them. */
function ItemCard({ item, plan, kinds, heads, editable, onChange, onRemove }: ItemProps) {
  const [detail, setDetail] = useState(item.detail);
  const [title, setTitle] = useState(item.title);
  const [words, setWords] = useState(String(item.words));
  const [answer, setAnswer] = useState(item.answer);
  useEffect(() => setDetail(item.detail), [item.detail]);
  useEffect(() => setTitle(item.title), [item.title]);
  useEffect(() => setWords(String(item.words)), [item.words]);
  useEffect(() => setAnswer(item.answer), [item.answer]);
  const skipped = item.status === 'skipped';
  const expansion = plan.kind === 'expansion';
  const label = ITEM_KINDS[item.kind].label;

  return (
    <li className={`plan-item ${skipped ? 'is-skipped' : ''}`} data-testid="plan-item" data-kind={item.kind} data-status={item.status}>
      <div className="plan-item-head">
        {editable && item.kind !== 'chapter' && item.kind !== 'move' ? (
          <select value={item.kind} aria-label="Kind of step" onChange={(e) => onChange({ kind: e.target.value as ItemKind })} disabled={skipped}>
            {kinds.filter((k) => k !== 'chapter' && k !== 'move').map((k) => <option key={k} value={k}>{ITEM_KINDS[k].label}</option>)}
          </select>
        ) : (
          <strong>{label}</strong>
        )}
        {item.source === 'you' && <Pill>Yours</Pill>}
        {item.status === 'written' && <Pill tone="success">Written: {formatCount(item.written)} words</Pill>}
        {item.status === 'approved' && <Pill tone="accent">{expansion ? 'Waiting to be written' : 'Approved'}</Pill>}
        {skipped && <Pill>Skipped</Pill>}
        {item.anchor && <span className="muted plan-place">after “{item.anchor}…”</span>}
        {item.kind === 'move' && item.moveAfter !== null && (
          <span className="muted plan-place">to {item.moveAfter === '' ? 'the start of the book' : `after “${heads.find((h) => h.id === item.moveAfter)?.title ?? 'a chapter that is gone'}”`}</span>
        )}
        <span className="grow" />
        {expansion && (
          <label className="plan-words">
            <input className="num-input" type="number" min={30} step={10} value={words} disabled={!editable || skipped} aria-label="Words to add" onChange={(e) => setWords(e.target.value)} onBlur={() => Number(words) !== item.words && onChange({ words: Number(words) || 0 })} />
            <span className="muted">words</span>
          </label>
        )}
        {editable && (
          <>
            {skipped
              ? <Button size="sm" variant="ghost" icon={<Undo2 size={14} />} onClick={() => onChange({ status: 'proposed' })}>Bring back</Button>
              : <Button size="sm" variant="ghost" onClick={() => onChange({ status: 'skipped' })} data-testid="plan-skip">Skip</Button>}
            {item.source === 'you' && <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} onClick={onRemove}>Remove</Button>}
          </>
        )}
      </div>
      {item.kind === 'chapter' && (
        <label className="plan-field">
          <span className="muted">Title</span>
          <input value={title} disabled={!editable || skipped} aria-label="Title of the new chapter" onChange={(e) => setTitle(e.target.value)} onBlur={() => title !== item.title && onChange({ title })} />
        </label>
      )}
      <textarea
        rows={2}
        value={detail}
        disabled={!editable || skipped}
        aria-label={`What to do: ${label}`}
        onChange={(e) => setDetail(e.target.value)}
        onBlur={() => detail !== item.detail && onChange({ detail })}
      />
      {item.why && <p className="fine-print">Why: {item.why}</p>}
      {item.question && (
        <div className="plan-question">
          <p><CircleHelp size={14} /> <strong>The AI asks:</strong> {item.question}</p>
          <input value={answer} disabled={!editable || skipped} aria-label="Your answer" placeholder="Your answer (optional). It is passed on when this step is carried out." onChange={(e) => setAnswer(e.target.value)} onBlur={() => answer !== item.answer && onChange({ answer })} />
        </div>
      )}
    </li>
  );
}

/**
 * Plans for developmental edits and expansions. The AI proposes, the
 * publisher disposes: every step can be reworded, resized, skipped or
 * replaced before anything is written.
 */
export function PlanPanel({ book, heads, onImprove }: { book: Book; heads: ChapterHead[]; onImprove(): void }) {
  const { reportError, notify } = useApp();
  const { plans, approvePlan, suggestionsVersion, touchSuggestions, setReviewTab, canRunAi, model } = useAi();
  const [list, setList] = useState<Plan[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [items, setItems] = useState<PlanItem[]>([]);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ chapterId: '', kind: '' as ItemKind | '', detail: '', title: '', words: 150 });
  const [approving, setApproving] = useState(false);
  const [discarding, setDiscarding] = useState(false);

  const load = useCallback(async () => {
    const all = await plans.list(book.id);
    setList(all);
    const current = all.find((p) => p.id === selected) ?? all[0] ?? null;
    setSelected(current?.id ?? null);
    setItems(current ? await plans.items(current.id) : []);
  }, [plans, book.id, selected]);

  useEffect(() => {
    load().catch((e) => reportError('review', e, 'The plans could not be loaded.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id, selected, suggestionsVersion]);

  const plan = list?.find((p) => p.id === selected) ?? null;
  const kinds = useMemo(() => (plan?.kind === 'expansion' ? expansionKinds(book.bookType, true) : developmentalKinds(book.bookType)), [plan?.kind, book.bookType]);
  const order = useMemo(() => new Map(heads.map((h, index) => [h.id, index])), [heads]);
  const groups = useMemo(() => {
    const map = new Map<string, PlanItem[]>();
    for (const item of items) {
      // A new chapter is listed where it would go: after the chapter it follows.
      const key = item.kind === 'chapter' ? `new:${item.chapterId ?? START}:${item.id}` : (item.chapterId ?? START);
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    const position = (key: string) => {
      const [first, second] = key.split(':');
      const id = first === 'new' ? second : first;
      return (id === START ? -1 : (order.get(id) ?? 9999)) + (first === 'new' ? 0.5 : 0);
    };
    return [...map.entries()].sort((a, b) => position(a[0]) - position(b[0]));
  }, [items, order]);

  if (list === null) return <div className="review-scroll"><Spinner label="Loading plans…" /></div>;

  if (!plan) {
    return (
      <div className="review-scroll">
        <EmptyState icon={<ClipboardList size={30} />} title="No plan yet" action={<Button variant="primary" icon={<Sparkles size={16} />} onClick={onImprove}>Improve with AI</Button>}>
          A developmental edit and "Expand and lengthen" both begin with a plan. Choose one of them under "Improve with AI". The AI proposes the steps, you change and approve them, and only then is anything written.
        </EmptyState>
      </div>
    );
  }

  const planning = plan.phase === 'planning';
  const editable = plan.phase === 'review';
  const live = items.filter((i) => i.status !== 'skipped');
  const totalWords = live.reduce((n, i) => n + i.words, 0);
  const writtenWords = items.reduce((n, i) => n + i.written, 0);
  const asked = plan.options.addWords ?? 0;
  const speed = model.state === 'ready' ? model.speed : undefined;
  const chapterCount = new Set(live.filter((i) => i.kind !== 'chapter').map((i) => i.chapterId)).size;

  const change = async (item: PlanItem, patch: Parameters<typeof plans.updateItem>[1]) => {
    try {
      await plans.updateItem(item.id, patch);
      await load();
    } catch (e) {
      reportError('review', e, 'The step could not be changed.');
    }
  };

  const add = async () => {
    const kind = (draft.kind || kinds[0]) as ItemKind;
    try {
      await plans.addItem(plan.id, { chapterId: draft.chapterId === START ? null : draft.chapterId || heads[0]?.id || null, kind, title: kind === 'chapter' ? draft.title : '', detail: draft.detail.trim(), words: plan.kind === 'expansion' ? draft.words : 0 });
      setAdding(false);
      setDraft({ chapterId: '', kind: '', detail: '', title: '', words: 150 });
      await load();
    } catch (e) {
      reportError('review', e, 'The step could not be added.');
    }
  };

  const approve = async () => {
    setApproving(true);
    const job = await approvePlan(plan.id);
    setApproving(false);
    if (job) {
      notify('success', plan.kind === 'expansion' ? 'Writing has started. New text appears under "Suggested changes" for you to accept or reject.' : 'The edit has started. Changes appear under "Suggested changes" for you to accept or reject.');
      setReviewTab('changes');
    } else await load();
  };

  return (
    <div className="review-scroll plan-panel" data-testid="plan-panel" data-phase={plan.phase}>
      <div className="plan-top">
        {list.length > 1 ? (
          <select value={plan.id} aria-label="Plan" onChange={(e) => setSelected(e.target.value)}>
            {list.map((p) => (
              <option key={p.id} value={p.id}>
                {p.kind === 'expansion' ? 'Expansion' : 'Developmental edit'}, {formatDateTime(p.createdAt)}{p.phase === 'approved' ? ' (approved)' : ''}
              </option>
            ))}
          </select>
        ) : (
          <h2>{plan.kind === 'expansion' ? 'Expansion plan' : 'Developmental plan'}</h2>
        )}
        <span className="grow" />
        {editable && <Button icon={<Plus size={15} />} onClick={() => { setDraft((d) => ({ ...d, chapterId: heads.find((h) => plan.options.chapterIds.includes(h.id))?.id ?? heads[0]?.id ?? '' })); setAdding(true); }} data-testid="plan-add">Add a step</Button>}
        {plan.phase !== 'approved' && <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => setDiscarding(true)}>Discard the plan</Button>}
        {editable && (
          <Button variant="primary" icon={<Check size={16} />} disabled={approving || !live.length || !canRunAi} title={canRunAi ? undefined : 'Set up an AI model under Settings first.'} onClick={() => void approve()} data-testid="plan-approve">
            {approving ? 'Starting…' : plan.kind === 'expansion' ? `Approve and write ${live.length} addition${live.length === 1 ? '' : 's'}` : `Approve and carry out ${live.length} step${live.length === 1 ? '' : 's'}`}
          </Button>
        )}
      </div>

      {planning && <PlanningStrip plan={plan} />}

      <p className="plan-summary" data-testid="plan-summary">
        {plan.kind === 'expansion' ? (
          <>
            {plan.phase === 'approved' ? 'Approved' : 'So far the plan adds'} about <strong>{formatCount(totalWords)} words</strong> in {live.length} place{live.length === 1 ? '' : 's'}: from {formatCount(book.wordCount)} to about {formatCount(book.wordCount + (plan.phase === 'approved' ? Math.max(0, totalWords - writtenWords) : totalWords))} words.
            {' '}You asked for {formatCount(asked)} more.
            {editable && asked > 0 && totalWords < asked * 0.75 && ' The AI found fewer places worth adding to than the target needs. Raise the word counts, add steps of your own, or accept a shorter book rather than padding.'}
            {plan.options.cappedAt && ` The target was held to ${formatCount(plan.options.cappedAt)} words, the usual limit for this kind of children's book.`}
            {editable && speed && totalWords > 0 && ` Writing will take ${duration((totalWords * 1.7) / speed)}.`}
          </>
        ) : (
          <>
            {live.length} step{live.length === 1 ? '' : 's'} in {chapterCount} chapter{chapterCount === 1 ? '' : 's'}, drawn from the analysis of the book.
            {editable && ' Chapters without an approved step are left untouched.'}
          </>
        )}
      </p>
      {plan.phase === 'approved' && (
        <p className="notice notice-info">
          This plan was approved on {formatDateTime(plan.finishedAt ?? plan.createdAt)} and is kept here as a record.{' '}
          <button className="link-btn inline" onClick={() => setReviewTab('changes')}>See what it produced under "Suggested changes"</button>
        </p>
      )}
      {plan.tasksFailed > 0 && !planning && (
        <p className="notice notice-warning">For {plan.tasksFailed} part{plan.tasksFailed === 1 ? '' : 's'} of the book the model gave no usable proposal, so the plan has no steps there. You can add your own.</p>
      )}
      {editable && items.length === 0 && (
        <p className="notice notice-info">The AI proposed nothing. That can be the right answer for a book that is already in good shape. You can still add steps of your own.</p>
      )}

      {adding && (
        <div className="card plan-add-form" data-testid="plan-add-form">
          <h3>A step of your own</h3>
          <div className="form-grid">
            <label className="field">
              <span className="field-label">{(draft.kind || kinds[0]) === 'chapter' ? 'New chapter after' : 'Chapter'}</span>
              <select value={draft.chapterId} onChange={(e) => setDraft({ ...draft, chapterId: e.target.value })}>
                {(draft.kind || kinds[0]) === 'chapter' && <option value={START}>The start of the book</option>}
                {heads.map((h) => <option key={h.id} value={h.id}>{h.title}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Kind</span>
              <select value={draft.kind || kinds[0]} onChange={(e) => setDraft({ ...draft, kind: e.target.value as ItemKind })}>
                {kinds.filter((k) => k !== 'move').map((k) => <option key={k} value={k}>{ITEM_KINDS[k].label}</option>)}
              </select>
            </label>
            {(draft.kind || kinds[0]) === 'chapter' && (
              <label className="field span-2">
                <span className="field-label">Title of the new chapter</span>
                <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
              </label>
            )}
            <label className="field span-2">
              <span className="field-label">What should be done</span>
              <textarea rows={3} value={draft.detail} onChange={(e) => setDraft({ ...draft, detail: e.target.value })} placeholder={plan.kind === 'expansion' ? 'For example: a scene in which Mara visits the chandlery and hears what the village says about her grandfather.' : 'For example: move the reveal to the end of the chapter and build up to it.'} data-testid="plan-add-detail" />
            </label>
            {plan.kind === 'expansion' && (
              <label className="field">
                <span className="field-label">About how many words</span>
                <input className="num-input" type="number" min={30} step={10} value={draft.words} onChange={(e) => setDraft({ ...draft, words: Number(e.target.value) || 0 })} />
              </label>
            )}
          </div>
          {plan.kind === 'expansion' && (draft.kind || kinds[0]) !== 'chapter' && <p className="fine-print">Your addition goes at the end of the chapter you choose. You can move the text once it is written.</p>}
          <div className="row-start">
            <Button variant="primary" disabled={draft.detail.trim().length < 5} onClick={() => void add()} data-testid="plan-add-save">Add to the plan</Button>
            <Button onClick={() => setAdding(false)}>Cancel</Button>
          </div>
        </div>
      )}

      {groups.map(([key, group]) => {
        const isNew = key.startsWith('new:');
        const id = isNew ? key.split(':')[1] : key;
        const head = heads.find((h) => h.id === id);
        const words = group.filter((i) => i.status !== 'skipped').reduce((n, i) => n + i.words, 0);
        return (
          <section key={key} className="plan-group">
            <header>
              <h3>{isNew ? `New chapter ${id === START ? 'at the start of the book' : `after “${head?.title ?? 'a chapter that is gone'}”`}` : (head?.title ?? 'A chapter that is no longer in the book')}</h3>
              {plan.kind === 'expansion' && <span className="muted">+{formatCount(words)} words{!isNew && head ? ` (now ${formatCount(head.wordCount)})` : ''}</span>}
            </header>
            <ul>
              {group.map((item) => (
                <ItemCard key={item.id} item={item} plan={plan} kinds={kinds} heads={heads} editable={editable} onChange={(patch) => void change(item, patch)} onRemove={() => void plans.removeItem(item.id).then(load)} />
              ))}
            </ul>
          </section>
        );
      })}

      {discarding && (
        <ConfirmDialog
          title="Discard this plan?"
          message="The plan and its steps are deleted. The book is not affected."
          confirmLabel="Discard"
          danger
          onConfirm={() => {
            setDiscarding(false);
            void plans.discard(plan.id).then(() => { setSelected(null); touchSuggestions(); }).catch((e) => reportError('review', e));
          }}
          onCancel={() => setDiscarding(false)}
        />
      )}
    </div>
  );
}
