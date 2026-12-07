/**
 * Per-condition results, sorted by band then probability (the order of
 * summarizeResult, so a flagged condition never sits below a Low one even
 * though thresholds differ per condition): name, probability, bar with
 * threshold markers, risk band (color + icon + text), "experimental" tag,
 * validation AUC from the manifest ("pending" when null), an expandable
 * description with a link to the conditions guide, and a button to show the
 * condition's heatmap. The DR severity distribution sits under diabetic
 * retinopathy.
 * By Dr. Saad Islam
 */
import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../../components/ui/Badge.tsx'
import { RiskBadge } from '../../components/ui/RiskBadge.tsx'
import { IconChevronDown, IconFlask } from '../../components/ui/icons.tsx'
import type { GradeResult, ModelResult, TaskResult } from '../../lib/inference-protocol.ts'
import { conditionHref } from '../../content/conditions.ts'
import { experimentalReason } from '../../components/content/modelCard.ts'
import { formatCI, formatMetric, type ModelKind, type ModelSpec, type TaskSpec } from '../../lib/manifest.ts'
import { formatPercent } from '../../lib/math.ts'
import { cn } from '../../lib/cn.ts'
import { PROBABILITY_NOTE } from './advice.ts'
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
  camKey: string | null
  onShowHeatmap: (key: string) => void
  heatmapAvailable: boolean
}

export function ConditionList({ result, diseases, spec, camKey, onShowHeatmap, heatmapAvailable }: ConditionListProps) {
  const headingId = useId()
  const rows = diseases
  const hasGradeRow = rows.some((t) => t.key === GRADE_TASK_KEY)
  return (
    <section aria-labelledby={headingId} data-testid="condition-list-section">
      <h4 id={headingId} className="text-base font-semibold">
        Conditions checked <span className="font-normal text-navy-600">({rows.length})</span>
      </h4>
      <p className="mt-1 text-sm leading-6 text-navy-600">{PROBABILITY_NOTE}</p>
      <ul className="mt-3 divide-y divide-navy-100 rounded-xl border border-navy-100" data-testid="condition-list">
        {rows.map((t) => (
          <ConditionRow
            key={t.key}
            kind={result.kind}
            task={t}
            spec={spec?.tasks.find((s) => s.key === t.key)}
            grade={t.key === GRADE_TASK_KEY ? result.grade : null}
            qwk={spec?.grade?.metrics?.qwk ?? null}
            selected={camKey === t.key}
            onShowHeatmap={heatmapAvailable ? () => onShowHeatmap(t.key) : undefined}
          />
        ))}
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
  grade: GradeResult | null
  qwk: number | null
  selected: boolean
  onShowHeatmap?: () => void
}

function ConditionRow({ kind, task, spec, grade, qwk, selected, onShowHeatmap }: ConditionRowProps) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const m = spec?.metrics ?? null
  const auc = formatMetric(m?.auc ?? null)
  const hasCI = !!m?.auc_ci
  const reason = spec ? experimentalReason(spec) : null
  return (
    <li className="print-avoid-break p-3 sm:p-4" data-testid="condition-row" data-key={task.key} data-band={task.band}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-navy-950">
            <span className="mr-1.5">{task.name}</span>
            {task.experimental ? (
              <Badge tone="experimental" icon={<IconFlask size={12} />} title="Limited or less reliable validation data" className="align-[0.1em]">
                Experimental
              </Badge>
            ) : null}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-lg font-bold text-navy-950 tabular-nums" data-testid="condition-p">
            {formatPercent(task.p)}
          </span>
          <RiskBadge band={task.band} size="sm" />
        </div>
      </div>
      <ProbabilityBar p={task.p} band={task.band} thresholds={task.thresholds} className="mt-2" />
      <div className="mt-0.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-navy-600">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            <span className="max-sm:hidden">Validation </span>AUC: <span className={cn('font-medium', auc === 'pending' ? 'text-navy-500 italic' : 'text-navy-800')}>{auc}</span>
            {hasCI ? <span className="text-navy-500"> (95% CI {formatCI(m?.auc_ci ?? null)})</span> : null}
          </span>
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
          <button
            type="button"
            onClick={onShowHeatmap}
            aria-pressed={selected}
            className={cn(
              'no-print inline-flex min-h-8 items-center gap-1 rounded-lg px-2 font-semibold transition-colors',
              selected ? 'bg-brand-50 text-brand-800 ring-1 ring-brand-200' : 'text-brand-700 hover:bg-brand-50',
            )}
          >
            <IconLayers size={14} />
            {selected ? 'Heatmap shown' : 'Show heatmap'}
            <span className="sr-only"> for {task.name}</span>
          </button>
        ) : null}
      </div>
      <div id={panelId} hidden={!open} className="no-print mt-1 space-y-2 rounded-lg bg-navy-50/70 p-3 text-sm leading-6 text-navy-700">
        {spec?.description ? <p>{spec.description}</p> : null}
        {task.experimental ? (
          <p className="text-violet-900">
            Experimental: the model has limited or less reliable validation data for this condition
            {reason ? ` (${reason})` : ''}, so the estimate is less reliable and is never shown as the main finding
            unless nothing else is flagged.
          </p>
        ) : null}
        <p className="text-xs text-navy-600">
          Validation: AUC {auc}
          {hasCI ? ` (95% CI ${formatCI(m?.auc_ci ?? null)})` : ''}, sensitivity {formatMetric(m?.sensitivity ?? null, 'percent')},
          specificity {formatMetric(m?.specificity ?? null, 'percent')}
          {m?.test_sets && m.test_sets.length > 0 ? `, test sets: ${m.test_sets.join(', ')}` : ''}. Thresholds: screening{' '}
          {formatPercent(task.thresholds.screen)}, high {formatPercent(task.thresholds.high)}.
        </p>
        <p className="flex flex-wrap gap-x-4 gap-y-1">
          <Link to={conditionHref(kind, task.key)} className="font-semibold text-brand-700 underline underline-offset-2">
            Read more in the conditions guide
          </Link>
          <Link to="/models" className="text-brand-700 underline underline-offset-2">
            How accurate is this?
          </Link>
        </p>
      </div>
      {grade ? <GradeDistribution grade={grade} qwk={qwk} className="mt-3" /> : null}
    </li>
  )
}
