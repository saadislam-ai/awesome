/**
 * The platform rules: where every platform number lives. This card lists the
 * files with their age and sources; the editor checks a file before saving it
 * as your own copy in the library, and can go back to the file that came with
 * the app. Above the text, the numbers that change most (currency rates,
 * printing costs, royalty rates) can be changed in a short form, and mistakes
 * are told in words with their line.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Pencil, Search } from 'lucide-react';
import {
  SPEC_FILES, bundledSpecsDir, inspectSpecFile, joinPath, markVerified, quickCostGroups, quickCosts, quickCurrencies, quickRates, readSpecFile, resetSpecFile, saveSpecFile,
  setQuickNumber, specProblemsInWords, type QuickNumber, type SpecFileInfo,
} from '@borderless/core';
import { useStore } from '../state/store';
import { FailNotice, Modal } from '../ui/kit';
import { specProblemText } from '../ui/errors';

interface Row {
  file: string;
  label: string;
  about: string;
  origin: 'user' | 'bundled';
  info: SpecFileInfo;
}

/** Plain words for the sections of a rules file, as the owner reads them ("Print, inside pages file"). */
const SECTION_WORDS: Record<string, string> = {
  print: 'print', ebook: 'ebook', pricing: 'prices', interiorFile: 'inside pages file', formats: '', languages: 'languages', listing: 'listing',
  fees: 'fees', countries: 'countries', items: 'step',
};

export function sectionName(path: string): string {
  const words = path.split('.').map((part) => {
    const m = part.match(/^(.*)\[(\d+)\]$/);
    const key = m ? m[1] : part;
    const word = key in SECTION_WORDS ? SECTION_WORDS[key] : /^[a-z]/.test(key) ? key.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase() : key;
    return m ? `${word} ${Number(m[2]) + 1}` : word;
  }).filter(Boolean);
  const s = words.join(', ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function Age(props: { info: SpecFileInfo }) {
  const { info } = props;
  if (!info.verifiedOn) return <span className="faint">no date</span>;
  return (
    <>
      {info.verifiedOn}{' '}
      {info.stale
        ? <span className="badge warn"><AlertTriangle size={12} /> {info.monthsOld} months ago: please check again</span>
        : <span className="badge ok">current</span>}
    </>
  );
}

export function SpecFilesCard() {
  const host = useStore((s) => s.host);
  const library = useStore((s) => s.library);
  const specs = useStore((s) => s.specs);
  const toast = useStore((s) => s.toast);
  const toastError = useStore((s) => s.toastError);
  const [rows, setRows] = useState<Row[]>([]);
  const [editing, setEditing] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!library) return;
    const bundled = bundledSpecsDir((await host.paths()).resources);
    const next: Row[] = [];
    for (const f of SPEC_FILES) {
      try {
        const { text, origin } = await readSpecFile(host, bundled, library.specsDir, f.file);
        next.push({ ...f, origin, info: inspectSpecFile(f.file, text) });
      } catch {
        /* a file that is missing altogether is reported by the app at start */
      }
    }
    setRows(next);
  }, [host, library]);
  useEffect(() => { void load(); }, [load]);

  const reload = async () => {
    await useStore.getState().reloadSpecs();
    await load();
  };
  const stale = rows.filter((r) => r.info.stale);

  return (
    <div className="card">
      <div className="row">
        <h2 className="grow" style={{ margin: 0 }} data-field="settings.platformRules" tabIndex={-1}>Platform rules</h2>
        <button className="btn small" onClick={() => void reload().then(() => toast('ok', 'The platform rules were read again.'), (e) => toastError('The platform rules could not be read again.', e))}>Reload</button>
        <button className="btn small" onClick={() => library && void host.mkdirp(library.specsDir).then(() => host.ui?.openPath(library.specsDir))}>Open my copies</button>
      </div>
      <p className="dim small" style={{ marginTop: 6 }}>
        Trim sizes, margins, spine formulas, printing costs, royalty rates, file rules and listing limits all come from these files; nothing is fixed inside the app. When a platform changes a rule, change the number here. Your change is saved as your own copy in the library, and the file that came with the app stays as a fallback.
      </p>
      {stale.length > 0 && (
        <div className="notice warn small">
          <AlertTriangle size={15} />
          <div>{stale.map((r) => r.label).join(', ')}: last checked more than six months ago. Platforms change costs and rules without notice. Open each file, compare it with its sources, correct what changed and press "I checked the sources today".</div>
        </div>
      )}
      {specs?.problems.map((p) => <FailNotice key={p.file} failure={specProblemText(p)} />)}
      <table className="table" style={{ marginTop: 8 }}>
        <thead><tr><th>File</th><th>Last checked</th><th>Sources</th><th>In use</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.file}>
              <td><b>{r.label}</b><div className="small dim">{r.about}</div></td>
              <td style={{ whiteSpace: 'nowrap' }}>
                <Age info={r.info} />
                {r.info.unverified.length > 0 && <div className="small dim" style={{ marginTop: 2, whiteSpace: 'normal' }}>{r.info.unverified.length} part{r.info.unverified.length === 1 ? '' : 's'} not confirmed against an official page yet</div>}
                {!r.info.valid && <div className="small" style={{ color: 'var(--fail)' }}>has errors</div>}
              </td>
              <td>{r.info.sources.length}</td>
              <td>{r.origin === 'user' ? <span className="badge accent">your copy</span> : <span className="badge">came with the app</span>}</td>
              <td className="right"><button className="btn small" onClick={() => setEditing(r.file)}><Pencil size={13} /> Open</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {specs && Object.values(specs.platforms).some((s) => s && s.notes.length) && (
        <details style={{ marginTop: 10 }}>
          <summary className="dim" style={{ cursor: 'pointer' }}>Things to know about these rules</summary>
          {Object.values(specs.platforms).map((s) => s && (
            <div key={s.platform} style={{ marginTop: 8 }}>
              <b>{s.displayName}</b>
              <ul className="selectable" style={{ margin: '4px 0 0 18px', padding: 0 }}>{s.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
            </div>
          ))}
        </details>
      )}
      {editing && <SpecEditor file={editing} onClose={() => setEditing(null)} onSaved={() => void reload()} />}
    </div>
  );
}

