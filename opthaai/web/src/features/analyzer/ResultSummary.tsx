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
 * green style, no green glyph and no "No strong signs" title; a Possible or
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
 * experimental summary score (manifest `experimental`) carries the label and
 * its reason, so a Low summary is never read as more reassuring than the
 * data support.
 *
 * Layout: one box (tinted in the band colour, a 5px rule on the left) with
 * labelled rows, like a structured abstract: the label in the sans on the
 * left (above the value on phones), the value on the right. No boxes inside
 * the box. On phones the box runs to the screen edges, and the supporting
 * rows ("In testing", "Read with care") use smaller type, so the next step
 * stays near the top.
 * By Dr. Saad Islam
 */
import { Link } from 'react-router-dom'
import { experimentalReasonText, type OverallOutcomes } from '../../components/content/modelCard.ts'
import { Badge } from '../../components/ui/Badge.tsx'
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

/** Rules above and below the "Needs attention" rows, in the colour of the box around them (literal class names for Tailwind). */
const ATTENTION_STYLE = {
  low: 'border-risk-possible',
  possible: 'border-risk-possible',
  likely: 'border-risk-likely',
} as const

/** One labelled row: the label column (10.5rem, so "Most notable finding:" fits on one line) and the value; stacked on phones. */
const ROW = 'grid gap-y-0.5 border-t border-ink/15 py-3 sm:grid-cols-[10.5rem_minmax(0,1fr)] sm:gap-x-6 print-avoid-break'
/** A supporting row: smaller and tighter on phones. */
const ROW_QUIET = cn(ROW, 'max-sm:py-2')
/** Row label: sans bold, sentence case, ends with a colon. */
const LABEL = 'font-sans text-[0.9375rem] leading-normal font-bold text-ink'
const LABEL_QUIET = cn(LABEL, 'max-sm:text-[0.8125rem]')
/** Reading value (serif). */
const VALUE = 'min-w-0 font-serif text-[1.0625rem] leading-[1.55] max-sm:text-base'
/** Sans value (numbers, test results). */
const VALUE_UI = 'min-w-0 font-sans text-[0.9375rem] leading-[1.55]'
const VALUE_UI_QUIET = cn(VALUE_UI, 'max-sm:text-[0.875rem] max-sm:leading-normal')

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
  // The glyph next to the finding: half for a borderline finding, full for a Likely one.
  const findingBand = attention?.borderline ? 'possible' : look
  return (
    <section
      aria-label="Overall result"
      data-testid="result-summary"
      data-band={band}
      data-attention={attention?.level ?? ''}
      className={cn(
        'print-exact border border-l-[5px] p-6 max-sm:-mx-5 max-sm:border-r-0 max-sm:px-5 max-sm:py-4',
        s.bg,
        s.border,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 print:break-after-avoid">
        <p className="font-sans text-[0.9375rem] font-bold text-ink">Overall result</p>
        <span className="inline-flex items-center gap-2 font-sans text-[0.9375rem] font-semibold text-ink-2">
          Overall band{' '}
          <span data-testid="overall-band">
            <RiskBadge band={band} size="lg" neutral={lowAttention} />
          </span>
        </span>
      </div>
      <h4
        className="mt-2 max-w-[34rem] font-serif text-[1.5rem] leading-[1.25] font-semibold max-sm:text-[1.3125rem] print:break-after-avoid"
        data-testid="overall-title"
      >
        {msg.title}
      </h4>

      <div className="mt-4">
        {attention ? (
          <div
            className={cn('border-y-[1.5px]', ATTENTION_STYLE[look])}
            data-testid="overall-attention"
            data-key={attention.key}
            data-level={attention.level}
          >
            <p className={cn(ROW, 'border-t-0')}>
              <span className={LABEL}>Needs attention:</span>{' '}
              <span className="min-w-0 font-sans text-[1.0625rem] leading-[1.45] font-semibold max-sm:text-base">
                <BandIcon
                  band={findingBand}
                  className={cn('mr-1.5 inline h-[0.95em] w-[0.95em] align-[-0.1em]', BAND_STYLES[findingBand].text)}
                />
                <span data-testid="attention-finding">{attention.finding}</span>
              </span>
            </p>
            <p className={ROW}>
              <span className={LABEL}>Next step:</span>{' '}
              <span className="min-w-0">
                <span className="hl font-serif text-[1.25rem] leading-snug font-[650]" data-testid="attention-next-step">
                  {attention.nextStep}
                </span>
              </span>
            </p>
          </div>
        ) : null}

        <div className={cn(ROW, attention && 'border-t-0')}>
          <span className={LABEL}>What it means:</span>{' '}
          <span className={VALUE} data-testid="overall-message">
            {msg.body}
          </span>
        </div>

        {howOften ? (
          <p className={ROW_QUIET} data-testid="overall-how-often">
            <span className={LABEL_QUIET}>In testing:</span>{' '}
            <span className={VALUE_UI_QUIET}>
              {howOften}{' '}
              <Link to={`/models#${kind}-overall`} className="no-print">
                How this was measured
              </Link>
            </span>
          </p>
        ) : null}

        {border ? (
          <p className={ROW} data-testid="borderline-findings">
            <span className={LABEL}>{border.heading}:</span>{' '}
            <span className={VALUE_UI}>
              <span data-testid="borderline-names" className="font-bold">
                {border.names}
              </span>
              . {border.body}
            </span>
          </p>
        ) : null}

        {abnormal ? (
          <div className={ROW} data-testid="abnormal-score">
            <span className={LABEL}>Summary score:</span>{' '}
            <div className="min-w-0 font-sans text-[0.9375rem] leading-[1.55]">
              <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span className="font-bold">{abnormal.name} score:</span>{' '}
                <span className="text-[1.375rem] leading-none font-bold tabular-nums" data-testid="abnormal-p">
                  {formatPercent(abnormal.p, abnormal.thresholds)}
                </span>{' '}
                <span>
                  ({BAND_LABEL[abnormal.band]}
                  {summary.raisedByCondition ? ' on its own' : ''})
                </span>{' '}
                {abnormal.experimental ? (
                  <Badge tone="experimental" title="Less reliable: see why">
                    Experimental
                  </Badge>
                ) : null}
              </p>
              <ProbabilityBar
                p={abnormal.p}
                band={abnormal.band}
                thresholds={abnormal.thresholds}
                neutral={lowAttention}
                className="mt-2 max-w-[42rem]"
              />
              {abnormal.experimental ? (
                <p className="mt-2 text-exp max-sm:text-[0.875rem] max-sm:leading-normal" data-testid="abnormal-experimental">
                  Experimental summary score: treat it with extra caution. {reason ? `Why: ${reason}. ` : ''}
                  {abnormal.band === 'low'
                    ? 'A Low score does not rule out eye disease. Each condition below is also checked on its own.'
                    : 'Each condition below is also checked on its own.'}
                </p>
              ) : null}
              {raised ? (
                <p className="mt-2 text-ink" data-testid="summary-disagreement">
                  {raised}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        {headline ? (
          <p className={cn(ROW, 'font-serif text-[1.0625rem] leading-[1.55] max-sm:text-base')} data-testid="headline-finding">
            <span className={LABEL}>Most notable finding:</span> {headline.name}, {formatPercent(headline.p, headline.thresholds)} (
            {BAND_LABEL[headline.band]}
            {headline.band === 'possible' ? ', borderline' : ''}
            {headline.experimental ? ', experimental' : ''}).
          </p>
        ) : (
          <p className={cn(ROW, 'font-serif text-[1.0625rem] leading-[1.55] max-sm:text-base')}>
            <span className={LABEL}>Most notable finding:</span> No individual condition reached its Possible cut-off.
          </p>
        )}

        <div className={cn(ROW_QUIET, 'pb-0')}>
          <span className={LABEL_QUIET}>Read with care:</span>{' '}
          <div className="min-w-0">
            <p className={cn(VALUE_UI_QUIET, 'text-ink-2')} data-testid="percentage-meaning">
              The percentages are the AI&apos;s estimates, calibrated on research images with their own mix of healthy and
              diseased eyes. They are not your chance of having a condition. On each bar, P marks where Possible starts and
              L where Likely starts.
            </p>
            <p className={cn(VALUE_UI_QUIET, 'mt-2 text-ink')} data-testid="children-note">
              {CHILDREN_LINE}
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
