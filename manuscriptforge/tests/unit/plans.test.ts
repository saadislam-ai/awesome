import initSqlJs from 'sql.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { HttpProvider, type AiProvider, type ChatRequest } from '../../src/core/ai/provider';
import { parseDevelopReply } from '../../src/core/edit/develop';
import { mixedUpParagraphs } from '../../src/core/edit/gates';
import { childrensLimits, normaliseAdditions, normaliseSteps, wordsToAdd, type OutlineInput } from '../../src/core/edit/expand';
import { checkNewText, parseWrittenText } from '../../src/core/edit/newtext';
import { findVerifyMarks, markUnverifiedClaims, removeVerifyMark, sentencePieces } from '../../src/core/edit/verify';
import { detectChapters } from '../../src/core/import';
import { blockText, paragraph, type Block } from '../../src/core/model/blocks';
import { countWords } from '../../src/core/text/words';
import { AnalysisStore } from '../../src/data/analysis';
import { EditStore, type Suggestion } from '../../src/data/edits';
import { Library } from '../../src/data/library';
import { PlanStore, placeOf } from '../../src/data/plans';
import { JobRunner } from '../../src/data/runner';
import { MemoryFiles } from '../../src/platform/memory';
import { createSqlJsDb } from '../../src/platform/sqljs';
import type { Db } from '../../src/platform/types';
import { importFixture } from './helpers';

let db: Db;
let library: Library;
let edits: EditStore;
let plans: PlanStore;
let analyses: AnalysisStore;

async function addBook(fixture: string, bookType: 'fiction' | 'nonfiction' | 'children' = 'fiction'): Promise<string> {
  const result = await importFixture(fixture);
  const { chapters } = detectChapters(result.blocks, 'auto', result.meta);
  return (await library.createBook({ category: 'mine', title: result.meta.title!, author: result.meta.author, language: 'en', bookType, chapters })).id;
}

beforeEach(async () => {
  const SQL = await initSqlJs();
  db = createSqlJsDb(new SQL.Database());
  library = new Library(db, new MemoryFiles());
  await library.init();
  edits = new EditStore(db, library);
  plans = new PlanStore(db, library);
  analyses = new AnalysisStore(db, library);
});

type Kind = 'additions' | 'chapters' | 'steps' | 'beats' | 'consistency' | 'write' | 'develop' | 'other';

interface Script {
  additions?: (user: string, budget: number) => object;
  chapters?: object;
  steps?: object | string;
  write?: (user: string, call: number) => string;
  develop?: (user: string) => string;
  contradictions?: object[];
}

/** A stand-in model that plans and writes on cue. It records what it was asked. */
function author(script: Script = {}): AiProvider & { requests: { kind: Kind; request: ChatRequest }[]; count(kind: Kind): number } {
  const requests: { kind: Kind; request: ChatRequest }[] = [];
  let writes = 0;
  return {
    kind: 'custom', label: 'author', requests,
    count: (kind) => requests.filter((r) => r.kind === kind).length,
    async chat(request, options) {
      const system = request.messages[0].content;
      const user = request.messages[request.messages.length - 1].content;
      const first = request.messages[1]?.content ?? user;
      const kind: Kind = first.includes('Passage, with numbered paragraphs:') ? 'additions'
        : first.includes('The chapters as they stand:') ? 'chapters'
        : first.includes('one field, "steps"') ? 'steps'
        : first.includes('"parts": a list of exactly') ? 'beats'
        : first.includes('Established facts:') ? 'consistency'
        : system.startsWith('You are a skilled ghostwriter') ? 'write'
        : system.startsWith('You are a developmental editor revising') ? 'develop'
        : 'other';
      requests.push({ kind, request });
      if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const json = (value: unknown) => ({ text: typeof value === 'string' ? value : JSON.stringify(value), completionTokens: 80 });
      if (kind === 'additions') {
        const budget = Number(/wants about (\d+) more words/.exec(user)![1]);
        return json(script.additions?.(user, budget) ?? { summary: 'Things happen in this passage.', additions: [{ after: 1, kind: 'description', what: 'Describe the cliff path in the dark and the sound of the sea below.', words: budget, question: '' }] });
      }
      if (kind === 'chapters') return json(script.chapters ?? { chapters: [] });
      if (kind === 'steps') return json(script.steps ?? { steps: [] });
      if (kind === 'beats') {
        const count = Number(/exactly (\d+) strings/.exec(user)![1]);
        return json({ parts: Array.from({ length: count }, (_, i) => `Beat ${i + 1}: the evening moves on.`) });
      }
      if (kind === 'consistency') return json({ contradictions: script.contradictions ?? [] });
      if (kind === 'write') {
        writes++;
        return { text: script.write?.(user, writes) ?? `The path was narrow and wet, and Mara kept one hand on the rail.\n\nBelow her the sea turned over in the dark. Piece ${writes}.`, completionTokens: 120 };
      }
      if (kind === 'develop') return { text: script.develop?.(user) ?? '', completionTokens: 150 };
      return { text: [...user.matchAll(/<p id="(\d+)">([\s\S]*?)<\/p>/g)].map(([, id, t]) => `<p id="${id}">${t}</p>`).join('\n'), completionTokens: 40 };
    },
  };
}

async function run(provider: AiProvider): Promise<void> {
  const runner = new JobRunner([edits, analyses, plans], () => provider);
  runner.kick();
  await runner.idle();
}

const texts = async (chapterId: string) => (await library.getChapter(chapterId))!.blocks.map((b) => (b.type === 'break' ? '* * *' : blockText(b)));
const pendingOf = async (bookId: string) => (await edits.listSuggestions(bookId)).filter((s) => s.status === 'pending');
const accept = (s: Suggestion) => edits.decide([{ suggestionId: s.id, changes: { 0: 'accept' } }]);
const undo = (s: Suggestion) => edits.decide([{ suggestionId: s.id, changes: { 0: null } }]);
const reject = (s: Suggestion) => edits.decide([{ suggestionId: s.id, changes: { 0: 'reject' } }]);

