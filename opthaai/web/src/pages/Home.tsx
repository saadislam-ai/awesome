/**
 * Home: hero with the analyzer entry point (UploadHero), how it works,
 * conditions screened for (from the manifest), privacy promise, test
 * results snapshot (from the manifest), audience, FAQ and the safety strip.
 * By Dr. Saad Islam
 */
import { Link } from 'react-router-dom'
import { EmergencyNotice, MedicalDisclaimer } from '../components/common/SafetyNotices.tsx'
import { conditionEntries, MODEL_KINDS, MODALITY_GROUP_LABEL } from '../components/content/conditionList.ts'
import {
  experimentalReasonText,
  formatAucRange,
  gateMetrics,
  gradeMetrics,
  headlineSeveritySplit,
  severitySetName,
  type SeveritySplit,
} from '../components/content/modelCard.ts'
import { StatTile } from '../components/content/StatTile.tsx'
import { Container, Section } from '../components/layout/Container.tsx'
import { Accordion } from '../components/ui/Disclosure.tsx'
import { Badge } from '../components/ui/Badge.tsx'
import { ButtonLink } from '../components/ui/Button.tsx'
import { Callout } from '../components/ui/Callout.tsx'
import {
  IconArrowRight,
  IconCheckCircle,
  IconChevronRight,
  IconCpu,
  IconEye,
  IconFlask,
  IconImage,
  IconLock,
  IconShield,
  IconStethoscope,
  IconUpload,
  IconX,
} from '../components/ui/icons.tsx'
import { faqItems } from '../content/faq.tsx'
import { AUDIENCE_FOR, AUDIENCE_NOT_FOR } from '../content/site.ts'
import { UploadHero } from '../features/analyzer/UploadHero.tsx'
import {
  abnormalTask,
  diseaseTasks,
  formatBytes,
  formatMetric,
  totalDownloadBytes,
  useManifest,
  type Manifest,
  type ModelKind,
  type TaskSpec,
} from '../lib/manifest.ts'
import { usePageMeta } from '../lib/usePageMeta.ts'

export default function Home() {
  usePageMeta({})
  const { manifest } = useManifest()
  return (
    <>
      <Hero />
      <Steps />
      <ConditionsOverview manifest={manifest} />
      <PrivacyPromise manifest={manifest} />
      <TestResultsSnapshot manifest={manifest} />
      <Audience />
      <Faq manifest={manifest} />
      <SafetyStrip />
    </>
  )
}

/**
 * Faint concentric rings evoking a retina, purely decorative.
 *
 * Drawn only in the two-column hero (lg and up), inside the analyzer column
 * (behind its card) and sized from that column's width W: the svg is 2W
 * wide, its centre sits 0.2W beyond the column's top-right corner and the
 * outer ring (radius 190/400 of 2W, so 0.95W) ends 0.25W inside the
 * column's left edge. The rings never reach the grid gap or the heading,
 * whatever the viewport width. In the one-column layout (below lg) the
 * heading runs across the full width, so there is no free space for them
 * and they are not drawn.
 */
function HeroBackdrop() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-testid="hero-backdrop"
      className="pointer-events-none absolute top-0 right-0 hidden aspect-square w-[200%] translate-x-[60%] -translate-y-[60%] text-brand-200 opacity-50 lg:block"
      viewBox="0 0 400 400"
      fill="none"
    >
      {[190, 150, 112, 78, 48].map((r, i) => (
        <circle key={r} cx="200" cy="200" r={r} stroke="currentColor" strokeWidth={i === 0 ? 1 : 1.5} />
      ))}
      <circle cx="200" cy="200" r="20" fill="currentColor" opacity="0.5" />
    </svg>
  )
}

