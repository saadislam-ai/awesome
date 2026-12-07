/**
 * Summary at the top of a result: the overall band (lib/results.ts: the band
 * of the "any abnormality" score, raised to Likely when any single condition
 * is Likely; a condition in its Possible band is a borderline finding and
 * does not raise it) with its plain-language message (overallMessageFor).
 * When one finding makes the next step more urgent than the advice of the
 * overall band (any band), the top never reads softer than that advice: it
 * says that one finding needs attention, names it (a borderline one as
 * uncertain), and gives the next step's title and time frame (the same
 * NextStep the card shows further down). On a Low result it then has no
 * green style, no green check and no "No strong signs" title; a Possible or
 * Likely result keeps its own colours. When the manifest has them, how often
 * that result came up on test images of eyes without and with a condition.
 * Then the borderline findings (on a Low result: what a Low result with each
 * of them meant on the test images, from that condition's own manifest
 * numbers; on every band: when to have them checked, the next step's time
 * frame), the
 * "abnormal" (any abnormality) score on its own clearly labelled row (with
 * the Likely condition that raised the overall band, if any), the most
 * notable flagged condition (non-experimental first), a one-line reminder
 * that the percentages are model estimates, not the reader's chance of
 * having a condition, and that the models are not for children. An
 * experimental summary score (manifest `experimental`) carries the badge and
 * its reason, so a Low summary is never read as more reassuring than the
 * data support.
 * By Dr. Saad Islam
 */
import { Link } from 'react-router-dom'
import { experimentalReasonText, type OverallOutcomes } from '../../components/content/modelCard.ts'
import { Badge } from '../../components/ui/Badge.tsx'
import { IconFlask } from '../../components/ui/icons.tsx'
import { BandIcon, BAND_STYLES, RiskBadge } from '../../components/ui/RiskBadge.tsx'
import type { ModelKind, TaskSpec } from '../../lib/manifest.ts'
import { formatPercent, BAND_LABEL } from '../../lib/math.ts'
import type { ResultSummary as Summary } from '../../lib/results.ts'
import { cn } from '../../lib/cn.ts'
import { borderlineNote, overallFrequencyText, overallMessageFor, raisedByText, type NextStep } from './advice.ts'
import { CHILDREN_LINE } from './copy.ts'
import { ProbabilityBar } from './ProbabilityBar.tsx'

export interface ResultSummaryProps {
  summary: Summary
  /** The next step of this result (nextStepFor, with the DR grade): the top and the borderline note follow its urgency on every band. */
  step: NextStep
  /** Manifest entry of the summary ("abnormal") task, for its experimental reason. */
  abnormalSpec?: TaskSpec
  /** Model of the result (wording of the test images: photos or scans; Models page link). */
  kind?: ModelKind
  /** Test outcomes of the overall result from the manifest (`overallOutcomes`); none: no "how often" lines. */
  overall?: OverallOutcomes | null
}

/** Left edge and ring of the "Needs attention" panel, in the colours of the box around it (literal class names for Tailwind). */
const ATTENTION_STYLE = {
  low: 'border-risk-possible ring-risk-possible-border',
  possible: 'border-risk-possible ring-risk-possible-border',
  likely: 'border-risk-likely ring-risk-likely-border',
} as const

