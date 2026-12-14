/** Where the button next to a check sends the owner. */
import { describe, expect, it } from 'vitest';
import type { Check } from '@borderless/core';
import { placeOf } from '../src/ui/checkPlaces';

const where = { kind: 'ebook' as const, formatId: 'ebook', platform: 'kdp' };
const epubcheck = (status: Check['status'], detail: string): Check => ({ id: 'epubcheck', group: 'ebook', title: 'EPUBCheck', status, detail });

describe('the EPUBCheck check', () => {
  it('opens Settings, Tools only when the checker could not run for want of Java', () => {
    const noJava = epubcheck('warn', 'The ebook was made, but it could not be checked. EPUBCheck, the program that checks ebook files the way the stores do, needs Java, and Java was not found on this computer.');
    expect(placeOf(noJava, where)?.go).toEqual({ view: 'settings', field: 'settings.tools' });
  });

  it('has no Settings button for the problems it found in the ebook', () => {
    expect(placeOf(epubcheck('fail', '3 errors found. Amazon KDP refuses files that do not pass.'), where)).toBeNull();
    expect(placeOf(epubcheck('warn', 'EPUBCheck: no errors, 2 warnings.'), where)).toBeNull();
  });

  it('has no button when it did not finish (building again is the fix)', () => {
    expect(placeOf(epubcheck('warn', 'The ebook was made, but EPUBCheck did not finish its check.'), where)).toBeNull();
  });
});
