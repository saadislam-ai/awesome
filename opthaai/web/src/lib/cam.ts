/**
 * Class activation map (CAM) heatmaps.
 *
 * `cam[0, i]` is an `h x w` grid of logits for task `i`. To draw it: min-max
 * normalise to 0..1 (if max == min, draw nothing), upsample bilinearly to the
 * preprocessed canvas size, map through the turbo colormap and use an alpha
 * roughly proportional to the value. The overlay is aligned with the
 * preprocessed canvas (the exact image the model saw), not the original upload.
 *
 * `camToRGBA` is pure (works in a worker or in tests); `drawCamOverlay` is a
 * small DOM helper. `camDisplayAspect` says at which aspect ratio to show the
 * canvas and its overlay (they are drawn together and stretched together, so
 * they stay aligned).
 *
 * By Dr. Saad Islam
 */
import type { ModelKind } from './manifest.ts'

/**
 * Limits of the displayed aspect ratio (width / height) of a canvas: a
 * 3:1 B-scan in a 26rem column is still about 9rem tall, and a tall image
 * is not narrower than a third of its height.
 */
export const CAM_ASPECT_LIMITS = { min: 1 / 3, max: 3 } as const

/**
 * Aspect ratio (width / height) at which to show the preprocessed canvas the
 * model saw, with its CAM overlay.
 *
 * - OCT: the model input is the whole B-scan squashed to a square
 *   (`oct_canvas` in preprocess.py), so it is stretched back to the aspect
 *   ratio of the upload, clamped to `CAM_ASPECT_LIMITS` for extreme shapes.
 * - Fundus: the canvas is a letterboxed square crop of the field of view and
 *   is shown square.
 *
 * Missing or invalid sizes fall back to square.
 */
export function camDisplayAspect(
  kind: ModelKind,
  original: { width: number; height: number } | null | undefined,
): number {
  if (kind !== 'oct' || !original) return 1
  const { width, height } = original
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 1
  const ratio = width / height
  return ratio < CAM_ASPECT_LIMITS.min ? CAM_ASPECT_LIMITS.min : ratio > CAM_ASPECT_LIMITS.max ? CAM_ASPECT_LIMITS.max : ratio
}

/**
 * Turbo colormap (Google, polynomial approximation by Ruofei Du).
 * Input 0..1, output [r, g, b] in 0..255.
 */
export function turbo(t: number): [number, number, number] {
  const x = t < 0 ? 0 : t > 1 ? 1 : t
  const x2 = x * x
  const x3 = x2 * x
  const x4 = x2 * x2
  const x5 = x4 * x
  const r = 0.13572138 + 4.6153926 * x - 42.66032258 * x2 + 132.13108234 * x3 - 152.94239396 * x4 + 59.28637943 * x5
  const g = 0.09140261 + 2.19418839 * x + 4.84296658 * x2 - 14.18503333 * x3 + 4.27729857 * x4 + 2.82956604 * x5
  const b = 0.1066733 + 12.64194608 * x - 60.58204836 * x2 + 110.36276771 * x3 - 89.90310912 * x4 + 27.34824973 * x5
  const to8 = (v: number) => Math.round((v < 0 ? 0 : v > 1 ? 1 : v) * 255)
  return [to8(r), to8(g), to8(b)]
}

/** 256 entry turbo lookup table (RGB interleaved). */
const TURBO_LUT: Uint8ClampedArray = (() => {
  const lut = new Uint8ClampedArray(256 * 3)
  for (let i = 0; i < 256; i++) {
    const [r, g, b] = turbo(i / 255)
    lut[i * 3] = r
    lut[i * 3 + 1] = g
    lut[i * 3 + 2] = b
  }
  return lut
})()

/**
 * Min-max normalises a grid to 0..1. Returns null when the grid is flat
 * (max == min) or contains no finite values: nothing should be drawn.
 */
export function normalizeGrid(grid: ArrayLike<number>): Float64Array | null {
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < grid.length; i++) {
    const v = grid[i]
    if (!Number.isFinite(v)) continue
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  if (!(hi > lo)) return null
  const out = new Float64Array(grid.length)
  const span = hi - lo
  for (let i = 0; i < grid.length; i++) {
    const v = grid[i]
    out[i] = Number.isFinite(v) ? (v - lo) / span : 0
  }
  return out
}

