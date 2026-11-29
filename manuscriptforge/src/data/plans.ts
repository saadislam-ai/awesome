import { AiError, isAbort, type AiProvider } from '../core/ai/provider';
import { bibleBrief, type BookBible } from '../core/analysis/bible';
import { parseJsonReply, segmentChapter, type BookKind, type Segment } from '../core/analysis/deep';
import { contentChapters } from '../core/analysis/stats';
import { CATEGORY_INFO } from '../core/analysis/types';
import {
  buildAdditionsRequest, buildChaptersRequest, buildOutlineRequest, childrensLimits, developmentalKinds, expansionKinds, ITEM_KINDS, normaliseAdditions, normaliseChapters,
  normaliseSteps, stepsFromFindings, wordsToAdd, type ChapterOutline, type ExpansionTarget, type ItemKind, type OutlineInput, type PlanContext, type PlanKind,
} from '../core/edit/expand';
import { runsToMarkup } from '../core/edit/markup';
import { withRetry } from '../core/edit/pipeline';
import type { EditStrength } from '../core/edit/types';
import { blockText, type Block } from '../core/model/blocks';
import { newId, nowIso } from '../core/util/id';
import type { Db, SqlStatement } from '../platform/types';
import type { AnalysisResult } from './analysis';
import type { EditJob, EditStore, WriteRequest } from './edits';
import type { Library } from './library';
import type { WorkSource } from './runner';

export type PlanStatus = 'queued' | 'running' | 'paused' | 'done' | 'cancelled';
/** A plan is first drawn up by the AI, then reviewed by the publisher, then approved and carried out. */
export type PlanPhase = 'planning' | 'review' | 'approved';

export interface PlanOptions {
  strength: EditStrength;
  /** The chapters the plan covers. */
  chapterIds: string[];
  styleGuide?: string;
  /** For an expansion: the length asked for, and what that comes to in words to add. */
  target?: ExpansionTarget;
  addWords?: number;
  /** The plan may propose whole new chapters. */
  newChapters?: boolean;
  /** Children's books: stay within the book's format, or grow it into a chapter book. */
  childrens?: 'format' | 'chapter-book';
  /** Set when the target was lowered to keep a children's book within its format. */
  cappedAt?: number;
}

export interface Plan {
  id: string;
  bookId: string;
  kind: PlanKind;
  phase: PlanPhase;
  status: PlanStatus;
  options: PlanOptions;
  model: string;
  /** The editing job that carries the plan out, once approved. */
  jobId: string | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
  tasks: number;
  tasksDone: number;
  tasksFailed: number;
  words: number;
  wordsDone: number;
  ms: number;
}

export type PlanItemStatus = 'proposed' | 'skipped' | 'approved' | 'written';

export interface PlanItem {
  id: string;
  planId: string;
  position: number;
  /** The chapter concerned. For a new chapter: the chapter it follows, or null to open the book. */
  chapterId: string | null;
  blockIndex: number | null;
  /** The first words of the paragraph new text would follow, so the place can be recognised. */
  anchor: string;
  kind: ItemKind;
  /** The title of a new chapter. Empty for everything else. */
  title: string;
  /** What to do, in the words that will be given to the AI. */
  detail: string;
  why: string;
  /** Something the AI could not decide without guessing, and the publisher's answer. */
  question: string;
  answer: string;
  words: number;
  /** For a move: the chapter to follow, or an empty string for the start of the book. */
  moveAfter: string | null;
  status: PlanItemStatus;
  source: 'ai' | 'you';
  /** Words actually written, once done. */
  written: number;
}

interface Draft {
  /** Short summaries of the passages planned so far, oldest first. */
  summaries: string[];
  /** Summary of each chapter, by id, built up from its passages. */
  chapters: Record<string, string>;
}

interface PlanRow {
  id: string; book_id: string; kind: string; phase: string; status: string; options: string; draft: string; model: string; job_id: string | null; error: string | null;
  created_at: string; finished_at: string | null; tasks: number; tasks_done: number; tasks_failed: number; words: number; words_done: number; ms: number;
}