function Hero() {
  return (
    <section
      aria-labelledby="hero-title"
      className="relative overflow-hidden border-b border-navy-100 bg-gradient-to-b from-navy-50 via-white to-white"
    >
      <Container
        size="xl"
        className="relative grid gap-8 py-10 sm:py-16 lg:grid-cols-[1.1fr_1fr] lg:grid-rows-[1fr_auto_auto_1fr] lg:gap-x-14 lg:gap-y-0 lg:py-20"
      >
        {/* Mobile order: headline, analyzer, trust points. Desktop: text left, analyzer right. */}
        <div className="lg:col-start-1 lg:row-start-2">
          <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-800">
            <IconEye size={16} /> Free AI eye screening aid
          </p>
          <h1 id="hero-title" className="text-4xl leading-tight font-bold tracking-tight sm:text-5xl sm:leading-[1.1]">
            Private AI screening for retinal photos and OCT scans
          </h1>
          <p className="mt-3 text-base font-semibold text-brand-800">By Dr. Saad Islam</p>
          <p className="mt-5 max-w-xl text-lg leading-8 text-navy-700">
            Upload a retinal fundus photograph or an OCT B-scan and see AI estimates for diabetic retinopathy,
            glaucoma, age-related macular degeneration and other eye conditions. The AI runs inside your browser, so
            your image never leaves your device.
          </p>
        </div>
        <div className="relative w-full lg:col-start-2 lg:row-span-4 lg:row-start-1 lg:max-w-xl lg:self-center lg:justify-self-end">
          <HeroBackdrop />
          <UploadHero className="relative" />
        </div>
        <div className="lg:col-start-1 lg:row-start-3">
          <ul className="grid gap-3 text-sm font-medium text-navy-800 sm:grid-cols-3 lg:mt-7">
            <li className="flex items-center gap-2">
              <IconLock size={18} className="shrink-0 text-brand-700" /> Never uploaded
            </li>
            <li className="flex items-center gap-2">
              <IconCpu size={18} className="shrink-0 text-brand-700" /> Runs on your device
            </li>
            <li className="flex items-center gap-2">
              <IconShield size={18} className="shrink-0 text-brand-700" /> Free, no sign-up
            </li>
          </ul>
          <p className="mt-7 flex items-start gap-2 rounded-xl border border-risk-possible-border bg-risk-possible-bg px-3.5 py-2.5 text-sm leading-6 text-navy-900">
            <IconStethoscope size={18} className="mt-0.5 shrink-0 text-risk-possible" />
            <span>
              <strong className="font-semibold">Educational screening aid, not a diagnosis.</strong> Results can be
              wrong. Always consult a qualified eye care professional.
            </span>
          </p>
        </div>
      </Container>
    </section>
  )
}

function SectionHeading({ id, eyebrow, title, lead }: { id: string; eyebrow: string; title: string; lead?: string }) {
  return (
    <div className="max-w-2xl">
      <p className="text-sm font-semibold tracking-wide text-brand-700 uppercase">{eyebrow}</p>
      <h2 id={id} className="mt-2 text-3xl font-bold tracking-tight">
        {title}
      </h2>
      {lead ? <p className="mt-3 text-lg leading-8 text-navy-700">{lead}</p> : null}
    </div>
  )
}

const STEPS = [
  {
    icon: <IconUpload size={22} />,
    title: 'Add your image',
    text: 'Choose a color retinal fundus photo or an OCT B-scan from your eye clinic. A quick check confirms which kind of image it is.',
  },
  {
    icon: <IconCpu size={22} />,
    title: 'AI runs on your device',
    text: 'The AI model runs inside your browser with WebAssembly. Your image is processed locally and is never uploaded.',
  },
  {
    icon: <IconStethoscope size={22} />,
    title: 'Understand the result',
    text: 'See an AI estimate (a percentage and a Low, Possible or Likely band) for each condition, a heatmap and clear next steps.',
  },
]

function Steps() {
  return (
    <Section aria-labelledby="steps-title">
      <Container size="xl">
        <SectionHeading id="steps-title" eyebrow="How it works" title="Three simple steps" />
        <ol className="mt-10 grid gap-5 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="relative rounded-(--radius-card) border border-navy-100 bg-white p-6 shadow-card">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700">{s.icon}</span>
                <span className="text-sm font-semibold text-navy-500">Step {i + 1}</span>
              </div>
              <h3 className="mt-4 text-lg font-semibold">{s.title}</h3>
              <p className="mt-2 text-[0.95rem] leading-7 text-navy-700">{s.text}</p>
            </li>
          ))}
        </ol>
        <p className="mt-8">
          <Link
            to="/how-it-works"
            className="inline-flex items-center gap-1.5 font-semibold text-brand-700 underline decoration-brand-300 underline-offset-4 hover:decoration-brand-700"
          >
            Learn how the analysis works <IconArrowRight size={16} />
          </Link>
        </p>
      </Container>
    </Section>
  )
}

