import { strFromU8, unzipSync } from 'fflate';
import initSqlJs from 'sql.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { HttpProvider, type AiProvider, type ChatRequest } from '../../src/core/ai/provider';
import { exportLetterDocx } from '../../src/core/export/reportDocx';
import { detectChapters } from '../../src/core/import';
import { lengthFit, normaliseAssessment, numbersOf, type AssessmentNumbers } from '../../src/core/submission/assess';
import { checkLetter, parseLetter, templateLetter, type LetterContext } from '../../src/core/submission/letter';
import { AnalysisStore } from '../../src/data/analysis';
import { Library } from '../../src/data/library';
import { JobRunner } from '../../src/data/runner';
import { SubmissionStore } from '../../src/data/submissions';
import { MemoryFiles } from '../../src/platform/memory';
import { createSqlJsDb } from '../../src/platform/sqljs';
import type { Db } from '../../src/platform/types';
import { importFixture } from './helpers';

let db: Db;
let library: Library;
let submissions: SubmissionStore;
let analyses: AnalysisStore;

beforeEach(async () => {
  const SQL = await initSqlJs();
  db = createSqlJsDb(new SQL.Database());
  library = new Library(db, new MemoryFiles());
  await library.init();
  submissions = new SubmissionStore(db, library);
  analyses = new AnalysisStore(db, library, submissions);
});

async function addNovel(category: 'mine' | 'submission' = 'submission'): Promise<string> {
  const result = await importFixture('novel.docx');
  const { chapters } = detectChapters(result.blocks, 'auto', result.meta);
  return (await library.createBook({ category, title: result.meta.title!, author: result.meta.author, language: 'en', genre: 'Literary mystery', chapters, receivedAt: '2026-11-02' })).id;
}

const SEGMENT = {
  summary: 'Mara and the village wait for the ninth.', characters: [{ name: 'Mara Ellison', aliases: ['Mara'], description: 'inherited the lighthouse key' }], relationships: [], settings: [], events: [], terms: [],
  pov: 'third person, Mara', tense: 'past', tension: 5, pace: 'steady',
  issues: [{ type: 'show-tell', severity: 'medium', quote: 'She did not answer him.', problem: 'The refusal is stated flatly.', suggestion: 'Let her action carry it.' }],
};
const SYNTHESIS = {
  summary: 'A woman inherits a dark lighthouse and is asked by an unsigned letter to light it for a ship lost decades ago.',
  structure: { parts: [], assessment: 'A clean three-movement shape, though very short.' }, themes: ['inheritance'], tone: 'quiet', audience: 'adult readers of literary mystery', arcs: [],
  ratings: [['structure', 7], ['characters', 6], ['pacing', 7], ['prose', 8], ['opening', 8], ['ending', 8]].map(([aspect, score]) => ({ aspect, score, reason: 'As noted.' })),
  strengths: ['Restraint: the story trusts the reader.'], priorities: [{ title: 'Deepen Tomas', detail: 'Give him a reason to want the sale.' }],
  voice: { description: 'Plain, measured sentences.', dialogueStyle: 'Short, dry exchanges.', devices: [] }, bookIssues: [{ type: 'plot-hole', severity: 'high', chapter: 0, problem: 'Who sent the letter is never hinted.', suggestion: 'Plant a clue.' }],
};
const ASSESSMENT = {
  score: 68, verdict: 'A controlled, atmospheric opening to a longer story. It reads as the first act of a novel rather than a finished book.',
  strengths: ['The prose is restrained and precise.', 'The central image of the dark lighthouse is memorable.', 'short'],
  weaknesses: ['At this length it is a fragment, not a book.', 'Tomas has no motive of his own.', 'The sender of the letter is never hinted at.'],
  market: 'Readers of literary mystery expect a full-length novel and a resolution. Check whether the author intends to continue it.',
  effort: 'medium', effortReason: 'The prose is clean but the story needs developing.', recommendation: 'revise', reason: 'Promising, but far too short to publish as it stands.',
};

type Kind = 'segment' | 'synthesis' | 'assessment' | 'letter' | 'other';

