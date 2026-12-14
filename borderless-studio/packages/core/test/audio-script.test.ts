/**
 * The script for the narrator: a note keeps a numbered mark where it stood,
 * a table is written out row by row, and a picture's description is not
 * followed by two full stops.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AudiobookSpecSchema, BinderSchema, BookSchema, assembleBook, audioPlan, defaultAudioOptions } from '../src/index';

const spec = AudiobookSpecSchema.parse(JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'specs', 'audiobook.json'), 'utf8')));
const book = BookSchema.parse({
  id: 'bk_audio', title: 'The Lamp', contributors: [{ name: 'A. Writer', role: 'author' }], language: 'en-AU',
  formats: [{ id: 'ebook', type: 'ebook', label: 'Ebook', platforms: ['kdp'] }],
});
const binder = BinderSchema.parse({
  roots: [
    { id: 'front', type: 'group', role: 'front', title: 'Front matter', children: [] },
    { id: 'body', type: 'group', role: 'body', title: 'Body', children: [{ id: 'c1', type: 'chapter', title: 'The Lamp', file: 'manuscript/c1.md' }] },
    { id: 'back', type: 'group', role: 'back', title: 'Back matter', children: [] },
  ],
});
const text = [
  'She kept a note of the lamp oil in the margin of the log.[^oil] Every winter the numbers were the same.[^same]',
  '',
  '::image[The horizon at dusk]{src="images/dusk.png" alt="A flat sea under a pale sky."}',
  '',
  '| Month | Day | Cargo |',
  '|---|---|---|',
  '| March | 4 | Oil and flour |',
  '| June | 11 | Mail and seed. |',
  '',
  '[^oil]: Two gallons a week.',
  '[^same]: Within a gallon.',
].join('\n');

describe('the audiobook script', () => {
  const plan = audioPlan(assembleBook(book, binder, new Map([['c1', text]]), { formatId: 'ebook' }), { entries: [] } as never, spec, defaultAudioOptions());
  const chapter = plan.files.find((f) => f.kind === 'section')!;

  it('keeps a numbered mark where each note stood, numbered like the notes at the end', () => {
    expect(chapter.script).toContain('in the margin of the log. [note 1] Every winter the numbers were the same. [note 2]');
    expect(chapter.script).toMatch(/1\. Two gallons a week\.\n\n2\. Within a gallon\./);
    expect(chapter.decisions.join(' ')).toMatch(/2 notes in the text: decide whether they are read where the "\[note 1\]" marks stand/);
  });

  it('writes a table out row by row with the names of its columns', () => {
    expect(chapter.script).toContain('[Table]\nMonth: March. Day: 4. Cargo: Oil and flour.\nMonth: June. Day: 11. Cargo: Mail and seed.');
    expect(chapter.decisions.join(' ')).toMatch(/A table: decide how it is read aloud/);
  });

  it('puts one full stop after a picture description that has one', () => {
    expect(chapter.script).toContain('[Picture: A flat sea under a pale sky. Caption: The horizon at dusk]');
  });

  it('does not count the marks for the narrator as spoken words', () => {
    const spoken = chapter.script.split('[Notes of this section')[0].replace(/\[note \d\]|\[Table\]/g, '');
    expect(chapter.words).toBe(spoken.split(/\s+/).filter(Boolean).length);
  });
});
