/**
 * Page frame and page structure:
 * - Container: the one page width (59rem: a 40rem reading column, a 3rem gap
 *   and a 16rem margin column) plus 1.25rem at each edge.
 * - PageIntro: the page h1, the "By Dr. Saad Islam" byline and an optional lead.
 * - Chapter: a part of a page with its h2, 4.5rem below the previous part
 *   (3rem on phones).
 * By Dr. Saad Islam
 */
import { useId, type HTMLAttributes, type ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'

export interface ContainerProps extends HTMLAttributes<HTMLDivElement> {
  /** Kept for older callers: every size maps to the same page width. */
  size?: 'md' | 'lg' | 'xl'
}

/** Page width container (59rem plus 1.25rem padding at each side). */
export function Container({ className, size: _size, ...rest }: ContainerProps) {
  return <div className={cn('mx-auto w-full max-w-[61.5rem] px-5', className)} {...rest} />
}

export interface PageIntroProps {
  /** The page h1 (every route has a distinct one). */
  title: ReactNode
  /** Short meta after the byline and a middle dot, e.g. "models version 2026.12.0". */
  meta?: ReactNode
  /** First paragraph under the byline. */
  lead?: ReactNode
  /** "lg" for the large Home lead (1.25rem); default is the body size. */
  leadSize?: 'body' | 'lg'
  /** Extra classes for the lead paragraph. */
  leadClassName?: string
  /** More content after the lead (6 units below). */
  children?: ReactNode
  className?: string
  /** Optional id of the h1. */
  titleId?: string
}

/**
 * Page intro: h1, the byline "By Dr. Saad Islam" (serif italic), then the
 * lead. No label above the title, no background, no rule. Place it inside the page's Container;
 * the h1, byline and lead keep to the 40rem reading width.
 */
export function PageIntro({ title, meta, lead, leadSize = 'body', leadClassName, children, className, titleId }: PageIntroProps) {
  return (
    <header className={cn('mt-10', className)}>
      <h1 id={titleId} className="type-h1 max-w-[40rem]">
        {title}
      </h1>
      <p className="mt-2 max-w-[40rem] font-serif text-[1.0625rem] text-ink-2 italic">
        By Dr. Saad Islam
        {meta ? <span className="font-sans text-[0.9375rem] text-ink-3 not-italic"> · {meta}</span> : null}
      </p>
      {lead ? <p className={cn('mt-6 max-w-[40rem]', leadSize === 'lg' && 'type-lead', leadClassName)}>{lead}</p> : null}
      {children ? <div className="mt-6">{children}</div> : null}
    </header>
  )
}

export interface ChapterProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  /** The h2 text. */
  title: ReactNode
  /** id of the h2 (for deep links such as /#limits); defaults to `${id}-title`, or a generated id. */
  headingId?: string
  /** Extra classes for the h2. */
  headingClassName?: string
}

/**
 * A chapter of a page: a section labelled by its h2 (serif 600, 1.75rem;
 * 1.5rem on phones), 1rem above the content, kept to the reading width.
 */
export function Chapter({ title, headingId, headingClassName, id, className, children, ...rest }: ChapterProps) {
  const auto = useId()
  const hid = headingId ?? (id ? `${id}-title` : auto)
  return (
    <section id={id} aria-labelledby={hid} className={cn('mt-18 max-sm:mt-12', className)} {...rest}>
      <h2 id={hid} className={cn('type-h2 mb-4 max-w-[40rem]', headingClassName)}>
        {title}
      </h2>
      {children}
    </section>
  )
}
