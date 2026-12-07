/**
 * Preprocessing parity test: the TypeScript port (src/lib/preprocess.ts) must
 * reproduce the tensors of the Python reference (training/preprocess.py)
 * recorded in tests/fixtures/expected.json, within the recorded tolerance.
 *
 * By Dr. Saad Islam
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import {
  areaResize,
  areaWeights,
  fundusFovBox,
  preprocess,
  roundHalfUp,
  type PipelineKind,
  type RGBAImage,
} from '../src/lib/preprocess.ts'

interface TensorExpectation {
  shape: number[]
  channel_means: number[]
  sum: number
  sample_indices: number[]
  sample_values: number[]
}

interface ImageExpectation {
  width: number
  height: number
  fundus_box: [number, number, number, number]
  fundus: TensorExpectation
  oct: TensorExpectation
  gate: TensorExpectation
}

interface Expected {
  tolerance: number
  images: Record<string, ImageExpectation>
}

const fixturesDir = fileURLToPath(new URL('./fixtures/', import.meta.url))
const expected = JSON.parse(readFileSync(join(fixturesDir, 'expected.json'), 'utf8')) as Expected
const pngFiles = readdirSync(fixturesDir).filter((f) => f.toLowerCase().endsWith('.png')).sort()

function loadPng(name: string): RGBAImage {
  const png = PNG.sync.read(readFileSync(join(fixturesDir, name)))
  return { data: new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length), width: png.width, height: png.height }
}

const kinds: PipelineKind[] = ['fundus', 'oct', 'gate']

describe('preprocess parity with training/preprocess.py', () => {
  it('has a fixture expectation for every PNG fixture', () => {
    expect(pngFiles.length).toBeGreaterThan(0)
    for (const f of pngFiles) expect(expected.images[f], `missing expectation for ${f}`).toBeDefined()
  })

  for (const file of pngFiles) {
    describe(file, () => {
      const exp = expected.images[file]
      const img = loadPng(file)

      it('decodes to the expected size', () => {
        expect(img.width).toBe(exp.width)
        expect(img.height).toBe(exp.height)
      })

      it('finds the same fundus field of view box', () => {
        expect(fundusFovBox(img)).toEqual(exp.fundus_box)
      })

      for (const kind of kinds) {
        it(`${kind} tensor matches`, () => {
          const e = exp[kind]
          const tol = expected.tolerance
          const res = preprocess(img, kind)
          expect(res.dims).toEqual(e.shape)
          expect(res.tensor.length).toBe(e.shape.reduce((a, b) => a * b, 1))
          if (kind === 'fundus') expect(res.box).toEqual(exp.fundus_box)

          // Every recorded sample value.
          let maxErr = 0
          let worst = -1
          for (let k = 0; k < e.sample_indices.length; k++) {
            const err = Math.abs(res.tensor[e.sample_indices[k]] - e.sample_values[k])
            if (err > maxErr) {
              maxErr = err
              worst = k
            }
          }
          expect(
            maxErr,
            `max abs error ${maxErr} at sample ${worst} (index ${e.sample_indices[worst]})`,
          ).toBeLessThanOrEqual(tol)

          // Channel means and total sum.
          const plane = res.size * res.size
          let total = 0
          for (let c = 0; c < 3; c++) {
            let s = 0
            for (let i = 0; i < plane; i++) s += res.tensor[c * plane + i]
            total += s
            expect(Math.abs(s / plane - e.channel_means[c])).toBeLessThanOrEqual(tol)
          }
          const relErr = Math.abs(total - e.sum) / Math.max(1, Math.abs(e.sum))
          expect(relErr, `sum ${total} vs ${e.sum}`).toBeLessThanOrEqual(1e-5)
        })
      }
    })
  }
})

describe('area resize primitives', () => {
  it('roundHalfUp rounds .5 up', () => {
    expect(roundHalfUp(0.5)).toBe(1)
    expect(roundHalfUp(1.5)).toBe(2)
    expect(roundHalfUp(2.5)).toBe(3)
    expect(roundHalfUp(2.4999)).toBe(2)
  })

  it('weights of each output sum to 1', () => {
    for (const [src, dst] of [
      [10, 3],
      [3, 10],
      [517, 384],
      [97, 384],
      [4000, 256],
    ]) {
      const w = areaWeights(src, dst)
      for (let o = 0; o < dst; o++) {
        let s = 0
        for (let k = w.offset[o]; k < w.offset[o + 1]; k++) s += w.weight[k]
        expect(Math.abs(s - 1)).toBeLessThan(1e-9)
      }
    }
  })

  it('preserves a constant image', () => {
    const src = new Float64Array(7 * 5 * 2).fill(42)
    const out = areaResize(src, 7, 5, 2, 3, 11)
    for (const v of out) expect(Math.abs(v - 42)).toBeLessThan(1e-9)
  })

  it('handles a large image efficiently', () => {
    const w = 4000
    const h = 3000
    const data = new Uint8ClampedArray(w * h * 4)
    for (let i = 0; i < data.length; i += 4) {
      data[i] = (i >> 2) % 251
      data[i + 1] = 80
      data[i + 2] = 30
      data[i + 3] = 255
    }
    const t0 = performance.now()
    const res = preprocess({ data, width: w, height: h }, 'fundus')
    const ms = performance.now() - t0
    expect(res.dims).toEqual([1, 3, 384, 384])
    expect(ms).toBeLessThan(15000)
  })
})
