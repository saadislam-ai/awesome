/**
 * Link to another website: opens in a new tab, says so to screen readers and
 * never leaks the opener.
 * By Dr. Saad Islam
 */
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'
import { IconExternal } from '../ui/icons.tsx'

export function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        // Inline (not inline-flex) so long URLs can wrap at narrow widths (WCAG 1.4.10 Reflow).
        'font-medium text-brand-700 underline decoration-brand-300 underline-offset-2 [overflow-wrap:anywhere] hover:decoration-brand-700',
        className,
      )}
    >
      {children}
      <IconExternal size={13} className="ml-1 inline-block align-[-0.1em]" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  )
}
