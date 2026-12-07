/**
 * Image preprocessing for the OpthaAI models.
 *
 * This is an exact port of `opthaai/training/preprocess.py` (the reference
 * implementation). Both must produce the same tensors (max abs difference
 * below 1e-4 after normalisation, checked by tests/preprocess.test.ts against
 * tests/fixtures/expected.json).
 *
 * Pure module: no DOM APIs, so it runs in a Web Worker and in Node tests.
 * Images are `{ data: RGBA bytes, width, height }`; the alpha channel is
 * ignored (R, G and B are used as they are). All math is float64 on 0..255
 * values; only the final tensor is float32.
 *
 * Efficiency: the area resize is separable and uses precomputed per-axis
 * weight lists (start index + weights), reading directly from the RGBA bytes,
 * so a 12 megapixel photo never needs a full-size float copy.
 *
 * By Dr. Saad Islam
 */

/** An 8-bit RGBA image (as returned by canvas getImageData or pngjs). */
export interface RGBAImage {
  data: Uint8ClampedArray | Uint8Array
  width: number
  height: number
}

/** Name of a preprocessing pipeline (matches manifest `pipeline`). */
export type PipelineKind = 'fundus' | 'oct' | 'gate'

/** Field of view box in original pixel coordinates: [x0, y0, x1, y1] (x1, y1 exclusive). */
export type Box = [x0: number, y0: number, x1: number, y1: number]

export const FUNDUS_SIZE = 384
export const OCT_SIZE = 256
export const GATE_SIZE = 224
export const THUMB_LONG_SIDE = 256

/** ImageNet normalisation (also present in the manifest). */
export const IMAGENET_MEAN: readonly [number, number, number] = [0.485, 0.456, 0.406]
export const IMAGENET_STD: readonly [number, number, number] = [0.229, 0.224, 0.225]

export interface Normalization {
  mean: readonly number[]
  std: readonly number[]
}

/** Python's round_half_up: floor(x + 0.5), never banker's rounding. */
export function roundHalfUp(x: number): number {
  return Math.floor(x + 0.5)
}

// ---------------------------------------------------------------------------
// Area resize
// ---------------------------------------------------------------------------

/**
 * Area interpolation weights for one axis, stored as a compact sparse list.
 * For output index `o`, the contributing source indices are
 * `index[offset[o] .. offset[o + 1] - 1]` with weights `weight[...]`.
 */
export interface AxisWeights {
  src: number
  dst: number
  offset: Int32Array
  index: Int32Array
  weight: Float64Array
}

const weightCache = new Map<string, AxisWeights>()

/**
 * Weights of the separable box filter, identical to `area_weights` in Python:
 * `s = src / dst`, output `o` covers `[o*s, (o+1)*s)`, source pixel `i`
 * contributes `overlap([i, i+1), [o*s, (o+1)*s)) / s` when the overlap is > 0.
 */
export function areaWeights(src: number, dst: number): AxisWeights {
  if (!(src >= 1 && dst >= 1)) throw new Error(`areaWeights: invalid sizes ${src} -> ${dst}`)
  const cacheKey = `${src}:${dst}`
  const cached = weightCache.get(cacheKey)
  if (cached) return cached

  const s = src / dst
  const offset = new Int32Array(dst + 1)
  const idx: number[] = []
  const wts: number[] = []
  for (let o = 0; o < dst; o++) {
    offset[o] = idx.length
    const a = o * s
    const b = (o + 1) * s
    const i0 = Math.floor(a)
    const i1 = Math.min(Math.ceil(b), src)
    for (let i = i0; i < i1; i++) {
      const ov = Math.min(b, i + 1) - Math.max(a, i)
      if (ov > 0) {
        idx.push(i)
        wts.push(ov / s)
      }
    }
  }
  offset[dst] = idx.length
  const result: AxisWeights = {
    src,
    dst,
    offset,
    index: Int32Array.from(idx),
    weight: Float64Array.from(wts),
  }
  if (weightCache.size > 64) weightCache.clear()
  weightCache.set(cacheKey, result)
  return result
}

