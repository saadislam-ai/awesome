/**
 * The small sign at the right end of a top bar that says whether the
 * changes made on the screen are written: "Saving...", "Saved", or a red
 * "Not saved" that opens the reason, what to do and "Try again".
 *
 * Any screen can show it with one line: <SaveSign />. It follows every save
 * registered with state/saving.ts (markPending and trackSave).
 */
import { useEffect, useRef, useState } from 'react';
import { Check, CircleAlert, LoaderCircle } from 'lucide-react';
import { useSaving } from '../state/saving';
import { ShowDetails } from './kit';

export function SaveSign() {
  const saving = useSaving((s) => Object.keys(s.pending).length > 0);
  const failure = useSaving((s) => s.failure);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const sign = useRef<HTMLSpanElement>(null);
  // True while focus is on the "Not saved" sign or its box. When the sign changes to "Saved" (for example after
  // "Try again"), focus would otherwise fall to the page; it stays on the sign instead.
  const hadFocus = useRef(false);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', down);
    return () => window.removeEventListener('mousedown', down);
  }, [open]);
  useEffect(() => {
    if (failure) return;
    setOpen(false);
    if (hadFocus.current) {
      hadFocus.current = false;
      const now = document.activeElement;
      if (!now || now === document.body) sign.current?.focus();
    }
  }, [failure]);

  if (failure) {
    return (
      <div
        className="save-sign-wrap"
        ref={wrap}
        onFocus={() => { hadFocus.current = true; }}
        onBlur={(e) => { if (e.relatedTarget && !wrap.current?.contains(e.relatedTarget as Node)) hadFocus.current = false; }}
      >
        <button
          ref={button}
          type="button"
          className="save-sign fail"
          aria-expanded={open}
          aria-haspopup="dialog"
          title="A change was not saved. Press to see why and what to do."
          onClick={() => setOpen(!open)}
        >
          <CircleAlert size={14} aria-hidden="true" /> Not saved
        </button>
        {open && (
          <div
            className="save-pop"
            role="dialog"
            aria-label="Not saved"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
                button.current?.focus();
              }
            }}
          >
            <p className="selectable">{failure.text}</p>
            <div className="row">
              {failure.retry && (
                <button
                  type="button"
                  className="btn small primary"
                  autoFocus
                  onClick={() => {
                    setOpen(false);
                    button.current?.focus();
                    failure.retry?.();
                  }}
                >
                  Try again
                </button>
              )}
            </div>
            <ShowDetails text={failure.details} />
          </div>
        )}
      </div>
    );
  }
  if (saving) {
    return (
      <span ref={sign} tabIndex={-1} className="save-sign" title="Your latest change is being written to the book's folder.">
        <LoaderCircle size={14} className="spin" aria-hidden="true" /> Saving...
      </span>
    );
  }
  return (
    <span ref={sign} tabIndex={-1} className="save-sign ok" title="Every change on this screen is saved as you make it.">
      <Check size={14} aria-hidden="true" /> Saved
    </span>
  );
}
