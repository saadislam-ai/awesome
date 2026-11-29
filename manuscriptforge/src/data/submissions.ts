import type { AiProvider, ChatOptions } from '../core/ai/provider';
import type { BookKind } from '../core/analysis/deep';
import { CATEGORY_INFO, type BookStats, type Issue } from '../core/analysis/types';
import { decisionLabel, type Book, type Decision } from '../core/model/book';
import { assessSubmission, numbersOf, type Assessment, type AssessmentInput, type AssessmentNumbers } from '../core/submission/assess';
import { checkLetter, templateLetter, writeLetter, type LetterContext, type LetterPurpose, type LetterTone } from '../core/submission/letter';
import { withRetry } from '../core/edit/pipeline';
import { newId, nowIso } from '../core/util/id';
import type { Db } from '../platform/types';
import type { AnalysisResult } from './analysis';
import type { Library } from './library';

/** Who signs letters, and what they publish. Used for letters and for judging fit. */
export interface Publisher {
  name: string;
  house: string;
  /** What the publisher publishes, in their own words: genres, readers, lengths. */
  profile: string;
}

export const DEFAULT_PUBLISHER: Publisher = { name: 'Dr. Saad Islam', house: '', profile: '' };

export interface Letter {
  id: string;
  bookId: string;
  purpose: LetterPurpose;
  tone: LetterTone;
  body: string;
  /** How the first draft came about. Editing by hand does not change this. */
  source: 'ai' | 'template';
  model: string;
  createdAt: string;
  updatedAt: string;
  /** The day the publisher says they sent it, if they did. The app itself sends nothing. */
  sentAt: string | null;
  /** Things to look at before sending. */
  warnings: string[];
}

export type SubmissionEventKind = 'received' | 'assessed' | 'decision' | 'letter' | 'sent' | 'moved';

export interface SubmissionEvent {
  id: number;
  ts: string;
  kind: SubmissionEventKind;
  detail: string;
}

export interface SubmissionSummary {
  score: number;
  recommendation: Assessment['recommendation'];
  effort: Assessment['effort'];
}

interface LetterRow {
  id: string; book_id: string; purpose: string; tone: string; body: string; source: string; model: string; created_at: string; updated_at: string; sent_at: string | null;
}

/**
 * The record of a submission from a new author: the assessment, the
 * publisher's decision, the letters written to the author, and a dated
 * history of all of it.
 */
export class SubmissionStore {
  constructor(
    private readonly db: Db,
    private readonly library: Library,
  ) {}

  async getPublisher(): Promise<Publisher> {
    return { ...DEFAULT_PUBLISHER, ...(await this.library.getSetting<Partial<Publisher>>('publisher', {})) };
  }

  async setPublisher(publisher: Publisher): Promise<void> {
    await this.library.setSetting('publisher', publisher);
  }

  // ----- History --------------------------------------------------------

  async addEvent(bookId: string, kind: SubmissionEventKind, detail = ''): Promise<void> {
    await this.db.execute('INSERT INTO submission_events (book_id, ts, kind, detail) VALUES (?,?,?,?)', [bookId, nowIso(), kind, detail]);
  }

  /** What has happened to a submission, newest first. */
  async events(bookId: string): Promise<SubmissionEvent[]> {
    return this.db.select<SubmissionEvent>('SELECT id, ts, kind, detail FROM submission_events WHERE book_id = ? ORDER BY ts DESC, id DESC', [bookId]);
  }

  /** Records the publisher's decision. */
  async setDecision(bookId: string, decision: Decision): Promise<void> {
    const book = await this.library.getBook(bookId);
    if (!book) throw new Error('This book no longer exists.');
    if ((book.decision ?? 'under_review') === decision) return;
    await this.library.updateBook(bookId, { decision });
    await this.addEvent(bookId, 'decision', decisionLabel(decision));
  }

  /** Moves an accepted submission onto the publisher's own shelf. Its record goes with it. */
  async moveToMyBooks(bookId: string): Promise<void> {
    await this.library.updateBook(bookId, { category: 'mine' });
    await this.addEvent(bookId, 'moved', 'Moved to My Books');
  }

  // ----- The assessment ---------------------------------------------------

  private async analysisOf(bookId: string): Promise<{ id: string; stats: BookStats; result: AnalysisResult | null } | null> {
    const rows = await this.db.select<{ id: string; stats: string; result: string | null }>('SELECT id, stats, result FROM analyses WHERE book_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', [bookId]);
    if (!rows[0]) return null;
    return { id: rows[0].id, stats: JSON.parse(rows[0].stats) as BookStats, result: rows[0].result ? (JSON.parse(rows[0].result) as AnalysisResult) : null };
  }