interface ItemRow {
  id: string; plan_id: string; position: number; chapter_id: string | null; block_index: number | null; anchor: string; kind: string; title: string; detail: string; why: string;
  question: string; answer: string; words: number; move_after: string | null; status: string; source: string; written: number;
}

const SELECT = `
  SELECT p.*,
    (SELECT count(*) FROM plan_tasks t WHERE t.plan_id = p.id) AS tasks,
    (SELECT count(*) FROM plan_tasks t WHERE t.plan_id = p.id AND t.status = 'done') AS tasks_done,
    (SELECT count(*) FROM plan_tasks t WHERE t.plan_id = p.id AND t.status = 'failed') AS tasks_failed,
    (SELECT coalesce(sum(t.words), 0) FROM plan_tasks t WHERE t.plan_id = p.id) AS words,
    (SELECT coalesce(sum(t.words), 0) FROM plan_tasks t WHERE t.plan_id = p.id AND t.status IN ('done', 'failed')) AS words_done,
    (SELECT coalesce(sum(t.ms), 0) FROM plan_tasks t WHERE t.plan_id = p.id) AS ms
  FROM plans p`;

function toPlan(r: PlanRow): Plan {
  return {
    id: r.id, bookId: r.book_id, kind: r.kind as PlanKind, phase: r.phase as PlanPhase, status: r.status as PlanStatus, options: JSON.parse(r.options), model: r.model, jobId: r.job_id,
    error: r.error, createdAt: r.created_at, finishedAt: r.finished_at, tasks: r.tasks, tasksDone: r.tasks_done, tasksFailed: r.tasks_failed, words: r.words, wordsDone: r.words_done, ms: r.ms,
  };
}

function toItem(r: ItemRow): PlanItem {
  return {
    id: r.id, planId: r.plan_id, position: r.position, chapterId: r.chapter_id, blockIndex: r.block_index, anchor: r.anchor, kind: r.kind as ItemKind, title: r.title, detail: r.detail,
    why: r.why, question: r.question, answer: r.answer, words: r.words, moveAfter: r.move_after, status: r.status as PlanItemStatus, source: r.source as PlanItem['source'], written: r.written,
  };
}

const ITEM_INSERT = `INSERT INTO plan_items (id, plan_id, position, chapter_id, block_index, anchor, kind, title, detail, why, question, words, move_after, source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`;

/** How much of the words to add is kept back for whole new chapters, when the plan may propose them. */
const NEW_CHAPTER_SHARE = 0.3;
const CHAPTERS_PER_OUTLINE = 12;

const normal = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();

/**
 * Plans for developmental edits and expansions.
 *
 * The AI draws up a plan, step by step, as a queued job like any other. The
 * publisher then edits it: rewording steps, changing lengths, skipping some,
 * adding their own, answering the AI's questions. Nothing in the book
 * changes until the plan is approved, and approval only starts an editing
 * job whose results are suggestions to accept or reject.
 */
export class PlanStore implements WorkSource<Plan> {
  constructor(
    private readonly db: Db,
    private readonly library: Library,
  ) {}

  owns(id: string): boolean {
    return id.startsWith('pl_');
  }

  private async bibleOf(bookId: string): Promise<BookBible | null> {
    const rows = await this.db.select<{ data: string }>('SELECT data FROM bibles WHERE book_id = ?', [bookId]);
    try {
      return rows[0] ? (JSON.parse(rows[0].data) as BookBible) : null;
    } catch {
      return null;
    }
  }

  /** The full analysis of a book, if one has been made: what a developmental plan is drawn from. */
  private async analysisOf(bookId: string): Promise<{ id: string; result: AnalysisResult } | null> {
    const rows = await this.db.select<{ id: string; result: string | null }>('SELECT id, result FROM analyses WHERE book_id = ? AND deep = 1 ORDER BY created_at DESC, rowid DESC LIMIT 1', [bookId]);
    if (!rows[0]?.result) return null;
    const result = JSON.parse(rows[0].result) as AnalysisResult;
    return result.chapters.length ? { id: rows[0].id, result } : null;
  }

