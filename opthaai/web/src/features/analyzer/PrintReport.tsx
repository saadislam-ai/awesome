/**
 * Print-only header and footer of the analyzer report (hidden on screen).
 * The header shows the mark, "OpthaAI" and "By Dr. Saad Islam" on one line,
 * then the date and time the report was printed and the model version,
 * under a 1.5px ink rule; the footer repeats the disclaimers and that the
 * models are not for children. The site's running footer adds the byline at
 * the bottom of every printed page.
 * By Dr. Saad Islam
 */
import { useEffect, useRef } from 'react'
import { Logo } from '../../components/layout/Logo.tsx'
import type { Manifest } from '../../lib/manifest.ts'
import { CHILDREN_LINE, DISCLAIMER_TEXT, EMERGENCY_LINE, PRIVACY_LINE } from './copy.ts'

function stamp(d = new Date()): string {
  return d.toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })
}

export function PrintHeader({ manifest }: { manifest: Manifest | null }) {
  const timeRef = useRef<HTMLSpanElement>(null)

  // Refresh the timestamp right before printing (also for Ctrl+P / Cmd+P).
  useEffect(() => {
    const update = () => {
      if (timeRef.current) timeRef.current.textContent = stamp()
    }
    update()
    window.addEventListener('beforeprint', update)
    return () => window.removeEventListener('beforeprint', update)
  }, [])

  return (
    <div className="hidden print:block" data-testid="print-header">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b-[1.5px] border-ink pb-2">
        <p>
          <Logo byline size={22} />
        </p>
        <p className="font-sans text-[0.8125rem] leading-snug text-ink-2">
          Screening report · Printed: <span ref={timeRef} /> · Model version: {manifest?.version ?? 'unknown'} ·
          opthaai.com
        </p>
      </div>
      {manifest?.stub ? (
        <p className="print-exact mt-2 border-l-[3px] border-risk-possible bg-risk-possible-bg px-3 py-1.5 font-sans text-[0.8125rem] font-semibold text-ink">
          Demo models: predictions are random placeholders. Do not use them for any decision.
        </p>
      ) : null}
      <p className="mt-2 font-serif text-[0.875rem] leading-normal text-ink-2">
        <strong className="text-ink">Screening aid, not a diagnosis.</strong> {DISCLAIMER_TEXT}
      </p>
    </div>
  )
}

export function PrintFooter() {
  return (
    <div
      className="hidden border-t-[1.5px] border-ink pt-3 font-serif text-[0.875rem] leading-normal text-ink-2 print:block"
      data-testid="print-footer"
    >
      <p>
        <strong className="text-ink">Emergency:</strong> {EMERGENCY_LINE}
      </p>
      <p className="mt-1">
        <strong className="text-ink">Not a medical device. Not a diagnosis.</strong> {DISCLAIMER_TEXT} Probabilities are
        independent estimates per condition and do not add up to 100%. {PRIVACY_LINE}
      </p>
      <p className="mt-1" data-testid="print-children">
        {CHILDREN_LINE}
      </p>
      <p className="mt-1 font-semibold text-ink">OpthaAI (opthaai.com). By Dr. Saad Islam.</p>
    </div>
  )
}
