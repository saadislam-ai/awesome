/** The left rail: the step each button is, the count on Publish and the sign on Export while files are built. */
import { describe, expect, it } from 'vitest';
import { RAIL_STEPS, railNote, railTitle } from '../src/ui/rail';

const idle = { left: null, any: false, building: null };

describe('the steps of the rail', () => {
  it('names the step of the work each button is', () => {
    expect(RAIL_STEPS.write).toBe('Step 1: write the text');
    expect(RAIL_STEPS.book).toBe('Step 2: details and page design');
    expect(RAIL_STEPS.cover).toBe('Step 3: the cover');
    expect(RAIL_STEPS.export).toBe('Step 4: make the files');
    expect(RAIL_STEPS.publish).toBe('Step 5: prices, ISBNs, checklist');
    expect(railTitle('book', railNote('book', idle))).toBe('Step 2: details and page design');
  });
});

describe('the count on Publish', () => {
  it('shows the number of things left, the same as Ready?', () => {
    const note = railNote('publish', { left: 3, any: true, building: null });
    expect(note.badge).toBe('3');
    expect(note.spoken).toBe('3 things left before you upload');
    expect(railTitle('publish', note)).toBe('Step 5: prices, ISBNs, checklist. 3 things left before you upload (see Ready?).');
    expect(railNote('publish', { left: 1, any: true, building: null }).spoken).toBe('1 thing left before you upload');
    expect(railNote('publish', { left: 140, any: true, building: null }).badge).toBe('99+');
  });

  it('shows no number when nothing is left, nothing is known, or no format goes to a platform', () => {
    const ready = railNote('publish', { left: 0, any: true, building: null });
    expect(ready.badge).toBeNull();
    expect(railTitle('publish', ready)).toBe('Step 5: prices, ISBNs, checklist. Ready to upload.');
    expect(railNote('publish', idle)).toEqual({ tip: null, badge: null, spoken: null });
    expect(railNote('publish', { left: 4, any: false, building: null }).badge).toBeNull();
    expect(railNote('cover', { left: 4, any: true, building: null }).badge).toBeNull();
  });
});

describe('the sign on Export while files are built', () => {
  it('says which file of how many is being built', () => {
    const note = railNote('export', { left: null, any: false, building: { index: 3, total: 7 } });
    expect(note.tip).toBe('Building 3 of 7');
    expect(railTitle('export', note)).toBe('Step 4: make the files. Building 3 of 7.');
    expect(railNote('export', { left: null, any: false, building: { index: 0, total: 7 } }).tip).toBe('Building 1 of 7');
    expect(railNote('export', idle).tip).toBeNull();
  });
});

describe('the sign on Write while a document is not saved', () => {
  it('says how many documents are not saved, from any screen', () => {
    const one = railNote('write', { ...idle, unsaved: 1 });
    expect(one).toEqual({ tip: '1 document is not saved. Open Write and press Not saved to try again', badge: '!', spoken: '1 document is not saved' });
    expect(railTitle('write', one)).toBe('Step 1: write the text. 1 document is not saved. Open Write and press Not saved to try again.');
    expect(railNote('write', { ...idle, unsaved: 3 }).spoken).toBe('3 documents are not saved');
    expect(railNote('write', idle)).toEqual({ tip: null, badge: null, spoken: null });
    expect(railNote('book', { ...idle, unsaved: 2 }).badge).toBeNull();
  });
});
