/**
 * What the buttons of the left rail say beyond their names: the step of the
 * work each one is (shown when the pointer rests on it), the number of things
 * left before the upload on Publish, a build running on Export, and on Write
 * the documents that could not be saved. Pure, and tested in
 * apps/desktop/test/rail.test.ts.
 */
import type { View } from '../state/store';

/** The rail is the order of work, top to bottom, as the empty Library says. */
export const RAIL_STEPS: Record<View, string> = {
  library: 'All your books',
  write: 'Step 1: write the text',
  book: 'Step 2: details and page design',
  cover: 'Step 3: the cover',
  export: 'Step 4: make the files',
  publish: 'Step 5: prices, ISBNs, checklist',
  settings: 'Settings',
};

export interface RailState {
  /** Things left before the upload for the open book (the Ready? count); null while not known. */
  left: number | null;
  /** At least one format is set up for a platform. */
  any: boolean;
  /** The build running on Export, if any. */
  building: { index: number; total: number } | null;
  /** Documents of the open book whose last save failed (state/failedSaves.ts). */
  unsaved?: number;
}

export interface RailNote {
  /** Added to the tooltip. */
  tip: string | null;
  /** The small number on the button. */
  badge: string | null;
  /** Read out by screen readers after the name. */
  spoken: string | null;
}

export function railNote(id: View, state: RailState): RailNote {
  if (id === 'write' && state.unsaved) {
    const text = state.unsaved === 1 ? '1 document is not saved' : `${state.unsaved} documents are not saved`;
    return { tip: `${text}. Open Write and press Not saved to try again`, badge: '!', spoken: text };
  }
  if (id === 'export' && state.building) {
    const text = `Building ${Math.max(1, state.building.index)} of ${state.building.total}`;
    return { tip: text, badge: null, spoken: text };
  }
  if (id === 'publish' && state.left !== null && state.any) {
    if (state.left === 0) return { tip: 'Ready to upload', badge: null, spoken: 'ready to upload' };
    const things = `${state.left} ${state.left === 1 ? 'thing' : 'things'} left before you upload`;
    return { tip: `${things} (see Ready?)`, badge: state.left > 99 ? '99+' : String(state.left), spoken: things };
  }
  return { tip: null, badge: null, spoken: null };
}

/** The whole tooltip of a rail button. */
export function railTitle(id: View, note: RailNote): string {
  return note.tip ? `${RAIL_STEPS[id]}. ${note.tip}.` : RAIL_STEPS[id];
}
