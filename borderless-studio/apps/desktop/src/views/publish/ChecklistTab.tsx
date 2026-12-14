/** Publishing checklist: the steps for this book's formats and platforms, including Australian legal deposit. */
import { useEffect, useState } from 'react';
import { CheckCircle2, CircleAlert, ExternalLink, Info, Loader2 } from 'lucide-react';
import {
  bundledSpecsDir, checklistFor, isoDate, leftOutLines, leftOutPlatforms, loadChecklist, loadChecklistState, saveChecklistState, usablePlatforms,
  type ChecklistFile, type ChecklistState,
} from '@borderless/core';
import { useStore } from '../../state/store';
import { markPending, trackSave } from '../../state/saving';
import { HelpLink } from '../../help/HelpLink';
import { saveBookNow } from '../../ui/useBook';
import { PlaceButton } from '../../ui/PreflightList';
import { appSteps, isbnsAssigned } from './readiness';
import { loadReadiness, showReadyCount, type ReadinessResult } from './readyLoad';

/** Checklist steps that have a word explained in the help. */
const STEP_HELP: Record<string, string> = {
  'isbn-assign': 'isbn',
  'isbn-register': 'isbn',
  barcode: 'barcode',
  'kdp-expanded-off': 'expanded-distribution',
};

const GROUPS: Record<string, string> = {
  isbn: 'ISBN', general: 'Before you upload', kdp: 'Amazon KDP', ingramspark: 'IngramSpark', draft2digital: 'Draft2Digital', 'legal-deposit': 'Legal deposit in Australia',
};
const ORDER = ['isbn', 'general', 'kdp', 'ingramspark', 'draft2digital', 'legal-deposit'];

