/**
 * Small status label. Plain text in most tones (no pill, no icon):
 * - experimental: italic semibold violet text ("Experimental"), placed inline
 *   after a condition name; add `ml-1.5` at the call site.
 * - neutral: grey text in a thin outlined box with 3px corners.
 * - navy: white text on ink.
 * - success, warning, danger: bold text in the Low, Possible, Likely color.
 * - info, brand: grey text.
 * `icon` is kept in the props so older callers compile, and is not rendered.
 * By Dr. Saad Islam
 */
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'

export type BadgeTone = 'neutral' | 'brand' | 'navy' | 'success' | 'warning' | 'danger' | 'info' | 'experimental'

const tones: Record<BadgeTone, string> = {
  neutral: 'rounded-ctl border border-rule-strong px-1.5 font-semibold text-ink-2',
  brand: 'font-semibold text-ink-2',
  navy: 'rounded-ctl bg-ink px-1.5 font-semibold text-white',
  success: 'font-bold text-risk-low',
  warning: 'font-bold text-risk-possible',
  danger: 'font-bold text-risk-likely',
  info: 'font-semibold text-ink-2',
  experimental: 'font-semibold text-exp italic',
}

export interface BadgeProps {
  tone?: BadgeTone
  /** @deprecated Not rendered (no decorative icons). Remove it at the call site. */
  icon?: ReactNode
  className?: string
  children: ReactNode
  title?: string
}

export function Badge({ tone = 'neutral', icon: _icon, className, children, title }: BadgeProps) {
  return (
    <span title={title} className={cn('inline-block font-sans text-[0.8125rem] leading-snug whitespace-nowrap', tones[tone], className)}>
      {children}
    </span>
  )
}
