/** The Ready? tab of the Publish screen: what is left before the upload, per platform and format. */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BookSchema, ListingSchema, PricingSettingsSchema, buildReachPlan, parseCurrencyTable, parsePlatformSpec, type ExportRecord, type SpecSet } from '@borderless/core';
import { appSteps, checkLine, isbnsAssigned, readiness, readyLine, recordKeys } from '../src/views/publish/readiness';

const specsDir = path.resolve(__dirname, '..', '..', '..', 'specs');
const spec = (name: string) => parsePlatformSpec(fs.readFileSync(path.join(specsDir, `${name}.json`), 'utf8')).value!;
const kdp = spec('kdp');
const ingram = spec('ingramspark');
const d2d = spec('draft2digital');
const platforms = { kdp, ingramspark: ingram, draft2digital: d2d };
const currencies = parseCurrencyTable(fs.readFileSync(path.join(specsDir, 'currencies.json'), 'utf8')).value!;
const specs = { platforms, currencies, tax: null, problems: [], origin: {} } as unknown as SpecSet;

const book = BookSchema.parse({
  id: 'bk_ready', title: 'The Salt Road', contributors: [{ name: 'Dr Saad Islam', role: 'author' }],
  formats: [{ id: 'paperback', type: 'paperback', label: 'Paperback', trim: '5.5x8.5', paper: 'cream', isbn: '9781234567897', platforms: ['kdp'] }],
});
const goodListing = ListingSchema.parse({
  description: Array.from({ length: 40 }, () => 'A river and a ledger and a family that keeps both.').join(' '),
  keywords: ['one', 'two', 'three', 'four', 'five', 'six', 'seven'],
});
const built = (key: string): ExportRecord => ({ key, file: `exports/${key}.pdf`, builtAt: new Date(2026, 11, 14, 10, 42).toISOString(), ok: true, reports: [] });
const allBuilt = () => Object.fromEntries(recordKeys(book.formats[0], 'kdp', kdp).map((k) => [k, built(k)]));
const plan = buildReachPlan({ book, specs, settings: PricingSettingsSchema.parse({}), pages: { paperback: { kdp: 204 } } });

describe('ready to upload', () => {
  it('lists what is left, each with a place to put it right', () => {
    const blocks = readiness({ book, platforms, register: null, listing: ListingSchema.parse({}), plan, records: {}, stamp: null });
    expect(blocks.map((b) => b.title)).toEqual(['Amazon KDP paperback']);
    const items = blocks[0].items;
    expect(items[0]).toMatchObject({ text: 'The files are not built yet.', place: { label: 'Open Export' } });
    const empty = items.find((i) => /description is empty/.test(i.text))!;
    expect(empty.place).toMatchObject({ label: 'Open Publish, Listing', go: { view: 'publish', tab: 'listing', field: 'listing.description' } });
    expect(readyLine(blocks[0])).toMatch(/^\d+ things left\.$/);
  });

  it('says ready to upload when nothing is left, with the time the files were built', () => {
    const blocks = readiness({ book, platforms, register: null, listing: goodListing, plan, records: allBuilt(), stamp: null });
    expect(blocks[0].items).toEqual([]);
    expect(readyLine(blocks[0], new Date(2026, 11, 14, 12, 0))).toMatch(/^Ready to upload\. Files built today at 10:42\s?am\.$/i);
  });

  it('names an ISBN with a typing mistake and opens the place to correct it', () => {
    const typo = BookSchema.parse({ ...book, formats: [{ ...book.formats[0], isbn: '9781234567890' }] });
    const item = readiness({ book: typo, platforms, register: null, listing: goodListing, plan, records: allBuilt(), stamp: null })[0].items.find((i) => /ISBN/.test(i.text))!;
    expect(item.text).toMatch(/last digit should be 7/);
    expect(item.place?.go).toMatchObject({ view: 'book', tab: 'editions', field: 'edition.paperback.isbn' });
  });

  it('leaves out a platform that refuses the language', () => {
    const bangla = BookSchema.parse({ ...book, language: 'bn', formats: [{ ...book.formats[0], platforms: ['kdp', 'ingramspark'] }] });
    const blocks = readiness({ book: bangla, platforms, register: null, listing: goodListing, plan: null, records: {}, stamp: null });
    expect(blocks.map((b) => b.title)).toEqual(['IngramSpark paperback']);
  });

  it('says once that a book too thin to print cannot be priced', () => {
    const thin = buildReachPlan({ book, specs, settings: PricingSettingsSchema.parse({}), pages: { paperback: { kdp: 10 } } });
    const items = readiness({ book, platforms, register: null, listing: goodListing, plan: thin, records: allBuilt(), stamp: null })[0].items;
    expect(items.filter((i) => /cannot print this paperback/.test(i.text))).toHaveLength(1);
    expect(items.find((i) => /cannot print/.test(i.text))!.place).toMatchObject({ label: 'Open Book, Formats' });
  });
});

