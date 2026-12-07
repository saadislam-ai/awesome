/**
 * Next steps for one result: advice for the overall band (or the urgency
 * advice of a flagged condition that needs care sooner than that, also when
 * it is a borderline finding on a Low result: then the icon is not the
 * reassuring Low check mark), the warning signs of every condition at
 * Possible or above whatever the overall band (symptoms that need same-day
 * or emergency care; on a Low result they belong to borderline findings;
 * experimental conditions keep their label),
 * the emergency symptoms note and the "not a diagnosis" disclaimer.
 * By Dr. Saad Islam
 */
import { Link } from 'react-router-dom'
import { BandIcon, BAND_STYLES } from '../../components/ui/RiskBadge.tsx'
import { IconPhone, IconStethoscope } from '../../components/ui/icons.tsx'
import { cn } from '../../lib/cn.ts'
import { nameWithExperimental, type NextStep } from './advice.ts'
import { DISCLAIMER_TEXT, EMERGENCY_LINE } from './copy.ts'

export function NextSteps({ step }: { step: NextStep }) {
  const band = step.band
  // A borderline finding's own urgency on a Low result: never the green check mark.
  const iconBand = band === 'low' && step.condition ? 'possible' : band
  const s = BAND_STYLES[iconBand]
  const flagged = band === 'low' ? 'borderline finding' : 'flagged condition'
  return (
    <section
      aria-label="Next steps"
      className="print-avoid-break space-y-3"
      data-testid="next-steps"
      data-urgency={step.condition?.level ?? ''}
    >
      <div className="rounded-xl border border-navy-100 bg-white p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
            <IconStethoscope size={20} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold tracking-wide text-navy-700 uppercase">Next step</p>
            <h4 className={cn('mt-0.5 flex items-start gap-1.5 text-lg leading-snug font-semibold', s.text)}>
              <BandIcon band={iconBand} size={18} className="mt-[0.2em] shrink-0" />
              <span className="text-navy-950">{step.title}</span>
            </h4>
            <p className="mt-1 text-[0.95rem] leading-7 text-navy-800">{step.body}</p>
            {step.warnings.length > 0 ? (
              <div className="mt-3 rounded-lg bg-navy-50 p-3 ring-1 ring-navy-100" data-testid="warning-signs">
                <p className="text-sm font-semibold text-navy-950">
                  Warning signs of the {flagged}
                  {step.warnings.length > 1 ? 's' : ''}
                </p>
                <p className="text-sm leading-6 text-navy-700">Whatever the overall result, these need same-day or emergency care:</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-6 text-navy-800">
                  {step.warnings.map((w) => (
                    <li key={w.key} data-key={w.key}>
                      <span className="font-semibold text-navy-950">{nameWithExperimental(w.name, w.experimental)}:</span> {w.text}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {step.condition ? (
              <p className="no-print mt-1 text-sm">
                <Link to={step.condition.href} className="font-semibold text-brand-700 underline underline-offset-2">
                  Conditions guide: {step.condition.name}
                </Link>
              </p>
            ) : null}
          </div>
        </div>
      </div>
      <div className="print-exact flex items-start gap-3 rounded-xl border border-risk-likely-border bg-risk-likely-bg p-4 text-sm leading-6 text-navy-900">
        <IconPhone size={20} className="mt-0.5 shrink-0 text-risk-likely" />
        <p>
          <strong className="font-semibold text-risk-likely">Eye emergency?</strong> {EMERGENCY_LINE}
        </p>
      </div>
      <p className="text-sm leading-6 text-navy-700">
        <strong className="font-semibold text-navy-900">Screening aid, not a diagnosis.</strong> {DISCLAIMER_TEXT}{' '}
        <Link to="/disclaimer" className="no-print font-semibold text-brand-700 underline underline-offset-2">
          Read the full disclaimer
        </Link>
      </p>
    </section>
  )
}
