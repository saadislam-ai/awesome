/** The Ready? tab of the Publish screen: what is left before the upload, per platform and format. */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BookSchema, ListingSchema, PricingSettingsSchema, buildReachPlan, parseCurrencyTable, parsePlatformSpec, summarise, type Check, type ExportRecord, type SpecSet } from '@borderless/core';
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

describe('Ready? after the book was changed, and a problem said once', () => {
  const interiorKey = recordKeys(book.formats[0], 'kdp', kdp)[0];
  const withChecks = (checks: Check[]) => ({ ...built(interiorKey), ok: false, reports: [summarise('Paperback interior for Amazon KDP', 'interior', 'kdp', 'paperback', checks)] });

  it('drops an ISBN problem of the last build once the ISBN is put right', () => {
    const bad: Check = { id: 'isbn', group: 'book', title: 'ISBN', status: 'fail', detail: 'The ISBN "9781234567890" is not valid. The last digit should be 7.' };
    const records = { ...allBuilt(), [interiorKey]: withChecks([bad]) };
    const items = readiness({ book, platforms, register: null, listing: goodListing, plan, records, stamp: null })[0].items;
    expect(items.filter((i) => /ISBN/.test(i.text))).toEqual([]);
    const typo = BookSchema.parse({ ...book, formats: [{ ...book.formats[0], isbn: '9781234567890' }] });
    const still = readiness({ book: typo, platforms, register: null, listing: goodListing, plan, records, stamp: null })[0].items;
    expect(still.filter((i) => /ISBN/.test(i.text))).toHaveLength(1);
  });

  it('counts a page count the platform will not print once, not again for the cover and the prices', () => {
    const few: Check = { id: 'page-count', group: 'pages', title: 'Page count', status: 'fail', detail: 'The book has 8 pages. Amazon KDP needs at least 24 pages at this size, paper and ink (and prints up to 828).' };
    const records: Record<string, ExportRecord> = { ...allBuilt(), [interiorKey]: withChecks([few]) };
    for (const k of recordKeys(book.formats[0], 'kdp', kdp).slice(1)) records[k] = { key: k, builtAt: built(k).builtAt, ok: false, reports: [], skipped: 'Not built. Fix the page count of the inside pages first.' };
    const thin = buildReachPlan({ book, specs, settings: PricingSettingsSchema.parse({}), pages: { paperback: { kdp: 8 } } });
    const blocks = readiness({ book, platforms, register: null, listing: goodListing, plan: thin, records, stamp: null });
    expect(blocks[0].items.map((i) => i.text)).toEqual([checkLine(few)]);
    const [files, prices] = appSteps(blocks, goodListing, thin);
    expect(files).toMatchObject({ done: false, detail: checkLine(few) });
    expect(prices).toMatchObject({ done: false, place: { label: 'Open Book, Formats' } });
    expect(prices.detail).toMatch(/cannot print this paperback/);
  });
});

