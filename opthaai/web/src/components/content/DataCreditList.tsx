/**
 * Dataset and pretrained weight credits of the About page (see dataCredits.ts
 * for where each field comes from). Every dataset shows its license.
 * By Dr. Saad Islam
 */
import type { DataCredits, DatasetCredit } from './dataCredits.ts'
import { ExternalLink } from './ExternalLink.tsx'

function shortUrl(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '')
}

function CreditCard({ c }: { c: DatasetCredit }) {
  return (
    <li className="rounded-xl border border-navy-100 bg-white p-4 shadow-card sm:p-5" data-testid="dataset-credit">
      <p className="font-semibold text-navy-950">{c.name}</p>
      <p className="mt-1 text-xs font-medium text-navy-600">License: {c.license ?? 'not stated'}</p>
      {c.role ? <p className="mt-2 text-sm text-navy-700">{c.role}.</p> : null}
      {c.usage ? <p className="mt-1 text-sm text-navy-700">{c.usage}.</p> : null}
      {c.note ? (
        <p className="mt-2 rounded-lg bg-risk-possible-bg/70 px-3 py-2 text-xs leading-5 text-navy-800" data-testid="dataset-credit-note">
          <span className="font-semibold">Note:</span> {c.note}
        </p>
      ) : null}
      {c.reference ? <p className="mt-2 text-sm leading-6 text-navy-800">{c.reference}</p> : null}
      {c.url || c.referenceUrl ? (
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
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
        <div key={g.key} className="mt-8" data-testid={`dataset-credits-${g.key}`}>
          <h3 className="text-lg font-semibold">{g.title}</h3>
          <ol className="mt-3 space-y-4">
            {g.credits.map((c, i) => (
              <CreditCard key={`${i}-${c.name}`} c={c} />
            ))}
          </ol>
        </div>
      ))}
      {credits.pretrained.length > 0 ? (
        <div className="mt-8" data-testid="pretrained-credits">
          <h3 className="text-lg font-semibold">Starting weights</h3>
          <p className="mt-1 text-sm text-navy-600">The networks were initialized from these publicly shared pretrained weights.</p>
          <ul className="mt-3 space-y-2 text-[0.95rem]">
            {credits.pretrained.map((p) => (
              <li key={p.name}>
                {p.url ? <ExternalLink href={p.url}>{p.name}</ExternalLink> : <span className="font-medium">{p.name}</span>}
                <span className="text-navy-600">, license: {p.license ?? 'not stated'}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  )
}
