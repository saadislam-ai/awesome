// End-to-end test of the New Author Submissions workflow in a real browser
// engine: receiving a manuscript, its assessment, the decision, letters to
// the author, and the record kept of all of it.
//
// A small stand-in AI server plays analyst, acquisitions editor and letter
// writer, so results are exact and the test is fast. Run "npm run build" first.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { fixtures, start } from './harness.mjs';

const AI_PORT = 1429;
const AI_URL = `http://127.0.0.1:${AI_PORT}`;

const SEGMENT = {
  summary: 'Mara and the village wait for the ninth.', characters: [{ name: 'Mara Ellison', aliases: ['Mara'], description: 'inherited the lighthouse key' }], relationships: [], settings: [], events: [], terms: [],
  pov: 'third person, Mara', tense: 'past', tension: 5, pace: 'steady', issues: [],
};
const SYNTHESIS = {
  summary: 'A woman inherits a dark lighthouse and is asked by an unsigned letter to light it for a ship lost decades ago.',
  structure: { parts: [], assessment: 'A clean shape, though very short.' }, themes: ['inheritance'], tone: 'quiet', audience: 'adult readers of literary mystery', arcs: [],
  ratings: ['structure', 'characters', 'pacing', 'prose', 'opening', 'ending'].map((aspect) => ({ aspect, score: 7, reason: 'Sound.' })),
  strengths: ['Restraint.'], priorities: [{ title: 'Deepen Tomas', detail: 'Give him a reason to want the sale.' }],
  voice: { description: 'Plain, measured sentences.', dialogueStyle: 'Short, dry exchanges.', devices: [] }, bookIssues: [],
};
const ASSESSMENT = {
  score: 68, verdict: 'A controlled, atmospheric opening to a longer story. It reads as the first act of a novel rather than a finished book.',
  strengths: ['The prose is restrained and precise.', 'The central image of the dark lighthouse is memorable.'],
  weaknesses: ['At this length it is a fragment, not a book.', 'Tomas has no motive of his own.'],
  market: 'Readers of literary mystery expect a full-length novel and a resolution. Check whether the author intends to continue it.',
  effort: 'medium', effortReason: 'The prose is clean but the story needs developing.', recommendation: 'revise', reason: 'Promising, but far too short to publish as it stands.',
};

const mock = { requests: [] };
const ai = createServer((req, res) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS' };
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    const request = JSON.parse(body || '{}');
    const messages = request.messages ?? [];
    const system = messages[0]?.content ?? '';
    const first = messages[1]?.content ?? '';
    const last = messages[messages.length - 1]?.content ?? '';
    const kind = system.includes('acquisitions editor') ? 'assessment'
      : system.startsWith('You write letters to authors') ? 'letter'
      : first.includes('Chapter notes (with') ? 'synthesis'
      : /\nChapter \d+: [^\n]*\nPassage:/.test(first) ? 'segment'
      : 'other';
    mock.requests.push({ kind, request });
    const reply = kind === 'segment' ? JSON.stringify(SEGMENT)
      : kind === 'synthesis' ? JSON.stringify(SYNTHESIS)
      : kind === 'assessment' ? JSON.stringify(ASSESSMENT)
      : kind === 'letter'
        ? last.includes('wants it changed')
          ? 'Dear Eleanor,\n\nThank you for "The Lighthouse at Marrow Point". In short: the writing is fine and precise, but the story is too brief to publish as it stands. If you make it a full novel, I would be glad to read it again.\n\nWith warm regards,\nDr. Saad Islam\nHarbour Press'
          : 'Here is the letter:\n\nDear Eleanor,\n\nThank you for sending me "The Lighthouse at Marrow Point". The prose is restrained and precise, and the image of the dark lighthouse stayed with me long after I had finished reading.\n\nIt is not yet ready for publication. At this length it is a fragment rather than a book, and Tomas has no motive of his own. I believe both can be solved, and if you revise it I would be glad to read it again.\n\nWith warm regards,\nDr. Saad Islam\nHarbour Press\n\nLet me know if you would like any changes.'
        : 'A lighthouse stands on the rocks.';
    res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream' });
    for (let i = 0; i < reply.length; i += 80) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply.slice(i, i + 80) } }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 400, completion_tokens: 200 }, timings: { predicted_per_second: 64 } })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
});
await new Promise((resolve) => ai.listen(AI_PORT, '127.0.0.1', resolve));

const { page, url, check, step, finish, problems, external, shot } = await start({ port: 1428, allowed: [AI_URL] });

