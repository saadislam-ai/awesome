/**
 * Spinner: a small ring (grey with an ink quarter) that turns only when
 * motion is allowed. Announces `label` to screen readers (pass "" when the
 * context already announces the state).
 * By Dr. Saad Islam
 */
import { cn } from '../../lib/cn.ts'

export interface SpinnerProps {
  /** Diameter (a number is pixels). Default 1em, the size of the text around it. */
  size?: number | string
  label?: string
  className?: string
}

export function Spinner({ size = '1em', label = 'Loading', className }: SpinnerProps) {
  return (
    <span className={cn('inline-flex items-center', className)} role={label ? 'status' : undefined}>
      <span
        aria-hidden="true"
        className="inline-block shrink-0 rounded-full border-2 border-rule-strong border-t-ink motion-safe:animate-spin"
        style={{ width: size, height: size }}
      />
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  )
}