  private async issuesOf(analysisId: string): Promise<(Issue & { status: string })[]> {
    const rows = await this.db.select<{ chapter_id: string | null; block_index: number | null; category: string; severity: string; quote: string; title: string; detail: string; suggestion: string; source: string; status: string }>(
      'SELECT chapter_id, block_index, category, severity, quote, title, detail, suggestion, source, status FROM issues WHERE analysis_id = ? ORDER BY position',
      [analysisId],
    );
    return rows.map((r) => ({
      chapterId: r.chapter_id, blockIndex: r.block_index, category: r.category as Issue['category'], severity: r.severity as Issue['severity'], quote: r.quote, title: r.title,
      detail: r.detail, suggestion: r.suggestion, source: r.source as Issue['source'], status: r.status,
    }));
  }

  /** What can be counted about a submission without any AI, once it has been analysed. Null before that. */
  async numbers(bookId: string): Promise<AssessmentNumbers | null> {
    const book = await this.library.getBook(bookId);
    const analysis = await this.analysisOf(bookId);
    if (!book || !analysis) return null;
    return numbersOf({ bookType: book.bookType as BookKind, genre: book.genre, wordCount: book.wordCount }, analysis.stats, await this.issuesOf(analysis.id), analysis.result?.synthesis ?? null);
  }

  /** True when the book has the full analysis that an assessment is drawn from. */
  async canAssess(bookId: string): Promise<boolean> {
    return !!(await this.analysisOf(bookId))?.result?.synthesis;
  }

  async getAssessment(bookId: string): Promise<Assessment | null> {
    const rows = await this.db.select<{ data: string }>('SELECT data FROM assessments WHERE book_id = ?', [bookId]);
    try {
      return rows[0] ? (JSON.parse(rows[0].data) as Assessment) : null;
    } catch {
      return null;
    }
  }

  private async store(bookId: string, assessment: Assessment): Promise<void> {
    await this.db.execute(
      'INSERT INTO assessments (book_id, data, created_at, updated_at) VALUES (?,?,?,?) ON CONFLICT(book_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
      [bookId, JSON.stringify(assessment), assessment.createdAt, assessment.updatedAt],
    );
  }

  /** Has the model assess a submission, from its full analysis. Replaces any earlier assessment. */
  async assess(bookId: string, provider: AiProvider, chat: ChatOptions = {}): Promise<{ assessment: Assessment; tokens: number }> {
    const book = await this.library.getBook(bookId);
    if (!book) throw new Error('This book no longer exists.');
    const analysis = await this.analysisOf(bookId);
    const synthesis = analysis?.result?.synthesis;
    if (!analysis || !synthesis) throw new Error('An assessment is drawn from the full analysis of the manuscript. Run the full analysis first.');
    const issues = await this.issuesOf(analysis.id);
    const kind = book.bookType as BookKind;
    const numbers = numbersOf({ bookType: kind, genre: book.genre, wordCount: book.wordCount }, analysis.stats, issues, synthesis);
    const weight = { high: 0, medium: 1, low: 2 } as const;
    const input: AssessmentInput = {
      book: { title: book.title, author: book.author, bookType: kind, genre: book.genre, language: book.language, wordCount: book.wordCount },
      profile: (await this.getPublisher()).profile,
      stats: analysis.stats, synthesis, numbers,
      findings: issues
        .filter((i) => i.status !== 'dismissed' && i.source === 'ai')
        .sort((a, b) => weight[a.severity] - weight[b.severity])
        .map((i) => `${CATEGORY_INFO[i.category].label}: ${i.detail}`),
    };
    const { assessment: made, tokens } = await withRetry(() => assessSubmission(provider, input, chat));
    const now = nowIso();
    const assessment: Assessment = { ...made, edited: false, model: provider.label, createdAt: now, updatedAt: now };
    await this.store(bookId, assessment);
    await this.addEvent(bookId, 'assessed', `Scored ${assessment.score} out of 100`);
    return { assessment, tokens };
  }

  /** Saves the publisher's own changes to an assessment. */
  async updateAssessment(bookId: string, patch: Partial<Pick<Assessment, 'score' | 'verdict' | 'strengths' | 'weaknesses' | 'market' | 'effort' | 'effortReason' | 'recommendation' | 'reason'>>): Promise<Assessment> {
    const current = await this.getAssessment(bookId);
    if (!current) throw new Error('This manuscript has not been assessed yet.');
    const next: Assessment = { ...current, ...patch, edited: true, updatedAt: nowIso() };
    if (patch.score !== undefined) next.score = Math.min(100, Math.max(1, Math.round(Number(patch.score) || current.score)));
    await this.store(bookId, next);
    return next;
  }

  /** Score and recommendation of every assessed book, for the library. */
  async summaries(): Promise<Record<string, SubmissionSummary>> {
    const rows = await this.db.select<{ book_id: string; data: string }>('SELECT book_id, data FROM assessments');
    const out: Record<string, SubmissionSummary> = {};
    for (const row of rows) {
      try {
        const a = JSON.parse(row.data) as Assessment;
        out[row.book_id] = { score: a.score, recommendation: a.recommendation, effort: a.effort };
      } catch {
        // An unreadable record is simply not shown.
      }
    }
    return out;
  }

