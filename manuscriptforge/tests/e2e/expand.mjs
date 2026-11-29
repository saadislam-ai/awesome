// End-to-end test of developmental editing and "Expand and lengthen" in a
// real browser engine: making a plan, changing and approving it, reviewing
// new text and cuts, and the fact check for non-fiction.
//
// A small stand-in AI server plans and writes on cue, so results are exact
// and the test is fast. Run "npm run build" first.
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fixtures, start } from './harness.mjs';

const AI_PORT = 1427;
const AI_URL = `http://127.0.0.1:${AI_PORT}`;

const SEGMENT_NOTES = {
  summary: 'Mara and the village wait for the ninth.', characters: [{ name: 'Mara Ellison', aliases: ['Mara'], description: 'inherited the lighthouse key' }], relationships: [], settings: [], events: [], terms: [],
  pov: 'third person, Mara', tense: 'past', tension: 5, pace: 'steady', issues: [],
};
const SYNTHESIS = {
  summary: 'A woman inherits a dark lighthouse and is asked by an unsigned letter to light it for a ship lost decades ago.',
  structure: { parts: [], assessment: 'The middle is thin.' }, themes: ['inheritance'], tone: 'quiet', audience: 'adult readers', arcs: [],
  ratings: ['structure', 'characters', 'pacing', 'prose', 'opening', 'ending'].map((aspect) => ({ aspect, score: 6, reason: 'Fair.' })),
  strengths: ['Restraint.'], priorities: [{ title: 'Deepen Tomas', detail: 'Give him a reason to want the sale.' }],
  voice: { description: 'Plain, measured sentences.', dialogueStyle: 'Short, dry exchanges.', devices: [] }, bookIssues: [],
};

const mock = { requests: [], hold: null };
const ai = createServer((req, res) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS' };
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', async () => {
    const request = JSON.parse(body || '{}');
    const messages = request.messages ?? [];
    const system = messages[0]?.content ?? '';
    const first = messages[1]?.content ?? '';
    const last = messages[messages.length - 1]?.content ?? '';
    const kind = first.includes('Passage, with numbered paragraphs:') ? 'additions'
      : first.includes('one field, "steps"') ? 'steps'
      : first.includes('"parts": a list of exactly') ? 'beats'
      : first.includes('Established facts:') ? 'consistency'
      : first.includes('Chapter notes (with') ? 'synthesis'
      : /\nChapter \d+: [^\n]*\nPassage:/.test(first) ? 'segment'
      : system.startsWith('You are a skilled ghostwriter') ? 'write'
      : system.startsWith('You are a developmental editor revising') ? 'develop'
      : 'other';
    mock.requests.push({ kind, request });
    let reply;
    if (kind === 'additions') {
      const budget = Number(/wants about (\d+) more words/.exec(first)[1]);
      reply = JSON.stringify({ summary: 'The chapter makes its case.', additions: [{ after: 1, kind: 'example', what: 'Give a concrete example of a morning lost to small interruptions.', words: budget, question: first.includes('Chapter 1:') ? 'Should the example name a real company?' : '' }] });
    } else if (kind === 'steps') {
      reply = JSON.stringify({ steps: [{ chapter: 2, kind: 'pacing', what: 'Let the argument between Mara and Tomas run longer, and cut the aside about the tide.', why: 'The refusal comes too easily.', moveAfter: 0, question: '' }, { chapter: 4, kind: 'ending', what: 'Give the ending one more beat after the second light.', why: 'It stops on the reveal.', moveAfter: 0, question: '' }] });
    } else if (kind === 'segment') reply = JSON.stringify(SEGMENT_NOTES);
    else if (kind === 'synthesis') reply = JSON.stringify(SYNTHESIS);
    else if (kind === 'consistency') reply = JSON.stringify({ contradictions: [] });
    else if (kind === 'beats') reply = JSON.stringify({ parts: ['The first half.', 'The second half.'] });
    else if (kind === 'write') {
      reply = last.includes('was not happy with that version')
        ? 'A shorter example, as the publisher asked: one manager counted her interruptions for a single morning.'
        : 'A study from 2019 found that office workers switch tasks every three minutes. Most of us never notice it happening.\n\nOne manager told me she had stopped counting before ten.\n\nQUESTION: Should this example name a real company?';
    } else if (kind === 'develop') {
      const paragraphs = [...last.matchAll(/<p id="(\d+)">([\s\S]*?)<\/p>/g)];
      reply = paragraphs.map(([, id, text], index) => {
        if (index === 1 && paragraphs.length >= 4) return `<p id="${id}">${text} It was the third time that week.</p>\n<note id="${id}">shows the argument is an old one</note>\n<new after="${id}">“To whom?” She did not look up.\n\n“To anyone. That is how selling works.”</new>`;
        if (index === paragraphs.length - 1 && paragraphs.length >= 4) return `<cut id="${id}">slows the scene</cut>`;
        return `<p id="${id}">${text}</p>\n<note id="${id}">no change</note>`;
      }).join('\n');
    } else reply = 'A lighthouse stands on the rocks. Its lamp turns all night.';
    if (mock.hold && kind !== 'other') await mock.hold;
    res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream' });
    for (let i = 0; i < reply.length; i += 80) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply.slice(i, i + 80) } }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 400, completion_tokens: 200 }, timings: { predicted_per_second: 64 } })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
});
await new Promise((resolve) => ai.listen(AI_PORT, '127.0.0.1', resolve));

