/**
 * Decodes an image file (JPEG, PNG, WebP, ...) to RGBA pixels in the browser.
 *
 * Uses createImageBitmap with `imageOrientation: "from-image"` (EXIF
 * orientation applied, like the Python reference `ImageOps.exif_transpose`),
 * then OffscreenCanvas getImageData, falling back to a regular canvas when
 * OffscreenCanvas is unavailable. Images are kept at full resolution unless
 * they exceed MAX_DECODE_PIXELS (16 megapixels, below the 4096 x 4096 canvas
 * limit of iOS Safari), in which case they are downscaled (aspect ratio
 * preserved). Preprocessing reduces every image to 384 pixels or less, so this
 * has a negligible effect on the result.
 *
 * Transparency: the contract (MODEL_INTERFACE.md) says to ignore alpha and use
 * R, G, B as they are, like PIL `convert('RGB')`. Canvas 2D stores
 * premultiplied alpha, so getImageData turns fully transparent pixels black
 * and rounds semi-transparent ones. When an image has any alpha below 255 its
 * raw pixels are read again through WebGL (no premultiplication). If WebGL is
 * not available the canvas values are kept and `transparencyLost` is set so
 * the UI can say so.
 *
 * Works on the main thread and in workers (the canvas fallback needs a DOM).
 *
 * By Dr. Saad Islam
 */
import type { RGBAImage } from './preprocess.ts'

/**
 * Images above this many pixels are downscaled while decoding. iOS Safari
 * cannot create a canvas larger than 16,777,216 pixels (4096 x 4096), and
 * recent iPhones save 24 megapixel photos, so stay below that limit.
 */
export const MAX_DECODE_PIXELS = 16_000_000

/** File types the analyzer accepts (for the file input `accept` attribute). */
export const ACCEPTED_IMAGE_TYPES = 'image/jpeg,image/png,image/webp,image/bmp,image/gif,image/avif'

/** Upload size limit in bytes (very large files are almost certainly not eye images). */
export const MAX_FILE_BYTES = 60 * 1024 * 1024

export class ImageDecodeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ImageDecodeError'
  }
}

export interface DecodedImage extends RGBAImage {
  data: Uint8ClampedArray
  /** Size before any downscaling. */
  naturalWidth: number
  naturalHeight: number
  /** True when the image was downscaled because it exceeded MAX_DECODE_PIXELS. */
  downscaled: boolean
  /**
   * True when the image has transparent pixels whose color could not be read
   * exactly (no WebGL), so they were read as premultiplied (transparent = black).
   */
  transparencyLost: boolean
}

/** Target size for an image of `w x h` so that it fits within `maxPixels`. */
export function fitWithinPixels(w: number, h: number, maxPixels = MAX_DECODE_PIXELS): { width: number; height: number } {
  if (w * h <= maxPixels) return { width: w, height: h }
  const scale = Math.sqrt(maxPixels / (w * h))
  return { width: Math.max(1, Math.floor(w * scale)), height: Math.max(1, Math.floor(h * scale)) }
}

const bitmapOptions: ImageBitmapOptions = {
  imageOrientation: 'from-image',
  premultiplyAlpha: 'none',
  // The models were trained on raw pixel values (PIL ignores ICC profiles).
  colorSpaceConversion: 'none',
}

function hasTransparency(data: Uint8ClampedArray): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return true
  return false
}

/**
 * Reads the raw (not premultiplied) RGBA of a bitmap through WebGL: the
 * bitmap is uploaded as a texture (the bitmap was created with
 * premultiplyAlpha "none"), attached to a framebuffer and read back. Rows come
 * back top first because the texture is not flipped. Returns null when WebGL
 * is unavailable, the image exceeds the maximum texture size or anything fails.
 */
export function readRawPixelsWebGL(bitmap: ImageBitmap): Uint8ClampedArray | null {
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
    const out = new Uint8Array(width * height * 4)
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1)
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out)
    if (gl.getError() !== gl.NO_ERROR) return null
    gl.deleteFramebuffer(fb)
    gl.deleteTexture(tex)
    return new Uint8ClampedArray(out.buffer)
  } catch {
    return null
  } finally {
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

function readPixels(bitmap: ImageBitmap): Uint8ClampedArray {
  const { width, height } = bitmap
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (ctx) {
      ctx.drawImage(bitmap, 0, 0)
      return ctx.getImageData(0, 0, width, height).data
    }
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (ctx) {
      ctx.drawImage(bitmap, 0, 0)
      return ctx.getImageData(0, 0, width, height).data
    }
  }
  throw new ImageDecodeError('This browser cannot read image pixels (no canvas support).')
}

/**
 * Decodes an image Blob/File to RGBA pixels.
 * Throws ImageDecodeError with a user-friendly message on failure.
 */
export async function decodeImage(file: Blob): Promise<DecodedImage> {
  if (file.size > MAX_FILE_BYTES) {
    throw new ImageDecodeError('This file is too large (over 60 MB). Please use a smaller image.')
  }
  // No MIME type check here: the analyzer sniffs the real format from the
  // file header first (features/analyzer/files.ts), and valid images often
  // arrive as application/octet-stream (some pickers, cloud drives, files
  // without an extension). createImageBitmap rejects anything it cannot decode.
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, bitmapOptions)
  } catch {
    const heic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test((file as File).name ?? '')
    throw new ImageDecodeError(
      heic
        ? 'HEIC images cannot be read by this browser. Please export the photo as JPG or PNG and try again.'
        : 'This file could not be read as an image. Please use a JPG or PNG file.',
    )
  }
  const naturalWidth = bitmap.width
  const naturalHeight = bitmap.height
  const target = fitWithinPixels(naturalWidth, naturalHeight)
  let downscaled = false
  if (target.width !== naturalWidth || target.height !== naturalHeight) {
    const small = await createImageBitmap(bitmap, {
      ...bitmapOptions,
      resizeWidth: target.width,
      resizeHeight: target.height,
      resizeQuality: 'high',
    })
    bitmap.close()
    bitmap = small
    downscaled = true
  }
  try {
    let data = readPixels(bitmap)
    let transparencyLost = false
    if (hasTransparency(data)) {
      const raw = readRawPixelsWebGL(bitmap)
      if (raw && raw.length === data.length) data = raw
      else transparencyLost = true
    }
    return { data, width: bitmap.width, height: bitmap.height, naturalWidth, naturalHeight, downscaled, transparencyLost }
  } finally {
    bitmap.close()
  }
}

/** Creates an object URL preview for a file; remember to revoke it. */
export function previewUrl(file: Blob): string {
  return URL.createObjectURL(file)
}
