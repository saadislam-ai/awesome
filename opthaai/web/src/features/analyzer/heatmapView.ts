/**
 * Pure helpers of the heatmap viewer (no React, no DOM): the accessible name
 * of the image, and a tiny per-result channel through which the "Show
 * heatmap" buttons of the condition list ask the viewer of the same result
 * to switch back to the heatmap view (the buttons and the viewer are
 * siblings, and the view toggle is the viewer's own state).
 *
 * By Dr. Saad Islam
 */
import type { ModelKind } from '../../lib/manifest.ts'
import { MODALITY_NOUN } from './model.ts'

/**
 * The modality noun as it reads inside a sentence: "fundus photo",
 * "OCT B-scan". Only the first letter is lowered, and not at all when the
 * noun starts with an acronym.
 */
export function modalityInSentence(kind: ModelKind): string {
  const noun = MODALITY_NOUN[kind] ?? kind
  if (/^[A-Z0-9]{2,}\b/.test(noun)) return noun
  return noun.charAt(0).toLowerCase() + noun.slice(1)
}

export type HeatmapView = 'heatmap' | 'image' | 'original'

/** Accessible name of the image shown by the heatmap viewer. */
export function heatmapImageLabel(opts: {
  kind: ModelKind
  view: HeatmapView
  fileName: string
  /** Name of the condition whose heatmap is overlaid; null when none is drawn. */
  heatmapFor: string | null
}): string {
  if (opts.view === 'original') return `Original upload: ${opts.fileName}`
  const seen = `The ${modalityInSentence(opts.kind)} as seen by the AI model`
  return opts.view === 'image' || !opts.heatmapFor
    ? `${seen}, without heatmap`
    : `${seen}, with the heatmap for ${opts.heatmapFor} overlaid`
}

const listeners = new WeakMap<object, Set<() => void>>()

/** Asks the heatmap viewer showing `result` to switch to the heatmap view. */
export function requestHeatmapView(result: object): void {
  const set = listeners.get(result)
  if (set) for (const fn of [...set]) fn()
}

/** Subscribes to `requestHeatmapView(result)`; returns the unsubscribe function. */
export function onHeatmapViewRequest(result: object, fn: () => void): () => void {
  let set = listeners.get(result)
  if (!set) {
    set = new Set()
    listeners.set(result, set)
  }
  set.add(fn)
  const own = set
  return () => {
    own.delete(fn)
  }
}
