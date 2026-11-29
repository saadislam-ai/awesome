import { Moon, Square } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useAi } from '../../app/ai';
import { useApp } from '../../app/context';
import { cloudHost } from '../../core/ai/cloud';
import { EDIT_STRENGTHS, type EditStrength } from '../../core/edit/types';
import { formatCount } from '../../core/text/words';
import { BATCH_TASKS, type Batch, type BatchItemState, type BatchTask } from '../../data/batch';
import { Button, Modal, Pill } from '../../ui/components';
import { formatBytes, formatDateTime } from '../../ui/format';

const STATE_LABEL: Record<BatchItemState, string> = { waiting: 'Waiting', working: 'Working', done: 'Done', 'on-hold': 'On hold', skipped: 'Left out' };
const STATE_TONE: Record<BatchItemState, 'neutral' | 'accent' | 'success' | 'warning'> = { waiting: 'neutral', working: 'accent', done: 'success', 'on-hold': 'warning', skipped: 'warning' };

function duration(seconds: number): string {
  if (seconds < 5400) return `about ${Math.max(1, Math.round(seconds / 60))} minutes`;
  return `about ${(seconds / 3600).toFixed(1)} hours`;
}

function Progress({ batch }: { batch: Batch }) {
  const { openBook, setView } = useApp();
  const { setReviewTab } = useAi();
  return (
    <ul className="batch-items" data-testid="batch-items">
      {batch.items.map((item) => (
        <li key={item.bookId} data-state={item.state}>
          <Pill tone={STATE_TONE[item.state]}>{STATE_LABEL[item.state]}</Pill>
          <span className="batch-title">
            <strong>{item.title}</strong>
            <span className="muted"> · {BATCH_TASKS.find((t) => t.value === item.task)?.label} · {formatCount(item.words)} words</span>
            {item.note && <span className="batch-note">{item.note}</span>}
          </span>
          {item.state === 'done' && (
            <Button
              size="sm"
              onClick={async () => {
                await openBook(item.bookId);
                setReviewTab('changes');
                setView(item.task === 'analysis' ? 'analysis' : 'review');
              }}
            >
              Open
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * The overnight run: choose books and what to do with each, press start,
 * and leave the computer to it. The run uses the largest model you have
 * (or the one you pick), keeps the computer awake, and carries on by
 * itself if the app is restarted.
 */
export function BatchDialog({ onClose }: { onClose(): void }) {
  const { books } = useApp();
  const { batch, startBatch, stopBatch, models, settings, hardware, hasEngine, cloudKey, model } = useAi();
  const cloud = settings.mode === 'cloud';
  const usable = useMemo(() => [...models].filter((m) => !m.problem).sort((a, b) => b.sizeBytes - a.sizeBytes), [models]);
  const [chosen, setChosen] = useState<Record<string, BatchTask>>({});
  const [task, setTask] = useState<BatchTask>('analysis');
  const [strength, setStrength] = useState<EditStrength>('medium');
  const [modelPath, setModelPath] = useState(() => (settings.overnightModel && usable.some((m) => m.path === settings.overnightModel) ? settings.overnightModel : (usable[0]?.path ?? '')));
  const [starting, setStarting] = useState(false);
  const [again, setAgain] = useState(false);

  const running = batch?.state === 'running';
  const list = useMemo(() => [...books].sort((a, b) => a.title.localeCompare(b.title)), [books]);
  const picked = list.filter((b) => chosen[b.id]);
  const words = picked.reduce((n, b) => n + b.wordCount, 0);
  const speed = settings.speeds[modelPath];
  // An analysis reads the text once. An edit reads it and writes it back. Both, when both are asked for.
  const tokens = picked.reduce((n, b) => n + b.wordCount * ({ analysis: 0.5, proofread: 1.6, line: 1.6, 'analysis+line': 2.1 } as const)[chosen[b.id]], 0);
  // Without the built-in engine (a server of your own is connected instead), the run uses that server.
  const ownServer = !cloud && !hasEngine;
  const ready = cloud ? cloudKey : ownServer ? model.state === 'ready' : !!modelPath;
  const vram = hardware?.gpus[0]?.vramBytes ?? 0;

  const start = async () => {
    setStarting(true);
    const started = await startBatch({ books: picked.map((b) => ({ bookId: b.id, task: chosen[b.id] })), model: modelPath, strength, useStyleGuide: true });
    setStarting(false);
    if (started) setAgain(false);
  };

  const showSetup = !running && (again || !batch);

  return (
    <Modal
      title="Overnight run"
      size="lg"
      onClose={onClose}
      footer={
        running ? (
          <>
            <span className="push-left muted">You can close this window and the lid of the screen. The computer is kept awake until the run ends.</span>
            <Button icon={<Square size={14} />} onClick={() => void stopBatch()} data-testid="batch-stop">Stop the run</Button>
            <Button variant="primary" onClick={onClose}>Close</Button>
          </>
        ) : showSetup ? (
          <>
            <span className="push-left muted" data-testid="batch-estimate">
              {picked.length ? `${picked.length} book${picked.length === 1 ? '' : 's'}, ${formatCount(words)} words${speed && !cloud ? ` · ${duration(tokens / speed)}` : ''}` : 'Choose the books for the run.'}
            </span>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" icon={<Moon size={16} />} disabled={starting || !picked.length || !ready} onClick={() => void start()} data-testid="batch-start">
              {starting ? 'Starting…' : 'Start the overnight run'}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => setAgain(true)} data-testid="batch-new">Plan a new run</Button>
            <Button variant="primary" onClick={onClose}>Close</Button>
          </>
        )
      }
    >
      <div className="setup-scroll batch" data-testid="batch-dialog" data-state={running ? 'running' : showSetup ? 'setup' : 'report'}>
        {running && batch && (
          <>
            <p>
              Started {formatDateTime(batch.startedAt)} with <strong>{batch.modelName || 'the loaded model'}</strong>. Books are worked through one after another. Results wait for you in Analysis and Review: nothing in any book is changed.
            </p>
            <Progress batch={batch} />
          </>
        )}

        {!running && !showSetup && batch && (
          <>
            <p data-testid="batch-report">
              The run that started {formatDateTime(batch.startedAt)} {batch.state === 'stopped' ? 'was stopped' : 'finished'}{batch.finishedAt ? ` ${formatDateTime(batch.finishedAt)}` : ''}, using {batch.modelName || 'the loaded model'}.
            </p>
            <Progress batch={batch} />
          </>
        )}

        {showSetup && (
          <>
            <p className="muted">
              Whole-book jobs for several books, worked through unattended. Start it when you leave: the app keeps the computer awake, and if it is restarted the run carries on where it stopped.
              Everything it produces waits for your review. Nothing in any book is changed.
            </p>
            <div className="batch-options">
              <label className="field">
                <span className="field-label">What to do with each book</span>
                <select value={task} onChange={(e) => { const next = e.target.value as BatchTask; setTask(next); setChosen((c) => Object.fromEntries(Object.keys(c).map((id) => [id, next]))); }} aria-label="Task for each book">
                  {BATCH_TASKS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
                <span className="field-hint">{BATCH_TASKS.find((t) => t.value === task)?.description}</span>
              </label>
              {task !== 'analysis' && (
                <label className="field">
                  <span className="field-label">Strength of the edit</span>
                  <select value={strength} onChange={(e) => setStrength(e.target.value as EditStrength)} aria-label="Strength">
                    {EDIT_STRENGTHS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </label>
              )}
              {cloud ? (
                <p className="notice notice-warning">
                  Cloud mode is on: the run sends each chosen book to {cloudHost(settings.cloud) || 'the cloud provider'}. You are asked about each book that you have not sent there before. Locked books are left out.
                </p>
              ) : ownServer ? (
                <p className="notice notice-info" data-testid="batch-own-server">The run uses the AI server you are connected to, with whichever model is loaded there.</p>
              ) : (
                <label className="field">
                  <span className="field-label">Model for the run</span>
                  <select value={modelPath} onChange={(e) => setModelPath(e.target.value)} aria-label="Model for the run" data-testid="batch-model">
                    {usable.length === 0 && <option value="">No model installed</option>}
                    {usable.map((m) => (
                      <option key={m.path} value={m.path}>
                        {m.meta?.name ?? m.fileName} ({formatBytes(m.sizeBytes)}{vram && m.sizeBytes > vram * 0.92 ? ', partly on the processor: slower' : ''})
                      </option>
                    ))}
                  </select>
                  <span className="field-hint">The largest model you have is chosen for you. Overnight, quality matters more than speed. A model that does not fit the graphics card runs partly on the processor: slower, but it works.</span>
                </label>
              )}
            </div>
            <table className="plain-table batch-books">
              <thead>
                <tr>
                  <th><input type="checkbox" aria-label="Choose all books" checked={list.length > 0 && picked.length === list.length} onChange={(e) => setChosen(e.target.checked ? Object.fromEntries(list.map((b) => [b.id, task])) : {})} /></th>
                  <th>Book</th><th>Shelf</th><th className="num">Words</th><th>Task</th>
                </tr>
              </thead>
              <tbody>
                {list.map((book) => (
                  <tr key={book.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Include ${book.title}`}
                        checked={!!chosen[book.id]}
                        disabled={cloud && book.neverCloud}
                        onChange={(e) => setChosen((c) => { const next = { ...c }; if (e.target.checked) next[book.id] = task; else delete next[book.id]; return next; })}
                      />
                    </td>
                    <td>{book.title}{cloud && book.neverCloud && <span className="muted"> (locked against cloud AI)</span>}</td>
                    <td className="muted">{book.category === 'mine' ? 'My Books' : 'Submission'}</td>
                    <td className="num">{formatCount(book.wordCount)}</td>
                    <td>
                      {chosen[book.id] && (
                        <select value={chosen[book.id]} aria-label={`Task for ${book.title}`} onChange={(e) => setChosen((c) => ({ ...c, [book.id]: e.target.value as BatchTask }))}>
                          {BATCH_TASKS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                        </select>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!ready && <p className="notice notice-warning">{cloud ? 'Save an API key for the cloud AI under Settings first.' : ownServer ? 'Connect to an AI server under Settings first.' : 'Install an AI model under Settings first.'}</p>}
          </>
        )}
      </div>
    </Modal>
  );
}
