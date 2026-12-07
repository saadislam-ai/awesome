/**
 * Print-only header and footer of the analyzer report (hidden on screen).
 * The header shows the brand, "By Dr. Saad Islam", the date and time the
 * report was printed and the model version; the footer repeats the
 * disclaimers and that the models are not for children.
 * By Dr. Saad Islam
 */
import { useEffect, useRef } from 'react'
import { LogoMark } from '../../components/layout/Logo.tsx'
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
      <div className="flex items-start justify-between gap-6 border-b-2 border-navy-900 pb-3">
        <div className="flex items-center gap-3">
          <LogoMark size={40} />
          <div>
            <p className="text-xl font-bold text-navy-950">OpthaAI screening report</p>
            <p className="text-sm font-semibold text-navy-800">By Dr. Saad Islam</p>
          </div>
        </div>
        <div className="text-right text-xs leading-5 text-navy-800">
          <p>
            Printed: <span ref={timeRef} />
          </p>
          <p>Model version: {manifest?.version ?? 'unknown'}</p>
          <p>opthaai.com</p>
        </div>
      </div>
      {manifest?.stub ? (
        <p className="mt-2 rounded border border-amber-400 px-2 py-1 text-xs font-semibold text-amber-950">
          Demo models: predictions are random placeholders. Do not use them for any decision.
        </p>
      ) : null}
      <p className="mt-2 text-xs leading-5 text-navy-800">
        <strong>Screening aid, not a diagnosis.</strong> {DISCLAIMER_TEXT}
      </p>
    </div>
  )
}

export function PrintFooter() {
  return (
    <div className="hidden border-t border-navy-300 pt-3 text-xs leading-5 text-navy-800 print:block" data-testid="print-footer">
      <p>
        <strong>Emergency:</strong> {EMERGENCY_LINE}
      </p>
      <p className="mt-1">
        <strong>Not a medical device. Not a diagnosis.</strong> {DISCLAIMER_TEXT} Probabilities are independent
        estimates per condition and do not add up to 100%. {PRIVACY_LINE}
      </p>
      <p className="mt-1" data-testid="print-children">
        {CHILDREN_LINE}
      </p>
      <p className="mt-1 font-semibold">OpthaAI (opthaai.com). By Dr. Saad Islam.</p>
    </div>
  )
}
