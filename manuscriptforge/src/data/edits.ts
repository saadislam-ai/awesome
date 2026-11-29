import { isAbort, AiError, type AiProvider } from '../core/ai/provider';
import { bibleBrief, bibleFacts, bibleNames, type BookBible } from '../core/analysis/bible';
import { chunkChapter, DEFAULT_CHUNK_WORDS } from '../core/edit/chunk';
import { developChunk, type DevelopResult } from '../core/edit/develop';
import { applyDecisions, diffText, type ChangeKind, type Decision, type Decisions, type Hunk } from '../core/edit/diff';
import { checkConsistency, ITEM_KINDS, writeAddition, type ItemKind } from '../core/edit/expand';
import { markupToPlain, markupToRuns, runsToMarkup } from '../core/edit/markup';
import { editChunk, regenerateParagraph, withRetry } from '../core/edit/pipeline';
import type { Chunk, EditLevel, EditOptions, EditStrength, Flag, ParagraphEdit, SuggestionKind } from '../core/edit/types';
import { blockText, type Block } from '../core/model/blocks';
import { newId, nowIso } from '../core/util/id';
import type { Db, SqlStatement } from '../platform/types';
import type { Library } from './library';

export type JobStatus = 'queued' | 'running' | 'paused' | 'done' | 'cancelled';
export type TaskStatus = 'queued' | 'running' | 'done' | 'failed';

export interface JobScope {
  chapterIds: string[];
  /** Only these paragraphs of the (single) chapter, when a selection is edited. */
  range?: { from: number; to: number };
}

export interface NewJob {
  bookId: string;
  level: EditLevel;
  strength: EditStrength;
  scope: JobScope;
  styleGuide?: string;
  /** Name of the model, stored for the record. */
  model: string;
  maxWords?: number;
  /** For a developmental edit: the approved plan for each chapter. Only those chapters are worked on. */
  directives?: Record<string, string[]>;
}

/** One piece of new text to write, as approved in a plan. */
export interface WriteRequest {
  chapterId: string;
  itemId: string;
  kind: ItemKind;
  what: string;
  words: number;
  /** The paragraph the new text follows, in markup. Empty to put it at the start of the chapter. */
  anchor: string;
  blockIndex: number;
  /** The publisher's answer to a question the plan raised. */
  note?: string;
  /** The text is a whole new chapter, created empty when the plan was approved. */
  newChapter?: boolean;
}

interface StoredWrite extends Omit<WriteRequest, 'chapterId'> {
  type: 'write';
}

/** Extra facts about a suggestion that adds or removes whole paragraphs. */
export interface SuggestionMeta {
  /** The paragraph before the place concerned, used to find it again. Empty for the start of the chapter. */
  anchor?: string;
  /** Details behind the warnings, for example which names are new. */
  warnings?: string[];
  /** Something the AI was unsure about and asks the publisher. */
  question?: string;
  /** For text written from a plan: what was asked for, so that it can be written again with a note. */
  task?: Omit<WriteRequest, 'chapterId' | 'anchor' | 'blockIndex'>;
  /** For a cut: the paragraph as it was, to put it back exactly. */
  block?: Block;
}

export interface EditJob {
  id: string;
  bookId: string;
  level: EditLevel;
  strength: EditStrength;
  status: JobStatus;
  scope: JobScope;
  options: EditOptions;
  model: string;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  // Progress.
  tasks: number;
  tasksDone: number;
  tasksFailed: number;
  words: number;
  wordsDone: number;
  suggestions: number;
  skipped: number;
  tokens: number;
  ms: number;
  /** Why a step failed, when one did: the reason given for the first failure. */
  failure: string | null;
}

export interface Suggestion {
  id: string;
  bookId: string;
  chapterId: string;
  jobId: string | null;
  blockIndex: number;
  level: EditLevel;
  /** "edit" changes one paragraph, "insert" adds new paragraphs, "cut" removes one. */
  kind: SuggestionKind;
  original: string;
  /** For an insert: the new paragraphs, separated by blank lines. */
  revised: string;
  note: string;
  flags: Flag[];
  meta: SuggestionMeta;
  decisions: Decisions;
  status: 'pending' | 'resolved' | 'stale';
  createdAt: string;
  /** Word-level changes, computed from the original and revised text. */
  hunks: Hunk[];
}

interface JobRow {
  id: string; book_id: string; level: string; strength: string; status: string; scope: string; options: string; model: string;
  error: string | null; created_at: string; started_at: string | null; finished_at: string | null;
  tasks: number; tasks_done: number; tasks_failed: number; words: number; words_done: number; suggestions: number;
  skipped: number; tokens: number; ms: number; failure: string | null;
}

interface TaskRow {
  id: string; job_id: string; chapter_id: string; position: number; status: string; input: string; words: number;
}

interface SuggestionRow {
  id: string; book_id: string; chapter_id: string; job_id: string | null; block_index: number; level: string; original: string;
  revised: string; note: string; flags: string; decisions: string; status: string; created_at: string; kind: string; meta: string;
}

