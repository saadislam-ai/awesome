/**
 * Image decoding (src/lib/decode.ts): size cap, tiled pixel reads, the
 * out-of-memory fallback and error reasons. The browser APIs
 * (createImageBitmap, OffscreenCanvas) are replaced by small fakes that keep
 * exact pixels, so the tests check that decoding hands preprocess.ts the
 * file's pixels unchanged (no resampling) up to the cap.
 *
 * By Dr. Saad Islam
 */
import { readFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  canReadPixelsHere,
  copyTile,
  DECODE_MESSAGES,
  decodeImage,
  decodePlan,
  FALLBACK_DECODE_PIXELS,
  fitWithinPixels,
  ImageDecodeError,
  isOutOfMemoryError,
  MAX_DECODE_PIXELS,
  MAX_FILE_BYTES,
  tileGrid,
  TILE_MAX_PIXELS,
  TILE_MAX_SIDE,
} from '../src/lib/decode.ts'
import { preprocess } from '../src/lib/preprocess.ts'

/** En and em dash (the site never uses them), built from char codes so this file has none. */
const LONG_DASH = new RegExp(String.fromCharCode(0x5b, 0x2013, 0x2014, 0x5d))

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

describe('decode size cap', () => {
  it('keeps 48 to 64 megapixel photos at full resolution', () => {
    expect(MAX_DECODE_PIXELS).toBeGreaterThanOrEqual(50_000_000)
    for (const [w, h] of [
      [8064, 6048], // 48 MP phone
      [8160, 6120], // 50 MP phone sensor
      [8192, 6144], // 50 MP
      [8256, 6192], // 51 MP medium format
      [9504, 6336], // 61 MP full frame
      [9248, 6936], // 64 MP phone sensor
      [8192, 8192], // the cap itself
      [6144, 8192], // portrait
    ]) {
      expect(fitWithinPixels(w, h)).toEqual({ width: w, height: h })
      expect(decodePlan(w, h)[0]).toEqual({ width: w, height: h })
    }
  })

  it('shrinks only images above the cap, keeping the aspect ratio', () => {
    for (const [w, h] of [
      [12000, 9000], // 108 MP
      [16320, 12240], // 200 MP
      [8193, 8192],
    ]) {
      const s = decodePlan(w, h)[0]
      expect(s.width * s.height).toBeLessThanOrEqual(MAX_DECODE_PIXELS)
      expect(s.width / s.height).toBeCloseTo(w / h, 2)
    }
  })

  it('plans a smaller retry only when it is smaller', () => {
    expect(decodePlan(4000, 3000)).toEqual([{ width: 4000, height: 3000 }])
    const plan = decodePlan(8192, 6144)
    expect(plan).toHaveLength(2)
    expect(plan[1].width * plan[1].height).toBeLessThanOrEqual(FALLBACK_DECODE_PIXELS)
    expect(plan[1].width / plan[1].height).toBeCloseTo(8192 / 6144, 2)
  })
})

