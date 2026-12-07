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
 * By Dr. Saad Islam
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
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
}: HeatmapViewerProps) {
  const [opacity, setOpacity] = useState(0.6)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const selectId = useId()
  const sliderId = useId()
  const explainId = useId()

  const { canvas, cam } = result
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
  // At most 26rem wide and 26rem tall on screen (16rem in print): a tall image
  // gets a narrower box instead of a taller one.
  const frameStyle = { aspectRatio: String(aspect), '--frame-w': String(Math.min(1, aspect)) } as CSSProperties

  return (
    <section className={cn('space-y-3', className)} aria-label="Image and heatmap">
      <div className="no-print">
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
          className="relative mx-auto w-full max-w-[calc(26rem*var(--frame-w))] overflow-hidden rounded-xl bg-black ring-1 ring-navy-200 print:max-w-[calc(16rem*var(--frame-w))]"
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
        <figcaption className="mt-2 text-center text-xs text-navy-600">
          {view === 'original' ? (
            <span className="print:hidden">Your original image (shown for reference; it was not uploaded).</span>
          ) : null}
          <span className={cn(view === 'original' && 'hidden print:inline')}>
            {noHeatmap || view === 'image' || !task
              ? result.kind === 'oct'
                ? 'The scan as the AI model saw it (grayscale and resized), shown at the shape of your scan.'
                : 'The image as the AI model saw it (cropped and resized).'
              : `Heatmap for ${task.name} (${formatPercent(task.p, task.thresholds)}) on the image as the AI model saw it.`}
          </span>
        </figcaption>
      </figure>

      {cam ? (
        <div className={cn('no-print space-y-3', view !== 'heatmap' && 'opacity-60')}>
          <div>
            <label htmlFor={selectId} className="mb-1 block text-sm font-medium text-navy-900">
              Show heatmap for
            </label>
            <select
              id={selectId}
              value={camKey ?? ''}
              disabled={view !== 'heatmap'}
              onChange={(e) => onCamKeyChange(e.target.value)}
              data-testid="heatmap-select"
              className="block min-h-11 w-full rounded-xl border border-navy-200 bg-white px-3 text-[0.95rem] text-navy-950 shadow-sm focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed"
            >
              {tasks.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.name} ({formatPercent(t.p, t.thresholds)}){t.experimental ? ', experimental' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="mb-1 flex items-baseline justify-between">
              <label htmlFor={sliderId} className="text-sm font-medium text-navy-900">
                Heatmap opacity
              </label>
              <span className="text-sm text-navy-600 tabular-nums">{Math.round(opacity * 100)}%</span>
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
              className="block h-11 w-full cursor-pointer accent-brand-700 disabled:cursor-not-allowed"
            />
          </div>
          <div aria-hidden="true">
            <div className="h-2.5 rounded-full" style={{ backgroundImage: TURBO_GRADIENT }} />
            <div className="mt-1 flex justify-between text-xs text-navy-600">
              <span>Less influence</span>
              <span>More influence</span>
            </div>
          </div>
        </div>
      ) : null}

      <div id={explainId} className="rounded-xl bg-navy-50/80 p-3 text-xs leading-5 text-navy-700 print:bg-transparent print:p-0">
        <p>
          <strong className="font-semibold text-navy-900">What the heatmap shows:</strong> {HEATMAP_EXPLANATION.means}
        </p>
        <p className="mt-1">
          <strong className="font-semibold text-navy-900">What it does not show:</strong> {HEATMAP_EXPLANATION.doesNotMean}
        </p>
        {noHeatmap && view === 'heatmap' ? (
          <p className="mt-1 font-medium text-navy-800">No heatmap is available for this condition.</p>
        ) : null}
      </div>
    </section>
  )
}