const JOB_SELECT = `
  SELECT j.*,
    (SELECT count(*) FROM edit_tasks t WHERE t.job_id = j.id) AS tasks,
    (SELECT count(*) FROM edit_tasks t WHERE t.job_id = j.id AND t.status = 'done') AS tasks_done,
    (SELECT count(*) FROM edit_tasks t WHERE t.job_id = j.id AND t.status = 'failed') AS tasks_failed,
    (SELECT coalesce(sum(t.words), 0) FROM edit_tasks t WHERE t.job_id = j.id) AS words,
    (SELECT coalesce(sum(t.words), 0) FROM edit_tasks t WHERE t.job_id = j.id AND t.status IN ('done', 'failed')) AS words_done,
    (SELECT coalesce(sum(t.suggestions), 0) FROM edit_tasks t WHERE t.job_id = j.id) AS suggestions,
    (SELECT coalesce(sum(t.skipped), 0) FROM edit_tasks t WHERE t.job_id = j.id) AS skipped,
    (SELECT coalesce(sum(t.tokens), 0) FROM edit_tasks t WHERE t.job_id = j.id) AS tokens,
    (SELECT coalesce(sum(t.ms), 0) FROM edit_tasks t WHERE t.job_id = j.id) AS ms,
    (SELECT t.error FROM edit_tasks t WHERE t.job_id = j.id AND t.status = 'failed' AND t.error IS NOT NULL ORDER BY t.position LIMIT 1) AS failure
  FROM edit_jobs j`;

function toJob(r: JobRow): EditJob {
  return {
    id: r.id, bookId: r.book_id, level: r.level as EditLevel, strength: r.strength as EditStrength, status: r.status as JobStatus,
    scope: JSON.parse(r.scope), options: JSON.parse(r.options), model: r.model, error: r.error, createdAt: r.created_at,
    startedAt: r.started_at, finishedAt: r.finished_at, tasks: r.tasks, tasksDone: r.tasks_done, tasksFailed: r.tasks_failed,
    words: r.words, wordsDone: r.words_done, suggestions: r.suggestions, skipped: r.skipped, tokens: r.tokens, ms: r.ms, failure: r.failure ?? null,
  };
}

function toSuggestion(r: SuggestionRow): Suggestion {
  const kind = (r.kind ?? 'edit') as SuggestionKind;
  return {
    id: r.id, bookId: r.book_id, chapterId: r.chapter_id, jobId: r.job_id, blockIndex: r.block_index, level: r.level as EditLevel, kind,
    original: r.original, revised: r.revised, note: r.note, flags: JSON.parse(r.flags), meta: JSON.parse(r.meta || '{}'), decisions: JSON.parse(r.decisions),
    status: r.status as Suggestion['status'], createdAt: r.created_at,
    // New paragraphs and cut paragraphs are one change each: taken or left as a whole.
    hunks: kind === 'edit' ? diffText(r.original, r.revised) : [{ index: 0, start: 0, end: r.original.length, before: r.original, after: r.revised, kind: kind === 'insert' ? 'addition' : 'cut' }],
  };
}

/** The paragraphs of an insert suggestion as blocks. A line of asterisks is a scene break. */
export function insertBlocks(revised: string): Block[] {
  return revised
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p): Block => (/^(?:\*\s*){3,}$|^#$|^-{3,}$/.test(p) ? { type: 'break' } : { type: 'paragraph', runs: markupToRuns(p) }));
}

const sameBlock = (a: Block | undefined, b: Block) => !!a && a.type === b.type && (a.type === 'break' || (b.type !== 'break' && runsToMarkup(a.runs) === runsToMarkup(b.runs)));

/** Finds a run of consecutive blocks, nearest to where it was last seen. */
function findRun(blocks: Block[], run: Block[], hint: number): number {
  if (!run.length) return -1;
  const matches = (index: number) => index >= 0 && run.every((b, i) => sameBlock(blocks[index + i], b));
  if (matches(hint)) return hint;
  for (let distance = 1; distance < blocks.length; distance++) {
    if (matches(hint - distance)) return hint - distance;
    if (matches(hint + distance)) return hint + distance;
  }
  return -1;
}

const tailWords = (text: string, count: number) => {
  const words = text.split(/\s+/).filter(Boolean);
  return words.length <= count ? words.join(' ') : `… ${words.slice(-count).join(' ')}`;
};
const headWords = (text: string, count: number) => {
  const words = text.split(/\s+/).filter(Boolean);
  return words.length <= count ? words.join(' ') : `${words.slice(0, count).join(' ')} …`;
};
const plainOf = (blocks: Block[]) => blocks.filter((b) => b.type !== 'break' && b.type !== 'heading').map(blockText).join('\n');

/** The text a paragraph should hold right now, given what has been decided so far. */
function currentText(s: Pick<Suggestion, 'original' | 'hunks' | 'decisions'>): string {
  return applyDecisions(s.original, s.hunks, s.decisions);
}

/** Finds the paragraph a suggestion belongs to, even if paragraphs were added or removed above it. */
function findBlock(blocks: Block[], markup: string, hint: number): number {
  const matches = (index: number) => {
    const block = blocks[index];
    return !!block && block.type !== 'break' && runsToMarkup(block.runs) === markup;
  };
  if (matches(hint)) return hint;
  for (let distance = 1; distance < blocks.length; distance++) {
    if (matches(hint - distance)) return hint - distance;
    if (matches(hint + distance)) return hint + distance;
  }
  return -1;
}

export interface DecisionRequest {
  suggestionId: string;
  /** Decisions to record, by change index. `null` returns a change to undecided. */
  changes: Record<number, Decision | null>;
}

export interface BulkFilter {
  kinds?: ChangeKind[];
  /** Leave out suggestions that carry a warning, so those are always looked at one by one. */
  skipFlagged?: boolean;
}

/**
 * AI editing jobs and the suggestions they produce.
 *
 * A job never changes the book. It only records suggestions. The book's text
 * changes when the publisher accepts a change, and every such change can be
 * undone by rejecting it again or through the version history.
 */
export class EditStore {
  private safeguarded = new Set<string>();

  constructor(
    private readonly db: Db,
    private readonly library: Library,
  ) {}

  // ----- Jobs ----------------------------------------------------------

