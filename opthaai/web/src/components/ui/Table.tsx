/**
 * Booktabs table: a 1.5px ink rule above the header and under the last row,
 * a 1px ink rule under the header, 1px grey rules between rows, no zebra,
 * no vertical rules, no backgrounds (styles: `.booktabs` in index.css).
 *
 * The table sits in a named region, so a wide table scrolls sideways on a
 * phone instead of squeezing; its first column stays in place (sticky) below
 * 40rem. The region takes keyboard focus (so it can be scrolled with the
 * arrow keys) only while the table is wider than it: no extra tab stop on
 * wide screens. Pass `scrollHint` for tables with more than 3 columns:
 * phones then see "Scroll sideways for more columns." as a second line of
 * the caption (above the table when it has no caption), so the hint never
 * comes before the table's title.
 *
 * Cell conventions (classes on th/td):
 * - row headers: <th scope="row"> (serif 600, left);
 * - numbers: className="num" (sans, tabular, right aligned, no wrap), on the
 *   header cell too; a confidence range under a value: <span className="ci">;
 * - links in cells are ink with a grey underline.
 *
 *   <Table caption="Five of the twelve fundus conditions." scrollHint>
 *     <thead><tr><th scope="col">Condition</th><th scope="col" className="num">AUC</th></tr></thead>
 *     <tbody><tr><th scope="row">Diabetic retinopathy</th><td className="num">0.946<span className="ci">0.940 to 0.951</span></td></tr></tbody>
 *   </Table>
 *
 * By Dr. Saad Islam
 */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { cn } from '../../lib/cn.ts'

export interface TableProps {
  /** Table caption (left, serif italic; in the "list" variant a sans bold label, put a count in <span className="count">). */
  caption?: ReactNode
  /** Accessible name of the scroll region. Defaults to the caption when it is a string; give it when the caption is not. */
  label?: string
  /** "data" (Models, About): italic caption. "list" (Home): bold sans caption and tighter rows. */
  variant?: 'data' | 'list'
  /** Show "Scroll sideways for more columns." on phones (tables with more than 3 columns). */
  scrollHint?: boolean
  /** Keep the first column in place while the table scrolls sideways on phones (default true). */
  stickyFirstColumn?: boolean
  /** Classes for the outer wrapper (margins, self-start in a grid). */
  className?: string
  /** Classes for the <table> element. */
  tableClassName?: string
  /** <thead>, <tbody> and <tfoot>. */
  children: ReactNode
  /** Optional test id on the <table>. */
  'data-testid'?: string
}

export function Table({
  caption,
  label,
  variant = 'data',
  scrollHint = false,
  stickyFirstColumn = true,
  className,
  tableClassName,
  children,
  'data-testid': testId,
}: TableProps) {
  const name = label ?? (typeof caption === 'string' ? caption : undefined)
  const regionRef = useRef<HTMLDivElement>(null)
  const overflows = useOverflow(regionRef)
  // Visual only (aria-hidden): screen readers move through the cells, they do not need to scroll.
  const hint = scrollHint ? (
    <span aria-hidden="true" className={cn(SCROLL_HINT, caption ? 'mt-0.5 block' : 'mb-1 block')}>
      Scroll sideways for more columns.
    </span>
  ) : null
  return (
    <div className={cn('min-w-0', className)}>
      {caption ? null : hint}
      <div
        ref={regionRef}
        role={name ? 'region' : undefined}
        aria-label={name}
        tabIndex={name && overflows ? 0 : undefined}
        className="relative overflow-x-auto"
      >
        <table
          className={cn('booktabs', variant === 'list' && 'booktabs--list', stickyFirstColumn && 'booktabs--sticky', tableClassName)}
          data-testid={testId}
        >
          {caption ? (
            <caption>
              {caption}
              {hint}
            </caption>
          ) : null}
          {children}
        </table>
      </div>
    </div>
  )
}

const SCROLL_HINT = 'font-sans text-[0.8125rem] leading-normal font-normal text-ink-3 not-italic sm:hidden'

/** True while the element's content is wider than the element (it scrolls sideways); follows resizes. */
function useOverflow(ref: RefObject<HTMLElement | null>): boolean {
  const [overflows, setOverflows] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setOverflows(el.scrollWidth > el.clientWidth + 1)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => ro.disconnect()
  }, [ref])
  return overflows
}
