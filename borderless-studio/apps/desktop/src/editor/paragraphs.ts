/**
 * Every line of prose is a paragraph of its own, in the editor as in the
 * book (the engine reads the text that way: packages/core markdown/parse.ts).
 * The Markdown reader of the editor would otherwise take lines with no blank
 * line between them as one paragraph, and pair an italic mark left open on
 * one line with a mark on another: the editor would then show the italics
 * running on into the next paragraphs, where the book does not.
 *
 * A line that ends with a backslash (Shift + Enter) or two spaces goes on in
 * the same paragraph, as a line break inside it. The underline of a heading
 * ("===" under a line) and the rows of a table are left to the reader.
 */
import type { MarkdownConfig } from '@lezer/markdown';

/** A line that ends a line break inside its paragraph: an odd number of backslashes, or two spaces or more. */
const BREAK_AT_END = /(?:^|[^\\])(?:\\\\)*\\$| {2,}$/;
/** The underline of a heading written as a line under its text. */
const UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/;
/** A link reference definition ("[id]: address"), which may go on to the next line. */
const DEFINITION = /^ {0,3}\[[^\]]+\]:/;

export const lineParagraphs: MarkdownConfig = {
  parseBlock: [
    {
      name: 'LineParagraph',
      endLeaf(_cx, line, leaf) {
        const last = leaf.content.slice(leaf.content.lastIndexOf('\n') + 1);
        if (BREAK_AT_END.test(last)) return false;
        const text = line.text.slice(line.pos);
        if (UNDERLINE.test(line.text) || DEFINITION.test(leaf.content)) return false;
        // A table: its header line, the line of dashes under it and its rows all have a "|".
        if (leaf.content.includes('|') && text.includes('|')) return false;
        return true;
      },
    },
  ],
};