describe('tile grid', () => {
  const covers = (w: number, h: number) => {
    const tiles = tileGrid(w, h)
    const count = new Uint8Array(w * h)
    for (const t of tiles) {
      expect(t.w * t.h).toBeLessThanOrEqual(TILE_MAX_PIXELS)
      expect(Math.max(t.w, t.h)).toBeLessThanOrEqual(TILE_MAX_SIDE)
      for (let y = t.y; y < t.y + t.h; y++) for (let x = t.x; x < t.x + t.w; x++) count[y * w + x]++
    }
    expect(count.every((c) => c === 1), `${w}x${h}: every pixel in exactly one tile`).toBe(true)
    // The first tile is the largest (the canvas is allocated once at its size).
    for (const t of tiles) {
      expect(t.w).toBeLessThanOrEqual(tiles[0].w)
      expect(t.h).toBeLessThanOrEqual(tiles[0].h)
    }
    return tiles
  }

  it('covers every pixel exactly once with small tiles', () => {
    expect(covers(1, 1)).toHaveLength(1)
    expect(covers(640, 480)).toHaveLength(1)
    expect(covers(2100, 2100).length).toBe(2)
    expect(covers(4500, 1000).length).toBe(2)
    covers(9000, 3)
    covers(3, 9000)
  })

  it('keeps tiles small for a 64 MiP image', () => {
    const tiles = tileGrid(8192, 8192)
    let area = 0
    for (const t of tiles) {
      expect(t.w * t.h).toBeLessThanOrEqual(TILE_MAX_PIXELS)
      area += t.w * t.h
    }
    expect(area).toBe(8192 * 8192)
    expect(tileGrid(0, 10)).toEqual([])
  })

  it('reassembles tiles into the original image', () => {
    const w = 37
    const h = 23
    const src = new Uint8ClampedArray(w * h * 4).map((_, i) => (i * 7) % 256)
    const out = new Uint8ClampedArray(w * h * 4)
    for (const t of tileGrid(w, h, 100, 16)) {
      const tile = new Uint8ClampedArray(t.w * t.h * 4)
      for (let r = 0; r < t.h; r++) tile.set(src.subarray(((t.y + r) * w + t.x) * 4, ((t.y + r) * w + t.x + t.w) * 4), r * t.w * 4)
      copyTile(tile, t, out, w)
    }
    expect(out).toEqual(src)
  })
})

describe('decode errors', () => {
  it('recognises out of memory errors', () => {
    expect(isOutOfMemoryError(new RangeError('Array buffer allocation failed'))).toBe(true)
    expect(isOutOfMemoryError(new Error('Out of memory'))).toBe(true)
    expect(isOutOfMemoryError(new Error('The ImageBitmap could not be allocated.'))).toBe(true)
    expect(isOutOfMemoryError(new Error('The source image could not be decoded.'))).toBe(false)
  })

  it('carries a reason and says a damaged file is damaged, not that it should be a JPG', () => {
    const e = new ImageDecodeError(DECODE_MESSAGES.unreadable, 'unreadable')
    expect(e.reason).toBe('unreadable')
    expect(e.name).toBe('ImageDecodeError')
    expect(e.message).toBe('This file could not be read as an image. It may be damaged.')
    for (const m of Object.values(DECODE_MESSAGES)) expect(m).not.toMatch(LONG_DASH)
  })
})

// ---------------------------------------------------------------------------
// decodeImage with fake browser APIs
// ---------------------------------------------------------------------------

interface FakeBitmap {
  width: number
  height: number
  /** Raw (not premultiplied) RGBA. */
  pixels: Uint8ClampedArray
  resized: boolean
  closed: boolean
  close(): void
}

function bitmap(width: number, height: number, pixels: Uint8ClampedArray, resized = false): FakeBitmap {
  return {
    width,
    height,
    pixels,
    resized,
    closed: false,
    close() {
      this.closed = true
    },
  }
}

/** Box-filtered resize, standing in for the browser resampler. */
function shrink(src: FakeBitmap, w: number, h: number): FakeBitmap {
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x * src.width) / w))
      const sy = Math.min(src.height - 1, Math.floor((y * src.height) / h))
      out.set(src.pixels.subarray((sy * src.width + sx) * 4, (sy * src.width + sx) * 4 + 4), (y * w + x) * 4)
    }
  }
  return bitmap(w, h, out, true)
}

interface FakeEnv {
  files: Map<Blob, FakeBitmap>
  bitmaps: FakeBitmap[]
  resizes: Array<{ width: number; height: number }>
  canvases: Array<{ width: number; height: number }>
  /** Throw RangeError when drawing a bitmap that was not resized (simulated low memory). */
  oomOnFullSize: boolean
}