  private async bibleOf(bookId: string): Promise<BookBible | null> {
    const stored = await this.db.select<{ data: string }>('SELECT data FROM bibles WHERE book_id = ?', [bookId]).catch(() => []);
    try {
      return stored[0] ? (JSON.parse(stored[0].data) as BookBible) : null;
    } catch {
      return null;
    }
  }

  /** What every request of a job is told about the book: its kind, its rules, and what the Book Bible records. */
  private async optionsFor(input: Pick<NewJob, 'bookId' | 'level' | 'strength' | 'styleGuide' | 'directives'>): Promise<EditOptions> {
    const book = await this.library.getBook(input.bookId);
    if (!book) throw new Error('This book no longer exists.');
    // The Book Bible, when the book has been analysed, keeps names and voice consistent.
    const bible = await this.bibleOf(input.bookId);
    const writes = input.level === 'developmental' || input.level === 'expand';
    return {
      level: input.level,
      strength: input.strength,
      language: book.language,
      bookType: book.bookType,
      instructions: book.instructions,
      styleGuide: input.styleGuide ?? '',
      ...(bible ? { bible: bibleBrief(bible), names: bibleNames(bible) } : {}),
      ...(bible && writes
        ? { voice: { numbers: bible.voice.numbers, description: bible.voice.description, dialogueStyle: bible.voice.dialogueStyle, pov: bible.pov, tense: bible.tense }, facts: bibleFacts(bible) }
        : {}),
      ...(input.directives ? { directives: input.directives } : {}),
    };
  }

  /** Plans a job: cuts the chosen chapters into passages and queues them. */
  async createJob(input: NewJob): Promise<EditJob> {
    if (input.level === 'expand') throw new Error('New text is written from an approved plan.');
    if (input.level === 'developmental' && !Object.values(input.directives ?? {}).some((d) => d.length)) throw new Error('A developmental edit needs an approved plan.');
    const options = await this.optionsFor(input);
    const id = newId('job');
    const now = nowIso();
    const statements: SqlStatement[] = [
      {
        sql: 'INSERT INTO edit_jobs (id, book_id, level, strength, status, scope, options, model, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        params: [id, input.bookId, input.level, input.strength, 'queued', JSON.stringify(input.scope), JSON.stringify(options), input.model, now],
      },
    ];
    let position = 0;
    const chapters = await this.library.getAllChapters(input.bookId);
    for (const chapter of chapters) {
      if (!input.scope.chapterIds.includes(chapter.id)) continue;
      if (input.directives && !input.directives[chapter.id]?.length) continue;
      const chunks = chunkChapter(chapter.blocks, { level: input.level, maxWords: input.maxWords ?? DEFAULT_CHUNK_WORDS, range: input.scope.range });
      for (const chunk of chunks) {
        statements.push({
          sql: 'INSERT INTO edit_tasks (id, job_id, chapter_id, position, status, input, words) VALUES (?,?,?,?,?,?,?)',
          params: [newId('task'), id, chapter.id, position++, 'queued', JSON.stringify(chunk), chunk.words],
        });
      }
    }
    if (!position) throw new Error('There is no text to edit in the chosen chapters.');
    await this.db.batch(statements);
    this.safeguarded.delete(input.bookId);
    return (await this.getJob(id))!;
  }

  /** Queues the writing of new text that a plan asked for: one step per approved addition. */
  async createWriteJob(input: { bookId: string; strength: EditStrength; styleGuide?: string; model: string; requests: WriteRequest[] }): Promise<EditJob> {
    if (!input.requests.length) throw new Error('The plan has nothing left to write.');
    const options = await this.optionsFor({ ...input, level: 'expand' });
    const id = newId('job');
    const scope: JobScope = { chapterIds: [...new Set(input.requests.map((r) => r.chapterId))] };
    await this.db.batch([
      {
        sql: 'INSERT INTO edit_jobs (id, book_id, level, strength, status, scope, options, model, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        params: [id, input.bookId, 'expand', input.strength, 'queued', JSON.stringify(scope), JSON.stringify(options), input.model, nowIso()],
      },
      ...input.requests.map(({ chapterId, ...rest }, position) => ({
        sql: 'INSERT INTO edit_tasks (id, job_id, chapter_id, position, status, input, words) VALUES (?,?,?,?,?,?,?)',
        params: [newId('task'), id, chapterId, position, 'queued', JSON.stringify({ type: 'write', ...rest } satisfies StoredWrite), rest.words],
      })),
    ]);
    this.safeguarded.delete(input.bookId);
    return (await this.getJob(id))!;
  }

  async getJob(id: string): Promise<EditJob | null> {
    const rows = await this.db.select<JobRow>(`${JOB_SELECT} WHERE j.id = ?`, [id]);
    return rows[0] ? toJob(rows[0]) : null;
  }

  /** Jobs, newest first. */
  async listJobs(bookId?: string): Promise<EditJob[]> {
    const rows = bookId
      ? await this.db.select<JobRow>(`${JOB_SELECT} WHERE j.book_id = ? ORDER BY j.created_at DESC, j.rowid DESC`, [bookId])
      : await this.db.select<JobRow>(`${JOB_SELECT} ORDER BY j.created_at DESC, j.rowid DESC`);
    return rows.map(toJob);
  }

  /** The next job that should run: one already running, else the oldest queued one. */
  async nextRunnableJob(): Promise<EditJob | null> {
    const rows = await this.db.select<JobRow>(
      `${JOB_SELECT} WHERE j.status IN ('running', 'queued') ORDER BY CASE j.status WHEN 'running' THEN 0 ELSE 1 END, j.created_at, j.rowid LIMIT 1`,
    );
    return rows[0] ? toJob(rows[0]) : null;
  }

