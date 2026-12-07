/**
 * Message protocol and result types shared by the inference Web Worker
 * (inference.worker.ts) and its client wrapper (inference.ts).
 * Types only: nothing here runs.
 *
 * By Dr. Saad Islam
 */
import type { DecodeFailure } from './decode.ts'
import type { AnyModelKind, GateLabel, Manifest, ModelKind, Thresholds } from './manifest.ts'
import type { Band } from './math.ts'
import type { Box, RGBAImage } from './preprocess.ts'
import type { QualityReport } from './quality.ts'

/** Wall clock timings in milliseconds. */
export interface Timing {
  /** Time spent waiting for the model to download and compile (0 when cached). */
  loadMs: number
  preprocessMs: number
  inferenceMs: number
  totalMs: number
}

/** A displayable RGBA image. */
export interface RGBAPixels {
  data: Uint8ClampedArray
  width: number
  height: number
}

/** Output of the gate model (is this a fundus photo, an OCT scan or something else?). */
export interface GateResult {
  /** Labels in manifest order, e.g. ["fundus", "oct", "other"]. */
  labels: GateLabel[]
  /** Softmax probabilities aligned with `labels`. */
  probs: number[]
  /** Most likely label and its probability. */
  top: { label: GateLabel; p: number }
  /**
   * Modality to analyse automatically: set only when the top label is fundus
   * or oct with probability >= gate.min_confidence; null means ask the user.
   */
  suggested: ModelKind | null
  minConfidence: number
  timing: Timing
}

/** One task (disease) of a model, in manifest order. */
export interface TaskResult {
  key: string
  /** Index in manifest `models.<kind>.tasks`. */
  index: number
  name: string
  experimental: boolean
  /** Raw logit z. */
  logit: number
  /** Calibrated probability sigmoid(a * z + b). */
  p: number
  band: Band
  thresholds: Thresholds
}

/** Class activation maps of all tasks: flat `[T, height, width]` float32 logits. */
export interface CamResult {
  data: Float32Array
  tasks: number
  height: number
  width: number
}

/** DR severity distribution (fundus only). */
export interface GradeResult {
  labels: string[]
  probs: number[]
  /** Index of the most likely grade. */
  top: number
}

/** Output of a disease model. */
export interface ModelResult {
  kind: ModelKind
  manifestVersion: string
  stub: boolean
  /** All tasks in manifest order, including the summary `abnormal` task. */
  tasks: TaskResult[]
  /** The summary "any abnormality" task, if present. */
  abnormal: TaskResult | null
  cam: CamResult | null
  grade: GradeResult | null
  /** The preprocessed canvas the model saw (before normalisation), for display under the CAM. */
  canvas: RGBAPixels
  /** Fundus only: field of view crop box in original pixel coordinates. */
  box: Box | null
  /**
   * Size of the pixels the model was run on (the decoded upload). Equal to
   * the file's own size unless the image was reduced while decoding (see
   * DecodedImageInfo.downscaled); `box` is in these coordinates.
   */
  original: { width: number; height: number }
  quality: QualityReport
  timing: Timing
}

/** Something the worker downloads: a model, or the WebAssembly runtime (the "AI engine"). */
export type DownloadKind = AnyModelKind | 'runtime'

/** Progress of model download, compilation and inference. */
export interface ProgressEvent {
  model: DownloadKind
  stage: 'download' | 'compile' | 'ready' | 'preprocess' | 'inference' | 'done'
  /** Bytes downloaded so far (download stage). */
  loaded?: number
  /** Expected total bytes (download stage). */
  total?: number
  /** 0..1 when known. */
  fraction?: number
  /** True when the model came from the in-memory cache. */
  cached?: boolean
}

/** Information returned by `init`. */
export interface InitInfo {
  crossOriginIsolated: boolean
  threads: number
  manifestVersion: string
  /**
   * True when the worker can decode images itself (createImageBitmap and a 2D
   * OffscreenCanvas in workers). Otherwise the client decodes on the page.
   */
  workerDecode: boolean
}

/** Result of decoding an image in the worker. The pixels stay in the worker under `imageId`. */
export interface DecodedImageInfo {
  imageId: string
  /** Size of the pixels kept for analysis. */
  width: number
  height: number
  /** Size of the image in the file (after EXIF orientation), before any reduction. */
  naturalWidth: number
  naturalHeight: number
  /** True when the browser shrank the image while decoding (see lib/decode.ts). */
  downscaled: boolean
  /** Transparent areas could not be read exactly (see lib/decode.ts). */
  transparencyLost: boolean
}

/** Requests from the main thread to the worker. Every request carries a unique `id`. */
export type WorkerRequest =
  | { id: number; type: 'init'; manifest: Manifest; baseUrl: string }
  | { id: number; type: 'load'; kind: AnyModelKind }
  | { id: number; type: 'decodeImage'; imageId: string; file: Blob }
  | { id: number; type: 'putImage'; imageId: string; image: RGBAImage }
  | { id: number; type: 'releaseImage'; imageId: string }
  | { id: number; type: 'runGate'; imageId?: string; image?: RGBAImage }
  | { id: number; type: 'runModel'; kind: ModelKind; imageId?: string; image?: RGBAImage }
  | { id: number; type: 'dispose' }

/** Result payload type for each request type. */
export interface WorkerResultMap {
  init: InitInfo
  load: { kind: AnyModelKind; ms: number }
  decodeImage: DecodedImageInfo
  putImage: { imageId: string; width: number; height: number }
  releaseImage: { imageId: string }
  runGate: GateResult
  runModel: ModelResult
  dispose: { ok: true }
}

/** Messages from the worker to the main thread. */
export type WorkerResponse =
  | { type: 'result'; id: number; result: WorkerResultMap[keyof WorkerResultMap] }
  | {
      type: 'error'
      id: number
      message: string
      /** Set when the error is an ImageDecodeError, so the client can rebuild it. */
      decodeFailure?: DecodeFailure
    }
  | { type: 'progress'; id?: number; event: ProgressEvent }
