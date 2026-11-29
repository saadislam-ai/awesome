import { buildReport } from '../core/analysis/report';
import { diffText } from '../core/edit/diff';
import { editChunk } from '../core/edit/pipeline';
import { exportBook } from '../core/export';
import { renderPdf, reportPdfDefinition } from '../core/export/pdf';
import { detectChapters, importManuscript } from '../core/import';
import { blockText, paragraph } from '../core/model/blocks';
import type { AiProvider } from '../core/ai/provider';
import { AnalysisStore } from '../data/analysis';
import { EditStore } from '../data/edits';
import { PlanStore } from '../data/plans';
import { exportProject, importProject } from '../data/project';
import { SubmissionStore } from '../data/submissions';
import { exportLetterDocx } from '../core/export/reportDocx';
import { Library } from '../data/library';
import { JobRunner } from '../data/runner';
import { loadPdfFonts } from '../features/export/pdf-fonts';
import type { Platform } from '../platform';

export interface CheckStep {
  name: string;
  ok: boolean;
  detail: string;
}

export interface CheckReport {
  passed: boolean;
  steps: CheckStep[];
  platform: Platform['info'];
  finishedAt: string;
}

const SAMPLE = `The Self-Check Sample

Chapter One

The quick brown fox jumps over the lazy dog. Café, naïve, Привет, 你好.

* * *

A second scene follows the break.

Chapter Two

This chapter exists so that splitting can be checked.
`;

/**
 * Exercises the whole storage path end to end with a small throwaway book:
 * import, original file, editing, snapshots, restore, search and backup.
 * It cleans up after itself and never touches real books.
 */
