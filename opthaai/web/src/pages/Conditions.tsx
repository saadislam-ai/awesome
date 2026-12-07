/**
 * Eye conditions guide: one section per manifest task (both models), with
 * id anchors equal to the task keys (OCT tasks that share a fundus key use
 * "oct-<key>"). Texts live in src/content/conditions.ts.
 * By Dr. Saad Islam
 */
import { useEffect, useRef, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { EmergencyNotice, MedicalDisclaimer } from '../components/common/SafetyNotices.tsx'
import { conditionEntries, MODEL_KINDS, MODALITY_GROUP_LABEL, type ConditionEntry } from '../components/content/conditionList.ts'
import { ExternalLink } from '../components/content/ExternalLink.tsx'
import { modelsHref, severitySentence } from '../components/content/modelCard.ts'
import { Container, PageHeader, Section } from '../components/layout/Container.tsx'
import { Badge } from '../components/ui/Badge.tsx'
import { ButtonLink } from '../components/ui/Button.tsx'
import { Callout, type CalloutTone } from '../components/ui/Callout.tsx'
import {
  IconAlertOctagon,
  IconAlertTriangle,
  IconArrowRight,
  IconCpu,
  IconEye,
  IconFlask,
  IconImage,
  IconInfo,
  IconPhone,
} from '../components/ui/icons.tsx'
import { CONDITIONS_CONTENT_UPDATED, URGENCY_LABEL, type ConditionSource, type UrgencyLevel } from '../content/conditions.ts'
import { useManifest } from '../lib/manifest.ts'
import { ROUTE_META } from '../components/seo/routeMeta.ts'
import { usePageMeta } from '../lib/usePageMeta.ts'

const URGENCY_TONE: Record<UrgencyLevel, CalloutTone> = {
  routine: 'neutral',
  soon: 'warning',
  prompt: 'warning',
  urgent: 'danger',
  emergency: 'danger',
}

const URGENCY_ICON: Record<UrgencyLevel, ReactNode> = {
  routine: <IconInfo />,
  soon: <IconAlertTriangle />,
  prompt: <IconAlertTriangle />,
  urgent: <IconAlertOctagon />,
  emergency: <IconPhone />,
}

export default function Conditions() {
  usePageMeta(ROUTE_META['/conditions'])
  const { manifest } = useManifest()
  const { hash } = useLocation()
  const groups = MODEL_KINDS.map((kind) => ({ kind, entries: conditionEntries(manifest, kind) }))

  // Deep links (/conditions#glaucoma) on a fresh page load: the sections are
  // rendered by React after the browser tried to scroll to the fragment, so
  // scroll here. Scroll again when the manifest arrives (badges can shift the
  // layout a little), unless the reader has scrolled since.
  const lastAuto = useRef<{ hash: string; y: number } | null>(null)
  useEffect(() => {
    if (!hash) return
    const el = document.getElementById(decodeURIComponent(hash.slice(1)))
    if (!el) return
    const prev = lastAuto.current
    if (prev && prev.hash === hash && Math.abs(window.scrollY - prev.y) > 4) return
    el.scrollIntoView({ behavior: 'instant', block: 'start' })
    lastAuto.current = { hash, y: window.scrollY }
  }, [hash, manifest])

  return (
    <>
      <PageHeader
        eyebrow="Learn"
        title="Eye conditions guide"
        lead="A plain-language guide to every condition OpthaAI looks for: what it is, common symptoms, who is at risk, how it is diagnosed and treated, and how soon to see a professional."
      >
        <div className="mb-6 max-w-3xl space-y-1 text-sm leading-6 text-navy-600" data-testid="conditions-updated">
          <p className="font-semibold text-navy-800">Content last updated: {CONDITIONS_CONTENT_UPDATED}</p>
          <p>
            Each condition ends with sources for further reading: public patient information from organizations such
            as the US National Eye Institute, the American Academy of Ophthalmology, the NHS and RNIB. These
            organizations are not connected with OpthaAI and have not reviewed this guide.
          </p>
        </div>
        <nav aria-label="Conditions in this guide" className="grid gap-6 md:grid-cols-2">
          {groups.map(({ kind, entries }) => (
            <div key={kind}>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-navy-900">
                {kind === 'fundus' ? <IconEye size={16} className="text-brand-700" /> : <IconImage size={16} className="text-brand-700" />}
                {MODALITY_GROUP_LABEL[kind]}
              </h2>
              <ul className="mt-2 flex flex-wrap gap-2">
                {entries.map((c) => (
                  <li key={c.anchor}>
                    <a
                      href={`#${c.anchor}`}
                      className="inline-flex min-h-9 items-center rounded-full border border-navy-200 bg-white px-3 text-sm font-medium text-navy-800 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-900"
                    >
                      {c.name}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </PageHeader>

      <Section className="pb-4 sm:pb-6">
        <Container className="grid gap-4 lg:grid-cols-2">
          <EmergencyNotice compact />
          <MedicalDisclaimer />
        </Container>
      </Section>

      {groups.map(({ kind, entries }) => (
        <Section key={kind} aria-labelledby={`group-${kind}`} className="pt-6 sm:pt-8">
          <Container>
            <div className="flex items-center gap-3 border-b border-navy-100 pb-4">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                {kind === 'fundus' ? <IconEye size={22} /> : <IconImage size={22} />}
              </span>
              <div>
                <h2 id={`group-${kind}`} className="text-2xl font-bold tracking-tight">
                  {MODALITY_GROUP_LABEL[kind]}
                </h2>
                <p className="text-sm text-navy-600">
                  {kind === 'fundus'
                    ? 'Conditions the fundus model estimates from a color photograph of the back of the eye.'
                    : 'Conditions the OCT model estimates from a cross-sectional scan of the macula.'}
                </p>
              </div>
            </div>
            <div className="mt-8 space-y-8">
              {entries.map((c) => (
                <ConditionSection key={c.anchor} entry={c} />
              ))}
            </div>
          </Container>
        </Section>
      ))}

      <Section>
        <Container>
          <div className="rounded-(--radius-card) border border-brand-100 bg-brand-50 p-6 sm:p-8">
            <h2 className="text-2xl font-bold tracking-tight">Have a retinal photo or OCT scan?</h2>
            <p className="mt-2 max-w-2xl text-navy-700">
              OpthaAI can give an AI estimate for these conditions privately in your browser. It is a learning
              aid, not a diagnosis: share any concern with an eye care professional.
            </p>
            <ButtonLink to="/analyze" className="mt-5" rightIcon={<IconArrowRight size={16} />}>
              Analyze an image
            </ButtonLink>
          </div>
        </Container>
      </Section>
    </>
  )
}

function Field({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h4 className="text-sm font-semibold tracking-wide text-navy-950 uppercase">{title}</h4>
      <div className="mt-2 text-[0.95rem] leading-7 text-navy-800">{children}</div>
    </div>
  )
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5 marker:text-navy-400">
      {items.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ul>
  )
}

/** Public patient information for further reading (links checked when added). */
function Sources({ sources, name }: { sources: ConditionSource[]; name: string }) {
  return (
    <div className="lg:col-span-2" data-testid="condition-sources">
      <h4 className="text-sm font-semibold tracking-wide text-navy-950 uppercase">
        Sources<span className="sr-only"> for {name}</span>
      </h4>
      <ul className="mt-2 space-y-1.5 text-sm leading-6 text-navy-700">
        {sources.map((s) => (
          <li key={s.url}>
            {s.publisher}: <ExternalLink href={s.url}>{s.title}</ExternalLink>
            {s.note ? <span> ({s.note})</span> : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

function ConditionSection({ entry }: { entry: ConditionEntry }) {
  const c = entry.content
  const titleId = `${entry.anchor}-title`
  return (
    <article
      id={entry.anchor}
      aria-labelledby={titleId}
      className="rounded-(--radius-card) border border-navy-100 bg-white shadow-card"
    >
      <header className="border-b border-navy-100 p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand" icon={entry.kind === 'fundus' ? <IconEye size={12} /> : <IconImage size={12} />}>
            {entry.kind === 'fundus' ? 'Fundus photo' : 'OCT scan'}
          </Badge>
          {entry.experimental ? (
            <Badge tone="experimental" icon={<IconFlask size={12} />}>
              Experimental estimate
            </Badge>
          ) : null}
          {c?.urgency.level === 'emergency' ? (
            <Badge tone="danger" icon={<IconAlertOctagon size={12} />}>
              Emergency
            </Badge>
          ) : null}
        </div>
        <h3 id={titleId} className="mt-3 text-2xl font-bold tracking-tight">
          {entry.name}
        </h3>
        {c?.aka?.length ? <p className="mt-1 text-sm text-navy-600">Also called: {c.aka.join(', ')}</p> : null}
        <p className="mt-3 max-w-3xl text-lg leading-8 text-navy-700">{entry.summary}</p>
        {entry.experimental ? (
          <p className="mt-3 max-w-3xl text-sm leading-6 text-violet-900">
            Experimental estimate: treat it with extra caution.{' '}
            {entry.experimentalReason
              ? `Why: ${entry.experimentalReason}.`
              : 'The data for this condition are limited or less reliable.'}{' '}
            <Link to={modelsHref(entry.kind, entry.key)} className="font-semibold underline underline-offset-2">
              See the test results<span className="sr-only"> for {entry.name}</span>
            </Link>
            .
          </p>
        ) : null}
      </header>

      {c ? (
        <div className="grid gap-8 p-5 sm:p-7 lg:grid-cols-2">
          <Field title="What it is">
            {c.whatItIs.map((p) => (
              <p key={p} className="mb-3 last:mb-0">
                {p}
              </p>
            ))}
          </Field>
          <Field title="Symptoms">
            <Bullets items={c.symptoms} />
            {c.symptomsNote ? <p className="mt-2 font-medium text-navy-900">{c.symptomsNote}</p> : null}
          </Field>
          <Field title="Risk factors">
            <Bullets items={c.riskFactors} />
          </Field>
          <Field title="How it is diagnosed">
            <p>{c.diagnosis}</p>
          </Field>
          <Field title="Treatment overview">
            <p>{c.treatment}</p>
          </Field>
          <Field title="What the AI looks for">
            <p>{c.aiLooksFor}</p>
            {c.imageLimit ? (
              <p className="mt-2 flex gap-2 text-sm leading-6 text-navy-700">
                <IconCpu size={16} className="mt-1 shrink-0 text-navy-500" />
                <span>
                  <span className="font-semibold text-navy-900">Limit: </span>
                  {c.imageLimit}
                </span>
              </p>
            ) : null}
            {entry.severity ? (
              <p className="mt-2 text-sm leading-6 text-navy-700" data-testid="guide-severity">
                <span className="font-semibold text-navy-900">Mild versus more advanced disease: </span>
                {severitySentence(entry.severity)}
              </p>
            ) : null}
          </Field>
          <Callout
            tone={URGENCY_TONE[c.urgency.level]}
            icon={URGENCY_ICON[c.urgency.level]}
            title={`How urgent: ${URGENCY_LABEL[c.urgency.level]}`}
            className="lg:col-span-2"
          >
            <p>{c.urgency.text}</p>
          </Callout>
          {c.sources?.length ? <Sources sources={c.sources} name={entry.name} /> : null}
        </div>
      ) : (
        <div className="p-5 sm:p-7">
          <p className="text-[0.95rem] leading-7 text-navy-800">
            A detailed guide for this condition is not available yet. Please ask an eye care professional about it.
          </p>
        </div>
      )}
    </article>
  )
}
