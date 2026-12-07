/**
 * Per-condition results, sorted by band then probability (the order of
 * summarizeResult, so a flagged condition never sits below a Low one even
 * though thresholds differ per condition). Each row keeps its own band: a
 * Possible row is a borderline finding, which does not raise the overall
 * result (lib/results.ts), but the row still says Possible. Per row: name,
 * probability, bar with threshold markers, risk band (color + icon + text),
 * "experimental" tag with its reason in the row (also in print), a short
 * metrics line (test
 * AUC, and sensitivity with how many test images with the condition it was
 * measured on; "pending" when null) linking to the condition's accuracy
 * details on the Models page (/models#<kind>-<key>), an expandable
 * description with a link to the conditions guide, and a button to show the
 * condition's heatmap (the buttons pick which heatmap is on the image: the
 * one whose heatmap is drawn is pressed, none while the viewer shows the
 * image without heatmap; the label never changes). The DR severity
 * distribution sits under diabetic retinopathy, and only when it is flagged:
 * the grade head learned only from DR-graded photos, so next to a Low DR
 * estimate (or on another disease) its "most likely grade" would mislead.
 * A flagged condition repeats the guide's image limit in the row (for
 * example that glaucoma cannot be diagnosed from a photo alone), fitted to
 * the row's band (`imageLimitFor`: a Possible or Likely row leaves out
 * sentences about a Low result); a condition without an image limit shows
 * nothing extra. A Low row of a task with DR severity results (dr) says how
 * often mild DR was missed.
 * By Dr. Saad Islam
 */
import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../../components/ui/Badge.tsx'
import { RiskBadge } from '../../components/ui/RiskBadge.tsx'
import { IconCheckCircle, IconChevronDown, IconFlask } from '../../components/ui/icons.tsx'
import type { GradeResult, ModelResult, TaskResult } from '../../lib/inference-protocol.ts'
import { conditionContent, conditionHref } from '../../content/conditions.ts'
import {
  experimentalReasonText,
  formatCount,
  formatPercentRange,
  headlineSeveritySplit,
  modelsHref,
  reasonQuotesDatasetSensitivity,
  sensitivityCount,
  severityCaveat,
  thresholdPercent,
  type SeveritySplit,
} from '../../components/content/modelCard.ts'
import { formatCI, formatMetric, type ModelKind, type ModelSpec, type TaskSpec } from '../../lib/manifest.ts'
import { formatPercent } from '../../lib/math.ts'
import { cn } from '../../lib/cn.ts'
import { imageLimitFor, PROBABILITY_NOTE } from './advice.ts'
import { GradeDistribution } from './GradeDistribution.tsx'
import { IconLayers } from './icons.tsx'
import { ProbabilityBar } from './ProbabilityBar.tsx'

/** Task that carries the DR grade distribution (MODEL_INTERFACE: supporting detail of the `dr` task). */
const GRADE_TASK_KEY = 'dr'

export interface ConditionListProps {
  result: ModelResult
  /** Disease tasks (no `abnormal`), in display order (band, then probability). */
  diseases: TaskResult[]
  spec: ModelSpec | undefined
  /** Condition whose heatmap is on the image now (`heatmapShownFor`); null in the image only and original views. */
  heatmapKey: string | null
  /** Selects a condition's heatmap and switches the viewer to the heatmap view. */
  onShowHeatmap: (key: string) => void
  heatmapAvailable: boolean
}