  /** True when the book has the full analysis a developmental plan needs. */
  async canPlanDevelopmental(bookId: string): Promise<boolean> {
    return !!(await this.analysisOf(bookId));
  }

  /** Starts a plan: works out the budget and queues the steps in which the AI reads the book and proposes changes. */
  async create(bookId: string, kind: PlanKind, input: PlanOptions, model = ''): Promise<Plan> {
    const book = await this.library.getBook(bookId);
    if (!book) throw new Error('This book no longer exists.');
    const chapters = contentChapters((await this.library.getAllChapters(bookId)).map((c) => ({ id: c.id, title: c.title, blocks: c.blocks })));
    const scope = chapters.filter((c) => input.chapterIds.includes(c.id));
    if (!scope.length) throw new Error('Choose at least one chapter with text in it.');
    const options: PlanOptions = { ...input, chapterIds: scope.map((c) => c.id) };
    const id = newId('pl');
    const tasks: { kind: string; input: unknown; words: number }[] = [];

    if (kind === 'expansion') {
      if (!options.target) throw new Error('Say how long the book should become.');
      const numbered = chapters.map((chapter, index) => ({ chapter, number: index + 1 })).filter((c) => options.chapterIds.includes(c.chapter.id));
      const segments = numbered.flatMap(({ chapter, number }) => segmentChapter(chapter, number));
      const scopeWords = segments.reduce((n, s) => n + s.words, 0);
      let add = wordsToAdd(options.target, book.wordCount, scopeWords);
      if (add < 30) throw new Error(options.target.type === 'total' ? 'The length you asked for is not longer than the book is now.' : 'That adds too little to plan for.');
      if (book.bookType === 'children' && options.childrens !== 'chapter-book') {
        // A picture book must stay a picture book: the target is held to the usual length of the format.
        const limits = childrensLimits(book.wordCount);
        if (book.wordCount + add > limits.maxWords) {
          add = limits.maxWords - book.wordCount;
          options.cappedAt = limits.maxWords;
          if (add < 30) {
            throw new Error(`This book is ${book.wordCount.toLocaleString('en-US')} words, which is already as long as a ${limits.format.toLowerCase()} usually gets. To make it longer, choose "Extend to chapter-book length".`);
          }
        }
        options.newChapters = false;
      }
      options.addWords = add;
      const reserve = options.newChapters && add >= 1500 ? Math.round(add * NEW_CHAPTER_SHARE) : 0;
      for (const segment of segments) {
        const budget = Math.max(40, Math.round((((add - reserve) * segment.words) / Math.max(scopeWords, 1)) / 10) * 10);
        tasks.push({ kind: 'additions', input: { segment, budget }, words: segment.words });
      }
      if (reserve) tasks.push({ kind: 'chapters', input: { budget: reserve }, words: Math.round(scopeWords * 0.03) });
    } else {
      const analysis = await this.analysisOf(bookId);
      if (!analysis) throw new Error('A developmental edit starts from the full analysis of the book. Run the full analysis on the Analysis screen first.');
      const inScope = analysis.result.chapters.filter((c) => options.chapterIds.includes(c.chapterId));
      if (!inScope.length) throw new Error('The chosen chapters are not covered by the analysis. Run the full analysis again.');
      for (let i = 0; i < inScope.length; i += CHAPTERS_PER_OUTLINE) {
        const window = inScope.slice(i, i + CHAPTERS_PER_OUTLINE);
        tasks.push({ kind: 'outline', input: { chapterIds: window.map((c) => c.chapterId) }, words: window.reduce((n, c) => n + c.words, 0) });
      }
    }

    const draft: Draft = { summaries: [], chapters: {} };
    await this.db.batch([
      // A new plan replaces an unapproved earlier plan of the same kind.
      { sql: "DELETE FROM plans WHERE book_id = ? AND kind = ? AND phase != 'approved'", params: [bookId, kind] },
      {
        sql: 'INSERT INTO plans (id, book_id, kind, phase, status, options, draft, model, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        params: [id, bookId, kind, 'planning', 'queued', JSON.stringify(options), JSON.stringify(draft), model, nowIso()],
      },
      ...tasks.map((task, position) => ({
        sql: 'INSERT INTO plan_tasks (id, plan_id, position, kind, status, input, words) VALUES (?,?,?,?,?,?,?)',
        params: [newId('pt'), id, position, task.kind, 'queued', JSON.stringify(task.input), task.words],
      })),
    ]);
    return (await this.get(id))!;
  }