function SpecEditor(props: { file: string; onClose: () => void; onSaved: () => void }) {
  const host = useStore((s) => s.host);
  const library = useStore((s) => s.library)!;
  const toast = useStore((s) => s.toast);
  const toastError = useStore((s) => s.toastError);
  const meta = SPEC_FILES.find((f) => f.file === props.file)!;
  // The files are large (over 100 KB), so the text box keeps its own text and is read after a short pause in typing.
  const box = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number | null>(null);
  const [text, setTextState] = useState('');
  const [saved, setSaved] = useState('');
  const setText = (next: string) => {
    if (box.current && box.current.value !== next) box.current.value = next;
    setTextState(next);
  };
  const typed = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setTextState(box.current?.value ?? ''), 250);
  };
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  const [origin, setOrigin] = useState<'user' | 'bundled'>('bundled');
  const [bundled, setBundled] = useState('');

  useEffect(() => {
    void (async () => {
      const dir = bundledSpecsDir((await host.paths()).resources);
      setBundled(dir);
      const res = await readSpecFile(host, dir, library.specsDir, props.file);
      setText(res.text);
      setSaved(res.text);
      setOrigin(res.origin);
    })().catch((e) => toastError('This rules file could not be opened.', e));
  }, [host, library, props.file, toastError]);

  const info = inspectSpecFile(props.file, text || '{}');
  const problems = useMemo(() => (info.valid ? [] : specProblemsInWords(text || '{}', info.errors)), [info.valid, info.errors, text]);
  const changed = text !== saved;

  /** Select a line of the text and scroll it into view. */
  const showLine = (line: number) => {
    const el = box.current;
    if (!el) return;
    const value = el.value;
    let start = 0;
    for (let l = 1; l < line && start >= 0; l++) start = value.indexOf('\n', start) + 1;
    const end = value.indexOf('\n', start);
    el.focus();
    el.setSelectionRange(start, end < 0 ? value.length : end);
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 18;
    el.scrollTop = Math.max(0, (line - 4) * lineHeight);
  };

  // Find in the text: Enter or "Next" selects the next place, from the cursor on.
  const [find, setFind] = useState('');
  const [found, setFound] = useState<{ at: number; of: number } | null>(null);
  const findNext = () => {
    const el = box.current;
    const word = find.trim().toLowerCase();
    if (!el || !word) return;
    const hay = el.value.toLowerCase();
    const places: number[] = [];
    for (let at = hay.indexOf(word); at >= 0; at = hay.indexOf(word, at + 1)) places.push(at);
    if (places.length === 0) { setFound({ at: 0, of: 0 }); return; }
    const from = el.selectionEnd ?? 0;
    const k = Math.max(0, places.findIndex((p) => p >= from));
    const pos = places[k] ?? places[0];
    const line = el.value.slice(0, pos).split('\n').length;
    showLine(line);
    el.setSelectionRange(pos, pos + word.length);
    setFound({ at: places.indexOf(pos) + 1, of: places.length });
  };
  const save = async () => {
    try {
      const current = box.current?.value ?? text;
      await saveSpecFile(host, library.specsDir, props.file, current);
      setTextState(current);
      setSaved(current);
      setOrigin('user');
      props.onSaved();
      toast('ok', `${meta.label}: saved as your copy and in use now.`);
    } catch (e) {
      toastError(`${meta.label} was not saved. The rules in use have not changed.`, e);
    }
  };
  const reset = async () => {
    if (!window.confirm(`Go back to the ${meta.label} file that came with the app? Your own copy is deleted.`)) return;
    try {
      await resetSpecFile(host, library.specsDir, props.file);
      const res = await readSpecFile(host, bundled, library.specsDir, props.file);
      setText(res.text);
      setSaved(res.text);
      setOrigin(res.origin);
      props.onSaved();
    } catch (e) {
      toastError(`${meta.label} could not be put back to the file that came with the app.`, e);
    }
  };
  const tryClose = () => {
    if (!changed || window.confirm('Close without saving your changes to this file?')) props.onClose();
  };

  return (
    <Modal
      title={`${meta.label} (${props.file})`} onClose={tryClose} wide
      footer={<>
        {origin === 'user' && <button className="btn" onClick={() => void reset()}>Go back to the file that came with the app</button>}
        <button className="btn" onClick={async () => {
          const target = joinPath(library.specsDir, props.file);
          if (!(await host.exists(target))) await saveSpecFile(host, library.specsDir, props.file, saved);
          await host.ui?.openPath(target);
        }}><ExternalLink size={13} /> Open your copy in a text editor</button>
        <span className="grow" />
        <button className="btn" onClick={tryClose}>Close</button>
        <button className="btn primary" disabled={!changed || !info.valid} onClick={() => void save()}>Save as my copy</button>
      </>}
    >
      <div className="spec-editor">
        <div className="spec-side">
          <div className="small dim">Last checked against the sources</div>
          <div style={{ margin: '2px 0 8px' }}><Age info={info} /></div>
          <button className="btn small" title="Sets the date in the file to today. Do this after you have compared the file with every source below." onClick={() => setText(markVerified(props.file, box.current?.value ?? text))}><CheckCircle2 size={13} /> I checked the sources today</button>
          <div className="small dim" style={{ marginTop: 14 }}>Sources ({info.sources.length})</div>
          <div className="spec-sources">
            {info.sources.map((s, i) => <button key={i} className="btn ghost small" title={s.url} onClick={() => void host.ui?.openExternal(s.url)}><ExternalLink size={12} /> {s.title}</button>)}
          </div>
          {info.unverified.length > 0 && (
            <>
              <div className="small dim" style={{ marginTop: 14 }}>Not confirmed yet ({info.unverified.length})</div>
              <ul className="small selectable" style={{ margin: '4px 0 0 16px', padding: 0 }}>
                {info.unverified.map((u) => <li key={u.path} title={`In the text: ${u.path}`}>{sectionName(u.path)}{u.note ? `: ${u.note}` : ''}</li>)}
              </ul>
            </>
          )}
        </div>
        <div className="spec-main">
          {text && info.valid && <QuickForm file={props.file} text={text} onChange={(next) => setText(next)} />}
          <div className="spec-find" role="search">
            <Search size={14} aria-hidden="true" />
            <input
              className="input small" type="search" placeholder="Find in the text" aria-label="Find in the text" value={find}
              onChange={(e) => { setFind(e.target.value); setFound(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); findNext(); } }}
            />
            <button type="button" className="btn small" disabled={!find.trim()} onClick={findNext}>Next</button>
            {found && <span className="small dim" role="status">{found.of === 0 ? 'Not found.' : `${found.at} of ${found.of}`}</span>}
          </div>
          <textarea ref={box} className="textarea spec-text" spellCheck={false} defaultValue="" onInput={typed} aria-label={`The text of ${meta.label}`} />
          {info.valid
            ? <div className="small" style={{ color: 'var(--ok)', marginTop: 6 }}><CheckCircle2 size={13} style={{ verticalAlign: -2 }} /> The file is valid{changed ? '. Not saved yet.' : origin === 'user' ? ' and in use (your copy).' : ' (the one that came with the app).'}</div>
            : (
              <div className="notice fail small selectable" style={{ marginTop: 6, display: 'block' }} role="alert">
                <b>{problems.length === 1 ? 'One thing' : `${problems.length} things`} must be fixed before this can be saved:</b>
                <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>
                  {problems.map((p, i) => (
                    <li key={i}>
                      {p.text}
                      {p.line !== null && <>{' '}<button type="button" className="link-button" onClick={() => showLine(p.line!)}>Show line {p.line}</button></>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
        </div>
      </div>
    </Modal>
  );
}

/** A number in a table cell: applied when the cell is left or Enter is pressed, never while it is not a number. A comma works as the decimal sign. */
function NumberCell(props: { label: string; value: number; onApply: (v: number) => void }) {
  const [typed, setTyped] = useState(String(props.value));
  useEffect(() => setTyped(String(props.value)), [props.value]);
  const parsed = Number(typed.trim().replace(',', '.'));
  const bad = typed.trim() === '' || !Number.isFinite(parsed) || parsed < 0;
  const apply = () => { if (!bad && parsed !== props.value) props.onApply(parsed); else if (bad) setTyped(String(props.value)); };
  return (
    <input
      className="input small" inputMode="decimal" aria-label={props.label} value={typed} aria-invalid={bad || undefined}
      onChange={(e) => setTyped(e.target.value)} onBlur={apply}
      onKeyDown={(e) => { if (e.key === 'Enter') apply(); if (e.key === 'Escape') setTyped(String(props.value)); }}
    />
  );
}

/** The numbers that change most, above the text of a rules file. Each change replaces only that number in the text. */
function QuickForm(props: { file: string; text: string; onChange: (next: string) => void }) {
  const toastError = useStore((s) => s.toastError);
  const [type, setType] = useState<'paperback' | 'hardcover'>('paperback');
  const [size, setSize] = useState<'regular' | 'large'>('regular');
  const groups = useMemo(() => (props.file === 'currencies.json' ? [] : quickCostGroups(props.text, type)), [props.file, props.text, type]);
  const [groupIn, setGroup] = useState('');
  const group = groups.some((g) => g.id === groupIn) ? groupIn : groups[0]?.id ?? '';
  const set = (q: QuickNumber, v: number) => {
    try {
      props.onChange(setQuickNumber(props.text, q, v));
    } catch (e) {
      toastError(`${q.label} was not changed.`, e);
    }
  };

  if (props.file === 'currencies.json') {
    const cur = quickCurrencies(props.text);
    if (!cur) return null;
    return (
      <details className="spec-quick" open>
        <summary><b>Currency rates</b> <span className="dim small">(how much of each currency 1 {cur.base} buys)</span></summary>
        <p className="small dim" style={{ margin: '6px 0' }}>Look up today&apos;s rates (for example on your bank&apos;s website), type them here, then press &quot;I checked the sources today&quot; and &quot;Save as my copy&quot;.</p>
        <div className="spec-quick-grid">
          {cur.rows.map((r) => (
            <label key={r.code} className="spec-rate">
              <span>1 {cur.base} =</span>
              <NumberCell label={`${r.code} for 1 ${cur.base}`} value={r.value} onApply={(v) => set(r, v)} />
              <span>{r.code}</span>
            </label>
          ))}
        </div>
      </details>
    );
  }

  if (!['kdp.json', 'ingramspark.json', 'draft2digital.json'].includes(props.file) || groups.length === 0) return null;
  const costs = quickCosts(props.text, type, group, size);
  const rates = quickRates(props.text, type);
  return (
    <details className="spec-quick" open>
      <summary><b>{props.file === 'ingramspark.json' ? 'Printing costs, wholesale discount and fee' : 'Printing costs and royalties'}</b> <span className="dim small">(the numbers that change most)</span></summary>
      <div className="row wrap" style={{ gap: 8, margin: '8px 0' }}>
        <select className="select small" style={{ width: 'auto' }} aria-label="Format" value={type} onChange={(e) => setType(e.target.value as 'paperback' | 'hardcover')}>
          <option value="paperback">Paperback</option>
          <option value="hardcover">Hardcover</option>
        </select>
        <select className="select small" style={{ width: 'auto', maxWidth: '100%' }} aria-label="Ink and paper" value={group} onChange={(e) => setGroup(e.target.value)}>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
        </select>
        <select className="select small" style={{ width: 'auto' }} aria-label="Page size" value={size} onChange={(e) => setSize(e.target.value as 'regular' | 'large')}>
          <option value="regular">Regular page sizes</option>
          <option value="large">Large page sizes</option>
        </select>
      </div>
      {costs.length === 0
        ? <p className="small dim">This platform has no printing cost for this choice.</p>
        : (
          <table className="table small">
            <thead><tr><th>Marketplace</th><th>Pages</th><th>Printing cost per book</th><th>Printing cost per page</th></tr></thead>
            <tbody>
              {costs.map((c, i) => (
                <tr key={i}>
                  <td>{c.marketLabel}</td>
                  <td className="dim">{c.pages}</td>
                  <td><span className="row" style={{ gap: 4 }}><span className="dim">{c.currency}</span><NumberCell label={`Printing cost per book, ${c.marketLabel}, ${c.pages}`} value={c.perBook.value} onApply={(v) => set(c.perBook, v)} /></span></td>
                  <td><span className="row" style={{ gap: 4 }}><span className="dim">{c.currency}</span><NumberCell label={`Printing cost per page, ${c.marketLabel}, ${c.pages}`} value={c.perPage.value} onApply={(v) => set(c.perPage, v)} /></span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      {rates.length > 0 && (
        <table className="table small" style={{ marginTop: 10 }}>
          <thead><tr><th>Marketplace</th><th>What you are paid</th></tr></thead>
          <tbody>
            {rates.map((r) => (
              <tr key={r.market}>
                <td>{r.marketLabel}</td>
                <td>
                  <div className="row wrap" style={{ gap: '4px 14px' }}>
                    {r.numbers.map((n, i) => (
                      <label key={i} className="row" style={{ gap: 4 }}>
                        <span className="dim">{n.label}{n.percent ? ' (%)' : ''}</span>
                        <NumberCell label={`${n.label}, ${r.marketLabel}`} value={n.value} onApply={(v) => set(n, v)} />
                      </label>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}