/**
 * Reads source row `y` into `out` as `width * channels` float64 values
 * (interleaved channels).
 */
export type RowReader = (y: number, out: Float64Array) => void

/**
 * Generic separable area resize: horizontal pass first, then vertical pass
 * (same order as Python). The source is read one row at a time through
 * `readRow`, which lets callers crop, drop alpha or convert to luminance on
 * the fly without allocating a full-size float image.
 *
 * Returns a `dstH x dstW x channels` float64 array (interleaved).
 */
export function areaResizeRows(
  srcW: number,
  srcH: number,
  channels: number,
  dstW: number,
  dstH: number,
  readRow: RowReader,
): Float64Array {
  const wx = areaWeights(srcW, dstW)
  const wy = areaWeights(srcH, dstH)
  const rowLen = dstW * channels
  const row = new Float64Array(srcW * channels)

  // Horizontal pass: srcH x dstW x C. Only rows that the vertical pass uses
  // are needed, which is every row for area weights.
  const tmp = new Float64Array(srcH * rowLen)
  const { offset: xo, index: xi, weight: xw } = wx
  for (let y = 0; y < srcH; y++) {
    readRow(y, row)
    const base = y * rowLen
    for (let o = 0; o < dstW; o++) {
      const k0 = xo[o]
      const k1 = xo[o + 1]
      const ob = base + o * channels
      for (let c = 0; c < channels; c++) {
        let acc = 0
        for (let k = k0; k < k1; k++) acc += xw[k] * row[xi[k] * channels + c]
        tmp[ob + c] = acc
      }
    }
  }

  // Vertical pass: dstH x dstW x C.
  const out = new Float64Array(dstH * rowLen)
  const { offset: yo, index: yi, weight: yw } = wy
  for (let o = 0; o < dstH; o++) {
    const k0 = yo[o]
    const k1 = yo[o + 1]
    const ob = o * rowLen
    for (let k = k0; k < k1; k++) {
      const w = yw[k]
      const sb = yi[k] * rowLen
      for (let j = 0; j < rowLen; j++) out[ob + j] += w * tmp[sb + j]
    }
  }
  return out
}

/**
 * Area resize of an interleaved float64 image (`h x w x channels`).
 * Equivalent to Python `area_resize(img, dst_w, dst_h)`.
 */
export function areaResize(
  src: Float64Array,
  srcW: number,
  srcH: number,
  channels: number,
  dstW: number,
  dstH: number,
): Float64Array {
  const rowLen = srcW * channels
  return areaResizeRows(srcW, srcH, channels, dstW, dstH, (y, out) => {
    out.set(src.subarray(y * rowLen, (y + 1) * rowLen))
  })
}

/** Row reader for the RGB channels of an RGBA image, optionally cropped. */
function rgbRowReader(img: RGBAImage, x0 = 0, y0 = 0, w = img.width): RowReader {
  const { data, width } = img
  return (y, out) => {
    let p = ((y0 + y) * width + x0) * 4
    let q = 0
    for (let x = 0; x < w; x++, p += 4) {
      out[q++] = data[p]
      out[q++] = data[p + 1]
      out[q++] = data[p + 2]
    }
  }
}

/** Area resize of the RGB channels of an RGBA image (alpha ignored). */
export function areaResizeRGBA(
  img: RGBAImage,
  dstW: number,
  dstH: number,
  crop?: Box,
): Float64Array {
  const [x0, y0, x1, y1] = crop ?? [0, 0, img.width, img.height]
  const cw = x1 - x0
  const ch = y1 - y0
  return areaResizeRows(cw, ch, 3, dstW, dstH, rgbRowReader(img, x0, y0, cw))
}

// ---------------------------------------------------------------------------
// Pipelines
// ---------------------------------------------------------------------------

