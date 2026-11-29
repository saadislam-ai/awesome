import { ArrowRightLeft, ClipboardCheck, Gavel, RotateCcw, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAi } from '../../app/ai';
import { useApp } from '../../app/context';
import { DECISIONS, type Book, type Decision } from '../../core/model/book';
import { EFFORT_LABELS, RECOMMENDATION_LABELS, type Assessment, type AssessmentNumbers, type Effort, type Recommendation } from '../../core/submission/assess';
import type { SubmissionEvent } from '../../data/submissions';
import { Button, ConfirmDialog, Pill, Spinner } from '../../ui/components';
import { formatDate, formatDateTime } from '../../ui/format';

const DECISION_FOR: Record<Recommendation, Decision> = { accept: 'accept', revise: 'needs_work', decline: 'decline' };
const RECOMMENDATION_TONE: Record<Recommendation, 'success' | 'warning' | 'danger'> = { accept: 'success', revise: 'warning', decline: 'danger' };

/** A text box that keeps what is typed and saves when it is left. `lines` treats each line as one entry of a list. */
function Saved({ label, value, rows = 3, onSave }: { label: string; value: string; rows?: number; onSave(next: string): void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <textarea rows={rows} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => text.trim() !== value.trim() && onSave(text.trim())} />
    </label>
  );
}

function Numbers({ numbers, effort }: { numbers: AssessmentNumbers; effort?: Effort }) {
  return (
    <section className="card" data-testid="assessment-numbers">
      <h2>By the numbers</h2>
      <p className="muted">Counted from the manuscript and its analysis, without any AI judgement.</p>
      <dl className="facts wide-facts">
        <div><dt>Length</dt><dd>{numbers.length.note}{numbers.length.range && ' These are common ranges, not rules.'}</dd></div>
        <div><dt>Editing effort</dt><dd><strong>{EFFORT_LABELS[numbers.effort]}</strong>{effort && effort !== numbers.effort ? ` by the numbers. The assessment above says ${EFFORT_LABELS[effort].toLowerCase()}: look at why they differ.` : ''}</dd></div>
        {numbers.effortReasons.map((reason, index) => <div key={index}><dt /><dd>{reason}</dd></div>)}
      </dl>
    </section>
  );
}

/**
 * The assessment of a manuscript from a new author, the publisher's
 * decision, and the record of what has happened to the submission.
 */
