/**
 * Inference Web Worker: decodes uploaded images, loads the ONNX models lazily
 * with onnxruntime-web (WebAssembly execution provider), preprocesses images,
 * runs the models and post-processes the outputs. All the heavy work happens
 * here so the page stays responsive, even for very large photos.
 *
 * Nothing leaves the device: image files arrive by postMessage (a Blob is
 * passed by reference, not copied) and only the model files are fetched
 * (same origin, by the name in the manifest `file` field, see
 * model-files.ts). Protocol: see inference-protocol.ts.
 *
 * By Dr. Saad Islam
 */
import * as ort from 'onnxruntime-web/wasm'
import type { AnyModelKind, GateLabel, Manifest, ModelKind } from './manifest.ts'
import type {
  CamResult,
  DownloadKind,
  GateResult,
  GradeResult,
  InitInfo,
  ModelResult,
  ProgressEvent,
  TaskResult,
  WorkerRequest,
  WorkerResponse,
  WorkerResultMap,
} from './inference-protocol.ts'
import { canReadPixelsHere, decodeImage, ImageDecodeError } from './decode.ts'
import { argmax, band, calibratedProbability, softmax } from './math.ts'
import { modelFileUrl } from './model-files.ts'
import { canvasToRGBA, preprocess, type RGBAImage } from './preprocess.ts'
import { assessQuality } from './quality.ts'
import { DOWNLOAD_CONNECTION_FAILED, ORT_WASM_BYTES, ORT_WASM_FILE } from './runtime.ts'

// The DOM lib types `self` as Window; postMessage(message, { transfer }) is
// valid for both, so no WebWorker lib is needed.
const ctx = self

let manifest: Manifest | null = null
let baseUrl = '/'
const sessions = new Map<AnyModelKind, Promise<ort.InferenceSession>>()
let runtimeReady: Promise<void> | null = null
const images = new Map<string, RGBAImage>()
/** Images kept at most (the page releases each one after its analysis). */
const MAX_IMAGES = 3
/** Memory budget for kept images; the newest image is always kept. */
const MAX_IMAGE_BYTES = 512 * 1024 * 1024
let runQueue: Promise<unknown> = Promise.resolve()

function post(msg: WorkerResponse, transfer: Transferable[] = []): void {
  ctx.postMessage(msg, { transfer })
}

function progress(event: ProgressEvent, id?: number): void {
  post({ type: 'progress', id, event })
}

function now(): number {
  return performance.now()
}

function requireManifest(): Manifest {
  if (!manifest) throw new Error('Inference worker is not initialised (call init first)')
  return manifest
}

/** URL of a runtime file in /ort/ (copied by `npm run prepare-ort`). */
function ortUrl(file: string): string {
  // Served with an immutable cache header, so the URL carries the runtime
  // version to make sure an upgraded JS API never meets a stale cached .wasm.
  const v = encodeURIComponent(ort.env.versions.web ?? 'dev')
  return `${baseUrl}ort/${file}?v=${v}`
}

function configureOrt(): number {
  const threads = ctx.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1
  ort.env.wasm.wasmPaths = {
    mjs: ortUrl('ort-wasm-simd-threaded.mjs'),
    wasm: ortUrl(ORT_WASM_FILE),
  }
  ort.env.wasm.numThreads = threads
  ort.env.wasm.proxy = false
  ort.env.logLevel = 'error'
  return threads
}

function specOf(kind: AnyModelKind): { file: string; bytes: number } {
  const m = requireManifest()
  return kind === 'gate' ? m.gate : m.models[kind]
}

/**
 * Fetches a model file named by the manifest `file` field (content-hashed on
 * the live site, see model-files.ts), streaming it to report download progress.
 */
async function download(kind: AnyModelKind): Promise<Uint8Array> {
  const m = requireManifest()
  const spec = specOf(kind)
  const url = modelFileUrl(baseUrl, spec.file, m.version)
  return fetchWithProgress(url, kind, spec.bytes, `the ${kind} model`)
}

