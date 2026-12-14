/**
 * Analyzer store: the list of images, their analysis state and model download
 * progress. Lives in memory at module level (outside React) so results survive
 * navigation inside the site (for example opening the conditions guide and
 * coming back), and so the Home page can hand images to the analyzer.
 * Nothing is persisted: closing or reloading the tab forgets everything.
 *
 * Images are processed one at a time: the file is handed to the inference
 * worker, which decodes it and reads its pixels off the main thread (see
 * InferenceClient.decode), then runs the gate (image type check) and the
 * fundus or OCT model. The page keeps only an object URL for the preview and
 * the image sizes. When the gate is unsure and the user has not chosen a
 * modality, the item waits in "needs-modality" until the user picks one or
 * removes it.
 *
 * By Dr. Saad Islam
 */
import { useSyncExternalStore } from 'react'
import { DECODE_MESSAGES } from '../../lib/decode.ts'
import {
  AnalysisCancelledError,
  ENGINE_CRASH_MESSAGE,
  EngineCrashError,
  getInferenceClient,
  ImageDecodeError,
  type ImageHandle,
  type InferenceClient,
} from '../../lib/inference.ts'
import type { ModelResult } from '../../lib/inference-protocol.ts'
import { loadManifest, publicUrl, type SampleSpec } from '../../lib/manifest.ts'
import { BAND_LABEL } from '../../lib/math.ts'
import { summarizeResult } from '../../lib/results.ts'
import { isEngineStartError, isUnsupportedEngineError } from '../../lib/support.ts'
import { checkFile, MAX_ITEMS, type FileCheck } from './files.ts'
import {
  browserOnline,
  DOWNLOAD_CANCELLED_TEXT,
  DOWNLOAD_FAILURE_TEXT,
  downloadFailureKind,
  isMissingFileError,
  mayBeSiteUpdate,
  missingFileText,
  SAMPLE_DOWNLOAD_FAILURE_TEXT,
  sampleServerErrorText,
  SITE_UPDATED_TEXT,
  siteWasUpdated,
} from './loadError.ts'
import {
  BUSY_STATUSES,
  INITIAL_STATE,
  MODEL_LABEL,
  newId,
  resolveModality,
  type AnalyzerItem,
  type AnalyzerState,
  type DownloadState,
  type ItemSource,
  type ModalityChoice,
  type RejectedFile,
} from './model.ts'

export interface FriendlyError {
  message: string
  /** False when trying again cannot help. */
  retryable: boolean
  /** The worker's AI engine is in a failed state and must be replaced. */
  resetEngine: boolean
}

export const UNSUPPORTED_BROWSER_MESSAGE =
  'This browser cannot run the on-device AI (it needs WebAssembly with SIMD). Please try a current version of Chrome, Edge, Firefox or Safari. On iPhone and iPad, Lockdown Mode turns this feature off.'

/**
 * Messages for files the browser could not decode. Nothing about the file
 * changes when the user tries again, so these are never retryable (except
 * running out of memory, where closing other tabs can help).
 * `file` is the header check of the file (files.ts `checkFile`), used to tell
 * a damaged image from one whose type this browser cannot open.
 */
function friendlyDecodeError(e: ImageDecodeError, file?: FileCheck): FriendlyError {
  const final = (message: string): FriendlyError => ({ message, retryable: false, resetEngine: false })
  switch (e.reason) {
    case 'unreadable':
      // The header is not a supported image (a TIFF renamed to .jpg, a HEIC
      // sample, a file that can no longer be read): explain that instead.
      if (file && !file.ok) return final(file.message)
      // Formats that older browsers cannot open: the file may be fine.
      if (file?.ok && (file.format === 'avif' || file.format === 'webp')) {
        const name = file.format.toUpperCase()
        return final(
          `This ${name} image could not be opened. This browser may not support ${name} images, or the file may be damaged. Please convert it to JPG or PNG and add it again.`,
        )
      }
      return final(DECODE_MESSAGES.unreadable)
    case 'out-of-memory':
      return { message: e.message, retryable: true, resetEngine: false }
    case 'unsupported-format':
    case 'too-large':
    case 'no-pixel-access':
    default:
      return final(e.message || DECODE_MESSAGES.unreadable)
  }
}

/**
 * Turns any error into a short message for the user (no raw engine text).
 * `file`: header check of the image, used for decode errors (see friendlyDecodeError).
 * `online`: whether the browser reports a connection (navigator.onLine by default).
 *
 * A download that failed because the device is offline or the connection
 * failed (the inference worker script, the WebAssembly runtime or a model)
 * says so, says that nothing was uploaded, and asks to connect and select Try
 * again: never to reload, which would clear the results in memory.
 */