const { page, url, check, step, finish, problems, external, shot } = await start({ port: 1426, allowed: [AI_URL] });

const nav = (name) => page.locator('.sidebar nav').getByRole('button', { name, exact: true }).click();
const planPhase = (phase) => page.waitForFunction((p) => document.querySelector('[data-testid="plan-panel"]')?.getAttribute('data-phase') === p && !document.querySelector('[data-testid="plan-strip"]'), phase, { timeout: 30000 });
const jobDone = () => page.waitForFunction(() => document.querySelector('[data-testid="job-strip"]')?.getAttribute('data-status') === 'done', null, { timeout: 30000 });
const count = (kind) => mock.requests.filter((r) => r.kind === kind).length;
const importBook = async (file, type) => {
  await nav('Library');
  await page.getByTestId('import-input').setInputFiles(join(fixtures, file));
  await page.getByRole('dialog', { name: 'Review import' }).getByLabel('Book type').selectOption(type);
  await page.getByTestId('import-confirm').click();
  await page.getByRole('dialog', { name: 'Review import' }).waitFor({ state: 'detached' });
  await page.locator('[data-testid="book-card"]').first().click();
  await page.locator('.ProseMirror').waitFor();
};
const chapterParagraphs = () => page.locator('.ProseMirror p').allInnerTexts();

