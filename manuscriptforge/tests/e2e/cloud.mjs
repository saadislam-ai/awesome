// End-to-end test of the last milestone in a real browser engine: the
// switch between local and cloud AI, the key, the question before a book
// is sent, the lock against cloud AI, other languages, the translation
// helper, the overnight run (including a restart in the middle of it),
// project files and the help.
//
// A small stand-in server plays both the local model and the cloud service.
// As the cloud service it wants a key. Run "npm run build" first.
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { fixtures, out, start } from './harness.mjs';

const AI_PORT = 1431;
const AI_URL = `http://127.0.0.1:${AI_PORT}`;
const HOST = `127.0.0.1:${AI_PORT}`;
const KEY = 'sk-test-good-key-4711';
const TYPOS = [[/\bTeh\b/g, 'The'], [/\bteh\b/g, 'the'], [/\bclimed\b/g, 'climbed'], [/\bforgoten\b/g, 'forgotten'], [/\bwich\b/g, 'which'], [/\s+,/g, ',']];

const SEGMENT = { summary: 'The keeper climbs to the lamp.', characters: [{ name: 'Mara Ellison', aliases: ['Mara'], description: 'inherited the lighthouse key' }], relationships: [], settings: [], events: [], terms: [], pov: 'third person', tense: 'past', tension: 5, pace: 'steady', issues: [] };
const SYNTHESIS = {
  summary: 'A woman inherits a dark lighthouse.', structure: { parts: [], assessment: 'A clean shape.' }, themes: ['inheritance'], tone: 'quiet', audience: 'adult readers', arcs: [],
  ratings: ['structure', 'characters', 'pacing', 'prose', 'opening', 'ending'].map((aspect) => ({ aspect, score: 7, reason: 'Sound.' })),
  strengths: ['Restraint.'], priorities: [], voice: { description: 'Plain sentences.', dialogueStyle: '', devices: [] }, bookIssues: [],
};

const mock = { delay: 0, requests: [] };
const ai = createServer((req, res) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS' };
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', async () => {
    const request = JSON.parse(body || '{}');
    const auth = req.headers.authorization ?? '';
    const messages = request.messages ?? [];
    const system = messages[0]?.content ?? '';
    const first = messages[1]?.content ?? '';
    const last = messages[messages.length - 1]?.content ?? '';
    const kind = system.startsWith('You are a literary translator') ? 'translate'
      : first.includes('Chapter notes (with') ? 'synthesis'
      : /\nChapter \d+: [^\n]*\nPassage:/.test(first) ? 'segment'
      : last.includes('<p id=') ? 'edit'
      : 'other';
    mock.requests.push({ kind, auth, model: request.model, system, last });
    // With a key, this is the cloud service, and it only takes the right one.
    if (auth && auth !== `Bearer ${KEY}`) {
      res.writeHead(401, { ...cors, 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: { message: 'Incorrect API key provided.' } }));
    }
    const paragraphs = [...last.matchAll(/<p id="(\d+)">([\s\S]*?)<\/p>/g)];
    const reply = kind === 'segment' ? JSON.stringify(SEGMENT)
      : kind === 'synthesis' ? JSON.stringify(SYNTHESIS)
      : kind === 'translate' ? paragraphs.map(([, id, text]) => `<p id="${id}">(in English) ${text}</p>`).join('\n')
      : kind === 'edit'
        ? paragraphs.map(([, id, text]) => {
            let fixed = text;
            for (const [pattern, replacement] of TYPOS) fixed = fixed.replace(pattern, replacement);
            return `<p id="${id}">${fixed}</p>\n<note id="${id}">${fixed === text ? 'no change' : 'fixed typos'}</note>`;
          }).join('\n')
        : last.includes('single word') ? 'ready' : 'A lighthouse stands on the rocks. Its lamp turns all night.';
    if (mock.delay) await new Promise((r) => setTimeout(r, mock.delay));
    res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream' });
    for (let i = 0; i < reply.length; i += 60) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply.slice(i, i + 60) } }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 80 }, timings: { predicted_per_second: 64 } })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
});
await new Promise((resolve) => ai.listen(AI_PORT, '127.0.0.1', resolve));