export function friendlyError(e: unknown, file?: FileCheck, online: boolean = browserOnline()): FriendlyError {
  if (e instanceof ImageDecodeError) return friendlyDecodeError(e, file)
  if (e instanceof AnalysisCancelledError) return { message: DOWNLOAD_CANCELLED_TEXT, retryable: true, resetEngine: false }
  const msg = e instanceof Error ? e.message : String(e)
  if (isUnsupportedEngineError(msg)) {
    return { message: UNSUPPORTED_BROWSER_MESSAGE, retryable: false, resetEngine: true }
  }
  if (/out of memory|memory access out of bounds|allocation/i.test(msg)) {
    return {
      message: 'Your device ran out of memory while analyzing this image. Close other tabs or try a smaller image.',
      retryable: true,
      resetEngine: true,
    }
  }
  if (e instanceof EngineCrashError) {
    // The worker is gone (InferenceClient replaces it on the next request).
    return { message: ENGINE_CRASH_MESSAGE, retryable: true, resetEngine: true }
  }
  const download = downloadFailureKind(e, online)
  if (download) {
    // onnxruntime keeps a failed backend start (its WebAssembly glue could not
    // be downloaded) inside the worker: replace the worker in that case.
    return { message: DOWNLOAD_FAILURE_TEXT[download], retryable: true, resetEngine: isEngineStartError(msg) }
  }
  if (isEngineStartError(msg)) {
    return {
      message: 'The AI engine could not be started. Check your internet connection and try again.',
      retryable: true,
      resetEngine: true,
    }
  }
  if (isMissingFileError(e)) {
    // Not found: with content-hashed file names this is almost always a page
    // opened before the site was updated, not the reader's connection.
    // The card offers Reload page (needsReload) next to Try again.
    return { message: missingFileText(msg.match(/HTTP (\d{3})/)?.[1]), retryable: true, resetEngine: false }
  }
  if (/fetch|network|Failed to load|HTTP/i.test(msg)) {
    const status = msg.match(/HTTP (\d{3})/)?.[1]
    return {
      message: `The AI model could not be downloaded${status ? ` (HTTP ${status})` : ''}. Check your internet connection and try again.`,
      retryable: true,
      resetEngine: false,
    }
  }
  return { message: msg || 'Something went wrong while analyzing this image.', retryable: true, resetEngine: false }
}

/**
 * What the screen reader hears when a result is ready: the same message as
 * the top of the card (advice.ts `resultAnnouncement`, with the next step of
 * `nextStepFor`). advice.ts (and the conditions guide it reads) is loaded on
 * demand, so it stays out of the main bundle that holds this store (App.tsx,
 * Home); the Analyze page has already loaded it. If it cannot be loaded, the
 * overall band and a pointer to the next step on the card.
 */
async function announcementFor(name: string, result: ModelResult): Promise<string> {
  const summary = summarizeResult(result)
  try {
    const { nextStepFor, resultAnnouncement } = await import('./advice.ts')
    return resultAnnouncement(name, summary, nextStepFor(result.kind, summary, result.grade))
  } catch {
    return `Analysis complete for "${name}": overall result ${BAND_LABEL[summary.overallBand]}. The next step is on the result card.`
  }
}

export class AnalyzerStore {
  private state: AnalyzerState = INITIAL_STATE
  private listeners = new Set<() => void>()
  private queue: string[] = []
  private running = false
  private progressOff: (() => void) | null = null
  private announceSeq = 0
  private scrollSeq = 0
  /** Bumped by cancelDownloads: a running analysis started before it stops at its next step. */
  private cancelSeq = 0
  private readonly clientFactory: () => InferenceClient

  constructor(clientFactory: () => InferenceClient = getInferenceClient) {
    this.clientFactory = clientFactory
  }

  // -------------------------------------------------------------------------
  // External store plumbing
  // -------------------------------------------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): AnalyzerState => this.state

