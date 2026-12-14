/**
 * Dataset and pretrained weight credits of the About page (see dataCredits.ts
 * for where each field comes from). Every dataset shows its license. A plain
 * list under a 1.5px ink rule, one dataset per row.
 * By Dr. Saad Islam
 */
import type { DataCredits, DatasetCredit } from './dataCredits.ts'
import { ExternalLink } from './ExternalLink.tsx'

function shortUrl(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '')
}

function CreditItem({ c }: { c: DatasetCredit }) {
  return (
    <li className="border-b border-rule py-4" data-testid="dataset-credit">
      <p className="font-serif text-base leading-snug font-semibold text-ink">{c.name}</p>
      <p className="mt-1 font-sans text-[0.875rem] leading-normal text-ink-3">License: {c.license ?? 'not stated'}</p>
      {c.role ? <p className="mt-2 text-[0.9375rem] leading-[1.55] text-ink-2">{c.role}.</p> : null}
      {c.usage ? <p className="mt-1 text-[0.9375rem] leading-[1.55] text-ink-2">{c.usage}.</p> : null}
      {c.note ? (
        <p className="mt-2 border-l-2 border-rule-strong pl-3 text-[0.9375rem] leading-[1.55] text-ink-2" data-testid="dataset-credit-note">
          <strong className="font-[650] text-ink">Note:</strong> {c.note}
        </p>
      ) : null}
      {c.reference ? <p className="mt-2 text-[0.9375rem] leading-[1.55] text-ink-2">{c.reference}</p> : null}
      {c.url || c.referenceUrl ? (
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-sans text-[0.875rem] leading-normal">
          {c.url ? <ExternalLink href={c.url}>{shortUrl(c.url)}</ExternalLink> : null}
          {c.referenceUrl ? <ExternalLink href={c.referenceUrl}>{shortUrl(c.referenceUrl)}</ExternalLink> : null}
        </p>
      ) : null}
    </li>
  )
}

export function DataCreditList({ credits }: { credits: DataCredits }) {
  return (
    <>
      {credits.groups.map((g) => (
        <div key={g.key} className="mt-10" data-testid={`dataset-credits-${g.key}`}>
          <h3 className="type-h3">{g.title}</h3>
          <ol className="mt-3 border-t-[1.5px] border-ink">
            {g.credits.map((c, i) => (
              <CreditItem key={`${i}-${c.name}`} c={c} />
            ))}
          </ol>
        </div>
      ))}
      {credits.pretrained.length > 0 ? (
        <div className="mt-10" data-testid="pretrained-credits">
          <h3 className="type-h3">Starting weights</h3>
          <p className="mt-2 text-[0.9375rem] leading-[1.55] text-ink-2">
            The networks were initialized from these publicly shared pretrained weights.
          </p>
          <ul className="bullets mt-3 text-base">
            {credits.pretrained.map((p) => (
              <li key={p.name}>
                {p.url ? <ExternalLink href={p.url}>{p.name}</ExternalLink> : <span>{p.name}</span>}
                <span className="font-sans text-[0.875rem] text-ink-3">, license: {p.license ?? 'not stated'}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  )
}
