/**
 * Plain-language text for failures to download what the analyzer needs:
 * - the model manifest (the list of AI models): people see a short
 *   explanation and a Try again button; the raw browser or validation
 *   message is kept for a collapsed "Technical details" section and the
 *   console;
 * - the AI engine (the inference worker and the WebAssembly runtime), the
 *   models and the sample images, when the device is offline or the
 *   connection fails (`downloadFailureKind`).
 *
 * The messages say that nothing was uploaded and that images stay on the
 * device, and ask people to connect and try again. They never ask an offline
 * reader to reload the page: a reload clears the results kept in memory, and
 * offline it cannot load the site anyway.
 *
 * One exception, only while online: when the site was deployed again since
 * the page was opened (`siteWasUpdated`), the files of the page's version
 * are gone and Try again cannot help, so the message (SITE_UPDATED_TEXT)
 * asks to save or print any results and reload.
 *
 * By Dr. Saad Islam
 */
import { AnalysisCancelledError, EngineCrashError, EngineLoadError } from '../../lib/inference.ts'
import { DOWNLOAD_CONNECTION_FAILED } from '../../lib/runtime.ts'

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
  offline:
    'You appear to be offline, so the list of AI models could not be loaded. Nothing was uploaded: your images stay on your device. Connect to the internet, then select Try again.',
  network:
    'The connection failed while loading the list of AI models. Nothing was uploaded: your images stay on your device. Check your internet connection, then select Try again. If it keeps happening, the site may be updating: try again in a few minutes.',
  server: 'The site could not send the model information just now. Select Try again, or try again in a few minutes.',
  invalid:
    'The model information sent by the site could not be read. This is a problem on our side, not with your device. Try again in a few minutes.',
}

/** Technical detail for the collapsed section (never the main message). */
export function manifestErrorDetail(error: unknown): string {
  if (error instanceof Error) return error.message || error.name
  return String(error)
}

// ---------------------------------------------------------------------------
// Downloads of the AI engine, the models and the sample images
// ---------------------------------------------------------------------------

/** Why a download failed: the browser reports no connection, or the connection failed on the way. */
export type DownloadFailureKind = 'offline' | 'network'

/**
 * Messages of failed downloads, as browsers word them: fetch() ("Failed to
 * fetch" in Chromium, "NetworkError when attempting to fetch resource." in
 * Firefox, "Load failed" in Safari), an interrupted response body ("network
 * error"), a module script that could not be downloaded ("Failed to fetch
 * dynamically imported module", "error loading dynamically imported module",
 * "Importing a module script failed."), Chromium net errors, and the worker's
 * own DOWNLOAD_CONNECTION_FAILED message.
 */
const NETWORK_MESSAGE =
  /Failed to fetch|NetworkError when attempting to fetch|\bnetwork error\b|\bLoad failed\b|network connection was lost|dynamically imported module|Importing a module script failed|net::ERR_|ERR_INTERNET_DISCONNECTED/i

/** True unless the browser reports that the device is offline (unknown counts as online). */
export function browserOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false
}

