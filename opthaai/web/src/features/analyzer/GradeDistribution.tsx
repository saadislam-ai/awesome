/**
 * Diabetic retinopathy severity distribution (fundus model only): the five
 * grades from `manifest.models.fundus.grade.labels`, shown as supporting
 * detail of the diabetic retinopathy estimate. A quiet grey block with an ink
 * rule on the left; the most likely grade is bold with an ink bar.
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
    <div data-testid="dr-grade" className={cn('print-exact print-avoid-break border-l-2 border-ink bg-paper-2 px-4 py-3', className)}>
      <p className="font-sans text-[0.9375rem] leading-snug font-bold text-ink">Diabetic retinopathy severity (supporting detail)</p>
      <p className="mt-1 font-sans text-[0.875rem] text-ink-2">
        Most likely grade: <strong className="font-bold text-ink">{grade.labels[top]}</strong> ({formatPercent(grade.probs[top])})
      </p>
      <ol className="mt-2 space-y-1">
        {grade.labels.map((label, i) => {
          const p = grade.probs[i] ?? 0
          const isTop = i === top
          return (
            <li
              key={label}
              className={cn(
                'grid grid-cols-[8.5rem_1fr_3rem] items-center gap-3 font-sans text-[0.875rem] sm:grid-cols-[9.5rem_1fr_3rem]',
                isTop ? 'font-bold text-ink' : 'text-ink-2',
              )}
            >
              <span className="truncate">{label}</span>
              <span aria-hidden="true" className="relative h-2">
                <span
                  className={cn('absolute inset-y-0 left-0 min-w-0.5', isTop ? 'bg-ink' : 'bg-ink-3')}
                  style={{ width: `${Math.max(0, Math.min(1, p)) * 100}%` }}
                />
              </span>
              <span className="text-right tabular-nums">{formatPercent(p)}</span>
            </li>
          )
        })}
      </ol>
      <p className="mt-2 font-serif text-[0.875rem] leading-normal text-ink-2">
        Estimated distribution over the five standard grades (they add up to 100%). It supports, but does not replace,
        the diabetic retinopathy estimate above. The grade was learned only from photos graded for diabetic
        retinopathy, so it is unreliable for other eye diseases. Grading agreement with experts on test images (quadratic weighted kappa):{' '}
        {formatMetric(qwk ?? null)}.
      </p>
    </div>
  )
}
