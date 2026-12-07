/**
 * "Try a sample" gallery, driven by `manifest.samples`.
 * Each sample is a button that adds the image to the analyzer.
 * By Dr. Saad Islam
 */
import { useId } from 'react'
import { publicUrl, type SampleSpec } from '../../lib/manifest.ts'
import { cn } from '../../lib/cn.ts'
import { MODALITY_NOUN } from './model.ts'

export interface SampleGalleryProps {
  samples: SampleSpec[]
  onSample: (sample: SampleSpec) => void
  /** Limit the number of samples shown. */
  limit?: number
  /** "grid": thumbnails with captions; "strip": compact horizontal row. */
  layout?: 'grid' | 'strip'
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
  const shown = typeof limit === 'number' ? samples.slice(0, limit) : samples
  if (shown.length === 0) return null
  return (
    <section aria-labelledby={headingId} className={className}>
      <Heading id={headingId} className="text-base font-semibold tracking-tight">
        {title}
      </Heading>
      <p className="mt-1 text-sm text-navy-600">Public research images. Select one to analyze it.</p>
      <ul
        className={cn(
          'mt-3',
          layout === 'strip'
            ? '-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2'
            : columns === 3
              ? 'grid grid-cols-3 gap-2.5 sm:gap-3'
              : columns === 2
                ? 'grid grid-cols-2 gap-3'
                : 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3',
        )}
      >
        {shown.map((s) => (
          <li key={s.file} className={layout === 'strip' ? 'w-36 shrink-0 snap-start' : undefined}>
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
              <span className="relative block aspect-[4/3] w-full overflow-hidden bg-navy-950">
                <img
                  src={publicUrl(s.file)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <span className="absolute top-1.5 left-1.5 rounded-md bg-navy-950/80 px-1.5 py-0.5 text-[0.7rem] font-semibold text-white">
                  {MODALITY_NOUN[s.modality] ?? s.modality}
                </span>
              </span>
              <span className="flex flex-1 flex-col gap-1 p-2.5">
                <span className="line-clamp-3 text-xs leading-snug font-medium text-navy-900">{s.caption}</span>
                <span className="mt-auto text-[0.7rem] leading-snug text-navy-500">Credit: {s.credit}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