function installFakes(): FakeEnv {
  const env: FakeEnv = { files: new Map(), bitmaps: [], resizes: [], canvases: [], oomOnFullSize: false }
  const createImageBitmapFake = async (source: unknown, options?: ImageBitmapOptions) => {
    if (source instanceof Blob) {
      const b = env.files.get(source)
      if (!b) throw new DOMException('The source image could not be decoded.', 'InvalidStateError')
      const copy = bitmap(b.width, b.height, b.pixels)
      env.bitmaps.push(copy)
      return copy
    }
    const src = source as FakeBitmap
    if (src.closed) throw new DOMException('closed', 'InvalidStateError')
    const w = options?.resizeWidth ?? src.width
    const h = options?.resizeHeight ?? src.height
    env.resizes.push({ width: w, height: h })
    const out = shrink(src, w, h)
    env.bitmaps.push(out)
    return out
  }
  class FakeCanvas {
    width: number
    height: number
    constructor(width: number, height: number) {
      this.width = width
      this.height = height
      env.canvases.push({ width, height })
    }
    getContext(kind: string) {
      if (kind !== '2d') return null // no WebGL in the fake
      const buf = new Uint8ClampedArray(this.width * this.height * 4)
      const cw = this.width
      return {
        imageSmoothingEnabled: true,
        clearRect: () => buf.fill(0),
        drawImage: (b: FakeBitmap, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => {
          if (dw !== sw || dh !== sh) throw new Error('the pixel reader must draw 1:1')
          if (env.oomOnFullSize && !b.resized) throw new RangeError('Array buffer allocation failed')
          for (let r = 0; r < sh; r++) {
            for (let c = 0; c < sw; c++) {
              const p = ((sy + r) * b.width + sx + c) * 4
              const q = ((dy + r) * cw + dx + c) * 4
              const a = b.pixels[p + 3]
              // Canvas 2D keeps premultiplied alpha: fully transparent pixels read back black.
              buf[q] = a === 0 ? 0 : b.pixels[p]
              buf[q + 1] = a === 0 ? 0 : b.pixels[p + 1]
              buf[q + 2] = a === 0 ? 0 : b.pixels[p + 2]
              buf[q + 3] = a
            }
          }
        },
        getImageData: (x: number, y: number, w: number, h: number) => {
          const data = new Uint8ClampedArray(w * h * 4)
          for (let r = 0; r < h; r++) data.set(buf.subarray(((y + r) * cw + x) * 4, ((y + r) * cw + x + w) * 4), r * w * 4)
          return { data, width: w, height: h }
        },
      }
    }
  }
  vi.stubGlobal('createImageBitmap', createImageBitmapFake)
  vi.stubGlobal('OffscreenCanvas', FakeCanvas)
  return env
}

function noise(w: number, h: number, opaque = true): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4)
  let s = 12345
  for (let i = 0; i < px.length; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff
    px[i] = s >> 16
  }
  if (opaque) for (let i = 3; i < px.length; i += 4) px[i] = 255
  return px
}

function fakeFile(env: FakeEnv, w: number, h: number, pixels = noise(w, h), name = 'photo.jpg'): File {
  const f = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], name, { type: 'image/jpeg' })
  env.files.set(f, bitmap(w, h, pixels))
  return f
}