function ConditionsOverview({ manifest }: { manifest: Manifest | null }) {
  return (
    <Section aria-labelledby="conditions-title" className="border-y border-navy-100 bg-navy-50/50">
      <Container size="xl">
        <SectionHeading
          id="conditions-title"
          eyebrow="What it screens for"
          title="Conditions OpthaAI looks for"
          lead="Each condition gets its own independent estimate. Select one to read a plain-language guide: what it is, symptoms, treatment and how urgent it is."
        />
        <div className="mt-10 grid gap-10 lg:grid-cols-[1.6fr_1fr]">
          {MODEL_KINDS.map((kind) => (
            <ConditionGroup key={kind} kind={kind} manifest={manifest} />
          ))}
        </div>
        <p className="mt-8 flex items-start gap-2 text-sm leading-6 text-navy-700">
          <IconFlask size={18} className="mt-0.5 shrink-0 text-violet-700" />
          <span>
            A condition is marked <strong className="font-semibold">experimental</strong> when its data are thin (for
            example few images with the condition, or a single data source) or it does clearly worse on any one test
            dataset. Its estimates are less reliable; the Models page says why for each one.
          </span>
        </p>
      </Container>
    </Section>
  )
}

function ConditionGroup({ kind, manifest }: { kind: ModelKind; manifest: Manifest | null }) {
  const entries = conditionEntries(manifest, kind)
  const headingId = `conditions-${kind}`
  return (
    <div>
      <h3 id={headingId} className="flex items-center gap-2 text-lg font-semibold">
        {kind === 'fundus' ? <IconEye size={20} className="text-brand-700" /> : <IconImage size={20} className="text-brand-700" />}
        {MODALITY_GROUP_LABEL[kind]}
        <span className="text-sm font-medium text-navy-600">({entries.length})</span>
      </h3>
      <ul aria-labelledby={headingId} className={kind === 'fundus' ? 'mt-4 grid gap-3 sm:grid-cols-2' : 'mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-1'}>
        {entries.map((c) => (
          <li key={c.key}>
            <Link
              to={c.href}
              className="group flex h-full items-start justify-between gap-3 rounded-xl border border-navy-100 bg-white p-4 shadow-card transition-shadow hover:shadow-card-hover"
            >
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-navy-950 group-hover:text-brand-800">{c.name}</span>
                  {c.experimental ? (
                    <Badge tone="experimental" icon={<IconFlask size={12} />}>
                      Experimental
                    </Badge>
                  ) : null}
                </span>
                <span className="mt-1 line-clamp-2 text-sm leading-6 text-navy-600">{c.summary}</span>
              </span>
              <IconChevronRight size={18} className="mt-0.5 shrink-0 text-navy-400 group-hover:text-brand-700" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

function PrivacyPromise({ manifest }: { manifest: Manifest | null }) {
  const size = manifest ? formatBytes(totalDownloadBytes(manifest)) : null
  const points = [
    {
      icon: <IconLock size={20} />,
      title: 'Your image never leaves your device',
      text: 'It is opened and analyzed by your own browser. Nothing is sent to a server, so there is nothing for us to store, sell or leak.',
    },
    {
      icon: <IconShield size={20} />,
      title: 'No account, no cookies, no tracking',
      text: 'There is no sign-up and no analytics. Results disappear when you close the page unless you save or print them yourself.',
    },
    {
      icon: <IconCpu size={20} />,
      title: 'The AI comes to you',
      text: `Your browser downloads the AI engine and models once${size ? ` (about ${size} in total)` : ''} and keeps them in its cache, so later analyses start faster.`,
    },
  ]
  return (
    <section aria-labelledby="privacy-title" className="bg-navy-950 py-14 text-navy-100 sm:py-20">
      <Container size="xl">
        <div className="max-w-2xl">
          <p className="text-sm font-semibold tracking-wide text-brand-300 uppercase">Privacy promise</p>
          <h2 id="privacy-title" className="mt-2 text-3xl font-bold tracking-tight text-white">
            Private by design, not by policy
          </h2>
          <p className="mt-3 text-lg leading-8 text-navy-200">
            Eye images are health data. OpthaAI is built so that your image is never uploaded in the first place.
          </p>
        </div>
        <ul className="mt-10 grid gap-5 md:grid-cols-3">
          {points.map((p) => (
            <li key={p.title} className="rounded-(--radius-card) border border-navy-800 bg-navy-900/60 p-6">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-900/70 text-brand-200">{p.icon}</span>
              <h3 className="mt-4 text-lg font-semibold text-white">{p.title}</h3>
              <p className="mt-2 text-[0.95rem] leading-7 text-navy-200">{p.text}</p>
            </li>
          ))}
        </ul>
        <p className="mt-8">
          <Link
            to="/privacy"
            className="inline-flex items-center gap-1.5 font-semibold text-brand-200 underline decoration-brand-500 underline-offset-4 hover:text-white"
          >
            Read the privacy page <IconArrowRight size={16} />
          </Link>
        </p>
      </Container>
    </section>
  )
}

/** AUC with its 95 percent range as "AUC, 95% range 0.998 to 1.000", or the plain meaning when there is no range. */
function aucNote(ci: [number, number] | null | undefined): string {
  const range = formatAucRange(ci)
  return range ? `AUC, 95% range ${range}` : 'AUC (area under the ROC curve)'
}

/** Label of a summary score tile, with the Experimental badge when the manifest marks the task experimental. */
function summaryLabel(text: string, task: TaskSpec | undefined) {
  return (
    <>
      {text}
      {task?.experimental ? (
        <Badge tone="experimental" icon={<IconFlask size={12} />}>
          Experimental
        </Badge>
      ) : null}
    </>
  )
}

/** Note of a summary score tile: the AUC range and, when experimental, why. */
function summaryNote(task: TaskSpec | undefined): string {
  const note = aucNote(task?.metrics?.auc_ci)
  if (!task?.experimental) return note
  const why = experimentalReasonText(task)
  return `${note}. Experimental${why ? `: ${why.charAt(0).toLowerCase()}${why.slice(1)}` : ''}.`
}

/** "On the external Messidor-2 test set, the diabetic retinopathy AUC was 0.840; ..." */
function severityLine(split: SeveritySplit): string {
  const pct = (v: number) => `${Math.round(v * 100)}%`
  const auc = split.auc !== null ? `, the diabetic retinopathy AUC was ${formatMetric(split.auc, 'decimal', 3)};` : ','
  return `On ${severitySetName(split)}${split.external ? ' (not used for training)' : ''}${auc} ${pct(split.referable.value)} of the photos with moderate or worse diabetic retinopathy were flagged, but only ${pct(split.mild.value)} of those with mild (early) diabetic retinopathy.`
}

function TestResultsSnapshot({ manifest }: { manifest: Manifest | null }) {
  const fundus = manifest?.models.fundus
  const oct = manifest?.models.oct
  const fAbn = fundus ? abnormalTask(fundus) : undefined
  const oAbn = oct ? abnormalTask(oct) : undefined
  const grade = fundus ? gradeMetrics(fundus) : null
  const gate = manifest ? gateMetrics(manifest) : null
  const drTask = fundus?.tasks.find((t) => t.key === 'dr')
  const drSplit = fundus && drTask ? headlineSeveritySplit(drTask, Array.isArray(fundus.datasets) ? fundus.datasets : []) : null

  const rows = manifest
    ? MODEL_KINDS.flatMap((kind) =>
        diseaseTasks(manifest.models[kind])
          .filter((t) => !t.experimental)
          .map((t) => ({ kind, task: t })),
      )
    : []

  return (
    <Section aria-labelledby="test-results-title">
      <Container size="xl">
        <SectionHeading
          id="test-results-title"
          eyebrow="Test results"
          title="How well do the models perform?"
          lead="Measured on test images from public datasets that the models never saw during training. Real-world performance is usually lower."
        />
        {manifest?.stub ? (
          <Callout tone="warning" title="Demo models installed" icon={<IconFlask />} className="mt-8 max-w-3xl">
            The models on this site are currently placeholders with random predictions. Test results will appear here
            when the trained models are installed.
          </Callout>
        ) : null}
        <dl className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile
            label={summaryLabel('Fundus: any abnormality', fAbn)}
            value={formatMetric(fAbn?.metrics?.auc ?? null, 'decimal', 3)}
            note={summaryNote(fAbn)}
          />
          <StatTile
            label={summaryLabel('OCT: any abnormality', oAbn)}
            value={formatMetric(oAbn?.metrics?.auc ?? null, 'decimal', 3)}
            note={summaryNote(oAbn)}
          />
          <StatTile
            label="Diabetic retinopathy grade"
            value={formatMetric(grade?.qwk ?? null, 'decimal', 2)}
            note="Agreement with expert grades (quadratic weighted kappa)"
          />
          <StatTile
            label="Image type check"
            value={formatMetric(gate?.accuracy ?? null, 'percent', 1)}
            note="Accuracy telling fundus photos, OCT scans and other images apart"
          />
        </dl>

        {rows.length > 0 ? (
          <div className="mt-6 rounded-(--radius-card) border border-navy-100 bg-white p-5 shadow-card sm:p-6">
            <h3 className="text-base font-semibold">AUC by condition</h3>
            <p className="mt-1 text-sm text-navy-600">
              1.0 is perfect, 0.5 is no better than chance. Conditions marked experimental are left out of this list;
              they are on the Models page with the reasons.
            </p>
            <ul className="mt-4 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
              {rows.map(({ kind, task }) => (
                <li
                  key={`${kind}-${task.key}`}
                  className="flex items-baseline justify-between gap-3 border-b border-navy-100 py-2.5 text-sm"
                >
                  <span className="min-w-0 text-navy-800">
                    {task.name} <span className="text-navy-500">({kind === 'fundus' ? 'fundus' : 'OCT'})</span>
                  </span>
                  <span
                    className={
                      task.metrics?.auc == null
                        ? 'shrink-0 text-navy-500 italic'
                        : 'shrink-0 font-semibold text-navy-950 tabular-nums'
                    }
                  >
                    {task.metrics?.auc == null ? 'Pending' : formatMetric(task.metrics.auc, 'decimal', 3)}
                  </span>
                </li>
              ))}
            </ul>
            {drSplit ? (
              <p className="mt-4 text-sm leading-6 text-navy-700" data-testid="home-dr-severity">
                {severityLine(drSplit)} Keep up regular diabetic eye screening whatever the result.
              </p>
            ) : null}
          </div>
        ) : null}

        <p className="mt-8">
          <ButtonLink to="/models" variant="outline" rightIcon={<IconArrowRight size={16} />}>
            See the full model card
          </ButtonLink>
        </p>
      </Container>
    </Section>
  )
}

function Audience() {
  return (
    <Section aria-labelledby="audience-title" className="border-y border-navy-100 bg-navy-50/50">
      <Container size="xl">
        <SectionHeading id="audience-title" eyebrow="Who it is for" title="Made for learning, not for diagnosis" />
        <div className="mt-10 grid gap-5 lg:grid-cols-2">
          <div className="rounded-(--radius-card) border border-navy-100 bg-white p-6 shadow-card">
            <h3 className="text-lg font-semibold">Helpful for</h3>
            <ul className="mt-4 space-y-3">
              {AUDIENCE_FOR.map((t) => (
                <li key={t} className="flex gap-3 text-[0.95rem] leading-7 text-navy-800">
                  <IconCheckCircle size={20} className="mt-1 shrink-0 text-risk-low" />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-(--radius-card) border border-navy-100 bg-white p-6 shadow-card">
            <h3 className="text-lg font-semibold">Not suitable for</h3>
            <ul className="mt-4 space-y-3">
              {AUDIENCE_NOT_FOR.map((t) => (
                <li key={t} className="flex gap-3 text-[0.95rem] leading-7 text-navy-800">
                  <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-risk-likely-bg text-risk-likely ring-1 ring-risk-likely-border">
                    <IconX size={13} strokeWidth={3} />
                  </span>
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Container>
    </Section>
  )
}

function Faq({ manifest }: { manifest: Manifest | null }) {
  const items = faqItems({
    totalDownload: manifest ? formatBytes(totalDownloadBytes(manifest)) : null,
    stub: manifest?.stub ?? false,
    manifest,
  })
  return (
    <Section aria-labelledby="faq-title">
      <Container size="md">
        <SectionHeading id="faq-title" eyebrow="FAQ" title="Frequently asked questions" />
        <Accordion
          className="mt-8"
          items={items.map((it) => ({
            id: it.id,
            summary: it.question,
            content: (
              <div className="text-navy-700 [&_a]:font-semibold [&_a]:text-brand-700 [&_a]:underline [&_a]:underline-offset-2 [&_strong]:font-semibold [&_strong]:text-navy-950">
                {it.answer}
              </div>
            ),
          }))}
        />
      </Container>
    </Section>
  )
}

function SafetyStrip() {
  return (
    <section aria-label="Medical safety information" className="border-t border-navy-100 bg-navy-50/50 py-10 sm:py-12">
      <Container size="xl" className="grid gap-4 lg:grid-cols-2">
        <MedicalDisclaimer />
        <EmergencyNotice compact />
      </Container>
    </section>
  )
}
