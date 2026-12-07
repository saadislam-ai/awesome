/**
 * Decodes an image file (JPEG, PNG, WebP, ...) to RGBA pixels in the browser.
 *
 * Where it runs: normally inside the inference Web Worker (the page calls
 * InferenceClient.decode, see inference.ts), so decoding and pixel extraction
 * never freeze the page. It also works on the main thread, which the client
 * uses only when the worker cannot read pixels (no 2D OffscreenCanvas in
 * workers, for example Safari before 16.4).
 *
 * Steps:
 * 1. createImageBitmap(file) with `imageOrientation: "from-image"` (EXIF
 *    orientation applied, like the Python reference `ImageOps.exif_transpose`),
 *    `premultiplyAlpha: "none"` and `colorSpaceConversion: "none"` (PIL
 *    ignores ICC profiles, and so must we).
 * 2. The pixels are read at full resolution, tile by tile (at most
 *    TILE_MAX_PIXELS per tile, drawn 1:1 with no smoothing, so no resampling),
 *    into one RGBA Uint8ClampedArray. That array is the only full-size copy:
 *    one byte per channel, no float64 copy of the image. Small tiles keep the
 *    canvas far below every browser's canvas limit (iOS Safari: 16.7
 *    megapixels) whatever the size of the photo.
 * 3. preprocess.ts then runs the canonical area resize directly on these
 *    bytes, streaming source rows, so the tensors match
 *    training/preprocess.py for the image exactly as decoded.
 *
 * Size cap, and the only place the browser may resample:
 * - Images up to MAX_DECODE_PIXELS (64 MiP = 67,108,864 pixels, for example
 *   8192 x 8192) are read at full resolution and go straight to the canonical
 *   area resize. This covers every fundus camera and OCT device and 48, 50,
 *   61 and 64 megapixel camera photos. Peak memory is about 4 bytes per pixel
 *   for the RGBA array (256 MiB at the cap) plus the browser's own decoded
 *   bitmap while the pixels are copied.
 * - Only images above the cap (for example 108 or 200 megapixel phone photos)
 *   are first shrunk by the browser's resampler (createImageBitmap with
 *   resizeQuality "high") to fit within the cap, and then area resized. Their
 *   tensors differ slightly from the Python reference.
 * - If the device runs out of memory reading the full image, the decode is
 *   retried once, shrunk the same way to FALLBACK_DECODE_PIXELS (16 MP).
 * In both cases `downscaled` is true and the image card says the image was
 * reduced for analysis.
 *
 * Transparency: the contract (MODEL_INTERFACE.md) says to ignore alpha and use
 * R, G, B as they are, like PIL `convert('RGB')`. Canvas 2D stores
 * premultiplied alpha, so getImageData turns fully transparent pixels black
 * and rounds semi-transparent ones. When an image has any alpha below 255 its
 * raw pixels are read again through WebGL (no premultiplication). If WebGL is
 * not available the canvas values are kept and `transparencyLost` is set so
 * the UI can say so.
 *
 * Errors are ImageDecodeError with a `reason` (see DecodeFailure) so the UI
 * can tell a damaged file from an unsupported one, and the worker can pass
 * the reason back to the page.
 *
 * By Dr. Saad Islam
 */
import type { RGBAImage } from './preprocess.ts'

/**
 * Images with more pixels than this are shrunk by the browser before the
 * canonical area resize (see the module comment). 64 MiP = 8192 x 8192.
 */
export const MAX_DECODE_PIXELS = 64 * 1024 * 1024

/** Size used for a second attempt when the full-resolution read runs out of memory. */
export const FALLBACK_DECODE_PIXELS = 16_000_000

/**
 * Largest tile read through the 2D canvas at once (2048 x 2048, 16 MiB of
 * RGBA). Far below iOS Safari's 16.7 megapixel canvas limit.
 */
export const TILE_MAX_PIXELS = 2048 * 2048

/** Longest tile side, so very wide or very tall images are tiled in both directions. */
export const TILE_MAX_SIDE = 4096

/** File types the analyzer accepts (for the file input `accept` attribute). */
export const ACCEPTED_IMAGE_TYPES = 'image/jpeg,image/png,image/webp,image/bmp,image/gif,image/avif'

