/**
 * Horizontal probability bar with the band zones (Low / Possible / Likely)
 * tinted in the track and tick markers where Possible (P) and Likely (L)
 * start (the task's cut-offs, written as on the Models page). Never relies on color alone: the value and band are given in
 * text next to it, and the bar has a full text alternative.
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
  /** Show P (Possible) and L (Likely) labels under the markers. */
  showLabels?: boolean
  className?: string
}

const pct = (x: number) => `${Math.max(0, Math.min(1, x)) * 100}%`

export function ProbabilityBar({ p, band, thresholds, showLabels = true, className }: ProbabilityBarProps) {
  const { screen, high } = thresholds
  const label = `Estimated probability ${formatPercent(p, thresholds)}. Possible from ${thresholdPercent(screen)}, Likely from ${thresholdPercent(high)}.`
  return (
    <div className={cn('print-exact', className)}>
      <div role="img" aria-label={label} className="relative h-3 w-full overflow-hidden rounded-full ring-1 ring-navy-200 ring-inset">
        {/* Band zones */}
        <span aria-hidden="true" className="absolute inset-y-0 left-0 bg-emerald-50" style={{ width: pct(screen) }} />
        <span
          aria-hidden="true"
          className="absolute inset-y-0 bg-amber-50"
          style={{ left: pct(screen), width: pct(Math.max(0, high - screen)) }}
        />
        <span aria-hidden="true" className="absolute inset-y-0 right-0 bg-red-50" style={{ left: pct(high) }} />
        {/* Value */}
        <span
          aria-hidden="true"
          className={cn('absolute inset-y-0 left-0 rounded-full transition-[width] duration-500 ease-out', BAND_STYLES[band].bar)}
          style={{ width: pct(Math.max(p, 0.012)) }}
        />
        {/* Threshold markers */}
        <span aria-hidden="true" className="absolute -inset-y-px w-0.5 bg-navy-900/80" style={{ left: `calc(${pct(screen)} - 1px)` }} />
        <span aria-hidden="true" className="absolute -inset-y-px w-0.5 bg-navy-900/80" style={{ left: `calc(${pct(high)} - 1px)` }} />
      </div>
      {showLabels ? (
        <div aria-hidden="true" className="relative mt-0.5 h-3.5 text-[0.65rem] leading-none font-semibold text-navy-500">
          <span className="absolute -translate-x-1/2" style={{ left: pct(screen) }} title="Possible starts here">
            P
          </span>
          <span className="absolute -translate-x-1/2" style={{ left: pct(high) }} title="Likely starts here">
            L
          </span>
        </div>
      ) : null}
    </div>
  )
}
