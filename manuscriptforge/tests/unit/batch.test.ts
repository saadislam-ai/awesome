import initSqlJs from 'sql.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AiProvider } from '../../src/core/ai/provider';
import { detectChapters } from '../../src/core/import';
import { AnalysisStore } from '../../src/data/analysis';
import { BatchStore } from '../../src/data/batch';
import { EditStore } from '../../src/data/edits';
import { Library } from '../../src/data/library';
import { JobRunner } from '../../src/data/runner';
import { MemoryFiles } from '../../src/platform/memory';
import { createSqlJsDb } from '../../src/platform/sqljs';
import type { Db } from '../../src/platform/types';
import { importFixture } from './helpers';

let db: Db;
let library: Library;
let edits: EditStore;
let analyses: AnalysisStore;
let batches: BatchStore;

function stores() {
  library = new Library(db, new MemoryFiles());
  edits = new EditStore(db, library);
  analyses = new AnalysisStore(db, library);
  batches = new BatchStore(library, edits, analyses);
}

beforeEach(async () => {
  const SQL = await initSqlJs();
  db = createSqlJsDb(new SQL.Database());
  stores();
  await library.init();
});

async function add(fixture: string): Promise<string> {
  const result = await importFixture(fixture);
  const { chapters } = detectChapters(result.blocks, 'auto', result.meta);
  return (await library.createBook({ category: 'mine', title: result.meta.title!, author: result.meta.author, language: 'en', chapters })).id;
}

const SEGMENT = { summary: 'Mara waits.', characters: [{ name: 'Mara Ellison', aliases: ['Mara'], description: 'keeper of the key' }], relationships: [], settings: [], events: [], terms: [], pov: 'third person', tense: 'past', tension: 5, pace: 'steady', issues: [] };
const SYNTHESIS = { summary: 'A lighthouse is lit again after eleven dark years.', structure: { parts: [], assessment: '' }, themes: [], tone: '', audience: '', arcs: [], ratings: [], strengths: [], priorities: [], voice: { description: 'Plain sentences.', dialogueStyle: '', devices: [] }, bookIssues: [] };

/** Plays analyst and proofreader. `order` records what was asked for, in sequence. */
function model(order: string[], stopAfter = Infinity): AiProvider {
  let calls = 0;
  return {
    kind: 'custom', label: 'night-model',
    async chat(request, options) {
      // After this many requests the model never answers again, as when the app is closed mid-request.
      if (++calls > stopAfter) await new Promise(() => undefined);
      if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const system = request.messages[0].content;
      const user = request.messages[request.messages.length - 1].content;
      if (user.includes('Chapter notes (with')) return order.push('synthesis'), { text: JSON.stringify(SYNTHESIS) };
      if (/\nChapter \d+: [^\n]*\nPassage:/.test(user)) return order.push('read'), { text: JSON.stringify(SEGMENT) };
      order.push(system.includes('Mara Ellison') ? 'edit-with-bible' : 'edit');
      return { text: [...user.matchAll(/<p id="(\d+)">([\s\S]*?)<\/p>/g)].map(([, id, t]) => `<p id="${id}">${t.replace('The lamp', 'The great lamp')}</p>`).join('\n') };
    },
  };
}

/** Works the queue the way the app does: run until idle, let the run move on, and again until it is over. */
async function work(provider: AiProvider): Promise<void> {
  for (let round = 0; round < 12; round++) {
    const runner = new JobRunner([edits, analyses], () => provider);
    runner.kick();
    await runner.idle();
    if ((await batches.advance()).state !== 'running') return;
    if (!(await edits.nextRunnable()) && !(await analyses.nextRunnable())) return;
  }
}