  private setState(patch: Partial<AnalyzerState>): void {
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) l()
  }

  private find(id: string): AnalyzerItem | undefined {
    return this.state.items.find((i) => i.id === id)
  }

  private patchItem(id: string, patch: Partial<AnalyzerItem>): void {
    if (!this.find(id)) return
    this.setState({ items: this.state.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) })
  }

  private announce(text: string): void {
    this.announceSeq += 1
    this.setState({ announcement: { text, seq: this.announceSeq } })
  }

  // -------------------------------------------------------------------------
  // Adding and removing images
  // -------------------------------------------------------------------------

  /**
   * Validates and adds files. Unsupported files are listed in `rejected` with
   * a friendly explanation. Returns the number of images added.
   */
  async addFiles(files: ArrayLike<File> | File[], source: ItemSource): Promise<number> {
    const at = performance.now()
    const list = Array.from(files)
    if (list.length === 0) return 0
    const rejected: RejectedFile[] = []
    const accepted: AnalyzerItem[] = []
    const room = MAX_ITEMS - this.state.items.length
    for (const file of list) {
      const name = file.name || (source === 'paste' ? 'Pasted image' : 'Image')
      if (accepted.length >= room) {
        rejected.push({
          id: newId('rej'),
          name,
          message: `You can analyze up to ${MAX_ITEMS} images at a time. Remove some results or use "Clear all" first.`,
        })
        continue
      }
      const check = await checkFile(file, name)
      if (!check.ok) {
        rejected.push({ id: newId('rej'), name, message: check.message })
        continue
      }
      accepted.push(this.makeItem(file, name, source, null))
    }
    this.commitAdded(accepted, rejected, at)
    return accepted.length
  }

  /** Adds one of the manifest sample images. */
  async addSample(sample: SampleSpec): Promise<boolean> {
    const at = performance.now()
    const name = sample.file.split('/').pop() || sample.file
    if (this.state.items.length >= MAX_ITEMS) {
      this.commitAdded([], [{ id: newId('rej'), name, message: `You can analyze up to ${MAX_ITEMS} images at a time.` }])
      return false
    }
    const reject = (message: string): false => {
      this.commitAdded([], [{ id: newId('rej'), name, message }])
      return false
    }
    let blob: Blob
    try {
      const res = await fetch(publicUrl(sample.file))
      if (!res.ok) return reject(sampleServerErrorText(res.status))
      blob = await res.blob()
    } catch (e) {
      // fetch() and reading the body fail only on the way (offline, dropped connection).
      console.warn('OpthaAI: a sample image could not be downloaded.', e)
      return reject(SAMPLE_DOWNLOAD_FAILURE_TEXT[downloadFailureKind(e) ?? 'network'])
    }
    const file = new File([blob], name, { type: blob.type || 'image/jpeg' })
    this.commitAdded([this.makeItem(file, name, 'sample', sample)], [], at)
    return true
  }

  private makeItem(file: Blob, name: string, source: ItemSource, sample: SampleSpec | null): AnalyzerItem {
    return {
      id: newId(),
      file,
      name,
      size: file.size,
      source,
      sample,
      hint: sample?.modality ?? null,
      previewUrl: URL.createObjectURL(file),
      status: 'queued',
      activeKind: null,
      dims: null,
      gate: null,
      choice: 'auto',
      result: null,
      resultSource: null,
      error: null,
      retryable: true,
      addedAt: Date.now(),
      completedAt: null,
    }
  }

  /** `at`: when the reader asked for the images (`performance.now()`), so a scroll they make after it wins. */
  private commitAdded(accepted: AnalyzerItem[], rejected: RejectedFile[], at = performance.now()): void {
    const patch: Partial<AnalyzerState> = { rejected }
    if (accepted.length > 0) {
      patch.items = [...this.state.items, ...accepted]
      this.scrollSeq += 1
      patch.scrollRequest = { id: accepted[0].id, seq: this.scrollSeq, at }
    }
    this.setState(patch)
    if (accepted.length > 0) {
      const what = accepted.length === 1 ? `Image "${accepted[0].name}" added` : `${accepted.length} images added`
      const extra = rejected.length > 0 ? `. ${rejected.length} file${rejected.length === 1 ? ' was' : 's were'} not added.` : '. Analysis is starting.'
      this.announce(what + extra)
      for (const it of accepted) this.queue.push(it.id)
      void this.pump()
    } else if (rejected.length > 0) {
      this.announce(`${rejected.length === 1 ? 'The file was' : `${rejected.length} files were`} not added: ${rejected[0].message}`)
    }
  }

  /** Removes one image and frees its preview. */
  remove(id: string): void {
    const item = this.find(id)
    if (!item) return
    URL.revokeObjectURL(item.previewUrl)
    this.queue = this.queue.filter((q) => q !== id)
    this.setState({ items: this.state.items.filter((i) => i.id !== id) })
    this.announce(`Removed "${item.name}".`)
  }

  /** Removes every image and result. */
  clear(): void {
    for (const it of this.state.items) URL.revokeObjectURL(it.previewUrl)
    this.queue = []
    this.setState({ items: [], rejected: [], scrollRequest: null })
    this.announce('All images and results were cleared.')
  }

  dismissRejected(): void {
    this.setState({ rejected: [] })
  }

  // -------------------------------------------------------------------------
  // Modality choice and retries
  // -------------------------------------------------------------------------

  /** Sets the image type (Auto / Fundus photo / OCT scan) and re-analyzes if needed. */
  setChoice(id: string, choice: ModalityChoice): void {
    const item = this.find(id)
    if (!item) return
    if (item.choice === choice && item.status !== 'needs-modality' && item.status !== 'error') return
    this.patchItem(id, { choice })
    // Busy items pick the new choice up when they reach the model step.
    if (BUSY_STATUSES.has(item.status)) return
    const updated = this.find(id)
    if (!updated) return
    const resolved = resolveModality(updated)
    if (!resolved) {
      this.patchItem(id, { status: 'needs-modality', result: null, resultSource: null, error: null })
      this.announce(`"${item.name}": please choose the image type.`)
      return
    }
    if (updated.status === 'done' && updated.result?.kind === resolved.kind) {
      this.patchItem(id, { resultSource: resolved.source })
      return
    }
    // The reader answered the image type prompt: bring the card into view as for a new image (Analyze.tsx).
    // On a phone the prompt's buttons sit well below the card top and the prompt shrinks to a progress line, so
    // the reader would be left below the card, at the drop zone under the results, while the result renders.
    if (item.status === 'needs-modality') {
      this.scrollSeq += 1
      this.setState({ scrollRequest: { id, seq: this.scrollSeq, at: performance.now() } })
    }
    this.enqueue(id)
  }

  /** Runs an item again (after an error). */
  retry(id: string): void {
    if (!this.find(id)) return
    this.enqueue(id)
  }

  private enqueue(id: string): void {
    this.patchItem(id, { status: 'queued', result: null, resultSource: null, error: null, retryable: true, completedAt: null })
    if (!this.queue.includes(id)) this.queue.push(id)
    void this.pump()
  }

  /**
   * Cancels the download of the AI engine and models (the first analysis
   * downloads tens of megabytes, which can take minutes on a slow
   * connection). The
   * inference worker is stopped, which aborts its downloads; the image being
   * analyzed and the images waiting show "Download cancelled" with Try again.
   * Results already shown are kept.
   */
  cancelDownloads(): void {
    this.cancelSeq += 1
    this.queue = []
    this.clientFactory().terminate()
    const items = this.state.items.map((i) =>
      BUSY_STATUSES.has(i.status)
        ? { ...i, status: 'error' as const, activeKind: null, error: DOWNLOAD_CANCELLED_TEXT, retryable: true }
        : i,
    )
    this.setState({ items, downloads: {} })
    this.announce('Download cancelled. Nothing was uploaded. Select Try again on an image to start the download again.')
  }

  // -------------------------------------------------------------------------
  // Processing
  // -------------------------------------------------------------------------

  private hookProgress(client: InferenceClient): void {
    if (this.progressOff) return
    this.progressOff = client.onProgress((e) => {
      const prev = this.state.downloads[e.model]
      let next: DownloadState | null = null
      if (e.stage === 'download') {
        next = { model: e.model, stage: 'download', loaded: e.loaded ?? prev?.loaded ?? 0, total: e.total ?? prev?.total ?? 0 }
      } else if (e.stage === 'compile') {
        next = { model: e.model, stage: 'compile', loaded: prev?.loaded ?? 0, total: prev?.total ?? 0 }
      } else if (e.stage === 'ready' && prev && prev.stage !== 'ready') {
        next = { ...prev, stage: 'ready', loaded: Math.max(prev.loaded, prev.total) }
      }
      if (!next) return
      if (next.stage === 'download' && (!prev || prev.stage === 'ready')) {
        this.announce(`Downloading the AI models. This happens only the first time.`)
      }
      this.setState({ downloads: { ...this.state.downloads, [e.model]: next } })
    })
  }

  private async pump(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      while (this.queue.length > 0) {
        const id = this.queue.shift() as string
        const item = this.find(id)
        if (!item || item.status !== 'queued') continue
        await this.process(id)
      }
    } finally {
      this.running = false
    }
  }

  private async process(id: string): Promise<void> {
    const start = this.find(id)
    if (!start) return
    const client = this.clientFactory()
    this.hookProgress(client)
    let handle: ImageHandle | null = null
    const seq = this.cancelSeq
    /** Stops here when the reader cancelled the download meanwhile. */
    const checkCancelled = () => {
      if (this.cancelSeq !== seq) throw new AnalysisCancelledError()
    }
    try {
      this.patchItem(id, { status: 'decoding', error: null })
      const manifest = await loadManifest()
      checkCancelled()
      const info = await client.init(manifest)
      if (!this.state.engine) {
        this.setState({ engine: { threads: info.threads, crossOriginIsolated: info.crossOriginIsolated } })
      }
      // Decoded in the worker; the pixels stay there (released in finally).
      const img = await client.decode(start.file)
      handle = img
      checkCancelled()
      if (!this.find(id)) return
      this.patchItem(id, {
        dims: {
          width: img.width,
          height: img.height,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          downscaled: img.downscaled,
          transparencyLost: img.transparencyLost,
        },
      })

      let item = this.find(id)
      if (!item) return
      if (!item.gate) {
        this.patchItem(id, { status: 'gating' })
        const gate = await client.runGate(handle)
        checkCancelled()
        if (!this.find(id)) return
        this.patchItem(id, { gate })
      }

      item = this.find(id)
      if (!item) return
      const resolved = resolveModality(item)
      if (!resolved) {
        this.patchItem(id, { status: 'needs-modality' })
        this.announce(
          `"${item.name}" does not look like a retinal photo or OCT scan to the image type check. Please choose the image type or remove the image.`,
        )
        return
      }

      this.patchItem(id, { status: 'analyzing', activeKind: resolved.kind })
      const result = await client.runModel(resolved.kind, handle)
      checkCancelled()
      item = this.find(id)
      if (!item) return
      // The user may have changed the image type while the model was running.
      const now = resolveModality(item)
      if (!now || now.kind !== resolved.kind) {
        if (now) {
          this.patchItem(id, { status: 'queued', activeKind: null })
          this.queue.push(id)
        } else {
          this.patchItem(id, { status: 'needs-modality', activeKind: null })
        }
        return
      }
      this.patchItem(id, {
        status: 'done',
        activeKind: null,
        result,
        resultSource: now.source,
        completedAt: Date.now(),
      })
      // The same message as the top of the card (ResultSummary): a borderline finding that needs attention is named with its next step.
      const text = await announcementFor(item.name, result)
      if (this.find(id)) this.announce(text)
    } catch (e) {
      if (e instanceof AnalysisCancelledError) {
        // cancelDownloads already stopped the worker, updated the items and announced it.
        handle = null
        if (this.find(id)) {
          this.patchItem(id, { status: 'error', activeKind: null, error: DOWNLOAD_CANCELLED_TEXT, retryable: true })
        }
        return
      }
      // For a file the browser could not decode, look at its header to say why.
      const check =
        e instanceof ImageDecodeError && e.reason === 'unreadable'
          ? await checkFile(start.file, start.name).catch(() => undefined)
          : undefined
      let err = friendlyError(e, check)
      // Online, and the engine or a model could not be downloaded or was not
      // found: if the site was deployed again since this page was opened, the
      // files of this page's version are gone and only a reload helps.
      if (mayBeSiteUpdate(e) && (await siteWasUpdated())) {
        err = { message: SITE_UPDATED_TEXT, retryable: false, resetEngine: true }
      }
      if (err.resetEngine) {
        // onnxruntime keeps a failed backend start (for example a dropped
        // runtime download) inside the worker, so every later run would fail
        // the same way. Start over with a fresh worker on the next request.
        handle = null // the worker that holds it is about to go away
        client.terminate()
        this.setState({ downloads: {} })
      } else {
        // A failed download must not leave a stuck progress bar behind.
        const downloads = { ...this.state.downloads }
        let changed = false
        for (const k of Object.keys(downloads) as Array<keyof typeof downloads>) {
          if (downloads[k]?.stage !== 'ready') {
            delete downloads[k]
            changed = true
          }
        }
        if (changed) this.setState({ downloads })
      }
      const item = this.find(id)
      if (!item) return
      this.patchItem(id, { status: 'error', activeKind: null, error: err.message, retryable: err.retryable })
      this.announce(`Could not analyze "${item.name}": ${err.message}`)
    } finally {
      if (handle) client.releaseImage(handle)
    }
  }
}

/** The app-wide analyzer store (memory only). */
export const analyzerStore = new AnalyzerStore()

/** Subscribes a component to a slice of the analyzer state. The selector must return stable references. */
export function useAnalyzer<T>(selector: (s: AnalyzerState) => T): T {
  return useSyncExternalStore(
    analyzerStore.subscribe,
    () => selector(analyzerStore.getSnapshot()),
    () => selector(INITIAL_STATE),
  )
}

/** Human label of a model for download messages. */
export function modelLabel(kind: keyof typeof MODEL_LABEL): string {
  return MODEL_LABEL[kind]
}
