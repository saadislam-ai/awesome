/** Small interface building blocks shared by every screen. */
import {
  Children, cloneElement, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState,
  type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type ReactNode,
} from 'react';
import { X } from 'lucide-react';
import { HelpLink } from '../help/HelpLink';
import { checkNumber, fmtNum, ruleFromLabel, stepNumber, type NumberRule } from './numberRange';

/* ------------------------------------------------------------------ */
/* Keyboard focus helpers                                              */
/* ------------------------------------------------------------------ */

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** Elements inside `box` that Tab can reach, in order. */
export function focusables(box: HTMLElement): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0 && !el.closest('[inert]'));
}

/** The element that had the focus, to give it back when a dialog or menu closes. */
const activeElement = (): HTMLElement | null => (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null);

/** Places that stay usable while a dialog is open: the help panel and the messages. */
const FREE = '[data-modal-free]';

/* ------------------------------------------------------------------ */
/* Modal                                                               */
/* ------------------------------------------------------------------ */

/** Open dialogs, the newest last. Only the newest one answers Escape and keeps the focus. */
const modalStack: HTMLElement[] = [];

/**
 * While a dialog is open, the messages (ui/Toasts.tsx) are shown inside the
 * newest one, between its text and its buttons, so that a message never
 * covers the buttons of a dialog. This is the place they go.
 */
const slotListeners = new Set<() => void>();
const notifySlots = () => { for (const l of slotListeners) l(); };

/** The place for messages in the newest open dialog, or null when no dialog is open. */
export function topMessageSlot(): HTMLElement | null {
  const top = modalStack[modalStack.length - 1];
  return top?.querySelector<HTMLElement>(':scope > .modal-messages') ?? null;
}

/** The place for messages in the newest open dialog, kept up to date as dialogs open and close. */
export function useMessageSlot(): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(topMessageSlot);
  useEffect(() => {
    const listen = () => setSlot(topMessageSlot());
    slotListeners.add(listen);
    listen();
    return () => { slotListeners.delete(listen); };
  }, []);
  return slot;
}

/**
 * A dialog. On open the focus goes to its first field (or its first button,
 * or a field marked autoFocus); Tab and Shift+Tab stay inside it; Escape
 * closes it; on close the focus goes back to what opened it, unless
 * `returnFocus` puts it somewhere better (the text, after "Insert the
 * picture") and returns true.
 */