/** Upload size limit in bytes (very large files are almost certainly not eye images). */
export const MAX_FILE_BYTES = 60 * 1024 * 1024

/**
 * Why a decode failed.
 * - `unreadable`: the browser could not open the file as an image (damaged,
 *   truncated, or a format this browser cannot decode). Retrying cannot help.
 * - `unsupported-format`: a format browsers cannot read (HEIC).
 * - `too-large`: the file is over MAX_FILE_BYTES.
 * - `out-of-memory`: the device ran out of memory, even at the reduced size.
 * - `no-pixel-access`: this context cannot read pixels (no createImageBitmap
 *   or no 2D canvas). The client then decodes on the main thread instead.
 */
export type DecodeFailure = 'unreadable' | 'unsupported-format' | 'too-large' | 'out-of-memory' | 'no-pixel-access'

export const DECODE_MESSAGES: Record<DecodeFailure, string> = {
  unreadable: 'This file could not be read as an image. It may be damaged.',
  'unsupported-format': 'HEIC photos cannot be read by this browser. Please export the photo as JPG or PNG and add it again.',
  'too-large': `This file is too large (over ${MAX_FILE_BYTES / (1024 * 1024)} MB). Please use a smaller image.`,
  'out-of-memory':
    'Your device ran out of memory while opening this image. Close other tabs or apps, or use a smaller image, and try again.',
  'no-pixel-access':
    'This browser cannot read the pixels of an image, which the analysis needs. Please try a current version of Chrome, Edge, Firefox or Safari.',
}

export class ImageDecodeError extends Error {
  readonly reason: DecodeFailure
  constructor(message: string, reason: DecodeFailure = 'unreadable') {
    super(message)
    this.name = 'ImageDecodeError'
    this.reason = reason
  }
}

function decodeError(reason: DecodeFailure): ImageDecodeError {
  return new ImageDecodeError(DECODE_MESSAGES[reason], reason)
}

export interface DecodedImage extends RGBAImage {
  data: Uint8ClampedArray
  /** Size of the image in the file (after EXIF orientation), before any reduction. */
  naturalWidth: number
  naturalHeight: number
  /** True when the pixels were shrunk by the browser (above MAX_DECODE_PIXELS, or out of memory). */
  downscaled: boolean
  /**
   * True when the image has transparent pixels whose color could not be read
   * exactly (no WebGL), so they were read as premultiplied (transparent = black).
   */
  transparencyLost: boolean
}

export interface DecodeOptions {
  /** Override MAX_DECODE_PIXELS (tests). */
  maxPixels?: number
  /** Override FALLBACK_DECODE_PIXELS (tests). */
  fallbackPixels?: number
}

/** Target size for an image of `w x h` so that it fits within `maxPixels`. */
export function fitWithinPixels(w: number, h: number, maxPixels = MAX_DECODE_PIXELS): { width: number; height: number } {
  if (w * h <= maxPixels) return { width: w, height: h }
  const scale = Math.sqrt(maxPixels / (w * h))
  return { width: Math.max(1, Math.floor(w * scale)), height: Math.max(1, Math.floor(h * scale)) }
}

/**
 * Sizes to try, in order: full resolution (or the cap), then the smaller
 * fallback used only if the first attempt runs out of memory.
 */
export function decodePlan(
  w: number,
  h: number,
  maxPixels = MAX_DECODE_PIXELS,
  fallbackPixels = FALLBACK_DECODE_PIXELS,
): Array<{ width: number; height: number }> {
  const first = fitWithinPixels(w, h, maxPixels)
  const second = fitWithinPixels(w, h, Math.min(maxPixels, fallbackPixels))
  return second.width * second.height < first.width * first.height ? [first, second] : [first]
}

