/**
 * Accessible progress bar. `value` is 0..1; omit it for an indeterminate bar.
 * By Dr. Saad Islam
 */
import { cn } from '../../lib/cn.ts'

export interface ProgressBarProps {
  /** 0..1, or undefined for indeterminate. */
  value?: number
  /** Accessible (and optionally visible) label. */
  label: string
  /** Show the label and percentage above the bar. */
  showLabel?: boolean
  /** Extra text next to the percentage, e.g. "12.1 of 15.3 MB". */
  detail?: string
  tone?: 'brand' | 'navy'
  size?: 'sm' | 'md'
  className?: string
}

export function ProgressBar({ value, label, showLabel = true, detail, tone = 'brand', size = 'md', className }: ProgressBarProps) {
  const known = typeof value === 'number' && Number.isFinite(value)
  const pct = known ? Math.round(Math.min(1, Math.max(0, value)) * 100) : 0
  return (
    <div className={cn('w-full', className)}>
      {showLabel ? (
        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
          <span className="font-medium text-navy-900">{label}</span>
          <span className="text-navy-600 tabular-nums">
            {detail ? <span className="mr-2">{detail}</span> : null}
            {known ? `${pct}%` : null}
          </span>
        </div>
      ) : null}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={known ? pct : undefined}
        aria-valuetext={known ? `${pct}%${detail ? `, ${detail}` : ''}` : 'In progress'}
        className={cn('relative overflow-hidden rounded-full bg-navy-100', size === 'sm' ? 'h-1.5' : 'h-2.5')}
      >
        <div
          className={cn(
            'h-full rounded-full',
            tone === 'brand' ? 'bg-brand-600' : 'bg-navy-700',
            known ? 'transition-[width] duration-200 ease-out' : 'w-2/5 motion-safe:animate-indeterminate',
          )}
          style={known ? { width: `${pct}%` } : undefined}
        />
      </div>
    </div>
  )
}