function errorText(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`
  return String(error)
}

/**
 * Whether `error` is a download that failed because the device is offline or
 * the connection failed, and which of the two (null: some other failure).
 *
 * Errors that have nothing to do with the connection are never classified as
 * one: a stop on purpose (AnalysisCancelledError) and a genuine crash of the
 * analysis engine (EngineCrashError). Any other failure while the browser
 * reports that it is offline counts as 'offline': it is almost always the
 * cause, and the advice (connect, then try again) is right either way.
 */
export function downloadFailureKind(error: unknown, online: boolean = browserOnline()): DownloadFailureKind | null {
  if (error instanceof AnalysisCancelledError || error instanceof EngineCrashError) return null
  const text = errorText(error)
  const network =
    error instanceof EngineLoadError ||
    (error instanceof Error && error.name === 'EngineLoadError') ||
    text.includes(DOWNLOAD_CONNECTION_FAILED) ||
    NETWORK_MESSAGE.test(text)
  if (!online) return 'offline'
  return network ? 'network' : null
}

/** Message for an analysis that could not download the AI engine or a model. */
export const DOWNLOAD_FAILURE_TEXT: Record<DownloadFailureKind, string> = {
  offline:
    'You appear to be offline, so the AI engine and models needed for this analysis could not be downloaded. Nothing was uploaded: your images stay on your device. Connect to the internet, then select Try again.',
  network:
    'The connection failed while downloading the AI engine and models needed for this analysis. Nothing was uploaded: your images stay on your device. Check your internet connection, then select Try again.',
}

/** Message for a sample image that could not be downloaded (shown in the list of files not added). */
export const SAMPLE_DOWNLOAD_FAILURE_TEXT: Record<DownloadFailureKind, string> = {
  offline:
    'You appear to be offline, so this sample image could not be downloaded. Nothing was uploaded: your images stay on your device. Connect to the internet, then select the sample again.',
  network:
    'The connection failed while downloading this sample image. Nothing was uploaded: your images stay on your device. Check your internet connection, then select the sample again.',
}

/** Message for a sample image the site answered with an HTTP error (not a connection problem). */
export function sampleServerErrorText(status: number): string {
  return `This sample image could not be downloaded from the site (HTTP ${status}). Select it again in a few minutes.`
}

/** Message after the reader cancelled the first download of the AI engine and models. */
export const DOWNLOAD_CANCELLED_TEXT =
  'Download cancelled before the AI engine and models finished downloading. Nothing was uploaded: your images stay on your device. Select Try again to start the download again.'

// ---------------------------------------------------------------------------
// A new version of the site was deployed while this page was open
// ---------------------------------------------------------------------------

/**
 * Shown when the site was deployed again since this page was opened: the
 * engine and model files of this page's version (content-hashed names) are
 * gone, so Try again cannot help, only a reload. Only said while the browser
 * is online and the site's current page no longer loads this page's script
 * (`siteWasUpdated`), never for an offline reader.
 */
export const SITE_UPDATED_TEXT =
  'OpthaAI was updated since this page was opened, so the files this analysis needs have changed. Nothing was uploaded: your images stay on your device. Save or print any results you want to keep (a reload clears them), then reload the page and add the image again.'

/** Start of missingFileText. */
const MISSING_FILE_START = 'The AI model could not be found on the site'

/**
 * Message for a model file the site answered with "not found" (HTTP 404 or
 * 410) when it could not tell whether the site was updated: with
 * content-hashed file names this is almost always a page opened before an
 * update, so it asks to save or print results and reload (Try again stays,
 * in case it was a passing fault).
 */
export function missingFileText(status: string | number | undefined): string {
  return `${MISSING_FILE_START}${status ? ` (HTTP ${status})` : ''}. The site may have been updated since this page was opened: save or print any results you want to keep (a reload clears them), then reload the page.`
}

/**
 * True for the messages that ask the reader to reload the page: the site was
 * updated (SITE_UPDATED_TEXT, only a reload helps) or a model file was not
 * found (missingFileText). The card then offers a Reload page button, next
 * to Try again when trying again may still help.
 */
export function needsReload(message: string | null | undefined): boolean {
  return message === SITE_UPDATED_TEXT || (!!message && message.startsWith(MISSING_FILE_START))
}

/** A download the site answered with "not found" (HTTP 404 or 410): with content-hashed file names, usually an older page version. */
export function isMissingFileError(error: unknown): boolean {
  return /\(HTTP (404|410)\)/.test(errorText(error))
}

/**
 * Whether a failed analysis may come from a site update: the engine script
 * could not be started, a download failed on the way, or a file was not
 * found. Worth asking `siteWasUpdated` (only while online).
 */
export function mayBeSiteUpdate(error: unknown, online: boolean = browserOnline()): boolean {
  if (!online) return false
  return isMissingFileError(error) || downloadFailureKind(error, online) === 'network'
}

/**
 * Whether the site was deployed again since this page was loaded: the site's
 * current start page (fetched without the cache) no longer loads this page's
 * entry script, whose file name carries a content hash. False when it cannot
 * tell: no entry script (dev server, tests), offline, or any fetch error.
 */
export async function siteWasUpdated(
  fetchImpl: typeof fetch = (...args) => fetch(...args),
  doc: Pick<Document, 'querySelector'> | undefined = typeof document === 'undefined' ? undefined : document,
  base: string = import.meta.env.BASE_URL || '/',
): Promise<boolean> {
  const entry = doc?.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute('src')
  if (!entry) return false
  try {
    const res = await fetchImpl(base, { cache: 'no-store' })
    if (!res.ok) return false
    const html = await res.text()
    return /<script\b/i.test(html) && !html.includes(entry)
  } catch {
    return false
  }
}
