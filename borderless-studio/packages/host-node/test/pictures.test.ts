/** "Insert a picture": the chosen file is copied into the book's images folder, never over another picture. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { addPictureToBook, createBook } from '@borderless/core';
import { NodeHost } from '../src/nodeHost';

let tmp: string;
const host = new NodeHost();
// A picture of one pixel, and the same with one more byte at the end (other contents, same size on the page).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bstudio-pictures-')).replace(/\\/g, '/');
});
afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('a picture put into the text', () => {
  it('is copied into the images folder under a plain name, once', async () => {
    const p = await createBook(host, { parentDir: tmp, title: 'Picture Book', author: 'A', genre: 'memoir' });
    const outside = path.join(tmp, 'Harbour at Dawn.PNG');
    fs.writeFileSync(outside, PNG);
    const first = await addPictureToBook(p, outside.replace(/\\/g, '/'));
    expect(first.src).toBe('images/harbour-at-dawn.png');
    expect(first.info).toMatchObject({ format: 'png', width: 1, height: 1 });
    expect(fs.readFileSync(path.join(p.dir, 'images', 'harbour-at-dawn.png'))).toEqual(PNG);
    // The same picture again is not copied twice.
    expect((await addPictureToBook(p, outside.replace(/\\/g, '/'))).src).toBe('images/harbour-at-dawn.png');
    // Another picture of the same name never replaces the first.
    const other = path.join(tmp, 'other', 'harbour at dawn.png');
    fs.mkdirSync(path.dirname(other), { recursive: true });
    fs.writeFileSync(other, Buffer.concat([PNG, Buffer.from([0])]));
    expect((await addPictureToBook(p, other.replace(/\\/g, '/'))).src).toBe('images/harbour-at-dawn-2.png');
    expect(fs.readFileSync(path.join(p.dir, 'images', 'harbour-at-dawn.png'))).toEqual(PNG);
  });

  it('must be a PNG or JPEG picture, and says what to do otherwise', async () => {
    const p = await createBook(host, { parentDir: tmp, title: 'Picture Book Two', author: 'A', genre: 'memoir' });
    const notes = path.join(tmp, 'notes.png');
    fs.writeFileSync(notes, 'not a picture at all');
    await expect(addPictureToBook(p, notes.replace(/\\/g, '/'))).rejects.toThrow('"notes.png" is not a PNG or JPEG picture. Save it as PNG or JPEG in a picture program first, then choose it again.');
    expect(fs.existsSync(path.join(p.dir, 'images', 'notes.png'))).toBe(false);
  });
});
