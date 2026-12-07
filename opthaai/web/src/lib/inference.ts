/**
 * Typed promise API around the inference Web Worker.
 *
 * Usage:
 *   const client = getInferenceClient()
 *   await client.init(manifest)
 *   const off = client.onProgress((e) => ...)
 *   const handle = await client.decode(file)          // decoded in the worker, pixels stay there
 *   const gate = await client.runGate(handle)
 *   const res = await client.runModel(gate.suggested ?? 'fundus', handle)
 *   client.releaseImage(handle)
 *
 * `decode` sends the File itself (a Blob is passed by reference, not copied)
 * and the worker decodes it and reads its pixels, so a large photo never
 * blocks the page. Browsers whose workers cannot read pixels (no 2D
 * OffscreenCanvas) fall back to decoding on the page plus `putImage`.
 * runGate/runModel also accept a raw RGBAImage (copied to the worker).
 * All computation happens on the device.
 *
 * By Dr. Saad Islam
 */
import type { AnyModelKind, Manifest, ModelKind } from './manifest.ts'
import { decodeImage, ImageDecodeError } from './decode.ts'
import type {
  DecodedImageInfo,
  GateResult,
  InitInfo,
  ModelResult,
  ProgressEvent,
  WorkerRequest,
  WorkerResponse,
  WorkerResultMap,
} from './inference-protocol.ts'
import type { RGBAImage } from './preprocess.ts'

export type * from './inference-protocol.ts'
export { decodeImage, ImageDecodeError, ACCEPTED_IMAGE_TYPES, MAX_DECODE_PIXELS } from './decode.ts'

/** Reference to an image stored in the worker by `putImage` or `decode`. */
export interface ImageHandle {
  id: string
  width: number
  height: number
}

/** Image decoded by `decode`: the handle plus the sizes the UI shows. */
export type DecodedImageHandle = ImageHandle & Omit<DecodedImageInfo, 'imageId'>

export type ProgressListener = (event: ProgressEvent, requestId?: number) => void

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
type RequestBody = DistributiveOmit<WorkerRequest, 'id'>

interface Pending {
  resolve: (v: unknown) => void
  reject: (e: Error) => void
}

function isHandle(x: RGBAImage | ImageHandle): x is ImageHandle {
  return typeof (x as ImageHandle).id === 'string' && !('data' in x)
}

/** Shown when the analysis engine (the inference worker) stops unexpectedly after it started. */
export const ENGINE_CRASH_MESSAGE = 'The analysis engine crashed. Please reload the page and try again.'

/**
 * The analysis engine (the inference worker script) could not be loaded:
 * usually the device is offline or the connection failed, since the worker
 * is a separate file that the browser downloads on the first analysis.
 */
export class EngineLoadError extends Error {
  constructor(message = 'The analysis engine could not be loaded') {
    super(message)
    this.name = 'EngineLoadError'
  }
}

/** The analysis engine stopped unexpectedly after it had started (a genuine crash). */
export class EngineCrashError extends Error {
  constructor(message = ENGINE_CRASH_MESSAGE) {
    super(message)
    this.name = 'EngineCrashError'
  }
}

/** Pending requests rejected because the engine was stopped on purpose (`terminate`). */
export class AnalysisCancelledError extends Error {
  constructor(message = 'Analysis cancelled') {
    super(message)
    this.name = 'AnalysisCancelledError'
  }
}

let imageCounter = 0

function newImageId(): string {
  return `img-${Date.now().toString(36)}-${++imageCounter}`
}

export class InferenceClient {
  private worker: Worker | null = null
  private nextId = 1
  private pending = new Map<number, Pending>()
  private listeners = new Set<ProgressListener>()
  private initPromise: Promise<InitInfo> | null = null
  private initVersion: string | null = null
  /** Whether the worker can decode images (null: not known yet, try it). */
  private workerDecode: boolean | null = null
  private readonly factory: () => Worker
  private readonly decodeOnPage: (file: Blob) => ReturnType<typeof decodeImage>

  /**
   * @param factory creates the worker (tests pass a fake).
   * @param decodeOnPage page-side decoder for the fallback (tests pass a fake).
   */
  constructor(factory?: () => Worker, decodeOnPage: (file: Blob) => ReturnType<typeof decodeImage> = decodeImage) {
    this.factory =
      factory ??
      (() => new Worker(new URL('./inference.worker.ts', import.meta.url), { type: 'module', name: 'opthaai-inference' }))
    this.decodeOnPage = decodeOnPage
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker
    const w = this.factory()
    // A worker whose script could not be downloaded (offline, connection
    // failed) fires a bare error event before it ever answers; a worker that
    // fails after answering has crashed.
    let started = false
    w.onmessage = (e: MessageEvent<WorkerResponse>) => {
      started = true
      this.onMessage(e.data)
    }
    w.onerror = (e: ErrorEvent | Event) => {
      e.preventDefault()
      const message = 'message' in e && typeof e.message === 'string' ? e.message : ''
      if (w !== this.worker) return
      this.failAll(!started && !message ? new EngineLoadError() : new EngineCrashError(message || ENGINE_CRASH_MESSAGE))
    }
    w.onmessageerror = () => this.failAll(new Error('Could not exchange data with the analysis engine.'))
    this.worker = w
    return w
  }

