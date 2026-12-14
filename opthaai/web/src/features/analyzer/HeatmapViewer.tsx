/**
 * Heatmap viewer: shows the preprocessed image the model saw (the CAM is
 * aligned with it, not with the original upload) with the class activation
 * map of the selected condition overlaid. Controls: which condition, overlay
 * opacity, and a view toggle (heatmap / image only / original upload).
 *
 * The visible canvas is composited (base image + overlay at the chosen
 * opacity), so it also prints correctly in the report. Base and overlay are
 * stretched together to the display aspect ratio (`camDisplayAspect`): square
 * for fundus photos, the shape of the upload for OCT B-scans (the model saw
 * them squashed to a square), so the two always stay aligned.
 *
 * Layout: the view switch, the image on black (no frame), an italic caption,
 * the heatmap controls and the colour key (26rem wide at most, as the image),
 * then the explanation as plain paragraphs with a bold lead-in and, when the
 * image has no quality hints, the image quality line (`children`; the hints
 * themselves are shown above the result summary, see ImageCard.tsx). When
 * there is room (about 43rem and wider, in one column) the explanation sits
 * beside the image instead of under it, at most 40rem wide.
 *
 * In the two-column result grid on windows at least 600px tall (`lg-sticky`
 * in index.css) the whole viewer is sticky, so it stays in view beside a long
 * condition list, and it always fits the window: the image is sized from the
 * window height (as large as on other screens when the window is tall
 * enough), and the explanation and image quality line sit right under the
 * colour key behind an "About the heatmap" toggle, open from the start when
 * there is no heatmap. Opened on a short window, the viewer scrolls on its
 * own to show the text; it never grows taller than the window. Print keeps
 * the image, the caption and the explanation only, one under the other.
 *
 * By Dr. Saad Islam
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react'
import { fieldLabelClass, rangeClass, selectClass } from '../../components/ui/Field.tsx'
import { SegmentedControl } from '../../components/ui/SegmentedControl.tsx'
import { camDisplayAspect, camGrid, camToRGBA, turbo } from '../../lib/cam.ts'
import type { ModelResult, TaskResult } from '../../lib/inference-protocol.ts'
import { formatPercent } from '../../lib/math.ts'
import { cn } from '../../lib/cn.ts'
import { HEATMAP_EXPLANATION } from './advice.ts'
import { heatmapImageLabel, type HeatmapView } from './heatmapView.ts'

export type { HeatmapView }

export interface HeatmapViewerProps {
  result: ModelResult
  /** Tasks offered in the selector, in display order. */
  tasks: TaskResult[]
  camKey: string | null
  onCamKeyChange: (key: string) => void
  /** Heatmap, image only or original upload (state of the result card, shared with the condition list). */
  view: HeatmapView
  onViewChange: (view: HeatmapView) => void
  previewUrl: string
  fileName: string
  className?: string
  /** More about the image under the explanation (the "no quality problems" line). */
  children?: ReactNode
  /** The image with its view switch and heatmap controls, e.g. to scroll to it. */
  mediaRef?: Ref<HTMLDivElement>
}

function makeCanvas(rgba: Uint8ClampedArray, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  if (ctx) {
    const px = new Uint8ClampedArray(w * h * 4)
    px.set(rgba.subarray(0, px.length))
    ctx.putImageData(new ImageData(px, w, h), 0, 0)
  }
  return c
}

/** CSS gradient of the turbo colormap for the legend. */
const TURBO_GRADIENT = `linear-gradient(to right, ${[0, 0.2, 0.4, 0.6, 0.8, 1]
  .map((t) => {
    const [r, g, b] = turbo(t)
    return `rgb(${r} ${g} ${b}) ${t * 100}%`
  })
  .join(', ')})`

