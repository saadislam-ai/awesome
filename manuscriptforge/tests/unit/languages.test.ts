import { describe, expect, it } from 'vitest';
import { languageSupport, parameterSize } from '../../src/core/ai/languages';
import type { AiProvider, ChatRequest } from '../../src/core/ai/provider';
import { computeStats } from '../../src/core/analysis/stats';
import { chunkChapter } from '../../src/core/edit/chunk';
import { buildDevelopMessages } from '../../src/core/edit/develop';
import { buildEditMessages, passageLanguage } from '../../src/core/edit/prompt';
import { buildTranslateMessages, translateChapter } from '../../src/core/edit/translate';
import { blockText, type Block } from '../../src/core/model/blocks';
import { detectPassageLanguage } from '../../src/core/text/language';

const p = (text: string): Block => ({ type: 'paragraph', runs: [{ text }] });

const ENGLISH = [
  'The keeper climbed the stairs every evening before the light failed, counting the steps as her father had done before her, and his father before him.',
  'She trimmed the wick, wiped the salt from the glass, and looked out across the water toward the rocks where the old ship had gone down in the winter of the great storm.',
  'Nobody in the village spoke of that night any more, but she remembered the bells, and the lanterns moving on the beach, and the long silence afterwards.',
];
const GERMAN = [
  'Die Wärterin stieg jeden Abend die Treppe hinauf, bevor das Licht schwand, und zählte die Stufen, wie es ihr Vater vor ihr getan hatte und dessen Vater vor ihm.',
  'Sie schnitt den Docht, wischte das Salz von der Scheibe und blickte über das Wasser zu den Felsen, an denen das alte Schiff im Winter des großen Sturms untergegangen war.',
  'Niemand im Dorf sprach mehr von jener Nacht, aber sie erinnerte sich an die Glocken, an die Laternen am Strand und an die lange Stille danach.',
];
const SPANISH = [
  'La guardiana subía la escalera cada tarde antes de que se apagara la luz, contando los peldaños como lo había hecho su padre antes que ella, y el padre de su padre.',
  'Recortaba la mecha, limpiaba la sal del cristal y miraba por encima del agua hacia las rocas donde el viejo barco se había hundido en el invierno de la gran tormenta.',
  'Nadie en el pueblo hablaba ya de aquella noche, pero ella recordaba las campanas, los faroles moviéndose en la playa y el largo silencio que vino después.',
];

describe('what a model can be expected to do in a language', () => {
  it('reads the size of a model from its name', () => {
    expect(parameterSize('Qwen2.5 3B Instruct')).toBe(3);
    expect(parameterSize('gemma-3-27b-it-Q4_K_M')).toBe(27);
    expect(parameterSize('Qwen2.5 0.5B')).toBe(0.5);
    expect(parameterSize('claude-opus-5-5')).toBeNull();
    expect(parameterSize('mistral-nemo')).toBeNull();
  });

  it('never warns about English, or when the language is not known', () => {
    for (const name of ['Qwen2.5 3B', 'Phi-4 mini', 'some-unknown-model']) {
      expect(languageSupport({ name, kind: 'local' }, 'en')).toEqual({ level: 'good', message: '' });
      expect(languageSupport({ name, kind: 'local' }, 'und').message).toBe('');
    }
  });

  it('warns when the model is weak in the language of the book, and says what to use instead', () => {
    const small = languageSupport({ name: 'Qwen2.5 3B Instruct', kind: 'local' }, 'pl');
    expect(small.level).toBe('weak');
    expect(small.message).toContain('weak in Polish');
    expect(small.message).toContain('small model (3B)');
    expect(small.message).toContain('Gemma 3');
    expect(small.message).toContain('estimate');
    // A large model of the same family is a step better. A family made for many languages is better still.
    expect(languageSupport({ name: 'Qwen2.5 32B Instruct', kind: 'local' }, 'pl').level).toBe('fair');
    expect(languageSupport({ name: 'Gemma 3 27B', kind: 'local' }, 'pl')).toEqual({ level: 'good', message: '' });
    expect(languageSupport({ name: 'Gemma 3 4B', kind: 'local' }, 'pl').level).toBe('fair');
    expect(languageSupport({ name: 'Mistral Nemo 12B', kind: 'local' }, 'fr').level).toBe('good');
    expect(languageSupport({ name: 'Llama 3.3 70B', kind: 'local' }, 'sw').level).toBe('weak');
    expect(languageSupport({ name: 'Phi-4 14B', kind: 'local' }, 'de').level).toBe('fair');
  });

  it('is honest about models it knows nothing about, and trusts cloud models in the common languages', () => {
    const unknown = languageSupport({ name: 'my-finetune', kind: 'custom' }, 'de');
    expect(unknown.level).toBe('unknown');
    expect(unknown.message).toContain('Try a chapter first');
    expect(languageSupport({ name: 'claude-opus-5-5', kind: 'cloud' }, 'pl')).toEqual({ level: 'good', message: '' });
    expect(languageSupport({ name: 'claude-opus-5-5', kind: 'cloud' }, 'sw').level).toBe('fair');
  });
});