describe('an expansion plan', () => {
  it('is drawn up passage by passage within the word budget, and waits for approval', async () => {
    const bookId = await addBook('novel.docx');
    const heads = await library.listChapters(bookId);
    const model = author();
    const plan = await plans.create(bookId, 'expansion', { strength: 'medium', chapterIds: heads.map((h) => h.id), target: { type: 'percent', percent: 50 } }, 'author');
    expect(plan).toMatchObject({ kind: 'expansion', phase: 'planning', status: 'queued' });
    // Half of the 560 words of story, spread over the four chapters that have text (the title page is left out).
    expect(plan.options.addWords).toBe(280);
    expect(plan.tasks).toBe(4);
    await run(model);

    const ready = (await plans.get(plan.id))!;
    expect(ready).toMatchObject({ phase: 'review', status: 'done', tasksDone: 4 });
    const items = await plans.items(plan.id);
    expect(items).toHaveLength(4);
    expect(items.reduce((n, i) => n + i.words, 0)).toBeGreaterThan(250);
    expect(items.reduce((n, i) => n + i.words, 0)).toBeLessThan(320);
    // Each step names its chapter and the paragraph the new text would follow.
    expect(items[0]).toMatchObject({ chapterId: heads[1].id, blockIndex: 0, kind: 'description', status: 'proposed', source: 'ai' });
    expect(items[0].anchor).toBe('The lamp had not been lit for eleven years when the first');
    // Later passages are planned knowing what came before, and no request holds more than a passage.
    const requests = model.requests.filter((r) => r.kind === 'additions').map((r) => r.request);
    expect(requests[2].messages[1].content).toContain('The book so far:\nChapter 1: Things happen in this passage.');
    expect(requests.every((r) => r.jsonSchema && r.messages[1].content.split(/\s+/).length < 1900)).toBe(true);
    // Nothing has been written and the book is untouched.
    expect(model.count('write')).toBe(0);
    expect(await pendingOf(bookId)).toHaveLength(0);
    expect((await library.getBook(bookId))!.wordCount).toBe(567);
  });

  it('can be edited before approval: steps reworded, resized, skipped, and added by hand', async () => {
    const bookId = await addBook('novel.docx');
    const heads = await library.listChapters(bookId);
    // The publisher has already worked on the book by hand since it was imported.
    await library.saveChapter(heads[0].id, [paragraph('The Lighthouse at Marrow Point'), paragraph('A novel')]);
    const plan = await plans.create(bookId, 'expansion', { strength: 'medium', chapterIds: [heads[2].id, heads[3].id], target: { type: 'percent', percent: 40 } });
    const model = author({ additions: (_user, budget) => ({ summary: 's', additions: [{ after: 2, kind: 'dialogue', what: 'Let Tomas argue his side for longer before she refuses.', words: budget, question: 'Does Tomas know about the letters yet?' }] }) });
    await run(model);
    const [first, second] = await plans.items(plan.id);
    expect(first.question).toBe('Does Tomas know about the letters yet?');
    await plans.updateItem(first.id, { detail: 'Let Tomas make a real case for selling.', words: 120, answer: 'No, he does not know yet.' });
    await plans.updateItem(second.id, { status: 'skipped' });
    const own = await plans.addItem(plan.id, { chapterId: heads[3].id, kind: 'scene', title: '', detail: 'Mara stops at the chandlery and almost turns back.', words: 90 });
    expect(own).toMatchObject({ source: 'you', status: 'proposed' });

    const job = (await plans.approve(plan.id, edits, 'author'))!;
    expect(job).toMatchObject({ level: 'expand', tasks: 2, words: 210 });
    expect((await plans.get(plan.id))!).toMatchObject({ phase: 'approved', jobId: job.id });
    // An approved plan is a record: it can no longer be changed.
    await plans.updateItem(first.id, { detail: 'changed after approval' });
    expect((await plans.items(plan.id))[0].detail).toBe('Let Tomas make a real case for selling.');
    await expect(plans.approve(plan.id, edits, 'author')).rejects.toThrow('already approved');
    // The text as it stood was saved as a version before anything could change.
    expect((await library.listVersions(bookId)).map((v) => v.name)).toContain('Before the expansion');

    await run(model);
    const writes = model.requests.filter((r) => r.kind === 'write').map((r) => r.request.messages[1].content);
    expect(writes).toHaveLength(2);
    expect(writes[0]).toContain('Your task (dialogue): Let Tomas make a real case for selling.');
    expect(writes[0]).toContain('The publisher adds: No, he does not know yet.');
    expect(writes[0]).toContain('Write about 120 words.');
    // The writer sees the text on both sides of the place, and nothing like the whole chapter.
    expect(writes[0]).toContain('The text just before the new passage:');
    expect(writes[0]).toMatch(/The text just after it:\n“It is not for sale, Tomas\.”/);
    // The step the publisher skipped was not written. Their own step goes at the end of its chapter.
    expect(writes[1]).toContain('Mara stops at the chandlery');
    expect(writes[1]).toContain('Nothing follows it yet.');
    expect((await plans.items(plan.id)).map((i) => i.status)).toEqual(['written', 'skipped', 'written']);
  });

  it('offers what was written as new paragraphs that can be accepted, undone, edited and redone', async () => {
    const bookId = await addBook('novel.docx');
    const heads = await library.listChapters(bookId);
    const chapterOne = heads[2].id;
    const before = await texts(chapterOne);
    const plan = await plans.create(bookId, 'expansion', { strength: 'medium', chapterIds: [chapterOne], target: { type: 'percent', percent: 30 } });
    const model = author({ additions: (_u, budget) => ({ summary: 's', additions: [{ after: 2, kind: 'dialogue', what: 'Let Tomas argue his side.', words: budget, question: '' }] }) });
    await run(model);
    await plans.approve(plan.id, edits, 'author');
    await run(model);

    const [suggestion] = await pendingOf(bookId);
    expect(suggestion).toMatchObject({ kind: 'insert', level: 'expand', original: '', blockIndex: 2, note: 'Dialogue: Let Tomas argue his side.' });
    expect(suggestion.revised.split('\n\n')).toHaveLength(2);
    expect(suggestion.hunks).toHaveLength(1);
    expect(suggestion.hunks[0].kind).toBe('addition');
    // Until it is accepted, the chapter is exactly as the author wrote it.
    expect(await texts(chapterOne)).toEqual(before);

    await accept(suggestion);
    const grown = await texts(chapterOne);
    expect(grown).toHaveLength(before.length + 2);
    expect(grown.slice(0, 2)).toEqual(before.slice(0, 2));
    expect(grown[2]).toBe('The path was narrow and wet, and Mara kept one hand on the rail.');
    expect(grown.slice(4)).toEqual(before.slice(2));
    expect((await library.getBook(bookId))!.wordCount).toBeGreaterThan(567);

    // Undo takes exactly those paragraphs out again.
    await undo((await edits.listSuggestions(bookId))[0]);
    expect(await texts(chapterOne)).toEqual(before);

    // The proposal can be edited by hand, and is then accepted like any other.
    await edits.revise(suggestion.id, 'One paragraph of my own.', 'Edited by hand', []);
    await accept((await edits.listSuggestions(bookId))[0]);
    expect((await texts(chapterOne))[2]).toBe('One paragraph of my own.');
    expect(await texts(chapterOne)).toHaveLength(before.length + 1);

    // "Redo with a note" takes the accepted text out, writes it again, and offers the new version.
    await edits.regenerate(suggestion.id, author({ write: () => 'A shorter version of the exchange, just as the publisher asked.' }), 'shorter', (await edits.getJob(suggestion.jobId!))!.options);
    expect(await texts(chapterOne)).toEqual(before);
    const redone = (await edits.listSuggestions(bookId))[0];
    expect(redone).toMatchObject({ status: 'pending', revised: 'A shorter version of the exchange, just as the publisher asked.' });
    await reject(redone);
    expect(await texts(chapterOne)).toEqual(before);
  });

  it('sets a suggestion aside when the text around it was changed by hand', async () => {
    const bookId = await addBook('novel.docx');
    const heads = await library.listChapters(bookId);
    const chapterId = heads[2].id;
    const plan = await plans.create(bookId, 'expansion', { strength: 'medium', chapterIds: [chapterId], target: { type: 'percent', percent: 30 } });
    const model = author();
    await run(model);
    await plans.approve(plan.id, edits, 'author');
    await run(model);
    const [suggestion] = await pendingOf(bookId);
    await accept(suggestion);
    // The publisher rewrites the new paragraph in the editor.
    const chapter = (await library.getChapter(chapterId))!;
    await library.saveChapter(chapterId, chapter.blocks.map((b, i) => (i === 1 ? paragraph('Rewritten by hand.') : b)));
    const result = await undo((await edits.listSuggestions(bookId))[0]);
    expect(result.stale).toEqual([suggestion.id]);
    expect((await texts(chapterId))[1]).toBe('Rewritten by hand.');
  });

  it('writes a long addition in parts, each continuing from the last', async () => {
    const bookId = await addBook('novel.docx');
    const heads = await library.listChapters(bookId);
    const plan = await plans.create(bookId, 'expansion', { strength: 'medium', chapterIds: [heads[4].id], target: { type: 'total', words: 567 + 1300 } });
    const model = author({
      additions: () => ({ summary: 's', additions: [{ after: 1, kind: 'scene', what: 'The village waits on the cliff as the light fails.', words: 1300, question: '' }] }),
      write: (_user, call) => `Part ${call} begins here and carries the evening forward by another small step.\n\nPart ${call} ends here.`,
    });
    await run(model);
    await plans.approve(plan.id, edits, 'author');
    await run(model);
    expect(model.count('beats')).toBe(1);
    const writes = model.requests.filter((r) => r.kind === 'write').map((r) => r.request.messages[1].content);
    expect(writes).toHaveLength(3);
    expect(writes[0]).toContain('This is part 1 of 3. In this part: Beat 1');
    expect(writes[0]).toContain('The next part will cover: Beat 2');
    // The second part continues from the end of the first, not from the chapter.
    expect(writes[1]).toMatch(/The text just before the new passage:\nPart 1 begins here[\s\S]*Part 1 ends here\./);
    expect(writes[2]).toContain('This part brings the new passage to its end.');
    const [suggestion] = await pendingOf(bookId);
    expect(suggestion.revised.split('\n\n')).toHaveLength(6);
    // Far shorter than asked for: the publisher is told.
    expect(suggestion.flags).toContain('short');
  });

  it('can propose whole new chapters, which enter the book only when their text is accepted', async () => {
    const bookId = await addBook('novel.docx');
    const heads = await library.listChapters(bookId);
    const plan = await plans.create(bookId, 'expansion', { strength: 'medium', chapterIds: heads.map((h) => h.id), target: { type: 'total', words: 2600 }, newChapters: true });
    // Three tenths of the new words are kept back for new chapters.
    expect(plan.tasks).toBe(5);
    const model = author({ chapters: { chapters: [{ after: 3, title: 'The Chandlery', what: 'Mara buys the oil and hears what the village says about her grandfather.', words: 400, question: '' }, { after: 99, title: '', what: 'x', words: 5 }] } });
    await run(model);
    const chapterRequest = model.requests.find((r) => r.kind === 'chapters')!.request.messages[1].content;
    expect(chapterRequest).toContain('3. Chapter Two (146 words): Things happen in this passage.');
    const items = await plans.items(plan.id);
    const proposal = items.find((i) => i.kind === 'chapter')!;
    expect(proposal).toMatchObject({ title: 'The Chandlery', chapterId: heads[3].id, words: 400 });
    expect(items.filter((i) => i.kind === 'chapter')).toHaveLength(1);
    for (const item of items) if (item.kind !== 'chapter') await plans.updateItem(item.id, { status: 'skipped' });

    await plans.approve(plan.id, edits, 'author');
    const after = await library.listChapters(bookId);
    expect(after.map((h) => h.title)).toEqual(['Title page', 'Prologue', 'Chapter One', 'Chapter Two', 'The Chandlery', 'Chapter Three']);
    expect(after[4].wordCount).toBe(0);
    await run(model);
    const write = model.requests.find((r) => r.kind === 'write')!.request.messages[1].content;
    // A new chapter takes its bearings from the end of the one before and the start of the one after.
    expect(write).toContain('She told herself that it was only because the price was good.');
    expect(write).toContain('By the ninth the whole village knew.');
    const [suggestion] = await pendingOf(bookId);
    expect(suggestion).toMatchObject({ kind: 'insert', chapterId: after[4].id, blockIndex: 0 });
    await accept(suggestion);
    expect((await texts(after[4].id))[0]).toContain('The path was narrow and wet');

    // Turning the text down takes the empty chapter out of the book again.
    await reject((await edits.listSuggestions(bookId, after[4].id))[0]);
    expect((await library.listChapters(bookId)).map((h) => h.title)).toEqual(heads.map((h) => h.title));
    expect(await edits.listSuggestions(bookId)).toHaveLength(0);
  });

  it('checks new text against the Book Bible and passes on what the model was unsure of', async () => {
    const bookId = await addBook('novel.docx');
    const heads = await library.listChapters(bookId);
    const bible = (await analyses.start(bookId, { deep: false }), (await analyses.getBible(bookId))!);
    await analyses.saveBible(bookId, {
      ...bible, pov: 'third person, Mara', tense: 'past',
      characters: [{ name: 'Mara Ellison', aliases: ['Mara'], role: 'main', description: 'Inherited the lighthouse key from her grandfather.', arc: '', mentions: 3, firstChapter: 2 }],
      timeline: [{ chapter: 3, when: 'winter of sixty-one', what: 'The Corriveau was lost with all hands.' }],
      voice: { ...bible.voice, description: 'Plain, measured sentences.', dialogueStyle: 'Short, dry exchanges.' },
    });
    const plan = await plans.create(bookId, 'expansion', { strength: 'medium', chapterIds: [heads[3].id], target: { type: 'percent', percent: 40 } });
    const model = author({
      write: () => 'Here is the new scene:\n\nMara remembered the *Corriveau* coming home in the spring. Captain Hollis had waved from the rail.\n\nQUESTION: Did Mara ever see the ship herself?',
      contradictions: [{ quote: 'coming home in the spring', problem: 'The ship was lost with all hands and never came home.' }, { quote: 'words that are not there', problem: 'Made up.' }],
    });
    await run(model);
    await plans.approve(plan.id, edits, 'author');
    await run(model);
    const write = model.requests.find((r) => r.kind === 'write')!.request.messages[0].content;
    expect(write).toContain('How the author writes: Plain, measured sentences.');
    expect(write).toContain('Keep the narration as it is: third person, Mara, past tense.');
    expect(write).toMatch(/average about 13 words/);
    expect(write).toContain('Names (spell exactly so): Mara Ellison');
    const check = model.requests.find((r) => r.kind === 'consistency')!.request.messages[1].content;
    expect(check).toContain('- Chapter 3, winter of sixty-one: The Corriveau was lost with all hands.');

    const [suggestion] = await pendingOf(bookId);
    // The preamble and the question are not manuscript.
    expect(suggestion.revised).toBe('Mara remembered the *Corriveau* coming home in the spring. Captain Hollis had waved from the rail.');
    expect(suggestion.meta.question).toBe('Did Mara ever see the ship herself?');
    expect(suggestion.flags).toEqual(expect.arrayContaining(['new-names', 'contradiction']));
    expect(suggestion.meta.warnings).toEqual(['New name: Hollis', '"coming home in the spring": The ship was lost with all hands and never came home.']);
  });
});

