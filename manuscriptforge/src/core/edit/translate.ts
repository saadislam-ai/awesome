import { AiError, type AiProvider, type ChatMessage, type ChatOptions } from '../ai/provider';
import type { Block } from '../model/blocks';
import { languageName } from '../text/language';
import { chunkChapter } from './chunk';
import { markupToRuns } from './markup';
import { parseEditReply } from './parse';
import { replyTokenLimit } from './prompt';
import type { Chunk } from './types';

/**
 * The translation helper. It makes a rough working translation of a
 * chapter: for reading a submission in a language you read better, or as a
 * first draft for a translator. It never touches the book itself. The
 * result goes into a separate "machine draft" beside it.
 */
export interface TranslateOptions {
  /** Language codes: where the text is from, and what to translate it into. */
  from: string;
  to: string;
  bookType: 'fiction' | 'nonfiction' | 'children';
  /** Names that must stay exactly as they are. */
  names?: string[];
  /** Terms of the book, with their meaning, so that they are translated the same way throughout. */
  terms?: { term: string; meaning: string }[];
}

export function buildTranslateMessages(chunk: Chunk, options: TranslateOptions): ChatMessage[] {
  const to = languageName(options.to);
  const from = options.from && options.from !== 'und' ? languageName(options.from) : 'its original language';
  const system = [
    `You are a literary translator. Translate from ${from} into ${to}.`,
    '',
    'Rules:',
    `- Translate every paragraph into natural ${to}, keeping the meaning, tone and register of the original. Do not summarise, explain or improve.`,
    '- Return every paragraph, in the same order, with the same id. Never merge, split, add or drop paragraphs.',
    `- Keep the formatting marks where the original has them: *italic*, **bold**. Use the quotation marks and punctuation that are usual in ${to}.`,
    ...(options.names?.length ? [`- Do not translate or respell these names: ${options.names.slice(0, 30).join(', ')}.`] : ['- Do not translate the names of people and places.']),
    ...(options.terms?.length ? [`- Translate these terms the same way every time: ${options.terms.slice(0, 12).map((t) => `${t.term} (${t.meaning.slice(0, 50)})`).join('; ')}.`] : []),
    ...(options.bookType === 'children' ? ['- This is for young readers: keep the words and sentences as simple as the original.'] : []),
    ...(options.bookType === 'nonfiction' ? ['- Keep every figure, date, name and quotation exactly.'] : []),
    '',
    'Reply format: for each paragraph, <p id="N">the translation</p>. Output nothing else.',
  ].join('\n');
  const user = [`Translate ${chunk.items.length === 1 ? 'this paragraph' : `these ${chunk.items.length} paragraphs`}:`, ...chunk.items.map((item) => `<p id="${item.n}">${item.markup}</p>`)].join('\n');
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

/** The passages of a chapter, cut for translating. Headings are translated too. */
export function translationChunks(blocks: Block[]): Chunk[] {
  return chunkChapter(blocks, { level: 'proofread', maxWords: 380 });
}

export interface TranslatedChapter {
  blocks: Block[];
  /** Paragraphs the model did not return a translation for. They are left in the original language. */
  untranslated: number;
}

/**
 * Translates a chapter passage by passage. `onProgress` is told after each
 * passage. A paragraph the model fails to return stays in the original,
 * and is counted, so that nothing is silently lost.
 */
export async function translateChapter(provider: AiProvider, blocks: Block[], options: TranslateOptions, chat: ChatOptions & { onProgress?(done: number, total: number): void } = {}): Promise<TranslatedChapter> {
  const chunks = translationChunks(blocks);
  const out = blocks.slice();
  let untranslated = 0;
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    let parsed = new Map<number, { text: string }>();
    for (let attempt = 0; attempt < 2 && parsed.size < chunk.items.length; attempt++) {
      const reply = await provider.chat({ messages: buildTranslateMessages(chunk, options), temperature: 0.3, maxTokens: Math.round(replyTokenLimit(chunk) * 1.5) }, { signal: chat.signal, onToken: chat.onToken });
      const read = parseEditReply(reply.text);
      if (read.size > parsed.size) parsed = read;
    }
    if (!parsed.size) throw new AiError('The model did not return a translation in the expected form.');
    for (const item of chunk.items) {
      const text = parsed.get(item.n)?.text.trim();
      const block = out[item.blockIndex];
      if (!text || block.type === 'break') {
        untranslated++;
        continue;
      }
      out[item.blockIndex] = { ...block, runs: markupToRuns(text) };
    }
    chat.onProgress?.(i + 1, chunks.length);
  }
  return { blocks: out, untranslated };
}