/** A stand-in that plays analyst, acquisitions editor and letter writer on cue. */
function editor(script: { assessment?: object | string; letter?: (user: string) => string } = {}): AiProvider & { requests: { kind: Kind; request: ChatRequest }[]; count(kind: Kind): number } {
  const requests: { kind: Kind; request: ChatRequest }[] = [];
  return {
    kind: 'custom', label: 'editor', requests,
    count: (kind) => requests.filter((r) => r.kind === kind).length,
    async chat(request) {
      const system = request.messages[0].content;
      const user = request.messages[1]?.content ?? '';
      const kind: Kind = system.includes('acquisitions editor') ? 'assessment'
        : system.startsWith('You write letters to authors') ? 'letter'
        : user.includes('Chapter notes (with') ? 'synthesis'
        : /\nChapter \d+: [^\n]*\nPassage:/.test(user) ? 'segment'
        : 'other';
      requests.push({ kind, request });
      if (kind === 'segment') return { text: JSON.stringify(SEGMENT), completionTokens: 100 };
      if (kind === 'synthesis') return { text: JSON.stringify(SYNTHESIS), completionTokens: 300 };
      if (kind === 'assessment') return { text: typeof script.assessment === 'string' ? script.assessment : JSON.stringify(script.assessment ?? ASSESSMENT), completionTokens: 250 };
      const last = request.messages[request.messages.length - 1].content;
      return { text: script.letter?.(last) ?? 'Here is the letter:\n\nDear Eleanor,\n\nThank you for sending me "The Lighthouse at Marrow Point". The prose is restrained and precise, and the dark lighthouse stayed with me.\n\nIt is not yet ready for publication. At this length it is a fragment, and Tomas has no motive of his own. If you revise it, I would be glad to read it again.\n\nWith warm regards,\nDr. Saad Islam\n\nLet me know if you would like any changes.', completionTokens: 200 };
    },
  };
}

async function analyse(bookId: string, provider: AiProvider) {
  await analyses.start(bookId, { deep: true, model: provider.label });
  const runner = new JobRunner([analyses], () => provider);
  runner.kick();
  await runner.idle();
  return (await analyses.latest(bookId))!;
}