export function ChecklistTab() {
  const project = useStore((s) => s.project)!;
  const host = useStore((s) => s.host);
  const library = useStore((s) => s.library);
  const specs = useStore((s) => s.specs);
  const rev = useStore((s) => s.rev);
  const buildContext = useStore((s) => s.buildContext);
  const [file, setFile] = useState<ChecklistFile | null>(null);
  const [state, setState] = useState<ChecklistState | null>(null);
  // The same checks as the Ready? tab, for the steps the app ticks itself. Nothing is built.
  const [ready, setReady] = useState<ReadinessResult | null | 'failed'>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        saveBookNow();
        const found = await loadReadiness(await buildContext());
        if (!alive) return;
        setReady(found);
        showReadyCount(project.dir, found.blocks);
      } catch {
        if (alive) setReady('failed');
      }
    })();
    return () => { alive = false; };
  }, [project, rev, buildContext]);

  useEffect(() => {
    void host.paths().then((p) => loadChecklist(host, bundledSpecsDir(p.resources), library?.specsDir)).then(setFile);
    void loadChecklistState(project).then(setState);
  }, [host, library, project]);

  if (!file || !state) return <div className="dim">{file === null && state ? 'The publishing checklist is missing from the platform rules that came with the app. Install the app again to put it back.' : 'Opening the checklist...'}</div>;
  // Steps for a platform that does not accept the book's language for a format are left out (no KDP steps for a Bangla paperback).
  const book = project.book;
  const platforms = specs?.platforms ?? {};
  const items = checklistFor(file, { language: book.language, formats: book.formats.map((f) => ({ ...f, platforms: specs ? usablePlatforms(book, f, platforms) : f.platforms })) });
  const leftOut = leftOutLines(leftOutPlatforms(book, platforms));
  const toggle = (id: string, done: boolean) => {
    const next = structuredClone(state);
    if (done) next.done[id] = isoDate(new Date());
    else delete next.done[id];
    setState(next);
    // Shown by the saved sign in the top bar.
    markPending('checklist');
    const save = () => void trackSave('checklist', saveChecklistState(project, next), { what: 'Your tick on the checklist could not be saved.', retry: save });
    save();
  };
  const checked = ready && ready !== 'failed' ? ready : null;
  const steps = checked ? appSteps(checked.blocks, checked.listing, checked.plan) : [];
  // A step of the list that the app confirms is ticked for you, and cannot be unticked by hand while it holds.
  const byApp = (id: string) => id === 'isbn-assign' && checked !== null && isbnsAssigned(book, checked.blocks);
  const isDone = (id: string) => byApp(id) || Boolean(state.done[id]);
  const doneCount = items.filter((i) => isDone(i.id)).length + steps.filter((s) => s.done).length;
  const total = items.length + steps.length;
  const groups = [...new Set([...ORDER, ...items.map((i) => i.group)])].filter((g) => items.some((i) => i.group === g));

  return (
    <div className="page-narrow">
      <div className="row" style={{ marginBottom: 10 }}>
        <span className="badge accent">{doneCount} of {total} steps done</span>
        <span className="small dim">Last checked against official pages on {file.lastVerified}. Steps that could not be confirmed are marked.</span>
      </div>
      {leftOut.map((line) => <div key={line} className="small dim" style={{ marginBottom: 8 }}>{line}</div>)}
      <div className="card">
        <h2>Checked by the app</h2>
        <p className="small dim" style={{ marginTop: 0 }}>The app ticks these steps itself, from the same checks as the Ready? tab. They are checked again each time this tab is opened.</p>
        {ready === null && <div className="row small dim"><Loader2 size={13} className="spin" /> Checking the book...</div>}
        {ready === 'failed' && <div className="small dim">The app could not check these steps just now. The Ready? tab says what is left.</div>}
        {steps.map((s) => (
          <div key={s.id} className="check-item app-step">
            <input type="checkbox" checked={s.done} disabled aria-label={`${s.title} (checked by the app)`} />
            <div className="grow">
              <div style={{ textDecoration: s.done ? 'line-through' : undefined, opacity: s.done ? 0.6 : 1 }}><b>{s.title}</b></div>
              <div className="small app-checked selectable">{s.done ? <CheckCircle2 size={12} aria-hidden="true" /> : <CircleAlert size={12} aria-hidden="true" className="app-left" />} {s.done ? 'Done: checked by the app.' : `Checked by the app. ${s.detail}`}</div>
            </div>
            {!s.done && <PlaceButton place={s.place} />}
          </div>
        ))}
      </div>
      {groups.map((g) => (
        <div className="card" key={g}>
          <h2>{GROUPS[g] ?? g}</h2>
          {items.filter((i) => i.group === g).map((item) => (
            <div key={item.id} className="check-item">
              <input type="checkbox" checked={isDone(item.id)} disabled={byApp(item.id)} onChange={(e) => toggle(item.id, e.target.checked)} aria-label={byApp(item.id) ? `${item.title} (checked by the app)` : item.title} />
              <div className="grow">
                <div style={{ textDecoration: isDone(item.id) ? 'line-through' : undefined, opacity: isDone(item.id) ? 0.6 : 1 }}><b>{item.title}</b></div>
                <div className="small dim selectable">{item.detail}</div>
                {STEP_HELP[item.id] && <HelpLink topic={STEP_HELP[item.id]} />}
                {item._meta && !item._meta.verified && <div className="small" style={{ color: 'var(--warn)' }}><Info size={11} style={{ verticalAlign: -1 }} /> Not confirmed on an official page{item._meta.note ? `: ${item._meta.note}` : '.'}</div>}
                {byApp(item.id)
                  ? <div className="small app-checked"><CheckCircle2 size={12} aria-hidden="true" /> Done: checked by the app. Every format has an ISBN of its own.</div>
                  : state.done[item.id] && <div className="small faint">Done on {state.done[item.id]}</div>}
              </div>
              {item.url && <button className="btn small" onClick={() => void host.ui?.openExternal(item.url!)}><ExternalLink size={12} /> Open</button>}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
