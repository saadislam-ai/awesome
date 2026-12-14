import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Library, LibraryMissingError, libraryFolderState, loadSettings, saveSettings } from '@borderless/core';
import { NodeHost } from '../src/nodeHost';

let tmp: string;
let host: NodeHost;

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bstudio-libfolder-')).replace(/\\/g, '/');
  host = new NodeHost({ userDataDir: `${tmp}/userdata` });
});
afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('the library folder', () => {
  it('tells a library, an empty folder, a missing folder and a file apart', async () => {
    fs.mkdirSync(`${tmp}/empty`);
    fs.writeFileSync(`${tmp}/a-file.txt`, 'not a folder');
    await Library.open(host, `${tmp}/lib`);
    expect(await libraryFolderState(host, `${tmp}/lib`)).toBe('library');
    expect(await libraryFolderState(host, `${tmp}/empty`)).toBe('folder');
    expect(await libraryFolderState(host, `${tmp}/unplugged-drive/Borderless Studio`)).toBe('missing');
    expect(await libraryFolderState(host, `${tmp}/a-file.txt`)).toBe('file');
  });

  it('never makes a missing folder when asked not to, and says why', async () => {
    const gone = `${tmp}/moved-away/Borderless Studio`;
    const err = await Library.open(host, gone, { create: false }).catch((e) => e);
    expect(err).toBeInstanceOf(LibraryMissingError);
    expect((err as LibraryMissingError).state).toBe('missing');
    expect(fs.existsSync(`${tmp}/moved-away`)).toBe(false);
    const file = await Library.open(host, `${tmp}/a-file.txt`, { create: false }).catch((e) => e);
    expect((file as LibraryMissingError).state).toBe('file');
  });

  it('still opens an existing library, and starts one in an empty folder, with create off', async () => {
    const lib = await Library.open(host, `${tmp}/lib`, { create: false });
    expect(lib.dir).toBe(`${tmp}/lib`);
    await Library.open(host, `${tmp}/empty`, { create: false });
    expect(fs.existsSync(`${tmp}/empty/library.json`)).toBe(true);
    expect(fs.existsSync(`${tmp}/empty/books`)).toBe(true);
  });

  it('creates a new library as before when create is not switched off (first start)', async () => {
    await Library.open(host, `${tmp}/first-start/Borderless Studio`);
    expect(fs.existsSync(`${tmp}/first-start/Borderless Studio/library.json`)).toBe(true);
  });
});

describe('the publisher profile', () => {
  it('drops settings older versions kept there: the donation and the IngramSpark discount', async () => {
    const lib = await Library.open(host, `${tmp}/profile-lib`);
    fs.writeFileSync(`${tmp}/profile-lib/publisher.json`, JSON.stringify({ schema: 1, imprint: 'Harbour Press', city: 'Sydney', ingramDiscountPercent: 30, donation: { percent: 10 } }));
    const p = await lib.publisher();
    expect(p.imprint).toBe('Harbour Press');
    expect(p.baseCurrency).toBe('AUD');
    expect(p).not.toHaveProperty('ingramDiscountPercent');
    expect(p).not.toHaveProperty('donation');
    await lib.savePublisher(p);
    const saved = JSON.parse(fs.readFileSync(`${tmp}/profile-lib/publisher.json`, 'utf8'));
    expect(Object.keys(saved)).not.toContain('ingramDiscountPercent');
    expect(Object.keys(saved)).not.toContain('donation');
  });
});

describe('screen choices remembered per book in the app settings', () => {
  it('round trips the memory and survives an older or damaged settings file', async () => {
    const settings = await loadSettings(host);
    expect(settings.bookMemory).toEqual({});
    settings.bookMemory = { 'book-1': { 'tab:book': 'design' } };
    await saveSettings(host, settings);
    expect((await loadSettings(host)).bookMemory).toEqual({ 'book-1': { 'tab:book': 'design' } });
    // A file from an earlier version has no memory at all; one with a wrong value gets an empty memory.
    fs.writeFileSync(`${tmp}/userdata/settings.json`, JSON.stringify({ schema: 1, libraryDir: '/x', bookMemory: ['wrong'] }));
    const old = await loadSettings(host);
    expect(old.libraryDir).toBe('/x');
    expect(old.bookMemory).toEqual({});
  });
});
