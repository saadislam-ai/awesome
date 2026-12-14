/**
 * Model file names and URLs.
 *
 * training/make_manifest.py publishes every model under a content-hashed name,
 * `<kind>-<first 8 hex digits of its SHA-256>.onnx` (for example
 * "fundus-1a2b3c4d.onnx"), and writes that name into the manifest `file`
 * field. A hashed URL never changes content, so public/.htaccess serves it with a
 * one-year immutable cache, while manifest.json is always revalidated and any
 * other (unhashed) name, such as the demo stub "gate.onnx", gets a short
 * must-revalidate cache.
 *
 * Static hosts and CDNs ignore query strings when caching, so a `?v=` suffix
 * cannot be relied on to replace an updated file. It is kept only for
 * unhashed names, where it still makes the browser fetch a new URL when the
 * manifest version changes. Hashed names get no suffix: an unchanged model
 * keeps the same URL across deploys and stays in the browser cache.
 *
 * Pure module (no DOM), shared by the inference worker and the tests.
 *
 * By Dr. Saad Islam
 */

/** `<name>-<8 lowercase hex digits>.onnx`, as written by training/make_manifest.py. */
export const HASHED_MODEL_FILE = /^[A-Za-z0-9_.-]+-[0-9a-f]{8}\.onnx$/

/** A plain file name inside /models/: no folders, no URL syntax. */
const SAFE_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/

/** True for a content-hashed model file name (immutable URL). */
export function isContentHashedModelFile(file: string): boolean {
  return HASHED_MODEL_FILE.test(file)
}

/** True when `file` is a plain file name that can be put under /models/. */
export function isSafeModelFileName(file: string): boolean {
  return SAFE_FILE_NAME.test(file) && !file.includes('..')
}

/**
 * URL of a model file named by the manifest `file` field, under `baseUrl`
 * (Vite's BASE_URL, ending in "/"). Throws for names that are not plain
 * file names.
 */
export function modelFileUrl(baseUrl: string, file: string, version: string): string {
  if (!isSafeModelFileName(file)) throw new Error(`Invalid model file name in the manifest: "${file}"`)
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  const url = `${base}models/${file}`
  return isContentHashedModelFile(file) ? url : `${url}?v=${encodeURIComponent(version)}`
}