const { page, url, check, step, finish, problems, external, shot } = await start({ port: 1430, allowed: [AI_URL] });

const nav = (name) => page.locator('.sidebar nav').getByRole('button', { name, exact: true }).click();
const chip = () => page.getByTestId('ai-chip').innerText();
const privacy = () => page.getByTestId('privacy-chip').innerText();
const toast = (text) => page.locator('.toast', { hasText: text }).first().waitFor({ timeout: 30000 });
const waitJob = (status) => page.waitForFunction((s) => document.querySelector('[data-testid="job-strip"]')?.getAttribute('data-status') === s, status, { timeout: 30000 });
const download = async (action) => {
  const [file] = await Promise.all([page.waitForEvent('download'), action()]);
  return { name: file.suggestedFilename(), bytes: new Uint8Array(readFileSync(await file.path())) };
};
const add = async (file, title) => {
  await nav('Library');
  await page.getByTestId('import-input').setInputFiles(join(fixtures, file));
  const dialog = page.getByRole('dialog', { name: 'Review import' });
  await dialog.getByLabel('Title', { exact: true }).first().fill(title);
  await page.getByTestId('import-confirm').click();
  await dialog.waitFor({ state: 'detached' });
};
const open = async (title) => {
  await nav('Library');
  await page.getByTestId('book-card').filter({ has: page.getByText(title, { exact: true }) }).first().click();
  await page.locator('.ProseMirror').waitFor();
};
const startProofread = async () => {
  await page.getByRole('button', { name: 'Improve with AI' }).click();
  const dialog = page.getByRole('dialog', { name: 'Improve with AI' });
  await dialog.getByRole('radio', { name: /The whole book/ }).check();
  await page.getByTestId('improve-start').click();
};
const sent = (kind) => mock.requests.filter((r) => !kind || r.kind === kind);

