/**
 * Simple, lenient image quality heuristics computed on the preprocessed
 * canvas (the exact image the model sees). They only produce non-blocking
 * hints such as "very dark" or "may be blurry"; they never stop an analysis.
 *
 * Thresholds were set loosely on public sample images so that ordinary
 * clinical photos do not trigger warnings.
 *
 * By Dr. Saad Islam
 */
import type { PipelineKind } from './preprocess.ts'

export type QualityCode = 'dark' | 'bright' | 'low_contrast' | 'blurry' | 'small_fov' | 'low_resolution'

export interface QualityWarning {
  code: QualityCode
  /** Plain-language, non-alarming message for the user. */
  message: string
}

export interface QualityMetrics {
  /** Mean luminance (0..255) inside the non-black area. */
  brightness: number
  /** Standard deviation of luminance inside the non-black area. */
  contrast: number
  /** Variance of the 4-neighbour Laplacian inside the non-black area (higher is sharper). */
  sharpness: number
  /** Fraction of canvas pixels that are not black (0..1). */
  coverage: number
}

export interface QualityReport {
  metrics: QualityMetrics
  warnings: QualityWarning[]
}

/** Luminance below this value counts as black background. */
export const BLACK_LEVEL = 10

interface Limits {
  dark: number
  bright: number
  lowContrast: number
  blurry: number
  minCoverage: number
  minShortSide: number
}

const LIMITS: Record<'fundus' | 'oct', Limits> = {
  fundus: { dark: 25, bright: 225, lowContrast: 5, blurry: 1.5, minCoverage: 0.2, minShortSide: 300 },
  oct: { dark: 12, bright: 230, lowContrast: 8, blurry: 0.8, minCoverage: 0, minShortSide: 200 },
}

/** Computes the raw quality metrics of a `size x size x 3` canvas (0..255). */
export function qualityMetrics(canvas: Float64Array, width: number, height: number): QualityMetrics {
  const n = width * height
  const g = new Float64Array(n)
  const mask = new Uint8Array(n)
  let count = 0
  let sum = 0
  let sumSq = 0
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    const y = 0.299 * canvas[p] + 0.587 * canvas[p + 1] + 0.114 * canvas[p + 2]
    g[i] = y
    if (y > BLACK_LEVEL) {
      mask[i] = 1
      count++
      sum += y
      sumSq += y * y
    }
  }
  const brightness = count > 0 ? sum / count : 0
  const contrast = count > 0 ? Math.sqrt(Math.max(0, sumSq / count - brightness * brightness)) : 0

  // Laplacian variance over interior pixels whose whole 4-neighbourhood is inside the mask,
  // so the edge of the circular field of view does not count as "sharp".
  let lc = 0
  let ls = 0
  let lss = 0
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x
      if (!(mask[i] && mask[i - 1] && mask[i + 1] && mask[i - width] && mask[i + width])) continue
      const l = g[i - 1] + g[i + 1] + g[i - width] + g[i + width] - 4 * g[i]
      lc++
      ls += l
      lss += l * l
    }
  }
  const lm = lc > 0 ? ls / lc : 0
  const sharpness = lc > 0 ? Math.max(0, lss / lc - lm * lm) : 0

  return { brightness, contrast, sharpness, coverage: n > 0 ? count / n : 0 }
}

/**
 * Quality hints for a preprocessed canvas. `original` (the decoded upload
 * size) enables the low resolution hint.
 */
export function assessQuality(
  canvas: Float64Array,
  size: number,
  kind: PipelineKind,
  original?: { width: number; height: number },
): QualityReport {
  const metrics = qualityMetrics(canvas, size, size)
  const warnings: QualityWarning[] = []
  if (kind === 'gate') return { metrics, warnings }
  const lim = LIMITS[kind]
  const what = kind === 'fundus' ? 'photo' : 'scan'

  if (metrics.coverage < 0.02) {
    warnings.push({ code: 'dark', message: `The ${what} looks almost completely black. Results are unreliable.` })
    return { metrics, warnings }
  }
  if (metrics.brightness < lim.dark) {
    warnings.push({ code: 'dark', message: `The ${what} looks very dark, which can hide details and lower accuracy.` })
  } else if (metrics.brightness > lim.bright) {
    warnings.push({ code: 'bright', message: `The ${what} looks overexposed (very bright), which can hide details.` })
  }
  if (metrics.contrast < lim.lowContrast) {
    warnings.push({ code: 'low_contrast', message: `The ${what} has very low contrast, so fine details may be missed.` })
  }
  if (metrics.sharpness < lim.blurry) {
    warnings.push({ code: 'blurry', message: `The ${what} may be out of focus or blurry. A sharper image gives more reliable results.` })
  }
  if (kind === 'fundus' && metrics.coverage < lim.minCoverage) {
    warnings.push({
      code: 'small_fov',
      message: 'The visible retina covers only a small part of the image. Crop closer to the retina if you can.',
    })
  }
  if (original && Math.min(original.width, original.height) < lim.minShortSide) {
    warnings.push({
      code: 'low_resolution',
      message: `The image is small (${original.width} x ${original.height} pixels). Higher resolution images give more reliable results.`,
    })
  }
  return { metrics, warnings }
}