describe("children's books", () => {
  it('never lets a picture book outgrow its format unless that is asked for', async () => {
    const bookId = await addBook('picturebook.docx', 'children');
    const heads = await library.listChapters(bookId);
    const words = (await library.getBook(bookId))!.wordCount;
    expect(childrensLimits(words)).toMatchObject({ format: 'Picture book', ages: '3 to 7', maxWords: 1000 });
    const chapterIds = heads.map((h) => h.id);
    const capped = await plans.create(bookId, 'expansion', { strength: 'medium', chapterIds, target: { type: 'total', words: 5000 }, newChapters: true });
    expect(capped.options).toMatchObject({ addWords: 1000 - words, cappedAt: 1000, newChapters: false });
    const grown = await plans.create(bookId, 'expansion', { strength: 'medium', chapterIds, target: { type: 'total', words: 5000 }, childrens: 'chapter-book', newChapters: true });
    expect(grown.options.addWords).toBe(5000 - words);
    expect(grown.options.cappedAt).toBeUndefined();

    const model = author();
    await run(model);
    const planning = model.requests.find((r) => r.kind === 'additions')!.request.messages;
    expect(planning[0].content).toContain('This is for young readers.');
    expect(planning[1].content).toContain('For: a chapter book for ages 6 to 10, grown from a shorter book.');
  });

  it('says so plainly when a book is already as long as its format allows', async () => {
    const book = await library.createBook({ category: 'mine', title: 'Full', language: 'en', bookType: 'children', chapters: [{ title: 'Story', blocks: [paragraph(Array(990).fill('hop').join(' '))] }] });
    const [head] = await library.listChapters(book.id);
    await expect(plans.create(book.id, 'expansion', { strength: 'medium', chapterIds: [head.id], target: { type: 'percent', percent: 50 } })).rejects.toThrow('already as long as a picture book usually gets');
  });

  it('warns when new sentences are longer than the book reads', () => {
    const voice = { numbers: { avgSentenceWords: 6 } as never, description: '', dialogueStyle: '', pov: '', tense: '' };
    const long = ['The little fox walked all the way down the long and winding road to the very edge of the dark wood.', 'Then the little fox sat down beside the old stone wall and waited for the big yellow moon to rise.', 'After a very long time the big yellow moon came up over the tops of the tall and whispering trees.', 'And the little fox looked up at the big yellow moon and smiled a small and sleepy and happy smile.'];
    expect(checkNewText(long, { chapterText: 'The fox sat. The moon rose.', knownNames: [], voice, bookType: 'children' }).flags).toContain('reading-level');
    expect(checkNewText(['The fox sat down.', 'The moon came up.', 'The fox looked.', 'The fox smiled.'], { chapterText: '', knownNames: [], voice, bookType: 'children' }).flags).toEqual([]);
  });
});

