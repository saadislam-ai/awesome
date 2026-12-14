/**
 * How long a message stays on screen, and how the list of messages grows.
 * Pure functions, tested in apps/desktop/test/toasts.test.ts.
 */

export type ToastKind = 'info' | 'ok' | 'warn' | 'fail';

/** Words in a message. */
export function wordCount(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

/**
 * Milliseconds a message stays, or null for "until it is closed".
 * At least 6 seconds, plus 1 second for every 8 words; 3 seconds more when
 * it offers a button. Failures stay until closed.
 */
export function toastDuration(kind: ToastKind, text: string, opts: { action?: boolean; sticky?: boolean } = {}): number | null {
  if (opts.sticky || kind === 'fail') return null;
  return 6000 + Math.ceil(wordCount(text) / 8) * 1000 + (opts.action ? 3000 : 0);
}

export interface ToastLike {
  id: number;
  kind: ToastKind;
  text: string;
}

/**
 * Add a message to the list. The same message shown again replaces the
 * older copy (so a repeated failure is not stacked), and when more than
 * `max` are open the oldest go, those that are not failures first.
 * Returns the new list and the ids that were taken off.
 */
export function addToList<T extends ToastLike>(list: T[], toast: T, max = 5): { list: T[]; removed: number[] } {
  const removed: number[] = [];
  let next = list.filter((t) => {
    const same = t.kind === toast.kind && t.text === toast.text;
    if (same) removed.push(t.id);
    return !same;
  });
  next = [...next, toast];
  while (next.length > max) {
    const victim = next.find((t) => t.kind !== 'fail' && t.id !== toast.id) ?? next[0];
    removed.push(victim.id);
    next = next.filter((t) => t !== victim);
  }
  return { list: next, removed };
}