export function ConditionList({ result, diseases, spec, heatmapKey, onShowHeatmap, heatmapAvailable }: ConditionListProps) {
  const headingId = useId()
  const heatmapHintId = useId()
  const rows = diseases
  const hasGradeRow = rows.some((t) => t.key === GRADE_TASK_KEY)
  return (
    <section aria-labelledby={headingId} data-testid="condition-list-section">
      <h4 id={headingId} className="text-base font-semibold">
        Conditions checked <span className="font-normal text-navy-600">({rows.length})</span>
      </h4>
      <p className="mt-1 text-sm leading-6 text-navy-600">{PROBABILITY_NOTE}</p>
      {heatmapAvailable ? (
        <p id={heatmapHintId} hidden>
          Shows this condition&apos;s heatmap on the image. One heatmap is shown at a time.
        </p>
      ) : null}
      <ul className="mt-3 divide-y divide-navy-100 rounded-xl border border-navy-100" data-testid="condition-list">
        {rows.map((t) => {
          const taskSpec = spec?.tasks.find((s) => s.key === t.key)
          return (
          <ConditionRow
            key={t.key}
            kind={result.kind}
            task={t}
            spec={taskSpec}
            severity={taskSpec ? headlineSeveritySplit(taskSpec, Array.isArray(spec?.datasets) ? spec.datasets : []) : null}
            grade={t.key === GRADE_TASK_KEY ? result.grade : null}
            qwk={spec?.grade?.metrics?.qwk ?? null}
            shown={heatmapKey === t.key}
            onShowHeatmap={heatmapAvailable ? () => onShowHeatmap(t.key) : undefined}
            heatmapHintId={heatmapHintId}
          />
          )
        })}
      </ul>
      {result.grade && !hasGradeRow ? (
        <GradeDistribution grade={result.grade} qwk={spec?.grade?.metrics?.qwk ?? null} className="mt-3" />
      ) : null}
    </section>
  )
}

interface ConditionRowProps {
  kind: ModelKind
  task: TaskResult
  spec: TaskSpec | undefined
  /** Sensitivity for mild and for moderate or worse DR on one test dataset (dr only), from the manifest. */
  severity: SeveritySplit | null
  grade: GradeResult | null
  qwk: number | null
  /** This condition's heatmap is the one drawn on the image. */
  shown: boolean
  onShowHeatmap?: () => void
  /** Id of the hidden description of the heatmap buttons. */
  heatmapHintId: string
}