describe('non-fiction and the fact check', () => {
  it('marks every checkable claim in new text with [VERIFY], whether or not the model did', async () => {
    const bookId = await addBook('nonfiction.docx', 'nonfiction');
    const heads = await library.listChapters(bookId);
    const chapterId = heads.find((h) => h.title.includes('Why Attention Leaks'))!.id;
    const plan = await plans.create(bookId, 'expansion', { strength: 'medium', chapterIds: [chapterId], target: { type: 'percent', percent: 60 } });
    const model = author({
      additions: (_u, budget) => ({ summary: 's', additions: [{ after: 1, kind: 'example', what: 'Give an example of a morning lost to small interruptions.', words: budget, question: '' }, { after: 1, kind: 'scene', what: 'A kind that does not belong in non-fiction is corrected.', words: 40, question: 'none' }] }),
      write: () => 'A study from 2019 found that workers switch tasks every three minutes. One manager told me she had stopped counting. It takes 23 minutes to recover from each interruption [VERIFY]. None of this is surprising.',
    });
    await run(model);
    const items = await plans.items(plan.id);
    // The plan only offers kinds that suit the book, and an empty question stays empty.
    expect(items.map((i) => i.kind)).toEqual(['example', 'example']);
    expect(items[1].question).toBe('');
    const planning = model.requests.find((r) => r.kind === 'additions')!.request.messages[0].content;
    expect(planning).toContain('Never propose inventing facts, statistics, quotations or studies.');
    await plans.updateItem(items[1].id, { status: 'skipped' });
    await plans.approve(plan.id, edits, 'author');
    await run(model);
    expect(model.requests.find((r) => r.kind === 'write')!.request.messages[0].content).toContain('Never invent facts, statistics, dates, quotations, studies, names of real people or sources.');

    const [suggestion] = await pendingOf(bookId);
    expect(suggestion.revised).toBe(
      'A study from 2019 found that workers switch tasks every three minutes [VERIFY]. One manager told me she had stopped counting. It takes 23 minutes to recover from each interruption [VERIFY]. None of this is surprising.',
    );
    expect(suggestion.flags).toContain('verify');

    // Once accepted, the marks are listed for the publisher, each with its sentence and place.
    await accept(suggestion);
    const chapters = await library.getAllChapters(bookId);
    const marks = findVerifyMarks(chapters);
    expect(marks.map((m) => m.sentence)).toEqual(['A study from 2019 found that workers switch tasks every three minutes.', 'It takes 23 minutes to recover from each interruption.']);
    expect(marks[0]).toMatchObject({ chapterId, chapterTitle: 'Chapter 1: Why Attention Leaks', occurrence: 0 });
    // Removing a mark, once the claim is checked, leaves the sentence and the other mark alone.
    const chapter = chapters.find((c) => c.id === chapterId)!;
    const cleared = removeVerifyMark(chapter.blocks[marks[0].blockIndex], 0);
    expect(blockText(cleared)).toBe('A study from 2019 found that workers switch tasks every three minutes. One manager told me she had stopped counting. It takes 23 minutes to recover from each interruption [VERIFY]. None of this is surprising.');
    await library.saveChapter(chapterId, chapter.blocks.map((b, i) => (i === marks[0].blockIndex ? cleared : b)));
    expect(findVerifyMarks(await library.getAllChapters(bookId))).toHaveLength(1);
  });

  it('recognises claims by their signs and keeps every character of the text', () => {
    const text = 'Dr. Lee measured it. Sales rose 3.5 percent in a year! “Nobody reads the manual, and nobody ever will,” she said. It felt true.';
    expect(sentencePieces(text).join('')).toBe(text);
    expect(sentencePieces(text)).toHaveLength(4);
    expect(markUnverifiedClaims(text)).toEqual({
      text: 'Dr. Lee measured it. Sales rose 3.5 percent in a year [VERIFY]! “Nobody reads the manual, and nobody ever will,” she said [VERIFY]. It felt true.',
      added: 2,
    });
    // Already marked, or nothing to check: left alone.
    expect(markUnverifiedClaims('In 1998 the rule changed [VERIFY]. The room was quiet.').added).toBe(0);
  });
});

