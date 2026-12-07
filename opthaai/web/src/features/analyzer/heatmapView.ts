/**
 * Pure helpers of the heatmap viewer (no React, no DOM): the accessible name
 * of the image, and which condition's heatmap is on the image (drives the
 * pressed state of the "Show heatmap" buttons of the condition list). The
 * view and the selected condition are state of the result card
 * (ImageCard.tsx), shared by the viewer and the condition list.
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

/**
 * Key of the condition whose heatmap is on the image: the selected one in
 * the heatmap view, none in the "Image only" and "Original" views.
 */
export function heatmapShownFor(camKey: string | null, view: HeatmapView): string | null {
  return view === 'heatmap' ? camKey : null
}