describe('the language of a passage', () => {
  it('is only named when there is enough text to tell', () => {
    expect(detectPassageLanguage(GERMAN.join(' '))).toBe('de');
    expect(detectPassageLanguage(SPANISH.join(' '))).toBe('es');
    expect(detectPassageLanguage(ENGLISH.join(' '))).toBe('en');
    expect(detectPassageLanguage('Guten Morgen, sagte sie.')).toBe('und');
    expect(detectPassageLanguage('')).toBe('und');
  });

  it('a passage in another language than the book is edited in its own language', () => {
    const [german] = chunkChapter(GERMAN.map(p), { level: 'line', maxWords: 400 });
    expect(passageLanguage(german, 'en')).toEqual({ code: 'de', differs: true });
    const options = { level: 'line', strength: 'medium', bookType: 'fiction', language: 'en' } as const;
    const system = buildEditMessages(german, options)[0].content;
    expect(system).toContain('This passage is written in German, although most of the book is in English.');
    expect(system).toContain('Keep it in German and follow German spelling and punctuation conventions. Do not translate.');
    expect(buildDevelopMessages(german, { ...options, level: 'developmental' }, ['Tighten the opening.'])[0].content).toContain('German');

    const [english] = chunkChapter(ENGLISH.map(p), { level: 'line', maxWords: 400 });
    expect(passageLanguage(english, 'en')).toEqual({ code: 'en', differs: false });
    expect(buildEditMessages(english, options)[0].content).toContain('The text is written in English. Keep it in English');
    // A line or two of another language inside an English passage does not change the language of the edit.
    const [mixed] = chunkChapter([...ENGLISH, 'Guten Morgen, sagte sie.'].map(p), { level: 'line', maxWords: 400 });
    expect(passageLanguage(mixed, 'en')).toEqual({ code: 'en', differs: false });
    // A short passage keeps the language of the book, whatever that is.
    const [short] = chunkChapter([p('Sie ging hinaus.')], { level: 'line', maxWords: 400 });
    expect(passageLanguage(short, 'de')).toEqual({ code: 'de', differs: false });
  });

  it('the quick check reports the languages of a book that has more than one', () => {
    const chapter = (id: string, title: string, lines: string[]) => ({ id, title, blocks: [...lines, ...lines, ...lines].map(p) });
    const mixed = computeStats({ bookType: 'fiction', language: 'en', chapters: [chapter('a', 'One', ENGLISH), chapter('b', 'Two', ENGLISH), chapter('c', 'Brief aus Wien', GERMAN)] });
    expect(mixed.languages?.map((l) => l.code)).toEqual(['en', 'de']);
    expect(mixed.languages?.[1].chapters).toEqual(['Brief aus Wien']);
    expect(mixed.languages![0].share).toBeGreaterThan(0.6);
    expect(mixed.languages![0].share + mixed.languages![1].share).toBeCloseTo(1, 5);
    const plain = computeStats({ bookType: 'fiction', language: 'en', chapters: [chapter('a', 'One', ENGLISH), chapter('b', 'Two', ENGLISH)] });
    expect(plain.languages).toBeUndefined();
  });
});

describe('the translation helper', () => {
  const blocks: Block[] = [{ type: 'heading', level: 2, runs: [{ text: 'The Keeper' }] }, ...ENGLISH.map(p), { type: 'break' }, p('Mara said nothing.')];

  /** Translates by tagging each paragraph, and can be told to lose one. */
  function translator(drop: number | null = null): AiProvider & { requests: ChatRequest[] } {
    const requests: ChatRequest[] = [];
    return {
      kind: 'custom', label: 'translator', requests,
      async chat(request) {
        requests.push(request);
        const user = request.messages[1].content;
        return { text: [...user.matchAll(/<p id="(\d+)">([\s\S]*?)<\/p>/g)].filter(([, id]) => Number(id) !== drop).map(([, id, t]) => `<p id="${id}">[de] ${t}</p>`).join('\n') };
      },
    };
  }

  it('tells the model what to translate into, which names to leave alone and which terms to keep the same', () => {
    const [chunk] = chunkChapter(blocks, { level: 'proofread', maxWords: 380 });
    const system = buildTranslateMessages(chunk, { from: 'en', to: 'de', bookType: 'nonfiction', names: ['Mara Ellison', 'Marrow Point'], terms: [{ term: 'the Long Dark', meaning: 'the eleven years without light' }] })[0].content;
    expect(system).toContain('Translate from English into German.');
    expect(system).toContain('Do not translate or respell these names: Mara Ellison, Marrow Point.');
    expect(system).toContain('the Long Dark (the eleven years without light)');
    expect(system).toContain('Keep every figure, date, name and quotation exactly.');
    expect(buildTranslateMessages(chunk, { from: 'und', to: 'fr', bookType: 'children' })[0].content).toContain('from its original language into French');
  });

  it('translates a chapter paragraph by paragraph and keeps its shape', async () => {
    const model = translator();
    const progress: number[] = [];
    const out = await translateChapter(model, blocks, { from: 'en', to: 'de', bookType: 'fiction' }, { onProgress: (done) => progress.push(done) });
    expect(out.untranslated).toBe(0);
    expect(out.blocks.map((b) => b.type)).toEqual(blocks.map((b) => b.type));
    expect(blockText(out.blocks[0])).toBe('[de] The Keeper');
    expect(blockText(out.blocks[5])).toBe('[de] Mara said nothing.');
    expect(progress.at(-1)).toBe(progress.length);
    // The chapter that was passed in is not changed.
    expect(blockText(blocks[1])).toBe(ENGLISH[0]);
  });

  it('a paragraph the model loses stays in the original and is counted, after one more try', async () => {
    const model = translator(2);
    const out = await translateChapter(model, blocks, { from: 'en', to: 'de', bookType: 'fiction' });
    expect(out.untranslated).toBe(1);
    expect(out.blocks.filter((b) => b.type !== 'break').filter((b) => !blockText(b).startsWith('[de]'))).toHaveLength(1);
    expect(model.requests.length).toBe(2);
    await expect(translateChapter({ kind: 'custom', label: 'mute', chat: async () => ({ text: 'I cannot do that.' }) }, blocks, { from: 'en', to: 'de', bookType: 'fiction' })).rejects.toThrow('did not return a translation');
  });
});
