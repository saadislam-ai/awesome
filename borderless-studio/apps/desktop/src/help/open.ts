/**
 * Open the help panel from anywhere, at an entry if one is given:
 *   openHelp()            the panel as it was
 *   openHelp('isbn')      the "Words used in this app" entry for ISBN
 * Entry ids are in help/content.ts (helpEntry(id) finds one).
 */
import { useStore } from '../state/store';

export function openHelp(topic?: string): void {
  useStore.getState().openHelp(topic ?? null);
}