describe('the overnight run', () => {
  it('works through whole books unattended, and plans an edit only once its analysis is done', async () => {
    const novel = await add('novel.docx');
    const guide = await add('nonfiction.docx');
    const order: string[] = [];
    const batch = await batches.start({ books: [{ bookId: novel, task: 'analysis+line' }, { bookId: guide, task: 'proofread' }, { bookId: 'gone', task: 'analysis' }], model: '/models/big.gguf', modelName: 'night-model', strength: 'medium', styleGuide: 'British spelling' });
    // A book that no longer exists is left out. The edit of the novel waits for its analysis.
    expect(batch.items.map((i) => [i.title, i.task, !!i.analysisId, !!i.jobId])).toEqual([['The Lighthouse at Marrow Point', 'analysis+line', true, false], ['The Quiet Hour', 'proofread', false, true]]);
    await expect(batches.start({ books: [{ bookId: novel, task: 'analysis' }], model: '', modelName: '', strength: 'medium', styleGuide: '' })).rejects.toThrow('already going');

    await work(model(order));
    const done = (await batches.get())!;
    expect(done.state).toBe('done');
    expect(done.finishedAt).not.toBeNull();
    expect(done.items.map((i) => i.state)).toEqual(['done', 'done']);
    expect(done.items[0].note).toMatch(/^analysed, \d+ suggestions? to review$/);
    // The line edit was planned after the analysis, so it was told who is who in the book.
    expect(order.indexOf('synthesis')).toBeLessThan(order.indexOf('edit-with-bible'));
    expect(order.filter((o) => o === 'edit-with-bible').length).toBeGreaterThan(0);
    const job = (await edits.getJob(done.items[0].jobId!))!;
    expect(job).toMatchObject({ level: 'line', status: 'done', model: 'night-model' });
    expect(job.options.styleGuide).toBe('British spelling');
    expect(job.options.names).toContain('Mara Ellison');
    // Nothing in either book was changed: the results are suggestions.
    expect((await library.getBook(novel))!.wordCount).toBe(567);
    expect((await edits.listSuggestions(novel)).length).toBeGreaterThan(0);
  });

  it('carries on after the app was closed in the middle of it', async () => {
    const novel = await add('novel.docx');
    const order: string[] = [];
    await batches.start({ books: [{ bookId: novel, task: 'analysis+line' }], model: '/models/big.gguf', modelName: 'night-model', strength: 'light', styleGuide: '' });
    // The app is closed after two passages: the request in flight is cut off.
    const closing = model(order, 2);
    const first = new JobRunner([edits, analyses], () => closing);
    first.kick();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect((await analyses.active())!.status).toBe('running');

    // The app starts again: new stores over the same library.
    stores();
    expect(await analyses.recoverInterrupted()).toBe(1);
    await edits.recoverInterrupted();
    const resumedRun = (await batches.advance())!;
    expect(resumedRun.state).toBe('running');
    expect(resumedRun.items[0]).toMatchObject({ state: 'on-hold', note: 'The app was closed while this analysis was running.' });
    const open = await batches.openWork();
    expect(open).toEqual([resumedRun.items[0].analysisId]);
    const runner = new JobRunner([edits, analyses], () => model(order));
    for (const id of open) await runner.resume(id);
    await runner.idle();
    await work(model(order));
    const done = (await batches.get())!;
    expect(done).toMatchObject({ state: 'done', model: '/models/big.gguf' });
    expect(done.items[0].state).toBe('done');
    // The passages read before the restart were not read again.
    const analysis = (await analyses.get(done.items[0].analysisId!))!;
    expect(order.filter((o) => o === 'read')).toHaveLength(analysis.passages);
  });

  it('can be stopped early, keeping what was done', async () => {
    const novel = await add('novel.docx');
    const guide = await add('nonfiction.docx');
    await batches.start({ books: [{ bookId: novel, task: 'proofread' }, { bookId: guide, task: 'proofread' }], model: '', modelName: 'night-model', strength: 'medium', styleGuide: '' });
    const stopped = (await batches.stop())!;
    expect(stopped.state).toBe('stopped');
    expect(stopped.items.every((i) => i.note === 'Not finished: the run was stopped.')).toBe(true);
    // A stopped run no longer moves on by itself, and a new one can be planned.
    expect((await batches.advance()).state).toBe('stopped');
    expect((await batches.start({ books: [{ bookId: novel, task: 'analysis' }], model: '', modelName: 'm', strength: 'medium', styleGuide: '' })).state).toBe('running');
  });
});