  // The queue treats editing jobs and analyses alike through these three methods.
  owns(id: string): boolean {
    return id.startsWith('job_');
  }

  nextRunnable(): Promise<EditJob | null> {
    return this.nextRunnableJob();
  }

  setStatus(id: string, status: JobStatus, error: string | null = null): Promise<void> {
    return this.setJobStatus(id, status, error);
  }

  async setJobStatus(id: string, status: JobStatus, error: string | null = null): Promise<void> {
    const now = nowIso();
    await this.db.execute(
      `UPDATE edit_jobs SET status = ?, error = ?,
         started_at = CASE WHEN ? = 'running' AND started_at IS NULL THEN ? ELSE started_at END,
         finished_at = CASE WHEN ? IN ('done', 'cancelled') THEN ? ELSE NULL END
       WHERE id = ?`,
      [status, error, status, now, status, now, id],
    );
  }

  /**
   * Called when the app starts. A job that was running when the app was
   * closed is put on hold, and its unfinished passage is queued again, so
   * nothing is lost and nothing runs without the publisher knowing.
   */
  async recoverInterrupted(): Promise<number> {
    const interrupted = await this.db.select<{ id: string }>("SELECT id FROM edit_jobs WHERE status = 'running'");
    await this.db.batch([
      { sql: "UPDATE edit_tasks SET status = 'queued' WHERE status = 'running'" },
      { sql: "UPDATE edit_jobs SET status = 'paused', error = 'The app was closed while this job was running.' WHERE status = 'running'" },
    ]);
    return interrupted.length;
  }

  async deleteJob(id: string): Promise<void> {
    await this.db.execute('DELETE FROM edit_jobs WHERE id = ?', [id]);
  }

  /** Queues the failed passages of a finished job again. */
  async retryFailed(id: string): Promise<void> {
    await this.db.batch([
      { sql: "UPDATE edit_tasks SET status = 'queued', error = NULL WHERE job_id = ? AND status = 'failed'", params: [id] },
      { sql: "UPDATE edit_jobs SET status = 'queued', error = NULL, finished_at = NULL WHERE id = ?", params: [id] },
    ]);
  }

  private async takeTask(jobId: string): Promise<{ id: string; chapterId: string; chunk: Chunk; write: StoredWrite | null } | null> {
    const rows = await this.db.select<TaskRow>("SELECT * FROM edit_tasks WHERE job_id = ? AND status = 'queued' ORDER BY position LIMIT 1", [jobId]);
    const row = rows[0];
    if (!row) return null;
    await this.db.execute("UPDATE edit_tasks SET status = 'running' WHERE id = ?", [row.id]);
    const input = JSON.parse(row.input) as Chunk | StoredWrite;
    const write = 'type' in input && input.type === 'write' ? input : null;
    return { id: row.id, chapterId: row.chapter_id, chunk: write ? { items: [], contextBefore: '', words: 0 } : (input as Chunk), write };
  }

  /** The text around a place in a chapter, for a model that is to write something there. */
  private async surroundings(bookId: string, chapterId: string, blocks: Block[], at: number): Promise<{ before: string; after: string; chapterText: string; storySoFar: string[] }> {
    const here = plainOf(blocks);
    if (blocks.some((b) => b.type !== 'break')) {
      return { before: tailWords(plainOf(blocks.slice(0, at + 1)), 220), after: headWords(plainOf(blocks.slice(at + 1)), 110), chapterText: here, storySoFar: [] };
    }
    // An empty chapter (a new one from the plan) takes its bearings from its neighbours and the Book Bible.
    const heads = await this.library.listChapters(bookId);
    const index = heads.findIndex((h) => h.id === chapterId);
    const previous = index > 0 ? await this.library.getChapter(heads[index - 1].id) : null;
    const next = index >= 0 && index + 1 < heads.length ? await this.library.getChapter(heads[index + 1].id) : null;
    const bible = await this.bibleOf(bookId);
    const earlier = new Set(heads.slice(0, Math.max(index, 0)).map((h) => h.id));
    const summaries = (bible?.chapterSummaries ?? []).filter((c) => earlier.has(c.chapterId) && c.summary).map((c) => `${c.title}: ${c.summary}`);
    // The most recent chapters matter most: keep as many as fit, from the end.
    const storySoFar: string[] = [];
    let words = 0;
    for (let i = summaries.length - 1; i >= 0; i--) {
      const count = summaries[i].split(/\s+/).length;
      if (words + count > 300 && storySoFar.length) break;
      storySoFar.unshift(summaries[i]);
      words += count;
    }
    const previousText = previous ? plainOf(previous.blocks) : '';
    return { before: tailWords(previousText, 200), after: next ? headWords(plainOf(next.blocks), 110) : '', chapterText: previousText, storySoFar };
  }

