/**
 * Analyzer state types and pure helpers (no DOM, no React), shared by the
 * store, the UI and the unit tests.
 *
 * By Dr. Saad Islam
 */
import type { DownloadKind, GateResult, ModelResult } from '../../lib/inference-protocol.ts'
import type { ModelKind, SampleSpec } from '../../lib/manifest.ts'

/** What the user selected in the image type control. */
export type ModalityChoice = 'auto' | ModelKind

/** How the modality that was analyzed was decided. */
export type ModalitySource = 'auto' | 'user' | 'sample'

/** Where an image came from. */
export type ItemSource = 'file' | 'drop' | 'paste' | 'sample'

export type ItemStatus = 'queued' | 'decoding' | 'gating' | 'needs-modality' | 'analyzing' | 'done' | 'error'

/** Statuses during which the item is being worked on. */
export const BUSY_STATUSES: ReadonlySet<ItemStatus> = new Set<ItemStatus>(['queued', 'decoding', 'gating', 'analyzing'])

export interface ImageDims {
  width: number
  height: number
  naturalWidth: number
  naturalHeight: number
  downscaled: boolean
  /** Transparent areas could not be read exactly (see lib/decode.ts). */
  transparencyLost: boolean
}

/** One image in the analyzer (memory only: nothing is stored or uploaded). */
export interface AnalyzerItem {
  id: string
  /** The user's file, kept in memory so it can be re-analyzed with another modality. */
  file: Blob
  name: string
  size: number
  source: ItemSource
  /** Sample metadata when the image is one of the manifest samples. */
  sample: SampleSpec | null
  /** Known modality (samples), used when the image type check is unsure. */
  hint: ModelKind | null
  /** Object URL for the thumbnail (revoked when the item is removed). */
  previewUrl: string
  status: ItemStatus
  /** Modality currently being analyzed (status "analyzing"). */
  activeKind: ModelKind | null
  dims: ImageDims | null
  gate: GateResult | null
  choice: ModalityChoice
  result: ModelResult | null
  resultSource: ModalitySource | null
  error: string | null
  /** False when trying again cannot help (for example the browser cannot run the AI engine). */
  retryable: boolean
  addedAt: number
  completedAt: number | null
}

export interface RejectedFile {
  id: string
  name: string
  message: string
}

export interface DownloadState {
  model: DownloadKind
  stage: 'download' | 'compile' | 'ready'
  loaded: number
  total: number
}

export interface AnalyzerState {
  items: AnalyzerItem[]
  rejected: RejectedFile[]
  downloads: Partial<Record<DownloadKind, DownloadState>>
  /** Latest screen reader announcement (seq changes even when the text repeats). */
  announcement: { text: string; seq: number }
  /** Card to scroll into view after images were added, or after the reader chose the type in a card's image type prompt. */
  scrollRequest: { id: string; seq: number; at: number } | null
  engine: { threads: number; crossOriginIsolated: boolean } | null
}

export const INITIAL_STATE: AnalyzerState = {
  items: [],
  rejected: [],
  downloads: {},
  announcement: { text: '', seq: 0 },
  scrollRequest: null,
  engine: null,
}

/**
 * Decides which model to run for an item:
 * 1. an explicit user choice always wins;
 * 2. otherwise the gate's confident suggestion (fundus/oct at or above min_confidence);
 * 3. otherwise the known modality of a sample image;
 * 4. otherwise null: the user must pick the image type (or remove the image).
 */
export function resolveModality(
  item: Pick<AnalyzerItem, 'choice' | 'gate' | 'hint'>,
): { kind: ModelKind; source: ModalitySource } | null {
  if (item.choice !== 'auto') return { kind: item.choice, source: 'user' }
  if (item.gate?.suggested) return { kind: item.gate.suggested, source: 'auto' }
  if (item.hint) return { kind: item.hint, source: 'sample' }
  return null
}

/** True when the image type check did not recognise the image as fundus or OCT with enough confidence. */
export function gateIsUnsure(gate: GateResult | null): boolean {
  return !!gate && gate.suggested === null
}

/** Short label of a modality choice for controls. */
export const CHOICE_LABEL: Record<ModalityChoice, string> = {
  auto: 'Auto',
  fundus: 'Fundus photo',
  oct: 'OCT scan',
}

/** Display name of a modality inside a sentence ("analyzed as a fundus photo"). */
export const MODALITY_PHRASE: Record<ModelKind, string> = {
  fundus: 'a retinal fundus photo',
  oct: 'an OCT scan',
}

/** Short noun used in headings. */
export const MODALITY_NOUN: Record<ModelKind, string> = {
  fundus: 'Fundus photo',
  oct: 'OCT B-scan',
}

/** Name of each model for progress messages. */
export const MODEL_LABEL: Record<DownloadKind, string> = {
  runtime: 'AI engine (WebAssembly)',
  gate: 'Image type check',
  fundus: 'Fundus model',
  oct: 'OCT model',
}

/** The same in running text ("downloading the AI engine"). */
export const MODEL_PHRASE: Record<DownloadKind, string> = {
  runtime: 'AI engine',
  gate: 'image type check',
  fundus: 'fundus model',
  oct: 'OCT model',
}

let idCounter = 0
/** Unique id for an item or message. */
export function newId(prefix = 'item'): string {
  idCounter += 1
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`
}

/** Rounds a probability for reports (4 decimals). */
export function round4(x: number): number {
  return Math.round(x * 10000) / 10000
}