describe('the numbers behind an assessment', () => {
  it('compares the length of a manuscript with what is usual for its kind', () => {
    expect(lengthFit({ bookType: 'fiction', genre: 'Epic fantasy', wordCount: 12000 })).toMatchObject({ verdict: 'short', range: [90000, 125000], note: 'At 12,000 words this is far shorter than a fantasy or science fiction novel usually is (90,000 to 125,000 words).' });
    expect(lengthFit({ bookType: 'fiction', genre: 'Epic fantasy', wordCount: 12000 }).far).toBe(true);
    expect(lengthFit({ bookType: 'fiction', genre: '', wordCount: 55000 })).toMatchObject({ verdict: 'short', far: false });
    expect(lengthFit({ bookType: 'fiction', genre: '', wordCount: 85000 })).toMatchObject({ verdict: 'fits', compared: 'a novel', far: false });
    expect(lengthFit({ bookType: 'nonfiction', genre: 'Self-help', wordCount: 150000 }).note).toBe('At 150,000 words this is far longer than a practical or self-help book usually is (40,000 to 70,000 words).');
    expect(lengthFit({ bookType: 'fiction', genre: 'Short stories', wordCount: 4000 })).toMatchObject({ verdict: 'unknown', range: null });
    expect(lengthFit({ bookType: 'children', genre: '', wordCount: 520 }).note).toBe('At 520 words this has the length of a picture book (usually 300 to 1,000 words, for ages 3 to 7).');
  });

  it('estimates the editing effort from what the analysis counted', () => {
    const stats = { words: 10000 } as never;
    const issue = (category: string, severity: string, status = 'open') => ({ category, severity, status, chapterId: null, blockIndex: null, quote: '', title: '', detail: '', suggestion: '', source: 'check' }) as never;
    const clean = numbersOf({ bookType: 'fiction', genre: '', wordCount: 10000 }, stats, [issue('filler', 'low'), issue('filler', 'low', 'dismissed')], { ratings: [{ score: 8 }, { score: 7 }] } as never);
    expect(clean).toMatchObject({ effort: 'light', languageFindings: 0.1, structuralFindings: 0, ratingsAverage: 7.5 });
    const rough = numbersOf(
      { bookType: 'fiction', genre: '', wordCount: 10000 }, stats,
      [...Array(130).fill(issue('repetition', 'low')), issue('plot-hole', 'high'), issue('continuity', 'high'), issue('pacing', 'medium'), issue('character', 'medium'), issue('structure', 'high')],
      { ratings: [{ score: 4 }, { score: 5 }] } as never,
    );
    expect(rough).toMatchObject({ effort: 'heavy', languageFindings: 13, structuralFindings: 5, importantFindings: 3, ratingsAverage: 4.5 });
    expect(rough.effortReasons[1]).toBe('5 findings about structure, story or argument, 3 of them important: this points to developmental work.');
  });

  it('does not let a recommendation contradict its own score', () => {
    const numbers = { effort: 'medium', ratingsAverage: 6 } as AssessmentNumbers;
    expect(normaliseAssessment({ ...ASSESSMENT, score: 35, recommendation: 'accept' }, numbers)).toMatchObject({ score: 35, recommendation: 'revise' });
    expect(normaliseAssessment({ ...ASSESSMENT, score: 35, recommendation: 'accept' }, numbers).reason).toContain('The two do not agree');
    expect(normaliseAssessment({ ...ASSESSMENT, score: 90, recommendation: 'decline' }, numbers).recommendation).toBe('revise');
    expect(normaliseAssessment({ ...ASSESSMENT, score: 82, recommendation: 'accept' }, numbers).recommendation).toBe('accept');
    // Missing or odd values fall back on what was counted.
    expect(normaliseAssessment({ verdict: 'Fine.', score: 'high', effort: 'enormous' }, numbers)).toMatchObject({ score: 60, effort: 'medium', recommendation: 'revise', strengths: [] });
    expect(normaliseAssessment({ ...ASSESSMENT, score: 400 }, numbers).score).toBe(100);
  });

  it('does not let a model overlook that a manuscript is a fraction of the usual length', () => {
    // What a small model really did with a 567-word "novel": praised the pacing, scored it 75, never mentioned the length.
    const length = lengthFit({ bookType: 'fiction', genre: '', wordCount: 567 });
    const numbers = { effort: 'light', ratingsAverage: 7.2, length } as AssessmentNumbers;
    const blind = { ...ASSESSMENT, score: 78, recommendation: 'accept', verdict: 'Strong structure and pacing.', weaknesses: ['Character arcs are underdeveloped, especially for Tomas.'] };
    const corrected = normaliseAssessment(blind, numbers);
    expect(corrected.weaknesses).toEqual(['At 567 words this is far shorter than a novel usually is (70,000 to 110,000 words).', 'Character arcs are underdeveloped, especially for Tomas.']);
    expect(corrected.recommendation).toBe('revise');
    expect(corrected.reason).toContain('far from the usual length');
    // A model that did notice is left alone.
    expect(normaliseAssessment(ASSESSMENT, numbers).weaknesses).toEqual(ASSESSMENT.weaknesses);
    // And a manuscript of ordinary length is never touched.
    expect(normaliseAssessment(blind, { ...numbers, length: lengthFit({ bookType: 'fiction', genre: '', wordCount: 80000 }) })).toMatchObject({ recommendation: 'accept', weaknesses: blind.weaknesses });
  });
});