export function AssessmentPanel({ book, onLetter }: { book: Book; onLetter(): void }) {
  const { reportError, refreshBooks, notify } = useApp();
  const { submissions, provider, canRunAi, startAnalysis, suggestionsVersion, touchSuggestions, allowFor } = useAi();
  const [assessment, setAssessment] = useState<Assessment | null | undefined>(undefined);
  const [numbers, setNumbers] = useState<AssessmentNumbers | null>(null);
  const [events, setEvents] = useState<SubmissionEvent[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const load = useCallback(async () => {
    const [stored, counted, history, can] = await Promise.all([submissions.getAssessment(book.id), submissions.numbers(book.id), submissions.events(book.id), submissions.canAssess(book.id)]);
    setAssessment(stored);
    setNumbers(counted);
    setEvents(history);
    setReady(can);
  }, [submissions, book.id]);

  useEffect(() => {
    load().catch((e) => reportError('submission', e, 'The assessment could not be loaded.'));
  }, [load, suggestionsVersion, book.updatedAt, reportError]);

  const decide = async (decision: Decision) => {
    try {
      await submissions.setDecision(book.id, decision);
      await Promise.all([refreshBooks(), load()]);
    } catch (e) {
      reportError('submission', e, 'The decision could not be saved.');
    }
  };

  const assess = async () => {
    setConfirm(false);
    if (!provider || !(await allowFor(book.id))) return;
    setBusy(true);
    try {
      await submissions.assess(book.id, provider);
      await load();
      touchSuggestions();
      notify('success', 'The assessment is ready.');
    } catch (e) {
      reportError('submission', e, 'The assessment could not be written.');
    } finally {
      setBusy(false);
    }
  };

  const change = async (patch: Parameters<typeof submissions.updateAssessment>[1]) => {
    try {
      setAssessment(await submissions.updateAssessment(book.id, patch));
    } catch (e) {
      reportError('submission', e, 'The change could not be saved.');
    }
  };

  if (assessment === undefined) return <Spinner label="Loading the assessment…" />;
  const decision = book.decision ?? 'under_review';
  const lines = (text: string) => text.split('\n').map((line) => line.replace(/^[-•]\s*/, '').trim()).filter(Boolean);

  return (
    <>
      <section className="card decision-card" data-testid="decision-card">
        <div className="decision-row">
          <h2><Gavel size={18} /> Your decision</h2>
          <div className="segmented" role="group" aria-label="Decision">
            {DECISIONS.map((d) => (
              <button key={d.value} type="button" className={decision === d.value ? 'is-active' : ''} aria-pressed={decision === d.value} onClick={() => void decide(d.value)} data-testid={`decide-${d.value}`}>
                {d.label}
              </button>
            ))}
          </div>
          <span className="grow" />
          {decision !== 'under_review' && <Button size="sm" onClick={onLetter}>Write to the author</Button>}
          {decision === 'accept' && book.category === 'submission' && (
            <Button
              size="sm"
              variant="primary"
              icon={<ArrowRightLeft size={14} />}
              onClick={async () => {
                await submissions.moveToMyBooks(book.id);
                await refreshBooks();
                notify('success', `"${book.title}" is now on your My Books shelf. Its assessment and letters stay with it.`);
              }}
              data-testid="move-to-mine"
            >
              Move to My Books
            </Button>
          )}
        </div>
        <p className="fine-print">
          {book.author || 'Unknown author'}{book.authorContact ? ` · ${book.authorContact}` : ''}{book.receivedAt ? ` · received ${formatDate(book.receivedAt)}` : ''}. The decision is yours: the assessment below is advice.
        </p>
      </section>

      {!assessment && (
        <section className="card" data-testid="assessment-empty">
          <h2><ClipboardCheck size={18} /> Submission assessment</h2>
          <p>
            An overall score, strengths and weaknesses, notes on genre and readership, how much editing the manuscript would need, and a recommendation.
            It is drawn from the full analysis, so the AI reads the whole manuscript first.
          </p>
          {busy ? (
            <Spinner label="The AI is writing the assessment…" />
          ) : ready ? (
            <div className="row-start">
              <Button variant="primary" icon={<Sparkles size={16} />} disabled={!provider} onClick={() => void assess()} data-testid="assess">Write the assessment</Button>
              {!provider && <span className="muted">Load an AI model in Settings first.</span>}
            </div>
          ) : (
            <div className="row-start">
              <Button variant="primary" icon={<Sparkles size={16} />} disabled={!canRunAi} onClick={() => void startAnalysis(book.id, true)} data-testid="assess-analyse">Run the full analysis and assess</Button>
              <span className="muted">{canRunAi ? 'The assessment is written at the end of the analysis.' : 'Set up an AI model under Settings first.'}</span>
            </div>
          )}
        </section>
      )}

      {assessment && (
        <section className="card assessment" data-testid="submission-assessment">
          <div className="assessment-head">
            <div className="score-box">
              <label>
                <span className="stat-label">Overall score</span>
                <span className="score-value">
                  <input className="num-input score-input" type="number" min={1} max={100} defaultValue={assessment.score} key={assessment.score} aria-label="Overall score out of 100" onBlur={(e) => Number(e.target.value) !== assessment.score && void change({ score: Number(e.target.value) })} />
                  <span className="muted">/ 100</span>
                </span>
              </label>
            </div>
            <div className="assessment-verdict">
              <div className="decision-row">
                <Pill tone={RECOMMENDATION_TONE[assessment.recommendation]}>Recommendation: {RECOMMENDATION_LABELS[assessment.recommendation]}</Pill>
                <Pill>Editing effort: {EFFORT_LABELS[assessment.effort]}</Pill>
                {assessment.edited && <Pill tone="accent">Edited by you</Pill>}
                <span className="grow" />
                {DECISION_FOR[assessment.recommendation] !== decision && (
                  <Button size="sm" onClick={() => void decide(DECISION_FOR[assessment.recommendation])} data-testid="use-recommendation">Use this as my decision</Button>
                )}
              </div>
              <p data-testid="assessment-reason">{assessment.reason}</p>
            </div>
          </div>

          <Saved label="Verdict" value={assessment.verdict} onSave={(verdict) => void change({ verdict })} />
          <div className="form-grid">
            <Saved label="Strengths (one per line)" rows={5} value={assessment.strengths.join('\n')} onSave={(text) => void change({ strengths: lines(text) })} />
            <Saved label="Weaknesses (one per line, most serious first)" rows={5} value={assessment.weaknesses.join('\n')} onSave={(text) => void change({ weaknesses: lines(text) })} />
          </div>
          <Saved label="Genre, readership and fit with your list" rows={4} value={assessment.market} onSave={(market) => void change({ market })} />
          <div className="form-grid">
            <label className="field">
              <span className="field-label">Recommendation</span>
              <select value={assessment.recommendation} onChange={(e) => void change({ recommendation: e.target.value as Recommendation })} aria-label="Recommendation">
                {(Object.keys(RECOMMENDATION_LABELS) as Recommendation[]).map((r) => <option key={r} value={r}>{RECOMMENDATION_LABELS[r]}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Editing effort</span>
              <select value={assessment.effort} onChange={(e) => void change({ effort: e.target.value as Effort })} aria-label="Editing effort">
                {(Object.keys(EFFORT_LABELS) as Effort[]).map((r) => <option key={r} value={r}>{EFFORT_LABELS[r]}</option>)}
              </select>
              {assessment.effortReason && <span className="field-hint">{assessment.effortReason}</span>}
            </label>
          </div>
          <p className="fine-print">
            Written by {assessment.model || 'the AI'} on {formatDateTime(assessment.createdAt)}, from the analysis of the manuscript. It is one reader's opinion, and the model knows nothing of today's market or sales.
            Every field can be changed, and what you change is what letters and reports use.
          </p>
          <div className="row-start">
            {busy ? <Spinner label="The AI is writing the assessment…" /> : (
              <Button size="sm" icon={<RotateCcw size={14} />} disabled={!provider || !ready} title={provider ? undefined : 'Load an AI model in Settings first.'} onClick={() => (assessment.edited ? setConfirm(true) : void assess())} data-testid="assess-again">
                Write it again
              </Button>
            )}
          </div>
        </section>
      )}

      {numbers && <Numbers numbers={numbers} effort={assessment?.effort} />}

      {events.length > 0 && (
        <section className="card" data-testid="submission-record">
          <h2>Record</h2>
          <ul className="record">
            {events.map((event) => (
              <li key={event.id}><span className="muted">{formatDateTime(event.ts)}</span> {event.kind === 'decision' ? `Decision: ${event.detail}` : event.detail}</li>
            ))}
          </ul>
        </section>
      )}

      {confirm && (
        <ConfirmDialog
          title="Write the assessment again?"
          message="You have changed this assessment by hand. A new one replaces it, including your changes."
          confirmLabel="Write it again"
          onConfirm={() => void assess()}
          onCancel={() => setConfirm(false)}
        />
      )}
    </>
  );
}
