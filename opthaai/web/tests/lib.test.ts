/**
 * Unit tests for math, cam, results, quality and manifest helpers.
 * By Dr. Saad Islam
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bilinearUpsample, camGrid, camToRGBA, normalizeGrid, turbo } from '../src/lib/cam.ts'
import { fitWithinPixels } from '../src/lib/decode.ts'
import type { TaskResult } from '../src/lib/inference-protocol.ts'
import { formatCI, formatMetric, validateManifest } from '../src/lib/manifest.ts'
import { argmax, band, calibratedProbability, formatPercent, sigmoid, softmax } from '../src/lib/math.ts'
import { assessQuality } from '../src/lib/quality.ts'
import { OVERALL_RULE, summarizeResult } from '../src/lib/results.ts'

describe('math', () => {
  it('sigmoid is stable and symmetric', () => {
    expect(sigmoid(0)).toBe(0.5)
    expect(sigmoid(1000)).toBe(1)
    expect(sigmoid(-1000)).toBe(0)
    expect(sigmoid(2) + sigmoid(-2)).toBeCloseTo(1, 12)
  })
  it('softmax sums to 1 and handles large logits', () => {
    const p = softmax([1000, 1001, 999])
    expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
    expect(argmax(p)).toBe(1)
  })
  it('calibration applies p = sigmoid(a z + b)', () => {
    expect(calibratedProbability(1, { a: 2, b: -2 })).toBe(0.5)
  })
  it('bands use screen and high thresholds with the documented inequalities', () => {
    const th = { screen: 0.3, high: 0.7 }
    expect(band(0.29, th)).toBe('low')
    expect(band(0.3, th)).toBe('possible')
    expect(band(0.69, th)).toBe('possible')
    expect(band(0.7, th)).toBe('likely')
  })
  it('formats percentages without misleading 0% or 100%', () => {
    expect(formatPercent(0.0001)).toBe('<0.1%')
    expect(formatPercent(0.001)).toBe('0.1%')
    expect(formatPercent(0.999)).toBe('>99%')
    expect(formatPercent(0.425)).toBe('43%')
  })
})

describe('cam', () => {
  it('flat grids draw nothing', () => {
    expect(normalizeGrid([2, 2, 2, 2])).toBeNull()
    expect(camToRGBA([1, 1, 1, 1], 2, 2, 8, 8)).toBeNull()
  })
  it('renders an RGBA overlay with alpha following the value', () => {
    const rgba = camToRGBA([0, 0, 0, 1], 2, 2, 4, 4)!
    expect(rgba.length).toBe(4 * 4 * 4)
    expect(rgba[3]).toBe(0) // top-left: cold, transparent
    expect(rgba[(3 * 4 + 3) * 4 + 3]).toBeGreaterThan(100) // bottom-right: hot
  })
  it('bilinear upsampling keeps the range and corners', () => {
    const up = bilinearUpsample([0, 1, 2, 3], 2, 2, 6, 6)
    expect(up[0]).toBe(0)
    expect(up[35]).toBe(3)
    expect(Math.min(...up)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...up)).toBeLessThanOrEqual(3)
  })
  it('extracts one task grid from a [1,T,h,w] tensor', () => {
    const cam = Float32Array.from({ length: 2 * 3 * 3 }, (_, i) => i)
    expect(Array.from(camGrid(cam, 1, 3, 3))).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17])
  })
  it('turbo goes from dark, through blue and green, to red', () => {
    const lum = ([r, g, b]: [number, number, number]) => r + g + b
    expect(lum(turbo(0))).toBeLessThan(150)
    const [r15, , b15] = turbo(0.15)
    expect(b15).toBeGreaterThan(r15)
    const [r5, g5, b5] = turbo(0.5)
    expect(g5).toBeGreaterThan(Math.max(r5, b5) - 60)
    const [r1, , b1] = turbo(1)
    expect(r1).toBeGreaterThan(b1)
  })
})

describe('results', () => {
  const t = (key: string, p: number, experimental = false): TaskResult => ({
    key,
    index: 0,
    name: key,
    experimental,
    logit: 0,
    p,
    band: band(p, { screen: 0.3, high: 0.7 }),
    thresholds: { screen: 0.3, high: 0.7 },
  })
  it('keeps abnormal out of the disease list and prefers non-experimental headlines', () => {
    const s = summarizeResult({ tasks: [t('dr', 0.4), t('rvo', 0.9, true), t('abnormal', 0.8)] })
    expect(s.abnormal?.key).toBe('abnormal')
    expect(s.diseases.map((d) => d.key)).toEqual(['rvo', 'dr'])
    // Never an experimental headline while a non-experimental condition is at or above its Possible cut-off.
    expect(s.headline?.key).toBe('dr')
    expect(s.flagged.map((d) => d.key)).toEqual(['dr', 'rvo'])
    expect(s.overallBand).toBe('likely')
    expect(s.defaultCamKey).toBe('rvo')
  })
  it('uses an experimental headline only when nothing else is flagged', () => {
    const s = summarizeResult({ tasks: [t('dr', 0.1), t('rvo', 0.5, true), t('abnormal', 0.4)] })
    expect(s.headline?.key).toBe('rvo')
    const none = summarizeResult({ tasks: [t('dr', 0.1), t('abnormal', 0.1)] })
    expect(none.headline).toBeNull()
    expect(none.overallBand).toBe('low')
    expect(none.raisedByCondition).toBe(false)
    expect(none.borderline).toEqual([])
    expect(none.likely).toEqual([])
  })
  it('puts the highest-concern Likely condition first in the headline, non-experimental before experimental', () => {
    const s = summarizeResult({ tasks: [t('abnormal', 0.9), t('dr', 0.65), t('amd', 0.75), t('rvo', 0.99, true), t('cataract', 0.69)] })
    expect(s.headline?.key).toBe('amd')
    expect(s.likely.map((d) => d.key)).toEqual(['amd', 'rvo'])
    // Only experimental conditions flagged: the highest-concern one (Likely before Possible).
    const exp = summarizeResult({ tasks: [t('abnormal', 0.2), t('glaucoma', 0.6, true), t('rvo', 0.75, true)] })
    expect(exp.headline?.key).toBe('rvo')
  })
  it('keeps the overall band at the abnormal band when conditions are only Possible (borderline findings)', () => {
    const s = summarizeResult({ tasks: [t('abnormal', 0.12), t('dr', 0.45), t('glaucoma', 0.6, true), t('amd', 0.35), t('cataract', 0.1)] })
    expect(s.abnormal?.band).toBe('low')
    expect(s.overallBand).toBe('low')
    expect(s.raisedByCondition).toBe(false)
    // Borderline: Possible conditions, non-experimental first, highest probability first.
    expect(s.borderline.map((d) => d.key)).toEqual(['dr', 'amd', 'glaucoma'])
    expect(s.likely).toEqual([])
    // Flagged and headline keep their meaning: the borderline condition is still the most notable finding.
    expect(s.flagged.map((d) => d.key)).toEqual(['dr', 'amd', 'glaucoma'])
    expect(s.headline?.key).toBe('dr')
    // A Possible abnormal score stays Possible, whatever the Possible conditions.
    const possible = summarizeResult({ tasks: [t('abnormal', 0.5), t('dr', 0.65), t('rvo', 0.4, true)] })
    expect(possible.overallBand).toBe('possible')
    expect(possible.raisedByCondition).toBe(false)
  })
  it('raises the overall band to Likely when any condition is Likely, experimental or not', () => {
    const s = summarizeResult({ tasks: [t('abnormal', 0.12), t('dr', 0.88), t('glaucoma', 0.1)] })
    expect(s.abnormal?.band).toBe('low')
    expect(s.overallBand).toBe('likely')
    expect(s.raisedByCondition).toBe(true)
    expect(s.likely.map((d) => d.key)).toEqual(['dr'])
    expect(s.headline?.key).toBe('dr')
    // An experimental Likely condition raises it too, even next to a non-experimental Possible one (the headline).
    const exp = summarizeResult({ tasks: [t('abnormal', 0.2), t('dr', 0.5), t('rvo', 0.95, true)] })
    expect(exp.overallBand).toBe('likely')
    expect(exp.raisedByCondition).toBe(true)
    expect(exp.likely.map((d) => d.key)).toEqual(['rvo'])
    expect(exp.headline?.key).toBe('dr')
    expect(exp.borderline.map((d) => d.key)).toEqual(['dr'])
    const expOnly = summarizeResult({ tasks: [t('abnormal', 0.5), t('dr', 0.1), t('rvo', 0.95, true)] })
    expect(expOnly.overallBand).toBe('likely')
    expect(expOnly.headline?.key).toBe('rvo')
    // Abnormal Likely on its own: not raised by a condition.
    const abn = summarizeResult({ tasks: [t('abnormal', 0.9), t('dr', 0.5)] })
    expect(abn.overallBand).toBe('likely')
    expect(abn.raisedByCondition).toBe(false)
    const both = summarizeResult({ tasks: [t('abnormal', 0.9), t('dr', 0.9)] })
    expect(both.raisedByCondition).toBe(false)
  })
  it('falls back to the highest condition band without an abnormal task', () => {
    const possible = summarizeResult({ tasks: [t('dr', 0.4), t('amd', 0.1)] })
    expect(possible.abnormal).toBeNull()
    expect(possible.overallBand).toBe('possible')
    expect(possible.raisedByCondition).toBe(false)
    expect(possible.borderline.map((d) => d.key)).toEqual(['dr'])
    expect(summarizeResult({ tasks: [t('dr', 0.1), t('amd', 0.8, true)] }).overallBand).toBe('likely')
    expect(summarizeResult({ tasks: [t('dr', 0.1)] }).overallBand).toBe('low')
    expect(summarizeResult({ tasks: [] }).overallBand).toBe('low')
  })
  it('follows the rule of training/evaluate.py overall_band() and the manifest', () => {
    expect(OVERALL_RULE).toBe('abnormal band, raised to likely when any condition is likely')
    const raw = JSON.parse(readFileSync(new URL('../public/models/manifest.json', import.meta.url), 'utf8'))
    for (const kind of ['fundus', 'oct']) {
      const rule = raw.models[kind].overall?.rule
      if (rule !== undefined) expect(rule, kind).toBe(OVERALL_RULE)
    }
    const evaluate = readFileSync(new URL('../../training/evaluate.py', import.meta.url), 'utf8')
    expect(evaluate).toContain(`"rule": "${OVERALL_RULE}"`)
  })
})

describe('quality', () => {
  it('flags a very dark canvas and passes a textured one', () => {
    const size = 64
    const dark = new Float64Array(size * size * 3).fill(12)
    expect(assessQuality(dark, size, 'fundus').warnings.map((w) => w.code)).toContain('dark')
    const textured = new Float64Array(size * size * 3)
    for (let i = 0; i < size * size; i++) {
      const v = 80 + ((i * 7919) % 97)
      textured[i * 3] = v
      textured[i * 3 + 1] = v * 0.6
      textured[i * 3 + 2] = v * 0.3
    }
    expect(assessQuality(textured, size, 'fundus', { width: 2000, height: 1500 }).warnings).toEqual([])
  })
})

describe('manifest', () => {
  it('validates the shipped manifest', () => {
    const raw = JSON.parse(readFileSync(new URL('../public/models/manifest.json', import.meta.url), 'utf8'))
    const m = validateManifest(raw)
    expect(m.gate.labels).toEqual(['fundus', 'oct', 'other'])
    expect(m.models.fundus.tasks.length).toBeGreaterThan(0)
    expect(m.models.oct.tasks.length).toBeGreaterThan(0)
  })
  it('rejects a malformed manifest', () => {
    expect(() => validateManifest({ schema: 1 })).toThrow(/gate/)
  })
  it('shows null metrics as pending', () => {
    expect(formatMetric(null)).toBe('pending')
    expect(formatMetric(0.9123, 'percent')).toBe('91.2%')
    expect(formatCI(null)).toBe('pending')
    expect(formatCI([0.9, 0.95])).toBe('0.900 to 0.950')
  })
})

describe('decode sizing', () => {
  it('keeps images up to the 64 MiP cap at full size and shrinks larger ones', () => {
    expect(fitWithinPixels(4000, 3000)).toEqual({ width: 4000, height: 3000 })
    // 50 MP camera photo: full resolution (see tests/decode.test.ts for more sizes).
    expect(fitWithinPixels(8192, 6144)).toEqual({ width: 8192, height: 6144 })
    const s = fitWithinPixels(12000, 9600)
    expect(s.width * s.height).toBeLessThanOrEqual(64 * 1024 * 1024)
    expect(s.width / s.height).toBeCloseTo(1.25, 2)
  })
})
