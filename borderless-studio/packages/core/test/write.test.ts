/** Writing: one line is one paragraph, and text pasted from Word or a web page. */
import { describe, expect, it } from 'vitest';
import { parseMarkdown } from '../src/markdown/parse';
import { blocksText, type Inline } from '../src/markdown/ir';
import { pastedHtmlToManuscript, pastedTextToManuscript, type PasteNode } from '../src/markdown/paste';
import { pictureLine, pictureSharpness, readPictureLine } from '../src/project/pictures';
import { assembleBook } from '../src/build/assemble';
import { BinderSchema, BookSchema } from '../src/model/book';
import { typographyEdits } from '../src/editor/cleaner';
import { onlySceneOf, placeInBook } from '../src/project/place';

describe('paragraphs as people type them', () => {
  it('starts a new paragraph at every line end, as Enter does in Word', () => {
    const { blocks } = parseMarkdown('The ferry left her on the jetty.\nNobody came down to meet her.\nShe had been told.');
    expect(blocks.map((b) => b.t)).toEqual(['p', 'p', 'p']);
    expect(blocksText(blocks)).toBe('The ferry left her on the jetty.\nNobody came down to meet her.\nShe had been told.');
    expect(blocks.map((b) => (b.t === 'p' ? b.line : 0))).toEqual([1, 2, 3]);
  });

  it('reads a blank line between paragraphs exactly as before', () => {
    const typed = parseMarkdown('One.\nTwo.').blocks;
    const spaced = parseMarkdown('One.\n\nTwo.').blocks;
    expect(typed.map((b) => b.t)).toEqual(spaced.map((b) => b.t));
    expect(blocksText(typed)).toBe(blocksText(spaced));
  });

  it('pairs italic and bold marks only on their own line, and names each line with a mark left open', () => {
    // Changed on purpose: marks used to pair across a line end, so one star left open on a line ("*very slowly *and")
    // turned the following paragraphs into italics. Every line is a paragraph, and a paragraph's marks are its own.
    const { blocks, warnings } = parseMarkdown('Two *line\nthree* end and **bold\nstill**.');
    expect(blocks).toEqual([
      { t: 'p', c: [{ t: 'text', v: 'Two *line' }], line: 1 },
      { t: 'p', c: [{ t: 'text', v: 'three* end and **bold' }], line: 2 },
      { t: 'p', c: [{ t: 'text', v: 'still**.' }], line: 3 },
    ]);
    expect(warnings.map((w) => w.line)).toEqual([1, 2]);
    expect(warnings[0].message).toMatch(/^An italic or bold mark \(\* or _\) on this line has no partner on the same line/);
  });

  it('never lets a star left open run on into the next paragraphs', () => {
    const src = [
      'Again: the keeper said *very slowly *and went up.',
      'Next: **Stop.** He stopped.****',
      'Five: *word* after.',
      'Last line[^1] with *italics*.',
      '',
      '[^1]: A note.',
    ].join('\n');
    const { blocks, warnings } = parseMarkdown(src);
    const show = (c: Inline[]): string => c.map((n) => n.t === 'text' ? n.v : n.t === 'em' ? `<i>${show(n.c)}</i>` : n.t === 'strong' ? `<b>${show(n.c)}</b>` : n.t === 'fn' ? '[note]' : '').join('');
    expect(blocks.map((b) => (b.t === 'p' ? show(b.c) : b.t))).toEqual([
      'Again: the keeper said *very slowly *and went up.',
      'Next: <b>Stop.</b> He stopped.****',
      'Five: <i>word</i> after.',
      'Last line[note] with <i>italics</i>.',
    ]);
    expect(blocks.map((b) => (b.t === 'p' ? b.line : 0))).toEqual([1, 2, 3, 4]);
    expect(warnings.map((w) => w.line)).toEqual([1]);
  });

  it('keeps italics across a line break inside a paragraph, and a line that looks like a list as text', () => {
    expect(parseMarkdown('*Dear Sir,\\\nYours faithfully*').blocks).toEqual([
      { t: 'p', c: [{ t: 'em', c: [{ t: 'text', v: 'Dear Sir,' }, { t: 'br' }, { t: 'text', v: 'Yours faithfully' }] }], line: 1 },
    ]);
    const { blocks } = parseMarkdown('He wrote *so\n1986. The year* began.');
    expect(blocksText(blocks)).toBe('He wrote *so\n1986. The year* began.');
  });

  it('reads a page break or a picture on the line straight after a paragraph', () => {
    const { blocks } = parseMarkdown('End of the part.\n::pagebreak\nNext page.');
    expect(blocks.map((b) => b.t)).toEqual(['p', 'pagebreak', 'p']);
  });

  it('makes a line break inside the paragraph from a backslash (Shift+Enter) or two spaces', () => {
    for (const src of ['14 Harbour Street\\\nSydney', '14 Harbour Street  \nSydney']) {
      const { blocks } = parseMarkdown(src);
      expect(blocks).toEqual([{ t: 'p', c: [{ t: 'text', v: '14 Harbour Street' }, { t: 'br' }, { t: 'text', v: 'Sydney' }], line: 1 }]);
    }
  });

  it('leaves verse and typed passages line by line, as before', () => {
    const verse = parseMarkdown(':::verse\nRoses\nViolets\n\nSecond stanza\n:::').blocks[0];
    expect(verse).toMatchObject({ t: 'verse', stanzas: [[[{ t: 'text', v: 'Roses' }], [{ t: 'text', v: 'Violets' }]], [[{ t: 'text', v: 'Second stanza' }]]] });
    const typed = parseMarkdown(':::typed\nDear Sir,\nYours faithfully\n:::').blocks[0];
    expect(typed).toEqual({ t: 'typed', line: 1, c: [{ t: 'p', line: 2, c: [{ t: 'text', v: 'Dear Sir,' }, { t: 'br' }, { t: 'text', v: 'Yours faithfully' }] }] });
  });

  it('splits lines in quotations, lists and notes too, and keeps a picture on its own line a picture', () => {
    expect(parseMarkdown('> One.\n> Two.').blocks).toMatchObject([{ t: 'quote', c: [{ t: 'p' }, { t: 'p' }] }]);
    const note = parseMarkdown('Text.[^1]\n\n[^1]: First.\n    Second.').blocks[0];
    expect(note.t === 'p' && note.c[1].t === 'fn' ? note.c[1].c.length : 0).toBe(2);
    const fig = parseMarkdown('![A map of the river](images/map.png)\nThe river in 1931.').blocks;
    expect(fig.map((b) => b.t)).toEqual(['figure', 'p']);
  });

  it('never makes an empty paragraph from spaces at a line end', () => {
    const { blocks } = parseMarkdown('One.   \n   \nTwo.');
    expect(blocksText(blocks)).toBe('One.\nTwo.');
    expect(blocks.every((b) => b.t === 'p' && b.c.length > 0)).toBe(true);
  });
});

