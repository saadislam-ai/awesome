/**
 * Small status label.
 * By Dr. Saad Islam
 */
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'

export type BadgeTone = 'neutral' | 'brand' | 'navy' | 'success' | 'warning' | 'danger' | 'info' | 'experimental'

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-navy-50 text-navy-700 ring-navy-200',
  brand: 'bg-brand-50 text-brand-800 ring-brand-200',
  navy: 'bg-navy-900 text-white ring-navy-900',
  success: 'bg-risk-low-bg text-risk-low ring-risk-low-border',
  warning: 'bg-risk-possible-bg text-risk-possible ring-risk-possible-border',
  danger: 'bg-risk-likely-bg text-risk-likely ring-risk-likely-border',
  info: 'bg-sky-50 text-sky-800 ring-sky-200',
  experimental: 'bg-violet-50 text-violet-800 ring-violet-200',
}

export interface BadgeProps {
  tone?: BadgeTone
  icon?: ReactNode
  className?: string
  children: ReactNode
  title?: string
}

export function Badge({ tone = 'neutral', icon, className, children, title }: BadgeProps) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ring-1 ring-inset',
        tones[tone],
        className,
      )}
    >
      {icon}
      {children}
    </span>
  )
}
