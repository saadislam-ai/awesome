/**
 * Imported text follows the app's rule that every line of prose is a
 * paragraph: hard-wrapped Markdown and text files are joined into real
 * paragraphs, deliberate line breaks and verse keep their lines, a chapter is
 * cut into scenes only where it has scene breaks, and the style report counts
 * paragraphs by the same rule.
 */
import { describe, expect, it } from 'vitest';
import { analyseStyle, countParagraphs, importMarkdown, importPlainText, splitScenes, tidyMarkdown, unwrapMarkdown } from '../src/index';
import { parseMarkdown } from '../src/markdown/parse';

/** Wrap prose at a width, the way an e-mail program or a text editor does. */
function wrap(text: string, width = 72): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

const ONE = 'The rain came in over the river mouth, quiet and unfinished, though nobody had asked for it. Farid kept walking down the long white road towards the ferry, counting the posts as he went, and wondering whether his sister would be there to meet him or whether he would wait again.';
const TWO = 'At the landing the ferryman was mending a net with a wooden needle, and he did not look up when Farid called out to him. The water was brown and slow, and somewhere upstream a dog was barking at the boats that went by without stopping.';
const THREE = 'Nobody spoke for a long time. When the ferry finally pulled away from the bank, the light was already going, and the far shore was no more than a line of dark trees against a grey sky that seemed to have no end to it at all.';

const paragraphs = (md: string): string[] =>
  parseMarkdown(md).blocks.filter((b) => b.t === 'p').map((b) => (b as { c: { t: string; v?: string }[] }).c.map((i) => (i.t === 'text' ? i.v : i.t === 'br' ? '\n' : '')).join(''));

describe('hard-wrapped Markdown', () => {
  const wrapped = ['# The Ferry', '', ...wrap(ONE), '', ...wrap(TWO), '', '***', '', ...wrap(THREE), ''].join('\n');

  it('joins each paragraph of a file wrapped at 72 columns into one line', () => {
    expect(wrap(ONE).length).toBeGreaterThan(2);
    const book = importMarkdown(wrapped, 'ferry.md');
    expect(book.items).toHaveLength(1);
    expect(book.items[0].text).toBe(`${ONE}\n\n${TWO}\n\n***\n\n${THREE}\n`);
    expect(paragraphs(book.items[0].text)).toEqual([ONE, TWO, THREE]);
  });

  it('keeps a deliberate line break (two spaces or a backslash) as a backslash break', () => {
    const letter = ['# Letter', '', ...wrap(ONE), '', 'Yours faithfully,  ', 'Farid', '', 'With love,\\', 'Amina', ''].join('\n');
    const text = importMarkdown(letter, 'letter.md').items[0].text;
    expect(text).toBe(`${ONE}\n\nYours faithfully,\\\nFarid\n\nWith love,\\\nAmina\n`);
    expect(paragraphs(text).slice(1)).toEqual(['Yours faithfully,\nFarid', 'With love,\nAmina']);
  });

  it('keeps the lines of verse and typed passages, code, lists and tables', () => {
    const md = [
      ...wrap(ONE), '', ':::verse', 'The tide goes out across the mud,', 'the gulls come down, the light is gone;', 'and every boat that leaves the bank', 'goes on, goes on, goes on.', ':::', '',
      ':::typed', 'TELEGRAM. ARRIVE TUESDAY STOP', 'MEET THE FERRY STOP', ':::', '',
      '```', 'line one of some code that is long enough to look like wrapped prose', 'line two', '```', '',
      '| Port | Day |', '|---|---|', '| Khulna | Tuesday |', '',
      ...wrap(TWO), '',
    ].join('\n');
    const out = unwrapMarkdown(md);
    expect(out).toContain(':::verse\nThe tide goes out across the mud,\nthe gulls come down, the light is gone;\nand every boat that leaves the bank\ngoes on, goes on, goes on.\n:::');
    expect(out).toContain(':::typed\nTELEGRAM. ARRIVE TUESDAY STOP\nMEET THE FERRY STOP\n:::');
    expect(out).toContain('```\nline one of some code that is long enough to look like wrapped prose\nline two\n```');
    expect(out).toContain('| Port | Day |\n|---|---|\n| Khulna | Tuesday |');
    expect(out.startsWith(`${ONE}\n\n`)).toBe(true);
    expect(out.endsWith(`\n${TWO}\n`)).toBe(true);
  });

  it('joins a wrapped list item, quote or note, but not a heading and the next line', () => {
    // Continuation lines are indented or quoted within the same 72 columns.
    const md = [...wrap(ONE), '', ...wrap(`- ${TWO}`), '', ...wrap(THREE, 70).map((l) => `> ${l}`), '', `## A heading`, ...wrap(TWO), '', ...wrap(`[^1]: ${THREE}`, 68).map((l, i) => (i === 0 ? l : `    ${l}`)), ''].join('\n');
    const out = unwrapMarkdown(md).split('\n');
    expect(out).toContain(`- ${TWO}`);
    expect(out).toContain(`> ${THREE}`);
    expect(out).toContain('## A heading');
    expect(out).toContain(TWO);
    expect(out).toContain(`[^1]: ${THREE}`);
  });

  it('leaves a file alone that already has one paragraph per line', () => {
    const app = `${ONE}\n${TWO}\nShort line.\nAnother short line.\n\n${THREE}\n`;
    expect(unwrapMarkdown(app)).toBe(app);
    const list = 'Milk\nEggs\nBread and butter\nTea\n';
    expect(unwrapMarkdown(list)).toBe(list);
  });

  it('does not take a year at the start of a wrapped line for a numbered list', () => {
    const lines = wrap(`${ONE} It was the spring of the year when everything changed for good, in`);
    const md = [...lines, '1971. After that nobody spoke of it again in the house by the river at all.', '', ...wrap(TWO), ''].join('\n');
    const out = unwrapMarkdown(md);
    expect(out.split('\n')[0]).toMatch(/in 1971\. After that/);
  });
});

