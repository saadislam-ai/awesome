/**
 * Segmented control: a radio group styled as connected buttons.
 * Keyboard: Tab focuses the selected option, arrow keys move and select.
 * Disabled options use aria-disabled (not the disabled attribute) so a
 * focused option keeps focus when the group becomes disabled, for example
 * while the choice it just made is being processed (WCAG 2.4.3).
 * By Dr. Saad Islam
 */
import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'

export interface SegmentedOption<T extends string> {
  value: T
  label: ReactNode
  /** Accessible description (shown as a tooltip too). */
  description?: string
  disabled?: boolean
  icon?: ReactNode
}

export interface SegmentedControlProps<T extends string> {
  /** Accessible group label. */
  label: string
  /** Show the label above the control. */
  showLabel?: boolean
  options: SegmentedOption<T>[]
  value: T | null
  onChange: (value: T) => void
  size?: 'sm' | 'md'
  className?: string
}

export function SegmentedControl<T extends string>({
  label,
  showLabel = false,
  options,
  value,
  onChange,
  size = 'md',
  className,
}: SegmentedControlProps<T>) {
  const labelId = useId()
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0)
  const selectedIndex = options.findIndex((o) => o.value === value)
  const focusIndex = selectedIndex >= 0 ? selectedIndex : (enabled[0] ?? 0)

  function move(from: number, dir: 1 | -1 | 'first' | 'last') {
    if (enabled.length === 0) return
    let target: number
    if (dir === 'first') target = enabled[0]
    else if (dir === 'last') target = enabled[enabled.length - 1]
    else {
      const pos = enabled.indexOf(from)
      target = enabled[(pos + dir + enabled.length) % enabled.length]
    }
    onChange(options[target].value)
    refs.current[target]?.focus()
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        e.preventDefault()
        move(i, 1)
        break
      case 'ArrowLeft':
      case 'ArrowUp':
        e.preventDefault()
        move(i, -1)
        break
      case 'Home':
        e.preventDefault()
        move(i, 'first')
        break
      case 'End':
        e.preventDefault()
        move(i, 'last')
        break
    }
  }

  return (
    <div className={className}>
      {showLabel ? (
        <div id={labelId} className="mb-1.5 text-sm font-medium text-navy-900">
          {label}
        </div>
      ) : null}
      <div
        role="radiogroup"
        aria-label={showLabel ? undefined : label}
        aria-labelledby={showLabel ? labelId : undefined}
        className="inline-flex flex-wrap gap-1 rounded-xl border border-navy-100 bg-navy-50 p-1"
      >
        {options.map((o, i) => {
          const checked = o.value === value
          return (
            <button
              key={o.value}
              ref={(el) => {
                refs.current[i] = el
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-disabled={o.disabled || undefined}
              title={o.description}
              tabIndex={i === focusIndex ? 0 : -1}
              onClick={() => {
                if (!o.disabled) onChange(o.value)
              }}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors',
                size === 'sm' ? 'min-h-8 px-3 text-sm' : 'min-h-10 px-4 text-[0.95rem]',
                checked
                  ? 'bg-white text-navy-950 shadow-sm ring-1 ring-navy-200'
                  : 'text-navy-600 hover:bg-white/70 hover:text-navy-900 aria-disabled:hover:bg-transparent aria-disabled:hover:text-navy-600',
                'aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
              )}
            >
              {o.icon}
              {o.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