/** Stores a finished full analysis without running one, for tests that only need its result. */
async function storeAnalysis(bookId: string): Promise<void> {
  const analysis = await analyses.start(bookId, { deep: true, model: 'analyst' });
  const heads = (await library.listChapters(bookId)).slice(1);
  const result = {
    chapters: heads.map((h, i) => ({ chapterId: h.id, number: i + 1, title: h.title, summary: `What happens in ${h.title}.`, tension: [3, 5, 6, 9][i], pace: 'steady', words: h.wordCount })),
    synthesis: { summary: 'A woman is asked to light a dark lighthouse.', structure: { parts: [], assessment: 'The middle sags.' }, priorities: [{ title: 'Deepen Tomas', detail: 'Give him a reason to want the sale.' }] },
  };
  await db.batch([
    { sql: "UPDATE analyses SET status = 'done', result = ? WHERE id = ?", params: [JSON.stringify(result), analysis.id] },
    { sql: "DELETE FROM analysis_tasks WHERE analysis_id = ?", params: [analysis.id] },
    { sql: "INSERT INTO issues (id, book_id, analysis_id, position, chapter_id, block_index, category, severity, quote, title, detail, suggestion, source) VALUES ('is_t1', ?, ?, 900, ?, NULL, 'pacing', 'medium', '', 'Pacing', 'The argument in the kitchen is over too quickly.', '', 'ai')", params: [bookId, analysis.id, heads[1].id] },
    { sql: "INSERT INTO issues (id, book_id, analysis_id, position, chapter_id, block_index, category, severity, quote, title, detail, suggestion, source) VALUES ('is_t2', ?, ?, 901, ?, NULL, 'weak-ending', 'medium', '', 'Weak ending', 'The chapter stops rather than ends.', '', 'ai')", params: [bookId, analysis.id, heads[2].id] },
  ]);
}