export interface Tile {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Splits a `width x height` image into tiles of at most `maxPixels` pixels
 * and at most `maxSide` pixels per side, in row-major order. The first tile
 * is the largest.
 */
export function tileGrid(width: number, height: number, maxPixels = TILE_MAX_PIXELS, maxSide = TILE_MAX_SIDE): Tile[] {
  if (!(width >= 1 && height >= 1)) return []
  const tw = Math.min(width, maxSide)
  const th = Math.max(1, Math.min(height, maxSide, Math.floor(maxPixels / tw)))
  const tiles: Tile[] = []
  for (let y = 0; y < height; y += th) {
    for (let x = 0; x < width; x += tw) {
      tiles.push({ x, y, w: Math.min(tw, width - x), h: Math.min(th, height - y) })
    }
  }
  return tiles
}

/** Copies the RGBA pixels of one tile (`tile.w x tile.h`, packed) into the full image. */
export function copyTile(src: Uint8ClampedArray | Uint8Array, tile: Tile, out: Uint8ClampedArray, width: number): void {
  const rowBytes = tile.w * 4
  if (tile.x === 0 && tile.w === width) {
    out.set(src.subarray(0, rowBytes * tile.h), tile.y * width * 4)
    return
  }
  for (let r = 0; r < tile.h; r++) {
    out.set(src.subarray(r * rowBytes, (r + 1) * rowBytes), ((tile.y + r) * width + tile.x) * 4)
  }
}

const bitmapOptions: ImageBitmapOptions = {
  imageOrientation: 'from-image',
  premultiplyAlpha: 'none',
  // The models were trained on raw pixel values (PIL ignores ICC profiles).
  colorSpaceConversion: 'none',
}

export function hasTransparency(data: Uint8ClampedArray): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return true
  return false
}

/** True for errors that mean the device ran out of memory. */
export function isOutOfMemoryError(e: unknown): boolean {
  if (e instanceof RangeError) return true
  const name = (e as { name?: unknown } | null)?.name
  if (name === 'QuotaExceededError') return true
  const message = e instanceof Error ? e.message : String(e ?? '')
  return /out of memory|allocat/i.test(message)
}

/** The part of a 2D context (OffscreenCanvas or DOM canvas) the pixel reader uses. */
interface Context2D {
  imageSmoothingEnabled: boolean
  clearRect(x: number, y: number, w: number, h: number): void
  drawImage(image: ImageBitmap, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void
  getImageData(sx: number, sy: number, sw: number, sh: number): ImageData
}

function create2d(width: number, height: number): Context2D | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
      if (ctx) return ctx
    } catch {
      // fall through to a DOM canvas
    }
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    return canvas.getContext('2d', { willReadFrequently: true })
  }
  return null
}

/**
 * True when images can be decoded and their pixels read in this context
 * (main thread or worker). The inference worker reports this in `init`.
 */
export function canReadPixelsHere(): boolean {
  if (typeof createImageBitmap !== 'function') return false
  try {
    return create2d(1, 1) !== null
  } catch {
    return false
  }
}

/**
 * Reads all pixels of `bitmap` into `out` (`width * height * 4` bytes), one
 * tile at a time through a small 2D canvas. Each tile is drawn 1:1 at an
 * integer offset with smoothing off, so the values are the decoded pixels
 * (premultiplied by the canvas where alpha is below 255, see the module comment).
 */
export function readPixelsInto(bitmap: ImageBitmap, out: Uint8ClampedArray): void {
  const { width, height } = bitmap
  const tiles = tileGrid(width, height)
  if (tiles.length === 0) throw decodeError('unreadable')
  const cw = tiles[0].w
  const ch = tiles[0].h
  const ctx = create2d(cw, ch)
  if (!ctx) throw decodeError('no-pixel-access')
  ctx.imageSmoothingEnabled = false
  for (const t of tiles) {
    ctx.clearRect(0, 0, cw, ch)
    ctx.drawImage(bitmap, t.x, t.y, t.w, t.h, 0, 0, t.w, t.h)
    copyTile(ctx.getImageData(0, 0, t.w, t.h).data, t, out, width)
  }
}

/**
 * Reads the raw (not premultiplied) RGBA of a bitmap through WebGL: the
 * bitmap is uploaded as a texture (the bitmap was created with
 * premultiplyAlpha "none"), attached to a framebuffer and read back. Rows come
 * back top first because the texture is not flipped. Writes into `out` when
 * given (it must hold `width * height * 4` bytes), otherwise allocates.
 * Returns null when WebGL is unavailable, the image exceeds the maximum
 * texture size or anything fails (`out` may then hold partial data).
 */
