/**
 * Horizontal probability bar: a plain square track with the value filled in
 * the band color and two ink ticks where Possible (P) and Likely (L) start
 * (the task's cut-offs, written as on the Models page), each labelled with
 * its value under the track ("P 49%", "L 81.8%"). Never relies on color
 * alone: the value and band are given in text next to it, and the bar has a
 * full text alternative. `neutral` fills the value in ink (the summary score
 * inside the amber box of a Low result whose next step needs attention, so no
 * green sits inside that box).
 * By Dr. Saad Islam
 */
import type { Thresholds } from '../../lib/manifest.ts'
import { formatPercent, type Band } from '../../lib/math.ts'
import { thresholdPercent } from '../../components/content/modelCard.ts'
import { BAND_STYLES } from '../../components/ui/RiskBadge.tsx'
import { cn } from '../../lib/cn.ts'

export interface ProbabilityBarProps {
  p: number
  band: Band
  thresholds: Thresholds
  /** Show the P (Possible) and L (Likely) values under the ticks. */
  showLabels?: boolean
  /** Fill the value in ink instead of the band color. */
  neutral?: boolean
  className?: string
}

const clamp = (x: number) => Math.max(0, Math.min(1, x))
const pct = (x: number) => `${clamp(x) * 100}%`

/**
 * Position of a tick label: centred on its tick, or held against the edge of
 * the bar when it sits close to it (a label is about 3.5rem wide, a phone
 * bar about 20rem, so 9 percent of the width on either side).
 */
function labelPlace(x: number): string {
  const v = clamp(x)
  if (v < 0.09) return 'translate-x-0'
  if (v > 0.91) return '-translate-x-full'
  return '-translate-x-1/2'
}

export function ProbabilityBar({ p, band, thresholds, showLabels = true, neutral = false, className }: ProbabilityBarProps) {
  const { screen, high } = thresholds
  const label = `Estimated probability ${formatPercent(p, thresholds)}. Possible from ${thresholdPercent(screen)}, Likely from ${thresholdPercent(high)}.`
  const ticks = [
    { at: screen, text: `P ${thresholdPercent(screen)}`, title: 'Possible starts here' },
    { at: high, text: `L ${thresholdPercent(high)}`, title: 'Likely starts here' },
  ]
  return (
    <div className={cn('print-exact', className)}>
      <div role="img" aria-label={label} className="relative h-3 w-full border border-rule-strong bg-paper">
        <span
          aria-hidden="true"
          className={cn('absolute inset-y-0 left-0', neutral ? 'bg-ink' : BAND_STYLES[band].bar)}
          style={{ width: pct(Math.max(p, 0.012)) }}
        />
        {ticks.map((t) => (
          <span
            key={t.text}
            aria-hidden="true"
            className="absolute -top-px -bottom-px w-0.5 -translate-x-1/2 bg-ink"
            style={{ left: pct(t.at) }}
          />
        ))}
      </div>
      {showLabels ? (
        <div aria-hidden="true" className="relative mt-1 h-3 font-sans text-[0.75rem] leading-none font-semibold whitespace-nowrap text-ink-2">
          {ticks.map((t) => (
            <span key={t.text} className={cn('absolute top-0', labelPlace(t.at))} style={{ left: pct(t.at) }} title={t.title}>
              {t.text}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}