describe('a developmental plan', () => {
  it('needs the full analysis to start from', async () => {
    const bookId = await addBook('novel.docx');
    const heads = await library.listChapters(bookId);
    expect(await plans.canPlanDevelopmental(bookId)).toBe(false);
    await expect(plans.create(bookId, 'developmental', { strength: 'medium', chapterIds: heads.map((h) => h.id) })).rejects.toThrow('Run the full analysis on the Analysis screen first');
  });

  it('turns the analysis into steps per chapter, and carries out only what is approved', async () => {
    const bookId = await addBook('novel.docx');
    await storeAnalysis(bookId);
    const heads = await library.listChapters(bookId);
    const [, prologue, one, two, three] = heads;
    const plan = await plans.create(bookId, 'developmental', { strength: 'medium', chapterIds: heads.map((h) => h.id) });
    expect(plan.tasks).toBe(1);
    const model = author({
      steps: {
        steps: [
          { chapter: 2, kind: 'pacing', what: 'Let the argument between Mara and Tomas run longer, and cut the aside about the tide.', why: 'The refusal comes too easily.', moveAfter: 0, question: '' },
          { chapter: 2, kind: 'pacing', what: 'A second pacing step for the same chapter is a repeat.', why: 'x', moveAfter: 0, question: '' },
          { chapter: 1, kind: 'move', what: 'Open on Mara, and let the prologue follow the first chapter as a flashback.', why: 'The prologue delays the story.', moveAfter: 2, question: '' },
          { chapter: 3, kind: 'move', what: 'A move that goes nowhere is not a move.', why: 'x', moveAfter: 2, question: '' },
          { chapter: 4, kind: 'ending', what: 'Give the ending one more beat after the second light.', why: 'It stops on the reveal.', moveAfter: 0, question: 'Should we learn who answers?' },
          { chapter: 9, kind: 'plot', what: 'There is no chapter nine in this book at all.', why: 'x', moveAfter: 0, question: '' },
        ],
      },
      develop: () =>
        [
          '<p id="1">Mara Ellison had inherited three things from her grandfather: a brass telescope, a talent for silence, and the key to a building that the council wanted demolished. She kept all three in the same drawer and tried not to think about any of them.</p>',
          '<note id="1">no change</note>',
          '<p id="2">“You could sell it,” her brother said. It was the third time that week. “The land alone must be worth something.”</p>',
          '<note id="2">shows that the argument is an old one</note>',
          '<new after="2">“To whom?” She did not look up.\n\n“To anyone. That is how selling works.”</new>',
          '<p id="3">“It is not for sale, Tomas.”</p><note id="3">no change</note>',
          '<p id="4">“Everything is for sale. That is the whole point of money.”</p><note id="4">no change</note>',
          '<cut id="5">the aside about the tide slows the argument</cut>',
        ].join('\n'),
    });
    await run(model);

    // The model was given the analysis, not the book.
    const outline = model.requests.find((r) => r.kind === 'steps')!.request.messages[1].content;
    expect(outline).toContain('2. Chapter One (215 words, 5/10): What happens in Chapter One.');
    expect(outline).toContain('- Chapter 2, Pacing: The argument in the kitchen is over too quickly.');
    expect(outline).toContain('- Deepen Tomas: Give him a reason to want the sale.');
    expect(outline).not.toContain('brass telescope');

    const items = await plans.items(plan.id);
    expect(items.map((i) => [i.kind, i.chapterId])).toEqual([['pacing', one.id], ['move', prologue.id], ['restructure', two.id], ['ending', three.id]]);
    expect(items[1].moveAfter).toBe(one.id);
    expect(items[3].question).toBe('Should we learn who answers?');
    await plans.updateItem(items[2].id, { status: 'skipped' });
    await plans.updateItem(items[3].id, { status: 'skipped' });

    const before = await texts(one.id);
    const job = (await plans.approve(plan.id, edits, 'author'))!;
    // The approved move was made, with a snapshot to go back to.
    expect((await library.listChapters(bookId)).map((h) => h.title)).toEqual(['Title page', 'Chapter One', 'Prologue', 'Chapter Two', 'Chapter Three']);
    // Only the chapter with an approved step is worked on.
    expect(job).toMatchObject({ level: 'developmental', scope: { chapterIds: [one.id] } });
    expect(job.options.directives).toEqual({ [one.id]: ['Pacing: Let the argument between Mara and Tomas run longer, and cut the aside about the tide.'] });
    await run(model);
    const pass = model.requests.filter((r) => r.kind === 'develop');
    expect(pass.length).toBeGreaterThan(0);
    expect(pass[0].request.messages[0].content).toContain('The plan for this chapter:\n- Pacing: Let the argument between Mara and Tomas run longer');

    const suggestions = (await pendingOf(bookId)).filter((s) => s.chapterId === one.id);
    expect(suggestions.map((s) => s.kind).sort()).toEqual(['cut', 'edit', 'insert']);
    const edit = suggestions.find((s) => s.kind === 'edit')!;
    const insert = suggestions.find((s) => s.kind === 'insert')!;
    const cut = suggestions.find((s) => s.kind === 'cut')!;
    expect(cut).toMatchObject({ note: 'the aside about the tide slows the argument', revised: '' });
    expect(cut.original).toMatch(/^She did not answer him\./);
    expect(await texts(one.id)).toEqual(before);

    // Accept the rewording first: the new lines must still find their place after the reworded paragraph.
    await edits.decideAll(bookId, one.id, 'accept', { kinds: ['wording', 'rewrite', 'addition', 'cut', 'punctuation', 'spelling', 'capitalization', 'spacing', 'formatting'] });
    const after = await texts(one.id);
    expect(after[1]).toBe('“You could sell it,” her brother said. It was the third time that week. “The land alone must be worth something.”');
    expect(after.slice(2, 4)).toEqual(['“To whom?” She did not look up.', '“To anyone. That is how selling works.”']);
    expect(after[4]).toBe('“It is not for sale, Tomas.”');
    expect(after).not.toContain(before[4]);
    expect(after).toHaveLength(before.length + 1);

    // Each can be taken back on its own, and the chapter ends up exactly as the author wrote it.
    await undo((await edits.listSuggestions(bookId, one.id)).find((s) => s.id === cut.id)!);
    expect((await texts(one.id))[6]).toBe(before[4]);
    await undo((await edits.listSuggestions(bookId, one.id)).find((s) => s.id === insert.id)!);
    const editNow = (await edits.listSuggestions(bookId, one.id)).find((s) => s.id === edit.id)!;
    await edits.decide([{ suggestionId: edit.id, changes: Object.fromEntries(editNow.hunks.map((h) => [h.index, null])) }]);
    expect(await texts(one.id)).toEqual(before);
  });

  it('falls back on the findings of the analysis when the model returns no usable plan', async () => {
    const bookId = await addBook('novel.docx');
    await storeAnalysis(bookId);
    const heads = await library.listChapters(bookId);
    const plan = await plans.create(bookId, 'developmental', { strength: 'medium', chapterIds: heads.map((h) => h.id) });
    await run(author({ steps: 'I think the book is fine as it is.' }));
    const items = await plans.items(plan.id);
    expect(items.map((i) => [i.kind, i.chapterId, i.detail])).toEqual([
      ['pacing', heads[2].id, 'Address this: The argument in the kitchen is over too quickly.'],
      ['ending', heads[3].id, 'Address this: The chapter stops rather than ends.'],
    ]);
    expect((await plans.get(plan.id))!).toMatchObject({ phase: 'review', tasksFailed: 0 });
  });

  it('throws away a reply in which the paragraphs came back under the wrong numbers', async () => {
    const bookId = await addBook('novel.docx');
    await storeAnalysis(bookId);
    const heads = await library.listChapters(bookId);
    const plan = await plans.create(bookId, 'developmental', { strength: 'medium', chapterIds: [heads[2].id] });
    // What a small model really did: it cut paragraph 2, then renumbered, so every later paragraph slid down by one.
    const model = author({
      steps: { steps: [{ chapter: 2, kind: 'pacing', what: 'Tighten the argument in the kitchen between the two of them.', why: 'It drags.', moveAfter: 0, question: '' }] },
      develop: (user) => {
        const paragraphs = [...user.matchAll(/<p id="(\d+)">([\s\S]*?)<\/p>/g)].map(([, , text]) => text);
        return [`<p id="1">${paragraphs[0]}</p>`, '<cut id="2">repeats</cut>', ...paragraphs.slice(1, -1).map((text, i) => `<p id="${i + 3}">${text}</p><note id="${i + 3}">rephrased</note>`)].join('\n');
      },
    });
    await run(model);
    await plans.approve(plan.id, edits, 'author');
    const before = await texts(heads[2].id);
    await run(model);
    // The passage was asked for twice, and then left exactly as the author wrote it.
    expect(model.count('develop')).toBe(2);
    expect(await edits.listSuggestions(bookId)).toHaveLength(0);
    const job = (await edits.listJobs(bookId))[0];
    expect(job).toMatchObject({ status: 'done', tasksFailed: 1, suggestions: 0 });
    expect(await texts(heads[2].id)).toEqual(before);
  });

  it('tells a mix-up from a real rewrite', () => {
    const items = [
      { n: 1, markup: '“You could sell it,” her brother said, not for the first time.' },
      { n: 2, markup: '“It is not for sale, Tomas.”' },
      { n: 3, markup: 'She did not answer him. Outside the kitchen window the tide was coming in.' },
    ];
    const reply = (texts: Record<number, string>) => new Map(Object.entries(texts).map(([n, text]) => [Number(n), { text }]));
    expect(mixedUpParagraphs(items, reply({ 1: items[0].markup, 2: items[0].markup, 3: '“It is not for sale, Tomas.” ' }))).toEqual([2, 3]);
    // A heavy rewrite shares little with its original, but it is not another paragraph's text either.
    expect(mixedUpParagraphs(items, reply({ 2: '“No. Not this, not ever.”', 3: 'She said nothing, and watched the tide come in beyond the window.' }))).toEqual([]);
    // A paragraph that quotes a line from its neighbour is still itself.
    expect(mixedUpParagraphs(items, reply({ 3: 'She did not answer him. “It is not for sale,” she thought. Outside the kitchen window the tide was coming in.' }))).toEqual([]);
  });

  it('refuses a reply that cuts most of a passage, and keeps the text', async () => {
    const bookId = await addBook('novel.docx');
    await storeAnalysis(bookId);
    const heads = await library.listChapters(bookId);
    const plan = await plans.create(bookId, 'developmental', { strength: 'heavy', chapterIds: [heads[3].id] });
    const model = author({
      steps: { steps: [{ chapter: 3, kind: 'cut', what: 'Trim the scene with the harbour master where it repeats itself.', why: 'It drags.', moveAfter: 0, question: '' }] },
      develop: (user) => [...user.matchAll(/<p id="(\d+)">/g)].map(([, id]) => `<cut id="${id}">not needed</cut>`).join('\n'),
    });
    await run(model);
    await plans.approve(plan.id, edits, 'author');
    await run(model);
    expect(await pendingOf(bookId)).toHaveLength(0);
    const job = (await edits.listJobs(bookId))[0];
    expect(job.status).toBe('done');
    expect(job.skipped).toBeGreaterThan(3);
  });
});

