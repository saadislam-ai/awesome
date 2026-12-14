/**
 * Eye conditions guide: one article per manifest task (both models), with
 * id anchors equal to the task keys (OCT tasks that share a fundus key use
 * "oct-<key>"). Texts live in src/content/conditions.ts.
 * Layout: page intro with the update note in the margin, the safety notices,
 * a contents list per image type, then each condition under a ruled top
 * edge with its fields as italic subheadings. No cards, no icons.
 * By Dr. Saad Islam
 */
import { useEffect, useRef, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { EmergencyNotice, MedicalDisclaimer } from '../components/common/SafetyNotices.tsx'
import {
  conditionEntries,
  MODEL_KINDS,
  MODALITY_GROUP_LABEL,
  type ConditionEntry,
} from '../components/content/conditionList.ts'
import { ExternalLink } from '../components/content/ExternalLink.tsx'
import { modelsHref, severitySentence } from '../components/content/modelCard.ts'
import { Container, PageIntro } from '../components/layout/Container.tsx'
import { Noted } from '../components/layout/Noted.tsx'
import { Badge } from '../components/ui/Badge.tsx'
import { CONDITIONS_CONTENT_UPDATED, URGENCY_LABEL, type ConditionSource } from '../content/conditions.ts'
import { useManifest } from '../lib/manifest.ts'
import { ROUTE_META } from '../components/seo/routeMeta.ts'
import { usePageMeta } from '../lib/usePageMeta.ts'

const GROUP_NOTE = {
  fundus: 'Conditions the fundus model estimates from a color photograph of the back of the eye.',
  oct: 'Conditions the OCT model estimates from a cross-sectional scan of the macula.',
} as const

/** Contents and condition-name links: ink text, grey underline. */
const INK_LINK = 'text-ink decoration-rule-strong hover:text-ink hover:decoration-ink'

export default function Conditions() {
  usePageMeta(ROUTE_META['/conditions'])
  const { manifest } = useManifest()
  const { hash } = useLocation()
  const groups = MODEL_KINDS.map((kind) => ({
    kind,
    entries: conditionEntries(manifest, kind),
  }))

  // Deep links (/conditions#glaucoma) on a fresh page load: the sections are
  // rendered by React after the browser tried to scroll to the fragment, so
  // scroll here. Scroll again when the manifest arrives (labels can shift the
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
    <Container className="pb-20">
      <PageIntro title="Eye conditions guide">
        <Noted
          note={
            <div data-testid="conditions-updated">
              <p className="font-sans text-[0.875rem] font-bold text-ink">
                Content last updated: {CONDITIONS_CONTENT_UPDATED}
              </p>
              <p>
                Each condition ends with sources for further reading: public patient information from organizations such
                as the US National Eye Institute, the American Academy of Ophthalmology, the NHS and RNIB. These
                organizations are not connected with OpthaAI and have not reviewed this guide.
              </p>
            </div>
          }
        >
          <p className="type-lead">
            A plain-language guide to every condition OpthaAI looks for: what it is, common symptoms, who is at risk,
            how it is diagnosed and treated, and how soon to see a professional.
          </p>
          <div className="mt-8 space-y-4">
            <EmergencyNotice compact />
            <MedicalDisclaimer />
          </div>
        </Noted>
      </PageIntro>

      <nav aria-label="Conditions in this guide" className="mt-14 grid gap-x-12 gap-y-10 sm:grid-cols-2">
        {groups.map(({ kind, entries }) => (
          <div key={kind} className="self-start">
            <h2 className="pb-2 font-sans text-base leading-snug font-bold text-ink">
              {MODALITY_GROUP_LABEL[kind]} <span className="font-normal text-ink-3">({entries.length})</span>
            </h2>
            <ol className="border-t-[1.5px] border-b-[1.5px] border-ink">
              {entries.map((c) => (
                <li
                  key={c.anchor}
                  className="border-t border-rule py-2 font-serif text-base leading-snug first:border-t-0"
                >
                  <a href={`#${c.anchor}`} className={INK_LINK}>
                    {c.name}
                  </a>
                  {c.experimental ? (
                    <>
                      {' '}
                      <Badge tone="experimental" className="ml-1">
                        Experimental
                      </Badge>
                    </>
                  ) : null}
                </li>
              ))}
            </ol>
          </div>
        ))}
      </nav>

      {groups.map(({ kind, entries }) => (
        <section key={kind} aria-labelledby={`group-${kind}`} className="mt-20">
          <h2 id={`group-${kind}`} className="type-h1 max-w-[40rem]">
            {MODALITY_GROUP_LABEL[kind]}
          </h2>
          <p className="mt-3 max-w-[40rem] type-small">{GROUP_NOTE[kind]}</p>
          {entries.map((c) => (
            <ConditionSection key={c.anchor} entry={c} />
          ))}
        </section>
      ))}

      <p className="mt-20 max-w-[40rem] border-t-[1.5px] border-ink pt-4">
        Have a retinal photo or OCT scan? <Link to="/analyze">Analyze an image</Link>. The models give an estimate for
        each of these conditions, privately in your browser. It is a way to learn, not a diagnosis: share any concern
        with an eye care professional.
      </p>
    </Container>
  )
}