export function HeatmapViewer({
  result,
  tasks,
  camKey,
  onCamKeyChange,
  view,
  onViewChange,
  previewUrl,
  fileName,
  className,
  children,
  mediaRef,
}: HeatmapViewerProps) {
  const [opacity, setOpacity] = useState(0.6)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const aboutRef = useRef<HTMLDivElement>(null)
  const selectId = useId()
  const sliderId = useId()
  const explainId = useId()
  const aboutId = useId()

  const { canvas, cam } = result
  // The "About the heatmap" toggle (lg-sticky windows only): open from the start when there is no heatmap at
  // all, as the viewer is short then and the text explains why.
  const [aboutOpen, setAboutOpen] = useState(() => !cam)
  const task = tasks.find((t) => t.key === camKey) ?? null
  const aspect = camDisplayAspect(result.kind, result.original)

  const base = useMemo(() => makeCanvas(canvas.data, canvas.width, canvas.height), [canvas])

  const overlay = useMemo(() => {
    if (!cam || !task || task.index >= cam.tasks) return null
    const grid = camGrid(cam.data, task.index, cam.height, cam.width)
    const rgba = camToRGBA(grid, cam.width, cam.height, canvas.width, canvas.height, { maxAlpha: 1, floor: 0.12 })
    return rgba ? makeCanvas(rgba, canvas.width, canvas.height) : null
  }, [cam, task, canvas.width, canvas.height])

  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    if (el.width !== canvas.width) el.width = canvas.width
    if (el.height !== canvas.height) el.height = canvas.height
    const ctx = el.getContext('2d')
    if (!ctx) return
    ctx.globalAlpha = 1
    ctx.clearRect(0, 0, el.width, el.height)
    ctx.drawImage(base, 0, 0)
    if (overlay && view !== 'image') {
      ctx.globalAlpha = opacity
      ctx.drawImage(overlay, 0, 0)
      ctx.globalAlpha = 1
    }
    el.dataset.overlay = overlay && view !== 'image' ? task?.key ?? '' : ''
  }, [base, overlay, opacity, view, canvas.width, canvas.height, task?.key])

  const noHeatmap = !cam || !task || !overlay
  const viewLabel = heatmapImageLabel({ kind: result.kind, view, fileName, heatmapFor: noHeatmap ? null : (task?.name ?? null) })
  // At most 26rem wide and 26rem tall on screen (62mm, the width of the image
  // column, in print): a tall image gets a narrower box instead of a taller one.
  // On lg-sticky windows also no taller than the window minus the rest of the
  // sticky block (--frame-rest), so the whole block fits: window margins 1.25rem,
  // block padding 0.75, view switch 3.125, caption (two lines) 3.3125, heatmap
  // controls and colour key 12.65 (when there is a heatmap), gap 0.5 and the
  // "About" toggle 2, with 0.16 to spare.
  const frameStyle = {
    aspectRatio: String(aspect),
    '--frame-w': String(Math.min(1, aspect)),
    '--frame-a': String(aspect),
    '--frame-rest': cam ? '23.75rem' : '11.1rem',
  } as CSSProperties

  function toggleAbout() {
    const open = !aboutOpen
    setAboutOpen(open)
    // On a short window the text opens below the bottom of the sticky block: scroll the block (and the page,
    // when the block is not yet at the top of the window) just enough to show it.
    if (open) requestAnimationFrame(() => aboutRef.current?.scrollIntoView({ block: 'nearest' }))
  }

  return (
    <section
      className={cn(
        // Image block (26rem) and explanation (15rem and up) side by side when both fit, else one under the other.
        'flex flex-wrap items-start gap-x-8 gap-y-4 print:block',
        // lg-sticky: one column that stays in view and never grows taller than the window (it scrolls on its own
        // when the About text is open on a short window). The 0.375rem padding (offset by a negative margin, and
        // as scroll padding) keeps the focus outlines of the controls inside the scroll box.
        'lg-sticky:sticky lg-sticky:top-2.5 lg-sticky:-m-1.5 lg-sticky:max-h-[calc(100svh-1.25rem)] lg-sticky:flex-col lg-sticky:flex-nowrap lg-sticky:items-stretch lg-sticky:gap-y-2 lg-sticky:overflow-y-auto lg-sticky:scroll-py-1.5 lg-sticky:p-1.5',
        className,
      )}
      aria-label="Image and heatmap"
    >
      <div className="min-w-0 flex-[0_1_26rem] lg-sticky:flex-none print:block">
        <div ref={mediaRef}>
          <div className="no-print mb-3">
            <SegmentedControl<HeatmapView>
              label="Image view"
              size="sm"
              value={view}
              onChange={onViewChange}
              options={[
                { value: 'heatmap', label: 'Heatmap', description: 'Model input with the heatmap overlaid' },
                { value: 'image', label: 'Image only', description: 'The image exactly as the model saw it' },
                { value: 'original', label: 'Original', description: 'Your original upload' },
              ]}
            />
          </div>

          <figure className="print-avoid-break">
            <div
              style={frameStyle}
              data-aspect={aspect.toFixed(3)}
              className="print-exact relative w-full max-w-[calc(26rem*var(--frame-w))] overflow-hidden bg-black print:max-w-[calc(62mm*var(--frame-w))] lg-sticky:max-w-[min(calc(26rem*var(--frame-w)),calc((100svh-var(--frame-rest))*var(--frame-a)))]"
            >
              <canvas
                ref={canvasRef}
                width={canvas.width}
                height={canvas.height}
                role="img"
                aria-label={viewLabel}
                aria-describedby={explainId}
                data-testid="heatmap-canvas"
                className={cn('absolute inset-0 h-full w-full', view === 'original' && 'hidden print:block')}
              />
              {view === 'original' ? (
                <img src={previewUrl} alt={viewLabel} className="absolute inset-0 h-full w-full object-contain print:hidden" />
              ) : null}
            </div>
            <figcaption className="mt-2 max-w-[26rem] font-serif text-[0.9375rem] leading-normal text-ink-2 italic">
              {view === 'original' ? (
                <span className="print:hidden">Your original image (shown for reference; it was not uploaded).</span>
              ) : null}
              <span className={cn(view === 'original' && 'hidden print:inline')}>
                {noHeatmap || view === 'image' || !task
                  ? result.kind === 'oct'
                    ? 'The scan as the model saw it (grayscale and resized), shown at the shape of your scan.'
                    : 'The image as the model saw it (cropped and resized).'
                  : `Heatmap for ${task.name} (${formatPercent(task.p, task.thresholds)}), on the image as the model saw it.`}
              </span>
            </figcaption>
          </figure>

          {cam ? (
            <div className={cn('no-print mt-4 space-y-3', view !== 'heatmap' && 'opacity-60')}>
              <div>
                <label htmlFor={selectId} className={cn(fieldLabelClass, 'mb-1.5')}>
                  Show heatmap for
                </label>
                <select
                  id={selectId}
                  value={camKey ?? ''}
                  disabled={view !== 'heatmap'}
                  onChange={(e) => onCamKeyChange(e.target.value)}
                  data-testid="heatmap-select"
                  className={cn(selectClass, 'block disabled:cursor-not-allowed')}
                >
                  {tasks.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.name} ({formatPercent(t.p, t.thresholds)}){t.experimental ? ', experimental' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <div className="flex items-baseline gap-2">
                  <label htmlFor={sliderId} className={fieldLabelClass}>
                    Heatmap opacity
                  </label>
                  <span className="font-sans text-[0.875rem] text-ink-2 tabular-nums">{Math.round(opacity * 100)}%</span>
                </div>
                <input
                  id={sliderId}
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(opacity * 100)}
                  disabled={view !== 'heatmap'}
                  onChange={(e) => setOpacity(Number(e.target.value) / 100)}
                  aria-valuetext={`${Math.round(opacity * 100)}%`}
                  className={cn(rangeClass, 'block h-9 cursor-pointer disabled:cursor-not-allowed')}
                />
              </div>
              <div aria-hidden="true">
                <div className="h-2.5 border border-rule-strong" style={{ backgroundImage: TURBO_GRADIENT }} />
                <div className="mt-1 flex justify-between font-sans text-[0.8125rem] text-ink-3">
                  <span>Less influence</span>
                  <span>More influence</span>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="min-w-0 max-w-[40rem] flex-[1_1_15rem] lg-sticky:flex-none print:mt-4 print:max-w-none">
        {/* lg-sticky only: the explanation and the image quality line right under the colour key, behind a toggle,
            so the block still fits the window. Elsewhere (and in print) they are always shown, without the toggle. */}
        <button
          type="button"
          aria-expanded={aboutOpen}
          aria-controls={aboutId}
          onClick={toggleAbout}
          className="disclose no-print hidden min-h-8 items-center lg-sticky:inline-flex"
        >
          {children ? 'About the heatmap and image quality' : 'About the heatmap'}
        </button>
        <div
          ref={aboutRef}
          id={aboutId}
          className={cn('lg-sticky:mt-1 lg-sticky:border-l-2 lg-sticky:border-rule lg-sticky:pl-3', !aboutOpen && 'lg-sticky:hidden')}
        >
          <div id={explainId} className="space-y-2 font-serif text-[0.9375rem] leading-[1.55] text-ink-2">
            <p>
              <strong className="font-[650] text-ink">What it shows.</strong> {HEATMAP_EXPLANATION.means}
            </p>
            <p>
              <strong className="font-[650] text-ink">What it does not show.</strong> {HEATMAP_EXPLANATION.doesNotMean}
            </p>
            {noHeatmap && view === 'heatmap' ? (
              <p className="font-[650] text-ink">No heatmap is available for this condition.</p>
            ) : null}
          </div>
          {children}
        </div>
      </div>
    </section>
  )
}