  // ----- Letters ----------------------------------------------------------

  private toLetter(row: LetterRow, book: Pick<Book, 'title' | 'author'>, facts: string): Letter {
    const purpose = row.purpose as LetterPurpose;
    return {
      id: row.id, bookId: row.book_id, purpose, tone: row.tone as LetterTone, body: row.body, source: row.source as Letter['source'], model: row.model,
      createdAt: row.created_at, updatedAt: row.updated_at, sentAt: row.sent_at, warnings: checkLetter(row.body, { purpose, title: book.title, author: book.author, facts }),
    };
  }

  /** The letters written for a submission, newest first. */
  async letters(bookId: string): Promise<Letter[]> {
    const book = await this.library.getBook(bookId);
    if (!book) return [];
    const assessment = await this.getAssessment(bookId);
    const facts = assessment ? [assessment.verdict, ...assessment.strengths, ...assessment.weaknesses, assessment.market, assessment.reason].join(' ') : '';
    return (await this.db.select<LetterRow>('SELECT * FROM letters WHERE book_id = ? ORDER BY created_at DESC, rowid DESC', [bookId])).map((row) => this.toLetter(row, book, facts));
  }

  /** What a letter may say about the book: only what the assessment says. */
  async letterContext(bookId: string, options: { purpose: LetterPurpose; tone: LetterTone; note?: string; language?: string }): Promise<LetterContext> {
    const book = await this.library.getBook(bookId);
    if (!book) throw new Error('This book no longer exists.');
    const assessment = await this.getAssessment(bookId);
    const publisher = await this.getPublisher();
    return {
      author: book.author, title: book.title, publisherName: publisher.name, publisherHouse: publisher.house, purpose: options.purpose, tone: options.tone,
      verdict: assessment?.verdict ?? '', strengths: assessment?.strengths ?? [], weaknesses: assessment?.weaknesses ?? [], note: options.note, language: options.language,
    };
  }

  /**
   * Drafts a letter: with the model when one is given, from the plain
   * template otherwise. The draft is saved and can then be edited.
   */
  async draftLetter(bookId: string, options: { purpose: LetterPurpose; tone: LetterTone; note?: string; language?: string }, provider: AiProvider | null, chat: ChatOptions = {}): Promise<Letter> {
    const context = await this.letterContext(bookId, options);
    const body = provider ? (await withRetry(() => writeLetter(provider, context, chat))).letter : templateLetter(context);
    const id = newId('lt');
    const now = nowIso();
    await this.db.execute('INSERT INTO letters (id, book_id, purpose, tone, body, source, model, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', [
      id, bookId, options.purpose, options.tone, body, provider ? 'ai' : 'template', provider?.label ?? '', now, now,
    ]);
    await this.addEvent(bookId, 'letter', `Letter drafted (${options.purpose === 'accept' ? 'accept' : options.purpose === 'decline' ? 'decline' : 'ask for a revision'})`);
    return (await this.letters(bookId)).find((l) => l.id === id)!;
  }

  /** Has the model write an existing letter again, with a change the publisher asks for. */
  async rewriteLetter(letterId: string, note: string, provider: AiProvider, chat: ChatOptions = {}): Promise<void> {
    const rows = await this.db.select<LetterRow>('SELECT * FROM letters WHERE id = ?', [letterId]);
    const row = rows[0];
    if (!row) throw new Error('This letter no longer exists.');
    const context = await this.letterContext(row.book_id, { purpose: row.purpose as LetterPurpose, tone: row.tone as LetterTone, note });
    const { letter } = await writeLetter(provider, context, chat, row.body);
    await this.db.execute('UPDATE letters SET body = ?, updated_at = ? WHERE id = ?', [letter, nowIso(), letterId]);
  }

  async saveLetter(letterId: string, body: string): Promise<void> {
    await this.db.execute('UPDATE letters SET body = ?, updated_at = ? WHERE id = ?', [body, nowIso(), letterId]);
  }

  async deleteLetter(letterId: string): Promise<void> {
    await this.db.execute('DELETE FROM letters WHERE id = ?', [letterId]);
  }

  /** Records that the publisher sent a letter (by their own post or email), or takes that record back. */
  async markSent(letterId: string, sent: boolean): Promise<void> {
    const rows = await this.db.select<{ book_id: string; sent_at: string | null }>('SELECT book_id, sent_at FROM letters WHERE id = ?', [letterId]);
    if (!rows[0] || !!rows[0].sent_at === sent) return;
    await this.db.execute('UPDATE letters SET sent_at = ? WHERE id = ?', [sent ? nowIso() : null, letterId]);
    if (sent) await this.addEvent(rows[0].book_id, 'sent', 'Letter sent to the author');
  }
}