  /** Writes one approved addition and records it as new paragraphs to accept or reject. */
  private async runWriteTask(job: EditJob, task: { id: string; chapterId: string; write: StoredWrite }, provider: AiProvider, signal: AbortSignal, onToken?: (text: string) => void): Promise<{ suggestions: number; tokens: number }> {
    const chapter = await this.library.getChapter(task.chapterId);
    if (!chapter) throw new Error('The chapter this was planned for no longer exists.');
    const write = task.write;
    const at = write.anchor ? findBlock(chapter.blocks, write.anchor, write.blockIndex) : -1;
    if (write.anchor && at < 0) throw new Error('The paragraph this was planned to follow has been changed since the plan was made.');
    const around = await this.surroundings(job.bookId, task.chapterId, chapter.blocks, at);
    const written = await withRetry(() =>
      writeAddition(
        provider,
        { kind: write.kind, what: write.what, words: write.words, chapterTitle: chapter.title, before: around.before, after: around.after, storySoFar: around.storySoFar, note: write.note },
        job.options,
        { chapterText: around.chapterText, knownNames: job.options.names ?? [] },
        { signal, onToken },
      ),
    );
    const flags = [...written.flags];
    const warnings = [...written.warnings];
    let tokens = written.completionTokens;
    if (job.options.facts) {
      try {
        const checked = await checkConsistency(provider, written.paragraphs, job.options.facts, { signal });
        tokens += checked.tokens;
        if (checked.problems.length) {
          flags.push('contradiction');
          warnings.push(...checked.problems);
        }
      } catch (e) {
        // The check is an extra. If it cannot be made, the text is still offered, without that reassurance.
        if (isAbort(e) || (e instanceof AiError && e.engineDown)) throw e;
      }
    }
    const meta: SuggestionMeta = {
      anchor: write.anchor, warnings, question: written.question,
      task: { itemId: write.itemId, kind: write.kind, what: write.what, words: write.words, note: write.note, newChapter: write.newChapter },
    };
    await this.db.batch([
      // A second attempt at the same addition replaces the first, unless that one was already decided.
      { sql: "DELETE FROM suggestions WHERE chapter_id = ? AND kind = 'insert' AND status = 'pending' AND decisions = '{}' AND meta LIKE ?", params: [task.chapterId, `%"itemId":"${write.itemId}"%`] },
      {
        sql: `INSERT INTO suggestions (id, book_id, chapter_id, job_id, block_index, level, original, revised, note, flags, created_at, kind, meta)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        params: [newId('sg'), job.bookId, task.chapterId, job.id, at + 1, 'expand', '', written.paragraphs.join('\n\n'), `${ITEM_KINDS[write.kind].label}: ${write.what}`.slice(0, 300), JSON.stringify(flags), nowIso(), 'insert', JSON.stringify(meta)],
      },
      { sql: "UPDATE plan_items SET status = 'written', written = ? WHERE id = ?", params: [written.words, write.itemId] },
    ]);
    return { suggestions: 1, tokens };
  }

  /**
   * Runs the next passage of a job. Returns false when the job has no
   * passages left. Throws when the passage could not be processed; the
   * passage is then queued again (if stopped or the engine is unreachable) or
   * marked as failed.
   */
  async runNextTask(job: EditJob, provider: AiProvider, signal: AbortSignal, onToken?: (text: string) => void): Promise<boolean> {
    const task = await this.takeTask(job.id);
    if (!task) return false;
    const started = Date.now();
    try {
      if (task.write) {
        const done = await this.runWriteTask(job, { ...task, write: task.write }, provider, signal, onToken);
        await this.db.execute("UPDATE edit_tasks SET status = 'done', suggestions = ?, skipped = 0, tokens = ?, ms = ?, error = NULL WHERE id = ?", [done.suggestions, done.tokens, Date.now() - started, task.id]);
        return true;
      }
      // The text may have been edited since the job was planned. Only
      // paragraphs that are still exactly as planned are sent.
      const chapter = await this.library.getChapter(task.chapterId);
      const items = chapter
        ? task.chunk.items.filter((item) => {
            const block = chapter.blocks[item.blockIndex];
            return block && block.type !== 'break' && runsToMarkup(block.runs) === item.markup;
          })
        : [];
      const skippedChanged = task.chunk.items.length - items.length;
      let edits: ParagraphEdit[] = [];
      let reshaped: Pick<DevelopResult, 'cuts' | 'additions'> = { cuts: [], additions: [] };
      let skipped = skippedChanged;
      let tokens = 0;
      const directives = job.options.directives?.[task.chapterId] ?? [];
      if (items.length && job.level === 'developmental' && chapter) {
        const chunk: Chunk = { ...task.chunk, items: items.map((item, index) => ({ ...item, n: index + 1 })) };
        // What earlier passages of this chapter already added, so that it is not added twice.
        const earlier = await this.db.select<{ revised: string }>("SELECT revised FROM suggestions WHERE job_id = ? AND chapter_id = ? AND kind = 'insert' ORDER BY block_index", [job.id, task.chapterId]);
        const result = await withRetry(() =>
          developChunk(
            provider, chunk, job.options, directives,
            {
              alreadyAdded: earlier.map((r) => headWords(markupToPlain(r.revised), 28)),
              newText: { chapterText: plainOf(chapter.blocks), knownNames: job.options.names ?? [], voice: job.options.voice, bookType: job.options.bookType },
            },
            { signal, onToken },
          ),
        );
        edits = result.edits;
        reshaped = result;
        skipped += result.discarded + result.missing;
        tokens = result.completionTokens;
      } else if (items.length) {
        const chunk: Chunk = { ...task.chunk, items: items.map((item, index) => ({ ...item, n: index + 1 })) };
        const result = await withRetry(() => editChunk(provider, chunk, job.options, { signal, onToken }));
        edits = result.edits;
        skipped += result.discarded + result.missing;
        tokens = result.completionTokens;
      }
      const now = nowIso();
      const statements: SqlStatement[] = [];
      const insert = `INSERT INTO suggestions (id, book_id, chapter_id, job_id, block_index, level, original, revised, note, flags, created_at, kind, meta) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`;
      for (const cut of reshaped.cuts) {
        const blocks = chapter!.blocks;
        // The nearest paragraph above marks the place, should the cut be undone.
        let above = cut.blockIndex - 1;
        while (above >= 0 && blocks[above].type === 'break') above--;
        const meta: SuggestionMeta = { anchor: above >= 0 ? runsToMarkup((blocks[above] as Exclude<Block, { type: 'break' }>).runs) : '', block: blocks[cut.blockIndex] };
        statements.push({ sql: "DELETE FROM suggestions WHERE chapter_id = ? AND original = ? AND kind = 'cut' AND status = 'pending' AND decisions = '{}'", params: [task.chapterId, cut.original] });
        statements.push({ sql: insert, params: [newId('sg'), job.bookId, task.chapterId, job.id, cut.blockIndex, job.level, cut.original, '', cut.note, '[]', now, 'cut', JSON.stringify(meta)] });
      }
      for (const addition of reshaped.additions) {
        const meta: SuggestionMeta = { anchor: addition.anchor, warnings: addition.warnings };
        statements.push({ sql: insert, params: [newId('sg'), job.bookId, task.chapterId, job.id, addition.afterBlockIndex + 1, job.level, '', addition.paragraphs.join('\n\n'), addition.note, JSON.stringify(addition.flags), now, 'insert', JSON.stringify(meta)] });
      }
      for (const edit of edits) {
        // A newer suggestion for the same untouched paragraph replaces an older one.
        statements.push({
          sql: "DELETE FROM suggestions WHERE chapter_id = ? AND original = ? AND kind = 'edit' AND status = 'pending' AND decisions = '{}'",
          params: [task.chapterId, edit.original],
        });
        statements.push({
          sql: `INSERT INTO suggestions (id, book_id, chapter_id, job_id, block_index, level, original, revised, note, flags, created_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          params: [newId('sg'), job.bookId, task.chapterId, job.id, edit.blockIndex, job.level, edit.original, edit.revised, edit.note, JSON.stringify(edit.flags), now],
        });
      }
      statements.push({
        sql: "UPDATE edit_tasks SET status = 'done', suggestions = ?, skipped = ?, tokens = ?, ms = ?, error = NULL WHERE id = ?",
        params: [edits.length + reshaped.cuts.length + reshaped.additions.length, skipped, tokens, Date.now() - started, task.id],
      });
      await this.db.batch(statements);
      return true;
    } catch (e) {
      const requeue = isAbort(e) || (e instanceof AiError && e.engineDown);
      await this.db.execute('UPDATE edit_tasks SET status = ?, error = ?, ms = ? WHERE id = ?', [
        requeue ? 'queued' : 'failed',
        requeue ? null : e instanceof Error ? e.message : String(e),
        Date.now() - started,
        task.id,
      ]);
      throw e;
    }
  }

