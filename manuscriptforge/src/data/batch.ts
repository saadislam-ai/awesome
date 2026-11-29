import type { EditStrength } from '../core/edit/types';
import { newId, nowIso } from '../core/util/id';
import type { AnalysisStore } from './analysis';
import type { EditStore } from './edits';
import type { Library } from './library';

/** What an overnight run does with one book. */
export type BatchTask = 'analysis' | 'proofread' | 'line' | 'analysis+line';

export const BATCH_TASKS: { value: BatchTask; label: string; description: string }[] = [
  { value: 'analysis', label: 'Full analysis', description: 'The AI reads the whole book and writes the report and the Book Bible (and the assessment, for a submission).' },
  { value: 'proofread', label: 'Proofread', description: 'Spelling, grammar and punctuation for the whole book.' },
  { value: 'line', label: 'Line and copy edit', description: 'Clarity, flow and word choice for the whole book.' },
  { value: 'analysis+line', label: 'Full analysis, then line edit', description: 'The analysis first, so that the edit knows the names, facts and voice of the book.' },
];

export type BatchItemState = 'waiting' | 'working' | 'done' | 'on-hold' | 'skipped';

export interface BatchItem {
  bookId: string;
  title: string;
  task: BatchTask;
  words: number;
  /** The analysis and the editing job made for this book, once they exist. */
  analysisId: string | null;
  jobId: string | null;
  state: BatchItemState;
  /** What came of it, in a few words. */
  note: string;
}

export interface Batch {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  /** "running" until everything is done, "stopped" when the publisher ended it early. */
  state: 'running' | 'done' | 'stopped';
  /** The model file the run loads, for a local run. Empty in cloud mode. */
  model: string;
  modelName: string;
  strength: EditStrength;
  styleGuide: string;
  items: BatchItem[];
}

const KEY = 'batch';

/**
 * The overnight run: a list of whole-book jobs that is worked through
 * unattended. The jobs themselves are ordinary analyses and editing jobs in
 * the ordinary queue, so they pause, resume and survive a restart like any
 * other. This keeps track of which jobs belong to the run, starts the
 * second step of a two-step task when the first is done, and knows when
 * the whole run is finished.
 */
export class BatchStore {
  constructor(
    private readonly library: Library,
    private readonly edits: EditStore,
    private readonly analyses: AnalysisStore,
  ) {}

  /** The current run, or the last one that finished. */
  get(): Promise<Batch | null> {
    return this.library.getSetting<Batch | null>(KEY, null);
  }

  private save(batch: Batch): Promise<void> {
    return this.library.setSetting(KEY, batch);
  }

  /** Queues the first step for every chosen book. */
  async start(input: { books: { bookId: string; task: BatchTask }[]; model: string; modelName: string; strength: EditStrength; styleGuide: string }): Promise<Batch> {
    const current = await this.get();
    if (current?.state === 'running') throw new Error('An overnight run is already going. Stop it first, or wait for it to finish.');
    const items: BatchItem[] = [];
    for (const choice of input.books) {
      const book = await this.library.getBook(choice.bookId);
      if (!book || !book.wordCount) continue;
      items.push({ bookId: book.id, title: book.title, task: choice.task, words: book.wordCount, analysisId: null, jobId: null, state: 'waiting', note: '' });
    }
    if (!items.length) throw new Error('Choose at least one book that has text in it.');
    const batch: Batch = { id: newId('bt'), startedAt: nowIso(), finishedAt: null, state: 'running', model: input.model, modelName: input.modelName, strength: input.strength, styleGuide: input.styleGuide, items };
    await this.save(batch);
    return this.advance();
  }

  private async startEdit(batch: Batch, item: BatchItem): Promise<void> {
    const chapters = await this.library.listChapters(item.bookId);
    const job = await this.edits.createJob({
      bookId: item.bookId, level: item.task === 'proofread' ? 'proofread' : 'line', strength: batch.strength, scope: { chapterIds: chapters.map((c) => c.id) }, styleGuide: batch.styleGuide, model: batch.modelName,
    });
    item.jobId = job.id;
  }