describe('reading what a model writes', () => {
  it('reads cuts and additions from a developmental reply, however loosely formatted', () => {
    const reply = parseDevelopReply('<think>hmm</think>```\n<p id="1">One.</p>\n<note id="1">no change\n<cut id=2>repeats</cut>\n<new after="1">Added one.\n\nAdded two.</new>\n<cut id="3"/>\n<new after=3>Unclosed addition\n<p id="4">Four.');
    expect([...reply.paragraphs.entries()]).toEqual([[1, { text: 'One.', note: 'no change' }], [4, { text: 'Four.', note: '' }]]);
    expect([...reply.cuts.entries()]).toEqual([[2, 'repeats'], [3, '']]);
    expect(reply.additions).toEqual([{ after: 1, paragraphs: ['Added one.', 'Added two.'] }, { after: 3, paragraphs: ['Unclosed addition'] }]);
  });

  it('strips everything that is not manuscript from written text', () => {
    expect(parseWrittenText('Sure, here is the scene you asked for:\n\n## The Chandlery\n\nThe bell rang.\nShe went in.\n\n**QUESTION:** Is the shop open on Sundays?\n\nI hope this helps!')).toEqual({
      paragraphs: ['The bell rang. She went in.'],
      question: 'Is the shop open on Sundays?',
    });
    // Single line breaks are paragraphs when the model used no blank lines.
    expect(parseWrittenText('First paragraph.\nSecond paragraph.').paragraphs).toEqual(['First paragraph.', 'Second paragraph.']);
  });

  it('notices padding, strangers and a change of narration in new text', () => {
    const chapterText = 'Mara climbed the one hundred and forty-two steps and trimmed the wick the way she had been taught as a child. Then she waited.';
    const voice = { numbers: { avgSentenceWords: 12 } as never, description: '', dialogueStyle: '', pov: 'third person, Mara', tense: 'past' };
    const base = { chapterText, knownNames: ['Mara Ellison', 'Tomas'], voice, bookType: 'fiction' as const };
    const padded = 'Mara climbed the one hundred and forty-two steps and trimmed the wick the way she had been taught as a child, and then she climbed the one hundred and forty-two steps again.';
    expect(checkNewText([padded], base).flags).toContain('repeats');
    expect(checkNewText(['Tomas waited below with Mara. Old Bartholomew joined them.'], base)).toEqual({ flags: ['new-names'], warnings: ['New name: Bartholomew'] });
    // A known name in the possessive is still a known name.
    expect(checkNewText(['She took Tomas’s flask and Mara’s blanket.'], base).flags).toEqual([]);
    const firstPresent = 'I climb the stairs and I count them as I go. My hand is on the rail and my breath is short. I think of my grandfather and I say his name. I strike the match and I watch the wick take. I wait at the glass and I look for the ship. I see nothing and I keep looking for it.';
    expect(checkNewText([firstPresent], base).flags).toContain('narration');
    expect(checkNewText(['She waited by the glass. The wind had dropped, and the sea lay flat and black.'], { ...base, targetWords: 16 }).flags).toEqual([]);
  });

  it('cleans up plans: real places, known kinds, lengths within the budget', () => {
    const segment = { chapterId: 'c', chapterTitle: 'One', chapterNumber: 1, part: 1, parts: 1, words: 400, paragraphs: [{ index: 2, text: 'First paragraph of the passage, which goes on for a while.' }, { index: 5, text: 'Second paragraph.' }] };
    const planned = normaliseAdditions(
      { summary: ' A  summary. ', additions: [{ after: 9, kind: 'chapter', what: 'Add a scene at the harbour wall.', words: 900, question: 'N/A' }, { after: 1, kind: 'dialogue', what: 'short', words: 50 }, { after: 1, kind: 'dialogue', what: 'Let them talk it through properly.', words: 300 }] },
      segment, 200, ['scene', 'dialogue'],
    );
    expect(planned.summary).toBe('A summary.');
    expect(planned.additions).toEqual([
      { blockIndex: 5, anchor: 'Second paragraph.', kind: 'scene', what: 'Add a scene at the harbour wall.', words: 150, question: '' },
      { blockIndex: 2, anchor: 'First paragraph of the passage, which goes on for a while.', kind: 'dialogue', what: 'Let them talk it through properly.', words: 50, question: '' },
    ]);
    const input: OutlineInput = { chapters: [{ number: 4, title: 'Four', words: 100, summary: '', tension: 5 }], chapterCount: 6, assessment: '', priorities: [], findings: [] };
    expect(normaliseSteps({ steps: [{ chapter: 4, kind: 'move', what: 'Put this chapter first in the book.', why: 'It hooks.', moveAfter: 0 }, { chapter: 4, kind: 'nonsense', what: 'An unknown kind becomes the first allowed kind.', why: '' }] }, input, ['restructure', 'move'])).toEqual([
      { chapter: 4, kind: 'move', what: 'Put this chapter first in the book.', why: 'It hooks.', moveAfter: 0, question: '' },
      { chapter: 4, kind: 'restructure', what: 'An unknown kind becomes the first allowed kind.', why: '', moveAfter: null, question: '' },
    ]);
    expect(wordsToAdd({ type: 'total', words: 90000 }, 60000, 20000)).toBe(30000);
    expect(wordsToAdd({ type: 'percent', percent: 20 }, 60000, 20000)).toBe(4000);
    expect(wordsToAdd({ type: 'total', words: 50000 }, 60000, 60000)).toBe(0);
  });

  it('finds the place for an addition again after the chapter has shifted', () => {
    const blocks: Block[] = [paragraph('A new opening line.'), paragraph('The harbour master was a broad woman.'), { type: 'break' }, paragraph('She bought lamp oil.')];
    expect(placeOf(blocks, { blockIndex: 0, anchor: 'The harbour master was' })).toBe(1);
    expect(placeOf(blocks, { blockIndex: 3, anchor: 'She bought lamp oil.' })).toBe(3);
    // A paragraph that is gone: the addition goes to the end of the chapter instead.
    expect(placeOf(blocks, { blockIndex: 1, anchor: 'A paragraph that was deleted' })).toBe(3);
    expect(placeOf(blocks, { blockIndex: null, anchor: '' })).toBe(3);
    expect(placeOf([], { blockIndex: null, anchor: '' })).toBe(-1);
    expect(countWords('one two')).toBe(2);
  });
});