  async get(id: string): Promise<Plan | null> {
    const rows = await this.db.select<PlanRow>(`${SELECT} WHERE p.id = ?`, [id]);
    return rows[0] ? toPlan(rows[0]) : null;
  }

  /** The plans of a book, newest first. */
  async list(bookId: string): Promise<Plan[]> {
    return (await this.db.select<PlanRow>(`${SELECT} WHERE p.book_id = ? ORDER BY p.created_at DESC, p.rowid DESC`, [bookId])).map(toPlan);
  }

  /** A plan that the AI is still drawing up (or that is on hold), if there is one. */
  async active(): Promise<Plan | null> {
    const rows = await this.db.select<PlanRow>(`${SELECT} WHERE p.status IN ('running', 'queued', 'paused') ORDER BY p.created_at, p.rowid LIMIT 1`);
    return rows[0] ? toPlan(rows[0]) : null;
  }

  async nextRunnable(): Promise<Plan | null> {
    const rows = await this.db.select<PlanRow>(
      `${SELECT} WHERE p.status IN ('running', 'queued') ORDER BY CASE p.status WHEN 'running' THEN 0 ELSE 1 END, p.created_at, p.rowid LIMIT 1`,
    );
    return rows[0] ? toPlan(rows[0]) : null;
  }

  async setStatus(id: string, status: PlanStatus, error: string | null = null): Promise<void> {
    const now = nowIso();
    // When the AI has finished (or was stopped), the plan is the publisher's to review.
    const finished = status === 'done' || status === 'cancelled';
    await this.db.execute(
      `UPDATE plans SET status = ?, error = ?,
         started_at = CASE WHEN ? = 'running' AND started_at IS NULL THEN ? ELSE started_at END,
         finished_at = CASE WHEN ? THEN ? ELSE NULL END,
         phase = CASE WHEN ? AND phase = 'planning' THEN 'review' ELSE phase END
       WHERE id = ?`,
      [status, error, status, now, finished ? 1 : 0, now, finished ? 1 : 0, id],
    );
  }

  /** Called when the app starts: a plan that was being drawn up is put on hold. */
  async recoverInterrupted(): Promise<number> {
    const interrupted = await this.db.select<{ id: string }>("SELECT id FROM plans WHERE status = 'running'");
    await this.db.batch([
      { sql: "UPDATE plan_tasks SET status = 'queued' WHERE status = 'running'" },
      { sql: "UPDATE plans SET status = 'paused', error = 'The app was closed while this plan was being made.' WHERE status = 'running'" },
    ]);
    return interrupted.length;
  }

  private async context(plan: Plan): Promise<PlanContext & { bookKind: BookKind }> {
    const book = await this.library.getBook(plan.bookId);
    if (!book) throw new Error('This book no longer exists.');
    const bible = await this.bibleOf(plan.bookId);
    const kind = book.bookType as BookKind;
    let audience: string | undefined;
    if (kind === 'children') {
      const limits = childrensLimits(book.wordCount);
      audience = plan.options.childrens === 'chapter-book' ? 'a chapter book for ages 6 to 10, grown from a shorter book' : `${limits.format.toLowerCase()}, ages ${limits.ages}`;
    }
    return { kind, bookKind: kind, language: book.language, bookTitle: book.title, strength: plan.options.strength, bible: bible ? bibleBrief(bible, 160) : '', instructions: book.instructions, audience };
  }

