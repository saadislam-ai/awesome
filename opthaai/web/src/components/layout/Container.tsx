/** Page width container and section helpers. By Dr. Saad Islam */
import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'

export function Container({ className, size = 'lg', ...rest }: HTMLAttributes<HTMLDivElement> & { size?: 'md' | 'lg' | 'xl' }) {
  const widths = { md: 'max-w-4xl', lg: 'max-w-6xl', xl: 'max-w-7xl' }
  return <div className={cn('mx-auto w-full px-4 sm:px-6 lg:px-8', widths[size], className)} {...rest} />
}

export interface PageHeaderProps {
  /** Small label above the title. */
  eyebrow?: ReactNode
  title: ReactNode
  /** Intro paragraph. */
  lead?: ReactNode
  /** Extra classes for the intro paragraph (e.g. "hidden sm:block" to save space on phones). */
  leadClassName?: string
  children?: ReactNode
  className?: string
  /** Container width; match the page body (default "lg"). */
  size?: 'md' | 'lg' | 'xl'
}

/** Standard page heading block with the page h1. */
export function PageHeader({ eyebrow, title, lead, leadClassName, children, className, size = 'lg' }: PageHeaderProps) {
  return (
    <header className={cn('border-b border-navy-100 bg-gradient-to-b from-navy-50/80 to-white', className)}>
      <Container size={size} className="py-10 sm:py-14">
        {eyebrow ? <p className="mb-3 text-sm font-semibold tracking-wide text-brand-700 uppercase">{eyebrow}</p> : null}
        <h1 className="max-w-3xl text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
        {lead ? <p className={cn('mt-4 max-w-2xl text-lg leading-8 text-navy-700', leadClassName)}>{lead}</p> : null}
        {children ? <div className="mt-6">{children}</div> : null}
      </Container>
    </header>
  )
}

/** Vertical page section. */
export function Section({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('py-10 sm:py-14', className)} {...rest} />
}
