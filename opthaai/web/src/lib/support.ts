/**
 * Checks that this browser can run the on-device AI before the user adds an
 * image: onnxruntime-web needs WebAssembly with SIMD, the analysis runs in a
 * Web Worker and images are decoded with createImageBitmap. WebAssembly is off
 * in iOS Lockdown Mode and in some locked-down enterprise browsers, and very
 * old browsers lack SIMD.
 *
 * Pure apart from reading the given global object, so it can be unit tested.
 *
 * By Dr. Saad Islam
 */

export type MissingFeature = 'webassembly' | 'wasm-simd' | 'worker' | 'image-decoding'

export interface BrowserSupport {
  ok: boolean
  missing: MissingFeature[]
}

/** Smallest module using a SIMD instruction (as in the wasm-feature-detect project). */
const SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
])

interface SupportGlobals {
  WebAssembly?: { validate?: (bytes: BufferSource) => boolean }
  Worker?: unknown
  createImageBitmap?: unknown
}

/** Feature check against `env` (the global object by default). */
export function checkBrowserSupport(env: SupportGlobals = globalThis as unknown as SupportGlobals): BrowserSupport {
  const missing: MissingFeature[] = []
  const wasm = env.WebAssembly
  if (typeof wasm !== 'object' || wasm === null || typeof wasm.validate !== 'function') {
    missing.push('webassembly')
  } else {
    let simd = false
    try {
      simd = wasm.validate(SIMD_PROBE)
    } catch {
      simd = false
    }
    if (!simd) missing.push('wasm-simd')
  }
  if (typeof env.Worker !== 'function') missing.push('worker')
  if (typeof env.createImageBitmap !== 'function') missing.push('image-decoding')
  return { ok: missing.length === 0, missing }
}

let cached: BrowserSupport | null = null

/** Result of `checkBrowserSupport()` for this page (computed once). */
export function browserSupport(): BrowserSupport {
  if (!cached) cached = checkBrowserSupport()
  return cached
}

/**
 * True for errors that mean the browser itself cannot run the AI engine
 * (retrying cannot help), as reported by onnxruntime-web.
 */
export function isUnsupportedEngineError(message: string): boolean {
  return /not supported in the current environment|WebAssembly is not (defined|supported)|WebAssembly SIMD|no WebAssembly/i.test(message)
}

/**
 * True for errors from starting the onnxruntime WebAssembly backend (for
 * example a failed runtime download). ORT caches such a failure inside the
 * worker, so the worker has to be replaced before trying again.
 */
export function isEngineStartError(message: string): boolean {
  return /no available backend|Aborted\(|failed to (load|initialize|compile)[^.]*wasm|wasm[^.]*(failed|abort)/i.test(message)
}