describe('assessing a submission', () => {
  it('is written at the end of the full analysis of a submission, and only of a submission', async () => {
    const bookId = await addNovel('submission');
    await submissions.setPublisher({ name: 'Dr. Saad Islam', house: 'Harbour Press', profile: 'Literary fiction and narrative non-fiction, 70,000 words and up.' });
    const model = editor();
    const analysis = await analyse(bookId, model);
    expect(analysis).toMatchObject({ status: 'done', tasksFailed: 0 });
    expect(analysis.tasks).toBe(analysis.passages + 2);
    expect(model.count('assessment')).toBe(1);

    const request = model.requests.find((r) => r.kind === 'assessment')!.request;
    const asked = request.messages[1].content;
    expect(request.jsonSchema).toBeTruthy();
    // It works from the analysis, not from the manuscript itself.
    expect(asked).toContain('Manuscript: "The Lighthouse at Marrow Point" by Eleanor Vance. Fiction, Literary mystery, in English.');
    expect(asked).toContain('At 567 words this is far shorter than a crime, thriller or horror novel usually is (70,000 to 100,000 words).');
    expect(asked).toContain('What this publisher publishes: Literary fiction and narrative non-fiction, 70,000 words and up.');
    expect(asked).toContain('- Plot and structure: 7. As noted.');
    expect(asked).toContain('- Deepen Tomas: Give him a reason to want the sale.');
    expect(asked).toContain('- Plot hole: Who sent the letter is never hinted.');
    expect(asked).not.toContain('brass telescope');
    expect(request.messages[0].content).toContain('Never invent comparable titles, sales numbers or prizes.');

    const assessment = (await submissions.getAssessment(bookId))!;
    expect(assessment).toMatchObject({ score: 68, recommendation: 'revise', effort: 'medium', edited: false, model: 'editor' });
    expect(assessment.strengths).toEqual(['The prose is restrained and precise.', 'The central image of the dark lighthouse is memorable.']);
    expect(assessment.numbers.length.verdict).toBe('short');
    expect(await submissions.summaries()).toEqual({ [bookId]: { score: 68, recommendation: 'revise', effort: 'medium' } });
    expect((await submissions.events(bookId)).map((e) => [e.kind, e.detail])).toEqual([['assessed', 'Scored 68 out of 100']]);

    // One of the publisher's own books is analysed without an assessment.
    const own = await addNovel('mine');
    const again = editor();
    const ownAnalysis = await analyse(own, again);
    expect(ownAnalysis.tasks).toBe(ownAnalysis.passages + 1);
    expect(again.count('assessment')).toBe(0);
    expect(await submissions.getAssessment(own)).toBeNull();
  });

  it('needs the full analysis, can be made again, and keeps what the publisher changes', async () => {
    const bookId = await addNovel();
    await expect(submissions.assess(bookId, editor())).rejects.toThrow('Run the full analysis first');
    expect(await submissions.numbers(bookId)).toBeNull();
    await analyses.start(bookId, { deep: false });
    // After the quick check the counted part is there, but not the judgement.
    expect((await submissions.numbers(bookId))!.length.verdict).toBe('short');
    expect(await submissions.canAssess(bookId)).toBe(false);

    await analyse(bookId, editor());
    const changed = await submissions.updateAssessment(bookId, { score: 140, recommendation: 'decline', weaknesses: ['Too short for our list.'] });
    expect(changed).toMatchObject({ score: 100, recommendation: 'decline', edited: true, weaknesses: ['Too short for our list.'] });
    expect((await submissions.getAssessment(bookId))!.verdict).toBe(ASSESSMENT.verdict);

    const { assessment } = await submissions.assess(bookId, editor({ assessment: { ...ASSESSMENT, score: 55 } }));
    expect(assessment).toMatchObject({ score: 55, edited: false });
    await expect(submissions.assess(bookId, editor({ assessment: 'I enjoyed it.' }))).rejects.toThrow('did not return an assessment');
    // A failed attempt leaves the last good assessment in place.
    expect((await submissions.getAssessment(bookId))!.score).toBe(55);
  });

  it('still finishes the analysis when the assessment cannot be made', async () => {
    const bookId = await addNovel();
    const analysis = await analyse(bookId, editor({ assessment: 'No.' }));
    expect(analysis).toMatchObject({ status: 'done', tasksFailed: 1 });
    expect(analysis.result!.synthesis!.summary).toContain('lighthouse');
    expect(await submissions.getAssessment(bookId)).toBeNull();
  });

  it('records decisions and moves an accepted book to the publisher\'s own shelf', async () => {
    const bookId = await addNovel();
    await submissions.setDecision(bookId, 'needs_work');
    await submissions.setDecision(bookId, 'needs_work');
    await submissions.setDecision(bookId, 'accept');
    await submissions.moveToMyBooks(bookId);
    expect((await library.getBook(bookId))!).toMatchObject({ category: 'mine', decision: 'accept', receivedAt: '2026-11-02' });
    expect((await submissions.events(bookId)).map((e) => e.detail)).toEqual(['Moved to My Books', 'Accept', 'Needs Work']);
  });
});

