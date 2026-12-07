/**
 * Card surfaces: rounded, subtle border and shadow.
 * By Dr. Saad Islam
 */
import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'

export interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'article' | 'aside' | 'li'
  /** Padding preset. */
  padding?: 'none' | 'sm' | 'md' | 'lg'
  /** Lift on hover (for clickable cards). */
  interactive?: boolean
  /** Subtle tinted background instead of white. */
  tone?: 'white' | 'muted' | 'brand'
}

const paddings = { none: '', sm: 'p-4', md: 'p-5 sm:p-6', lg: 'p-6 sm:p-8' }
const tones = {
  white: 'bg-white border-navy-100',
  muted: 'bg-navy-50/60 border-navy-100',
  brand: 'bg-brand-50 border-brand-100',
}

export function Card({ as: Tag = 'div', padding = 'md', interactive, tone = 'white', className, ...rest }: CardProps) {
  return (
    <Tag
      className={cn(
        'rounded-(--radius-card) border shadow-card',
        tones[tone],
        paddings[padding],
        interactive && 'transition-shadow duration-200 hover:shadow-card-hover',
        className,
      )}
      {...rest}
    />
  )
}

export function CardTitle({
  as: Tag = 'h3',
  className,
  children,
}: {
  as?: 'h2' | 'h3' | 'h4'
  className?: string
  children: ReactNode
}) {
  return <Tag className={cn('text-lg font-semibold tracking-tight text-navy-950', className)}>{children}</Tag>
}

export function CardDescription({ className, children }: { className?: string; children: ReactNode }) {
  return <p className={cn('mt-1.5 text-sm leading-6 text-navy-600', className)}>{children}</p>
}