export async function runSelfCheck(platform: Platform, library: Library): Promise<CheckReport> {
  const steps: CheckStep[] = [];
  let bookId: string | null = null;
  const step = async (name: string, action: () => Promise<string>) => {
    try {
      steps.push({ name, ok: true, detail: await action() });
    } catch (e) {
      steps.push({ name, ok: false, detail: e instanceof Error ? e.message : String(e) });
    }
  };
  const expect = (condition: boolean, message: string) => {
    if (!condition) throw new Error(message);
  };

  await step('Database reads and writes', async () => {
    const value = `check-${Date.now()}`;
    await library.setSetting('selfcheck', value);
    expect((await library.getSetting('selfcheck', '')) === value, 'A saved setting did not read back.');
    return 'Settings round trip works.';
  });

  const bytes = new TextEncoder().encode(SAMPLE);
  await step('Import and chapter detection', async () => {
    const result = await importManuscript('self-check.txt', bytes);
    const { chapters } = detectChapters(result.blocks, 'auto', { title: 'The Self-Check Sample' });
    expect(chapters.map((c) => c.title).join('|') === 'Title page|Chapter One|Chapter Two', `Unexpected chapters: ${chapters.map((c) => c.title).join(', ')}`);
    const book = await library.createBook({
      category: 'mine', title: 'Self-check sample (safe to delete)', chapters, language: result.meta.language,
      source: { name: 'self-check.txt', format: 'txt', bytes },
    });
    bookId = book.id;
    return `${chapters.length} chapters, ${book.wordCount} words.`;
  });

  await step('Original file is stored untouched', async () => {
    expect(!!bookId, 'The sample book was not created.');
    const book = (await library.getBook(bookId!))!;
    const original = await library.readOriginal(book);
    expect(!!original && original.length === bytes.length && original.every((b, i) => b === bytes[i]), 'The stored original differs from the imported file.');
    return `${bytes.length} bytes match.`;
  });

  await step('Edit, snapshot and restore', async () => {
    expect(!!bookId, 'The sample book was not created.');
    const heads = await library.listChapters(bookId!);
    const before = await library.getAllChapters(bookId!);
    await library.saveChapter(heads[1].id, [paragraph('Rewritten.')]);
    await library.createSnapshot(bookId!, 'Self-check snapshot', 'manual');
    const original = (await library.listVersions(bookId!)).find((v) => v.kind === 'original');
    expect(!!original, 'The original version is missing.');
    await library.restoreVersion(bookId!, original!.id);
    const after = await library.getAllChapters(bookId!);
    expect(JSON.stringify(after.map((c) => c.blocks)) === JSON.stringify(before.map((c) => c.blocks)), 'Restoring the original did not bring back the same text.');
    expect(blockText(after[1].blocks[0]).includes('Привет'), 'Non-English text was damaged.');
    return 'The original was restored exactly.';
  });

  await step('Search inside books', async () => {
    const hits = await library.searchText('quick brown fox');
    expect(hits.some((h) => h.bookId === bookId), 'The sample text was not found.');
    return `${hits.length} match found.`;
  });

  await step('Backup', async () => {
    if (platform.info.kind !== 'desktop') return 'Skipped: backups are made by the desktop app.';
    const backup = await platform.backupNow();
    expect(!!backup && backup.sizeBytes > 0, 'No backup file was written.');
    return `${backup!.name} written.`;
  });

  await step('Export', async () => {
    expect(!!bookId, 'The sample book was not created.');
    const book = (await library.getBook(bookId!))!;
    const chapters = (await library.getAllChapters(bookId!)).map((c) => ({ id: c.id, title: c.title, blocks: c.blocks }));
    const result = exportBook({ title: 'self-check-export', author: '', language: book.language, chapters }, 'docx');
    expect(result.bytes.length > 2000, 'The exported file is empty.');
    if (!platform.info.selftest) return `A Word file of ${result.bytes.length} bytes was produced (not saved).`;
    const saved = await platform.saveFile(result.fileName, result.extension, result.bytes);
    expect(!!saved, 'The exported file was not saved.');
    return `Saved ${saved}.`;
  });

  const analyses = new AnalysisStore(platform.db, library);
  const reportFor = async () => {
    const book = (await library.getBook(bookId!))!;
    const analysis = (await analyses.latest(bookId!))!;
    return buildReport({
      book: { title: book.title, author: book.author, language: book.language, bookType: book.bookType }, stats: analysis.stats, chapters: analysis.result?.chapters ?? [],
      synthesis: analysis.result?.synthesis ?? null, issues: await analyses.listIssues(bookId!), bible: await analyses.getBible(bookId!), model: analysis.model, date: new Date(),
    });
  };

  await step('Quick check and PDF report', async () => {
    expect(!!bookId, 'The sample book was not created.');
    const analysis = await analyses.start(bookId!, { deep: false });
    expect(analysis.status === 'done' && analysis.stats.words > 20 && analysis.stats.chapters.length === 2, `Unexpected statistics: ${analysis.stats.words} words in ${analysis.stats.chapters.length} chapters.`);
    const pdf = await renderPdf(reportPdfDefinition(await reportFor()), await loadPdfFonts());
    expect(new TextDecoder().decode(pdf.subarray(0, 5)) === '%PDF-' && pdf.length > 10_000, 'The PDF report was not produced.');
    if (platform.info.selftest) expect(!!(await platform.saveFile('self-check-report.pdf', 'pdf', pdf)), 'The PDF report was not saved.');
    return `${analysis.stats.words} words analysed, ${(await analyses.listIssues(bookId!)).length} findings, PDF report of ${Math.round(pdf.length / 1024)} KB.`;
  });

  await step('Plan, new text and review (rehearsal without a model)', async () => {
    expect(!!bookId, 'The sample book was not created.');
    // A stand-in plays the model, so that the whole path from plan to accepted text is exercised on this computer's storage.
    const standIn: AiProvider = {
      kind: 'custom',
      label: 'rehearsal',
      chat: async (request) =>
        request.jsonSchema
          ? { text: JSON.stringify({ summary: 'A fox jumps.', additions: [{ after: 1, kind: 'description', what: 'Describe the field the fox crosses.', words: 40, question: '' }] }) }
          : { text: 'The field lay wide and pale under the morning, and the grass bent where the fox had passed.' },
    };
    const edits = new EditStore(platform.db, library);
    const plans = new PlanStore(platform.db, library);
    const heads = await library.listChapters(bookId!);
    const plan = await plans.create(bookId!, 'expansion', { strength: 'medium', chapterIds: heads.map((h) => h.id), target: { type: 'percent', percent: 200 } }, standIn.label);
    const runner = new JobRunner([edits, plans], () => standIn);
    runner.kick();
    await runner.idle();
    const items = await plans.items(plan.id);
    expect((await plans.get(plan.id))?.phase === 'review' && items.length >= 1, 'The plan was not drawn up.');
    const before = JSON.stringify((await library.getAllChapters(bookId!)).map((c) => c.blocks));
    await plans.approve(plan.id, edits, standIn.label);
    runner.kick();
    await runner.idle();
    const [suggestion] = (await edits.listSuggestions(bookId!)).filter((x) => x.kind === 'insert');
    expect(!!suggestion, 'The new text was not offered as a suggestion.');
    expect(JSON.stringify((await library.getAllChapters(bookId!)).map((c) => c.blocks)) === before, 'The book changed before the suggestion was accepted.');
    await edits.decide([{ suggestionId: suggestion.id, changes: { 0: 'accept' } }]);
    const accepted = (await library.getChapter(suggestion.chapterId))!;
    expect(accepted.blocks.some((b) => blockText(b).includes('the grass bent where the fox had passed')), 'Accepting did not add the new paragraph.');
    await edits.decide([{ suggestionId: suggestion.id, changes: { 0: null } }]);
    expect(JSON.stringify((await library.getAllChapters(bookId!)).map((c) => c.blocks)) === before, 'Undoing did not restore the chapter exactly.');
    return `${items.length} planned, written, accepted and undone again.`;
  });

  await step('Submission record and a letter to the author', async () => {
    expect(!!bookId, 'The sample book was not created.');
    const submissions = new SubmissionStore(platform.db, library);
    await submissions.setDecision(bookId!, 'needs_work');
    const letter = await submissions.draftLetter(bookId!, { purpose: 'revise', tone: 'kind' }, null);
    expect(letter.body.includes('Self-check sample') && letter.body.includes('Dear'), 'The letter was not drafted from the template.');
    await submissions.markSent(letter.id, true);
    const kinds = (await submissions.events(bookId!)).map((e) => e.kind);
    expect(kinds.includes('decision') && kinds.includes('letter') && kinds.includes('sent'), 'The record of the submission is incomplete.');
    expect(exportLetterDocx(letter.body).length > 1500, 'The letter could not be saved as a Word document.');
    await submissions.setDecision(bookId!, 'under_review');
    return `Decision recorded, letter of ${letter.body.split(/\s+/).length} words drafted, saved as Word and marked as sent.`;
  });

  await step('Project file', async () => {
    expect(!!bookId, 'The sample book was not created.');
    const project = await exportProject(platform.db, library, bookId!);
    const copy = await importProject(platform.db, library, project.bytes);
    try {
      const text = async (id: string) => (await library.getAllChapters(id)).map((c) => c.blocks.map(blockText).join('\n')).join('\n\n');
      expect((await text(copy.id)) === (await text(bookId!)), 'The book came back from its project file with different text.');
      const kept = (await library.listVersions(copy.id)).length;
      expect(kept === (await library.listVersions(bookId!)).length, 'The versions did not all come back from the project file.');
      return `Saved as one file of ${Math.round(project.bytes.length / 1024)} KB and opened again with its ${kept} version${kept === 1 ? '' : 's'}.`;
    } finally {
      await library.deleteBook(copy.id);
    }
  });

  await step('Keychain for a cloud key', async () => {
    const account = 'openai-self-check.invalid';
    const cloud = platform.cloud;
    if (!cloud.keychain) return 'Not used in the browser preview.';
    try {
      await cloud.setKey(account, 'self-check-not-a-real-key');
      expect(await cloud.hasKey(account), 'A key was saved but could not be found again.');
      await cloud.deleteKey(account);
      expect(!(await cloud.hasKey(account)), 'A key could not be removed again.');
    } catch (e) {
      // Cloud mode is optional. On a computer without a keychain service it is simply not available.
      if (platform.info.os === 'linux') return 'No keychain service was found. Local AI is not affected. Cloud mode cannot save a key on this computer.';
      throw e;
    }
    return 'A test entry was saved in the keychain of this computer, found again and removed.';
  });

  await step('Keeping the computer awake for an overnight run', async () => {
    const held = await platform.keepAwake(true);
    await platform.keepAwake(false);
    return held ? 'Sleep was held off and released again.' : 'Not available on this system. An overnight run still works, but set the computer not to sleep.';
  });

  const ai = platform.ai;
  if (ai) {
    await step('AI engine', async () => {
      const [hardware, engines] = await Promise.all([ai.hardware(), ai.findEngines()]);
      const memory = `${Math.round(hardware.ramBytes / 1024 ** 3)} GB memory, ${hardware.cpuCores} cores, ${hardware.gpus.length ? hardware.gpus.map((g) => g.name).join(', ') : 'no usable graphics card'}`;
      if (!engines.length) {
        expect(!platform.info.selftestModel, 'A model was given for the self-check but the AI engine was not found.');
        return `${memory}. The AI engine is not installed.`;
      }
      return `${memory}. Engine: llama.cpp ${engines[0].version ?? ''} (${engines[0].variant}).`;
    });

    const modelPath = platform.info.selftestModel;
    if (modelPath) {
      await step('AI model loads, edits and analyses', async () => {
        let analysisNote = '';
        const [engine] = await ai.findEngines();
        const [model] = await ai.listModels([modelPath]);
        expect(!!model?.meta, `The model file could not be read: ${model?.problem ?? 'not found'}`);
        await ai.startEngine({ binary: engine.path, model: modelPath, context: 4096 });
        try {
          const provider = ai.provider(model.meta!.name ?? 'model');
          let streamed = 0;
          const original = 'Teh keeper had forgoten his lamp, and the stairs were dark.';
          const result = await editChunk(
            provider,
            { items: [{ n: 1, blockIndex: 0, markup: original }], contextBefore: '', words: 11 },
            { level: 'proofread', strength: 'medium', language: 'en', bookType: 'fiction' },
            { onToken: () => streamed++ },
          );
          expect(streamed > 3, 'The reply did not arrive as a stream.');
          const fixes = result.edits[0] ? diffText(original, result.edits[0].revised).map((h) => `${h.before} to ${h.after}`) : [];

          // A long reply must stop promptly when cancelled.
          const stop = new AbortController();
          let pieces = 0;
          const cancelled = await provider
            .chat({ messages: [{ role: 'user', content: 'Count from 1 to 400, one number per line.' }], maxTokens: 1500 }, { signal: stop.signal, onToken: () => ++pieces === 10 && stop.abort() })
            .then(() => false, (e) => (e as { name?: string })?.name === 'AbortError');
          expect(cancelled, 'A running reply could not be cancelled.');

          // The full analysis: the model reads the sample book and the Book Bible is written.
          const queued = await analyses.start(bookId!, { deep: true, model: provider.label });
          const runner = new JobRunner([analyses], () => provider);
          runner.kick();
          await runner.idle();
          const analysed = (await analyses.get(queued.id))!;
          expect(analysed.status === 'done', `The full analysis stopped early: ${analysed.error ?? runner.state.problem ?? analysed.status}`);
          expect(analysed.tasksDone >= analysed.tasks - 1 && (analysed.result?.chapters.length ?? 0) === 2, `The model's notes could not be used for ${analysed.tasksFailed} of ${analysed.tasks} steps.`);
          const bible = await analyses.getBible(bookId!);
          analysisNote = ` Full analysis: ${analysed.tasksDone} of ${analysed.tasks} steps, assessment ${analysed.result?.synthesis ? 'written' : 'not usable'}, Bible summary ${bible?.summary ? 'written' : 'empty'}.`;
          return `${model.meta!.name} (${model.meta!.quantization}) at ${result.tokensPerSecond?.toFixed(1) ?? '?'} tokens per second. Changes proposed: ${fixes.length ? fixes.join('; ') : 'none'}. Cancelling works.${analysisNote}`;
        } finally {
          await ai.stopEngine();
        }
      });
    }
  }

  await step('Clean up', async () => {
    if (bookId) await library.deleteBook(bookId);
    const left = (await library.listBooks()).filter((b) => b.id === bookId);
    expect(left.length === 0, 'The sample book could not be removed.');
    return 'Sample book removed.';
  });

  return { passed: steps.every((s) => s.ok), steps, platform: platform.info, finishedAt: new Date().toISOString() };
}
