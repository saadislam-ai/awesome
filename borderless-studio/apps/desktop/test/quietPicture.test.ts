/** The ::image line of a picture is hidden in the editor unless the cursor is on it. */
import { describe, expect, it } from 'vitest';
import { quietPicture } from '../src/editor/extensions';

describe('the text of a picture line', () => {
  it('is hidden while the cursor is elsewhere', () => {
    expect(quietPicture('::image[The river]{src="images/river.jpg"}', false)).toBe(true);
    expect(quietPicture('::figure{src="images/map.png" width="50%"}', false)).toBe(true);
  });

  it('shows, to be changed, when the cursor is on it', () => {
    expect(quietPicture('::image[The river]{src="images/river.jpg"}', true)).toBe(false);
  });

  it('leaves other lines alone', () => {
    expect(quietPicture('She said :: and left.', false)).toBe(false);
    expect(quietPicture('::image{alt="no file"}', false)).toBe(false);
  });
});
