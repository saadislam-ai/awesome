import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  inspectSpecFile, jsonMistake, jsonSpots, quickCostGroups, quickCosts, quickCurrencies, quickRates, setJsonNumber, setQuickNumber, specProblemsInWords,
} from '../src';

const specs = join(__dirname, '..', '..', '..', 'specs');
const kdp = readFileSync(join(specs, 'kdp.json'), 'utf8');
const ingram = readFileSync(join(specs, 'ingramspark.json'), 'utf8');
const currencies = readFileSync(join(specs, 'currencies.json'), 'utf8');

describe('mistakes in a rules file, in words and with the line', () => {
  it('a missing quotation mark before a name', () => {
    const broken = currencies.replace('"base"', 'base"');
    expect(jsonMistake(broken)).toEqual({ line: 3, text: 'Line 3: a quotation mark is missing before the name. Every name is written in quotation marks, like "rate".' });
    expect(specProblemsInWords(broken, inspectSpecFile('currencies.json', broken).errors)).toEqual([jsonMistake(broken)]);
  });

  it('a missing comma names the line it belongs at the end of', () => {
    const broken = currencies.replace('"AUD": 1,', '"AUD": 1');
    const line = currencies.split('\n').findIndex((l) => l.includes('"AUD": 1,')) + 1;
    expect(jsonMistake(broken)?.text).toBe(`Line ${line}: a comma is missing at the end of this line.`);
  });

  it('a comma too many, a text left open, a decimal comma, and a file cut short', () => {
    expect(jsonMistake('{\n  "a": 1,\n}')?.text).toBe('Line 2: there is a comma too many at the end of this line, before the }. Remove it.');
    expect(jsonMistake('{\n  "a": "cream,\n  "b": 2\n}')?.text).toBe('Line 2: a quotation mark is missing at the end of the text on this line.');
    expect(jsonMistake('{\n  "a": 0.5.1\n}')?.text).toBe('Line 2: the number 0.5.1 is not written correctly. Use a full stop for decimals and no spaces or commas, like 0.012.');
    expect(jsonMistake('{\n  "a": [1, 2\n')?.text).toMatch(/^Line 2: the file ends too early/);
    expect(jsonMistake('{\n  "a": cream\n}')?.text).toMatch(/^Line 2: this text needs quotation marks/);
    expect(jsonMistake(kdp)).toBeNull();
  });

  it('a wrong value names its line and its place in the file', () => {
    const broken = currencies.replace('"USD": 0.666586', '"USD": "0.666586"');
    const line = currencies.split('\n').findIndex((l) => l.includes('"USD"')) + 1;
    const problems = specProblemsInWords(broken, inspectSpecFile('currencies.json', broken).errors);
    expect(problems).toEqual([{ line, text: `Line ${line} (rates > USD): this must be a number (without quotation marks), not a text in quotation marks.` }]);
  });

  it('a missing entry names the line of the group it belongs in', () => {
    const problems = specProblemsInWords('{\n  "rates": {\n    "USD": 0.6\n  }\n}', ['base: Required', 'rates.EUR: Expected number, received undefined']);
    expect(problems).toEqual([
      { line: 1, text: 'Line 1 (base): this is missing.' },
      { line: 2, text: 'Line 2 (rates > EUR): this is missing; it must be a number (without quotation marks).' },
    ]);
  });
});

describe('the numbers that change most, changed without touching the rest of the file', () => {
  it('a currency rate changes only that number', () => {
    const q = quickCurrencies(currencies)!;
    expect(q.base).toBe('AUD');
    const usd = q.rows.find((r) => r.code === 'USD')!;
    expect(usd.value).toBeCloseTo(0.666586);
    expect(q.rows.some((r) => r.code === 'AUD')).toBe(false);
    const next = setJsonNumber(currencies, usd.path, 0.65);
    expect(next).toBe(currencies.replace('"USD": 0.666586', '"USD": 0.65'));
    expect(inspectSpecFile('currencies.json', next).valid).toBe(true);
  });

  it('printing costs per book and per page, for every Amazon marketplace', () => {
    const groups = quickCostGroups(kdp, 'paperback');
    expect(groups.find((g) => g.id === 'bw')?.label).toMatch(/^Black ink and .* white paper, or Black ink and .* cream paper$/);
    const rows = quickCosts(kdp, 'paperback', 'bw', 'regular');
    const us = rows.filter((r) => r.market === 'US');
    expect(us.map((r) => r.pages)).toEqual(['24 to 108 pages', '110 to 828 pages']);
    expect(us[1].perBook.value).toBe(1);
    expect(us[1].perPage.value).toBe(0.012);
    const next = setJsonNumber(kdp, us[1].perPage.path, 0.013);
    expect(next.length).toBe(kdp.length);
    expect(quickCosts(next, 'paperback', 'bw', 'regular').find((r) => r.market === 'US' && r.pages === '110 to 828 pages')!.perPage.value).toBe(0.013);
    expect(inspectSpecFile('kdp.json', next).valid).toBe(true);
  });

  it('royalty rates show as percentages and are stored as shares', () => {
    const us = quickRates(kdp, 'paperback').find((r) => r.market === 'US')!;
    expect(us.marketLabel).toBe('Amazon.com');
    expect(us.numbers.map((n) => [n.label, n.value])).toEqual([['Royalty below USD 9.99', 50], ['Royalty from USD 9.99', 60]]);
    const next = setQuickNumber(kdp, us.numbers[1], 55);
    expect(quickRates(next, 'paperback').find((r) => r.market === 'US')!.numbers[1].value).toBe(55);
    const au = quickRates(ingram, 'paperback').find((r) => r.market === 'AU')!;
    expect(au.numbers.map((n) => n.label)).toEqual(['Lowest wholesale discount (%)', 'Fee (% of the list price)']);
  });

  it('the place of every value is known, and a path that is not a number is refused', () => {
    const spots = jsonSpots('{\n  "a": [1, {"b": "x"}]\n}')!;
    expect(spots.get(JSON.stringify(['a', 1, 'b']))).toMatchObject({ line: 2 });
    expect(() => setJsonNumber('{"a": "x"}', ['a'], 2)).toThrow(/not a number/);
    expect(() => setJsonNumber('{"a": 1}', ['b'], 2)).toThrow(/has no b/);
  });
});