export function Modal(props: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; returnFocus?: () => boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // Read before the dialog is shown, so a field marked autoFocus does not count as the opener.
  const [opener] = useState(activeElement);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  const returnFocus = useRef(props.returnFocus);
  returnFocus.current = props.returnFocus;

  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    modalStack.push(box);
    notifySlots();
    const top = () => modalStack[modalStack.length - 1] === box;
    if (!box.contains(document.activeElement)) {
      const body = box.querySelector<HTMLElement>('.body');
      const field = body ? focusables(body).find((el) => el.matches('input, select, textarea, [contenteditable="true"]')) : undefined;
      const first = field ?? (body && focusables(body)[0]) ?? focusables(box.querySelector('footer') ?? box)[0] ?? focusables(box)[0];
      (first ?? box).focus({ preventScroll: false });
    }
    const onKey = (e: KeyboardEvent) => {
      if (!top() || e.defaultPrevented) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(FREE)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose.current();
      } else if (e.key === 'Tab') {
        const list = focusables(box);
        if (!list.length) {
          e.preventDefault();
          return;
        }
        const active = document.activeElement;
        const at = list.indexOf(active as HTMLElement);
        if (!box.contains(active) || at === -1) {
          e.preventDefault();
          (e.shiftKey ? list[list.length - 1] : list[0]).focus();
        } else if (e.shiftKey && at === 0) {
          e.preventDefault();
          list[list.length - 1].focus();
        } else if (!e.shiftKey && at === list.length - 1) {
          e.preventDefault();
          list[0].focus();
        }
      }
    };
    // Focus that wanders out of the dialog (a click on the page behind) comes back to it.
    const onFocusIn = (e: FocusEvent) => {
      if (!top()) return;
      const t = e.target;
      if (t instanceof Node && !box.contains(t) && !(t instanceof Element && t.closest(FREE))) (focusables(box)[0] ?? box).focus();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocusIn);
      const i = modalStack.indexOf(box);
      if (i >= 0) modalStack.splice(i, 1);
      notifySlots();
      if (returnFocus.current?.()) return;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div ref={ref} className={`modal${props.wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <header>
          <h2 id={titleId}>{props.title}</h2>
          <button className="btn ghost icon" onClick={props.onClose} aria-label="Close" title="Close">
            <X size={16} />
          </button>
        </header>
        <div className="body">{props.children}</div>
        <div className="modal-messages" />
        {props.footer && <footer>{props.footer}</footer>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Menu                                                                */
/* ------------------------------------------------------------------ */

export interface MenuItem {
  label?: string;
  icon?: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  separator?: boolean;
  heading?: string;
  disabled?: boolean;
  /** A short second line under the label, saying what the choice does. */
  hint?: string;
}

/**
 * A small menu at a point. The first item has the focus; the arrow keys,
 * Home and End move; Enter chooses; Escape (or Tab) closes it and the focus
 * goes back to what opened it.
 */
export function Menu(props: { x: number; y: number; items: MenuItem[]; onClose: () => void; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [opener] = useState(activeElement);
  const items = () => [...(ref.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not([disabled])') ?? [])];
  const close = (giveBack: boolean) => {
    if (giveBack && opener?.isConnected) opener.focus({ preventScroll: true });
    props.onClose();
  };

  useEffect(() => {
    items()[0]?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) props.onClose();
    };
    // Escape still closes a menu opened with the mouse when the focus is somewhere else.
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !ref.current?.contains(document.activeElement)) props.onClose();
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key);
    };
  });

  const onKeyDown = (e: ReactKeyboardEvent) => {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (e.key === 'ArrowDown') next = at < 0 ? 0 : (at + 1) % list.length;
    else if (e.key === 'ArrowUp') next = at <= 0 ? list.length - 1 : at - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = list.length - 1;
    else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
    list[next]?.focus();
  };

  // Keep the menu inside the window.
  const left = Math.max(8, Math.min(props.x, window.innerWidth - 230));
  const top = Math.min(props.y, window.innerHeight - props.items.reduce((h, it) => h + (it.hint ? 46 : 30), 0) - 16);
  return (
    <div className="menu" ref={ref} style={{ left, top: Math.max(8, top) }} role="menu" aria-label={props.label} onKeyDown={onKeyDown}>
      {props.items.map((it, i) =>
        it.separator ? (
          <div className="sep" key={i} role="separator" />
        ) : it.heading ? (
          <div className="heading" key={i} role="presentation">{it.heading}</div>
        ) : (
          <button
            key={i}
            role="menuitem"
            tabIndex={-1}
            className={it.danger ? 'danger' : ''}
            disabled={it.disabled}
            onClick={() => {
              close(true);
              it.onClick?.();
            }}
          >
            {it.icon}
            {it.hint ? (
              <span className="menu-two-lines">
                <span>{it.label}</span>
                <span className="menu-hint">{it.hint}</span>
              </span>
            ) : (
              it.label
            )}
          </button>
        ),
      )}
    </div>
  );
}

/**
 * Lets the keyboard open an element's menu: the Menu key or Shift+F10 calls
 * `open` with a point just under the element. Use as onKeyDown next to an
 * onContextMenu handler.
 */
export function onMenuKey<E extends HTMLElement = HTMLElement>(open: (x: number, y: number) => void) {
  return (e: ReactKeyboardEvent<E>) => {
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault();
      e.stopPropagation();
      const r = e.currentTarget.getBoundingClientRect();
      open(Math.round(r.left + Math.min(24, r.width / 2)), Math.round(r.bottom + 2));
    }
  };
}

/* ------------------------------------------------------------------ */
/* Field                                                               */
/* ------------------------------------------------------------------ */

const join = (...ids: (string | undefined | false)[]) => ids.filter(Boolean).join(' ') || undefined;
const NATIVE = new Set(['input', 'select', 'textarea']);

/**
 * A labelled field. The label is tied to the control: a single input,
 * select or textarea gets the label's id; a component marked with a static
 * `fieldControl = true` gets `id` passed down; anything else is named as a
 * group (and a single text control inside it is labelled too). The hint and
 * the error are read out with the control.
 *
 * `name` lets goTo({ view, tab, field }) find the field and put the cursor
 * in it. `help` adds a "What is this?" link to that help entry.
 */
export function Field(props: {
  label: string;
  hint?: ReactNode;
  /** Shown in red under the field and read out at once. */
  error?: string | null;
  name?: string;
  help?: string;
  className?: string;
  children: ReactNode;
}) {
  const base = useId();
  const labelId = `${base}l`;
  const controlId = `${base}c`;
  const hintId = props.hint ? `${base}h` : undefined;
  const errorId = props.error ? `${base}e` : undefined;
  const describedBy = join(hintId, errorId);
  const ref = useRef<HTMLDivElement>(null);
  const [labelledInside, setLabelledInside] = useState(false);

  const kids = Children.toArray(props.children);
  const only = kids.length === 1 && isValidElement(kids[0]) ? (kids[0] as ReactElement<Record<string, unknown>>) : null;
  const type = only?.type;
  const direct = Boolean(only && (typeof type === 'string' ? NATIVE.has(type) : (type as { fieldControl?: boolean }).fieldControl));
  let control: ReactNode = props.children;
  let htmlFor: string | undefined;
  if (only && direct) {
    htmlFor = (only.props.id as string | undefined) ?? controlId;
    control = cloneElement(only, {
      id: htmlFor,
      'aria-describedby': join(only.props['aria-describedby'] as string | undefined, describedBy),
      'aria-invalid': props.error ? true : only.props['aria-invalid'],
    });
  }

  // Anything else: label the one text control inside, if there is exactly one without a name of its own.
  useLayoutEffect(() => {
    if (direct || !ref.current) return;
    const controls = [...ref.current.querySelectorAll<HTMLElement>('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, textarea')];
    let labelled = false;
    if (controls.length === 1) {
      const c = controls[0];
      const own = c.getAttribute('aria-label') || (c.id && ref.current.ownerDocument.querySelector(`label[for="${CSS.escape(c.id)}"]`));
      const ours = c.getAttribute('aria-labelledby') === labelId;
      if (!own || ours) {
        c.setAttribute('aria-labelledby', labelId);
        if (describedBy) c.setAttribute('aria-describedby', describedBy);
        else c.removeAttribute('aria-describedby');
        if (props.error) c.setAttribute('aria-invalid', 'true');
        else c.removeAttribute('aria-invalid');
        labelled = true;
      }
    }
    if (labelled !== labelledInside) setLabelledInside(labelled);
  });

  const group = !direct && !labelledInside;
  const label = props.label ? <label id={labelId} htmlFor={htmlFor}>{props.label}</label> : null;
  return (
    <div
      ref={ref}
      className={`field${props.error ? ' has-error' : ''}${props.className ? ` ${props.className}` : ''}`}
      data-field={props.name}
      role={group && props.label ? 'group' : undefined}
      aria-labelledby={group && props.label ? labelId : undefined}
      aria-describedby={group ? describedBy : undefined}
    >
      {props.help ? <div className="field-head">{label}<HelpLink topic={props.help} /></div> : label}
      {control}
      {props.hint && <div className="hint" id={hintId}>{props.hint}</div>}
      {props.error && <div className="field-error" id={errorId} role="alert">{props.error}</div>}
    </div>
  );
}

/**
 * A number field that never applies a value outside its range: while the
 * typed text is out of range the last good value stays in the book and the
 * range is shown under the field ("Type size can be 6 to 30 pt."). Escape
 * puts the last good value back; Up and Down step it. A comma works as the
 * decimal sign.
 */
export function NumberField(props: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  hint?: ReactNode;
  help?: string;
  name?: string;
  /** Words for the range message; taken from the label ("Type size (pt)") when left out. */
  what?: string;
  unit?: string;
  /** Whole numbers only. By default when the step is whole. */
  integer?: boolean;
  disabled?: boolean;
}) {
  const fromLabel = ruleFromLabel(props.label);
  const step = props.step ?? 1;
  const rule: NumberRule = {
    what: props.what ?? fromLabel.what,
    unit: props.unit ?? fromLabel.unit,
    min: props.min,
    max: props.max,
    integer: props.integer ?? Number.isInteger(step),
  };
  const [text, setText] = useState(() => fmtNum(props.value));
  const [error, setError] = useState<string | null>(null);
  const applied = useRef(props.value);

  // A change made elsewhere (a template, a reset) replaces what was typed.
  useEffect(() => {
    if (props.value !== applied.current) {
      applied.current = props.value;
      setText(fmtNum(props.value));
      setError(null);
    }
  }, [props.value]);

  const change = (t: string) => {
    setText(t);
    const r = checkNumber(t, rule);
    if (!r.ok) {
      setError(`${r.error} The book keeps ${fmtNum(props.value)}${rule.unit ? ` ${rule.unit}` : ''} until then.`);
      return;
    }
    setError(null);
    if (r.value !== props.value) {
      applied.current = r.value;
      props.onChange(r.value);
    }
  };

  // Up and Down step the value like a number field, and stay inside the range.
  const stepBy = (dir: 1 | -1) => {
    const r = checkNumber(text, { ...rule, min: undefined, max: undefined, integer: false });
    const from = r.ok ? r.value : props.value;
    change(fmtNum(stepNumber(from, dir, step, props.min, props.max)));
  };

  return (
    <Field label={props.label} hint={props.hint} error={error} name={props.name} help={props.help}>
      <input
        className={`input${error ? ' invalid' : ''}`}
        type="text"
        inputMode="decimal"
        role="spinbutton"
        aria-valuemin={props.min}
        aria-valuemax={props.max}
        aria-valuenow={props.value}
        value={text}
        disabled={props.disabled}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && error) {
            e.preventDefault();
            e.stopPropagation();
            setText(fmtNum(props.value));
            setError(null);
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            stepBy(e.key === 'ArrowUp' ? 1 : -1);
          }
        }}
        onBlur={() => {
          if (!error) setText(fmtNum(props.value));
        }}
      />
    </Field>
  );
}

/* ------------------------------------------------------------------ */
/* Technical details behind a link                                     */
/* ------------------------------------------------------------------ */

/** Copy text to the clipboard. Resolves to false when it could not be copied. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

/**
 * The technical text of a failure, hidden behind "Show details", with a
 * "Copy details" button to send it to whoever helps with the app.
 */
export function ShowDetails(props: { text: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<'' | 'yes' | 'no'>('');
  const boxId = useId();
  if (!props.text) return null;
  return (
    <div className={`show-details${props.className ? ` ${props.className}` : ''}`}>
      <button type="button" className="link-button" aria-expanded={open} aria-controls={boxId} onClick={() => setOpen(!open)}>
        {open ? 'Hide details' : 'Show details'}
      </button>
      {open && (
        <div className="details-box" id={boxId}>
          <pre className="selectable">{props.text}</pre>
          <div className="row">
            <button type="button" className="btn small" onClick={() => void copyText(props.text).then((ok) => setCopied(ok ? 'yes' : 'no'))}>
              Copy details
            </button>
            <span className="small dim" role="status">{copied === 'yes' ? 'Copied.' : copied === 'no' ? 'Could not copy. Select the text and copy it by hand.' : ''}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/** A failure shown on the page: what did not happen and what to do, with the technical text behind "Show details". */
export function FailNotice(props: { failure: { text: string; details: string } | null; small?: boolean; style?: CSSProperties }) {
  if (!props.failure) return null;
  return (
    <div className={`notice fail fail-notice${props.small === false ? '' : ' small'}`} role="alert" style={props.style}>
      <div className="selectable">{props.failure.text}</div>
      <ShowDetails text={props.failure.details} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Small pieces                                                        */
/* ------------------------------------------------------------------ */

export function Seg<T extends string>(props: {
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (v: T) => void;
  /** A name for the whole switch when it has no Field around it. */
  label?: string;
}) {
  return (
    <div className="seg" role="group" aria-label={props.label}>
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={o.value === props.value ? 'on' : ''}
          title={o.title}
          aria-pressed={o.value === props.value}
          aria-label={typeof o.label === 'string' ? undefined : o.title}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const fmtNumber = (n: number) => n.toLocaleString('en-AU');

export function timeAgo(iso: string): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const mins = Math.round((Date.now() - t) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 31) return `${days} day${days === 1 ? '' : 's'} ago`;
  return new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
}