/**
 * Downloads the onnxruntime WebAssembly binary (about 15 MB) with progress
 * before the first session is created, and hands it to ORT through
 * `env.wasm.wasmBinary`; otherwise ORT fetches it itself with no progress.
 * A failed download is forgotten so the next analysis tries again.
 */
function ensureRuntime(): Promise<void> {
  if (runtimeReady) return runtimeReady
  const p = (async () => {
    const bytes = await fetchWithProgress(ortUrl(ORT_WASM_FILE), 'runtime', ORT_WASM_BYTES, 'the AI engine')
    ort.env.wasm.wasmBinary = bytes
    progress({ model: 'runtime', stage: 'ready', fraction: 1 })
  })()
  runtimeReady = p
  p.catch(() => {
    if (runtimeReady === p) runtimeReady = null
  })
  return p
}

/**
 * Error for a download that failed on the way (offline, dropped connection):
 * the page recognises DOWNLOAD_CONNECTION_FAILED and explains it (only the
 * message crosses the worker boundary, not the error type).
 */
function connectionError(what: string, e: unknown): Error {
  const detail = e instanceof Error ? e.message || e.name : String(e)
  return new Error(`${DOWNLOAD_CONNECTION_FAILED} ${what} (${detail})`)
}

/** Fetches a file, streaming it to report download progress as `model`. */
async function fetchWithProgress(url: string, kind: DownloadKind, expectedBytes: number, what: string): Promise<Uint8Array> {
  let res: Response
  try {
    res = await fetch(url)
  } catch (e) {
    throw connectionError(what, e)
  }
  if (!res.ok) throw new Error(`Could not download ${what} (HTTP ${res.status})`)
  const headerLen = Number(res.headers.get('content-length')) || 0
  // Prefer the known size: content-length is the compressed size when the
  // server compresses, while the stream yields decompressed bytes.
  const total = expectedBytes > 0 ? expectedBytes : headerLen
  if (!res.body) {
    let buf: Uint8Array
    try {
      buf = new Uint8Array(await res.arrayBuffer())
    } catch (e) {
      throw connectionError(what, e)
    }
    progress({ model: kind, stage: 'download', loaded: buf.length, total: buf.length, fraction: 1 })
    return buf
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  let lastPost = 0
  progress({ model: kind, stage: 'download', loaded: 0, total, fraction: 0 })
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>
    try {
      chunk = await reader.read()
    } catch (e) {
      throw connectionError(what, e)
    }
    const { done, value } = chunk
    if (done) break
    chunks.push(value)
    loaded += value.length
    const t = now()
    if (t - lastPost > 80) {
      lastPost = t
      progress({
        model: kind,
        stage: 'download',
        loaded,
        total,
        fraction: total > 0 ? Math.min(1, loaded / total) : undefined,
      })
    }
  }
  progress({ model: kind, stage: 'download', loaded, total: Math.max(total, loaded), fraction: 1 })
  const out = new Uint8Array(loaded)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.length
  }
  return out
}

/** Returns the cached session of a model, downloading and compiling it on first use. */
function getSession(kind: AnyModelKind): Promise<ort.InferenceSession> {
  const existing = sessions.get(kind)
  if (existing) return existing
  const p = (async () => {
    // The model and the runtime download in parallel on the first analysis.
    const [bytes] = await Promise.all([download(kind), ensureRuntime()])
    progress({ model: kind, stage: 'compile' })
    const session = await ort.InferenceSession.create(bytes, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    })
    progress({ model: kind, stage: 'ready', fraction: 1 })
    return session
  })()
  sessions.set(kind, p)
  p.catch(() => sessions.delete(kind))
  return p
}

/** Serialises runs: an ORT session cannot run two inferences at once. */
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const next = runQueue.then(fn, fn)
  runQueue = next.catch(() => undefined)
  return next
}

function resolveImage(req: { imageId?: string; image?: RGBAImage }): RGBAImage {
  if (req.image) {
    if (req.imageId) storeImage(req.imageId, req.image)
    return req.image
  }
  if (req.imageId) {
    const img = images.get(req.imageId)
    if (!img) throw new Error('Image not found in the worker (it may have been released)')
    return img
  }
  throw new Error('No image given')
}