describe('a check as one line on Ready?', () => {
  it('does not say the name of the check twice', () => {
    expect(checkLine({ title: 'ISBN', detail: 'No ISBN. IngramSpark needs your own ISBN before you can upload.' })).toBe('No ISBN. IngramSpark needs your own ISBN before you can upload.');
    expect(checkLine({ title: 'Margins', detail: 'Text comes within 0.2 in of the edge on page 14.' })).toBe('Margins: Text comes within 0.2 in of the edge on page 14.');
    expect(checkLine({ title: 'Fonts embedded', detail: '' })).toBe('Fonts embedded');
  });
});

describe('the checklist steps the app checks', () => {
  it('marks each thing left with what kind of thing it is', () => {
    const items = readiness({ book, platforms, register: null, listing: ListingSchema.parse({}), plan, records: {}, stamp: null })[0].items;
    expect(items[0].kind).toBe('files');
    expect(items.find((i) => /description is empty/.test(i.text))!.kind).toBe('listing');
  });

  it('ticks the files, the prices and the description when Ready? finds nothing left', () => {
    const blocks = readiness({ book, platforms, register: null, listing: goodListing, plan, records: allBuilt(), stamp: null });
    const steps = appSteps(blocks, goodListing, plan);
    expect(steps.map((s) => [s.title, s.done])).toEqual([
      ['Build the files and put right what their checks find', true],
      ['Work out a price for every marketplace', true],
      ['Write the description the shops show', true],
    ]);
  });

  it('leaves a step open with the first thing still wrong and where to put it right', () => {
    const empty = ListingSchema.parse({});
    const blocks = readiness({ book, platforms, register: null, listing: empty, plan, records: {}, stamp: null });
    const [files, prices, description] = appSteps(blocks, empty, null);
    expect(files).toMatchObject({ done: false, detail: 'The files are not built yet.', place: { label: 'Open Export' } });
    expect(prices).toMatchObject({ done: false, detail: 'The prices could not be worked out.' });
    expect(description).toMatchObject({ done: false, detail: 'The description is empty.', place: { label: 'Open Publish, Listing' } });
  });

  it('ticks nothing when no format goes to a platform', () => {
    const steps = appSteps([], goodListing, plan);
    expect(steps[0]).toMatchObject({ done: false, detail: 'No format is set up for a platform yet.', place: { label: 'Open Book, Formats' } });
    expect(steps[1].done).toBe(false);
  });

  it('ticks the ISBN step only when every format going to a platform has a correct ISBN of its own', () => {
    const blocks = readiness({ book, platforms, register: null, listing: goodListing, plan, records: allBuilt(), stamp: null });
    expect(isbnsAssigned(book, blocks)).toBe(true);
    const typo = BookSchema.parse({ ...book, formats: [{ ...book.formats[0], isbn: '9781234567890' }] });
    expect(isbnsAssigned(typo, blocks)).toBe(false);
    const two = BookSchema.parse({
      ...book,
      formats: [book.formats[0], { id: 'hardcover', type: 'hardcover', label: 'Hardcover', trim: '6x9', paper: 'white', isbn: '978-1-234567-89-7', platforms: ['kdp'] }],
    });
    const twoBlocks = readiness({ book: two, platforms, register: null, listing: goodListing, plan: null, records: {}, stamp: null });
    expect(twoBlocks).toHaveLength(2);
    expect(isbnsAssigned(two, twoBlocks)).toBe(false);
    expect(isbnsAssigned(book, [])).toBe(false);
  });
});
