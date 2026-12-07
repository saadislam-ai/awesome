/**
 * Accessible tabs (WAI-ARIA tabs pattern, automatic activation).
 * Controlled (`value` + `onChange`) or uncontrolled (`defaultValue`).
 * By Dr. Saad Islam
 */
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'

export interface TabItem {
  id: string
  label: ReactNode
  content: ReactNode
  disabled?: boolean
}

export interface TabsProps {
  /** Accessible label of the tab list. */
  label: string
  items: TabItem[]
  value?: string
  defaultValue?: string
  onChange?: (id: string) => void
  className?: string
}

export function Tabs({ label, items, value, defaultValue, onChange, className }: TabsProps) {
  const baseId = useId()
  const [inner, setInner] = useState(defaultValue ?? items[0]?.id)
  const active = value ?? inner
  const refs = useRef<Array<HTMLButtonElement | null>>([])

  function select(id: string) {
    if (value === undefined) setInner(id)
    onChange?.(id)
  }

  function onKeyDown(e: KeyboardEvent, i: number) {
    const enabled = items.map((t, k) => (t.disabled ? -1 : k)).filter((k) => k >= 0)
    const pos = enabled.indexOf(i)
    let target: number | undefined
    if (e.key === 'ArrowRight') target = enabled[(pos + 1) % enabled.length]
    else if (e.key === 'ArrowLeft') target = enabled[(pos - 1 + enabled.length) % enabled.length]
    else if (e.key === 'Home') target = enabled[0]
    else if (e.key === 'End') target = enabled[enabled.length - 1]
    if (target === undefined) return
    e.preventDefault()
    select(items[target].id)
    refs.current[target]?.focus()
  }

  return (
    <div className={className}>
      <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-navy-100">
        {items.map((t, i) => {
          const selected = t.id === active
          return (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[i] = el
              }}
              id={`${baseId}-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${t.id}`}
              tabIndex={selected ? 0 : -1}
              disabled={t.disabled}
              onClick={() => select(t.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={cn(
                '-mb-px min-h-11 border-b-2 px-4 text-[0.95rem] font-medium whitespace-nowrap transition-colors',
                selected
                  ? 'border-brand-700 text-navy-950'
                  : 'border-transparent text-navy-600 hover:border-navy-200 hover:text-navy-900',
                'disabled:cursor-not-allowed disabled:opacity-50',
              )}
            >
              {t.label}
            </button>
          )
        })}
      </div>
      {items.map((t) => (
        <div
          key={t.id}
          id={`${baseId}-panel-${t.id}`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${t.id}`}
          hidden={t.id !== active}
          tabIndex={0}
          className="pt-5 focus-visible:outline-offset-4"
        >
          {t.id === active ? t.content : null}
        </div>
      ))}
    </div>
  )
}
