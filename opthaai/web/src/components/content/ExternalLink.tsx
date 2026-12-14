/**
 * Link to another website: opens in a new tab, says so to screen readers and
 * never leaks the opener. Looks like any other link (no icon).
 * By Dr. Saad Islam
 */
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'

export function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      // Inline (not inline-flex) so long URLs can wrap at narrow widths (WCAG 1.4.10 Reflow).
      className={cn('[overflow-wrap:anywhere]', className)}
    >
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}
