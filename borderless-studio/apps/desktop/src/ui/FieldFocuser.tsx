/**
 * Carries out the field part of goTo({ view, tab, field }): waits for the
 * field to be on screen (up to 3 seconds), opens folded sections around it,
 * scrolls it into the middle, puts the cursor in it and outlines it briefly.
 * Fields are found by the `name` of their Field (data-field="...").
 */
import { useEffect } from 'react';
import { useStore } from '../state/store';

export function FieldFocuser() {
  const request = useStore((s) => s.focusRequest);
  const clear = useStore((s) => s.clearFocusRequest);
  useEffect(() => {
    if (!request) return;
    let tries = 0;
    let handle = 0;
    const find = () => {
      const box = document.querySelector<HTMLElement>(`[data-field="${CSS.escape(request.field)}"]`);
      if (!box) {
        if (++tries < 30) handle = window.setTimeout(find, 100);
        else clear();
        return;
      }
      for (let d = box.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
      const control = box.matches('input, select, textarea, button, [contenteditable="true"]')
        ? box
        // A typing control first; a "What is this?" link comes before it in the field's heading.
        : (box.querySelector<HTMLElement>('input:not([type="hidden"]), select, textarea, [contenteditable="true"]') ?? box.querySelector<HTMLElement>('button:not(.help-link)'));
      box.scrollIntoView({ block: 'center' });
      // A heading marked with tabIndex -1 takes the focus itself when it holds no control.
      (control ?? (box.hasAttribute('tabindex') ? box : null))?.focus({ preventScroll: true });
      box.classList.remove('go-to-flash');
      void box.offsetWidth;
      box.classList.add('go-to-flash');
      window.setTimeout(() => box.classList.remove('go-to-flash'), 2200);
      clear();
    };
    handle = window.setTimeout(find, 0);
    return () => window.clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.n]);
  return null;
}
