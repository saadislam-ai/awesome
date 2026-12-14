/**
 * "Try a sample" gallery, driven by `manifest.samples`.
 * Each sample is a button that adds the image to the analyzer.
 *
 * Layouts: "grid" (lettered figures: the image on black, then the letter,
 * the caption and the credit under it, four in a row on wide screens and
 * two on phones) and "compact" (small tiles that wrap onto as many rows as
 * needed, so every sample stays visible and reachable; the credits are
 * listed once under the tiles). The grid caption is the manifest caption
 * without the source in brackets (the credit names it); the compact one
 * also leaves out the modality, so the diagnosis fits on narrow tiles.
 * Captions wrap only between words (no hyphenation), so every tile is wider
 * than the longest caption word, "neovascularization": compact tiles are at
 * least 7.5rem, and grid captions step down to 0.875rem on phones narrower
 * than 360px, where two grid columns are only about 132px wide.
 * No boxes or shadows: hovering underlines the caption, and keyboard focus
 * draws the ink outline around the whole figure.
 * By Dr. Saad Islam
 */
import { useEffect, useId, useRef, useState } from 'react'
import { publicUrl, type SampleSpec } from '../../lib/manifest.ts'
import { cn } from '../../lib/cn.ts'
import { compactCaption, creditsByModality } from './samples.ts'

export interface SampleGalleryProps {
  samples: SampleSpec[]
  onSample: (sample: SampleSpec) => void
  /**
   * Number of samples shown at first; a "Show N more samples" button below
   * reveals the rest (so every sample stays reachable).
   */
  limit?: number
  /** "grid": lettered figures with captions and credits; "compact": small wrapping tiles, credits listed once. */
  layout?: 'grid' | 'compact'
  title?: string
  /** Classes for the title in place of the default (Home sets it as a plain sentence). */
  titleClassName?: string
  /** Line under the title; null for none. */
  intro?: string | null
  headingLevel?: 'h2' | 'h3'
  className?: string
  disabled?: boolean
  /** Number of grid columns on wide screens (grid layout only; phones always show two). */
  columns?: 2 | 3 | 4
}

/** Sample letters: a, b, c, ... */
const letter = (i: number) => String.fromCharCode(97 + (i % 26))

/** The manifest caption without a trailing source in brackets: "Fundus photo, moderate diabetic retinopathy". */
function figureCaption(caption: string): string {
  const text = caption.trim()
  return text.replace(/\s*\([^()]*\)\s*$/, '') || text
}

const GRID_COLUMNS = {
  2: 'grid-cols-2',
  3: 'grid-cols-2 sm:grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-4',
} as const

export function SampleGallery({
  samples,
  onSample,
  limit,
  layout = 'grid',
  title = 'No image at hand? Try a sample',
  titleClassName,
  intro = 'Public research images. Select one to analyze it.',
  headingLevel = 'h2',
  className,
  disabled,
  columns = 4,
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
      <Heading id={headingId} className={titleClassName ?? 'font-serif text-[1.125rem] leading-snug font-semibold'}>
        {title}
      </Heading>
      {intro ? <p className="mt-1 font-serif text-[0.9375rem] leading-normal text-ink-2">{intro}</p> : null}
      <ul
        ref={listRef}
        className={cn(
          'mt-3',
          compact ? 'grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-x-3 gap-y-4' : cn('grid gap-x-4 gap-y-6', GRID_COLUMNS[columns]),
        )}
      >
        {shown.map((s, i) => (
          <li key={s.file} className="min-w-0">
            <button
              type="button"
              disabled={disabled}
              // The second click of a double click would add the same sample again.
              onClick={(e) => e.detail < 2 && onSample(s)}
              data-testid="sample-button"
              data-sample={s.file}
              className="group block w-full cursor-pointer text-left text-ink disabled:cursor-not-allowed disabled:opacity-60"
            >
              {/* No aria-label: the name is built from the visible text (WCAG 2.5.3 Label in Name). */}
              <span className="sr-only">Analyze sample: </span>
              <img
                src={publicUrl(s.file)}
                alt=""
                loading="lazy"
                decoding="async"
                className={cn('block w-full bg-black object-cover', compact ? 'aspect-[16/10]' : 'aspect-[4/3]')}
              />
              <span
                className={cn(
                  'mt-2 block font-serif leading-[1.35] group-hover:underline group-hover:underline-offset-[0.18em]',
                  compact ? 'text-[0.8125rem]' : 'text-[0.9375rem] max-[22.5rem]:text-[0.875rem]',
                )}
              >
                <b aria-hidden="true" className="mr-1 font-sans text-[0.875rem] font-bold">
                  {letter(i)}
                </b>
                {compact ? compactCaption(s.caption, s.modality) : figureCaption(s.caption)}
              </span>
              {compact ? null : (
                <span className="mt-0.5 block font-sans text-[0.8125rem] leading-snug text-ink-3">
                  <span className="sr-only">Credit: </span>
                  {s.credit}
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
          className="mt-3 inline-flex min-h-9 items-center font-sans text-[0.9375rem] font-semibold text-link underline underline-offset-[0.18em] hover:text-link-hover hover:decoration-2"
        >
          Show {hiddenCount} more sample{hiddenCount === 1 ? '' : 's'}
        </button>
      ) : null}
      {credits ? <p className="mt-2 font-sans text-[0.8125rem] leading-snug text-ink-3">Credits. {credits}.</p> : null}
    </section>
  )
}
