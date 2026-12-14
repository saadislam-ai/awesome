/**
 * OpthaAI logo: a small line drawing of a fundus photo (the circular frame,
 * the optic disc, two vessel arcades leaving it and the fovea) in one color
 * (currentColor), plus the "OpthaAI" wordmark in the text serif.
 * The same drawing is used for the favicons (scripts/make-brand-assets.mjs).
 * By Dr. Saad Islam
 */
import { cn } from '../../lib/cn.ts'

export function LogoMark({ size = 24, className }: { size?: number | string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
      className={cn('shrink-0', className)}
    >
      <circle cx="12" cy="12" r="10.2" />
      <circle cx="15.6" cy="11" r="2.3" fill="currentColor" stroke="none" />
      <path d="M14 9.4C11 6.3 7.6 5.7 4.7 7.3" />
      <path d="M14 12.7C11 15.9 7.6 16.7 4.5 15.3" />
      <path d="M17.5 9.3c1.1-1.5 2.1-2.3 3.2-2.7" />
      <circle cx="8.6" cy="11.6" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  )
}

export interface LogoProps {
  /** Show the "By Dr. Saad Islam" byline after the wordmark, on the same baseline. */
  byline?: boolean
  /** Size of the mark in pixels (default 24). */
  size?: number
  className?: string
}

/** Mark and wordmark, optionally followed by the byline. One color (ink). */
export function Logo({ byline = false, size = 24, className }: LogoProps) {
  return (
    <span className={cn('inline-flex flex-wrap items-baseline gap-x-[0.6rem] text-ink', className)}>
      {/* Baseline aligned: the mark is centred on its own (self-center), so the line's baseline comes from "OpthaAI". */}
      <span className="inline-flex items-baseline gap-2 font-serif text-[1.375rem] leading-none font-[640] [letter-spacing:-0.01em]">
        <LogoMark size={size} className="relative top-[0.05em] self-center" />
        OpthaAI
      </span>
      {byline ? <span className="font-serif text-base whitespace-nowrap text-ink-2 italic">By Dr. Saad Islam</span> : null}
    </span>
  )
}
