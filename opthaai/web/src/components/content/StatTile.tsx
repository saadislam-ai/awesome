/**
 * Facts list: label and value rows instead of big-number tiles.
 *
 *   <FactList>
 *     <Fact label="Test photos" value="2,724" note="Messidor-2, never used in training" />
 *   </FactList>
 *
 * Each row is the label (serif) and the value (sans bold, tabular, right
 * aligned), with an optional note under the label. A 1.5px ink rule above
 * the first row and under the last one, thin grey rules between rows. The
 * value "pending" shows "Pending" in muted italic. StatTile is the old name
 * of Fact (same props; `icon` is ignored).
 * By Dr. Saad Islam
 */
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'

export interface StatTileProps {
  label: ReactNode
  value: string
  note?: ReactNode
  /** @deprecated Not rendered (no decorative icons). */
  icon?: ReactNode
  className?: string
}

/** The <dl> around Fact rows. */
export function FactList({ className, children }: { className?: string; children: ReactNode }) {
  return <dl className={cn('font-serif', className)}>{children}</dl>
}

/** One row of a FactList. */
export function Fact({ label, value, note, className }: StatTileProps) {
  const pending = value === 'pending'
  return (
    <div
      className={cn(
        'grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 border-t border-rule py-2',
        'first:border-t-[1.5px] first:border-t-ink last:border-b-[1.5px] last:border-b-ink',
        className,
      )}
    >
      <dt className="font-serif text-base leading-snug text-ink">{label}</dt>
      <dd className="text-right">
        {pending ? (
          <span className="font-serif text-base text-ink-3 italic">Pending</span>
        ) : (
          <span className="font-sans text-[1.125rem] leading-snug font-bold text-ink tabular-nums">{value}</span>
        )}
      </dd>
      {note ? <dd className="col-start-1 mt-0.5 font-sans text-[0.8125rem] leading-snug text-ink-3">{note}</dd> : null}
    </div>
  )
}

/** @deprecated Old name of Fact; render it inside a FactList. */
export const StatTile = Fact
