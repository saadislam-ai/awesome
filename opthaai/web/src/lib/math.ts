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

/**
 * Formats a probability for display as a whole percentage, avoiding a
 * misleading "0%" or "100%": values below 1 percent show as "<1%", above
 * 99 percent as ">99%".
 */
export function formatPercent(p: number, digits = 0): string {
  if (!Number.isFinite(p)) return 'n/a'
  const v = p * 100
  if (v < 1 && digits === 0) return '<1%'
  if (v > 99 && digits === 0) return '>99%'
  return `${v.toFixed(digits)}%`
}
