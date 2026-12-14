/**
 * Pure helpers for the sample gallery (no React, no DOM).
 * By Dr. Saad Islam
 */
import type { ModelKind } from '../../lib/manifest.ts'
import { MODALITY_NOUN } from './model.ts'

/**
 * Caption for a small tile that already shows the modality label and sits
 * above a shared credits line: drops a leading modality noun and a trailing
 * source in brackets ("Fundus photo, moderate diabetic retinopathy (IDRiD
 * test set)" -> "Moderate diabetic retinopathy"). Whatever cannot be
 * shortened is returned as it is.
 */
export function compactCaption(caption: string, modality: ModelKind | string): string {
  let text = caption.trim()
  const noun = MODALITY_NOUN[modality as ModelKind]
  if (noun && text.slice(0, noun.length).toLowerCase() === noun.toLowerCase()) {
    const rest = text.slice(noun.length).replace(/^[\s,:;.]+/, '')
    if (rest) text = rest.charAt(0).toUpperCase() + rest.slice(1)
  }
  const unbracketed = text.replace(/\s*\([^()]*\)\s*$/, '')
  return unbracketed || text
}

/**
 * Credits grouped by modality, both in first-seen order, for one credits
 * line under compact tiles: "Fundus photos: IDRiD, CC BY 4.0; OCT B-scans:
 * Kermany et al. 2018, CC BY 4.0".
 */
export function creditsByModality(samples: readonly { modality: string; credit: string }[]): string {
  const groups = new Map<string, string[]>()
  for (const s of samples) {
    const credit = s.credit.trim()
    if (!credit) continue
    const list = groups.get(s.modality) ?? []
    if (!list.includes(credit)) list.push(credit)
    groups.set(s.modality, list)
  }
  const parts: string[] = []
  for (const [modality, credits] of groups) {
    if (credits.length === 0) continue
    const noun = MODALITY_NOUN[modality as ModelKind]
    parts.push(`${noun ? `${noun}s` : modality}: ${credits.join(' and ')}`)
  }
  return parts.join('; ')
}

/**
 * The samples shown first (Home, and the analyzer before any image): the
 * first three fundus photos and the first OCT scan of the manifest, so both
 * modalities are represented.
 */
export function featuredSamples<T extends { modality: string }>(samples: readonly T[]): T[] {
  return [...samples.filter((s) => s.modality === 'fundus').slice(0, 3), ...samples.filter((s) => s.modality === 'oct').slice(0, 1)]
}

/** Every sample once: the featured ones first, then the rest in manifest order. */
export function featuredFirst<T extends { modality: string }>(samples: readonly T[]): T[] {
  const first = featuredSamples(samples)
  return [...first, ...samples.filter((s) => !first.includes(s))]
}