export function readRawPixelsWebGL(bitmap: ImageBitmap, out?: Uint8ClampedArray): Uint8ClampedArray | null {
  const { width, height } = bitmap
  let canvas: OffscreenCanvas | HTMLCanvasElement
  if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(1, 1)
  else if (typeof document !== 'undefined') canvas = document.createElement('canvas')
  else return null
  let gl: WebGLRenderingContext | null = null
  try {
    gl = canvas.getContext('webgl', {
      premultipliedAlpha: false,
      antialias: false,
      depth: false,
      stencil: false,
    }) as WebGLRenderingContext | null
    if (!gl) return null
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
    if (width > max || height > max) return null
    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
    const fb = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return null
    const target = out && out.length === width * height * 4 ? out : new Uint8ClampedArray(width * height * 4)
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1)
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(target.buffer, target.byteOffset, target.length))
    if (gl.getError() !== gl.NO_ERROR) return null
    gl.deleteFramebuffer(fb)
    gl.deleteTexture(tex)
    return target
  } catch {
    return null
  } finally {
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

async function openBitmap(file: Blob): Promise<ImageBitmap> {
  if (typeof createImageBitmap !== 'function') throw decodeError('no-pixel-access')
  try {
    return await createImageBitmap(file, bitmapOptions)
  } catch (e) {
    if (isOutOfMemoryError(e)) throw decodeError('out-of-memory')
    const heic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test((file as File).name ?? '')
    throw decodeError(heic ? 'unsupported-format' : 'unreadable')
  }
}

/** Reads `bitmap` at `size` (shrinking it first with the browser's resampler when smaller). */
async function readAtSize(
  bitmap: ImageBitmap,
  size: { width: number; height: number },
  naturalWidth: number,
  naturalHeight: number,
): Promise<DecodedImage> {
  const shrink = size.width !== bitmap.width || size.height !== bitmap.height
  const src = shrink
    ? await createImageBitmap(bitmap, {
        ...bitmapOptions,
        resizeWidth: size.width,
        resizeHeight: size.height,
        resizeQuality: 'high',
      })
    : bitmap
  try {
    // Actual size: a browser that ignores the resize options returns the full image.
    const { width, height } = src
    const data = new Uint8ClampedArray(width * height * 4)
    readPixelsInto(src, data)
    let transparencyLost = false
    if (hasTransparency(data) && !readRawPixelsWebGL(src, data)) {
      // WebGL failed, possibly after writing part of `data`: read the canvas values again.
      readPixelsInto(src, data)
      transparencyLost = true
    }
    return {
      data,
      width,
      height,
      naturalWidth,
      naturalHeight,
      downscaled: width !== naturalWidth || height !== naturalHeight,
      transparencyLost,
    }
  } finally {
    if (src !== bitmap) src.close()
  }
}

/**
 * Decodes an image Blob/File to RGBA pixels (see the module comment).
 * Throws ImageDecodeError with a user-friendly message and a reason on failure.
 */
export async function decodeImage(file: Blob, options: DecodeOptions = {}): Promise<DecodedImage> {
  if (file.size > MAX_FILE_BYTES) throw decodeError('too-large')
  // No MIME type check here: the analyzer sniffs the real format from the
  // file header first (features/analyzer/files.ts), and valid images often
  // arrive as application/octet-stream (some pickers, cloud drives, files
  // without an extension). createImageBitmap rejects anything it cannot decode.
  const bitmap = await openBitmap(file)
  const naturalWidth = bitmap.width
  const naturalHeight = bitmap.height
  try {
    if (!(naturalWidth >= 1 && naturalHeight >= 1)) throw decodeError('unreadable')
    const plan = decodePlan(naturalWidth, naturalHeight, options.maxPixels, options.fallbackPixels)
    for (const size of plan) {
      try {
        return await readAtSize(bitmap, size, naturalWidth, naturalHeight)
      } catch (e) {
        if (e instanceof ImageDecodeError || !isOutOfMemoryError(e)) throw e
        // Out of memory: try the next (smaller) size, if any.
      }
    }
    throw decodeError('out-of-memory')
  } finally {
    bitmap.close()
  }
}

/** Creates an object URL preview for a file; remember to revoke it. */
export function previewUrl(file: Blob): string {
  return URL.createObjectURL(file)
}
