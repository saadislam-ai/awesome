/**
 * File checks for the analyzer: detects the real image format from the first
 * bytes of a file and turns unsupported or oversized files into friendly,
 * actionable messages (for example TIFF and DICOM: export as JPG or PNG).
 *
 * Pure functions (no DOM) except `checkFile`, which reads 132 bytes of a Blob.
 *
 * By Dr. Saad Islam
 */
import { MAX_FILE_BYTES } from '../../lib/decode.ts'

/** Formats the browser can decode and the analyzer accepts. */
export type SupportedFormat = 'jpeg' | 'png' | 'gif' | 'bmp' | 'webp' | 'avif'

/** Every format the sniffer recognises. */
export type SniffedFormat = SupportedFormat | 'heic' | 'tiff' | 'dicom' | 'pdf' | 'svg' | 'unknown'

export const SUPPORTED_FORMATS: ReadonlySet<SniffedFormat> = new Set<SniffedFormat>([
  'jpeg',
  'png',
  'gif',
  'bmp',
  'webp',
  'avif',
])

/**
 * `accept` attribute of the file inputs. It deliberately also allows TIFF and
 * DICOM files to be picked so the user gets an explanation instead of a
 * greyed-out file in the system picker.
 */
export const FILE_INPUT_ACCEPT =
  'image/jpeg,image/png,image/webp,image/bmp,image/gif,image/avif,image/*,.jpg,.jpeg,.png,.webp,.bmp,.gif,.tif,.tiff,.dcm,.dicom'

/** Maximum number of images kept in one analyzer session. */
export const MAX_ITEMS = 24

/** Number of header bytes `sniffFormat` needs (DICOM magic sits at offset 128). */
export const SNIFF_BYTES = 132

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  let s = ''
  for (let i = offset; i < offset + length && i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return s
}

/** Detects the file format from its first bytes (magic numbers). */
export function sniffFormat(bytes: Uint8Array): SniffedFormat {
  const b = bytes
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a) return 'png'
  if (ascii(b, 0, 4) === 'GIF8') return 'gif'
  if (ascii(b, 0, 2) === 'BM' && b.length >= 14) return 'bmp'
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp'
  if (ascii(b, 4, 4) === 'ftyp') {
    const brand = ascii(b, 8, 4)
    if (brand === 'avif' || brand === 'avis') return 'avif'
    if (/^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(brand)) return 'heic'
  }
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a && b[3] === 0x00) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0x00 && b[3] === 0x2a)) {
    return 'tiff'
  }
  if (ascii(b, 128, 4) === 'DICM') return 'dicom'
  if (ascii(b, 0, 5) === '%PDF-') return 'pdf'
  const head = ascii(b, 0, Math.min(b.length, 128)).trimStart().toLowerCase()
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'svg'
  return 'unknown'
}

/** Format guessed from the file name and MIME type when the header is not recognised. */
export function formatFromName(name: string, type: string): SniffedFormat {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ''
  const t = type.toLowerCase()
  if (ext === 'dcm' || ext === 'dicom' || t === 'application/dicom') return 'dicom'
  if (ext === 'tif' || ext === 'tiff' || t === 'image/tiff') return 'tiff'
  if (ext === 'heic' || ext === 'heif' || t === 'image/heic' || t === 'image/heif') return 'heic'
  if (ext === 'pdf' || t === 'application/pdf') return 'pdf'
  if (ext === 'svg' || t === 'image/svg+xml') return 'svg'
  return 'unknown'
}

export type FileProblem = 'empty' | 'too_large' | 'tiff' | 'dicom' | 'heic' | 'pdf' | 'svg' | 'video' | 'unsupported'

export type FileCheck = { ok: true; format: SupportedFormat } | { ok: false; problem: FileProblem; message: string }

function mb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 100 * 1024 * 1024 ? 0 : 1)} MB`
}

/** Friendly explanation for each problem. */
export function problemMessage(problem: FileProblem, size = 0): string {
  switch (problem) {
    case 'empty':
      return 'This file is empty. Please choose the image again.'
    case 'too_large':
      return `This file is too large (${mb(size)}; the limit is ${mb(MAX_FILE_BYTES)}). Eye photos and scans are usually much smaller: please export a JPG or PNG.`
    case 'tiff':
      return 'TIFF files cannot be read by web browsers. Please export or save the image as JPG or PNG (most imaging software and the Preview or Photos app can do this) and add it again.'
    case 'dicom':
      return 'DICOM files are not supported. In your imaging viewer or device software, export the image as JPG or PNG, then add the exported file.'
    case 'heic':
      return 'HEIC photos cannot be read by this browser. Please export the photo as JPG or PNG (on iPhone you can also choose Settings, Camera, Formats, Most Compatible).'
    case 'pdf':
      return 'PDF files are not supported. Please export or screenshot the eye image as JPG or PNG.'
    case 'svg':
      return 'Vector images (SVG) are not supported. Please use a photo or scan saved as JPG or PNG.'
    case 'video':
      return 'Videos are not supported. Please choose a still image (JPG or PNG).'
    case 'unsupported':
    default:
      return 'This file type is not supported. Please use a JPG, PNG, WebP, BMP or GIF image.'
  }
}

/**
 * Checks a file given its name, MIME type, size and first bytes.
 * The header wins over the name and type, which are often wrong.
 */
export function checkFileBytes(name: string, type: string, size: number, header: Uint8Array): FileCheck {
  const fail = (problem: FileProblem): FileCheck => ({ ok: false, problem, message: problemMessage(problem, size) })
  if (size <= 0) return fail('empty')
  if (size > MAX_FILE_BYTES) return fail('too_large')
  const sniffed = sniffFormat(header)
  if (SUPPORTED_FORMATS.has(sniffed)) return { ok: true, format: sniffed as SupportedFormat }
  const fmt = sniffed !== 'unknown' ? sniffed : formatFromName(name, type)
  switch (fmt) {
    case 'tiff':
    case 'dicom':
    case 'heic':
    case 'pdf':
    case 'svg':
      return fail(fmt)
    default:
      if (type.toLowerCase().startsWith('video/')) return fail('video')
      return fail('unsupported')
  }
}

/** Reads the header of a Blob and checks it (see `checkFileBytes`). */
export async function checkFile(file: Blob, name = (file as File).name ?? 'image'): Promise<FileCheck> {
  if (file.size <= 0 || file.size > MAX_FILE_BYTES) return checkFileBytes(name, file.type, file.size, new Uint8Array())
  let header: Uint8Array
  try {
    header = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer())
  } catch {
    return { ok: false, problem: 'unsupported', message: 'This file could not be read. Please choose it again.' }
  }
  return checkFileBytes(name, file.type, file.size, header)
}

/** Shortens a long file name for display, keeping the extension. */
export function shortName(name: string, max = 42): string {
  if (name.length <= max) return name
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 && name.length - dot <= 6 ? name.slice(dot) : ''
  return `${name.slice(0, max - ext.length - 3)}...${ext}`
}
