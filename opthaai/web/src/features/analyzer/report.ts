/**
 * Downloadable results (JSON). Contains probabilities, bands, thresholds,
 * the overall result with its rule, its message and borderline findings, the
 * recommended next step (with its urgency level, so the report never reads
 * softer than the card), the image type
 * check, DR grade distribution, quality hints, timings and the limits of the
 * models (not for children), but never the image itself.
 *
 * `buildReport` is pure (unit tested); `downloadJson` is a small DOM helper.
 *
 * By Dr. Saad Islam
 */
import { experimentalReasonText } from '../../components/content/modelCard.ts'
import type { TaskResult } from '../../lib/inference-protocol.ts'
import type { Manifest, TaskSpec } from '../../lib/manifest.ts'
import { overallRuleOf, summarizeResult } from '../../lib/results.ts'
import type { UrgencyLevel } from '../../content/conditions.ts'
import { nextStepFor, overallMessageFor } from './advice.ts'
import { CHILDREN_LINE, DISCLAIMER_TEXT, EMERGENCY_LINE } from './copy.ts'
import { round4, type AnalyzerItem } from './model.ts'

export const REPORT_AUTHOR = 'By Dr. Saad Islam'

export interface ReportTask {
  key: string
  name: string
  probability: number
  band: string
  experimental: boolean
  /** Why the condition is experimental (manifest `experimental_reason`), null when it is not. */
  experimental_reason: string | null
  thresholds: { screen: number; high: number }
  /** AUC measured on the test images (manifest `metrics.auc`), null while pending. */
  test_auc: number | null
}

/** A condition named in the overall result (raised it, or borderline). */
export interface ReportFinding {
  key: string
  name: string
  probability: number
  band: string
  experimental: boolean
}

export interface ReportOverall {
  band: string
  /**
   * "abnormal band, raised to likely when any condition is likely", or
   * "highest condition band" for a model without an "abnormal" score.
   */
  rule: string
  /** Band of the "abnormal" score on its own; null when the model has no such score. */
  any_abnormality_band: string | null
  /** Likely conditions that raised the overall band above the "abnormal" band (empty when none did). */
  raised_by: ReportFinding[]
  /**
   * Borderline findings: conditions in their Possible band, non-experimental
   * first, highest probability first. They do not raise the overall band.
   */
  borderline: ReportFinding[]
  /**
   * The title at the top of the card (advice.ts overallMessageFor): the
   * band's, such as "No strong signs of eye disease were found", or one that
   * says one finding needs attention ("Overall result Low, but one borderline
   * finding needs attention") when that finding makes the next step more
   * urgent than the advice of the overall band.
   */
  message: string
  /** The models are not for children's eyes. */
  children: string
}

/** The recommended next step, as on the card (advice.ts nextStepFor). */
export interface ReportNextStep {
  /** "Keep up regular eye exams", "See a doctor today or tomorrow", ... */
  title: string
  /** How soon, on the conditions guide's scale: routine, soon, prompt, urgent or emergency. */
  level: UrgencyLevel
  /** Time frame in words: "at your next routine eye exam", "by a doctor today or tomorrow", ... */
  when: string
  /** Key of the condition whose own urgency set the next step (on a Low or Possible result: a borderline finding), or null for the advice of the overall band. */
  condition: string | null
}

export interface ReportImage {
  file_name: string
  source: string
  /** Size of the user's image (after EXIF orientation), as shown on the card. */
  image_size: { width: number; height: number } | null
  /**
   * Size of the pixels the models analysed. Differs from image_size only
   * when the image was reduced while decoding (very large photos).
   */
  analyzed_size: { width: number; height: number } | null
  /** True when the image was reduced for analysis (analyzed_size is smaller than image_size). */
  reduced_for_analysis: boolean
  modality: string
  modality_decided_by: string | null
  image_type_check: {
    probabilities: Record<string, number>
    top: string
    min_confidence: number
    confident: boolean
  } | null
  /**
   * Overall band: the band of the "abnormal" (any abnormality) score, raised
   * to likely when any condition is likely (without an "abnormal" task: the
   * highest condition band). See `overall_result`.
   */
  overall_band: string
  /** The overall result: its band, the rule, what raised it, the borderline findings and the children limit. */
  overall_result: ReportOverall
  /** The recommended next step: never softer than the card, whatever the overall band. */
  next_step: ReportNextStep
  /** The "any abnormality" summary score; it can be experimental like any condition. */
  overall: {
    key: string
    name: string
    probability: number
    band: string
    experimental: boolean
    experimental_reason: string | null
  } | null
  conditions: ReportTask[]
  /**
   * Supporting detail of diabetic retinopathy. Learned only from DR-graded
   * photos: `shown_on_result` is false when diabetic retinopathy was not
   * flagged, because the grade then means little (see `note`).
   */
  dr_severity: { labels: string[]; probabilities: number[]; most_likely: string; shown_on_result: boolean; note: string } | null
  quality_warnings: string[]
  timing_ms: { model_load: number; preprocess: number; inference: number; total: number }
  analyzed_at: string | null
}

export interface Report {
  generator: string
  author: string
  url: string
  generated_at: string
  disclaimer: string
  emergency: string
  /** The models are not for children's eyes. */
  children: string
  models: { manifest_version: string; demo_models: boolean }
  note: string
  images: ReportImage[]
}

type Size = { width: number; height: number }

const DR_SEVERITY_NOTE =
  'Supporting detail of the diabetic retinopathy estimate. The grade was learned only from photos graded for diabetic retinopathy, so it is unreliable for other eye diseases, and the result shows it only when diabetic retinopathy is flagged.'