const nav = (name) => page.locator('.sidebar nav').getByRole('button', { name, exact: true }).click();
const tab = (name) => page.getByTestId(`tab-${name}`).click();
const download = async (action) => {
  const [file] = await Promise.all([page.waitForEvent('download'), action()]);
  return { name: file.suggestedFilename(), bytes: new Uint8Array(readFileSync(await file.path())) };
};
const letterText = () => page.getByTestId('letter-text').inputValue();
const waitLetter = (text) => page.waitForFunction((t) => document.querySelector('[data-testid="letter-text"]')?.value.includes(t), text, { timeout: 30000 });
const submit = async (file, { analyse }) => {
  await nav('Library');
  await page.getByRole('tab', { name: /New Author Submissions/ }).click();
  await page.getByTestId('import-input').setInputFiles(join(fixtures, file));
  const dialog = page.getByRole('dialog', { name: 'Review import' });
  await dialog.getByLabel('Author contact').fill('author@example.org');
  if (analyse) await page.getByTestId('import-full-analysis').check();
  await page.getByTestId('import-confirm').click();
  await dialog.waitFor({ state: 'detached' });
};

try {
  await step('The publisher says who signs letters and what they publish', async () => {
    await page.goto(url);
    await page.getByRole('dialog', { name: 'Set up the AI editor' }).waitFor();
    await page.getByLabel('Server address').fill(AI_URL);
    await page.getByRole('button', { name: 'Connect' }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="ai-status"]')?.getAttribute('data-state') === 'ready');
    await page.getByTestId('setup-close').click();
    await nav('Settings');
    const card = page.getByTestId('publisher-card');
    check((await card.getByLabel('Your name').inputValue()) === 'Dr. Saad Islam', 'letters are signed "Dr. Saad Islam" unless changed');
    await card.getByLabel('Publishing house').fill('Harbour Press');
    await card.getByLabel('What you publish').fill('Literary fiction for adults, 70,000 words and up.');
    await card.getByLabel('What you publish').blur();
    await page.waitForFunction(() => document.querySelector('[data-testid="publisher-saved"]')?.textContent === 'Saved');
  });

  await step('A submission is received, analysed and assessed in one go', async () => {
    await submit('novel.docx', { analyse: true });
    check((await page.getByLabel('Start the full AI analysis and assessment after import').count()) === 0, 'the import screen closed');
    await page.waitForFunction(() => !document.querySelector('[data-testid="ai-chip-analysis"]') && !!document.querySelector('[data-testid="card-score"]'), null, { timeout: 30000 });
    const card = page.getByTestId('book-card').first();
    check((await card.getByTestId('card-score').innerText()) === '68', 'the card on the submissions shelf shows the score');
    check((await card.innerText()).includes('Under Review') && (await card.innerText()).includes('Received'), 'and the decision and the date received');
    check((await page.getByTestId('pipeline-under_review').innerText()).replace(/\s+/g, ' ') === 'Under Review 1', 'the shelf counts submissions by decision');
    const asked = mock.requests.find((r) => r.kind === 'assessment').request.messages[1].content;
    check(asked.includes('What this publisher publishes: Literary fiction for adults, 70,000 words and up.') && asked.includes('far shorter than'), 'the assessment was asked for with the publisher\'s list and the length of the manuscript');
    check(!asked.includes('brass telescope'), 'it was made from the analysis, not by sending the manuscript again');
    await shot('50-submissions-shelf');
  });

  await step('The assessment gives a score, reasons and a recommendation, and can be changed', async () => {
    await page.getByTestId('book-card').first().click();
    await page.locator('.ProseMirror').waitFor();
    await nav('Analysis');
    await tab('assessment');
    const panel = page.getByTestId('submission-assessment');
    await panel.waitFor();
    check((await panel.getByLabel('Overall score out of 100').inputValue()) === '68', 'the score is shown out of 100');
    const text = await panel.innerText();
    check(text.includes('Recommendation: Ask for a revision') && text.includes('Editing effort: Medium'), 'with the recommendation and the editing effort');
    check((await panel.getByLabel('Strengths (one per line)').inputValue()).includes('The prose is restrained and precise.') && (await panel.getByLabel('Genre, readership and fit with your list').inputValue()).includes('literary mystery'), 'strengths, weaknesses and notes on fit are there');
    const numbers = await page.getByTestId('assessment-numbers').innerText();
    check(numbers.includes('far shorter than') && numbers.includes('language findings'), 'the counted facts stand beside the AI\'s judgement');
    check((await page.getByTestId('submission-record').innerText()).includes('Manuscript received') && (await page.getByTestId('submission-record').innerText()).includes('Scored 68 out of 100'), 'the record shows when it was received and assessed');
    await shot('51-assessment');

    await panel.getByLabel('Verdict').fill('Too short for us as it stands, but the writing is good.');
    await panel.getByLabel('Verdict').blur();
    await panel.getByText('Edited by you').waitFor();
    check(true, 'a change by hand is saved and marked');
    await page.getByTestId('use-recommendation').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="decide-needs_work"]')?.getAttribute('aria-pressed') === 'true');
    check((await page.getByTestId('submission-record').innerText()).includes('Decision: Needs Work'), 'taking the recommendation as the decision is recorded');
  });

  await step('A letter is drafted from the template, without any AI', async () => {
    mock.requests.length = 0;
    await tab('letter');
    await page.getByTestId('letter-options').waitFor();
    check(await page.getByRole('radio', { name: /Ask for a revision/ }).isChecked(), 'the letter starts from the decision that was made');
    await page.getByTestId('tone-direct').click();
    await page.getByTestId('letter-template').click();
    await waitLetter('Dear Eleanor,');
    const text = await letterText();
    check(text.includes('Thank you for submitting "The Lighthouse at Marrow Point".') && text.includes('- At this length it is a fragment, not a book.'), 'the template letter uses the assessment');
    check(text.trimEnd().endsWith('Yours sincerely,\nDr. Saad Islam\nHarbour Press'), 'and is signed with the publisher\'s name and house');
    check((await page.getByTestId('letter-warnings').count()) === 0 && mock.requests.length === 0, 'it has nothing to flag, and no request was made');
  });

  await step('The AI writes a letter from the assessment, in the chosen tone', async () => {
    await page.getByTestId('tone-encouraging').click();
    await page.getByLabel('Anything you want said').fill('We would gladly see her next book.');
    await page.getByTestId('letter-ai').click();
    await waitLetter('stayed with me long after');
    const text = await letterText();
    check(text.startsWith('Dear Eleanor,') && text.trimEnd().endsWith('Harbour Press'), 'the letter is taken cleanly out of the reply: no preamble, no closing remark');
    const request = mock.requests.find((r) => r.kind === 'letter').request;
    check(request.messages[0].content.includes('Tone: warm and encouraging.') && request.messages[0].content.includes('Make no promise to publish the revised version.'), 'the model was given the tone and the limits of a revision letter');
    check(request.messages[1].content.includes('Too short for us as it stands, but the writing is good.') && request.messages[1].content.includes('The publisher also wants this said: We would gladly see her next book.'), 'and the assessment as the publisher edited it, with their note');
    check(!request.messages[1].content.includes('brass telescope'), 'the manuscript itself was not sent');
    await shot('52-letter');

    await page.getByLabel('Change to ask for').fill('shorter');
    await page.getByTestId('letter-rewrite').click();
    await waitLetter('In short:');
    check(true, 'the letter can be written again with a change');
    await page.getByTestId('letter-text').fill((await letterText()) + '\n\nP.S. The harbour master is a delight.');
    await page.getByTestId('letter-text').blur();
    const docx = await download(() => page.getByTestId('letter-docx').click());
    const xml = strFromU8(unzipSync(docx.bytes)['word/document.xml']);
    check(docx.name === 'Letter to Eleanor Vance about The Lighthouse at Marrow Point.docx' && xml.includes('P.S. The harbour master is a delight.'), 'it saves as a Word document, with the changes made by hand');
    const pdf = await download(() => page.getByTestId('letter-pdf').click());
    check(new TextDecoder().decode(pdf.bytes.slice(0, 5)) === '%PDF-', 'and as a PDF');
    await page.getByTestId('letter-sent').check();
    await page.getByText(/I sent this on/).waitFor();
    await page.waitForTimeout(700);
    await page.reload();
    await nav('Library');
    await page.getByRole('tab', { name: /New Author Submissions/ }).click();
    await page.getByTestId('book-card').first().click();
    await page.locator('.ProseMirror').waitFor();
    await nav('Analysis');
    await tab('letter');
    await waitLetter('P.S. The harbour master is a delight.');
    check(await page.getByTestId('letter-sent').isChecked(), 'the letter and the note that it was sent survive a restart');
    await tab('assessment');
    check((await page.getByTestId('submission-record').innerText()).includes('Letter sent to the author'), 'sending is on the record');
  });

  await step('A manuscript can be declined kindly, even before it is assessed', async () => {
    await submit('nonfiction.docx', { analyse: false });
    await page.getByTestId('book-card').first().click();
    await page.locator('.ProseMirror').waitFor();
    await nav('Analysis');
    await tab('assessment');
    await page.getByTestId('assessment-empty').waitFor();
    check((await page.getByTestId('assess-analyse').count()) === 1, 'without a full analysis the assessment offers to run one');
    check((await page.getByTestId('assessment-numbers').innerText()).includes('At 371 words'), 'the counted facts are there already from the quick check');
    await page.getByTestId('decide-decline').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="decide-decline"]')?.getAttribute('aria-pressed') === 'true');
    await page.getByRole('button', { name: 'Write to the author' }).click();
    await page.getByTestId('letter-options').waitFor();
    check(await page.getByRole('radio', { name: /Decline/ }).isChecked(), 'the letter is set to decline');
    check((await page.getByTestId('tone-kind').innerText()).trim() === 'Kind rejection', 'and the kind tone is offered as a kind rejection');
    check((await page.getByTestId('letter-options').innerText()).includes('has not been assessed yet'), 'the screen says the letter cannot give reasons without an assessment');
    await page.getByTestId('letter-template').click();
    await waitLetter('Dear Daniel,');
    const text = await letterText();
    check(text.includes('I will not be able to offer to publish it.') && !/read it again|resubmit/i.test(text), 'the rejection says no clearly and does not invite the book back');
    await shot('53-kind-rejection');
    await page.getByTestId('letter-text').fill('Dear Daniel,\n\nThank you for "The Quiet Hour". We are delighted to offer you an advance.\n\nDr. Saad Islam');
    await page.getByTestId('letter-text').blur();
    await page.getByTestId('letter-warnings').waitFor();
    const warnings = await page.getByTestId('letter-warnings').innerText();
    check(warnings.includes('reads like an offer to publish') && warnings.includes('money or contract terms'), 'a letter that contradicts the decision, or mentions terms, is flagged');
  });

  await step('The shelf is a pipeline, and an accepted book moves to My Books with its record', async () => {
    await nav('Library');
    await page.getByRole('tab', { name: /New Author Submissions/ }).click();
    const counts = (await page.getByTestId('pipeline').innerText()).replace(/\s+/g, ' ');
    check(counts.includes('Needs Work 1') && counts.includes('Decline 1') && counts.includes('Under Review 0'), `the pipeline counts each decision (${counts})`);
    await page.getByTestId('pipeline-decline').click();
    check((await page.getByTestId('book-card').count()) === 1 && (await page.getByTestId('book-card').first().innerText()).includes('The Quiet Hour'), 'choosing a stage shows only its submissions');
    await page.getByTestId('pipeline-decline').click();
    await page.getByLabel('Sort books').selectOption('score');
    check((await page.getByTestId('book-card').first().innerText()).includes('The Lighthouse at Marrow Point'), 'submissions can be sorted by score');
    await shot('54-pipeline');

    await page.getByTestId('book-card').first().click();
    await page.locator('.ProseMirror').waitFor();
    await nav('Analysis');
    await tab('assessment');
    await page.getByTestId('decide-accept').click();
    await page.getByTestId('move-to-mine').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="move-to-mine"]'));
    check((await page.getByTestId('submission-assessment').count()) === 1 && (await page.getByTestId('submission-record').innerText()).includes('Moved to My Books'), 'after the move the assessment and record are still with the book');
    await tab('report');
    const docx = await download(() => page.getByTestId('report-docx').click());
    const xml = strFromU8(unzipSync(docx.bytes)['word/document.xml']);
    check(xml.includes('Submission assessment') && xml.includes('68 out of 100') && xml.includes('Too short for us as it stands'), 'the analysis report includes the assessment');
    await nav('Library');
    await page.getByRole('tab', { name: /My Books/ }).click();
    check((await page.getByTestId('book-card').count()) === 1 && (await page.getByTestId('book-card').first().innerText()).includes('The Lighthouse at Marrow Point'), 'the book is on the My Books shelf');
  });

  await step('Nothing left the computer and nothing went wrong', async () => {
    check(external.length === 0, `no requests to the outside (${external.slice(0, 3).join(', ') || 'none'})`);
    check(problems.length === 0, `no errors in the page (${problems.slice(0, 3).join(' | ') || 'none'})`);
  });
} finally {
  ai.close();
  await finish();
}