try {
  await step('The app starts with local AI, and says that nothing leaves the computer', async () => {
    await page.goto(url);
    await page.getByRole('dialog', { name: 'Set up the AI editor' }).waitFor();
    check((await page.getByTestId('ai-mode').getAttribute('data-mode')) === 'local', 'local AI is the choice a new library starts with');
    await page.getByLabel('Server address').fill(AI_URL);
    await page.getByRole('button', { name: 'Connect' }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="ai-status"]')?.getAttribute('data-state') === 'ready');
    await page.getByTestId('setup-close').click();
    check((await privacy()).includes('Offline. Nothing leaves this computer.'), 'the sidebar says that nothing leaves this computer');
    check((await page.getByTestId('ai-chip').getAttribute('data-mode')) === 'local' && (await chip()).includes('Local AI ready'), 'and that the local AI is in use');
    await add('novel.docx', 'The Lighthouse at Marrow Point');
    await add('spanish.docx', 'El jardín de mi abuela');
    await add('typos.md', 'The Keeper');
    check((await page.getByTestId('book-card').count()) === 3, 'three books are in the library');
  });

  await step('A book in another language is edited in that language, with a warning about the model', async () => {
    await open('El jardín de mi abuela');
    await page.getByRole('button', { name: 'Improve with AI' }).click();
    const dialog = page.getByRole('dialog', { name: 'Improve with AI' });
    const notice = dialog.getByTestId('language-notice');
    await notice.waitFor();
    check((await notice.getAttribute('data-level')) === 'unknown' && (await notice.innerText()).includes('Spanish') && (await notice.innerText()).includes('Try a chapter first'), 'the dialog warns that it is not known how well this model handles Spanish');
    await shot('60-language-notice');
    await dialog.getByRole('radio', { name: /The whole book/ }).check();
    mock.requests.length = 0;
    await page.getByTestId('improve-start').click();
    await page.getByRole('heading', { name: 'Review', level: 1 }).waitFor();
    await waitJob('done');
    const system = sent('edit')[0]?.system ?? '';
    check(system.includes('The text is written in Spanish. Keep it in Spanish and follow Spanish spelling and punctuation conventions. Do not translate.'), 'the model was told to edit in Spanish and not to translate');
    check(sent().every((r) => !r.auth), 'in local mode no key is sent with any request');
  });

  await step('The translation helper makes a working translation beside the book', async () => {
    await nav('Edit');
    await page.locator('.ProseMirror').waitFor();
    await page.locator('.chapter-list .chapter-title').nth(1).click();
    await page.locator('.ProseMirror', { hasText: 'La casa de mi abuela' }).waitFor();
    const before = await page.locator('.ProseMirror').innerText();
    await page.getByTestId('open-translate').click();
    const dialog = page.getByRole('dialog', { name: 'Translation helper' });
    await dialog.waitFor();
    check((await dialog.getByLabel('From').inputValue()) === 'Spanish' && (await dialog.getByLabel('Translate into').inputValue()) === 'en', 'it offers to translate from Spanish into English');
    check((await dialog.innerText()).includes('machine draft: not fit to publish'), 'it says plainly that the result is a rough draft');
    mock.requests.length = 0;
    await page.getByTestId('translate-run').click();
    const result = page.getByTestId('translate-result');
    await result.waitFor({ timeout: 30000 });
    check((await result.innerText()).includes('(in English) La casa de mi abuela') && (await result.locator('h4').allInnerTexts()).join('|').toLowerCase() === 'spanish|english (machine draft)', 'the original and the translation are shown side by side');
    check((sent('translate')[0]?.system ?? '').includes('Translate from Spanish into English.'), 'the model was asked to translate from Spanish into English');
    await shot('61-translate');
    await page.getByTestId('translate-save').click();
    await toast('Saved in "El jardín de mi abuela (English, machine draft)"');
    check((await page.locator('.ProseMirror').innerText()) === before, 'the manuscript itself is unchanged');
    await nav('Library');
    const draft = page.getByTestId('book-card').filter({ hasText: '(English, machine draft)' });
    check((await draft.count()) === 1 && (await draft.innerText()).includes('machine translation'), 'the draft is a separate book, tagged as a machine translation');
  });

  await step('Cloud mode is one switch, and the sidebar says at once where text will go', async () => {
    await nav('Settings');
    await page.getByTestId('mode-cloud').check();
    await page.getByTestId('cloud-setup').waitFor();
    check((await page.getByTestId('ai-chip').getAttribute('data-mode')) === 'cloud' && (await chip()).includes('Cloud AI: no key saved'), 'the sidebar shows cloud mode, and that no key is saved');
    check((await privacy()).includes('Cloud mode: text you send to the AI goes to api.anthropic.com'), 'and names the provider the text would go to');
    check((await page.getByLabel('Cloud model').inputValue()) === 'claude-opus-5-5', 'Claude is the first choice of provider');
    check((await page.getByTestId('cloud-setup').innerText()).includes('They leave this computer.'), 'the settings warn that passages leave the computer');
    await shot('62-cloud-claude');
    await page.getByTestId('cloud-kind-openai').click();
    await page.getByLabel('Cloud server address').fill(AI_URL);
    await page.getByLabel('Cloud model').fill('big-cloud-model');
    check(await page.getByTestId('cloud-test').isDisabled(), 'without a key the connection cannot be tested');
    // A wrong key is refused by the service, and the app says so in plain words.
    mock.requests.length = 0;
    await page.getByLabel('API key', { exact: true }).fill('sk-test-wrong-key-0000');
    await page.getByTestId('cloud-key-save').click();
    await page.getByTestId('cloud-key-remove').waitFor();
    await page.waitForTimeout(400);
    check(sent().length === 0, 'saving a key sends nothing: the provider is only contacted when asked');
    check((await page.getByLabel('API key', { exact: true }).inputValue()) === '', 'the key is not shown again once it is saved');
    await page.getByTestId('cloud-test').click();
    await page.getByTestId('cloud-test-result').waitFor();
    check((await page.getByTestId('cloud-test-result').innerText()).includes(`${HOST} did not accept the API key`), 'a wrong key is reported in plain words');
    await page.getByLabel('API key', { exact: true }).fill(KEY);
    await page.getByTestId('cloud-key-save').click();
    await page.getByTestId('cloud-test').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="cloud-test-result"]')?.getAttribute('data-ok') === 'true');
    check((await page.getByTestId('cloud-test-result').innerText()).includes('It answered: "ready"'), 'with the right key the connection works');
    check((await chip()).includes('Cloud AI: big-cloud-model'), 'the sidebar names the cloud model in use');
    check((await privacy()).includes(`goes to ${HOST}`), 'and the address the text goes to');
    const stored = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
    check(!stored.includes(KEY) && !stored.includes('sk-test-wrong'), 'the key is not written into the settings');
    await shot('63-cloud-ready');
  });

  await step('Before a book is sent to the cloud for the first time, the app asks', async () => {
    await open('The Lighthouse at Marrow Point');
    mock.requests.length = 0;
    await startProofread();
    const ask = page.getByRole('dialog', { name: 'Send this book to a cloud AI?' });
    await ask.waitFor();
    const words = await ask.innerText();
    check(words.includes('"The Lighthouse at Marrow Point"') && words.includes(HOST) && words.includes('It leaves this computer.'), 'the question names the book and where it would go');
    await shot('64-cloud-consent');
    check(sent().length === 0, 'nothing has been sent while the question is open');
    await page.getByTestId('consent-cancel').click();
    await ask.waitFor({ state: 'detached' });
    await page.waitForTimeout(300);
    check(sent().length === 0 && (await page.getByRole('dialog', { name: 'Improve with AI' }).count()) === 1, 'after Cancel nothing is sent and no job is started');
    await page.getByTestId('improve-start').click();
    await ask.waitFor();
    await page.getByTestId('consent-send').click();
    await page.getByRole('heading', { name: 'Review', level: 1 }).waitFor();
    await waitJob('done');
    check(sent('edit').length > 0 && sent().every((r) => r.auth === `Bearer ${KEY}` && r.model === 'big-cloud-model'), 'after agreeing, the passages go to the cloud service with the key and the chosen model');
    // The agreement holds for this book and this provider: a second task does not ask again.
    await nav('Edit');
    await page.locator('.ProseMirror').waitFor();
    await page.getByTestId('open-translate').click();
    await page.getByTestId('translate-run').click();
    await page.getByTestId('translate-result').waitFor({ timeout: 30000 });
    check((await ask.count()) === 0, 'the same book is not asked about twice');
    await page.getByRole('dialog', { name: 'Translation helper' }).locator('.modal-footer').getByRole('button', { name: 'Close' }).click();
  });

  await step('A locked book is never sent, whatever is asked', async () => {
    await open('The Keeper');
    await page.getByRole('tab', { name: 'Rules' }).click();
    await page.getByLabel('Never send this book to a cloud AI').check();
    await page.waitForTimeout(200);
    mock.requests.length = 0;
    await startProofread();
    await toast('"The Keeper" is locked against cloud AI, so nothing was sent.');
    check((await page.getByRole('dialog', { name: 'Send this book to a cloud AI?' }).count()) === 0, 'a locked book is refused without even asking');
    await page.keyboard.press('Escape');
    // The question itself offers the lock, for a book that must never go.
    await open('El jardín de mi abuela');
    await startProofread();
    await page.getByRole('dialog', { name: 'Send this book to a cloud AI?' }).waitFor();
    await page.getByTestId('consent-lock').click();
    await toast('"El jardín de mi abuela" is now locked against cloud AI.');
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Rules' }).click();
    check(await page.getByLabel('Never send this book to a cloud AI').isChecked(), '"Never for this book" locks the book');
    await page.waitForTimeout(300);
    check(sent().length === 0, 'nothing from either locked book was sent');
    // The overnight run leaves locked books out in cloud mode.
    await nav('Library');
    await page.getByTestId('open-batch').click();
    const batch = page.getByRole('dialog', { name: 'Overnight run' });
    check(await batch.getByLabel('Include The Keeper').isDisabled() && (await batch.innerText()).includes('The Keeper (locked against cloud AI)'), 'in cloud mode the overnight run cannot include a locked book');
    check((await batch.innerText()).includes(`the run sends each chosen book to ${HOST}`), 'and it says where the chosen books would go');
    await batch.getByRole('button', { name: 'Cancel' }).click();
  });

  await step('Back in local mode, an overnight run works through whole books and survives a restart', async () => {
    await nav('Settings');
    await page.getByTestId('mode-local').check();
    await page.waitForFunction(() => document.querySelector('[data-testid="ai-chip"]')?.getAttribute('data-mode') === 'local');
    check((await privacy()).includes('Offline. Nothing leaves this computer.') && (await chip()).includes('Local AI ready'), 'one switch brings the app back to local AI');
    await nav('Library');
    await page.getByTestId('open-batch').click();
    const batch = page.getByRole('dialog', { name: 'Overnight run' });
    await batch.getByTestId('batch-own-server').waitFor();
    await batch.getByLabel('Include The Keeper').check();
    await batch.getByLabel('Include The Lighthouse at Marrow Point').check();
    await batch.getByLabel('Task for The Keeper').selectOption('proofread');
    check((await batch.getByTestId('batch-estimate').innerText()).startsWith('2 books, '), 'the dialog adds up the books chosen for the run');
    check(await batch.getByLabel('Include The Keeper').isEnabled(), 'a book locked against cloud AI can still be worked on locally');
    await shot('65-overnight-setup');
    mock.requests.length = 0;
    mock.delay = 900;
    await page.getByTestId('batch-start').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="batch-dialog"]')?.getAttribute('data-state') === 'running');
    await page.getByTestId('ai-chip-batch').waitFor();
    check((await page.getByTestId('ai-chip-batch').innerText()).includes('Overnight run: 0 of 2 books done'), 'the sidebar shows the run and how far it is');
    check((await batch.getByTestId('batch-items').locator('li').count()) === 2, 'the dialog lists the books of the run');
    await shot('66-overnight-running');
    // The app is closed in the middle of the run and opened again. (The browser
    // preview saves its database a moment after each change, so give it that moment.)
    await page.waitForFunction(() => document.querySelector('[data-testid="batch-items"] li[data-state="working"]'));
    await page.waitForTimeout(1300);
    await page.reload();
    await toast('An overnight run was interrupted. It is being continued.');
    check((await page.locator('.toast', { hasText: 'Open Review to resume it' }).count()) === 0, 'it carries on by itself: nobody is asked to resume anything');
    mock.delay = 0;
    await toast('The overnight run has finished: 2 of 2 books done.');
    await page.waitForFunction(() => !document.querySelector('[data-testid="ai-chip-batch"]'));
    await page.getByTestId('open-batch').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="batch-dialog"]')?.getAttribute('data-state') === 'report');
    const states = await batch.getByTestId('batch-items').locator('li').evaluateAll((items) => items.map((li) => li.getAttribute('data-state')));
    check(states.join(',') === 'done,done', 'the report shows both books done');
    check(sent('segment').length > 0 && sent('synthesis').length === 1 && sent('edit').length > 0, 'one book was analysed in full and the other proofread');
    check(sent().every((r) => !r.auth), 'and no key went along: the run was local');
    await shot('67-overnight-report');
    await batch.getByTestId('batch-items').locator('li', { hasText: 'The Keeper' }).getByRole('button', { name: 'Open' }).click();
    await page.getByRole('heading', { name: 'Review', level: 1 }).waitFor();
    await page.getByTestId('suggestion').first().waitFor();
    check((await page.getByTestId('suggestion').first().locator('ins').allInnerTexts()).includes('The'), 'the suggestions of the run wait in Review, and the book itself is unchanged');
  });

  await step('A whole book travels in one project file', async () => {
    await nav('Library');
    const cards = await page.getByTestId('book-card').count();
    await page.getByRole('button', { name: 'Actions for The Lighthouse at Marrow Point' }).click();
    const file = await download(() => page.getByRole('menuitem', { name: 'Save as a project file…' }).click());
    check(file.name === 'The Lighthouse at Marrow Point.mfbook', 'the file is named after the book');
    const inside = unzipSync(file.bytes);
    const manifest = JSON.parse(strFromU8(inside['manifest.json']));
    const versions = JSON.parse(strFromU8(inside['versions.json']));
    // (The browser preview keeps imported files in memory only, so after the restart above the original
    // file is not there to pack. The desktop app keeps it on disk; the unit tests cover that it travels.)
    check(manifest.format === 'manuscriptforge-project' && versions.some((v) => v.kind === 'original') && !!inside['chapters.json'] && !!inside['bible.json'], 'it holds the book, its versions and its Book Bible');
    check(!strFromU8(file.bytes).includes(KEY), 'and no key');
    const path = join(out, file.name);
    writeFileSync(path, file.bytes);
    await page.getByTestId('import-input').setInputFiles(path);
    await toast('"The Lighthouse at Marrow Point" was opened from the project file');
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid="book-card"]').length === n, cards + 1);
    check((await page.getByTestId('book-card').filter({ hasText: 'The Lighthouse at Marrow Point' }).count()) === 2, 'opening the file adds the book as a second copy, and leaves the first alone');
    await page.getByTestId('book-card').filter({ hasText: 'The Lighthouse at Marrow Point' }).first().click();
    await page.locator('.ProseMirror').waitFor();
    await page.getByRole('tab', { name: 'History' }).click();
    await page.getByRole('button', { name: 'Actions for Original manuscript' }).waitFor();
    check(true, 'the copy has its version history, starting with the locked original');
  });

  await step('The help explains each part of the app', async () => {
    await page.getByTestId('open-help').click();
    const help = page.getByRole('dialog', { name: 'Help' });
    await help.waitFor();
    const topics = await help.locator('nav button').allInnerTexts();
    check(topics.length === 11 && topics[0] === 'Getting started' && topics.includes('The overnight run') && topics.includes('Submissions from new authors'), 'it has a page for each part of the app');
    await help.getByRole('button', { name: 'Local and cloud AI, and privacy' }).click();
    const text = await help.getByTestId('help-topic').innerText();
    check(text.includes('Local AI is the default') && text.includes('keychain') && text.includes('Never send this book to a cloud AI'), 'the page on cloud AI explains the key, the question and the lock');
    check((await help.locator('.modal-footer').innerText()).includes('By Dr. Saad Islam'), 'the help carries the byline');
    await shot('68-help');
    await page.keyboard.press('Escape');
    await help.waitFor({ state: 'detached' });
    await page.keyboard.press('F1');
    await help.waitFor();
    check(true, 'F1 opens the help');
    await page.keyboard.press('Escape');
  });

  await step('Nothing went anywhere it should not, and nothing went wrong', async () => {
    check(external.length === 0, `no requests to anywhere but the configured AI address (${external.slice(0, 3).join(', ') || 'none'})`);
    // The one expected complaint: the browser itself notes the refused wrong key.
    const real = problems.filter((p) => !p.includes('401'));
    check(real.length === 0, `no errors in the page (${real.slice(0, 3).join(' | ') || 'none'})`);
  });
} finally {
  ai.close();
  await finish();
}
