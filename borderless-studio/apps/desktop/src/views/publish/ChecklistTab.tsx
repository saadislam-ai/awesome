/** Publishing checklist: the steps for this book's editions and platforms, including Australian legal deposit. */
import { useEffect, useState } from 'react';
import { ExternalLink, Info } from 'lucide-react';
import {
  bundledSpecsDir, checklistFor, isoDate, leftOutLines, leftOutPlatforms, loadChecklist, loadChecklistState, saveChecklistState, usablePlatforms,
  type ChecklistFile, type ChecklistState,
} from '@borderless/core';
import { useStore } from '../../state/store';
import { markPending, trackSave } from '../../state/saving';
import { HelpLink } from '../../help/HelpLink';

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
  useStore((s) => s.rev);
  const [file, setFile] = useState<ChecklistFile | null>(null);
  const [state, setState] = useState<ChecklistState | null>(null);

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
  const doneCount = items.filter((i) => state.done[i.id]).length;
  const groups = [...new Set([...ORDER, ...items.map((i) => i.group)])].filter((g) => items.some((i) => i.group === g));

  return (
    <div className="page-narrow">
      <div className="row" style={{ marginBottom: 10 }}>
        <span className="badge accent">{doneCount} of {items.length} steps done</span>
        <span className="small dim">Last checked against official pages on {file.lastVerified}. Steps that could not be confirmed are marked.</span>
      </div>
      {leftOut.map((line) => <div key={line} className="small dim" style={{ marginBottom: 8 }}>{line}</div>)}
      {groups.map((g) => (
        <div className="card" key={g}>
          <h2>{GROUPS[g] ?? g}</h2>
          {items.filter((i) => i.group === g).map((item) => (
            <div key={item.id} className="check-item">
              <input type="checkbox" checked={Boolean(state.done[item.id])} onChange={(e) => toggle(item.id, e.target.checked)} aria-label={item.title} />
              <div className="grow">
                <div style={{ textDecoration: state.done[item.id] ? 'line-through' : undefined, opacity: state.done[item.id] ? 0.6 : 1 }}><b>{item.title}</b></div>
                <div className="small dim selectable">{item.detail}</div>
                {STEP_HELP[item.id] && <HelpLink topic={STEP_HELP[item.id]} />}
                {item._meta && !item._meta.verified && <div className="small" style={{ color: 'var(--warn)' }}><Info size={11} style={{ verticalAlign: -1 }} /> Not confirmed on an official page{item._meta.note ? `: ${item._meta.note}` : '.'}</div>}
                {state.done[item.id] && <div className="small faint">Done on {state.done[item.id]}</div>}
              </div>
              {item.url && <button className="btn small" onClick={() => void host.ui?.openExternal(item.url!)}><ExternalLink size={12} /> Open</button>}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