  private async nextPosition(planId: string): Promise<number> {
    return (await this.db.select<{ n: number }>('SELECT coalesce(max(position), -1) + 1 AS n FROM plan_items WHERE plan_id = ?', [planId]))[0].n;
  }

  async runNextTask(plan: Plan, provider: AiProvider, signal: AbortSignal, onToken?: (text: string) => void): Promise<boolean> {
    const rows = await this.db.select<{ id: string; kind: string; input: string }>("SELECT id, kind, input FROM plan_tasks WHERE plan_id = ? AND status = 'queued' ORDER BY position LIMIT 1", [plan.id]);
    const task = rows[0];
    if (!task) return false;
    await this.db.execute("UPDATE plan_tasks SET status = 'running' WHERE id = ?", [task.id]);
    const started = Date.now();
    try {
      const context = await this.context(plan);
      const draft = JSON.parse((await this.db.select<{ draft: string }>('SELECT draft FROM plans WHERE id = ?', [plan.id]))[0]?.draft ?? '{}') as Draft;
      const position = await this.nextPosition(plan.id);
      const statements: SqlStatement[] = [];
      let tokens = 0;
      const ask = async (request: { messages: { role: 'system' | 'user' | 'assistant'; content: string }[]; schema: Record<string, unknown> }, maxTokens: number) => {
        const reply = await provider.chat({ messages: request.messages, jsonSchema: request.schema, temperature: 0.4, maxTokens }, { signal, onToken });
        tokens += reply.completionTokens ?? 0;
        const parsed = parseJsonReply(reply.text);
        if (!parsed) throw new AiError('The model did not return a plan in the expected form.', true);
        return parsed;
      };

      if (task.kind === 'additions') {
        const { segment, budget } = JSON.parse(task.input) as { segment: Segment; budget: number };
        const kinds = expansionKinds(context.bookKind, false);
        // The most recent summaries, as many as fit: the passage is planned knowing what came before.
        const soFar: string[] = [];
        let words = 0;
        for (let i = draft.summaries.length - 1; i >= 0; i--) {
          const count = draft.summaries[i].split(/\s+/).length;
          if (words + count > 240 && soFar.length) break;
          soFar.unshift(draft.summaries[i]);
          words += count;
        }
        const raw = await withRetry(() => ask(buildAdditionsRequest(segment, budget, { ...context, soFar, kinds }), 700));
        const planned = normaliseAdditions(raw, segment, budget, kinds);
        if (planned.summary) {
          draft.summaries.push(`Chapter ${segment.chapterNumber}${segment.parts > 1 ? `, part ${segment.part}` : ''}: ${planned.summary}`);
          draft.chapters[segment.chapterId] = [draft.chapters[segment.chapterId], planned.summary].filter(Boolean).join(' ').slice(0, 600);
        }
        planned.additions.forEach((a, i) =>
          statements.push({ sql: ITEM_INSERT, params: [newId('pi'), plan.id, position + i, segment.chapterId, a.blockIndex, a.anchor, a.kind, '', a.what, '', a.question, a.words, null, 'ai'] }),
        );
      } else if (task.kind === 'chapters') {
        const { budget } = JSON.parse(task.input) as { budget: number };
        const all = contentChapters((await this.library.getAllChapters(plan.bookId)).map((c) => ({ id: c.id, title: c.title, blocks: c.blocks })));
        const bible = await this.bibleOf(plan.bookId);
        const known = new Map((bible?.chapterSummaries ?? []).map((c) => [c.chapterId, c.summary]));
        const outlines: (ChapterOutline & { id: string })[] = all.map((c, index) => ({
          id: c.id, number: index + 1, title: c.title, words: c.blocks.reduce((n, b) => n + (b.type === 'break' ? 0 : blockText(b).split(/\s+/).filter(Boolean).length), 0),
          summary: draft.chapters[c.id] || known.get(c.id) || '',
        }));
        const average = outlines.reduce((n, c) => n + c.words, 0) / Math.max(outlines.length, 1);
        const most = Math.min(6, Math.max(1, Math.round(budget / Math.max(average, 400))));
        const raw = await withRetry(() => ask(buildChaptersRequest(outlines, budget, most, context), 900));
        normaliseChapters(raw, outlines.length, budget, most).forEach((c, i) =>
          statements.push({ sql: ITEM_INSERT, params: [newId('pi'), plan.id, position + i, c.after > 0 ? outlines[c.after - 1].id : null, null, '', 'chapter', c.title, c.what, '', c.question, c.words, null, 'ai'] }),
        );
      } else {
        const { chapterIds } = JSON.parse(task.input) as { chapterIds: string[] };
        const analysis = await this.analysisOf(plan.bookId);
        if (!analysis) throw new Error('The analysis this plan was based on is gone. Run the full analysis again.');
        const numberOf = new Map(analysis.result.chapters.map((c) => [c.chapterId, c.number]));
        const idOf = new Map(analysis.result.chapters.map((c) => [c.number, c.chapterId]));
        const issues = await this.db.select<{ chapter_id: string | null; category: string; detail: string }>(
          "SELECT chapter_id, category, detail FROM issues WHERE analysis_id = ? AND source = 'ai' AND status = 'open' ORDER BY position",
          [analysis.id],
        );
        const synthesis = analysis.result.synthesis;
        const input: OutlineInput = {
          chapters: analysis.result.chapters.filter((c) => chapterIds.includes(c.chapterId)).map((c) => ({ number: c.number, title: c.title, words: c.words, summary: c.summary, tension: c.tension })),
          chapterCount: analysis.result.chapters.length,
          assessment: [synthesis?.summary, synthesis?.structure.assessment].filter(Boolean).join(' '),
          priorities: synthesis?.priorities ?? [],
          findings: issues
            .filter((i) => !i.chapter_id || chapterIds.includes(i.chapter_id))
            .map((i) => ({ chapter: i.chapter_id ? (numberOf.get(i.chapter_id) ?? null) : null, label: CATEGORY_INFO[i.category as keyof typeof CATEGORY_INFO]?.label ?? i.category, detail: i.detail })),
        };
        const kinds = developmentalKinds(context.bookKind);
        let steps;
        try {
          steps = normaliseSteps(await withRetry(() => ask(buildOutlineRequest(input, { ...context, kinds }), 1400)), input, kinds);
        } catch (e) {
          if (isAbort(e) || (e instanceof AiError && e.engineDown)) throw e;
          // The analysis already names the problems. Without a usable reply, the plan is drawn from it directly.
          steps = stepsFromFindings(input, kinds);
          if (!steps.length) throw e;
        }
        steps.forEach((step, i) =>
          statements.push({
            sql: ITEM_INSERT,
            params: [newId('pi'), plan.id, position + i, idOf.get(step.chapter) ?? null, null, '', step.kind, '', step.what, step.why, step.question, 0, step.moveAfter === null ? null : step.moveAfter === 0 ? '' : (idOf.get(step.moveAfter) ?? null), 'ai'],
          }),
        );
      }
      await this.db.batch([
        ...statements,
        { sql: 'UPDATE plans SET draft = ? WHERE id = ?', params: [JSON.stringify(draft), plan.id] },
        { sql: "UPDATE plan_tasks SET status = 'done', tokens = ?, ms = ?, error = NULL WHERE id = ?", params: [tokens, Date.now() - started, task.id] },
      ]);
      return true;
    } catch (e) {
      const requeue = isAbort(e) || (e instanceof AiError && e.engineDown);
      await this.db.execute('UPDATE plan_tasks SET status = ?, error = ?, ms = ? WHERE id = ?', [requeue ? 'queued' : 'failed', requeue ? null : e instanceof Error ? e.message : String(e), Date.now() - started, task.id]);
      throw e;
    }
  }