describe('two-space line breaks', () => {
  it('tidyMarkdown keeps a break typed as two spaces, written as a backslash', () => {
    expect(tidyMarkdown('Yours faithfully,  \nFarid\n')).toBe('Yours faithfully,\\\nFarid\n');
    expect(tidyMarkdown('> one  \n> two\n')).toBe('> one\\\n> two\n');
  });

  it('only where the paragraph goes on, and never in code', () => {
    expect(tidyMarkdown('End of a paragraph.  \n\nNext.\n')).toBe('End of a paragraph.\n\nNext.\n');
    expect(tidyMarkdown('Before a heading  \n# Heading\n')).toBe('Before a heading\n# Heading\n');
    expect(tidyMarkdown('```\ncode  \nmore\n```\n')).toBe('```\ncode\nmore\n```\n');
    expect(tidyMarkdown('Already a break\\  \nnext\n')).toBe('Already a break\\\nnext\n');
  });
});

describe('hard-wrapped plain text', () => {
  it('joins wrapped paragraphs and keeps verse, an address and headings on their own lines', () => {
    const txt = [
      'Chapter One', '', ...wrap(ONE), '', 'The tide goes out across the mud,', 'the gulls come down, the light is gone;', 'and every boat that leaves the bank', 'goes on.', '',
      '* * *', '', ...wrap(TWO), '', '12 Ferry Road', 'Khulna', '', 'Chapter Two', ...wrap(THREE), '',
    ].join('\n');
    const book = importPlainText(txt, 'draft.txt');
    expect(book.items.map((i) => i.title)).toEqual(['Chapter One', 'Chapter Two']);
    expect(book.items[0].text).toBe(`${ONE}\n\nThe tide goes out across the mud,\\\nthe gulls come down, the light is gone;\\\nand every boat that leaves the bank\\\ngoes on.\n\n***\n\n${TWO}\n\n12 Ferry Road\\\nKhulna\n`);
    expect(book.items[1].text).toBe(`${THREE}\n`);
  });

  it('finds the paragraphs of a wrapped file with no blank lines by their short last lines and indents', () => {
    const txt = [...wrap(ONE).map((l, i) => (i === 0 ? `    ${l}` : l)), ...wrap(TWO).map((l, i) => (i === 0 ? `    ${l}` : l)), ...wrap(THREE).map((l, i) => (i === 0 ? `    ${l}` : l))].join('\n');
    const book = importPlainText(txt, 'nolines.txt');
    expect(book.items[0].text).toBe(`${ONE}\n\n${TWO}\n\n${THREE}\n`);
  });

  it('keeps every line of a text file that was not wrapped', () => {
    const book = importPlainText(`${ONE}\n${TWO}\nShort.\n`, 'plain.txt');
    expect(book.items[0].text).toBe(`${ONE}\n\n${TWO}\n\nShort.\n`);
  });
});

describe('scenes of an imported chapter', () => {
  it('gives one piece, unchanged, for a chapter without scene breaks', () => {
    const text = `${ONE}\n\n---\n\n${TWO}\n`.replace('\n\n---\n\n', '\n\n');
    expect(splitScenes(text)).toEqual([text]);
    // A line of dashes straight under text is a heading underline, not a scene break.
    expect(splitScenes('Heading\n---\n\nText.\n')).toEqual(['Heading\n---\n\nText.\n']);
  });

  it('cuts at scene breaks, keeping each note with the scene that refers to it', () => {
    const text = `${ONE}[^a]\n\n* * *\n\n${TWO}[^b]\n\n---\n\n${THREE}\n\n[^a]: The first note.\n[^b]: The second note,\n    which goes on.\n`;
    expect(splitScenes(text)).toEqual([`${ONE}[^a]\n\n[^a]: The first note.\n`, `${TWO}[^b]\n\n[^b]: The second note,\n    which goes on.\n`, `${THREE}\n`]);
  });

  it('does not cut inside code, a call-out box or verse, and drops a break at the very start', () => {
    const text = `***\n\n${ONE}\n\n:::verse\nOne\n\n***\n\nTwo\n:::\n\n\`\`\`\n***\n\`\`\`\n`;
    expect(splitScenes(text)).toEqual([`${ONE}\n\n:::verse\nOne\n\n***\n\nTwo\n:::\n\n\`\`\`\n***\n\`\`\`\n`]);
  });
});

describe('paragraph count in the style report', () => {
  it('counts every line of prose as a paragraph, as the book prints it', () => {
    expect(countParagraphs(`${ONE}\n${TWO}\n\n${THREE}\n`)).toBe(3);
    expect(analyseStyle(`${ONE}\n${TWO}\n${THREE}\n`).paragraphs).toBe(3);
  });

  it('counts a line break, a stanza and a typed passage as one paragraph, and leaves out headings, tables, code and notes', () => {
    const md = ['# Heading', '', 'Yours faithfully,\\', 'Farid', 'With love,  ', 'Amina', '', ':::verse', 'one', 'two', '', 'three', ':::', '', '| a | b |', '|---|---|', '| c | d |', '', '```', 'code', '```', '', 'Text.[^1]', '', '[^1]: A note', '    that goes on.', ''].join('\n');
    // "Yours faithfully, Farid", "With love, Amina", two stanzas, "Text."
    expect(countParagraphs(md)).toBe(5);
  });

  it('counts a line without a full stop as a sentence', () => {
    const r = analyseStyle('A line with no stop\nAnother sentence here.\n');
    expect(r.sentences).toBe(2);
  });
});