function assertImage(img: RGBAImage): void {
  const { width, height, data } = img
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error(`Invalid image size ${width}x${height}`)
  }
  if (data.length < width * height * 4) {
    throw new Error(`Image data too short: ${data.length} < ${width * height * 4}`)
  }
}

/**
 * Field of view box of a fundus photo in original pixel coordinates,
 * identical to Python `fundus_fov_box`. Returns the whole image when no
 * clear circular field of view is found.
 */
export function fundusFovBox(img: RGBAImage): Box {
  assertImage(img)
  const w = img.width
  const h = img.height
  const longSide = Math.max(w, h)
  const tw = Math.max(1, roundHalfUp((w * THUMB_LONG_SIDE) / longSide))
  const th = Math.max(1, roundHalfUp((h * THUMB_LONG_SIDE) / longSide))
  const thumb = areaResizeRGBA(img, tw, th)

  const n = tw * th
  const m = new Float64Array(n)
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    m[i] = Math.max(thumb[p], thumb[p + 1], thumb[p + 2])
  }
  const sorted = Float64Array.from(m).sort()
  const p99 = sorted[Math.floor(0.99 * (n - 1))]
  const t = Math.min(40.0, Math.max(8.0, 0.1 * p99))

  const rowCount = new Int32Array(th)
  const colCount = new Int32Array(tw)
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      if (m[y * tw + x] > t) {
        rowCount[y]++
        colCount[x]++
      }
    }
  }
  let y0 = -1
  let y1 = -1
  for (let y = 0; y < th; y++) {
    if (rowCount[y] > 0.05 * tw) {
      if (y0 < 0) y0 = y
      y1 = y
    }
  }
  let x0 = -1
  let x1 = -1
  for (let x = 0; x < tw; x++) {
    if (colCount[x] > 0.05 * th) {
      if (x0 < 0) x0 = x
      x1 = x
    }
  }
  if (y0 < 0 || x0 < 0) return [0, 0, w, h]
  if (x1 - x0 + 1 < 0.25 * tw || y1 - y0 + 1 < 0.25 * th) return [0, 0, w, h]

  // Multiply then divide, exactly as Python does.
  const X0 = Math.floor((x0 * w) / tw)
  const X1 = Math.min(w, Math.ceil(((x1 + 1) * w) / tw))
  const Y0 = Math.floor((y0 * h) / th)
  const Y1 = Math.min(h, Math.ceil(((y1 + 1) * h) / th))
  return [X0, Y0, X1, Y1]
}

/** Result of a canvas pipeline: `size x size x 3` float64 values in 0..255. */
export interface CanvasResult {
  canvas: Float64Array
  size: number
  box?: Box
}

/**
 * Fundus canvas: crop to the field of view, fit into a black `size x size`
 * square keeping the aspect ratio (Python `fundus_canvas`).
 */
export function fundusCanvas(img: RGBAImage, size: number = FUNDUS_SIZE): CanvasResult {
  const box = fundusFovBox(img)
  const [x0, y0, x1, y1] = box
  const cw = x1 - x0
  const ch = y1 - y0
  const s = Math.max(cw, ch)
  const nw = Math.max(1, roundHalfUp((cw * size) / s))
  const nh = Math.max(1, roundHalfUp((ch * size) / s))
  const small = areaResizeRGBA(img, nw, nh, box)
  const out = new Float64Array(size * size * 3)
  const ox = Math.floor((size - nw) / 2)
  const oy = Math.floor((size - nh) / 2)
  for (let y = 0; y < nh; y++) {
    out.set(small.subarray(y * nw * 3, (y + 1) * nw * 3), ((oy + y) * size + ox) * 3)
  }
  return { canvas: out, size, box }
}

/**
 * OCT canvas: luminance `Y = 0.299 R + 0.587 G + 0.114 B`, squashed to
 * `size x size` (no crop, no aspect preservation), replicated to 3 channels.
 */