try {
  await step('The credit is shown with the name of the app', async () => {
    await page.goto(url);
    await page.getByRole('dialog', { name: 'Set up the AI editor' }).waitFor();
    await page.getByLabel('Server address').fill(AI_URL);
    await page.getByRole('button', { name: 'Connect' }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="ai-status"]')?.getAttribute('data-state') === 'ready');
    await page.getByTestId('setup-close').click();
    check((await page.getByTestId('byline').innerText()) === 'By Dr. Saad Islam', 'the sidebar says "By Dr. Saad Islam" under the name');
    check((await page.title()).includes('By Dr. Saad Islam'), 'so does the title of the window');
    await nav('Settings');
    check((await page.getByTestId('byline-about').innerText()) === 'By Dr. Saad Islam', 'and the About section in Settings');
  });

  await step('Expanding a non-fiction book starts with a plan, not with writing', async () => {
    await importBook('nonfiction.docx', 'nonfiction');
    await page.getByRole('button', { name: 'Improve with AI' }).click();
    const dialog = page.getByRole('dialog', { name: 'Improve with AI' });
    await dialog.getByText('The whole book').click();
    await dialog.getByText('Expand and lengthen.').click();
    await dialog.getByTestId('expand-options').waitFor();
    check((await dialog.getByTestId('expand-options').innerText()).includes('never to invent facts'), 'the dialog says that facts are never invented for non-fiction');
    await dialog.getByLabel('Target length in words').fill('100');
    check(await dialog.getByTestId('improve-start').isDisabled(), 'a target shorter than the book cannot be started');
    await dialog.getByLabel('Target length in words').fill('700');
    check((await dialog.locator('.modal-footer').innerText()).includes('new'), 'the footer says how many words would be added');
    await shot('40-expand-dialog');
    mock.requests.length = 0;
    await dialog.getByTestId('improve-start').click();
    await page.getByTestId('plan-panel').waitFor();
    await planPhase('review');
    check(count('additions') >= 3 && count('write') === 0, `the AI read the book in ${count('additions')} passages and wrote nothing`);
    const items = page.getByTestId('plan-item');
    check((await items.count()) === count('additions'), 'each passage produced a proposed addition');
    check((await page.getByTestId('plan-summary').innerText()).includes('You asked for'), 'the plan is compared with what was asked for');
    check((await page.locator('.plan-question').first().innerText()).includes('Should the example name a real company?'), 'a question from the AI is shown with its step');
    check((await page.locator('.ProseMirror').count()) === 0 && (await page.getByTestId('review-tab-changes').locator('.tab-count').count()) === 0, 'nothing has been suggested or changed yet');
    await shot('41-plan');
  });

  await step('The plan can be changed before it is approved', async () => {
    const items = page.getByTestId('plan-item');
    const total = await items.count();
    // Skip all but the first, resize it, answer its question, and add a step of our own.
    for (let i = total - 1; i >= 1; i--) await items.nth(i).getByTestId('plan-skip').click();
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid="plan-item"][data-status="skipped"]').length === n, total - 1);
    const firstItem = items.first();
    await firstItem.getByLabel('Words to add').fill('120');
    await firstItem.getByLabel('Your answer').fill('No, keep it anonymous.');
    await firstItem.getByLabel('Your answer').blur();
    await page.getByTestId('plan-add').click();
    await page.getByTestId('plan-add-detail').fill('A short story about a team that tried the quiet hour for a month.');
    await page.getByTestId('plan-add-save').click();
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid="plan-item"]').length === n, total + 1);
    check((await page.getByTestId('plan-approve').innerText()).includes('2 additions'), 'the approve button counts the steps that are left');
    mock.requests.length = 0;
    await page.getByTestId('plan-approve').click();
    await page.getByTestId('review-tab-changes').waitFor();
    await jobDone();
    const writes = mock.requests.filter((r) => r.kind === 'write').map((r) => r.request.messages[1].content);
    check(writes.length === 2, `only the two approved steps were written (${writes.length})`);
    check(writes[0].includes('Write about 120 words.') && writes[0].includes('The publisher adds: No, keep it anonymous.'), 'the new length and the answer were passed on');
    check(writes.some((w) => w.includes('a team that tried the quiet hour')), 'the step added by hand was written too');
    check(mock.requests.filter((r) => r.kind === 'write').every((r) => r.request.messages[0].content.includes('Never invent facts')), 'the writer is told never to invent facts');
  });

  await step('New text arrives as a suggestion, with claims marked for checking', async () => {
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="suggestion"][data-kind="insert"]').length >= 1);
    const card = page.locator('[data-testid="suggestion"][data-kind="insert"]').first();
    const text = await card.innerText();
    check(text.includes('New text') && /\d+ words, after “/.test(text), 'the card says it is new text and where it would go');
    check(text.includes('switch tasks every three minutes [VERIFY].'), 'the statistic the model wrote was marked [VERIFY] by the app');
    check(!text.includes('QUESTION:') && (await card.getByTestId('ai-question').innerText()).includes('Should this example name a real company?'), "the model's question is shown apart from the text");
    check(text.includes('Contains a claim marked [VERIFY]'), 'the card carries a warning about the claim');
    await shot('42-new-text');
    const before = (await chapterParagraphsOf()).length;
    await card.getByRole('button', { name: 'Accept: add to the book' }).click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="suggestion"][data-kind="insert"][data-decision="pending"]').length === 1);
    check(before === 0, 'accepting one addition leaves the other waiting');
  });

  await step('The fact check lists every marked claim and removes a mark only when asked', async () => {
    await page.getByTestId('review-tab-facts').click();
    await page.getByTestId('fact-check').waitFor();
    await page.getByTestId('fact-item').first().waitFor();
    check((await page.getByTestId('fact-count').innerText()) === '1 claim to check', 'the accepted text has one claim to check');
    check((await page.getByTestId('fact-item').first().innerText()).includes('A study from 2019 found that office workers switch tasks every three minutes.'), 'the claim is quoted with its sentence');
    await shot('43-fact-check');
    await nav('Export');
    await page.getByTestId('verify-warning').waitFor();
    check((await page.getByTestId('verify-warning').innerText()).includes('1 claim is still marked [VERIFY]'), 'Export warns that an unchecked claim would be printed');
    await page.getByTestId('verify-warning').getByRole('button', { name: 'Open the fact check' }).click();
    await page.getByTestId('fact-item').first().getByRole('button', { name: 'Show in text' }).click();
    await page.locator('.ProseMirror').waitFor();
    await page.waitForFunction(() => (window.getSelection()?.toString() ?? '').startsWith('A study from 2019'), null, { timeout: 5000 });
    check((await page.locator('.ProseMirror').innerText()).includes('every three minutes [VERIFY].'), 'Show in text opens the passage, where the mark is visible');
    await nav('Review');
    await page.getByTestId('fact-clear').first().click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="fact-item"]'));
    await nav('Edit');
    await page.locator('.chapter-item', { hasText: 'Introduction' }).click();
    await page.waitForFunction(() => document.querySelector('.ProseMirror')?.textContent?.includes('A study from 2019'));
    const text = await page.locator('.ProseMirror').innerText();
    check(text.includes('switch tasks every three minutes.') && !text.includes('[VERIFY]'), 'after "I have checked this" the sentence stays and the mark is gone');
  });

  await step('New text can be written again with a note, or edited by hand', async () => {
    await nav('Review');
    await page.getByTestId('review-tab-changes').click();
    await page.locator('.review-chapters button', { has: page.locator('.count-badge') }).first().click();
    const card = page.locator('[data-testid="suggestion"][data-kind="insert"][data-decision="pending"]').first();
    await card.waitFor();
    await card.getByRole('button', { name: 'Redo with a note' }).click();
    const redo = page.getByRole('dialog', { name: 'Write this again' });
    await redo.getByRole('textbox').fill('shorter');
    await redo.getByRole('button', { name: 'Redo' }).click();
    await redo.waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.querySelector('[data-testid="suggestion"][data-kind="insert"][data-decision="pending"]')?.textContent?.includes('A shorter example'));
    check(true, 'the model wrote a new version following the note');
    await card.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByTestId('edit-proposal').fill('My own first paragraph.\n\nMy own second paragraph.');
    await page.getByRole('button', { name: 'Use this text' }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="suggestion"][data-kind="insert"][data-decision="pending"] .new-text')?.children.length === 2);
    check(true, 'a version typed by hand replaces the proposal, as two paragraphs');
    await card.getByRole('button', { name: 'Reject' }).click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="suggestion"][data-decision="pending"]'));
  });

  await step('A developmental edit needs the full analysis, and is planned from it', async () => {
    await importBook('novel.docx', 'fiction');
    await page.getByRole('button', { name: 'Improve with AI' }).click();
    let dialog = page.getByRole('dialog', { name: 'Improve with AI' });
    await dialog.getByText('Developmental edit.').click();
    check((await dialog.getByTestId('developmental-note').innerText()).includes('does not have one yet') && (await dialog.getByTestId('improve-start').isDisabled()), 'without an analysis the plan cannot be started, and the dialog says why');
    await dialog.getByRole('button', { name: 'Open Analysis to run it' }).click();
    await page.getByTestId('run-full').first().click();
    await page.getByTestId('assessment').waitFor({ timeout: 30000 });
    await page.getByTestId('plan-developmental').click();
    dialog = page.getByRole('dialog', { name: 'Improve with AI' });
    check(await dialog.getByRole('radio', { name: /Developmental edit/ }).isChecked(), '"Plan a developmental edit" on the Analysis screen opens the dialog on that choice');
    check((await dialog.getByTestId('improve-start').innerText()).trim() === 'Make a plan', 'the button makes a plan');
    mock.requests.length = 0;
    await dialog.getByTestId('improve-start').click();
    await page.getByTestId('plan-panel').waitFor();
    await planPhase('review');
    const items = await page.getByTestId('plan-item').allInnerTexts();
    check(items.length === 2 && items[0].includes('Why: The refusal comes too easily.'), 'the plan lists steps per chapter, each with its reason');
    check(count('steps') === 1 && count('develop') === 0, 'one request made the plan, and nothing was rewritten');
    const outline = mock.requests.find((r) => r.kind === 'steps').request.messages[1].content;
    check(outline.includes('Deepen Tomas') && !outline.includes('brass telescope'), 'the plan was made from the analysis, not by sending the book');
    await shot('44-developmental-plan');
    await page.getByTestId('plan-item').nth(1).getByTestId('plan-skip').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="plan-item"][data-status="skipped"]').length === 1);
    await page.getByTestId('plan-approve').click();
    await jobDone();
    check(mock.requests.filter((r) => r.kind === 'develop').every((r) => r.request.messages[0].content.includes('- Pacing: Let the argument between Mara and Tomas run longer')), 'the rewrite was given the approved step for its chapter');
  });

  await step('Rewrites, new lines and cuts are each reviewed on their own', async () => {
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="suggestion"]').length === 3);
    const kinds = await page.getByTestId('suggestion').evaluateAll((cards) => cards.map((c) => c.getAttribute('data-kind') ?? 'edit').sort());
    check(kinds.join(',') === 'cut,edit,insert', `the chapter has one rewrite, one addition and one cut (${kinds.join(', ')})`);
    check((await page.locator('.review-chapters .count-badge').count()) === 1, 'only the chapter with an approved step was touched');
    const cut = page.locator('[data-testid="suggestion"][data-kind="cut"]');
    check((await cut.innerText()).includes('slows the scene'), 'the cut gives its reason');
    await shot('45-developmental-review');
    await cut.getByRole('button', { name: 'Accept the cut' }).click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="suggestion"][data-kind="cut"]'));
    await page.getByLabel('Show decided').check();
    await page.locator('[data-testid="suggestion"][data-kind="cut"]').getByRole('button', { name: 'Reopen' }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="suggestion"][data-kind="cut"]')?.getAttribute('data-decision') === 'pending');
    check(true, 'an accepted cut can be reopened, which puts the paragraph back');
    await page.getByLabel('Keep warnings for me').uncheck();
    await page.getByRole('button', { name: 'Accept all' }).click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="suggestion"][data-decision="pending"]') && document.querySelectorAll('[data-testid="suggestion"]').length === 3);
    await nav('Edit');
    await page.locator('.chapter-item', { hasText: 'Chapter One' }).click();
    await page.waitForFunction(() => document.querySelector('.ProseMirror')?.textContent?.includes('To whom?'));
    const paragraphs = await chapterParagraphs();
    const at = paragraphs.findIndex((p) => p.includes('It was the third time that week.'));
    check(at >= 0 && paragraphs[at + 1] === '“To whom?” She did not look up.' && paragraphs[at + 2] === '“To anyone. That is how selling works.”', 'the new lines sit straight after the paragraph that was reworded');
    await shot('46-after-developmental');
  });

  await step("A children's book is kept within its format", async () => {
    await importBook('picturebook.docx', 'children');
    await page.getByRole('button', { name: 'Improve with AI' }).click();
    const dialog = page.getByRole('dialog', { name: 'Improve with AI' });
    await dialog.getByText('The whole book').click();
    await dialog.getByText('Expand and lengthen.').click();
    await dialog.getByLabel('Target length in words').fill('5000');
    await dialog.getByTestId('format-cap').waitFor();
    check((await dialog.getByTestId('format-cap').innerText()).includes('so the plan stops there'), 'a large target is held to the usual length of the format, and the dialog says so');
    await dialog.getByTestId('extend-chapter-book').click();
    check((await dialog.getByTestId('format-cap').count()) === 0, '"Extend to chapter-book length" lifts the limit on purpose');
    await shot('47-childrens');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
  });

  await step('The credit stays in view in distraction-free mode', async () => {
    await page.locator('.ProseMirror').click();
    await page.keyboard.press('Control+Shift+F');
    await page.getByTestId('byline-focus').waitFor();
    check((await page.getByTestId('byline-focus').innerText()) === 'By Dr. Saad Islam', 'distraction-free mode still shows "By Dr. Saad Islam"');
    await page.keyboard.press('Escape');
  });

  await step('Nothing left the computer and nothing went wrong', async () => {
    check(external.length === 0, `no requests to the outside (${external.slice(0, 3).join(', ') || 'none'})`);
    check(problems.length === 0, `no errors in the page (${problems.slice(0, 3).join(' | ') || 'none'})`);
  });
} finally {
  ai.close();
  await finish();
}

/** Paragraphs of the open editor, or none when the editor is not on screen. */
async function chapterParagraphsOf() {
  return (await page.locator('.ProseMirror').count()) ? chapterParagraphs() : [];
}
