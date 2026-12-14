/**
 * Segmented control: a radio group styled as connected buttons (one
 * outlined strip, thin dividers, the selected option filled with ink).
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
        <div id={labelId} className="mb-1.5 font-sans text-[0.875rem] leading-snug font-bold text-ink">
          {label}
        </div>
      ) : null}
      <div
        role="radiogroup"
        aria-label={showLabel ? undefined : label}
        aria-labelledby={showLabel ? labelId : undefined}
        className="inline-flex max-w-full flex-wrap rounded-ctl border-[1.5px] border-rule-strong"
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
                'inline-flex items-center justify-center gap-1.5 font-sans leading-tight font-semibold whitespace-nowrap',
                i > 0 && 'border-l border-rule-strong',
                size === 'sm' ? 'min-h-9 px-2.5 text-[0.875rem]' : 'min-h-10 px-3 text-[0.9375rem]',
                checked ? 'bg-ink text-white' : 'bg-paper text-ink hover:bg-paper-2 aria-disabled:hover:bg-paper',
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
