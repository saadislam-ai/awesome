/**
 * Callout (alert box) with icon, optional title and body.
 * Use tone "danger" for emergency messaging. Set `live` to announce changes.
 * By Dr. Saad Islam
 */
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'
import { IconAlertOctagon, IconAlertTriangle, IconCheckCircle, IconInfo } from './icons.tsx'

export type CalloutTone = 'info' | 'success' | 'warning' | 'danger' | 'neutral' | 'brand'

const tones: Record<CalloutTone, { box: string; icon: string; title: string }> = {
  info: { box: 'bg-sky-50 border-sky-200 text-sky-950', icon: 'text-sky-700', title: 'text-sky-950' },
  success: { box: 'bg-risk-low-bg border-risk-low-border text-navy-900', icon: 'text-risk-low', title: 'text-risk-low' },
  warning: {
    box: 'bg-risk-possible-bg border-risk-possible-border text-navy-900',
    icon: 'text-risk-possible',
    title: 'text-risk-possible',
  },
  danger: {
    box: 'bg-risk-likely-bg border-risk-likely-border text-navy-900',
    icon: 'text-risk-likely',
    title: 'text-risk-likely',
  },
  neutral: { box: 'bg-navy-50 border-navy-100 text-navy-800', icon: 'text-navy-600', title: 'text-navy-950' },
  brand: { box: 'bg-brand-50 border-brand-100 text-navy-900', icon: 'text-brand-700', title: 'text-brand-900' },
}

const defaultIcons: Record<CalloutTone, ReactNode> = {
  info: <IconInfo />,
  success: <IconCheckCircle />,
  warning: <IconAlertTriangle />,
  danger: <IconAlertOctagon />,
  neutral: <IconInfo />,
  brand: <IconInfo />,
}

export interface CalloutProps {
  tone?: CalloutTone
  title?: ReactNode
  /** Custom icon, or null for none. */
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
  const shownIcon = icon === undefined ? defaultIcons[tone] : icon
  return (
    <div
      role={role}
      aria-live={live ? 'polite' : undefined}
      className={cn('flex gap-3 rounded-xl border p-4 text-sm leading-6', t.box, className)}
    >
      {shownIcon ? <span className={cn('mt-0.5 shrink-0', t.icon)}>{shownIcon}</span> : null}
      <div className="min-w-0 flex-1">
        {title ? <p className={cn('font-semibold', t.title)}>{title}</p> : null}
        {children ? <div className={cn(title ? 'mt-1' : '', '[&_a]:font-semibold [&_a]:underline')}>{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  )
}

/** Alias: some code reads better as <Alert>. */
export const Alert = Callout
