/**
 * Disclosure (expand/collapse) built on native <details>/<summary>, which is
 * keyboard and screen reader accessible by default. Plain: a thin rule under
 * each item, the question in the text serif, a small ink-3 triangle that
 * turns when open (`.summary-hang` in index.css, in place of the browser's
 * marker) hung in the margin, so a question that wraps starts its second
 * line under its first word; no chevron and no animation. Accordion is a
 * list of them under a 1.5px ink rule (the Home questions).
 * By Dr. Saad Islam
 */
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'

export interface DisclosureProps {
  summary: ReactNode
  children: ReactNode
  defaultOpen?: boolean
  className?: string
  /** Kept for older callers: both variants look the same (plain). */
  variant?: 'card' | 'plain'
  /** Optional id (e.g. for deep links). */
  id?: string
}

export function Disclosure({ summary, children, defaultOpen, className, id }: DisclosureProps) {
  return (
    <details id={id} open={defaultOpen} className={cn('group border-b border-rule', className)}>
      <summary className="summary-hang py-3 font-serif text-[1.125rem] leading-snug font-semibold text-ink">
        <span className="min-w-0">{summary}</span>
      </summary>
      <div className="pb-4 font-serif text-base leading-[1.6] text-ink [&_p+p]:mt-3">{children}</div>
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
    <div className={cn('border-t-[1.5px] border-ink', className)}>
      {items.map((it) => (
        <Disclosure key={it.id} id={it.id} summary={it.summary} defaultOpen={it.defaultOpen}>
          {it.content}
        </Disclosure>
      ))}
    </div>
  )
}