  /**
   * Looks at where every book of the run stands, starts whatever is due
   * next, and closes the run when nothing is left. Safe to call at any time.
   */
  async advance(): Promise<Batch> {
    const batch = await this.get();
    if (!batch) throw new Error('There is no overnight run.');
    if (batch.state !== 'running') return batch;
    for (const item of batch.items) {
      if (item.state === 'done' || item.state === 'skipped') continue;
      try {
        const wantsAnalysis = item.task === 'analysis' || item.task === 'analysis+line';
        const wantsEdit = item.task !== 'analysis';
        if (wantsAnalysis && !item.analysisId) {
          item.analysisId = (await this.analyses.start(item.bookId, { deep: true, model: batch.modelName })).id;
        }
        const analysis = item.analysisId ? await this.analyses.get(item.analysisId) : null;
        if (wantsAnalysis && item.analysisId && !analysis) {
          // The analysis was replaced by a newer one made by hand: this step counts as done.
          item.note = 'The analysis was run again by hand.';
        }
        const analysisOver = !wantsAnalysis || !analysis || analysis.status === 'done' || analysis.status === 'cancelled';
        // The edit is planned only once the analysis has written the Book Bible, so that it can use it.
        if (wantsEdit && analysisOver && !item.jobId) await this.startEdit(batch, item);
        const job = item.jobId ? await this.edits.getJob(item.jobId) : null;
        const jobOver = !wantsEdit || (!!item.jobId && (!job || job.status === 'done' || job.status === 'cancelled'));
        const held = analysis?.status === 'paused' || job?.status === 'paused';
        if (analysisOver && jobOver) {
          item.state = 'done';
          const parts: string[] = [];
          if (wantsAnalysis && analysis) parts.push(analysis.status === 'cancelled' ? 'analysis stopped early' : analysis.tasksFailed ? `analysed, ${analysis.tasksFailed} step${analysis.tasksFailed === 1 ? '' : 's'} failed` : 'analysed');
          if (wantsEdit && job) parts.push(job.status === 'cancelled' ? 'edit stopped early' : `${job.suggestions} suggestion${job.suggestions === 1 ? '' : 's'} to review${job.tasksFailed ? `, ${job.tasksFailed} passage${job.tasksFailed === 1 ? '' : 's'} failed` : ''}`);
          item.note = parts.join(', ') || item.note || 'done';
        } else if (held) {
          item.state = 'on-hold';
          item.note = analysis?.status === 'paused' ? (analysis.error ?? 'The analysis is on hold.') : (job?.error ?? 'The edit is on hold.');
        } else {
          item.state = analysis?.status === 'running' || job?.status === 'running' ? 'working' : 'waiting';
          item.note = '';
        }
      } catch (e) {
        item.state = 'skipped';
        item.note = e instanceof Error ? e.message : String(e);
      }
    }
    if (batch.items.every((i) => i.state === 'done' || i.state === 'skipped')) {
      batch.state = 'done';
      batch.finishedAt = nowIso();
    }
    await this.save(batch);
    return batch;
  }

  /** The analyses and jobs of the run that are not finished. */
  async openWork(): Promise<string[]> {
    const batch = await this.get();
    if (!batch) return [];
    const ids: string[] = [];
    for (const item of batch.items) {
      if (item.state === 'done' || item.state === 'skipped') continue;
      const analysis = item.analysisId ? await this.analyses.get(item.analysisId) : null;
      if (analysis && analysis.status !== 'done' && analysis.status !== 'cancelled') ids.push(analysis.id);
      const job = item.jobId ? await this.edits.getJob(item.jobId) : null;
      if (job && job.status !== 'done' && job.status !== 'cancelled') ids.push(job.id);
    }
    return ids;
  }

  /** Ends the run early. Work already done is kept, and unfinished jobs stay on hold to be resumed by hand. */
  async stop(): Promise<Batch | null> {
    const batch = await this.get();
    if (!batch || batch.state !== 'running') return batch;
    batch.state = 'stopped';
    batch.finishedAt = nowIso();
    for (const item of batch.items) if (item.state !== 'done' && item.state !== 'skipped') item.note = item.note || 'Not finished: the run was stopped.';
    await this.save(batch);
    return batch;
  }
}
