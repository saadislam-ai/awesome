/**
 * The New book dialog's choices that come from the platform rules: which
 * platform gets which format when a platform refuses the language, an ebook
 * only book, and the paperback page sizes in groups by who prints them.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { defaultFormats, newBookFormats, pageSizeProblem, paperbackSizeGroups, parsePlatformSpec, planPlatforms, platformsRefusingLanguage } from '../src';

const specsDir = path.resolve(__dirname, '..', '..', '..', 'specs');
const spec = (name: string) => parsePlatformSpec(fs.readFileSync(path.join(specsDir, `${name}.json`), 'utf8')).value!;
const specs = { kdp: spec('kdp'), ingramspark: spec('ingramspark'), draft2digital: spec('draft2digital') };
const ALL = ['kdp', 'ingramspark', 'draft2digital'] as const;

describe('platforms for the language of a new book', () => {
  it('ticks everything for English and says nothing', () => {
    const plan = planPlatforms(specs, 'en-AU', [...ALL]);
    expect(plan).toMatchObject({ paperback: ['kdp', 'ingramspark'], ebook: ['kdp', 'ingramspark', 'draft2digital'], print: true, notes: [] });
    expect(platformsRefusingLanguage(specs, 'en-AU')).toEqual([]);
  });

  it('leaves Amazon KDP out of a Bangla book and says where the book goes instead', () => {
    expect(platformsRefusingLanguage(specs, 'bn')).toEqual(['kdp']);
    // The dialog unticks Amazon KDP, so it plans with the other two.
    const plan = planPlatforms(specs, 'bn', ['ingramspark', 'draft2digital']);
    expect(plan.paperback).toEqual(['ingramspark']);
    expect(plan.ebook).toEqual(['ingramspark', 'draft2digital']);
    expect(plan.notes).toEqual([
      'Amazon KDP does not accept Bangla books, so it is not ticked.',
      'Your paperback goes to IngramSpark, your ebook to IngramSpark and Draft2Digital.',
    ]);
    // Ticked again by hand: it is used, with a warning.
    const anyway = planPlatforms(specs, 'bn', [...ALL], ['kdp']);
    expect(anyway.paperback).toEqual(['kdp', 'ingramspark']);
    expect(anyway.notes[0]).toMatch(/^Amazon KDP does not accept Bangla books, but you have ticked it anyway\./);
  });

  it('keeps Amazon KDP for an Arabic ebook but not for the paperback', () => {
    expect(platformsRefusingLanguage(specs, 'ar')).toEqual([]);
    const plan = planPlatforms(specs, 'ar', [...ALL]);
    expect(plan.paperback).toEqual(['ingramspark']);
    expect(plan.hardcover).toEqual(['ingramspark']);
    expect(plan.ebook).toEqual(['kdp', 'ingramspark', 'draft2digital']);
    expect(plan.notes).toEqual([
      'Amazon KDP does not accept Arabic paperbacks, so it is left out of the paperback.',
      'Your paperback goes to IngramSpark, your ebook to Amazon KDP, IngramSpark and Draft2Digital.',
    ]);
  });

  it('makes an ebook only book when no print platform is left', () => {
    const plan = planPlatforms(specs, 'en-AU', ['draft2digital']);
    expect(plan).toMatchObject({ paperback: [], ebook: ['draft2digital'], print: false });
    expect(newBookFormats(plan)).toEqual([
      { id: 'paperback', platforms: [], enabled: false },
      { id: 'hardcover', platforms: [], enabled: false },
      { id: 'ebook', platforms: ['draft2digital'], enabled: true },
    ]);
    // A Bangla book sent to Amazon KDP alone (then unticked) and Draft2Digital is an ebook only book too.
    expect(planPlatforms(specs, 'bn', ['draft2digital']).print).toBe(false);
  });

  it('sets up no paperback to publish when no print platform is ticked', () => {
    const formats = defaultFormats('5.5x8.5', 'cream', ['draft2digital']);
    expect(formats.find((f) => f.id === 'paperback')).toMatchObject({ enabled: false, platforms: [] });
    expect(formats.find((f) => f.id === 'ebook')).toMatchObject({ enabled: true, platforms: ['draft2digital'] });
    expect(defaultFormats('6x9', 'white', ['kdp']).find((f) => f.id === 'paperback')).toMatchObject({ enabled: true, platforms: ['kdp'] });
  });
});

describe('paperback page sizes', () => {
  it('groups the sizes by who prints them, with short labels', () => {
    const groups = paperbackSizeGroups(specs);
    expect(groups.map((g) => g.label)).toEqual(['Printed by both Amazon KDP and IngramSpark', 'IngramSpark only', 'Amazon KDP only']);
    const both = groups[0].sizes.map((s) => s.label);
    expect(both).toContain('5.5 x 8.5 in');
    expect(both).toContain('6 x 9 in');
    expect(groups[1].sizes.map((s) => s.id)).toContain('4x6');
    expect(groups[2].sizes.map((s) => s.id)).toContain('8.25x6');
    expect(groups.flatMap((g) => g.sizes).find((s) => s.id === '5.83x8.27')!.label).toBe('5.83 x 8.27 in (A5)');
    // Every label is short enough for the box.
    expect(Math.max(...groups.flatMap((g) => g.sizes).map((s) => s.label.length))).toBeLessThanOrEqual(24);
  });

  it('says when a ticked platform does not print the chosen size', () => {
    expect(pageSizeProblem(specs, '5.5x8.5', ['kdp', 'ingramspark'])).toBeNull();
    expect(pageSizeProblem(specs, '4x6', ['kdp', 'ingramspark'])).toBe('Amazon KDP does not print 4 x 6 in paperbacks. Choose a size printed by both, or untick it.');
    expect(pageSizeProblem(specs, '4x6', ['ingramspark'])).toBeNull();
    // Each platform has its own A4 entry: the warning names the other one instead of saying IngramSpark prints no A4.
    expect(pageSizeProblem(specs, '8.27x11.69', ['kdp', 'ingramspark'])).toBe('IngramSpark does not print 8.27 x 11.69 in (A4) paperbacks. Its A4 is 8.268 x 11.693 in, the other A4 entry in the list. Choose a size printed by both, or untick it.');
  });
});