  // ----- Suggestions ---------------------------------------------------

  async listSuggestions(bookId: string, chapterId?: string): Promise<Suggestion[]> {
    const rows = chapterId
      ? await this.db.select<SuggestionRow>('SELECT * FROM suggestions WHERE book_id = ? AND chapter_id = ? ORDER BY block_index, created_at', [bookId, chapterId])
      : await this.db.select<SuggestionRow>('SELECT * FROM suggestions WHERE book_id = ? ORDER BY chapter_id, block_index, created_at', [bookId]);
    return rows.map(toSuggestion);
  }

  /** Number of suggestions still waiting for a decision, per chapter. */
  async pendingByChapter(bookId: string): Promise<Record<string, number>> {
    const rows = await this.db.select<{ chapter_id: string; n: number }>(
      "SELECT chapter_id, count(*) AS n FROM suggestions WHERE book_id = ? AND status = 'pending' GROUP BY chapter_id",
      [bookId],
    );
    return Object.fromEntries(rows.map((r) => [r.chapter_id, r.n]));
  }

  private async getSuggestion(id: string): Promise<Suggestion> {
    const rows = await this.db.select<SuggestionRow>('SELECT * FROM suggestions WHERE id = ?', [id]);
    if (!rows[0]) throw new Error('This suggestion no longer exists.');
    return toSuggestion(rows[0]);
  }

  /** Saves the text as it is before the first AI change is applied, so the whole review can be undone. */
  private async safeguard(bookId: string): Promise<void> {
    if (this.safeguarded.has(bookId)) return;
    this.safeguarded.add(bookId);
    await this.library.createSnapshot(bookId, 'Before AI edits', 'safety');
  }

