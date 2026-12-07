/**
 * Reusable medical safety and privacy messages. Keep the wording consistent
 * across the site: OpthaAI is an educational screening aid, not a medical
 * device and not a diagnosis.
 * By Dr. Saad Islam
 */
import { Link } from 'react-router-dom'
import { Callout } from '../ui/Callout.tsx'
import { IconLock, IconPhone } from '../ui/icons.tsx'
import { cn } from '../../lib/cn.ts'

/** The red-flag symptoms that need emergency care (single source of truth). */
export const EMERGENCY_SYMPTOMS = [
  'sudden loss or dimming of vision',
  'new flashes of light',
  'a sudden shower of new floaters',
  'a curtain or shadow over part of your vision',
  'eye pain, especially with redness, headache or nausea',
]

export const EMERGENCY_TEXT =
  'If you have sudden vision loss, flashes of light, new floaters, a curtain or shadow over your vision, or eye pain, seek emergency care immediately. Do not wait for an online result.'

export const DISCLAIMER_SHORT =
  'OpthaAI is an educational screening aid, not a medical device and not a diagnosis. Results can be wrong. Always consult a qualified eye care professional.'

/** Emergency warning (red). */
export function EmergencyNotice({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <Callout tone="danger" title="Eye emergency? Get care now." className={className} icon={<IconPhone />}>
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

/** "Not a diagnosis" notice (amber). */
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

/** Privacy promise line. */
export function OnDeviceNote({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  return (
    <p className={cn('inline-flex items-center gap-2 text-sm font-medium', inverted ? 'text-brand-200' : 'text-brand-800', className)}>
      <IconLock size={16} />
      Images are analyzed on your device and never uploaded.
    </p>
  )
}

/** "By Dr. Saad Islam" byline. */
export function Byline({ className }: { className?: string }) {
  return <p className={cn('text-sm font-medium text-navy-600', className)}>By Dr. Saad Islam</p>
}