const el = (tag: string, children: (PasteNode | string)[] = [], style?: string): PasteNode => ({
  tag,
  style,
  children: children.map((c) => (typeof c === 'string' ? { tag: '#text', text: c } : c)),
});

describe('pasting from Word or a web page', () => {
  it('keeps paragraphs, italics and bold, one paragraph on each line', () => {
    const page = el('body', [
      el('p', ['First pasted paragraph, with ', el('em', ['a word in italics']), ' in it.']),
      '\n  ',
      el('p', ['Second, with ', el('strong', ['bold']), ' and ', el('b', [el('i', ['both'])]), '.']),
      el('h2', ['A heading becomes a paragraph']),
    ]);
    expect(pastedHtmlToManuscript(page)).toBe(
      'First pasted paragraph, with *a word in italics* in it.\nSecond, with **bold** and ***both***.\nA heading becomes a paragraph',
    );
  });

  it('reads italics and bold from Word and Google Docs styles, and drops the rest', () => {
    const word = el('body', [
      el('p', [el('span', ['Plain '], 'font-family:Garamond;color:red'), el('span', ['slanted'], 'font-style:italic'), el('o:p', [])]),
      // Google Docs wraps everything in a <b> that is not bold.
      el('b', [el('p', [el('span', ['heavy'], 'font-weight:700'), el('span', [' light'], 'font-weight:400')])], 'font-weight:normal'),
      el('p', [el('img', []), el('script', ['alert(1)'])]),
    ]);
    expect(pastedHtmlToManuscript(word)).toBe('Plain *slanted*\n**heavy** light');
  });

  it('keeps spaces outside the marks so the italics still work', () => {
    expect(pastedHtmlToManuscript(el('p', ['A', el('i', [' word ']), 'here']))).toBe('A *word* here');
  });

  it('turns one line break into a break inside the paragraph, and two into a new paragraph', () => {
    const html = el('div', ['14 Harbour Street', el('br'), 'Sydney', el('br'), el('br'), 'Next paragraph']);
    const md = pastedHtmlToManuscript(html);
    expect(md).toBe('14 Harbour Street\\\nSydney\nNext paragraph');
    expect(parseMarkdown(md).blocks).toEqual([
      { t: 'p', c: [{ t: 'text', v: '14 Harbour Street' }, { t: 'br' }, { t: 'text', v: 'Sydney' }], line: 1 },
      { t: 'p', c: [{ t: 'text', v: 'Next paragraph' }], line: 2 },
    ]);
  });

  it('writes marks that would change the text so that they print as typed', () => {
    const md = pastedHtmlToManuscript(el('div', [el('p', ['# not a heading']), el('p', ['- not a list']), el('p', ['2 * 3 = 6, see [^1] and <b>'])]));
    expect(md).toBe('\\# not a heading\n\\- not a list\n2 \\* 3 = 6, see \\[^1] and \\<b>');
    expect(blocksText(parseMarkdown(md).blocks)).toBe('# not a heading\n- not a list\n2 * 3 = 6, see [^1] and <b>');
  });

  it('gives nothing for a paste with no text, and leaves plain text alone', () => {
    expect(pastedHtmlToManuscript(el('div', [el('img')]))).toBe('');
    expect(pastedTextToManuscript('One\r\nTwo')).toBe('One\nTwo');
  });
});

