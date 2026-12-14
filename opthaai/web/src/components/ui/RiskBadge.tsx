/**
 * Risk bands, coded three ways so color is never needed: a word (Low,
 * Possible, Likely), a glyph whose fill grows with the band (hollow, half
 * and full circle) and the band color.
 *
 * RiskBadge is a plain tag (glyph and word in the band color, no pill). The
 * `neutral` tag is an ink-outlined "Low" with no glyph, for a Low overall
 * result whose next step is more urgent than routine.
 * By Dr. Saad Islam
 */
import type { Band } from '../../lib/math.ts'
import { BAND_LABEL } from '../../lib/math.ts'
import { cn } from '../../lib/cn.ts'

export const BAND_STYLES: Record<Band, { text: string; bg: string; border: string; bar: string }> = {
  low: { text: 'text-risk-low', bg: 'bg-risk-low-bg', border: 'border-risk-low-border', bar: 'bg-risk-low' },
  possible: { text: 'text-risk-possible', bg: 'bg-risk-possible-bg', border: 'border-risk-possible-border', bar: 'bg-risk-possible' },
  likely: { text: 'text-risk-likely', bg: 'bg-risk-likely-bg', border: 'border-risk-likely-border', bar: 'bg-risk-likely' },
}

export interface BandIconProps {
  band: Band
  /** Width and height (a number is pixels). Default 0.95em; a className with h-* and w-* overrides it. */
  size?: number | string
  className?: string
}

/** Band glyph: Low a hollow circle, Possible a half-filled circle, Likely a full circle. Decorative (aria-hidden). */
export function BandIcon({ band, size = '0.95em', className }: BandIconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      className={cn('shrink-0', className)}
    >
      {band === 'likely' ? (
        <circle cx="8" cy="8" r="7" fill="currentColor" />
      ) : (
        <>
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" />
          {band === 'possible' ? <path d="M8 2a6 6 0 0 0 0 12z" fill="currentColor" /> : null}
        </>
      )}
    </svg>
  )
}

export interface RiskBadgeProps {
  band: Band
  /** Override the text (default: Low / Possible / Likely). */
  label?: string
  /**
   * Ink-outlined tag with no glyph and no band color, for a band that must
   * not read as reassuring here (a Low overall result whose next step is more
   * urgent than routine because of a borderline finding).
   */
  neutral?: boolean
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

const TAG_SIZES = { sm: 'text-[0.8125rem]', md: 'text-[0.9375rem]', lg: 'text-base' }

export function RiskBadge({ band, label, size = 'md', neutral = false, className }: RiskBadgeProps) {
  const text = label ?? BAND_LABEL[band]
  if (neutral) {
    // No svg and no inner span: tests read `<span ...>Low</span>` with no glyph.
    return (
      <span
        className={cn(
          'inline-flex items-center rounded-ctl border-[1.5px] border-ink px-2 py-0.5 font-sans text-base leading-snug font-bold whitespace-nowrap text-ink',
          className,
        )}
      >
        {text}
      </span>
    )
  }
  return (
    <span
      className={cn(
        'inline-flex items-center gap-[0.3em] font-sans leading-[1.2] font-bold whitespace-nowrap',
        BAND_STYLES[band].text,
        TAG_SIZES[size],
        className,
      )}
    >
      <BandIcon band={band} />
      {text}
    </span>
  )
}