  // ----- The steps of a plan --------------------------------------------

  async items(planId: string): Promise<PlanItem[]> {
    return (await this.db.select<ItemRow>('SELECT * FROM plan_items WHERE plan_id = ? ORDER BY position', [planId])).map(toItem);
  }

  /** Changes a step. Only a plan that is still under review can be changed. */
  async updateItem(id: string, patch: Partial<Pick<PlanItem, 'kind' | 'title' | 'detail' | 'words' | 'answer' | 'status' | 'chapterId' | 'moveAfter'>>): Promise<void> {
    const columns: Record<string, string> = { kind: 'kind', title: 'title', detail: 'detail', words: 'words', answer: 'answer', status: 'status', chapterId: 'chapter_id', moveAfter: 'move_after' };
    const sets: string[] = [];
    const params: (string | number | null)[] = [];
    for (const [key, value] of Object.entries(patch)) {
      if (!(key in columns) || value === undefined) continue;
      sets.push(`${columns[key]} = ?`);
      params.push(key === 'words' ? Math.max(0, Math.round(Number(value) || 0)) : (value as string | null));
    }
    if (!sets.length) return;
    await this.db.execute(`UPDATE plan_items SET ${sets.join(', ')} WHERE id = ? AND plan_id IN (SELECT id FROM plans WHERE phase != 'approved')`, [...params, id]);
  }