describe('editorial letters', () => {
  const base: LetterContext = {
    author: 'Eleanor Vance', title: 'The Lighthouse at Marrow Point', publisherName: 'Dr. Saad Islam', publisherHouse: 'Harbour Press', purpose: 'revise', tone: 'encouraging',
    verdict: ASSESSMENT.verdict, strengths: ['The prose is restrained and precise.', 'The central image of the dark lighthouse is memorable.'], weaknesses: ['At this length it is a fragment, not a book.', 'Tomas has no motive of his own.'],
  };

  it('can be drafted from a template, for each purpose and tone, using only the assessment', () => {
    const revise = templateLetter(base);
    expect(revise.startsWith('Dear Eleanor,\n\nThank you for sending me "The Lighthouse at Marrow Point".')).toBe(true);
    expect(revise).toContain('There is a good deal here that works. The prose is restrained and precise. The central image of the dark lighthouse is memorable.');
    expect(revise).toContain('- At this length it is a fragment, not a book.\n- Tomas has no motive of his own.');
    expect(revise).toContain('I would be glad to read it again.');
    expect(revise.endsWith('With warm regards,\nDr. Saad Islam\nHarbour Press')).toBe(true);
    expect(checkLetter(revise, base)).toEqual([]);

    const decline = templateLetter({ ...base, purpose: 'decline', tone: 'kind' });
    expect(decline).toContain('I will not be able to offer to publish it.');
    expect(decline).toContain('What held me back in the end: at this length it is a fragment, not a book.');
    expect(decline).not.toContain('Tomas');
    expect(decline).not.toContain('read it again');
    expect(checkLetter(decline, { ...base, purpose: 'decline' })).toEqual([]);

    const direct = templateLetter({ ...base, purpose: 'decline', tone: 'direct', note: 'Do try us again with your next book.' });
    expect(direct).toContain('I am sorry to say that I will not be making an offer for it.');
    expect(direct).toContain('Do try us again with your next book.\n\nYours sincerely,');

    const accept = templateLetter({ ...base, purpose: 'accept' });
    expect(accept).toContain('I would like to publish it. What convinced me: the prose is restrained and precise.');
    expect(checkLetter(accept, { ...base, purpose: 'accept' })).toEqual([]);

    // With no name on file, the blanks are plain to see, and flagged.
    const blank = templateLetter({ ...base, author: '', publisherName: '', publisherHouse: '' });
    expect(blank.startsWith('Dear Author,')).toBe(true);
    expect(checkLetter(blank, base)).toEqual(['A blank is still to be filled in: [Your name]']);
  });

  it('are checked for the mistakes that matter in a letter to an author', () => {
    const decline = { ...base, purpose: 'decline' as const };
    expect(checkLetter('Dear Eleanor,\n\nThank you for "The Lighthouse at Marrow Point". We are delighted to offer you a contract, though sadly we must decline. ' + 'More words here. '.repeat(20), decline)).toEqual([
      'The letter mentions money or contract terms. Make sure it says exactly what you mean to offer.',
      'This is meant to decline, but a sentence reads like an offer to publish.',
    ]);
    expect(checkLetter('Dear Eleanor,\n\nThank you for "The Lighthouse at Marrow Point". It has much to admire and I enjoyed the lighthouse very much indeed. ' + 'More words here. '.repeat(20), decline)).toEqual([
      'This is meant to decline, but it does not clearly say no. An author should not be left wondering.',
    ]);
    expect(checkLetter('Dear Eleanor, I am unable to offer to publish your novel, but do resubmit it. ' + 'More words here. '.repeat(20), decline)).toEqual([
      'The letter does not mention the title of the manuscript.',
      'This is meant to decline, but it invites the author to send the book again.',
    ]);
    expect(checkLetter('Dear Eleanor, "The Lighthouse at Marrow Point" is lovely and we would love to publish it once revised. ' + 'More words here. '.repeat(20), base)).toEqual(['This asks for a revision, but a sentence reads like a promise to publish.']);
    expect(checkLetter('Dear Eleanor, no.', base)).toContain('The letter is very short.');
    // A figure that the assessment never gave is flagged, a figure it did give is not.
    const facts = 'At 567 words this is far shorter than a novel usually is (70,000 to 110,000 words).';
    const wrong = 'Dear Eleanor, "The Lighthouse at Marrow Point" runs to 567,000 words, well over the usual 70,000 to 110,000. ' + 'More words here. '.repeat(20);
    expect(checkLetter(wrong, { ...base, facts })).toEqual(['The letter gives a figure that is not in the assessment: 567,000. Check it.']);
    expect(checkLetter(wrong.replace('567,000', '567'), { ...base, facts })).toEqual([]);
    // "Advance the plot" is about the story, not about money.
    expect(checkLetter('Dear Eleanor, in "The Lighthouse at Marrow Point" the dialogue does much to advance the plot. ' + 'More words here. '.repeat(20), base)).toEqual([]);
    expect(checkLetter('Dear Eleanor, for "The Lighthouse at Marrow Point" we can pay an advance of $500. ' + 'More words here. '.repeat(20), { ...base, purpose: 'accept' })).toHaveLength(1);
  });

  it('are taken cleanly out of what a model replies', () => {
    expect(parseLetter('Sure! Here is the letter:\n\n**Subject: Your submission**\n\nDear Eleanor,\n\nThank **you** for the book.\n\nBest,\nSaad\n\nLet me know if you want changes.')).toBe('Dear Eleanor,\n\nThank you for the book.\n\nBest,\nSaad');
  });

  it('are drafted, rewritten, edited, and marked as sent, all on the record', async () => {
    const bookId = await addNovel();
    await submissions.setPublisher({ name: 'Dr. Saad Islam', house: 'Harbour Press', profile: '' });
    await analyse(bookId, editor());

    // Without a model: the template.
    const plain = await submissions.draftLetter(bookId, { purpose: 'revise', tone: 'direct' }, null);
    expect(plain).toMatchObject({ source: 'template', purpose: 'revise', tone: 'direct', sentAt: null, warnings: [] });
    expect(plain.body).toContain('The prose is restrained and precise.');

    // With a model.
    const model = editor();
    const written = await submissions.draftLetter(bookId, { purpose: 'revise', tone: 'encouraging', note: 'Mention that we loved the harbour master.' }, model);
    const request = model.requests.find((r) => r.kind === 'letter')!.request;
    expect(request.messages[0].content).toContain('The letter is signed by Dr. Saad Islam of Harbour Press');
    expect(request.messages[0].content).toContain('Make no promise to publish the revised version.');
    expect(request.messages[0].content).toContain('Tone: warm and encouraging.');
    expect(request.messages[0].content).toContain('Use only the points you are given about the manuscript.');
    expect(request.messages[1].content).toContain('What does not yet work:\n- At this length it is a fragment, not a book.');
    expect(request.messages[1].content).toContain('The publisher also wants this said: Mention that we loved the harbour master.');
    expect(request.messages[1].content).not.toContain('brass telescope');
    expect(written.source).toBe('ai');
    expect(written.body.startsWith('Dear Eleanor,')).toBe(true);
    expect(written.body.endsWith('Dr. Saad Islam')).toBe(true);

    await submissions.rewriteLetter(written.id, 'shorter', editor({ letter: (last) => `Dear Eleanor,\n\nThank you for "The Lighthouse at Marrow Point". ${last.includes('"shorter"') ? 'In short: it is too brief to publish, but I would read a longer version with real interest, and I mean that.' : 'x'} I enjoyed the restraint of the prose and the image of the dark lamp very much.\n\nWith warm regards,\nDr. Saad Islam` }));
    await submissions.saveLetter(written.id, (await submissions.letters(bookId))[0].body + '\n\nP.S. Do write.');
    await submissions.markSent(written.id, true);
    await submissions.markSent(written.id, true);
    const [latest, older] = await submissions.letters(bookId);
    expect(latest.body).toContain('In short: it is too brief to publish');
    expect(latest.body.endsWith('P.S. Do write.')).toBe(true);
    expect(latest.sentAt).not.toBeNull();
    expect(older.id).toBe(plain.id);
    expect((await submissions.events(bookId)).map((e) => e.kind)).toEqual(['sent', 'letter', 'letter', 'assessed']);
    await submissions.deleteLetter(plain.id);
    expect(await submissions.letters(bookId)).toHaveLength(1);
  });

  it('never passes off a request for a revision as a rejection', async () => {
    const bookId = await addNovel();
    await analyse(bookId, editor());
    const soft = 'Dear Eleanor,\n\nThank you for "The Lighthouse at Marrow Point". It has real potential, but significant revisions are necessary. We are confident that with these revisions it can reach its full potential, and we look forward to working with you on them.\n\nWarm regards,\nDr. Saad Islam';
    const firm = 'Dear Eleanor,\n\nThank you for "The Lighthouse at Marrow Point". I am sorry to say that I will not be publishing it: at this length it is a fragment rather than a book. The prose is precise and I wish you every success with it.\n\nWith best wishes,\nDr. Saad Islam';
    // Told what was wrong, the model gets it right the second time.
    let calls = 0;
    const learns = editor({ letter: () => (++calls === 1 ? soft : firm) });
    const letter = await submissions.draftLetter(bookId, { purpose: 'decline', tone: 'kind' }, learns);
    expect(letter.body).toBe(firm);
    expect(letter.warnings).toEqual([]);
    const retry = learns.requests.filter((r) => r.kind === 'letter')[1].request.messages;
    expect(retry[retry.length - 1].content).toContain('That letter does not decline.');
    // A rejection is asked for with one reason, not the whole list of faults.
    const asked = learns.requests.find((r) => r.kind === 'letter')!.request.messages[1].content;
    expect(asked).toContain('The decision: DECLINE.');
    expect(asked).toContain('The reason for declining: At this length it is a fragment, not a book.');
    expect(asked).not.toContain('Tomas has no motive');

    // A model that cannot do it produces no letter at all, and the publisher is pointed to the template.
    await expect(submissions.draftLetter(bookId, { purpose: 'decline', tone: 'kind' }, editor({ letter: () => soft }))).rejects.toThrow('did not write a clear rejection');
    expect(await submissions.letters(bookId)).toHaveLength(1);
  });

  it('save as a Word document with the sign-off on separate lines', () => {
    const xml = strFromU8(unzipSync(exportLetterDocx(templateLetter(base)))['word/document.xml']);
    expect(xml).toContain('<w:t xml:space="preserve">Dear Eleanor,</w:t>');
    expect(xml).toContain('<w:t xml:space="preserve">With warm regards,</w:t></w:r><w:r><w:br/></w:r><w:r><w:t xml:space="preserve">Dr. Saad Islam</w:t>');
    expect(xml).toContain('&quot;The Lighthouse at Marrow Point&quot;');
  });
});

