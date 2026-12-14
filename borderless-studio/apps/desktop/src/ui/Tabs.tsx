/**
 * A row of tabs at the top of a screen (Book, Publish), as screen readers
 * expect tabs to work: the row is one stop for Tab; Left and Right (and Home
 * and End) move to the next tab and open it; the part below is named by its
 * tab (tabPanel).
 */
import { useRef, type KeyboardEvent } from 'react';

export interface TabItem<T extends string> {
  id: T;
  label: string;
}

export function TabRow<T extends string>(props: {
  /** A name for the row, read out with it ("Book"). */
  label: string;
  /** A short word that keeps the ids of this row apart from another's. */
  name: string;
  tabs: readonly TabItem<T>[];
  value: T;
  onChange(tab: T): void;
}) {
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = props.tabs.length;
    const at = props.tabs.findIndex((t) => t.id === props.value);
    const next = e.key === 'ArrowRight' ? (at + 1) % n : e.key === 'ArrowLeft' ? (at - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    const tab = props.tabs[next];
    props.onChange(tab.id);
    buttons.current.get(tab.id)?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={props.label} onKeyDown={onKeyDown}>
      {props.tabs.map((t) => {
        const on = t.id === props.value;
        return (
          <button
            key={t.id}
            ref={(el) => { if (el) buttons.current.set(t.id, el); else buttons.current.delete(t.id); }}
            type="button"
            role="tab"
            id={`${props.name}-tab-${t.id}`}
            aria-controls={`${props.name}-panel`}
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            className={on ? 'on' : ''}
            onClick={() => props.onChange(t.id)}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

/** The attributes of the part a tab opens: put them on the element around it. */
export function tabPanel(name: string, tab: string): { role: 'tabpanel'; id: string; 'aria-labelledby': string } {
  return { role: 'tabpanel', id: `${name}-panel`, 'aria-labelledby': `${name}-tab-${tab}` };
}