  /** Adds a step of the publisher's own. */
  async addItem(planId: string, item: Pick<PlanItem, 'chapterId' | 'kind' | 'title' | 'detail' | 'words'>): Promise<PlanItem> {
    const id = newId('pi');
    await this.db.execute(ITEM_INSERT, [id, planId, await this.nextPosition(planId), item.chapterId, null, '', item.kind, item.title, item.detail, '', '', Math.max(0, Math.round(item.words)), null, 'you']);
    return (await this.items(planId)).find((i) => i.id === id)!;
  }

  async removeItem(id: string): Promise<void> {
    await this.db.execute("DELETE FROM plan_items WHERE id = ? AND plan_id IN (SELECT id FROM plans WHERE phase != 'approved')", [id]);
  }

  /** Throws a plan away. Suggestions it already produced stay in Review. */
  async discard(planId: string): Promise<void> {
    await this.db.execute('DELETE FROM plans WHERE id = ?', [planId]);
  }

  /**
   * Carries out an approved plan. A snapshot is saved first. Chapter moves
   * are made at once, new chapters are created empty, and an editing job is
   * queued for everything the AI is to write or rewrite. What that job
   * produces appears in Review as suggestions.
   */
  async approve(planId: string, edits: EditStore, model: string): Promise<EditJob | null> {
    const plan = await this.get(planId);
    if (!plan) throw new Error('This plan no longer exists.');
    if (plan.phase === 'approved') throw new Error('This plan was already approved.');
    if (plan.status === 'running' || plan.status === 'queued') throw new Error('The plan is still being made. Wait for it to finish, or stop it first.');
    const items = (await this.items(planId)).filter((i) => i.status === 'proposed' && (i.detail.trim() || i.title.trim()));
    if (!items.length) throw new Error('There is nothing in the plan to carry out. Add a step, or bring back one you skipped.');
    await this.library.createSnapshot(plan.bookId, plan.kind === 'expansion' ? 'Before the expansion' : 'Before the developmental edit', 'safety');

    const chapters = await this.library.getAllChapters(plan.bookId);
    const byId = new Map(chapters.map((c) => [c.id, c]));
    const withAnswer = (item: PlanItem) => `${item.detail.trim()}${item.answer.trim() ? ` The publisher adds: ${item.answer.trim()}` : ''}`;
    let job: EditJob | null = null;

    if (plan.kind === 'developmental') {
      for (const item of items.filter((i) => i.kind === 'move' && i.chapterId && i.moveAfter !== null)) {
        if (byId.has(item.chapterId!) && (item.moveAfter === '' || byId.has(item.moveAfter!))) await this.library.placeChapterAfter(item.chapterId!, item.moveAfter || null);
      }
      const directives: Record<string, string[]> = {};
      for (const item of items) {
        if (item.kind === 'move' || !item.chapterId || !byId.has(item.chapterId)) continue;
        (directives[item.chapterId] ??= []).push(`${ITEM_KINDS[item.kind].label}: ${withAnswer(item)}`);
      }
      if (Object.keys(directives).length) {
        job = await edits.createJob({ bookId: plan.bookId, level: 'developmental', strength: plan.options.strength, scope: { chapterIds: Object.keys(directives) }, styleGuide: plan.options.styleGuide, model, directives });
      }
    } else {
      const requests: WriteRequest[] = [];
      for (const item of items) {
        const words = Math.max(30, item.words);
        if (item.kind === 'chapter') {
          // A new chapter goes after the one named, or opens the book.
          const created = await this.library.addChapter(plan.bookId, item.chapterId && byId.has(item.chapterId) ? item.chapterId : null, item.title.trim() || 'New chapter');
          if (!item.chapterId) await this.library.placeChapterAfter(created.id, null);
          requests.push({ chapterId: created.id, itemId: item.id, kind: 'chapter', what: `A new chapter titled "${created.title}". ${withAnswer(item)}`, words, anchor: '', blockIndex: -1, note: item.answer.trim() || undefined, newChapter: true });
          continue;
        }
        const chapter = item.chapterId ? byId.get(item.chapterId) : undefined;
        if (!chapter) continue;
        const at = placeOf(chapter.blocks, item);
        requests.push({ chapterId: chapter.id, itemId: item.id, kind: item.kind, what: item.detail.trim(), words, anchor: at >= 0 ? runsToMarkup((chapter.blocks[at] as Exclude<Block, { type: 'break' }>).runs) : '', blockIndex: at, note: item.answer.trim() || undefined });
      }
      // Written in reading order, so that the queue follows the book.
      const order = new Map((await this.library.listChapters(plan.bookId)).map((h, index) => [h.id, index]));
      requests.sort((a, b) => (order.get(a.chapterId) ?? 0) - (order.get(b.chapterId) ?? 0) || a.blockIndex - b.blockIndex);
      if (requests.length) job = await edits.createWriteJob({ bookId: plan.bookId, strength: plan.options.strength, styleGuide: plan.options.styleGuide, model, requests });
    }

    await this.db.batch([
      { sql: "UPDATE plan_items SET status = 'approved' WHERE plan_id = ? AND status = 'proposed'", params: [planId] },
      { sql: "UPDATE plans SET phase = 'approved', status = 'done', job_id = ?, finished_at = ? WHERE id = ?", params: [job?.id ?? null, nowIso(), planId] },
      { sql: "UPDATE books SET status = 'editing' WHERE id = ? AND status IN ('imported', 'analyzed')", params: [plan.bookId] },
    ]);
    return job;
  }
}

/** The paragraph a planned addition follows: where the plan said, or failing that the end of the chapter. */
export function placeOf(blocks: Block[], item: Pick<PlanItem, 'blockIndex' | 'anchor'>): number {
  const usable = (index: number) => !!blocks[index] && blocks[index].type !== 'break';
  const wanted = normal(item.anchor);
  const matches = (index: number) => usable(index) && !!wanted && normal(blockText(blocks[index])).startsWith(wanted);
  if (item.blockIndex !== null && (matches(item.blockIndex) || (!wanted && usable(item.blockIndex)))) return item.blockIndex;
  if (wanted) for (let i = 0; i < blocks.length; i++) if (matches(i)) return i;
  for (let i = blocks.length - 1; i >= 0; i--) if (usable(i)) return i;
  return -1;
}
