/**
 * The result of a preflight: a verdict and the list of checks, problems
 * first. A check that can be put right in a field of the app has a button
 * that opens that field (ui/checkPlaces.ts).
 */
import { AlertTriangle, CheckCircle2, CircleAlert, Info } from 'lucide-react';
import { verdictText, type Check, type PreflightReport } from '@borderless/core';
import { useStore } from '../state/store';
import { isSupplied, placeOf, type CheckPlace } from './checkPlaces';

function Icon({ status }: { status: Check['status'] }) {
  if (status === 'fail') return <CircleAlert size={15} color="var(--fail)" aria-label="Problem" />;
  if (status === 'warn') return <AlertTriangle size={15} color="var(--warn)" aria-label="To look at" />;
  if (status === 'info') return <Info size={15} className="dim" aria-label="For information" />;
  return <CheckCircle2 size={15} color="var(--ok)" aria-label="Passed" />;
}

export function PreflightVerdict({ report }: { report: PreflightReport }) {
  const text = verdictText(report);
  if (!report.ready) return <span className="badge fail"><CircleAlert size={12} /> {text}</span>;
  if (report.counts.warn) return <span className="badge warn"><AlertTriangle size={12} /> {text}</span>;
  return <span className="badge ok"><CheckCircle2 size={12} /> {text}</span>;
}

export { isSupplied };

/**
 * The button that opens the place to put a check right. Actions the screen does itself need `onAction`.
 * It looks like the app's other secondary buttons (a raised box with a border), so it reads as something to press.
 */
export function PlaceButton(props: { place: CheckPlace | null; onAction?: (action: NonNullable<CheckPlace['action']>) => void; className?: string }) {
  const goTo = useStore((s) => s.goTo);
  const selectDoc = useStore((s) => s.selectDoc);
  const p = props.place;
  if (!p) return null;
  if (p.action && !props.onAction) return null;
  const press = () => {
    if (p.action) props.onAction!(p.action);
    else if (p.doc) selectDoc(p.doc);
    else if (p.go) goTo(p.go);
  };
  return <button type="button" className={props.className ?? 'btn small where'} onClick={press}>{p.label}</button>;
}

export function PreflightList({ report, collapsed = true, onAction }: { report: PreflightReport; collapsed?: boolean; onAction?: (action: NonNullable<CheckPlace['action']>) => void }) {
  const supplied = isSupplied(report);
  const open = report.checks.filter((c) => c.status === 'fail' || c.status === 'warn');
  const rest = report.checks.filter((c) => c.status !== 'fail' && c.status !== 'warn');
  const row = (c: Check, i: number) => (
    <div key={`${c.id}-${i}`} className={`issue ${c.status === 'pass' ? 'ok' : c.status}`}>
      <Icon status={c.status} />
      <div className="selectable">
        <div><b>{c.title}.</b> {c.detail}</div>
        {c.fix && c.status !== 'pass' && <div className="small dim">What to do: {c.fix}</div>}
      </div>
      <PlaceButton place={placeOf(c, report, { supplied })} onAction={onAction} />
    </div>
  );
  return (
    <div className="issues">
      {open.map(row)}
      {rest.length > 0 && (collapsed && open.length > 0 ? (
        <details>
          <summary className="small dim" style={{ cursor: 'pointer', padding: '6px 2px' }}>{rest.length} other check{rest.length === 1 ? '' : 's'}: passed or for information</summary>
          {rest.map(row)}
        </details>
      ) : collapsed ? (
        <details>
          <summary className="small dim" style={{ cursor: 'pointer', padding: '6px 2px' }}>Show the {rest.length} checks</summary>
          {rest.map(row)}
        </details>
      ) : rest.map(row))}
    </div>
  );
}
