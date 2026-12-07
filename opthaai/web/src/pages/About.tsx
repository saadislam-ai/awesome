/**
 * About OpthaAI: mission, creator credit, principles, data acknowledgements
 * with citations and the open source software it is built with.
 * By Dr. Saad Islam
 */
import { ExternalLink } from '../components/content/ExternalLink.tsx'
import { Container, PageHeader, Section } from '../components/layout/Container.tsx'
import { ButtonLink } from '../components/ui/Button.tsx'
import { IconArrowRight, IconEye, IconHeartPulse, IconLock, IconStethoscope } from '../components/ui/icons.tsx'
import { DATA_CITATIONS, SOFTWARE_CREDITS } from '../content/site.ts'
import { usePageMeta } from '../lib/usePageMeta.ts'

const PRINCIPLES = [
  {
    icon: <IconLock size={22} />,
    title: 'Private by design',
    text: 'Images are analyzed on the device and never uploaded. There are no accounts, cookies or analytics.',
  },
  {
    icon: <IconEye size={22} />,
    title: 'Transparent',
    text: 'Validation results, thresholds, datasets and limitations are published on the Models page, including results that are not good.',
  },
  {
    icon: <IconStethoscope size={22} />,
    title: 'Safety first',
    text: 'OpthaAI is a learning aid, not a diagnosis. Every result points people toward qualified eye care.',
  },
  {
    icon: <IconHeartPulse size={22} />,
    title: 'Free and open',
    text: 'Built on public research data and open source software, and free for anyone to use.',
  },
]

export default function About() {
  usePageMeta({
    title: 'About',
    description:
      'About OpthaAI, a free in-browser AI screening aid for retinal fundus photos and OCT scans, created by Dr. Saad Islam. Mission, data sources and open source credits.',
  })
  return (
    <>
      <PageHeader eyebrow="About" title="About OpthaAI" lead="By Dr. Saad Islam" />

      <Section className="pb-0 sm:pb-0">
        <Container>
          <div className="prose-opthaai">
            <h2 className="!mt-0">Our mission</h2>
            <p>
              Many eye diseases that cause permanent vision loss, such as diabetic retinopathy, glaucoma and
              age-related macular degeneration, develop silently and are treatable when they are found early. Retinal
              images hold a great deal of information, and AI research has shown that computers can learn to recognize
              many of these conditions in them.
            </p>
            <p>
              OpthaAI brings that research to anyone with a retinal fundus photo or an OCT scan, for free, while
              keeping every image on the user's own device. Its goal is to help people learn about their eyes and about
              eye disease, and to encourage timely visits to qualified eye care professionals, never to replace them.
            </p>
            <p>
              <strong>OpthaAI was created by Dr. Saad Islam.</strong>
            </p>
          </div>

          <h2 className="mt-12 text-2xl font-bold tracking-tight">Principles</h2>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2">
            {PRINCIPLES.map((p) => (
              <li key={p.title} className="flex gap-4 rounded-(--radius-card) border border-navy-100 bg-white p-5 shadow-card">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">{p.icon}</span>
                <span>
                  <span className="block font-semibold text-navy-950">{p.title}</span>
                  <span className="mt-1 block text-sm leading-6 text-navy-700">{p.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </Container>
      </Section>

      <Section id="data" aria-labelledby="data-title" className="pb-0 sm:pb-0">
        <Container>
          <h2 id="data-title" className="text-2xl font-bold tracking-tight">
            Open data acknowledgement
          </h2>
          <p className="mt-2 max-w-3xl text-navy-700">
            OpthaAI would not exist without the researchers, clinicians and patients who made these retinal image
            datasets publicly available. The models were trained and tested on them; image counts and how each was used
            are listed on the Models page. Listing a dataset does not imply that its authors endorse OpthaAI.
          </p>
          <ol className="mt-6 space-y-4">
            {DATA_CITATIONS.map((c) => (
              <li key={c.name} className="rounded-xl border border-navy-100 bg-white p-4 shadow-card sm:p-5">
                <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-semibold text-navy-950">{c.name}</span>
                  {c.license ? <span className="text-xs font-medium text-navy-600">License: {c.license}</span> : null}
                </p>
                <p className="mt-1 text-sm text-navy-700">{c.role}.</p>
                <p className="mt-2 text-sm leading-6 text-navy-800">{c.reference}</p>
                <p className="mt-2 text-sm">
                  <ExternalLink href={c.url}>{c.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</ExternalLink>
                </p>
              </li>
            ))}
          </ol>
          <p className="mt-4 max-w-3xl text-sm leading-6 text-navy-600">
            The Models page lists every dataset of the installed model version, with image counts per split. The
            image type check also learned from everyday photos (Imagenette), chest X-rays and photos of the front of
            the eye so that it can recognize images that are not of the retina.
          </p>
        </Container>
      </Section>

      <Section id="software" aria-labelledby="software-title" className="pb-0 sm:pb-0">
        <Container>
          <h2 id="software-title" className="text-2xl font-bold tracking-tight">
            Open source software
          </h2>
          <p className="mt-2 max-w-3xl text-navy-700">OpthaAI is built with these open source projects. Thank you to their maintainers.</p>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {SOFTWARE_CREDITS.map((s) => (
              <li key={s.name} className="rounded-xl border border-navy-100 bg-white p-4 shadow-card">
                <ExternalLink href={s.url}>{s.name}</ExternalLink>
                <p className="mt-1 text-sm text-navy-700">{s.role}</p>
                <p className="mt-1 text-xs text-navy-600">License: {s.license}</p>
              </li>
            ))}
          </ul>
        </Container>
      </Section>

      <Section>
        <Container>
          <div className="rounded-(--radius-card) bg-navy-950 p-6 text-navy-100 sm:p-8">
            <h2 className="text-2xl font-bold tracking-tight text-white">Try OpthaAI</h2>
            <p className="mt-2 max-w-2xl text-navy-200">
              Analyze a retinal fundus photo or OCT scan privately in your browser, or start with one of the sample
              images.
            </p>
            <p className="mt-1 text-sm font-medium text-brand-200">By Dr. Saad Islam</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <ButtonLink to="/analyze" rightIcon={<IconArrowRight size={16} />}>
                Analyze an image
              </ButtonLink>
              <ButtonLink to="/how-it-works" variant="outline">
                How it works
              </ButtonLink>
            </div>
          </div>
        </Container>
      </Section>
    </>
  )
}
