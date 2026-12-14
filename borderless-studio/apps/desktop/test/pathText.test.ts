/** File paths on screen keep their order in a right-to-left book. */
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FileName, PathText, pathParts } from '../src/ui/PathText';

describe('a file path on screen', () => {
  it('splits a path into names and slashes', () => {
    expect(pathParts('/Users/me/كتب/book.pdf')).toEqual(['', '/', 'Users', '/', 'me', '/', 'كتب', '/', 'book.pdf']);
    expect(pathParts('C:\\Books\\ספר')).toEqual(['C:', '\\', 'Books', '\\', 'ספר']);
  });

  it('reads left to right with each name kept apart', () => {
    const html = renderToStaticMarkup(createElement(PathText, { path: '/Books/كتب/cover.pdf' }));
    expect(html).toBe('<span dir="ltr" translate="no">/<bdi>Books</bdi>/<bdi>كتب</bdi>/<bdi>cover.pdf</bdi></span>');
    expect(renderToStaticMarkup(createElement(FileName, { name: 'غلاف.pdf' }))).toBe('<bdi translate="no">غلاف.pdf</bdi>');
  });
});
