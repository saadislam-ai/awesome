/**
 * Spinner. Announces `label` to screen readers (pass "" when the context
 * already announces the state). Rotation stops with prefers-reduced-motion.
 * By Dr. Saad Islam
 */
import { cn } from '../../lib/cn.ts'

export interface SpinnerProps {
  size?: number
  label?: string
  className?: string
}

export function Spinner({ size = 20, label = 'Loading', className }: SpinnerProps) {
  return (
    <span className={cn('inline-flex items-center', className)} role={label ? 'status' : undefined}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="motion-safe:animate-spin"
      >
        <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
        <path d="M21.5 12A9.5 9.5 0 0 0 12 2.5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  )
}
