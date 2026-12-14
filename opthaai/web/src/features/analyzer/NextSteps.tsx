/**
 * Next steps for one result: advice for the overall band (or the urgency
 * advice of a flagged condition that needs care sooner than that, also when
 * it is a borderline finding on a Low result: then the glyph is not the
 * hollow Low one), the warning signs of every condition at Possible or above
 * whatever the overall band (symptoms that need same-day or emergency care;
 * on a Low result they belong to borderline findings; experimental
 * conditions keep their label), the emergency symptoms line and the "not a
 * diagnosis" disclaimer.
 *
 * Layout: a 1.5px ink rule above; the step (title with the highlighter) on
 * the left, the warning signs and the emergency line beside it on wide
 * screens (under it below 64rem and in print), and the disclaimer under both
 * with a thin rule across the full width. On screen the text never runs
 * wider than the 40rem reading measure, also in one column; print keeps the
 * full width of the page.
 * By Dr. Saad Islam
 */
import { Link } from 'react-router-dom'
import { BandIcon, BAND_STYLES } from '../../components/ui/RiskBadge.tsx'
import { cn } from '../../lib/cn.ts'
import { nameWithExperimental, type NextStep } from './advice.ts'
import { DISCLAIMER_TEXT, EMERGENCY_LINE } from './copy.ts'

export function NextSteps({ step }: { step: NextStep }) {
  const band = step.band
  // A borderline finding's own urgency on a Low result: never the hollow Low glyph.
  const iconBand = band === 'low' && step.condition ? 'possible' : band
  const s = BAND_STYLES[iconBand]
  const flagged = band === 'low' ? 'borderline finding' : 'flagged condition'
  return (
    <section
      aria-label="Next steps"
      className="print-avoid-break mt-12 border-t-[1.5px] border-ink pt-4"
      data-testid="next-steps"
      data-urgency={step.condition?.level ?? ''}
    >
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-10 print:block">
        <div className="min-w-0 max-w-[40rem] print:max-w-none">
          <p className="font-sans text-[0.9375rem] font-bold text-ink">Next step</p>
          {/* Hanging indent: the glyph (0.8em plus a 0.3em gap) sits in the indent, so a wrapped second line
              starts under the first line's text and the highlighter lines up. */}
          <h4 className="mt-2 mb-3 block pl-[1.1em] -indent-[1.1em] font-serif text-[1.625rem] leading-[1.3] font-[650] text-ink max-sm:text-[1.4375rem]">
            <BandIcon band={iconBand} className={cn('mr-[0.3em] inline h-[0.8em] w-[0.8em] align-[-0.02em]', s.text)} />
            <span className="hl">{step.title}</span>
          </h4>
          <p className="font-serif text-[1.125rem] leading-[1.6] max-sm:text-[1.0625rem]">{step.body}</p>
          {step.condition ? (
            <p className="no-print mt-3 font-sans text-[0.875rem]">
              <Link to={step.condition.href}>Conditions guide: {step.condition.name}</Link>
            </p>
          ) : null}
        </div>
        <div className="min-w-0 max-w-[40rem] print:mt-4 print:max-w-none">
          {step.warnings.length > 0 ? (
            <div className="print-exact border-l-[3px] border-risk-likely bg-paper-2 px-4 py-3" data-testid="warning-signs">
              <p className="font-sans text-base leading-snug font-bold text-ink">
                Warning signs of the {flagged}
                {step.warnings.length > 1 ? 's' : ''}
              </p>
              <p className="mt-1 font-serif text-base leading-[1.55]">Whatever the overall result, these need same-day or emergency care:</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 font-serif text-base leading-[1.55] marker:text-ink-3">
                {step.warnings.map((w) => (
                  <li key={w.key} data-key={w.key}>
                    <span className="font-[650]">{nameWithExperimental(w.name, w.experimental)}:</span> {w.text}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <p
            className={cn(
              'print-exact border-2 border-risk-likely bg-risk-likely-bg px-4 py-3 font-serif text-base leading-[1.55] text-ink',
              step.warnings.length > 0 && 'mt-4',
            )}
          >
            <strong className="font-sans font-bold text-risk-likely">Eye emergency?</strong> {EMERGENCY_LINE}
          </p>
        </div>
      </div>
      <div className="mt-6 border-t border-rule pt-3">
        <p className="max-w-[40rem] font-serif text-base leading-[1.55] print:max-w-none">
          <strong className="font-[650]">Screening aid, not a diagnosis.</strong> {DISCLAIMER_TEXT}{' '}
          <Link to="/disclaimer" className="no-print">
            Read the full disclaimer
          </Link>
        </p>
      </div>
    </section>
  )
}