function storeImage(imageId: string, image: RGBAImage): void {
  images.delete(imageId)
  images.set(imageId, image)
  const bytes = () => {
    let total = 0
    for (const img of images.values()) total += img.data.byteLength
    return total
  }
  while (images.size > 1 && (images.size > MAX_IMAGES || bytes() > MAX_IMAGE_BYTES)) {
    const oldest = images.keys().next().value
    if (oldest === undefined) break
    images.delete(oldest)
  }
}

function asFloat32(t: ort.Tensor | undefined, name: string): Float32Array {
  if (!t) throw new Error(`Model output "${name}" is missing`)
  const d = t.data
  if (d instanceof Float32Array) return d
  return Float32Array.from(d as ArrayLike<number>)
}

async function runGate(image: RGBAImage, id: number): Promise<{ result: GateResult; transfer: Transferable[] }> {
  const m = requireManifest()
  const spec = m.gate
  const t0 = now()
  const cached = sessions.has('gate')
  const session = await getSession('gate')
  const t1 = now()
  return enqueue(async () => {
    progress({ model: 'gate', stage: 'preprocess', cached }, id)
    const pre = preprocess(image, 'gate', { size: spec.size, normalization: m.normalization })
    const t2 = now()
    progress({ model: 'gate', stage: 'inference' }, id)
    const feeds = { [spec.input]: new ort.Tensor('float32', pre.tensor, pre.dims) }
    const out = await session.run(feeds)
    const t3 = now()
    const logits = asFloat32(out[spec.output], spec.output)
    const probs = softmax(logits)
    const labels = spec.labels.slice() as GateLabel[]
    const ti = argmax(probs)
    const top = { label: labels[ti], p: probs[ti] }
    const suggested =
      (top.label === 'fundus' || top.label === 'oct') && top.p >= spec.min_confidence ? top.label : null
    progress({ model: 'gate', stage: 'done' }, id)
    return {
      result: {
        labels,
        probs,
        top,
        suggested,
        minConfidence: spec.min_confidence,
        timing: { loadMs: t1 - t0, preprocessMs: t2 - t1, inferenceMs: t3 - t2, totalMs: now() - t0 },
      },
      transfer: [],
    }
  })
}

async function runModel(
  kind: ModelKind,
  image: RGBAImage,
  id: number,
): Promise<{ result: ModelResult; transfer: Transferable[] }> {
  const m = requireManifest()
  const spec = m.models[kind]
  if (!spec) throw new Error(`Unknown model: ${kind}`)
  const t0 = now()
  const cached = sessions.has(kind)
  const session = await getSession(kind)
  const t1 = now()
  return enqueue(async () => {
    progress({ model: kind, stage: 'preprocess', cached }, id)
    const pre = preprocess(image, spec.pipeline, { size: spec.size, normalization: m.normalization })
    const quality = assessQuality(pre.canvas, pre.size, spec.pipeline, { width: image.width, height: image.height })
    const t2 = now()
    progress({ model: kind, stage: 'inference' }, id)
    const feeds = { [spec.input]: new ort.Tensor('float32', pre.tensor, pre.dims) }
    const out = await session.run(feeds)
    const t3 = now()

    const logits = asFloat32(out[spec.outputs.logits], spec.outputs.logits)
    if (logits.length < spec.tasks.length) {
      throw new Error(`Model returned ${logits.length} logits but the manifest lists ${spec.tasks.length} tasks`)
    }
    const tasks: TaskResult[] = spec.tasks.map((t, index) => {
      const z = logits[index]
      const p = calibratedProbability(z, t.calibration)
      return {
        key: t.key,
        index,
        name: t.name,
        experimental: t.experimental,
        logit: z,
        p,
        band: band(p, t.thresholds),
        thresholds: t.thresholds,
      }
    })

    let cam: CamResult | null = null
    const camT = out[spec.outputs.cam]
    if (camT) {
      const dims = camT.dims
      const h = Number(dims[dims.length - 2])
      const w = Number(dims[dims.length - 1])
      const tcount = Number(dims[dims.length - 3] ?? spec.tasks.length)
      cam = { data: Float32Array.from(asFloat32(camT, spec.outputs.cam)), tasks: tcount, height: h, width: w }
    }

    let grade: GradeResult | null = null
    if (spec.outputs.grade && spec.grade && out[spec.outputs.grade]) {
      const probs = softmax(asFloat32(out[spec.outputs.grade], spec.outputs.grade))
      grade = { labels: spec.grade.labels.slice(), probs, top: argmax(probs) }
    }

    const canvas = { data: canvasToRGBA(pre.canvas, pre.size, pre.size), width: pre.size, height: pre.size }
    progress({ model: kind, stage: 'done' }, id)
    const result: ModelResult = {
      kind,
      manifestVersion: m.version,
      stub: m.stub,
      tasks,
      abnormal: tasks.find((t) => t.key === 'abnormal') ?? null,
      cam,
      grade,
      canvas,
      box: pre.box ?? null,
      original: { width: image.width, height: image.height },
      quality,
      timing: { loadMs: t1 - t0, preprocessMs: t2 - t1, inferenceMs: t3 - t2, totalMs: now() - t0 },
    }
    const transfer: Transferable[] = [canvas.data.buffer]
    if (cam) transfer.push(cam.data.buffer)
    return { result, transfer }
  })
}