  /**
   * Records decisions and updates the chapter text to match, in one step.
   * All requests must be for the same chapter. Returns the ids of
   * suggestions that could not be applied because their paragraph was
   * changed by hand in the meantime; those are marked as out of date.
   */
  async decide(requests: DecisionRequest[]): Promise<{ stale: string[] }> {
    if (!requests.length) return { stale: [] };
    const suggestions = await Promise.all(requests.map((r) => this.getSuggestion(r.suggestionId)));
    const chapterId = suggestions[0].chapterId;
    if (suggestions.some((s) => s.chapterId !== chapterId)) throw new Error('Decisions must be for one chapter at a time.');
    const chapter = await this.library.getChapter(chapterId);
    if (!chapter) throw new Error('This chapter no longer exists.');
    await this.safeguard(suggestions[0].bookId);

    const blocks = chapter.blocks.slice();
    const statements: SqlStatement[] = [];
    const stale: string[] = [];
    const now = nowIso();
    // New paragraphs and cuts are placed by the paragraph above them, which another suggestion may have reworded since.
    const siblings = suggestions.some((s) => s.kind !== 'edit') ? await this.listSuggestions(suggestions[0].bookId, chapterId) : [];
    let emptied: Suggestion | null = null;
    suggestions.forEach((suggestion, i) => {
      const decisions: Decisions = { ...suggestion.decisions };
      for (const [key, value] of Object.entries(requests[i].changes)) {
        if (value === null) delete decisions[Number(key)];
        else decisions[Number(key)] = value;
      }
      // Later suggestions in the same request must see what this one has just done to the chapter.
      const twin = siblings.find((other) => other.id === suggestion.id);
      if (suggestion.kind !== 'edit') {
        const index = this.applyWhole(blocks, suggestion, suggestion.decisions[0] === 'accept', decisions[0] === 'accept', siblings);
        if (twin && index !== null) Object.assign(twin, { decisions, blockIndex: index });
        if (index === null) {
          stale.push(suggestion.id);
          statements.push({ sql: "UPDATE suggestions SET status = 'stale', resolved_at = ? WHERE id = ?", params: [now, suggestion.id] });
          return;
        }
        const resolved = decisions[0] !== undefined;
        statements.push({ sql: 'UPDATE suggestions SET decisions = ?, status = ?, block_index = ?, resolved_at = ? WHERE id = ?', params: [JSON.stringify(decisions), resolved ? 'resolved' : 'pending', index, resolved ? now : null, suggestion.id] });
        if (suggestion.kind === 'insert' && suggestion.meta.task?.newChapter && decisions[0] === 'reject') emptied = suggestion;
        return;
      }
      const index = findBlock(blocks, currentText(suggestion), suggestion.blockIndex);
      if (index < 0) {
        stale.push(suggestion.id);
        statements.push({ sql: "UPDATE suggestions SET status = 'stale', resolved_at = ? WHERE id = ?", params: [now, suggestion.id] });
        return;
      }
      const block = blocks[index] as Exclude<Block, { type: 'break' }>;
      blocks[index] = { ...block, runs: markupToRuns(applyDecisions(suggestion.original, suggestion.hunks, decisions)) };
      if (twin) twin.decisions = decisions;
      const resolved = suggestion.hunks.every((h) => decisions[h.index] !== undefined);
      statements.push({
        sql: 'UPDATE suggestions SET decisions = ?, status = ?, block_index = ?, resolved_at = ? WHERE id = ?',
        params: [JSON.stringify(decisions), resolved ? 'resolved' : 'pending', index, resolved ? now : null, suggestion.id],
      });
    });
    await this.library.saveChapter(chapterId, blocks, statements);
    // A new chapter whose text was turned down is taken out of the book again, rather than left behind empty.
    const rejected = emptied as Suggestion | null;
    if (rejected && !blocks.length) {
      try {
        await this.library.deleteChapter(chapterId);
        await this.db.execute('DELETE FROM suggestions WHERE chapter_id = ?', [chapterId]);
      } catch {
        // The last chapter of a book cannot be removed. It simply stays, empty.
      }
    }
    return { stale };
  }

  /** Where a paragraph is now, allowing for another suggestion having reworded or removed it. */
  private locate(blocks: Block[], markup: string, hint: number, siblings: Suggestion[]): number {
    const direct = findBlock(blocks, markup, hint);
    if (direct >= 0) return direct;
    for (const other of siblings) {
      if (other.kind !== 'edit' || other.original !== markup || other.status === 'stale') continue;
      const reworded = findBlock(blocks, currentText(other), hint);
      if (reworded >= 0) return reworded;
    }
    return -1;
  }

  /**
   * Applies or takes back a suggestion that adds or removes whole paragraphs.
   * Returns where the suggestion now sits in the chapter, or null when its
   * place can no longer be found because the text was changed by hand.
   */
  private applyWhole(blocks: Block[], suggestion: Suggestion, was: boolean, now: boolean, siblings: Suggestion[]): number | null {
    if (was === now) return suggestion.blockIndex;
    const anchor = suggestion.meta.anchor ?? '';
    const placeAfterAnchor = (): number | null => {
      if (!anchor) return 0;
      const at = this.locate(blocks, anchor, suggestion.blockIndex - 1, siblings);
      if (at >= 0) return at + 1;
      // The paragraph above was itself cut: the place is where that paragraph used to be.
      const cutAbove = siblings.find((o) => o.kind === 'cut' && o.original === anchor && o.decisions[0] === 'accept');
      return cutAbove ? Math.min(cutAbove.blockIndex, blocks.length) : null;
    };
    if (suggestion.kind === 'insert') {
      const added = insertBlocks(suggestion.revised);
      if (now) {
        const at = placeAfterAnchor();
        if (at === null) return null;
        blocks.splice(at, 0, ...added);
        return at;
      }
      const at = findRun(blocks, added, suggestion.blockIndex);
      if (at < 0) return null;
      blocks.splice(at, added.length);
      return at;
    }
    // A cut.
    if (now) {
      const at = findBlock(blocks, suggestion.original, suggestion.blockIndex);
      if (at < 0) return null;
      blocks.splice(at, 1);
      return at;
    }
    const at = placeAfterAnchor();
    if (at === null) return null;
    blocks.splice(at, 0, suggestion.meta.block ?? { type: 'paragraph', runs: markupToRuns(suggestion.original) });
    return at;
  }

  /** Accepts or rejects every undecided change in a chapter that passes the filter. */
  async decideAll(bookId: string, chapterId: string, decision: Decision, filter: BulkFilter = {}): Promise<{ changed: number; stale: string[] }> {
    const suggestions = (await this.listSuggestions(bookId, chapterId)).filter((s) => s.status === 'pending');
    const requests: DecisionRequest[] = [];
    let changed = 0;
    for (const suggestion of suggestions) {
      if (filter.skipFlagged && suggestion.flags.length && decision === 'accept') continue;
      const changes: Record<number, Decision> = {};
      for (const hunk of suggestion.hunks) {
        if (suggestion.decisions[hunk.index] !== undefined) continue;
        if (filter.kinds && !filter.kinds.includes(hunk.kind)) continue;
        changes[hunk.index] = decision;
        changed++;
      }
      if (Object.keys(changes).length) requests.push({ suggestionId: suggestion.id, changes });
    }
    const { stale } = await this.decide(requests);
    return { changed, stale };
  }

