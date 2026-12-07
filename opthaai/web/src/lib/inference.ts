/**
 * Typed promise API around the inference Web Worker.
 *
 * Usage:
 *   const client = getInferenceClient()
 *   await client.init(manifest)
 *   const off = client.onProgress((e) => ...)
 *   const img = await decodeImage(file)
 *   const handle = await client.putImage(img)         // keeps one copy in the worker
 *   const gate = await client.runGate(handle)
 *   const res = await client.runModel(gate.suggested ?? 'fundus', handle)
 *   client.releaseImage(handle)
 *
 * runGate/runModel also accept a raw RGBAImage (copied to the worker).
 * All computation happens on the device.
 *
 * By Dr. Saad Islam
 */
import type { AnyModelKind, Manifest, ModelKind } from './manifest.ts'
import type {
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

/** Reference to an image stored in the worker by `putImage`. */
export interface ImageHandle {
  id: string
  width: number
  height: number
}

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

let imageCounter = 0

export class InferenceClient {
  private worker: Worker | null = null
  private nextId = 1
  private pending = new Map<number, Pending>()
  private listeners = new Set<ProgressListener>()
  private initPromise: Promise<InitInfo> | null = null
  private initVersion: string | null = null
  private readonly factory: () => Worker

  constructor(factory?: () => Worker) {
    this.factory =
      factory ??
      (() => new Worker(new URL('./inference.worker.ts', import.meta.url), { type: 'module', name: 'opthaai-inference' }))
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker
    const w = this.factory()
    w.onmessage = (e: MessageEvent<WorkerResponse>) => this.onMessage(e.data)
    w.onerror = (e: ErrorEvent) => {
      e.preventDefault()
      this.failAll(new Error(e.message || 'The analysis engine crashed. Please reload the page and try again.'))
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
    else p.reject(new Error(msg.message))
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
    this.initPromise = this.request({ type: 'init', manifest, baseUrl: import.meta.env.BASE_URL || '/' })
    this.initPromise.catch(() => {
      this.initPromise = null
      this.initVersion = null
    })
    return this.initPromise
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
    const imageId = `img-${Date.now().toString(36)}-${++imageCounter}`
    const plain: RGBAImage = { data: image.data, width: image.width, height: image.height }
    const res = await this.request({ type: 'putImage', imageId, image: plain }, transfer ? [image.data.buffer as ArrayBuffer] : [])
    return { id: res.imageId, width: res.width, height: res.height }
  }

  /** Frees an image stored with putImage. */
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

  /** Releases the models and stops the worker. */
  terminate(): void {
    this.failAll(new Error('Analysis cancelled'))
  }
}

let singleton: InferenceClient | null = null

/** Shared client for the whole app (one worker, models cached across pages). */
export function getInferenceClient(): InferenceClient {
  if (!singleton) singleton = new InferenceClient()
  return singleton
}