function Field({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className="mt-8">
      <h4 className="type-h3">{title}</h4>
      <div className="mt-2">{children}</div>
    </div>
  )
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="bullets">
      {items.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ul>
  )
}

/**
 * Public patient information for further reading (links checked when added).
 * Sits in the margin beside the condition on wide screens, after it on phones.
 */
function Sources({ sources, name }: { sources: ConditionSource[]; name: string }) {
  return (
    <div data-testid="condition-sources">
      <h4 className="font-sans text-[0.875rem] leading-snug font-bold text-ink">
        Sources<span className="sr-only"> for {name}</span>
      </h4>
      <ul className="mt-1">
        {sources.map((s) => (
          <li key={s.url} className="mt-2">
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
    <article id={entry.anchor} aria-labelledby={titleId} className="mt-14 scroll-mt-4 border-t-[1.5px] border-ink pt-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 id={titleId} className="type-h2">
          {entry.name}
        </h3>
        {entry.experimental ? <Badge tone="experimental">Experimental estimate</Badge> : null}
        {c?.urgency.level === 'emergency' ? <Badge tone="danger">Emergency</Badge> : null}
      </div>
      <p className="mt-1 type-meta text-ink-3">
        {entry.kind === 'fundus' ? 'Fundus photo' : 'OCT scan'}
        {c?.aka?.length ? <> · Also called: {c.aka.join(', ')}</> : null}
      </p>
      <Noted
        className="mt-4"
        noteClassName="max-lg:mt-8"
        note={c?.sources?.length ? <Sources sources={c.sources} name={entry.name} /> : undefined}
      >
        <p className="text-[1.125rem] leading-[1.55]">{entry.summary}</p>
        {entry.experimental ? (
          <p className="mt-3 font-serif text-[0.9375rem] leading-normal text-exp">
            Experimental estimate: treat it with extra caution.{' '}
            {entry.experimentalReason
              ? `Why: ${entry.experimentalReason}.`
              : 'The data for this condition are limited or less reliable.'}{' '}
            <Link
              to={modelsHref(entry.kind, entry.key)}
              className="text-exp decoration-exp/50 hover:text-exp hover:decoration-exp"
            >
              See the test results
              <span className="sr-only"> for {entry.name}</span>
            </Link>
            .
          </p>
        ) : null}

        {c ? (
          <>
            <Field title="What it is">
              {c.whatItIs.map((p) => (
                <p key={p} className="mt-3 first:mt-0">
                  {p}
                </p>
              ))}
            </Field>
            <Field title="Symptoms">
              <Bullets items={c.symptoms} />
              {c.symptomsNote ? <p className="mt-3 font-semibold">{c.symptomsNote}</p> : null}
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
            <Field title="What the model looks for">
              <p>{c.aiLooksFor}</p>
              {c.imageLimit ? (
                <p className="mt-3 type-small">
                  <span className="font-semibold text-ink">Limit: </span>
                  {c.imageLimit}
                </p>
              ) : null}
              {entry.severity ? (
                <p className="mt-3 type-small" data-testid="guide-severity">
                  <span className="font-semibold text-ink">Mild versus more advanced disease: </span>
                  {severitySentence(entry.severity)}
                </p>
              ) : null}
            </Field>
            <Field
              title={
                <>
                  How urgent: <span className="font-[650] not-italic">{URGENCY_LABEL[c.urgency.level]}</span>
                </>
              }
            >
              <p>{c.urgency.text}</p>
            </Field>
          </>
        ) : (
          <p className="mt-6">
            A detailed guide for this condition is not available yet. Please ask an eye care professional about it.
          </p>
        )}
      </Noted>
    </article>
  )
}
