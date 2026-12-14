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
 *
 * Layout: a 1.5px ink rule above the list and thin rules between rows, no
 * boxes. Low rows are compact (the value and its band on one line, no tick
 * labels under the bar); flagged rows put the band under the value. A key
 * under the heading says what the three glyphs mean. The row whose heatmap is
 * on the image has an ink bar on its left.
 * By Dr. Saad Islam
 */
import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../../components/ui/Badge.tsx'
import { Button } from '../../components/ui/Button.tsx'
import { BandIcon, BAND_STYLES, RiskBadge } from '../../components/ui/RiskBadge.tsx'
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
import { BAND_LABEL, formatPercent, type Band } from '../../lib/math.ts'
import { cn } from '../../lib/cn.ts'
import { imageLimitFor, PROBABILITY_NOTE } from './advice.ts'
import { GradeDistribution } from './GradeDistribution.tsx'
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

/** A band word with its glyph, in the band colour (the key under the heading). */
function KeyBand({ band }: { band: Band }) {
  return (
    <span className={cn('inline-flex items-center gap-1 font-bold whitespace-nowrap', BAND_STYLES[band].text)}>
      <BandIcon band={band} />
      {BAND_LABEL[band]}
    </span>
  )
}

const Dot = () => (
  <span aria-hidden="true" className="px-1.5 text-ink-3">
    ·
  </span>
)

