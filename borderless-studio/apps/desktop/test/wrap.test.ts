/** Italic and bold from the keyboard or the buttons above the editor: pressing again ends them. */
import { describe, expect, it } from 'vitest';
import { EditorSelection, EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import { parseMarkdown } from '@borderless/core';
import { wrapChange } from '../src/editor/wrap';
import { lineParagraphs } from '../src/editor/paragraphs';

/** A small editor without a screen, reading Markdown as the app's editor does: type text and press the shortcut, as the owner would. */
function editor(doc = '') {
  let state = EditorState.create({ doc, selection: EditorSelection.cursor(doc.length), extensions: [markdown({ base: markdownLanguage, extensions: [lineParagraphs] })] });
  return {
    type(text: string) {
      state = state.update(state.replaceSelection(text)).state;
    },
    press(before: string, after = before) {
      state = state.update(wrapChange(state, before, after)).state;
    },
    select(from: number, to: number) {
      state = state.update({ selection: EditorSelection.range(from, to) }).state;
    },
    get text() {
      return state.doc.toString();
    },
    get state() {
      return state;
    },
  };
}

/** The paragraphs as the book prints them: <i> for italics, <b> for bold. */
const printed = (md: string): string[] => parseMarkdown(md).blocks.map((b) => {
  const show = (c: { t: string; v?: string; c?: unknown[] }[]): string => c.map((n) => n.t === 'text' ? n.v : n.t === 'em' ? `<i>${show(n.c as never)}</i>` : n.t === 'strong' ? `<b>${show(n.c as never)}</b>` : '').join('');
  return b.t === 'p' ? show(b.c as never) : b.t;
});

describe('italics and bold', () => {
  it('end with a second press, without typing a stray mark', () => {
    const e = editor();
    e.type('Test one ');
    e.press('*');
    e.type('word');
    e.press('*');
    e.type(' after');
    expect(e.text).toBe('Test one *word* after');
  });

  it('do the same for bold', () => {
    const e = editor('Mara looked up at the ');
    e.press('**');
    e.type('light');
    e.press('**');
    e.type(' and smiled.');
    expect(e.text).toBe('Mara looked up at the **light** and smiled.');
  });

  it('end the right one when italics sit inside bold', () => {
    const e = editor('x ');
    e.press('**');
    e.type('bold ');
    e.press('*');
    e.type('it');
    e.press('*');
    e.type(' more');
    e.press('**');
    e.type(' y');
    expect(e.text).toBe('x **bold *it* more** y');
  });

  it('never step over the end of bold for italics', () => {
    const b = editor('x **bold** y');
    b.select(8, 8);
    b.press('*');
    // A pair of italic marks starts inside the bold (the cursor between them), and the bold stays whole.
    expect(b.text).toBe('x **bold**** y');
  });

  it('take the marks away from selected text, and from an empty pair', () => {
    const e = editor('a *word* b');
    e.select(3, 7);
    e.press('*');
    expect(e.text).toBe('a word b');
    const empty = editor('a ');
    empty.press('*');
    empty.press('*');
    expect(empty.text).toBe('a ');
  });

  it('end a highlight the same way', () => {
    const e = editor('A ');
    e.press('{==', '==}');
    e.type('quote');
    e.press('{==', '==}');
    e.type(' then');
    expect(e.text).toBe('A {==quote==} then');
  });
});

describe('italics and bold ended after a space', () => {
  it('put the closing mark before the space, so the italics end there and nothing runs on', () => {
    const e = editor('Two: the keeper said ');
    e.press('*');
    e.type('very slowly ');
    e.press('*');
    e.type('and went up.');
    expect(e.text).toBe('Two: the keeper said *very slowly* and went up.');
    e.type('\nNext: ');
    e.press('**');
    e.type('Stop. ');
    e.press('**');
    e.type('He stopped.');
    expect(e.text).toBe('Two: the keeper said *very slowly* and went up.\nNext: **Stop.** He stopped.');
    expect(printed(e.text)).toEqual(['Two: the keeper said <i>very slowly</i> and went up.', 'Next: <b>Stop.</b> He stopped.']);
  });

  it('take away a pair with only a space between them, and keep the space', () => {
    const e = editor('a ');
    e.press('*');
    e.type(' ');
    e.press('*');
    e.type('b');
    expect(e.text).toBe('a  b');
  });

  it('leave the spaces at the ends of the selected words outside the marks', () => {
    const e = editor('a word b');
    e.select(2, 7);
    e.press('*');
    expect(e.text).toBe('a *word* b');
    e.press('*');
    expect(e.text).toBe('a word b');
  });
});

describe('italics over several lines', () => {
  it('wrap each line (each paragraph) on its own, and take the marks away again', () => {
    const e = editor('One line here. \n\nTwo lines.');
    e.select(0, e.text.length);
    e.press('*');
    expect(e.text).toBe('*One line here.* \n\n*Two lines.*');
    expect(printed(e.text)).toEqual(['<i>One line here.</i>', '<i>Two lines.</i>']);
    e.press('*');
    expect(e.text).toBe('One line here. \n\nTwo lines.');
  });

  it('are shown by the editor as the book prints them: a mark left open never runs on to the next line', () => {
    const e = editor('Again: the keeper said *very slowly *and went up.\nNext: **Stop.** He stopped.****');
    const names: string[] = [];
    syntaxTree(e.state).iterate({ enter: (n) => { names.push(`${n.name}@${e.state.doc.lineAt(n.from).number}`); } });
    expect(names.filter((n) => n.startsWith('Emphasis@'))).toEqual([]);
    expect(names.filter((n) => n.startsWith('StrongEmphasis@'))).toEqual(['StrongEmphasis@2']);
    // A line break inside a paragraph (a backslash at the end of the line) keeps the paragraph together.
    const b = editor('*Dear Sir,\\\nYours*');
    const kinds: string[] = [];
    syntaxTree(b.state).iterate({ enter: (n) => { kinds.push(n.name); } });
    expect(kinds.filter((k) => k === 'Paragraph')).toHaveLength(1);
    expect(kinds).toContain('Emphasis');
  });
});