// Runs against a real model, skipped unless a server is named:
//   MF_TEST_AI_URL=http://127.0.0.1:8080 [MF_TEST_AI_KEY=...] npm test -- plans
// They print what the model planned and wrote, for judging a model by eye, and check only what any usable model must manage.
describe.runIf(!!process.env.MF_TEST_AI_URL)('with a real model', () => {
  const live = () => new HttpProvider({ baseUrl: process.env.MF_TEST_AI_URL!, apiKey: process.env.MF_TEST_AI_KEY, label: 'live model' });

  it('plans and writes an expansion of one chapter', async () => {
    const bookId = await addBook('novel.docx');
    const heads = await library.listChapters(bookId);
    await analyses.start(bookId, { deep: false });
    const plan = await plans.create(bookId, 'expansion', { strength: 'medium', chapterIds: [heads[3].id], target: { type: 'percent', percent: 80 } }, 'live');
    await run(live());
    const items = await plans.items(plan.id);
    console.log(['PLAN', ...items.map((i) => `- [${i.kind}, ${i.words} words, after "${i.anchor}"] ${i.detail}${i.question ? ` (asks: ${i.question})` : ''}`)].join('\n'));
    expect((await plans.get(plan.id))!.phase).toBe('review');
    expect(items.length).toBeGreaterThan(0);
    await plans.approve(plan.id, edits, 'live');
    await run(live());
    const suggestions = await edits.listSuggestions(bookId);
    for (const s of suggestions) console.log(['WRITTEN', `flags: ${s.flags.join(', ') || 'none'}`, ...(s.meta.warnings ?? []).map((w) => `warning: ${w}`), s.meta.question ? `question: ${s.meta.question}` : '', s.revised].filter(Boolean).join('\n'));
    expect(suggestions.length).toBe(items.length);
    expect(suggestions.every((s) => s.kind === 'insert' && countWords(s.revised) > 15)).toBe(true);
  }, 1_200_000);

  it('carries out a developmental step on a chapter', async () => {
    const bookId = await addBook('novel.docx');
    await storeAnalysis(bookId);
    const heads = await library.listChapters(bookId);
    const plan = await plans.create(bookId, 'developmental', { strength: 'medium', chapterIds: [heads[2].id, heads[4].id] }, 'live');
    await run(live());
    const items = await plans.items(plan.id);
    console.log(['STEPS', ...items.map((i) => `- [${i.kind}] ${heads.find((h) => h.id === i.chapterId)?.title}: ${i.detail} (why: ${i.why})`)].join('\n'));
    expect(items.length).toBeGreaterThan(0);
    await plans.approve(plan.id, edits, 'live');
    await run(live());
    const job = (await edits.listJobs(bookId))[0];
    const suggestions = await edits.listSuggestions(bookId);
    console.log([`RESULT ${job.tasksDone} of ${job.tasks} passages, ${job.tasksFailed} failed, ${job.skipped} paragraphs left alone`, ...suggestions.map((s) => `- ${s.kind} [${s.flags.join(', ')}] ${s.note}\n    was: ${s.original.slice(0, 160)}\n    now: ${s.revised.slice(0, 260)}`)].join('\n'));
    expect(job.status).toBe('done');
  }, 1_200_000);
});
