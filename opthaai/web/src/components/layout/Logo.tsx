/**
 * OpthaAI logo: inline SVG eye mark plus the wordmark.
 * By Dr. Saad Islam
 */
import { cn } from '../../lib/cn.ts'

export function LogoMark({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      aria-hidden="true"
      focusable="false"
      className={cn('shrink-0', className)}
    >
      <rect width="40" height="40" rx="11" fill="#152943" />
      <path d="M5.5 20c3.6-6.2 8.8-9.3 14.5-9.3S30.9 13.8 34.5 20c-3.6 6.2-8.8 9.3-14.5 9.3S9.1 26.2 5.5 20Z" fill="#fff" />
      <circle cx="20" cy="20" r="6.4" fill="#20a69a" />
      <circle cx="20" cy="20" r="6.4" fill="none" stroke="#136b65" strokeWidth="1.2" />
      <circle cx="20" cy="20" r="2.7" fill="#0c1a2e" />
      <circle cx="22.3" cy="17.8" r="1.2" fill="#fff" />
    </svg>
  )
}

export interface LogoProps {
  /** Show the "By Dr. Saad Islam" byline under the wordmark. */
  byline?: boolean
  /** Light text for dark backgrounds. */
  inverted?: boolean
  size?: number
  className?: string
}

export function Logo({ byline = false, inverted = false, size = 36, className }: LogoProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark size={size} />
      <span className="flex flex-col leading-none">
        <span className={cn('text-xl font-bold tracking-tight', inverted ? 'text-white' : 'text-navy-950')}>
          Optha<span className={inverted ? 'text-brand-300' : 'text-brand-700'}>AI</span>
        </span>
        {byline ? (
          <span className={cn('mt-1 text-[0.7rem] font-medium tracking-wide whitespace-nowrap', inverted ? 'text-navy-200' : 'text-navy-600')}>
            By Dr. Saad Islam
          </span>
        ) : null}
      </span>
    </span>
  )
}