describe('Ready? after a build that found a problem in the book itself', () => {
  const [interiorKey, ...coverKeys] = recordKeys(book.formats[0], 'kdp', kdp);
  const missingPicture: Check = { id: 'build-missing-image', group: 'book', title: 'Missing picture', status: 'fail', detail: 'The picture "images/horizon.png" was not found in the book folder.' };
  const typesetting: Check = { id: 'build-typst', group: 'book', title: 'Typesetting', status: 'fail', detail: 'Typesetting stopped because a file the book uses is missing: images/horizon.png.' };
  /** The inside pages as Export keeps them when no file was made: no file, and the remarks made while building. */
  const unmadeInterior = (): ExportRecord => ({
    key: interiorKey, file: '', builtAt: built(interiorKey).builtAt, ok: false,
    reports: [summarise('Paperback interior for Amazon KDP', 'interior', 'kdp', 'paperback', [missingPicture, typesetting])],
  });

  it('names a missing picture and the typesetting that stopped, and never says ready', () => {
    const records: Record<string, ExportRecord> = { ...allBuilt(), [interiorKey]: unmadeInterior() };
    for (const k of coverKeys) records[k] = { key: k, builtAt: built(k).builtAt, ok: false, reports: [], skipped: 'Not built, because no file of the inside pages was made. Put right what their checks show, then build them again.' };
    const block = readiness({ book, platforms, register: null, listing: goodListing, plan, records, stamp: null })[0];
    expect(block.items.map((i) => i.text)).toEqual([`No file was made. ${checkLine(missingPicture)}`, checkLine(typesetting)]);
    expect(block.builtAt).toBeNull();
    expect(readyLine(block)).toBe('2 things left.');
    const [files] = appSteps([block], goodListing, plan);
    expect(files).toMatchObject({ done: false, detail: `No file was made. ${checkLine(missingPicture)}` });
  });

  it('does not blame the page count for a cover left unbuilt because the inside pages were not made', () => {
    // Saved by an earlier version: the cover was said to wait for the page count.
    const records: Record<string, ExportRecord> = { ...allBuilt(), [interiorKey]: unmadeInterior() };
    for (const k of coverKeys) records[k] = { key: k, builtAt: built(k).builtAt, ok: false, reports: [], skipped: 'Not built. Fix the page count of the inside pages first.' };
    const texts = readiness({ book, platforms, register: null, listing: goodListing, plan, records, stamp: null })[0].items.map((i) => i.text);
    expect(texts.some((t) => /page count/.test(t))).toBe(false);
    expect(texts[0]).toMatch(/^No file was made\. Missing picture/);
  });

  it('keeps every failed check of an ebook file, a missing picture among them', () => {
    const ebookBook = BookSchema.parse({ ...book, formats: [{ id: 'ebook', type: 'ebook', label: 'Ebook', platforms: ['kdp'] }] });
    const key = recordKeys(ebookBook.formats[0], 'kdp', kdp)[0];
    const missingInEbook: Check = { ...missingPicture, detail: 'The picture "images/lamp-room.png" was not found, so it is missing from the ebook.' };
    const records = { [key]: { ...built(key), file: `exports/${key}.epub`, ok: false, reports: [summarise('Ebook for Amazon KDP', 'ebook', 'kdp', 'ebook', [missingInEbook])] } };
    const block = readiness({ book: ebookBook, platforms, register: null, listing: goodListing, plan: null, records, stamp: null })[0];
    expect(block.items.map((i) => i.text)).toContain(checkLine(missingInEbook));
    expect(readyLine(block)).not.toMatch(/Ready/);
  });

  it('says the inside pages are too few once, when both the inside pages and the cover say so', () => {
    const few: Check = { id: 'page-count', group: 'pages', title: 'Page count', status: 'fail', detail: 'The book has 8 pages. Amazon KDP needs at least 24 pages at this size, paper and ink (and prints up to 828).' };
    const inside: Check = { id: 'inside-page-count', group: 'pages', title: 'Inside pages', status: 'fail', detail: 'The cover is fine, but the inside pages are too few to print: the book has 8 pages and Amazon KDP prints 24 to 828 pages at this size and paper.' };
    const records: Record<string, ExportRecord> = { ...allBuilt(), [interiorKey]: { ...built(interiorKey), ok: false, reports: [summarise('Paperback interior for Amazon KDP', 'interior', 'kdp', 'paperback', [few])] } };
    records[coverKeys[0]] = { ...built(coverKeys[0]), ok: false, reports: [summarise('Paperback cover for Amazon KDP', 'cover', 'kdp', 'paperback', [inside])] };
    const thin = buildReachPlan({ book, specs, settings: PricingSettingsSchema.parse({}), pages: { paperback: { kdp: 8 } } });
    expect(readiness({ book, platforms, register: null, listing: goodListing, plan: thin, records, stamp: null })[0].items.map((i) => i.text)).toEqual([checkLine(few)]);
    // A cover built on the Cover screen alone says it for both.
    const coverOnly = { ...records, [interiorKey]: built(interiorKey) };
    expect(readiness({ book, platforms, register: null, listing: goodListing, plan: thin, records: coverOnly, stamp: null })[0].items.map((i) => i.text)).toEqual([checkLine(inside)]);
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
