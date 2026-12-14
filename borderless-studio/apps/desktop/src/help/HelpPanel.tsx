/**
 * The Help panel on the right: "Getting started", "Keyboard shortcuts" and
 * "Words used in this app", with one search box over all three. It sits
 * beside the work instead of covering it. Opened with the Help button in
 * the left rail, Ctrl + / (Cmd + / on a Mac), F1, or openHelp(topic) from
 * help/open.ts; closed with Escape or its Close button.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, Search, X } from 'lucide-react';
import { useStore } from '../state/store';
import { HELP_PARTS, helpEntry, type HelpEntry, type HelpGo, type HelpPart, type ShortcutEntry } from './content';
import { searchHelp } from './search';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

function GoButton(props: { go: HelpGo }) {
  const goTo = useStore((s) => s.goTo);
  const toast = useStore((s) => s.toast);
  const hasBook = useStore((s) => Boolean(s.project));
  const needsBook = props.go.view !== 'library' && props.go.view !== 'settings';
  return (
    <button
      type="button"
      className="btn small"
      onClick={() => {
        if (needsBook && !hasBook) toast('info', 'Open a book in the Library first, then press this button again.');
        else goTo(props.go);
      }}
    >
      {props.go.label} <ArrowRight size={13} aria-hidden="true" />
    </button>
  );
}

function EntryView(props: { e: HelpEntry; flash: boolean }) {
  const { e } = props;
  return (
    <section id={`help-${e.id}`} className={`help-entry${props.flash ? ' flash' : ''}`} aria-labelledby={`help-${e.id}-t`}>
      <h3 id={`help-${e.id}-t`} tabIndex={-1}>{e.title}</h3>
      {e.text.map((p, i) => <p key={i}>{p}</p>)}
      {e.go && e.go.length > 0 && (
        <div className="help-go">
          {e.go.map((g) => <GoButton key={g.label} go={g} />)}
        </div>
      )}
    </section>
  );
}

function KeysView(props: { keys: ShortcutEntry[]; flash: string | null }) {
  const groups: { name: string; keys: ShortcutEntry[] }[] = [];
  for (const k of props.keys) {
    const g = groups.find((x) => x.name === k.group);
    if (g) g.keys.push(k);
    else groups.push({ name: k.group, keys: [k] });
  }
  const first = isMac ? 'Mac' : 'Windows';
  const second = isMac ? 'Windows' : 'Mac';
  return (
    <>
      {groups.map((g) => (
        <section key={g.name} className="help-keys">
          <h3>{g.name}</h3>
          <table className="table">
            <thead>
              <tr><th>What it does</th><th>{first}</th><th>{second}</th></tr>
            </thead>
            <tbody>
              {g.keys.map((k) => (
                <tr key={k.id} id={`help-${k.id}`} className={props.flash === k.id ? 'flash' : ''}>
                  <td><span id={`help-${k.id}-t`} tabIndex={-1}>{k.action}</span></td>
                  <td className="keys">{isMac ? k.mac : k.win}</td>
                  <td className="keys">{isMac ? k.win : k.mac}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </>
  );
}

/** Rendered only while the panel is open. */
export function HelpPanel() {
  const help = useStore((s) => s.help);
  const closeHelp = useStore((s) => s.closeHelp);
  const [part, setPart] = useState<HelpPart>('start');
  const [query, setQuery] = useState('');
  const [flash, setFlash] = useState<string | null>(null);
  const panel = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const listId = useId();
  // What had the focus before the panel opened, to give it back on close.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null));

  // Every openHelp(): show the entry asked for, or put the cursor in the search box.
  useEffect(() => {
    const entry = help.topic ? helpEntry(help.topic) : undefined;
    if (!entry) {
      search.current?.focus();
      return;
    }
    setQuery('');
    setPart(entry.part);
    setFlash(entry.id);
    const show = window.setTimeout(() => {
      const el = document.getElementById(`help-${entry.id}`);
      el?.scrollIntoView({ block: 'start' });
      document.getElementById(`help-${entry.id}-t`)?.focus({ preventScroll: true });
    }, 20);
    const off = window.setTimeout(() => setFlash(null), 2400);
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(off);
    };
  }, [help.n, help.topic]);

  // On close the focus goes back where it was.
  useEffect(() => () => {
    const active = document.activeElement;
    if ((!active || active === document.body) && opener?.isConnected) opener.focus({ preventScroll: true });
  }, [opener]);

  const results = searchHelp(query);
  const found = results.start.length + results.keys.length + results.words.length;
  const searching = query.trim() !== '';
  const close = () => {
    closeHelp();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  };

  return (
    <aside
      ref={panel}
      className="help-panel"
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      data-modal-free=""
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
    >
      <header className="help-head">
        <h2 id={titleId}>Help</h2>
        <button type="button" className="btn ghost icon" aria-label="Close help" title="Close help (Escape)" onClick={close}>
          <X size={16} />
        </button>
      </header>
      <div className="help-search">
        <Search size={14} aria-hidden="true" />
        <input
          ref={search}
          className="input"
          type="search"
          placeholder="Search the help"
          aria-label="Search the help"
          aria-controls={listId}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="sr-only" role="status">{searching ? `${found} found` : ''}</div>
      {!searching && (
        <div className="help-tabs" role="tablist" aria-label="Parts of the help">
          {HELP_PARTS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              id={`help-tab-${p.id}`}
              aria-selected={part === p.id}
              aria-controls={listId}
              className={part === p.id ? 'on' : ''}
              onClick={() => setPart(p.id)}
              onKeyDown={(e) => {
                const i = HELP_PARTS.findIndex((x) => x.id === p.id);
                const next = e.key === 'ArrowRight' ? (i + 1) % HELP_PARTS.length : e.key === 'ArrowLeft' ? (i + HELP_PARTS.length - 1) % HELP_PARTS.length : -1;
                if (next >= 0) {
                  e.preventDefault();
                  setPart(HELP_PARTS[next].id);
                  document.getElementById(`help-tab-${HELP_PARTS[next].id}`)?.focus();
                }
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}
      <div className="help-body" id={listId} role={searching ? undefined : 'tabpanel'} aria-labelledby={searching ? undefined : `help-tab-${part}`}>
        {searching ? (
          found === 0 ? (
            <p className="dim">Nothing in the help matches "{query.trim()}". Try another word, or fewer words.</p>
          ) : (
            <>
              {results.start.length > 0 && <h2 className="help-part">Getting started</h2>}
              {results.start.map((e) => <EntryView key={e.id} e={e} flash={flash === e.id} />)}
              {results.keys.length > 0 && <h2 className="help-part">Keyboard shortcuts</h2>}
              {results.keys.length > 0 && <KeysView keys={results.keys} flash={flash} />}
              {results.words.length > 0 && <h2 className="help-part">Words used in this app</h2>}
              {results.words.map((e) => <EntryView key={e.id} e={e} flash={flash === e.id} />)}
            </>
          )
        ) : part === 'keys' ? (
          <KeysView keys={results.keys} flash={flash} />
        ) : (
          (part === 'start' ? results.start : results.words).map((e) => <EntryView key={e.id} e={e} flash={flash === e.id} />)
        )}
      </div>
    </aside>
  );
}