/**
 * Bilinear upsampling of a `gw x gh` grid to `outW x outH`, with pixel
 * centres aligned (align_corners = false) and edge clamping.
 */
export function bilinearUpsample(
  grid: ArrayLike<number>,
  gw: number,
  gh: number,
  outW: number,
  outH: number,
): Float64Array {
  const out = new Float64Array(outW * outH)
  const sx = gw / outW
  const sy = gh / outH
  for (let y = 0; y < outH; y++) {
    let fy = (y + 0.5) * sy - 0.5
    if (fy < 0) fy = 0
    if (fy > gh - 1) fy = gh - 1
    const y0 = Math.floor(fy)
    const y1 = Math.min(y0 + 1, gh - 1)
    const wy = fy - y0
    for (let x = 0; x < outW; x++) {
      let fx = (x + 0.5) * sx - 0.5
      if (fx < 0) fx = 0
      if (fx > gw - 1) fx = gw - 1
      const x0 = Math.floor(fx)
      const x1 = Math.min(x0 + 1, gw - 1)
      const wx = fx - x0
      const top = grid[y0 * gw + x0] * (1 - wx) + grid[y0 * gw + x1] * wx
      const bot = grid[y1 * gw + x0] * (1 - wx) + grid[y1 * gw + x1] * wx
      out[y * outW + x] = top * (1 - wy) + bot * wy
    }
  }
  return out
}

export interface CamRenderOptions {
  /** Maximum alpha (0..1) at the hottest point. Default 0.6. */
  maxAlpha?: number
  /** Values below this (after normalisation) are fully transparent. Default 0.15. */
  floor?: number
  /** Exponent applied to the normalised value for alpha (> 1 hides weak areas). Default 1. */
  gamma?: number
}

/**
 * Renders a CAM grid (`gh x gw`, row-major) as an RGBA overlay of
 * `outW x outH` pixels. Returns null when the grid is flat (draw nothing).
 */
export function camToRGBA(
  grid: ArrayLike<number>,
  gw: number,
  gh: number,
  outW: number,
  outH: number,
  options: CamRenderOptions = {},
): Uint8ClampedArray | null {
  const { maxAlpha = 0.6, floor = 0.15, gamma = 1 } = options
  const norm = normalizeGrid(grid)
  if (!norm) return null
  const up = bilinearUpsample(norm, gw, gh, outW, outH)
  const out = new Uint8ClampedArray(outW * outH * 4)
  const denom = 1 - floor
  for (let i = 0, q = 0; i < up.length; i++, q += 4) {
    const v = up[i] < 0 ? 0 : up[i] > 1 ? 1 : up[i]
    const li = Math.round(v * 255) * 3
    out[q] = TURBO_LUT[li]
    out[q + 1] = TURBO_LUT[li + 1]
    out[q + 2] = TURBO_LUT[li + 2]
    const a = v <= floor ? 0 : Math.pow((v - floor) / denom, gamma) * maxAlpha
    out[q + 3] = Math.round(a * 255)
  }
  return out
}

/**
 * Extracts the grid of task `taskIndex` from a flat `[1, T, h, w]` CAM tensor.
 */
export function camGrid(cam: ArrayLike<number>, taskIndex: number, h: number, w: number): Float32Array {
  const plane = h * w
  const out = new Float32Array(plane)
  const base = taskIndex * plane
  for (let i = 0; i < plane; i++) out[i] = cam[base + i]
  return out
}

/**
 * DOM helper: draws an RGBA overlay (from `camToRGBA`) onto a canvas element,
 * resizing the canvas to `width x height`. Clears the canvas when `rgba` is null.
 * CSS opacity on the canvas element can be used for the opacity slider.
 */
export function drawCamOverlay(
  target: HTMLCanvasElement,
  rgba: Uint8ClampedArray | null,
  width: number,
  height: number,
): void {
  if (target.width !== width) target.width = width
  if (target.height !== height) target.height = height
  const ctx = target.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, width, height)
  if (!rgba) return
  const pixels = new Uint8ClampedArray(width * height * 4)
  pixels.set(rgba.subarray(0, pixels.length))
  ctx.putImageData(new ImageData(pixels, width, height), 0, 0)
}

/** DOM helper: draws RGBA pixels (e.g. the preprocessed canvas) onto a canvas element. */
export function drawRGBA(target: HTMLCanvasElement, rgba: Uint8ClampedArray, width: number, height: number): void {
  drawCamOverlay(target, rgba, width, height)
}