describe('pictures in the text', () => {
  it('writes a picture line that prints as a figure with its description, caption and width', () => {
    const line = pictureLine({ src: 'images/harbour.jpg', alt: 'The harbour at dawn, "calm" & grey', caption: 'The harbour [1931]', width: 'three-quarters' });
    expect(line).toBe('::image[The harbour \\[1931\\]]{src="images/harbour.jpg" alt="The harbour at dawn, &quot;calm&quot; &amp; grey" width="75%"}');
    const [fig] = parseMarkdown(`Before.\n${line}\nAfter.`).blocks.filter((b) => b.t === 'figure');
    expect(fig).toMatchObject({ t: 'figure', src: 'images/harbour.jpg', alt: 'The harbour at dawn, "calm" & grey', width: 0.75, caption: [{ t: 'text', v: 'The harbour [1931]' }] });
    expect(readPictureLine(line)).toEqual({ src: 'images/harbour.jpg', alt: 'The harbour at dawn, "calm" & grey', caption: 'The harbour [1931]', width: 'three-quarters' });
  });

  it('leaves out the width for a full width picture, and reads pictures written by hand', () => {
    expect(pictureLine({ src: 'images/a.png', alt: 'A', caption: '', width: 'full' })).toBe('::image[]{src="images/a.png" alt="A"}');
    expect(readPictureLine('::image[Map of the river]{src="images/map.png" width="50%"}')).toEqual({ src: 'images/map.png', alt: 'Map of the river', caption: 'Map of the river', width: 'half' });
    expect(readPictureLine('Just a sentence.')).toBeNull();
  });
});

describe('pages of the front and back matter', () => {
  const book = (formats = [{ id: 'ebook', type: 'ebook', label: 'Ebook', platforms: ['kdp'] }]) =>
    BookSchema.parse({ id: 'bk_t', title: 'The Crossing', contributors: [{ name: 'A. Writer', role: 'author' }], language: 'en-AU', formats });
  const binder = () =>
    BinderSchema.parse({
      roots: [
        {
          id: 'front', type: 'group', role: 'front', title: 'Front matter', children: [
            { id: 'tp', type: 'doc', kind: 'title-page', title: 'Title page', generated: true, file: 'front/title-page.md' },
            { id: 'ded', type: 'doc', kind: 'dedication', title: 'Dedication', file: 'front/dedication.md' },
          ],
        },
        { id: 'body', type: 'group', role: 'body', title: 'Manuscript', children: [{ id: 'c1', type: 'chapter', kind: 'chapter', title: 'The River', file: 'manuscript/c1.md' }] },
        {
          id: 'back', type: 'group', role: 'back', title: 'Back matter', children: [
            { id: 'ack', type: 'doc', kind: 'acknowledgements', title: 'Acknowledgements', file: 'back/ack.md' },
            { id: 'about', type: 'doc', kind: 'about-author', title: 'About the Author', file: 'back/about.md' },
          ],
        },
      ],
    });

  it('leaves out empty pages, and says so once as information', () => {
    const docs = new Map([['tp', ''], ['ded', 'For Mum.'], ['c1', 'The ferry left her on the jetty.'], ['ack', ''], ['about', '  \n']]);
    const a = assembleBook(book(), binder(), docs, { formatId: 'ebook' });
    expect(a.sections.map((s) => s.kind)).not.toContain('acknowledgements');
    expect(a.sections.map((s) => s.kind)).not.toContain('about-author');
    expect(a.sections.map((s) => s.kind)).toContain('dedication');
    const note = a.warnings.filter((w) => w.code === 'empty-pages');
    expect(note).toEqual([{ severity: 'info', code: 'empty-pages', message: 'Acknowledgements and About the Author are empty, so they were left out.' }]);
    expect(a.warnings.filter((w) => w.code === 'empty-section')).toEqual([]);
  });

  it('treats the old "For ..." starter of a dedication as nothing written', () => {
    for (const starter of ['For ...', 'For \u2026', '  For...  ']) {
      const a = assembleBook(book(), binder(), new Map([['ded', starter], ['c1', 'Text.'], ['ack', 'Thanks.'], ['about', 'Bio.']]), { formatId: 'ebook' });
      expect(a.sections.map((s) => s.kind)).not.toContain('dedication');
      expect(a.warnings.find((w) => w.code === 'empty-pages')?.message).toBe('Dedication is empty, so it was left out.');
    }
  });

  it('builds a page set to be built automatically from the details, even when it still has text written by hand', () => {
    const a = assembleBook(book(), binder(), new Map([['tp', 'My own title page'], ['ded', 'For Mum.'], ['c1', 'Text.'], ['ack', 'Thanks.'], ['about', 'Bio.']]), { formatId: 'ebook' });
    const page = a.sections.find((s) => s.kind === 'title-page');
    expect(page).toBeDefined();
    expect(JSON.stringify(page)).not.toContain('My own title page');
    expect(JSON.stringify(page)).toContain('The Crossing');
  });

  it('still warns about an empty chapter of the story', () => {
    const a = assembleBook(book(), binder(), new Map([['ded', 'For Mum.'], ['c1', ''], ['ack', 'Thanks.'], ['about', 'Bio.']]), { formatId: 'ebook' });
    expect(a.warnings.find((w) => w.code === 'empty-section')?.message).toMatch(/^"The River" has no text yet\./);
  });
});

