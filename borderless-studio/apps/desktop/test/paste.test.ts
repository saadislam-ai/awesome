/** Plain text pasted into the editor: lines wrapped at the width of a page become one paragraph again. */
import { describe, expect, it } from 'vitest';
import { parseMarkdown } from '@borderless/core';
import { manuscriptFromPlain } from '../src/editor/paste';

const paragraphs = (md: string) => parseMarkdown(md).blocks.filter((b: { t: string }) => b.t === 'p').length;

// Copied from a PDF reader or a plain-text email: Windows line ends, each paragraph broken at about 70 characters.
const fromPdf = [
  'The rain had not stopped for three days, and the river was rising',
  'faster than anyone in the village could remember. Old Tom stood on',
  'the bridge and watched the brown water carry branches past.',
  '',
  'Mara found him there at dusk, still watching, his coat soaked through',
  'and his hands deep in his pockets, and she said nothing for a while.',
].join('\r\n');

describe('pasting plain text', () => {
  it('joins the lines of each wrapped paragraph, as Import does', () => {
    const text = manuscriptFromPlain(fromPdf);
    expect(paragraphs(text)).toBe(2);
    expect(text).toContain('rising faster than anyone');
    expect(text).not.toContain('\r');
  });

  it('ends a paragraph at its short last line when no blank line follows, as Import does', () => {
    // Two paragraphs copied from a PDF reader: wrapped at about 70 characters, Windows line ends, no blank line between them.
    const noBlank = [
      'The rain had not stopped for three days, and the river was rising',
      'faster than anyone in the village could remember. Old Tom stood on',
      'the bridge and watched the brown water carry branches past.',
      'Mara found him there at dusk, still watching, his coat soaked through',
      'and his hands deep in his pockets, and she said nothing for a while.',
    ].join('\r\n');
    const text = manuscriptFromPlain(noBlank);
    expect(paragraphs(text)).toBe(2);
    expect(text.split('\n')).toEqual([
      'The rain had not stopped for three days, and the river was rising faster than anyone in the village could remember. Old Tom stood on the bridge and watched the brown water carry branches past.',
      'Mara found him there at dusk, still watching, his coat soaked through and his hands deep in his pockets, and she said nothing for a while.',
    ]);
  });

  it('keeps short lines such as an address or verse', () => {
    const address = 'Mrs Ada Brown\n14 Harbour Street\nPort Fairy VIC 3284';
    expect(manuscriptFromPlain(address)).toBe(address);
  });

  it('keeps paragraphs that are one long line each', () => {
    const own = 'One whole paragraph written as a single long line, the way the editor keeps every paragraph of the book, and much longer than any wrapped line would be in a PDF or an email.\nThe next paragraph.';
    expect(manuscriptFromPlain(own)).toBe(own);
  });

  it('pastes text copied in the editor itself exactly as it was', () => {
    const lines = 'The rain had not stopped for three days, and the river was rising\nfaster than anyone in the village could remember.';
    expect(manuscriptFromPlain(lines, true)).toBe(lines);
  });
});
