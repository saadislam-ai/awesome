import { describe, expect, it } from 'vitest';
import { checkNumber, fmtNum, rangeMessage, ruleFromLabel, stepNumber } from '../src/ui/numberRange';

describe('number fields', () => {
  const typeSize = { what: 'Type size', unit: 'pt', min: 6, max: 30 };

  it('accepts a value inside the range, with a point or a comma', () => {
    expect(checkNumber('11', typeSize)).toEqual({ ok: true, value: 11 });
    expect(checkNumber(' 10.5 ', typeSize)).toEqual({ ok: true, value: 10.5 });
    expect(checkNumber('10,5', typeSize)).toEqual({ ok: true, value: 10.5 });
    expect(checkNumber('6', typeSize)).toEqual({ ok: true, value: 6 });
    expect(checkNumber('30', typeSize)).toEqual({ ok: true, value: 30 });
  });

  it('refuses what the audit typed, and empty or half typed text, with the range as the message', () => {
    expect(checkNumber('1', typeSize)).toEqual({ ok: false, error: 'Type size can be 6 to 30 pt.' });
    expect(checkNumber('0', { what: 'Line height', min: 1, max: 2.2 })).toEqual({ ok: false, error: 'Line height can be 1 to 2.2.' });
    expect(checkNumber('', typeSize).ok).toBe(false);
    expect(checkNumber('-', typeSize).ok).toBe(false);
    expect(checkNumber('abc', typeSize).ok).toBe(false);
    expect(checkNumber('1e3', typeSize).ok).toBe(false);
  });

  it('asks for whole numbers where only whole numbers make sense', () => {
    const lines = { what: 'Lines taken by a scene break', min: 1, max: 5, integer: true };
    expect(checkNumber('2', lines)).toEqual({ ok: true, value: 2 });
    expect(checkNumber('2.5', lines)).toEqual({ ok: false, error: 'Lines taken by a scene break can be a whole number from 1 to 5.' });
  });

  it('words a range with only one end', () => {
    expect(rangeMessage({ what: 'Pages', min: 1, integer: true })).toBe('Pages must be a whole number 1 or more.');
    expect(rangeMessage({ what: 'Discount', unit: '%', max: 80 })).toBe('Discount must be 80 % or less.');
  });

  it('reads what and unit from a field label', () => {
    expect(ruleFromLabel('Type size (pt)')).toEqual({ what: 'Type size', unit: 'pt' });
    expect(ruleFromLabel('Indent (em)')).toEqual({ what: 'Indent', unit: 'em' });
    expect(ruleFromLabel('Line height')).toEqual({ what: 'Line height' });
    expect(ruleFromLabel('Name for sorting (Surname, Given)')).toEqual({ what: 'Name for sorting (Surname, Given)' });
    expect(fmtNum(0.30000000000000004)).toBe('0.3');
  });
});

describe('the arrow keys in a number field', () => {
  it('move one whole step from a value on a step', () => {
    expect(stepNumber(12, 1, 0.25)).toBe(12.25);
    expect(stepNumber(12, -1, 0.25)).toBe(11.75);
    expect(stepNumber(3, 1, 1)).toBe(4);
    expect(stepNumber(1.1, 1, 0.1)).toBe(1.2);
  });

  it('go to the nearest step on that side from a value between steps, never skipping one', () => {
    expect(stepNumber(11.3, 1, 0.25)).toBe(11.5);
    expect(stepNumber(11.3, -1, 0.25)).toBe(11.25);
    expect(stepNumber(11.125, 1, 0.25)).toBe(11.25);
    expect(stepNumber(2.5, 1, 1)).toBe(3);
    expect(stepNumber(2.5, -1, 1)).toBe(2);
  });

  it('stay inside the range', () => {
    expect(stepNumber(30, 1, 0.5, 6, 30)).toBe(30);
    expect(stepNumber(29.9, 1, 0.5, 6, 30)).toBe(30);
    expect(stepNumber(6, -1, 0.5, 6, 30)).toBe(6);
    expect(stepNumber(0, -1, 1, 0, 8)).toBe(0);
  });
});
