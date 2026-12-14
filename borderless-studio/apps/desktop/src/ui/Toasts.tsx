/**
 * The messages in the bottom right corner (inside the dialog, above its
 * buttons, while a dialog is open, so they never cover them). Each has a Close button; a
 * message with a button ("Undo", "Try again") or technical details keeps
 * them under its text. The time a message stays pauses while the pointer is
 * on it or the focus is in it; failures stay until closed. A click on the
 * text never closes a message, so text can be selected and read.
 *
 * Screen readers hear each new message once: failures at once (as an
 * alert), others when the reader is free.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { useStore, type Toast } from '../state/store';
import { ShowDetails, useMessageSlot } from './kit';

const ICONS = { info: Info, ok: CircleCheck, warn: TriangleAlert, fail: CircleAlert };

/**
 * After a message is closed from the keyboard (a click with detail 0), the focus moves to the Close
 * button of the next message (or the one before), or back to where it was
 * before it came into the messages, never to the top of the page.
 */
function focusAfterClose(box: HTMLElement | null, back: () => HTMLElement | null) {
  if (!box || !box.contains(document.activeElement)) return;
  const all = [...(box.parentElement?.querySelectorAll<HTMLElement>(':scope > .toast') ?? [])];
  const at = all.indexOf(box);
  const next = all[at + 1] ?? all[at - 1];
  const target = next?.querySelector<HTMLElement>('.toast-close') ?? back();
  if (target?.isConnected) target.focus({ preventScroll: true });
}

function ToastView(props: { t: Toast; back: () => HTMLElement | null }) {
  const { t } = props;
  const box = useRef<HTMLDivElement>(null);
  const dismiss = useStore((s) => s.dismissToast);
  const pause = useStore((s) => s.pauseToast);
  const resume = useStore((s) => s.resumeToast);
  const toastError = useStore((s) => s.toastError);
  const hover = useRef(false);
  const focus = useRef(false);
  const Icon = ICONS[t.kind];
  const settle = () => {
    if (hover.current || focus.current) pause(t.id);
    else resume(t.id);
  };
  return (
    <div
      ref={box}
      className={`toast ${t.kind}`}
      onMouseEnter={() => { hover.current = true; settle(); }}
      onMouseLeave={() => { hover.current = false; settle(); }}
      onFocus={() => { focus.current = true; settle(); }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          focus.current = false;
          settle();
        }
      }}
    >
      <div className="toast-row">
        <Icon size={15} className="toast-icon" aria-hidden="true" />
        <div className="toast-text selectable">{t.text}</div>
        <button type="button" className="btn ghost icon small toast-close" aria-label="Close" title="Close" onClick={(e) => { if (e.detail === 0) focusAfterClose(box.current, props.back); dismiss(t.id); }}>
          <X size={14} />
        </button>
      </div>
      {(t.action || t.details) && (
        <div className="toast-foot">
          {t.action && (
            <button
              type="button"
              className="btn small"
              onClick={(e) => {
                const action = t.action!;
                // Pressed from the keyboard (Enter or Space): keep the focus in a sensible place.
                if (e.detail === 0) focusAfterClose(box.current, props.back);
                dismiss(t.id);
                void (async () => action.run())().catch((e) => toastError(`"${action.label}" did not work.`, e));
              }}
            >
              {t.action.label}
            </button>
          )}
          {t.details && <ShowDetails text={t.details} />}
        </div>
      )}
    </div>
  );
}

/** The two hidden places screen readers listen to, filled with each new message. */
function Announcer(props: { toasts: Toast[] }) {
  const seen = useRef(0);
  const clearing = useRef<number | null>(null);
  const [polite, setPolite] = useState('');
  const [alert, setAlert] = useState('');
  useEffect(() => {
    const fresh = props.toasts.filter((t) => t.id > seen.current);
    if (!fresh.length) return;
    seen.current = Math.max(...fresh.map((t) => t.id));
    const fails = fresh.filter((t) => t.kind === 'fail').map((t) => t.text);
    const others = fresh.filter((t) => t.kind !== 'fail').map((t) => (t.kind === 'warn' ? `Warning: ${t.text}` : t.text));
    if (fails.length) setAlert(fails.join(' '));
    if (others.length) setPolite(others.join(' '));
    // Emptied after a while, so that the same words said again are read again. The timer is
    // kept outside the effect: a message closed meanwhile must not cancel it.
    if (clearing.current !== null) window.clearTimeout(clearing.current);
    clearing.current = window.setTimeout(() => {
      clearing.current = null;
      setAlert('');
      setPolite('');
    }, 8000);
  }, [props.toasts]);
  useEffect(() => () => { if (clearing.current !== null) window.clearTimeout(clearing.current); }, []);
  return (
    <>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{polite}</div>
      <div className="sr-only" role="alert" aria-atomic="true">{alert}</div>
    </>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  // Where the focus was before it came into the messages, to give it back when the last one is closed.
  const before = useRef<HTMLElement | null>(null);
  // While a dialog is open the messages sit inside it, above its buttons, and take part in its keyboard order.
  const slot = useMessageSlot();
  const list = toasts.length > 0 && (
    <section
      className="toasts"
      aria-label="Messages"
      data-modal-free={slot ? undefined : ''}
      onFocus={(e) => {
        const from = e.relatedTarget;
        if (from instanceof HTMLElement && !e.currentTarget.contains(from)) before.current = from;
      }}
    >
      {toasts.map((t) => <ToastView key={t.id} t={t} back={() => before.current} />)}
    </section>
  );
  return (
    <>
      <Announcer toasts={toasts} />
      {slot && list ? createPortal(list, slot) : list}
    </>
  );
}