function ConditionRow({ kind, task, spec, severity, grade, qwk, shown, onShowHeatmap, heatmapHintId }: ConditionRowProps) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const m = spec?.metrics ?? null
  const auc = formatMetric(m?.auc ?? null)
  const sensitivity = formatMetric(m?.sensitivity ?? null, 'percent')
  const hasCI = !!m?.auc_ci
  const reason = spec ? experimentalReasonText(spec) : null
  const counted = spec ? sensitivityCount(spec) : null
  // Without the count, the 95 percent range shows how uncertain the sensitivity is.
  const sensRange = counted ? null : formatPercentRange(m?.sensitivity_ci ?? null)
  // The reason quotes the sensitivity on one dataset: say that this one is across all test images.
  const acrossAll = !!spec && task.experimental && reasonQuotesDatasetSensitivity(spec)
  const details = modelsHref(kind, task.key)
  const flagged = task.band !== 'low'
  // What one image cannot show (e.g. glaucoma needs pressure, visual field and OCT tests), in the row when
  // flagged, without sentences about a Low result (they do not fit a Possible or Likely row).
  const limit = flagged ? imageLimitFor(conditionContent(kind, task.key)?.imageLimit, task.band) : null
  return (
    <li className="print-avoid-break p-3 sm:p-4" data-testid="condition-row" data-key={task.key} data-band={task.band}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-navy-950">
            <span className="mr-1.5">{task.name}</span>
            {task.experimental ? (
              <Badge tone="experimental" icon={<IconFlask size={12} />} title="Less reliable: see why" className="align-[0.1em]">
                Experimental
              </Badge>
            ) : null}
          </p>
          {task.experimental ? (
            // In the row itself (and in print), not only in the collapsed panel.
            <p className="mt-0.5 text-xs leading-5 text-violet-900" data-testid="experimental-why">
              Experimental: treat with extra caution.{' '}
              {reason ? `Why: ${reason}.` : 'The data for this condition are limited or less reliable.'}
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-lg font-bold text-navy-950 tabular-nums" data-testid="condition-p">
            {formatPercent(task.p, task.thresholds)}
          </span>
          <RiskBadge band={task.band} size="sm" />
        </div>
      </div>
      <ProbabilityBar p={task.p} band={task.band} thresholds={task.thresholds} className="mt-2" />
      {limit ? (
        <p className="mt-1 text-xs leading-5 text-navy-700" data-testid="image-limit">
          <span className="font-semibold text-navy-900">Keep in mind:</span> {limit}
        </p>
      ) : null}
      {!flagged && severity ? (
        <p className="mt-1 text-xs leading-5 text-navy-700" data-testid="severity-caveat">
          {severityCaveat(severity)}
        </p>
      ) : null}
      <div className="mt-0.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-navy-600">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {/* Short: test AUC and sensitivity; everything else is on the Models page (link). */}
          <span data-testid="condition-metrics">
            <span className="max-sm:hidden">Test </span>AUC: <span className={cn('font-medium', auc === 'pending' ? 'text-navy-500 italic' : 'text-navy-800')}>{auc}</span>
            {sensitivity !== 'pending' ? (
              <>
                , sensitivity{acrossAll ? ' across all test images' : ''}:{' '}
                <span className="font-medium text-navy-800">{sensitivity}</span>
                {counted ? (
                  <>
                    {' '}
                    ({formatCount(counted.found)} of {formatCount(counted.withCondition)}
                    {acrossAll ? ' with the condition' : ' test images with the condition'})
                  </>
                ) : sensRange ? (
                  <> (95% range {sensRange})</>
                ) : null}
              </>
            ) : null}
          </span>
          <Link to={details} className="no-print inline-flex min-h-8 items-center font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-900">
            Accuracy<span className="max-sm:hidden">&nbsp;details</span>
            <span className="sr-only"> for {task.name} on the Models page</span>
          </Link>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((o) => !o)}
            className="no-print inline-flex min-h-8 items-center gap-0.5 rounded-lg font-semibold text-brand-700 hover:text-brand-900"
          >
            About<span className="max-sm:hidden"> this condition</span>
            <IconChevronDown size={14} className={cn('transition-transform', open && 'rotate-180')} />
            <span className="sr-only">: {task.name}</span>
          </button>
        </div>
        {onShowHeatmap ? (
          // One of a set: the condition whose heatmap is drawn on the image is
          // pressed; in the "Image only" and "Original" views none is. The label
          // stays the same in both states (the pressed state carries the
          // meaning). Pressing any of them selects that heatmap, switches the
          // viewer back to the heatmap view and brings it into view, so a
          // pressed button stays pressed (one heatmap is always chosen).
          <button
            type="button"
            onClick={onShowHeatmap}
            aria-pressed={shown}
            aria-describedby={heatmapHintId}
            data-testid="show-heatmap"
            className={cn(
              'no-print inline-flex min-h-8 items-center gap-1 rounded-lg px-2 font-semibold transition-colors',
              shown
                ? 'bg-brand-700 text-white shadow-sm hover:bg-brand-800'
                : 'text-brand-700 ring-1 ring-brand-200 ring-inset hover:bg-brand-50',
            )}
          >
            {shown ? <IconCheckCircle size={14} /> : <IconLayers size={14} />}
            Show heatmap
            <span className="sr-only"> for {task.name}</span>
          </button>
        ) : null}
      </div>
      <div id={panelId} hidden={!open} className="no-print mt-1 space-y-2 rounded-lg bg-navy-50/70 p-3 text-sm leading-6 text-navy-700">
        {spec?.description ? <p>{spec.description}</p> : null}
        {task.experimental ? (
          <p className="text-violet-900">
            Because it is experimental, this condition is never shown as the main finding unless nothing else is
            flagged.
          </p>
        ) : null}
        <p className="text-xs text-navy-600">
          On test images: AUC {auc}
          {hasCI ? ` (95% range ${formatCI(m?.auc_ci ?? null)})` : ''}, sensitivity {sensitivity}, specificity{' '}
          {formatMetric(m?.specificity ?? null, 'percent')}
          {m?.test_sets && m.test_sets.length > 0 ? ` (${m.test_sets.join(', ')})` : ''}. Cut-offs, chosen on validation
          images: Possible from {thresholdPercent(task.thresholds.screen)}, Likely from {thresholdPercent(task.thresholds.high)}.
        </p>
        <p className="flex flex-wrap gap-x-4 gap-y-1">
          <Link to={conditionHref(kind, task.key)} className="font-semibold text-brand-700 underline underline-offset-2">
            Read more in the conditions guide
          </Link>
          <Link to={details} className="text-brand-700 underline underline-offset-2">
            How accurate is this?
          </Link>
        </p>
      </div>
      {grade && flagged ? <GradeDistribution grade={grade} qwk={qwk} className="mt-3" /> : null}
      {grade && !flagged ? (
        <p className="mt-2 text-xs leading-5 text-navy-600" data-testid="dr-grade-hidden">
          Severity grade not shown: it is only meaningful when diabetic retinopathy is flagged.
        </p>
      ) : null}
    </li>
  )
}
