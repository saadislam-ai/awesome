/**
 * Diabetic retinopathy severity distribution (fundus model only): the five
 * grades from `manifest.models.fundus.grade.labels`, shown as supporting
 * detail of the diabetic retinopathy estimate.
 * By Dr. Saad Islam
 */
import type { GradeResult } from '../../lib/inference-protocol.ts'
import { formatMetric } from '../../lib/manifest.ts'
import { formatPercent } from '../../lib/math.ts'
import { cn } from '../../lib/cn.ts'

export interface GradeDistributionProps {
  grade: GradeResult
  /** Quadratic weighted kappa on the test images, from the manifest (null: pending). */
  qwk?: number | null
  className?: string
}

export function GradeDistribution({ grade, qwk, className }: GradeDistributionProps) {
  const top = grade.top
  return (
    <div
      data-testid="dr-grade"
      className={cn('print-avoid-break rounded-xl border border-navy-100 bg-navy-50/60 p-3 sm:p-4', className)}
    >
      <p className="text-sm font-semibold text-navy-950">Diabetic retinopathy severity (supporting detail)</p>
      <p className="mt-0.5 text-sm text-navy-700">
        Most likely grade: <strong className="font-semibold text-navy-950">{grade.labels[top]}</strong> (
        {formatPercent(grade.probs[top])})
      </p>
      <ol className="mt-2.5 space-y-1.5">
        {grade.labels.map((label, i) => {
          const p = grade.probs[i] ?? 0
          const isTop = i === top
          return (
            <li key={label} className="grid grid-cols-[8.5rem_1fr_2.75rem] items-center gap-2 text-xs sm:grid-cols-[9.5rem_1fr_3rem] sm:text-sm">
              <span className={cn('truncate', isTop ? 'font-semibold text-navy-950' : 'text-navy-700')}>{label}</span>
              <span aria-hidden="true" className="print-exact relative h-2 overflow-hidden rounded-full bg-navy-100">
                <span
                  className={cn('absolute inset-y-0 left-0 rounded-full', isTop ? 'bg-navy-700' : 'bg-navy-400')}
                  style={{ width: `${Math.max(0, Math.min(1, p)) * 100}%` }}
                />
              </span>
              <span className={cn('text-right tabular-nums', isTop ? 'font-semibold text-navy-950' : 'text-navy-700')}>
                {formatPercent(p)}
              </span>
            </li>
          )
        })}
      </ol>
      <p className="mt-2.5 text-xs leading-5 text-navy-600">
        Estimated distribution over the five standard grades (they add up to 100%). It supports, but does not replace,
        the diabetic retinopathy estimate above. The grade was learned only from photos graded for diabetic
        retinopathy, so it is unreliable for other eye diseases. Grading agreement with experts on test images (quadratic weighted kappa):{' '}
        {formatMetric(qwk ?? null)}.
      </p>
    </div>
  )
}
