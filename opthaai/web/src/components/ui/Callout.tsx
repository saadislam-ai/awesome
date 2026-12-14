/**
 * Callouts: a rule and a word, not a tinted card with an icon. Three looks:
 * - Note (tones info, neutral, brand, success): a 3px ink rule on the left,
 *   no background.
 * - Caution (tone warning): a 3px amber rule on a pale amber background.
 * - Emergency (tone danger): a 2px red border on a pale red background.
 * The title is a lead line in the sans (bold); the body is serif 1rem. Square
 * corners, no icon unless a caller passes one. `Note`, `Caution` and
 * `Emergency` are the same component with the tone fixed.
 * Set `live` to announce changes; role "alert" only for urgent, dynamic messages.
 * By Dr. Saad Islam
 */
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'

export type CalloutTone = 'info' | 'success' | 'warning' | 'danger' | 'neutral' | 'brand'

const NOTE = { box: 'border-l-[3px] border-ink py-2 pl-4', title: 'text-[0.9375rem] text-ink' }
const tones: Record<CalloutTone, { box: string; title: string }> = {
  info: NOTE,
  neutral: NOTE,
  brand: NOTE,
  success: NOTE,
  warning: {
    box: 'border-l-[3px] border-risk-possible bg-risk-possible-bg px-4 py-3',
    title: 'text-[0.9375rem] text-risk-possible',
  },
  danger: {
    box: 'border-2 border-risk-likely bg-risk-likely-bg px-5 py-4 max-sm:px-4',
    title: 'text-[1.125rem] text-risk-likely',
  },
}

export interface CalloutProps {
  tone?: CalloutTone
  title?: ReactNode
  /** Optional icon (none by default; the design uses none). */
  icon?: ReactNode | null
  children?: ReactNode
  className?: string
  /** ARIA role: "alert" interrupts screen readers, use it only for urgent, dynamic messages. */
  role?: 'note' | 'alert' | 'status' | 'region'
  /** Adds aria-live="polite" for content that changes. */
  live?: boolean
  /** Optional element (e.g. a close button) aligned to the top right. */
  action?: ReactNode
}

export function Callout({ tone = 'info', title, icon, children, className, role = 'note', live, action }: CalloutProps) {
  const t = tones[tone]
  return (
    <div
      role={role}
      aria-live={live ? 'polite' : undefined}
      className={cn('flex gap-3 font-serif text-base leading-[1.55] text-ink', t.box, className)}
    >
      {icon ? <span className="mt-0.5 shrink-0">{icon}</span> : null}
      <div className="min-w-0 flex-1">
        {title ? <p className={cn('font-sans leading-snug font-bold', t.title)}>{title}</p> : null}
        {children ? <div className={title ? 'mt-1' : undefined}>{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  )
}

/** Alias: some code reads better as <Alert>. */
export const Alert = Callout

export type ToneFixedCalloutProps = Omit<CalloutProps, 'tone'>

/** Note: an aside that matters more than a margin note (method, data, how to read a number). */
export function Note(props: ToneFixedCalloutProps) {
  return <Callout {...props} tone="info" />
}

/** Caution: amber rule and tint (children limit, "not a diagnosis", demo models). */
export function Caution(props: ToneFixedCalloutProps) {
  return <Callout {...props} tone="warning" />
}

/** Emergency: red border and tint (eye emergency text). */
export function Emergency(props: ToneFixedCalloutProps) {
  return <Callout {...props} tone="danger" />
}