export function ConditionList({ result, diseases, spec, heatmapKey, onShowHeatmap, heatmapAvailable }: ConditionListProps) {
  const headingId = useId()
  const heatmapHintId = useId()
  const rows = diseases
  const hasGradeRow = rows.some((t) => t.key === GRADE_TASK_KEY)
  return (
    <section aria-labelledby={headingId} data-testid="condition-list-section">
      <h4 id={headingId} className="font-serif text-[1.5rem] leading-[1.25] font-semibold">
        Conditions checked <span className="font-sans text-base font-normal text-ink-3">({rows.length})</span>
      </h4>
      <p className="mt-2 max-w-[40rem] font-serif text-[0.9375rem] leading-[1.55] text-ink-2 print:max-w-none">{PROBABILITY_NOTE}</p>
      <p className="mt-2 max-w-[40rem] font-sans text-[0.875rem] leading-[1.6] text-ink-2 print:max-w-none">
        <KeyBand band="low" /> below its Possible cut-off
        <Dot /> <KeyBand band="possible" /> from Possible up to Likely
        <Dot /> <KeyBand band="likely" /> at or above Likely
      </p>
      {heatmapAvailable ? (
        <p id={heatmapHintId} hidden>
          Shows this condition&apos;s heatmap on the image. One heatmap is shown at a time.
        </p>
      ) : null}
      <ul className="mt-4 border-t-[1.5px] border-ink" data-testid="condition-list">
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
  // Low rows are compact: value and band on one line, no tick labels.
  const compact = !flagged
  // What one image cannot show (e.g. glaucoma needs pressure, visual field and OCT tests), in the row when
  // flagged, without sentences about a Low result (they do not fit a Possible or Likely row).
  const limit = flagged ? imageLimitFor(conditionContent(kind, task.key)?.imageLimit, task.band) : null
  return (
    <li
      className={cn(
        'print-avoid-break border-b border-rule',
        compact ? 'py-3' : 'py-4',
        shown && 'pl-3 shadow-[inset_3px_0_0_var(--color-ink)]',
      )}
      data-testid="condition-row"
      data-key={task.key}
      data-band={task.band}
    >
      <div className="flex items-baseline justify-between gap-4">
        <p className={cn('min-w-0 font-serif leading-[1.35] font-semibold', compact ? 'text-[1.0625rem]' : 'text-[1.125rem]')}>
          {task.name}
          {task.experimental ? (
            <>
              {' '}
              <Badge tone="experimental" title="Less reliable: see why" className="ml-1">
                Experimental
              </Badge>
            </>
          ) : null}
        </p>
        <p className={cn('shrink-0 text-right font-sans', compact && 'whitespace-nowrap')}>
          <span
            className={cn('font-bold tabular-nums', compact ? 'mr-2 text-[1.125rem]' : 'block text-[1.375rem] leading-[1.1]')}
            data-testid="condition-p"
          >
            {formatPercent(task.p, task.thresholds)}
          </span>
          <RiskBadge band={task.band} size="sm" />
        </p>
      </div>
      {task.experimental ? (
        // In the row itself (and in print), not only in the collapsed panel.
        <p className="mt-2 max-w-[40rem] font-serif text-[0.9375rem] leading-[1.55] text-exp print:max-w-none" data-testid="experimental-why">
          Experimental: treat with extra caution.{' '}
          {reason ? `Why: ${reason}.` : 'The data for this condition are limited or less reliable.'}
        </p>
      ) : null}
      <ProbabilityBar p={task.p} band={task.band} thresholds={task.thresholds} showLabels={!compact} className="mt-2" />
      {limit ? (
        <p className="mt-2 max-w-[40rem] font-serif text-[0.9375rem] leading-[1.55] text-ink-2 print:max-w-none" data-testid="image-limit">
          <strong className="font-[650] text-ink">Keep in mind:</strong> {limit}
        </p>
      ) : null}
      {!flagged && severity ? (
        <p className="mt-2 max-w-[40rem] font-serif text-[0.9375rem] leading-[1.55] text-ink-2 print:max-w-none" data-testid="severity-caveat">
          {severityCaveat(severity)}
        </p>
      ) : null}
      {/* Short: test AUC and sensitivity; everything else is on the Models page (the link right after it). */}
      <p className="mt-2 max-w-[40rem] font-sans text-[0.875rem] leading-normal text-ink-3 [text-wrap:wrap] print:max-w-none">
        <span data-testid="condition-metrics">
          Test AUC: <span className={auc === 'pending' ? 'italic' : undefined}>{auc}</span>
          {sensitivity !== 'pending' ? (
            <>
              , sensitivity{acrossAll ? ' across all test images' : ''}: {sensitivity}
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
          {/* A break opportunity before the link (it does not wrap inside), so only the link moves to the next line. */}{' '}
        </span>
        <Link to={details} className="no-print font-semibold whitespace-nowrap">
          Accuracy details
          <span className="sr-only"> for {task.name} on the Models page</span>
        </Link>
      </p>
      <div className="no-print mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
          className="disclose inline-flex min-h-8 items-center"
        >
          About this condition
          <span className="sr-only">: {task.name}</span>
        </button>
        {onShowHeatmap ? (
          // One of a set: the condition whose heatmap is drawn on the image is
          // pressed (filled blue); in the "Image only" and "Original" views none
          // is. The accessible name stays the same in both states (aria-pressed
          // carries the state); the pressed one adds a visible "(shown)" so it
          // does not read as an action still to take. Pressing any of them
          // selects that heatmap, switches the viewer back to the heatmap view
          // and brings it into view, so a pressed button stays pressed (one
          // heatmap is always chosen).
          <Button
            size="sm"
            variant="outline"
            onClick={onShowHeatmap}
            aria-pressed={shown}
            aria-describedby={heatmapHintId}
            data-testid="show-heatmap"
          >
            Show heatmap
            <span className="sr-only"> for {task.name}</span>
            {shown ? <span aria-hidden="true">(shown)</span> : null}
          </Button>
        ) : null}
      </div>
      <div
        id={panelId}
        hidden={!open}
        className="no-print mt-2 max-w-[40rem] space-y-2 border-l-2 border-rule pl-3 font-serif text-[0.9375rem] leading-[1.55] text-ink-2"
      >
        {spec?.description ? <p>{spec.description}</p> : null}
        {task.experimental ? (
          <p className="text-exp">
            Because it is experimental, this condition is never shown as the main finding unless nothing else is
            flagged.
          </p>
        ) : null}
        <p className="font-sans text-[0.8125rem] leading-normal text-ink-3">
          On test images: AUC {auc}
          {hasCI ? ` (95% range ${formatCI(m?.auc_ci ?? null)})` : ''}, sensitivity {sensitivity}, specificity{' '}
          {formatMetric(m?.specificity ?? null, 'percent')}
          {m?.test_sets && m.test_sets.length > 0 ? ` (${m.test_sets.join(', ')})` : ''}. Cut-offs, chosen on validation
          images: Possible from {thresholdPercent(task.thresholds.screen)}, Likely from {thresholdPercent(task.thresholds.high)}.
        </p>
        <p className="flex flex-wrap gap-x-4 gap-y-1 font-sans text-[0.875rem]">
          <Link to={conditionHref(kind, task.key)} className="font-semibold">
            Read more in the conditions guide
          </Link>
          <Link to={details}>How accurate is this?</Link>
        </p>
      </div>
      {grade && flagged ? <GradeDistribution grade={grade} qwk={qwk} className="mt-3" /> : null}
      {grade && !flagged ? (
        <p className="mt-2 max-w-[40rem] font-serif text-[0.875rem] leading-normal text-ink-2 print:max-w-none" data-testid="dr-grade-hidden">
          Severity grade not shown: it is only meaningful when diabetic retinopathy is flagged.
        </p>
      ) : null}
    </li>
  )
}
