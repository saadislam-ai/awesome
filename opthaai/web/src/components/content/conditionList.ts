/**
 * Condition entries for lists and the guide, driven by the manifest task
 * lists (names, experimental flags, order) and enriched with the guide
 * content. Before the manifest loads, the guide content is used on its own so
 * the page renders immediately and deep links (/conditions#dr) work.
 * By Dr. Saad Islam
 */
import {
  ALL_CONDITIONS,
  conditionAnchor,
  conditionContent,
  conditionHref,
  type ConditionContent,
} from '../../content/conditions.ts'
import { diseaseTasks, type Manifest, type ModelKind } from '../../lib/manifest.ts'
import { experimentalReasonText, headlineSeveritySplit, type SeveritySplit } from './modelCard.ts'

export interface ConditionEntry {
  kind: ModelKind
  key: string
  name: string
  /** Short summary (guide content, else the manifest description). */
  summary: string
  experimental: boolean
  /** Why the task is experimental, in plain words without a final full stop, when the manifest says so. */
  experimentalReason: string | null
  anchor: string
  href: string
  content: ConditionContent | undefined
  /** Diabetic retinopathy: sensitivity for mild and for moderate or worse DR on one test dataset (manifest), else null. */
  severity: SeveritySplit | null
}

export const MODEL_KINDS: ModelKind[] = ['fundus', 'oct']

/** Condition entries of one modality, in manifest order (abnormal excluded). */
export function conditionEntries(manifest: Manifest | null, kind: ModelKind): ConditionEntry[] {
  if (!manifest) {
    return ALL_CONDITIONS.filter((c) => c.modality === kind).map((c) => ({
      kind,
      key: c.key,
      name: c.title,
      summary: c.summary,
      experimental: false,
      experimentalReason: null,
      anchor: conditionAnchor(kind, c.key),
      href: conditionHref(kind, c.key),
      content: c,
      severity: null,
    }))
  }
  const datasets = Array.isArray(manifest.models[kind].datasets) ? manifest.models[kind].datasets : []
  return diseaseTasks(manifest.models[kind]).map((t) => {
    const content = conditionContent(kind, t.key)
    return {
      kind,
      key: t.key,
      name: t.name || content?.title || t.key,
      summary: content?.summary ?? t.description,
      experimental: t.experimental,
      experimentalReason: experimentalReasonText(t),
      anchor: conditionAnchor(kind, t.key),
      href: conditionHref(kind, t.key),
      content,
      severity: headlineSeveritySplit(t, datasets),
    }
  })
}

/** Human heading for a modality group. */
export const MODALITY_GROUP_LABEL: Record<ModelKind, string> = {
  fundus: 'Seen on retinal fundus photos',
  oct: 'Seen on OCT scans',
}
