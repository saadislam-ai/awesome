/**
 * Stat tile: a label, one headline value and an optional note.
 * Shows "pending" in a muted style when the value is not available yet.
 * By Dr. Saad Islam
 */
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'

export interface StatTileProps {
  label: ReactNode
  value: string
  note?: ReactNode
  icon?: ReactNode
  className?: string
}

export function StatTile({ label, value, note, icon, className }: StatTileProps) {
  const pending = value === 'pending'
  return (
    <div className={cn('rounded-(--radius-card) border border-navy-100 bg-white p-5 shadow-card', className)}>
      <dt className="flex items-center gap-2 text-sm font-medium text-navy-700">
        {icon ? <span className="text-brand-700">{icon}</span> : null}
        {label}
      </dt>
      <dd className="mt-2">
        <span
          className={cn(
            'block font-semibold tracking-tight tabular-nums',
            pending ? 'text-xl text-navy-500 italic' : 'text-3xl text-navy-950',
          )}
        >
          {pending ? 'Pending' : value}
        </span>
        {note ? <span className="mt-1.5 block text-xs leading-5 text-navy-600">{note}</span> : null}
      </dd>
    </div>
  )
}
