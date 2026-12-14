/**
 * Ready?: for each platform and format, what is still left before the
 * upload, from the checks the app already runs, each with a button to the
 * place where it is put right. "Ready to upload" when nothing is left.
 */
import { useEffect, useState } from 'react';
import { CheckCircle2, CircleAlert, Loader2 } from 'lucide-react';
import { leftOutLines, leftOutPlatforms, loadExportResults, loadListing, loadPricing, reachPlan, sourceStamp } from '@borderless/core';
import { useStore } from '../../state/store';
import { saveBookNow } from '../../ui/useBook';
import { PlaceButton } from '../../ui/PreflightList';
import { FailNotice } from '../../ui/kit';
import { describeFailure } from '../../ui/errors';
import { readiness, readyLine, type ReadyBlock } from './readiness';
import { autoPageEstimates, withAutoEstimates } from './pageEstimates';

export function ReadyTab() {
  const project = useStore((s) => s.project)!;
  const specs = useStore((s) => s.specs);
  const buildContext = useStore((s) => s.buildContext);
  const rev = useStore((s) => s.rev);
  const [blocks, setBlocks] = useState<ReadyBlock[] | null>(null);
  const [error, setError] = useState<{ text: string; details: string } | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      await saveBookNow();
      const ctx = await buildContext();
      const settings = await loadPricing(project);
      const [listing, plan, results, stamp] = await Promise.all([
        loadListing(project).catch(() => null),
        autoPageEstimates(project).then((auto) => reachPlan(ctx, withAutoEstimates(settings, auto))).catch(() => null),
        loadExportResults(project),
        sourceStamp(project).catch(() => null),
      ]);
      if (!alive) return;
      setBlocks(readiness({ book: project.book, platforms: ctx.specs.platforms, register: ctx.isbnRegister ?? null, listing, plan, records: results.records, stamp }));
      setError(null);
    })().catch((e) => { if (alive) setError(describeFailure('What is left before the upload could not be worked out.', e)); });
    return () => { alive = false; };
  }, [project, rev, buildContext]);

  const leftOut = leftOutLines(leftOutPlatforms(project.book, specs?.platforms ?? {}));
  const left = blocks?.reduce((n, b) => n + b.items.length, 0) ?? 0;

  return (
    <div className="page-narrow">
      <div className="card">
        <h2>Ready to upload?</h2>
        <p className="dim small" style={{ marginTop: 0 }}>
          For each platform and format: what is still left before you upload, from the checks on Export, Listing, Prices and the book details. Each button opens the place to put it right.
        </p>
        <FailNotice failure={error} />
        {!blocks && !error && <div className="row dim small"><Loader2 size={14} className="spin" /> Looking at the book...</div>}
        {blocks && blocks.length === 0 && <div className="small">No format is set up for a platform yet. Tick the platforms of each format under Book, Formats.</div>}
        {blocks && blocks.length > 0 && (
          <div className="small dim">{left === 0 ? 'Everything is ready to upload.' : `${left} ${left === 1 ? 'thing' : 'things'} left in all.`}</div>
        )}
        {leftOut.map((line) => <div key={line} className="small dim" style={{ marginTop: 4 }}>{line}</div>)}
      </div>
      {blocks?.map((b) => (
        <div key={b.key} className={`card ready-block${b.items.length ? '' : ' done'}`}>
          <div className="row" style={{ gap: 8 }}>
            {b.items.length ? <CircleAlert size={16} color="var(--warn)" /> : <CheckCircle2 size={16} color="var(--ok)" />}
            <h3 className="grow">{b.title}</h3>
          </div>
          <div className="small" style={{ marginTop: 4 }}>{readyLine(b)}</div>
          {b.items.length > 0 && (
            <ol className="ready-left">
              {b.items.map((item, i) => (
                <li key={i}>
                  <span className="dim">{i + 1}.</span>
                  <span className="grow selectable">{item.text}</span>
                  <PlaceButton place={item.place} />
                </li>
              ))}
            </ol>
          )}
        </div>
      ))}
    </div>
  );
}
