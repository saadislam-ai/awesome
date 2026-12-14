/**
 * Reusable medical safety and privacy messages. Keep the wording consistent
 * across the site: OpthaAI is an educational screening aid, not a medical
 * device and not a diagnosis.
 * By Dr. Saad Islam
 */
import { Link } from 'react-router-dom'
import { Callout } from '../ui/Callout.tsx'
import { cn } from '../../lib/cn.ts'
import { DISCLAIMER_SHORT, EMERGENCY_SYMPTOMS, EMERGENCY_TEXT } from '../../content/safety.ts'

// Plain-text wording lives in content/safety.ts (also used by the analyzer report).
export { DISCLAIMER_SHORT, EMERGENCY_SYMPTOMS, EMERGENCY_TEXT }

/** Emergency warning: the red-bordered emergency callout, no icon. */
export function EmergencyNotice({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <Callout tone="danger" title="Eye emergency? Get care now." className={className}>
      {compact ? (
        <p>{EMERGENCY_TEXT}</p>
      ) : (
        <>
          <p>Go to an emergency department or call your local emergency number right away if you notice:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {EMERGENCY_SYMPTOMS.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <p className="mt-2">Do not wait for an online result.</p>
        </>
      )}
    </Callout>
  )
}

/** "Not a diagnosis" notice: the amber caution callout. */
export function MedicalDisclaimer({ className, linkToTerms = true }: { className?: string; linkToTerms?: boolean }) {
  return (
    <Callout tone="warning" title="Screening aid, not a diagnosis" className={className}>
      <p>
        {DISCLAIMER_SHORT}
        {linkToTerms ? (
          <>
            {' '}
            <Link to="/disclaimer">Read the full disclaimer</Link>.
          </>
        ) : null}
      </p>
    </Callout>
  )
}

/** Privacy promise line: a plain note in the sans, no icon. `inverted` is ignored (no dark surfaces). */
export function OnDeviceNote({ className }: { className?: string; inverted?: boolean }) {
  return (
    <p className={cn('font-sans text-[0.9375rem] leading-normal text-ink-2', className)}>
      Images are analyzed on your device and never uploaded.
    </p>
  )
}

/** "By Dr. Saad Islam" byline (serif italic, as under every page title). */
export function Byline({ className }: { className?: string }) {
  return <p className={cn('font-serif text-[1.0625rem] text-ink-2 italic', className)}>By Dr. Saad Islam</p>
}
