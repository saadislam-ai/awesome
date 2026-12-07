/**
 * Disclosure (expand/collapse) built on native <details>/<summary>, which is
 * keyboard and screen reader accessible by default. Accordion is a list of them.
 * By Dr. Saad Islam
 */
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'
import { IconChevronDown } from './icons.tsx'

export interface DisclosureProps {
  summary: ReactNode
  children: ReactNode
  defaultOpen?: boolean
  className?: string
  /** Visual style. */
  variant?: 'card' | 'plain'
  /** Optional id (e.g. for deep links). */
  id?: string
}

export function Disclosure({ summary, children, defaultOpen, className, variant = 'card', id }: DisclosureProps) {
  return (
    <details
      id={id}
      open={defaultOpen}
      className={cn(
        'group',
        variant === 'card' && 'rounded-xl border border-navy-100 bg-white shadow-card',
        className,
      )}
    >
      <summary
        className={cn(
          'flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-navy-950 [&::-webkit-details-marker]:hidden',
          variant === 'card' ? 'min-h-12 px-5 py-3.5' : 'min-h-11 py-3',
        )}
      >
        <span className="min-w-0">{summary}</span>
        <IconChevronDown className="shrink-0 text-navy-500 transition-transform duration-200 group-open:rotate-180" />
      </summary>
      <div className={cn('text-[0.95rem] leading-7 text-navy-800', variant === 'card' ? 'px-5 pb-5' : 'pb-4')}>
        {children}
      </div>
    </details>
  )
}

export interface AccordionItem {
  id: string
  summary: ReactNode
  content: ReactNode
  defaultOpen?: boolean
}

export function Accordion({ items, className }: { items: AccordionItem[]; className?: string }) {
  return (
    <div className={cn('space-y-3', className)}>
      {items.map((it) => (
        <Disclosure key={it.id} id={it.id} summary={it.summary} defaultOpen={it.defaultOpen}>
          {it.content}
        </Disclosure>
      ))}
    </div>
  )
}
