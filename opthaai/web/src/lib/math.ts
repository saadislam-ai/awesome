/**
 * Numeric helpers for model outputs: sigmoid, softmax, calibration and
 * risk bands (MODEL_INTERFACE.md, section 1).
 *
 * By Dr. Saad Islam
 */
import type { Calibration, Thresholds } from './manifest.ts'

/** Risk band of a calibrated probability. */
export type Band = 'low' | 'possible' | 'likely'

/** Numerically stable logistic sigmoid. */
export function sigmoid(z: number): number {
  if (z >= 0) {
    const e = Math.exp(-z)
    return 1 / (1 + e)
  }
  const e = Math.exp(z)
  return e / (1 + e)
}

/** Inverse of the sigmoid (log odds), clamped away from 0 and 1. */
export function logit(p: number, eps = 1e-7): number {
  const q = clamp(p, eps, 1 - eps)
  return Math.log(q / (1 - q))
}

/** Numerically stable softmax. Returns plain numbers that sum to 1. */
export function softmax(logits: ArrayLike<number>): number[] {
  const n = logits.length
  if (n === 0) return []
  let max = -Infinity
  for (let i = 0; i < n; i++) if (logits[i] > max) max = logits[i]
  const out = new Array<number>(n)
  let sum = 0
  for (let i = 0; i < n; i++) {
    const e = Math.exp(logits[i] - max)
    out[i] = e
    sum += e
  }
  for (let i = 0; i < n; i++) out[i] /= sum
  return out
}

/**
 * Calibrated probability of a task: `p = sigmoid(a * z + b)` where `z` is the
 * raw logit (independent multi-label probabilities, they do not sum to 1).
 */
export function calibratedProbability(z: number, calibration: Calibration = { a: 1, b: 0 }): number {
  return sigmoid(calibration.a * z + calibration.b)
}

/**
 * Risk band of a calibrated probability:
 * `p < screen` is Low, `screen <= p < high` is Possible, `p >= high` is Likely.
 */
export function band(p: number, thresholds: Thresholds): Band {
  if (p >= thresholds.high) return 'likely'
  if (p >= thresholds.screen) return 'possible'
  return 'low'
}

/** Ordering of bands for sorting (higher is more concerning). */
export const BAND_RANK: Record<Band, number> = { low: 0, possible: 1, likely: 2 }

/** Plain-language label of a band. */
export const BAND_LABEL: Record<Band, string> = {
  low: 'Low',
  possible: 'Possible',
  likely: 'Likely',
}

/** Short advice attached to each band. */
export const BAND_ADVICE: Record<Band, string> = {
  low: 'No strong signal found by the model.',
  possible: 'Consider an eye examination.',
  likely: 'See an eye care professional.',
}

/** Index of the largest value (first one on ties); -1 for an empty array. */
export function argmax(values: ArrayLike<number>): number {
  let best = -1
  let bestV = -Infinity
  for (let i = 0; i < values.length; i++) {
    if (values[i] > bestV) {
      bestV = values[i]
      best = i
    }
  }
  return best
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x
}

/** Arithmetic mean of an array (0 for an empty one). */
export function mean(values: ArrayLike<number>): number {
  if (values.length === 0) return 0
  let s = 0
  for (let i = 0; i < values.length; i++) s += values[i]
  return s / values.length
}

/** Band thresholds as a task's `{ screen, high }` or a plain list of probabilities (0..1). */
export type ThresholdsLike = Thresholds | readonly number[]

/** Usable thresholds (finite, strictly between 0 and 1), as probabilities. */
function thresholdList(thresholds: ThresholdsLike | null | undefined): number[] {
  if (!thresholds) return []
  const list: readonly number[] = 'screen' in thresholds ? [thresholds.screen, thresholds.high] : thresholds
  return list.filter((t) => Number.isFinite(t) && t > 0 && t < 1)
}

/** Most decimals ever shown (only reached when two thresholds are less than 0.1 points apart). */
const MAX_DECIMALS = 3

/** Tolerance for float noise when a threshold sits exactly on the display grid (0.3 * 100 is 30.000000000000004). */
const GRID_EPS = 1e-9

/**
 * Formats a probability as a percentage for display.
 *
 * - Whole percent from 10 percent up; one decimal below 10 percent and
 *   within 1 percentage point of a band threshold.
 * - Never a misleading "0%" or "100%": tiny values show as "<0.1%" and
 *   values that round to 100 as ">99%" (or ">99.9%").
 * - With `thresholds` (the task's band thresholds) the displayed number
 *   never contradicts the band (`band()`: `p >= t` is at or above the
 *   threshold): a value below a threshold always shows a smaller number
 *   than the threshold, and a value at or above it never shows a smaller
 *   one, so two values in different bands never share a label and a value
 *   at or above a threshold is never shown as "<0.1%". Near a threshold the
 *   number is rounded towards the band side (at most 0.1 points off).
 *   Format the thresholds themselves with the same call
 *   (`formatPercent(t.screen, t)`): they are rounded up onto the display
 *   grid, which is exactly the boundary the probabilities respect.
 */
export function formatPercent(p: number, thresholds?: ThresholdsLike | null): string {
  if (!Number.isFinite(p)) return 'n/a'
  const x = clamp(p, 0, 1)
  const v = x * 100
  const ts = thresholdList(thresholds)
  let decimals = v < 10 || ts.some((t) => Math.abs(v - t * 100) < 1) ? 1 : 0
  let units = bandSafeUnits(x, ts, decimals)
  while (units === null && decimals < MAX_DECIMALS) {
    decimals += 1
    units = bandSafeUnits(x, ts, decimals)
  }
  const scale = 10 ** decimals
  // No consistent value at any precision (thresholds closer than 0.001 points): plain rounding.
  const u = units ?? Math.round(v * scale + GRID_EPS)
  const step = 1 / scale
  if (u <= 0) return `<${step.toFixed(decimals)}%`
  if (u >= 100 * scale) return `>${(100 - step).toFixed(decimals)}%`
  return `${(u / scale).toFixed(decimals)}%`
}

/**
 * The display value of `x` in units of `10^-decimals` percent, moved onto the
 * band side of every threshold: at least the threshold rounded up onto the
 * grid when `x >= t`, strictly below it when `x < t`. Null when no grid value
 * fits (thresholds closer together than one grid step).
 */
function bandSafeUnits(x: number, ts: readonly number[], decimals: number): number | null {
  const scale = 10 ** decimals
  let lo = -Infinity
  let hi = Infinity
  for (const t of ts) {
    const tUnits = Math.ceil(t * 100 * scale - GRID_EPS)
    if (x >= t) lo = Math.max(lo, tUnits)
    else hi = Math.min(hi, tUnits - 1)
  }
  if (lo > hi) return null
  const u = Math.round(x * 100 * scale + GRID_EPS)
  return Math.min(Math.max(u, lo), hi)
}