describe('how sharply a picture prints', () => {
  it('names the width that prints sharply when full width does not', () => {
    const b = BookSchema.parse({
      id: 'bk_t', title: 'T', contributors: [{ name: 'A', role: 'author' }], language: 'en-AU',
      formats: [{ id: 'paperback', type: 'paperback', label: 'Paperback', trim: '5x8', platforms: ['kdp'] }],
    });
    const soft = pictureSharpness({ width: 1000, height: 700 }, b, 'full')!;
    expect(soft.ok).toBe(false);
    expect(soft.message).toMatch(/^This picture is 1000 x 700 pixels\. At full width it prints at \d+ dpi; printers ask for 300\./);
    expect(pictureSharpness({ width: 3000, height: 2000 }, b, 'full')!.ok).toBe(true);
  });
});

describe('the typography fixes', () => {
  it('never takes the marks of italics and bold for doubled spaces', () => {
    const style = BookSchema.parse({ id: 'bk_t', title: 'T', contributors: [], language: 'en-AU', formats: [] }).style;
    const text = 'She had been told *the river* was **wide**.\nFrom the *Sydney Herald*, 3 May 1931.';
    expect(typographyEdits(text, style).filter((e) => e.rule === 'spaces')).toEqual([]);
    const doubled = typographyEdits('Two  spaces and *one*  more.', style).filter((e) => e.rule === 'spaces');
    expect(doubled.map((e) => [e.from, e.to])).toEqual([[3, 5], [21, 23]]);
  });
});

describe('where a text sits in the book', () => {
  const binder = BinderSchema.parse({
    roots: [
      { id: 'front', type: 'group', role: 'front', title: 'Front matter', children: [{ id: 'ded', type: 'doc', kind: 'dedication', title: 'Dedication', file: 'front/ded.md' }] },
      {
        id: 'body', type: 'group', role: 'body', title: 'Manuscript', children: [
          {
            id: 'p1', type: 'part', kind: 'part', title: 'The Crossing', children: [
              { id: 'c1', type: 'chapter', kind: 'chapter', title: 'The River', children: [{ id: 's1', type: 'doc', kind: 'scene', title: 'Text', file: 'm/s1.md' }] },
              { id: 'c2', type: 'chapter', kind: 'chapter', title: 'Salt', children: [
                { id: 's2', type: 'doc', kind: 'scene', title: 'Morning', file: 'm/s2.md' },
                { id: 's3', type: 'doc', kind: 'scene', title: 'Night', file: 'm/s3.md' },
              ] },
            ],
          },
        ],
      },
    ],
  });

  it('names a chapter of one scene by the chapter, and a scene among others by its own title', () => {
    expect(placeInBook(binder, 'c1')).toEqual(['The Crossing', 'The River']);
    expect(placeInBook(binder, 's1')).toEqual(['The Crossing', 'The River']);
    expect(placeInBook(binder, 's3')).toEqual(['The Crossing', 'Salt', 'Night']);
    expect(placeInBook(binder, 'ded')).toEqual(['Dedication']);
    expect(placeInBook(binder, 'nothing')).toEqual([]);
  });

  it('opens the only scene of a chapter when the chapter is chosen', () => {
    const roots = binder.roots[1].children![0].children!;
    expect(onlySceneOf(roots[0])?.id).toBe('s1');
    expect(onlySceneOf(roots[1])).toBeNull();
  });
});
