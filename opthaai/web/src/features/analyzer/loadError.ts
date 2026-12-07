/**
 * Plain-language text for a failure to load the model manifest (the list of
 * AI models the analyzer downloads). People see a short explanation and a
 * Try again button; the raw browser or validation message is kept for a
 * collapsed "Technical details" section and the console.
 *
 * By Dr. Saad Islam
 */

export type ManifestErrorKind = 'offline' | 'server' | 'invalid' | 'network'

/** Prefix of the validation errors thrown by `validateManifest` (lib/manifest.ts). */
const INVALID_PREFIX = 'Invalid model manifest'

/** HTTP status in the error `loadManifest` throws for a non-OK response (lib/manifest.ts). */
const HTTP_STATUS = /\(HTTP \d{3}\)/

/**
 * Why the manifest could not be loaded: the device is offline, the server
 * answered with an HTTP error, the server sent something that is not a valid
 * manifest (validation or JSON parse error), or the request failed on the
 * way (network).
 */
export function manifestErrorKind(error: unknown, online = true): ManifestErrorKind {
  if (!online) return 'offline'
  if (error instanceof SyntaxError) return 'invalid'
  if (!(error instanceof Error)) return 'network'
  if (error.message.startsWith(INVALID_PREFIX)) return 'invalid'
  if (HTTP_STATUS.test(error.message)) return 'server'
  return 'network'
}

export const MANIFEST_ERROR_TITLE = 'The AI models could not be loaded'

export const MANIFEST_ERROR_TEXT: Record<ManifestErrorKind, string> = {
  offline: 'Your device seems to be offline. Connect to the internet, then select Try again.',
  network:
    'Check your internet connection, then select Try again. If it keeps happening, the site may be updating: try again in a few minutes.',
  server: 'The site could not send the model information just now. Select Try again, or try again in a few minutes.',
  invalid:
    'The model information sent by the site could not be read. This is a problem on our side, not with your device. Try again in a few minutes.',
}

/** Technical detail for the collapsed section (never the main message). */
export function manifestErrorDetail(error: unknown): string {
  if (error instanceof Error) return error.message || error.name
  return String(error)
}