async function handle(req: WorkerRequest): Promise<{ result: WorkerResultMap[keyof WorkerResultMap]; transfer?: Transferable[] }> {
  switch (req.type) {
    case 'init': {
      const changed = !manifest || manifest.version !== req.manifest.version
      manifest = req.manifest
      baseUrl = req.baseUrl || '/'
      const threads = configureOrt()
      if (changed && sessions.size > 0) {
        const old = [...sessions.values()]
        sessions.clear()
        for (const s of old) s.then((x) => x.release()).catch(() => undefined)
      }
      const info: InitInfo = {
        crossOriginIsolated: ctx.crossOriginIsolated,
        threads,
        manifestVersion: manifest.version,
        workerDecode: canReadPixelsHere(),
      }
      return { result: info }
    }
    case 'load': {
      const t0 = now()
      const cached = sessions.has(req.kind)
      await getSession(req.kind)
      if (cached) progress({ model: req.kind, stage: 'ready', fraction: 1, cached: true }, req.id)
      return { result: { kind: req.kind, ms: now() - t0 } }
    }
    case 'decodeImage': {
      // Decoding and pixel extraction (createImageBitmap, canvas reads) run
      // here, off the main thread. Only the small info object goes back; the
      // pixels stay in the worker for runGate / runModel.
      const img = await decodeImage(req.file)
      storeImage(req.imageId, { data: img.data, width: img.width, height: img.height })
      return {
        result: {
          imageId: req.imageId,
          width: img.width,
          height: img.height,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          downscaled: img.downscaled,
          transparencyLost: img.transparencyLost,
        },
      }
    }
    case 'putImage':
      storeImage(req.imageId, req.image)
      return { result: { imageId: req.imageId, width: req.image.width, height: req.image.height } }
    case 'releaseImage':
      images.delete(req.imageId)
      return { result: { imageId: req.imageId } }
    case 'runGate':
      return runGate(resolveImage(req), req.id)
    case 'runModel':
      return runModel(req.kind, resolveImage(req), req.id)
    case 'dispose': {
      const all = [...sessions.values()]
      sessions.clear()
      images.clear()
      await Promise.all(all.map((p) => p.then((s) => s.release()).catch(() => undefined)))
      return { result: { ok: true } }
    }
    default:
      throw new Error(`Unknown request: ${(req as { type: string }).type}`)
  }
}

ctx.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const req = e.data
  handle(req).then(
    ({ result, transfer }) => post({ type: 'result', id: req.id, result }, transfer ?? []),
    (err: unknown) => {
      const message = err instanceof Error ? err.message : String(err)
      const decodeFailure = err instanceof ImageDecodeError ? err.reason : undefined
      post({ type: 'error', id: req.id, message, decodeFailure })
    },
  )
}
