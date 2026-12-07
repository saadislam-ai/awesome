/**
 * "Try a sample" gallery, driven by `manifest.samples`.
 * Each sample is a button that adds the image to the analyzer.
 *
 * Layouts: "grid" (thumbnails with caption and credit) and "compact" (small
 * tiles that wrap onto as many rows as needed, so every sample stays visible
 * and reachable; the credits are listed once under the tiles). Both show the
 * caption without the modality (it is on the image badge) or the source in
 * brackets (the credit names it), so the diagnosis fits on narrow tiles.
 * By Dr. Saad Islam
 */
import { useEffect, useId, useRef, useState } from 'react'
import { publicUrl, type SampleSpec } from '../../lib/manifest.ts'
import { cn } from '../../lib/cn.ts'
import { MODALITY_NOUN } from './model.ts'
import { compactCaption, creditsByModality } from './samples.ts'

export interface SampleGalleryProps {
  samples: SampleSpec[]
  onSample: (sample: SampleSpec) => void
  /**
   * Number of samples shown at first; a "Show N more samples" button below
   * reveals the rest (so every sample stays reachable).
   */
  limit?: number
  /** "grid": thumbnails with captions and credits; "compact": small wrapping tiles, credits listed once. */
  layout?: 'grid' | 'compact'
  title?: string
  headingLevel?: 'h2' | 'h3'
  className?: string
  disabled?: boolean
  /** Fixed number of grid columns (grid layout only). */
  columns?: 2 | 3
}

export function SampleGallery({
  samples,
  onSample,
  limit,
  layout = 'grid',
  title = 'No image at hand? Try a sample',
  headingLevel = 'h2',
  className,
  disabled,
  columns,
}: SampleGalleryProps) {
  const headingId = useId()
  const Heading = headingLevel
  const [expanded, setExpanded] = useState(false)
  const [focusIndex, setFocusIndex] = useState<number | null>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const hiddenCount = typeof limit === 'number' && !expanded ? Math.max(0, samples.length - limit) : 0
  const shown = hiddenCount > 0 ? samples.slice(0, limit) : samples

  // The "Show more" button disappears when pressed: focus moves to the first
  // sample it revealed instead of falling back to the page.
  useEffect(() => {
    if (focusIndex === null) return
    listRef.current?.querySelectorAll<HTMLButtonElement>('[data-testid="sample-button"]')[focusIndex]?.focus()
    setFocusIndex(null)
  }, [focusIndex])

  if (shown.length === 0) return null
  const compact = layout === 'compact'
  const credits = compact ? creditsByModality(shown) : ''
  return (
    <section aria-labelledby={headingId} className={className}>
      <Heading id={headingId} className="text-base font-semibold tracking-tight">
        {title}
      </Heading>
      <p className="mt-1 text-sm text-navy-600">Public research images. Select one to analyze it.</p>
      <ul
        ref={listRef}
        className={cn(
          'mt-3',
          compact
            ? 'grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))]'
            : columns === 3
              ? 'grid grid-cols-3 gap-2.5 sm:gap-3'
              : columns === 2
                ? 'grid grid-cols-2 gap-3'
                : 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3',
        )}
      >
        {shown.map((s) => (
          <li key={s.file}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onSample(s)}
              data-testid="sample-button"
              data-sample={s.file}
              className="group relative flex h-full w-full flex-col overflow-hidden rounded-xl border border-navy-100 bg-white text-left shadow-card transition-shadow hover:shadow-card-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {/* No aria-label: the name is built from the visible text (WCAG 2.5.3 Label in Name). */}
              <span className="sr-only">Analyze sample: </span>
              <span className={cn('relative block w-full overflow-hidden bg-navy-950', compact ? 'aspect-[16/10]' : 'aspect-[4/3]')}>
                <img
                  src={publicUrl(s.file)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <span
                  className={cn(
                    'absolute rounded-md bg-navy-950/80 font-semibold text-white',
                    compact ? 'top-1 left-1 px-1 py-px text-[0.65rem]' : 'top-1.5 left-1.5 px-1.5 py-0.5 text-[0.7rem]',
                  )}
                >
                  {MODALITY_NOUN[s.modality] ?? s.modality}
                </span>
              </span>
              {compact ? (
                <span className="block px-2 py-1.5">
                  {/* Padding on the wrapper: on the clamped element it would show part of a third line. */}
                  <span className="line-clamp-3 text-[0.7rem] leading-snug font-medium break-words hyphens-auto text-navy-900">
                    {compactCaption(s.caption, s.modality)}
                  </span>
                </span>
              ) : (
                <span className="flex flex-1 flex-col gap-1 p-2.5">
                  <span className="line-clamp-3 text-xs leading-snug font-medium break-words hyphens-auto text-navy-900">
                    {compactCaption(s.caption, s.modality)}
                  </span>
                  <span className="mt-auto text-[0.7rem] leading-snug text-navy-500">Credit: {s.credit}</span>
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {hiddenCount > 0 ? (
        <button
          type="button"
          onClick={() => {
            setExpanded(true)
            setFocusIndex(shown.length)
          }}
          data-testid="sample-show-more"
          className="mt-3 inline-flex min-h-9 items-center rounded-lg px-1 text-sm font-semibold text-brand-700 underline decoration-brand-300 underline-offset-4 hover:decoration-brand-700"
        >
          Show {hiddenCount} more sample{hiddenCount === 1 ? '' : 's'}
        </button>
      ) : null}
      {credits ? <p className="mt-2 text-[0.7rem] leading-snug text-navy-500">Credits. {credits}.</p> : null}
    </section>
  )
}
