/**
 * "Fix these before you send anything out": the book checks that matter for
 * anything the publisher copies into a store form or sends to bookshops (a
 * listing sheet, the marketing kit). The same checks as Export, each with a
 * button to the place where it is put right.
 */
import { CircleAlert } from 'lucide-react';
import { bookChecks, usablePlatforms, type Book, type IsbnRegister, type PlatformId, type PlatformSpec, type PreflightReport, type ReachPlan } from '@borderless/core';
import { placeOf, type CheckPlace } from '../../ui/checkPlaces';
import { PlaceButton } from '../../ui/PreflightList';

export interface SendOutProblem {
  /** What is wrong, in words. */
  text: string;
  /** What to do. */
  todo?: string;
  place: CheckPlace | null;
  /** The kind of problem, for the questions asked before sending (author, isbn, title, price). */
  kind: string;
}

/** Checks that are about the book rather than a platform's printing rules. */
const KINDS = new Set(['isbn', 'isbn-reuse', 'title', 'author']);

export function sendOutProblems(book: Book, platforms: Partial<Record<PlatformId, PlatformSpec>>, register: IsbnRegister | null, plan?: ReachPlan | null): SendOutProblem[] {
  const out: SendOutProblem[] = [];
  const seen = new Set<string>();
  for (const format of book.formats) {
    if (!format.enabled) continue;
    const platform = usablePlatforms(book, format, platforms)[0];
    const spec = platform ? platforms[platform] : undefined;
    if (!spec) continue;
    const where: Pick<PreflightReport, 'kind' | 'formatId' | 'platform'> = { kind: format.type === 'ebook' ? 'ebook' : 'interior', formatId: format.id, platform: spec.platform };
    for (const c of bookChecks(spec, book, format, register)) {
      if (c.status !== 'fail' || !KINDS.has(c.id)) continue;
      // The title and author are the same for every format: said once.
      const text = c.id === 'title' || c.id === 'author' ? c.detail : `${format.label || format.id}: ${c.detail}`;
      if (seen.has(text)) continue;
      seen.add(text);
      out.push({ text, todo: c.fix, place: placeOf(c, where), kind: c.id });
    }
  }
  for (const r of plan?.rows ?? []) {
    if (r.price === null || r.minimum === null || r.price >= r.minimum - 1e-9) continue;
    out.push({
      text: `${r.formatLabel}, ${r.marketLabel}: ${r.currency} ${r.price.toFixed(r.decimals)} is below ${r.platformName}'s lowest price of ${r.currency} ${r.minimum.toFixed(r.decimals)}; ${r.platformName} will refuse it.`,
      todo: 'Raise the price, or clear the box to use the lowest price.',
      place: { label: 'Open Publish, Prices', go: { view: 'publish', tab: 'prices' } },
      kind: 'price',
    });
  }
  return out;
}

/** The box above the buttons that make a sheet or a kit. Nothing is shown when all is well. */
export function SendOutChecks({ problems }: { problems: SendOutProblem[] }) {
  if (problems.length === 0) return null;
  return (
    <div className="notice fail sendout" role="status" style={{ display: 'block', marginBottom: 10 }}>
      <div className="row" style={{ gap: 6 }}><CircleAlert size={15} /> <b>Fix these before you send anything out</b></div>
      <div className="issues" style={{ marginTop: 6 }}>
        {problems.map((p, i) => (
          <div key={i} className="issue fail">
            <div className="selectable">
              <div>{p.text}</div>
              {p.todo && <div className="small dim">What to do: {p.todo}</div>}
            </div>
            <PlaceButton place={p.place} />
          </div>
        ))}
      </div>
    </div>
  );
}
