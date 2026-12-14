/** The book's trash: what was removed in the binder can be put back where it was, or deleted for good when asked. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createBook, findNode, findParent, LAYOUT } from '@borderless/core';
import { NodeHost } from '../src/nodeHost';

let tmp: string;
const host = new NodeHost();

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bstudio-trash-')).replace(/\\/g, '/');
});
afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('the trash', () => {
  it('lists a removed chapter with its words and date, and puts it back in its old place', async () => {
    const p = await createBook(host, { parentDir: tmp, title: 'Trash Book', author: 'A', genre: 'novel' });
    const body = p.binder.roots.find((r) => r.role === 'body')!;
    const first = body.children![0];
    const second = await p.addNode(body.id, { type: 'chapter', kind: 'chapter', title: 'The Tide Comes In', numbered: true, children: [{ type: 'doc', kind: 'scene', title: 'Scene 1', text: '' }] });
    await p.addNode(body.id, { type: 'chapter', kind: 'chapter', title: 'Last', numbered: true, text: '' });
    const scene = second.children![0];
    await p.writeDoc(scene.id, 'The tide came in over the flats and nobody saw it.');
    expect(await p.listTrash()).toEqual([]);

    await p.removeNode(second.id);
    expect(findNode(p.binder, second.id)).toBeNull();
    const items = await p.listTrash();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: 'The Tide Comes In', type: 'chapter', words: 11, documents: 1, from: 'Manuscript' });
    expect(Date.now() - Date.parse(items[0].removedAt)).toBeLessThan(60_000);

    const back = await p.restoreFromTrash(items[0].id);
    expect(back.id).toBe(second.id);
    expect(findParent(p.binder, second.id)?.id).toBe(body.id);
    expect(body.children!.map((c) => c.title)).toEqual([first.title, 'The Tide Comes In', 'Last']);
    expect(await p.readDoc(scene.id)).toBe('The tide came in over the flats and nobody saw it.');
    expect(await p.listTrash()).toEqual([]);
    // The binder on disk has it again.
    const saved = JSON.parse(fs.readFileSync(path.join(p.dir, LAYOUT.binder), 'utf8'));
    expect(JSON.stringify(saved)).toContain('The Tide Comes In');
  });

  it('puts a scene back into the manuscript when its chapter is gone too', async () => {
    const p = await createBook(host, { parentDir: tmp, title: 'Orphan', author: 'A', genre: 'novel' });
    const body = p.binder.roots.find((r) => r.role === 'body')!;
    const chapter = body.children![0];
    const scene = chapter.children![0];
    await p.writeDoc(scene.id, 'Words.');
    await p.removeNode(scene.id);
    await p.removeNode(chapter.id);
    const items = await p.listTrash();
    const sceneItem = items.find((i) => i.type === 'doc')!;
    await p.restoreFromTrash(sceneItem.id);
    expect(findParent(p.binder, scene.id)?.id).toBe(body.id);
    expect(await p.readDoc(scene.id)).toBe('Words.');
  });

  it('puts a chapter at the end of the manuscript, not at the top, when its part is gone', async () => {
    const p = await createBook(host, { parentDir: tmp, title: 'Lost Part', author: 'A', genre: 'novel' });
    const body = p.binder.roots.find((r) => r.role === 'body')!;
    const part = await p.addNode(body.id, { type: 'part', kind: 'part', title: 'The Crossing', numbered: true, text: '' });
    const river = await p.addNode(part.id, { type: 'chapter', kind: 'chapter', title: 'The River', numbered: true, text: '' }, 0);
    await p.addNode(body.id, { type: 'chapter', kind: 'chapter', title: 'Afterwards', numbered: true, text: '' });
    const before = body.children!.map((c) => c.title).filter((t) => t !== 'The Crossing');
    await p.removeNode(river.id);
    await p.removeNode(part.id);
    const item = (await p.listTrash()).find((i) => i.title === 'The River')!;
    await p.restoreFromTrash(item.id);
    expect(findParent(p.binder, river.id)?.id).toBe(body.id);
    expect(body.children!.map((c) => c.title)).toEqual([...before, 'The River']);
  });

  it('reads the records of older books, which hold only the removed item', async () => {
    const p = await createBook(host, { parentDir: tmp, title: 'Older', author: 'A', genre: 'novel' });
    const back = p.binder.roots.find((r) => r.role === 'back')!;
    const ack = back.children!.find((n) => n.kind === 'acknowledgements')!;
    await p.writeDoc(ack.id, 'Thanks to everyone.');
    await p.removeNode(ack.id);
    // Rewrite the record the way older versions of the app wrote it.
    const dir = path.join(p.dir, LAYOUT.trashDir);
    const record = fs.readdirSync(dir).find((f) => f.endsWith('.binder.json'))!;
    const full = JSON.parse(fs.readFileSync(path.join(dir, record), 'utf8'));
    fs.writeFileSync(path.join(dir, record), JSON.stringify(full.node));
    const items = await p.listTrash();
    expect(items[0]).toMatchObject({ title: 'Acknowledgements', words: 3, from: '' });
    expect(items[0].removedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    await p.restoreFromTrash(items[0].id);
    expect(findParent(p.binder, ack.id)?.id).toBe(back.id);
  });

  it('deletes for good only what it is asked to', async () => {
    const p = await createBook(host, { parentDir: tmp, title: 'Delete', author: 'A', genre: 'novel' });
    const body = p.binder.roots.find((r) => r.role === 'body')!;
    const a = await p.addNode(body.id, { type: 'chapter', kind: 'chapter', title: 'Keep me', numbered: true, text: 'Keep.' });
    const b = await p.addNode(body.id, { type: 'chapter', kind: 'chapter', title: 'Lose me', numbered: true, text: 'Lose.' });
    await p.removeNode(a.id);
    await p.removeNode(b.id);
    const lose = (await p.listTrash()).find((i) => i.title === 'Lose me')!;
    await p.deleteFromTrash(lose.id);
    const left = await p.listTrash();
    expect(left.map((i) => i.title)).toEqual(['Keep me']);
    const files = fs.readdirSync(path.join(p.dir, LAYOUT.trashDir));
    expect(files.some((f) => f.includes(b.file!))).toBe(false);
    expect(files.some((f) => f.includes(a.file!))).toBe(true);
  });
});