// Runs against a real model, skipped unless a server is named:
//   MF_TEST_AI_URL=http://127.0.0.1:8080 [MF_TEST_AI_KEY=...] npm test -- submissions
// It prints the assessment and the letters, for judging a model by eye.
describe.runIf(!!process.env.MF_TEST_AI_URL)('with a real model', () => {
  it('assesses the sample novel as a submission and writes to its author', async () => {
    const provider = new HttpProvider({ baseUrl: process.env.MF_TEST_AI_URL!, apiKey: process.env.MF_TEST_AI_KEY, label: 'live model' });
    const bookId = await addNovel();
    await submissions.setPublisher({ name: 'Dr. Saad Islam', house: 'Harbour Press', profile: 'Literary fiction for adults, 70,000 words and up.' });
    const analysis = await analyse(bookId, provider);
    const assessment = await submissions.getAssessment(bookId);
    console.log(['ASSESSMENT', `analysis: ${analysis.tasksDone} of ${analysis.tasks} steps, ${analysis.tasksFailed} failed`, JSON.stringify(assessment, null, 1)].join('\n'));
    expect(assessment).not.toBeNull();
    expect(assessment!.verdict.length).toBeGreaterThan(20);
    for (const [purpose, tone] of [['revise', 'encouraging'], ['decline', 'kind']] as const) {
      const letter = await submissions.draftLetter(bookId, { purpose, tone }, provider);
      console.log([`LETTER (${purpose}, ${tone})`, letter.body, `warnings: ${letter.warnings.join(' | ') || 'none'}`].join('\n'));
      expect(letter.body).toContain('Dear');
    }
  }, 1_800_000);
});
