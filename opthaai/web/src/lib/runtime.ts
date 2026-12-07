/**
 * Facts about the onnxruntime-web WebAssembly runtime (the "AI engine") that
 * the inference worker downloads on the first analysis, next to the models.
 *
 * The byte size is injected at build time by vite.config.ts (`define`), so the
 * download progress and the stated first-run download size include it.
 *
 * By Dr. Saad Islam
 */

declare const __ORT_WASM_BYTES__: number | undefined

/** File name of the runtime binary in public/ort/ (copied by `npm run prepare-ort`). */
export const ORT_WASM_FILE = 'ort-wasm-simd-threaded.wasm'

/** Size of the runtime binary in bytes (0 when unknown, for example in unit tests). */
export const ORT_WASM_BYTES: number = typeof __ORT_WASM_BYTES__ === 'number' ? __ORT_WASM_BYTES__ : 0
