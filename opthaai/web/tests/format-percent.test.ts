/**
 * formatPercent: the displayed number must never contradict the risk band.
 * By Dr. Saad Islam
 */
import { describe, expect, it } from 'vitest'
import { band, formatPercent } from '../src/lib/math.ts'
import type { Thresholds } from '../src/lib/manifest.ts'

/** Numeric value of a displayed percentage ("<0.1%" counts as 0, ">99%" as 100). */
function shown(s: string): number {
  if (s.startsWith('<')) return 0
  if (s.startsWith('>')) return 100
  return Number(s.replace('%', ''))
}

/** Deterministic pseudo random numbers (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('formatPercent without thresholds', () => {
  it('uses whole percent from 10 percent and one decimal below', () => {
    expect(formatPercent(0.425)).toBe('43%')
    expect(formatPercent(0.1)).toBe('10%')
    expect(formatPercent(0.05)).toBe('5.0%')
    expect(formatPercent(0.0123)).toBe('1.2%')
    expect(formatPercent(0.001)).toBe('0.1%')
  })
  it('never shows a misleading 0% or 100%', () => {
    expect(formatPercent(0)).toBe('<0.1%')
    expect(formatPercent(0.0004)).toBe('<0.1%')
    expect(formatPercent(0.994)).toBe('99%')
    expect(formatPercent(0.995)).toBe('>99%')
    expect(formatPercent(1)).toBe('>99%')
  })
  it('handles bad input', () => {
    expect(formatPercent(Number.NaN)).toBe('n/a')
    expect(formatPercent(Number.POSITIVE_INFINITY)).toBe('n/a')
    expect(formatPercent(-0.2)).toBe('<0.1%')
    expect(formatPercent(1.5)).toBe('>99%')
  })
})

describe('formatPercent with band thresholds', () => {
  const th: Thresholds = { screen: 0.3, high: 0.7 }

  it('values just either side of a threshold never share a label', () => {
    const below = formatPercent(0.2996, th)
    const at = formatPercent(0.3, th)
    expect(band(0.2996, th)).toBe('low')
    expect(band(0.3, th)).toBe('possible')
    expect(below).toBe('29.9%')
    expect(at).toBe('30.0%')
    expect(formatPercent(0.29999, th)).toBe('29.9%')
    expect(formatPercent(0.6999, th)).toBe('69.9%')
    expect(formatPercent(0.7, th)).toBe('70.0%')
  })

  it('shows one decimal within 1 point of a threshold and whole percent elsewhere', () => {
    expect(formatPercent(0.295, th)).toBe('29.5%')
    expect(formatPercent(0.305, th)).toBe('30.5%')
    expect(formatPercent(0.29, th)).toBe('29%')
    expect(formatPercent(0.5, th)).toBe('50%')
  })

  it('formats the thresholds themselves on the boundary the values respect', () => {
    const real: Thresholds = { screen: 0.1739, high: 0.5798 }
    expect(formatPercent(real.screen, real)).toBe('17.4%')
    expect(formatPercent(real.high, real)).toBe('58.0%')
    // 17.38 percent rounds to 17.4 but is below the threshold: shown below it.
    expect(band(0.1738, real)).toBe('low')
    expect(formatPercent(0.1738, real)).toBe('17.3%')
    expect(formatPercent(0.17391, real)).toBe('17.4%')
    expect(formatPercent(0.5797, real)).toBe('57.9%')
  })

  it('never shows "<1%" or "<0.1%" for a value at or above a threshold below 1 percent', () => {
    const tiny: Thresholds = { screen: 0.002, high: 0.005 }
    expect(band(0.007, tiny)).toBe('likely')
    expect(formatPercent(0.007, tiny)).toBe('0.7%')
    expect(formatPercent(0.005, tiny)).toBe('0.5%')
    expect(formatPercent(0.0049, tiny)).toBe('0.4%')
    expect(formatPercent(0.002, tiny)).toBe('0.2%')
    expect(formatPercent(0.0019, tiny)).toBe('0.1%')
    // Below every threshold the "<" form is fine.
    expect(formatPercent(0.0001, tiny)).toBe('<0.1%')
    // Thresholds under 0.1 percent: the value is still shown as a number.
    const tinier: Thresholds = { screen: 0.0002, high: 0.0004 }
    expect(band(0.0003, tinier)).toBe('possible')
    expect(formatPercent(0.0003, tinier)).not.toMatch(/^</)
    expect(shown(formatPercent(0.0003, tinier))).toBeGreaterThanOrEqual(shown(formatPercent(0.0002, tinier)))
  })

  it('never shows ">99%" for a value below a threshold', () => {
    const top: Thresholds = { screen: 0.5, high: 0.998 }
    expect(band(0.997, top)).toBe('possible')
    expect(formatPercent(0.997, top)).toBe('99.7%')
    expect(formatPercent(0.9979, top)).toBe('99.7%')
    expect(formatPercent(0.998, top)).toBe('99.8%')
  })

  it('accepts a plain list of thresholds', () => {
    expect(formatPercent(0.2996, [0.3, 0.7])).toBe('29.9%')
    expect(formatPercent(0.2996, [])).toBe('30%')
    expect(formatPercent(0.2996, null)).toBe('30%')
  })

  it('the displayed number agrees with the band for any thresholds (randomized)', () => {
    const rand = rng(42)
    for (let trial = 0; trial < 400; trial++) {
      // Manifest thresholds have 4 decimals; some trials use thresholds below 1 percent.
      const scale = trial % 4 === 0 ? 0.02 : 1
      const a = Math.round(rand() * scale * 10000) / 10000
      const b = Math.round(rand() * scale * 10000) / 10000
      if (a <= 0 || b <= 0 || a >= 1 || b >= 1 || Math.abs(a - b) < 0.002) continue
      const t: Thresholds = { screen: Math.min(a, b), high: Math.max(a, b) }
      const screenShown = shown(formatPercent(t.screen, t))
      const highShown = shown(formatPercent(t.high, t))
      const byLabel = new Map<string, string>()
      for (let i = 0; i < 60; i++) {
        // Values clustered around the thresholds, plus a few anywhere.
        const anchor = i % 3 === 0 ? t.screen : i % 3 === 1 ? t.high : rand()
        const p = Math.min(1, Math.max(0, anchor + (rand() - 0.5) * (i % 3 === 2 ? 0.2 : 0.004)))
        const s = formatPercent(p, t)
        const b2 = band(p, t)
        const v = shown(s)
        expect(p < t.screen, `${p} vs screen ${t.screen}: ${s}`).toBe(v < screenShown)
        expect(p < t.high, `${p} vs high ${t.high}: ${s}`).toBe(v < highShown)
        if (b2 !== 'low') expect(s.startsWith('<'), `${p} (${b2}) shown as ${s}`).toBe(false)
        const prev = byLabel.get(s)
        if (prev) expect(prev, `${s} used for two bands`).toBe(b2)
        byLabel.set(s, b2)
      }
    }
  })
})