export function ResultSummary({ summary, step, abnormalSpec, kind = 'fundus', overall = null }: ResultSummaryProps) {
  const band = summary.overallBand
  const msg = overallMessageFor(summary, step)
  const attention = msg.attention
  // A Low result with a borderline finding that needs attention: the borderline (amber) style, never the green one.
  // Possible and Likely keep their own (amber, red) style.
  const lowAttention = !!attention && band === 'low'
  const look = lowAttention ? 'possible' : band
  const s = BAND_STYLES[look]
  const abnormal = summary.abnormal
  const headline = summary.headline
  const reason = abnormal?.experimental && abnormalSpec ? experimentalReasonText(abnormalSpec) : null
  const howOften = overallFrequencyText(kind, band, overall)
  const border = borderlineNote(kind, summary, overall, step)
  const raised = raisedByText(summary)
  return (
    <section
      aria-label="Overall result"
      data-testid="result-summary"
      data-band={band}
      data-attention={attention?.level ?? ''}
      className={cn('print-exact print-avoid-break rounded-xl border p-4 sm:p-5', s.bg, s.border)}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={cn('shrink-0', s.text)}>
            <BandIcon band={look} size={26} />
          </span>
          <p className="text-sm font-semibold tracking-wide text-navy-700 uppercase">Overall result</p>
        </div>
        <span data-testid="overall-band">
          <RiskBadge band={band} size="lg" neutral={lowAttention} />
        </span>
      </div>
      <h4 className="mt-2 text-lg leading-snug font-semibold sm:text-xl" data-testid="overall-title">
        {msg.title}
      </h4>
      {attention ? (
        <div
          className={cn('mt-3 rounded-lg border-l-4 bg-white p-3 ring-1', ATTENTION_STYLE[look])}
          data-testid="overall-attention"
          data-key={attention.key}
          data-level={attention.level}
        >
          <p className="text-[0.95rem] leading-6 text-navy-900">
            <span className="font-semibold">Needs attention:</span> <span data-testid="attention-finding">{attention.finding}</span>
          </p>
          <p className="mt-1 text-[0.95rem] leading-6 text-navy-900">
            <span className="font-semibold">Next step:</span>{' '}
            <span className="font-semibold text-navy-950" data-testid="attention-next-step">
              {attention.nextStep}
            </span>
          </p>
        </div>
      ) : null}
      <p className="mt-2 text-[0.95rem] leading-7 text-navy-800" data-testid="overall-message">
        {msg.body}
      </p>
      {howOften ? (
        <p className="mt-2 text-sm leading-6 text-navy-800" data-testid="overall-how-often">
          {howOften}{' '}
          <Link to={`/models#${kind}-overall`} className="no-print font-semibold text-brand-700 underline underline-offset-2">
            How this was measured
          </Link>
        </p>
      ) : null}
      {border ? (
        <div className="mt-3 rounded-lg bg-white/70 p-3 ring-1 ring-navy-900/10" data-testid="borderline-findings">
          <p className="text-sm text-navy-900">
            <span className="font-semibold">{border.heading}:</span>{' '}
            <span data-testid="borderline-names">{border.names}</span>
          </p>
          <p className="mt-1 text-sm leading-6 text-navy-800">{border.body}</p>
        </div>
      ) : null}
      {abnormal ? (
        <div className="mt-3 rounded-lg bg-white/70 p-3 ring-1 ring-navy-900/10" data-testid="abnormal-score">
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-navy-800">
            <span className="font-semibold text-navy-900">{abnormal.name} score:</span>
            <span className="text-xl leading-none font-bold text-navy-950 tabular-nums" data-testid="abnormal-p">
              {formatPercent(abnormal.p, abnormal.thresholds)}
            </span>
            <span>
              ({BAND_LABEL[abnormal.band]}
              {summary.raisedByCondition ? ' on its own' : ''})
            </span>
            {abnormal.experimental ? (
              <Badge tone="experimental" icon={<IconFlask size={12} />} title="Less reliable: see why" className="self-center">
                Experimental
              </Badge>
            ) : null}
          </p>
          <ProbabilityBar p={abnormal.p} band={abnormal.band} thresholds={abnormal.thresholds} className="mt-2" />
          {abnormal.experimental ? (
            <p className="mt-1 text-xs leading-5 text-violet-900" data-testid="abnormal-experimental">
              Experimental summary score: treat it with extra caution. {reason ? `Why: ${reason}. ` : ''}
              {abnormal.band === 'low'
                ? 'A Low score does not rule out eye disease. Each condition below is also checked on its own.'
                : 'Each condition below is also checked on its own.'}
            </p>
          ) : null}
          {raised ? (
            <p className="mt-1 text-sm leading-6 text-navy-800" data-testid="summary-disagreement">
              {raised}
            </p>
          ) : null}
        </div>
      ) : null}
      {headline ? (
        <p className="mt-3 text-sm text-navy-800" data-testid="headline-finding">
          <span className="font-semibold">Most notable finding:</span> {headline.name}, {formatPercent(headline.p, headline.thresholds)} (
          {BAND_LABEL[headline.band]}
          {headline.band === 'possible' ? ', borderline' : ''}
          {headline.experimental ? ', experimental' : ''}).
        </p>
      ) : (
        <p className="mt-3 text-sm text-navy-800">No individual condition reached its Possible cut-off.</p>
      )}
      <p className="mt-2 text-xs leading-5 text-navy-700" data-testid="percentage-meaning">
        The percentages are the AI&apos;s estimates, calibrated on research images with their own mix of healthy and
        diseased eyes. They are not your chance of having a condition. On each bar, P marks where Possible starts and L
        where Likely starts.
      </p>
      <p className="mt-1 text-xs leading-5 font-medium text-navy-800" data-testid="children-note">
        {CHILDREN_LINE}
      </p>
    </section>
  )
}