export function octCanvas(img: RGBAImage, size: number = OCT_SIZE): CanvasResult {
  assertImage(img)
  const { data, width, height } = img
  const g = areaResizeRows(width, height, 1, size, size, (y, out) => {
    let p = y * width * 4
    for (let x = 0; x < width; x++, p += 4) {
      out[x] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]
    }
  })
  const out = new Float64Array(size * size * 3)
  for (let i = 0, q = 0; i < g.length; i++, q += 3) {
    const v = g[i]
    out[q] = v
    out[q + 1] = v
    out[q + 2] = v
  }
  return { canvas: out, size }
}

/** Gate canvas: the whole RGB image squashed to `size x size`. */
export function gateCanvas(img: RGBAImage, size: number = GATE_SIZE): CanvasResult {
  assertImage(img)
  return { canvas: areaResizeRGBA(img, size, size), size }
}

/**
 * ImageNet normalisation: `(x / 255 - mean[c]) / std[c]`, HWC float64 canvas
 * to NCHW float32 tensor data of shape `[1, 3, height, width]`.
 */
export function normalize(
  canvas: Float64Array,
  width: number,
  height: number,
  norm: Normalization = { mean: IMAGENET_MEAN, std: IMAGENET_STD },
): Float32Array {
  const plane = width * height
  const out = new Float32Array(3 * plane)
  for (let c = 0; c < 3; c++) {
    const mean = norm.mean[c]
    const std = norm.std[c]
    const ob = c * plane
    for (let i = 0; i < plane; i++) {
      out[ob + i] = (canvas[i * 3 + c] / 255.0 - mean) / std
    }
  }
  return out
}

/** Output of `preprocess`. */
export interface PreprocessResult {
  /** NCHW float32 tensor data, shape `[1, 3, size, size]`. */
  tensor: Float32Array
  /** Tensor shape `[1, 3, size, size]`. */
  dims: [1, 3, number, number]
  /** The canvas the model sees before normalisation: `size x size x 3`, 0..255 float64. */
  canvas: Float64Array
  size: number
  /** Fundus only: field of view box in original pixel coordinates. */
  box?: Box
}

export interface PreprocessOptions {
  /** Override the canvas size (defaults: fundus 384, oct 256, gate 224). */
  size?: number
  normalization?: Normalization
}

/** Run one of the three pipelines on an RGBA image. */
export function preprocess(
  img: RGBAImage,
  kind: PipelineKind,
  options: PreprocessOptions = {},
): PreprocessResult {
  let res: CanvasResult
  switch (kind) {
    case 'fundus':
      res = fundusCanvas(img, options.size ?? FUNDUS_SIZE)
      break
    case 'oct':
      res = octCanvas(img, options.size ?? OCT_SIZE)
      break
    case 'gate':
      res = gateCanvas(img, options.size ?? GATE_SIZE)
      break
    default:
      throw new Error(`Unknown pipeline: ${String(kind)}`)
  }
  const tensor = normalize(res.canvas, res.size, res.size, options.normalization)
  return {
    tensor,
    dims: [1, 3, res.size, res.size],
    canvas: res.canvas,
    size: res.size,
    box: res.box,
  }
}

/**
 * Converts a float canvas (`h x w x 3`, 0..255) to displayable RGBA bytes,
 * rounding half up and clipping like Python `to_uint8`.
 */
export function canvasToRGBA(canvas: Float64Array, width: number, height: number): Uint8ClampedArray {
  const n = width * height
  const out = new Uint8ClampedArray(n * 4)
  for (let i = 0, p = 0, q = 0; i < n; i++, p += 3, q += 4) {
    out[q] = Math.floor(canvas[p] + 0.5)
    out[q + 1] = Math.floor(canvas[p + 1] + 0.5)
    out[q + 2] = Math.floor(canvas[p + 2] + 0.5)
    out[q + 3] = 255
  }
  return out
}
