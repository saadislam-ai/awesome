/**
 * Risk band indicator: color AND icon AND text, so it never relies on color alone.
 * Low = green check, Possible = amber triangle, Likely = red alert.
 * By Dr. Saad Islam
 */
import type { Band } from '../../lib/math.ts'
import { BAND_LABEL } from '../../lib/math.ts'
import { cn } from '../../lib/cn.ts'
import { IconAlertOctagon, IconAlertTriangle, IconCheckCircle } from './icons.tsx'

export const BAND_STYLES: Record<Band, { text: string; bg: string; border: string; bar: string }> = {
  low: { text: 'text-risk-low', bg: 'bg-risk-low-bg', border: 'border-risk-low-border', bar: 'bg-risk-low' },
  possible: {
    text: 'text-risk-possible',
    bg: 'bg-risk-possible-bg',
    border: 'border-risk-possible-border',
    bar: 'bg-amber-500',
  },
  likely: { text: 'text-risk-likely', bg: 'bg-risk-likely-bg', border: 'border-risk-likely-border', bar: 'bg-risk-likely' },
}

export function BandIcon({ band, size = 16, className }: { band: Band; size?: number; className?: string }) {
  if (band === 'likely') return <IconAlertOctagon size={size} className={className} />
  if (band === 'possible') return <IconAlertTriangle size={size} className={className} />
  return <IconCheckCircle size={size} className={className} />
}

export interface RiskBadgeProps {
  band: Band
  /** Override the text (default: Low / Possible / Likely). */
  label?: string
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

export function RiskBadge({ band, label, size = 'md', className }: RiskBadgeProps) {
  const s = BAND_STYLES[band]
  const sizes = {
    sm: 'gap-1 px-2 py-0.5 text-xs',
    md: 'gap-1.5 px-2.5 py-1 text-sm',
    lg: 'gap-2 px-3.5 py-1.5 text-base',
  }
  return (
    <span
      className={cn('inline-flex items-center rounded-full border font-semibold whitespace-nowrap', s.text, s.bg, s.border, sizes[size], className)}
    >
      <BandIcon band={band} size={size === 'lg' ? 20 : size === 'md' ? 16 : 14} />
      {label ?? BAND_LABEL[band]}
    </span>
  )
}