describe('decodeImage', () => {
  let env: FakeEnv
  beforeEach(() => {
    env = installFakes()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads every pixel exactly, in small tiles, without resampling', async () => {
    for (const [w, h] of [
      [4500, 1000], // tiled across
      [2100, 2100], // tiled down
      [64, 48],
    ]) {
      const px = noise(w, h)
      const img = await decodeImage(fakeFile(env, w, h, px))
      expect(img.width).toBe(w)
      expect(img.height).toBe(h)
      expect(img.naturalWidth).toBe(w)
      expect(img.naturalHeight).toBe(h)
      expect(img.downscaled).toBe(false)
      expect(img.transparencyLost).toBe(false)
      expect(Buffer.from(img.data.buffer).equals(Buffer.from(px.buffer)), `${w}x${h} pixels unchanged`).toBe(true)
    }
    expect(env.resizes).toEqual([])
    for (const c of env.canvases) expect(c.width * c.height).toBeLessThanOrEqual(TILE_MAX_PIXELS)
    expect(env.bitmaps.every((b) => b.closed)).toBe(true)
  })

  it('gives preprocess the same tensors as the decoded fixture', async () => {
    const png = PNG.sync.read(readFileSync(new URL('./fixtures/fundus_idrid_test39_grade2.png', import.meta.url)))
    const px = new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length)
    const img = await decodeImage(fakeFile(env, png.width, png.height, px))
    const direct = preprocess({ data: px, width: png.width, height: png.height }, 'fundus')
    const viaDecode = preprocess(img, 'fundus')
    expect(viaDecode.box).toEqual(direct.box)
    expect(viaDecode.tensor).toEqual(direct.tensor)
  })

  it('lets the browser shrink only images above the cap', async () => {
    const img = await decodeImage(fakeFile(env, 1500, 1000), { maxPixels: 1_000_000 })
    expect(env.resizes).toHaveLength(1)
    expect(img.width * img.height).toBeLessThanOrEqual(1_000_000)
    expect(img.naturalWidth).toBe(1500)
    expect(img.naturalHeight).toBe(1000)
    expect(img.downscaled).toBe(true)
    expect(env.bitmaps.every((b) => b.closed)).toBe(true)
  })

  it('retries once at the fallback size when the device runs out of memory', async () => {
    env.oomOnFullSize = true
    const img = await decodeImage(fakeFile(env, 1000, 800), { maxPixels: 10_000_000, fallbackPixels: 200_000 })
    expect(img.downscaled).toBe(true)
    expect(img.width * img.height).toBeLessThanOrEqual(200_000)
    expect(img.naturalWidth).toBe(1000)
    await expect(decodeImage(fakeFile(env, 300, 200), { fallbackPixels: 200_000 })).rejects.toMatchObject({
      name: 'ImageDecodeError',
      reason: 'out-of-memory',
    })
  })

  it('marks transparency it could not read exactly (no WebGL)', async () => {
    const px = noise(20, 10)
    px[3] = 0
    const img = await decodeImage(fakeFile(env, 20, 10, px))
    expect(img.transparencyLost).toBe(true)
    expect(Array.from(img.data.subarray(0, 4))).toEqual([0, 0, 0, 0])
  })

  it('reports why a file could not be decoded', async () => {
    const broken = new File([new Uint8Array([0xff, 0xd8, 0xff, 0x00, 1, 2])], 'eye.jpg', { type: 'image/jpeg' })
    await expect(decodeImage(broken)).rejects.toMatchObject({ reason: 'unreadable', message: DECODE_MESSAGES.unreadable })
    const heic = new File([new Uint8Array(8)], 'IMG_0001.HEIC', { type: '' })
    await expect(decodeImage(heic)).rejects.toMatchObject({ reason: 'unsupported-format' })
    const huge = { size: MAX_FILE_BYTES + 1, type: 'image/jpeg' } as Blob
    await expect(decodeImage(huge)).rejects.toMatchObject({ reason: 'too-large' })
  })

  it('reports a context that cannot read pixels, so the client can fall back to the page', async () => {
    expect(canReadPixelsHere()).toBe(true)
    vi.stubGlobal('OffscreenCanvas', undefined)
    expect(canReadPixelsHere()).toBe(false)
    await expect(decodeImage(fakeFile(env, 4, 4))).rejects.toMatchObject({ reason: 'no-pixel-access' })
    vi.stubGlobal('createImageBitmap', undefined)
    await expect(decodeImage(fakeFile(env, 4, 4))).rejects.toMatchObject({ reason: 'no-pixel-access' })
  })
})