  /**
   * Replaces the proposed text of a suggestion (after a manual edit of the
   * proposal, or a new attempt by the model). Decisions made so far are
   * cleared and the paragraph goes back to the author's original first.
   */
  async revise(id: string, revised: string, note?: string, flags?: Flag[], meta?: SuggestionMeta): Promise<void> {
    const suggestion = await this.getSuggestion(id);
    const chapter = await this.library.getChapter(suggestion.chapterId);
    if (!chapter) throw new Error('This chapter no longer exists.');
    const blocks = chapter.blocks.slice();
    if (suggestion.kind === 'cut') throw new Error('A cut has no proposed text to change. Accept it or reject it.');
    if (suggestion.kind === 'insert') {
      // Text that was already accepted is taken out first, so the new version is again a proposal.
      const siblings = await this.listSuggestions(suggestion.bookId, suggestion.chapterId);
      const at = this.applyWhole(blocks, suggestion, suggestion.decisions[0] === 'accept', false, siblings);
      if (at === null) {
        await this.db.execute("UPDATE suggestions SET status = 'stale', resolved_at = ? WHERE id = ?", [nowIso(), id]);
        throw new Error('This passage was changed by hand since it was accepted, so the suggestion is out of date.');
      }
      const empty = !insertBlocks(revised).length;
      await this.library.saveChapter(suggestion.chapterId, blocks, [
        {
          sql: `UPDATE suggestions SET revised = ?, note = ?, flags = ?, meta = ?, decisions = '{}', status = ?, block_index = ?, resolved_at = ? WHERE id = ?`,
          params: [revised, note ?? suggestion.note, JSON.stringify(flags ?? suggestion.flags), JSON.stringify(meta ?? suggestion.meta), empty ? 'resolved' : 'pending', at, empty ? nowIso() : null, id],
        },
      ]);
      return;
    }
    const index = findBlock(blocks, currentText(suggestion), suggestion.blockIndex);
    if (index < 0) {
      await this.db.execute("UPDATE suggestions SET status = 'stale', resolved_at = ? WHERE id = ?", [nowIso(), id]);
      throw new Error('This paragraph was changed by hand since the suggestion was made, so the suggestion is out of date.');
    }
    const block = blocks[index] as Exclude<Block, { type: 'break' }>;
    blocks[index] = { ...block, runs: markupToRuns(suggestion.original) };
    const unchanged = revised === suggestion.original;
    await this.library.saveChapter(suggestion.chapterId, blocks, [
      {
        sql: `UPDATE suggestions SET revised = ?, note = ?, flags = ?, decisions = '{}', status = ?, block_index = ?, resolved_at = ? WHERE id = ?`,
        params: [revised, note ?? suggestion.note, JSON.stringify(flags ?? suggestion.flags), unchanged ? 'resolved' : 'pending', index, unchanged ? nowIso() : null, id],
      },
    ]);
  }

  /** Has the model redo one suggestion, following a note from the publisher. */
  async regenerate(id: string, provider: AiProvider, note: string, options: EditOptions, signal?: AbortSignal): Promise<void> {
    const suggestion = await this.getSuggestion(id);
    if (suggestion.kind === 'cut') throw new Error('A cut cannot be redone. Accept it or reject it.');
    if (suggestion.kind === 'insert') {
      const chapter = await this.library.getChapter(suggestion.chapterId);
      if (!chapter) throw new Error('This chapter no longer exists.');
      // The surroundings are read without the passage itself, in case it was already accepted.
      const blocks = chapter.blocks.slice();
      const siblings = await this.listSuggestions(suggestion.bookId, suggestion.chapterId);
      const place = this.applyWhole(blocks, suggestion, suggestion.decisions[0] === 'accept', false, siblings);
      const anchor = suggestion.meta.anchor ?? '';
      const at = anchor ? this.locate(blocks, anchor, (place ?? suggestion.blockIndex) - 1, siblings) : -1;
      if (place === null || (anchor && at < 0)) throw new Error('The text around this passage was changed by hand, so it cannot be written again in place.');
      const task = suggestion.meta.task ?? { itemId: '', kind: 'add' as ItemKind, what: suggestion.note, words: Math.max(40, markupToPlain(suggestion.revised).split(/\s+/).length) };
      const around = await this.surroundings(suggestion.bookId, suggestion.chapterId, blocks, at);
      const written = await writeAddition(
        provider,
        { kind: task.kind, what: task.what, words: task.words, chapterTitle: chapter.title, before: around.before, after: around.after, storySoFar: around.storySoFar, note, previous: suggestion.revised },
        { ...options, level: 'expand' },
        { chapterText: around.chapterText, knownNames: options.names ?? [] },
        { signal },
      );
      await this.revise(id, written.paragraphs.join('\n\n'), suggestion.note, written.flags, { ...suggestion.meta, warnings: written.warnings, question: written.question });
      return;
    }
    const redo = await regenerateParagraph(provider, suggestion.original, suggestion.revised, note, options, { signal });
    await this.revise(id, redo.revised, redo.note, redo.flags);
  }

  /** Removes one suggestion from the list. The book's text is left as it is. */
  async dismiss(id: string): Promise<void> {
    await this.db.execute('DELETE FROM suggestions WHERE id = ?', [id]);
  }

  /** Removes suggestions that are finished with: fully decided or out of date. */
  async clearResolved(bookId: string): Promise<void> {
    await this.db.execute("DELETE FROM suggestions WHERE book_id = ? AND status != 'pending'", [bookId]);
  }
}

export { JobRunner, type RunnerState } from './runner';