  private onMessage(msg: WorkerResponse): void {
    if (msg.type === 'progress') {
      for (const l of this.listeners) l(msg.event, msg.id)
      return
    }
    const p = this.pending.get(msg.id)
    if (!p) return
    this.pending.delete(msg.id)
    if (msg.type === 'result') p.resolve(msg.result)
    else p.reject(msg.decodeFailure ? new ImageDecodeError(msg.message, msg.decodeFailure) : new Error(msg.message))
  }

  private failAll(err: Error): void {
    for (const p of this.pending.values()) p.reject(err)
    this.pending.clear()
    this.worker?.terminate()
    this.worker = null
    this.initPromise = null
    this.initVersion = null
  }

  private request<T extends keyof WorkerResultMap>(
    body: Extract<RequestBody, { type: T }>,
    transfer: Transferable[] = [],
  ): Promise<WorkerResultMap[T]> {
    const w = this.ensureWorker()
    const id = this.nextId++
    return new Promise<WorkerResultMap[T]>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
      w.postMessage({ ...body, id } as WorkerRequest, transfer)
    })
  }

  /** Subscribes to download / compile / inference progress. Returns an unsubscribe function. */
  onProgress(listener: ProgressListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Initialises the worker with the manifest (idempotent per manifest version). */
  init(manifest: Manifest): Promise<InitInfo> {
    if (this.initPromise && this.initVersion === manifest.version) return this.initPromise
    this.initVersion = manifest.version
    const p = this.request({ type: 'init', manifest, baseUrl: import.meta.env.BASE_URL || '/' })
    this.initPromise = p
    p.then(
      (info) => {
        this.workerDecode = info.workerDecode
      },
      () => {
        if (this.initPromise !== p) return
        this.initPromise = null
        this.initVersion = null
      },
    )
    return p
  }

  /** Downloads and compiles a model ahead of time (optional; runs do it lazily). */
  async preload(kind: AnyModelKind): Promise<void> {
    await this.request({ type: 'load', kind })
  }

  /**
   * Sends an image to the worker once so the gate and the disease model can
   * reuse it. By default the pixel buffer is transferred (the caller's
   * `image.data` becomes unusable); pass `{ transfer: false }` to copy instead.
   */
  async putImage(image: RGBAImage, options: { transfer?: boolean } = {}): Promise<ImageHandle> {
    const transfer = options.transfer ?? true
    const imageId = newImageId()
    const plain: RGBAImage = { data: image.data, width: image.width, height: image.height }
    const res = await this.request({ type: 'putImage', imageId, image: plain }, transfer ? [image.data.buffer as ArrayBuffer] : [])
    return { id: res.imageId, width: res.width, height: res.height }
  }

  /**
   * Decodes an image file and keeps its pixels in the worker for runGate /
   * runModel. The decode runs in the worker when it can read pixels;
   * otherwise (older browsers) on the page, followed by putImage. Rejects
   * with ImageDecodeError (with a `reason`) when the file cannot be decoded.
   */
  async decode(file: Blob): Promise<DecodedImageHandle> {
    if (this.workerDecode !== false) {
      try {
        const info = await this.request({ type: 'decodeImage', imageId: newImageId(), file })
        return { ...info, id: info.imageId }
      } catch (e) {
        if (!(e instanceof ImageDecodeError && e.reason === 'no-pixel-access')) throw e
        // The worker cannot read pixels in this browser: decode on the page from now on.
        this.workerDecode = false
      }
    }
    const img = await this.decodeOnPage(file)
    const handle = await this.putImage(img)
    return {
      ...handle,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      downscaled: img.downscaled,
      transparencyLost: img.transparencyLost,
    }
  }

  /** Frees an image stored with putImage or decode. */
  releaseImage(handle: ImageHandle): void {
    if (!this.worker) return
    void this.request({ type: 'releaseImage', imageId: handle.id }).catch(() => undefined)
  }

  /** Runs the gate model: is this a fundus photo, an OCT scan or something else? */
  runGate(src: RGBAImage | ImageHandle): Promise<GateResult> {
    if (isHandle(src)) return this.request({ type: 'runGate', imageId: src.id })
    return this.request({ type: 'runGate', image: { data: src.data, width: src.width, height: src.height } })
  }

  /** Runs a disease model on an image. */
  runModel(kind: ModelKind, src: RGBAImage | ImageHandle): Promise<ModelResult> {
    if (isHandle(src)) return this.request({ type: 'runModel', kind, imageId: src.id })
    return this.request({ type: 'runModel', kind, image: { data: src.data, width: src.width, height: src.height } })
  }

  /**
   * Releases the models and stops the worker (also cancels a download in
   * progress). Pending requests reject with AnalysisCancelledError; the next
   * request starts a new worker.
   */
  terminate(): void {
    this.failAll(new AnalysisCancelledError())
  }
}

let singleton: InferenceClient | null = null

/** Shared client for the whole app (one worker, models cached across pages). */
export function getInferenceClient(): InferenceClient {
  if (!singleton) singleton = new InferenceClient()
  return singleton
}