function finding(t: TaskResult): ReportFinding {
  return { key: t.key, name: t.name, probability: round4(t.p), band: t.band, experimental: t.experimental }
}

/** The manifest's reason for an experimental task, in the site's words; null when not experimental or not given. */
function reasonOf(spec: TaskSpec | undefined, experimental: boolean): string | null {
  return experimental && spec ? experimentalReasonText(spec) : null
}

/**
 * Original and analysed size of an item. The card shows the file's own size
 * (item.dims.natural*), while the result carries the size of the decoded
 * pixels, which is smaller for photos reduced while decoding.
 */
export function reportSizes(item: Pick<AnalyzerItem, 'dims' | 'result'>): {
  image_size: Size | null
  analyzed_size: Size | null
  reduced_for_analysis: boolean
} {
  const d = item.dims
  const r = item.result
  const analyzed: Size | null = r?.original
    ? { width: r.original.width, height: r.original.height }
    : d
      ? { width: d.width, height: d.height }
      : null
  const original: Size | null = d ? { width: d.naturalWidth, height: d.naturalHeight } : analyzed
  const reduced =
    !!original && !!analyzed && (original.width !== analyzed.width || original.height !== analyzed.height || !!d?.downscaled)
  return { image_size: original, analyzed_size: analyzed, reduced_for_analysis: reduced }
}

/** Builds the JSON report of all completed results. */
export function buildReport(items: AnalyzerItem[], manifest: Pick<Manifest, 'version' | 'stub' | 'models'> | null, now = new Date()): Report {
  const images: ReportImage[] = []
  for (const item of items) {
    const r = item.result
    if (item.status !== 'done' || !r) continue
    const spec = manifest?.models[r.kind]
    const specOf = (key: string) => (Array.isArray(spec?.tasks) ? spec.tasks.find((s) => s.key === key) : undefined)
    const summary = summarizeResult(r)
    const step = nextStepFor(r.kind, summary, r.grade)
    const byP = [...summary.diseases].sort((a, b) => b.p - a.p)
    const gate = item.gate
    images.push({
      file_name: item.name,
      source: item.source,
      ...reportSizes(item),
      modality: r.kind,
      modality_decided_by: item.resultSource,
      image_type_check: gate
        ? {
            probabilities: Object.fromEntries(gate.labels.map((l, i) => [l, round4(gate.probs[i])])),
            top: gate.top.label,
            min_confidence: gate.minConfidence,
            confident: gate.suggested !== null,
          }
        : null,
      overall_band: summary.overallBand,
      overall_result: {
        band: summary.overallBand,
        rule: overallRuleOf(summary),
        any_abnormality_band: summary.abnormal?.band ?? null,
        raised_by: summary.raisedByCondition ? summary.likely.map(finding) : [],
        borderline: summary.borderline.map(finding),
        message: overallMessageFor(summary, step).title,
        children: CHILDREN_LINE,
      },
      next_step: { title: step.title, level: step.level, when: step.when, condition: step.condition?.key ?? null },
      overall: summary.abnormal
        ? {
            key: summary.abnormal.key,
            name: summary.abnormal.name,
            probability: round4(summary.abnormal.p),
            band: summary.abnormal.band,
            experimental: summary.abnormal.experimental,
            experimental_reason: reasonOf(specOf(summary.abnormal.key), summary.abnormal.experimental),
          }
        : null,
      conditions: byP.map((t) => ({
        key: t.key,
        name: t.name,
        probability: round4(t.p),
        band: t.band,
        experimental: t.experimental,
        experimental_reason: reasonOf(specOf(t.key), t.experimental),
        thresholds: { screen: t.thresholds.screen, high: t.thresholds.high },
        test_auc: specOf(t.key)?.metrics?.auc ?? null,
      })),
      dr_severity: r.grade
        ? {
            labels: r.grade.labels,
            probabilities: r.grade.probs.map(round4),
            most_likely: r.grade.labels[r.grade.top] ?? '',
            shown_on_result: summary.flagged.some((t) => t.key === 'dr'),
            note: DR_SEVERITY_NOTE,
          }
        : null,
      quality_warnings: r.quality.warnings.map((w) => w.message),
      timing_ms: {
        model_load: Math.round(r.timing.loadMs),
        preprocess: Math.round(r.timing.preprocessMs),
        inference: Math.round(r.timing.inferenceMs),
        total: Math.round(r.timing.totalMs),
      },
      analyzed_at: item.completedAt ? new Date(item.completedAt).toISOString() : null,
    })
  }
  const stub = manifest?.stub ?? false
  return {
    generator: 'OpthaAI (opthaai.com)',
    author: REPORT_AUTHOR,
    url: 'https://opthaai.com',
    generated_at: now.toISOString(),
    disclaimer: DISCLAIMER_TEXT,
    emergency: EMERGENCY_LINE,
    children: CHILDREN_LINE,
    models: { manifest_version: manifest?.version ?? 'unknown', demo_models: stub },
    note: stub
      ? 'Demo models: predictions are random placeholders and must not be used for any decision.'
      : 'Probabilities are independent per condition and do not add up to 1. The image was analyzed on the device and was not uploaded.',
    images,
  }
}

/** File name for a downloaded report, e.g. "opthaai-results-2026-12-07-1430.json". */
export function reportFileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `opthaai-results-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.json`
}

/** Triggers a download of a JSON document (DOM only). */
export function downloadJson(data: unknown, fileName: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
