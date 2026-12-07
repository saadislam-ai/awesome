/**
 * Model card, rendered entirely from the manifest: per-task validation
 * metrics (AUC with 95 percent CI, sensitivity and specificity at the
 * screening threshold, test image counts and test sets), DR grade kappa,
 * image type check accuracy, datasets, pretrained weights, file sizes and
 * version. Null metrics show as "pending". Ends with the limitations.
 * By Dr. Saad Islam
 */
import { useEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink } from '../components/content/ExternalLink.tsx'
import {
  datasetImages,
  datasetUse,
  experimentalReason,
  gateMetrics,
  gradeMetrics,
  hasAnyMetrics,
  perSourceMetrics,
  pretrainedWeights,
  thresholdPercent,
} from '../components/content/modelCard.ts'
import { Container, PageHeader, Section } from '../components/layout/Container.tsx'
import { Badge } from '../components/ui/Badge.tsx'
import { Button, ButtonLink } from '../components/ui/Button.tsx'
import { Callout } from '../components/ui/Callout.tsx'
import { Disclosure } from '../components/ui/Disclosure.tsx'
import { IconAlertTriangle, IconArrowRight, IconEye, IconFlask, IconImage, IconRefresh, IconShield } from '../components/ui/icons.tsx'
import { Spinner } from '../components/ui/Spinner.tsx'
import { conditionHref } from '../content/conditions.ts'
import { MANIFEST_ERROR_TEXT, manifestErrorDetail, manifestErrorKind } from '../features/analyzer/loadError.ts'
import {
  ABNORMAL_KEY,
  formatBytes,
  formatCI,
  formatMetric,
  totalDownloadBytes,
  useManifest,
  type DatasetSpec,
  type Manifest,
  type ModelKind,
  type ModelSpec,
  type TaskSpec,
} from '../lib/manifest.ts'
import { cn } from '../lib/cn.ts'
import { usePageMeta } from '../lib/usePageMeta.ts'

const MODEL_TITLE: Record<ModelKind, string> = {
  fundus: 'Fundus photo model',
  oct: 'OCT scan model',
}

/** The model names inside a sentence (acronyms kept). */
const MODEL_NOUN: Record<ModelKind, string> = {
  fundus: 'fundus photo model',
  oct: 'OCT scan model',
}

export default function Models() {
  usePageMeta({
    title: 'Models and accuracy',
    description:
      'OpthaAI model card: validation metrics for each condition (AUC, sensitivity, specificity), datasets, calibration, file sizes and known limitations of the fundus and OCT models.',
  })
  const { manifest, loading, error, reload } = useManifest()

  return (
    <>
      <PageHeader
        eyebrow="Model card"
        title="Models and accuracy"
        lead="Every number on this page is read from the published model manifest, the same file the analyzer uses. Results that are not available yet are shown as pending."
      >
        {manifest ? (
          <div className="flex flex-wrap gap-2">
            <Badge tone="navy">Model version {manifest.version}</Badge>
            <Badge tone="neutral">Total download {formatBytes(totalDownloadBytes(manifest))} (models and AI engine)</Badge>
            {manifest.stub ? (
              <Badge tone="warning" icon={<IconFlask size={12} />}>
                Demo models
              </Badge>
            ) : null}
          </div>
        ) : null}
      </PageHeader>

      {loading ? (
        <Section>
          <Container>
            <p className="flex items-center gap-3 text-navy-700">
              <Spinner label="" /> Loading model information...
            </p>
          </Container>
        </Section>
      ) : null}

      {error ? (
        <Section>
          <Container>
            <ManifestLoadError error={error} onRetry={reload} />
          </Container>
        </Section>
      ) : null}

      {manifest ? <ModelCard manifest={manifest} /> : null}

      <Limitations />
    </>
  )
}

/**
 * The model information could not be loaded: the same plain-language reason
 * as the analyzer (features/analyzer/loadError.ts) and Try again; the raw
 * browser or validation message only in a collapsed "Technical details".
 */
function ManifestLoadError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  useEffect(() => {
    console.error('OpthaAI: the model manifest could not be loaded.', error)
  }, [error])
  const online = typeof navigator === 'undefined' || navigator.onLine !== false
  const kind = manifestErrorKind(error, online)
  return (
    <Callout
      tone="danger"
      title="Could not load model information"
      role="alert"
      action={
        <Button size="sm" variant="outline" leftIcon={<IconRefresh size={16} />} onClick={onRetry}>
          Try again
        </Button>
      }
    >
      <div data-testid="manifest-error" data-kind={kind}>
        <p>{MANIFEST_ERROR_TEXT[kind]}</p>
        <details className="mt-2 text-xs text-navy-700">
          <summary className="cursor-pointer font-medium text-navy-800 select-none">Technical details</summary>
          <p className="mt-1 font-mono break-words">{manifestErrorDetail(error)}</p>
        </details>
      </div>
    </Callout>
  )
}

function ModelCard({ manifest }: { manifest: Manifest }) {
  const gate = gateMetrics(manifest)
  const pretrained = pretrainedWeights(manifest)
  return (
    <>
      <Section className="pb-0 sm:pb-0">
        <Container className="space-y-8">
          {manifest.stub ? (
            <Callout tone="warning" title="Demo models: predictions are random" icon={<IconFlask />}>
              The models installed right now are placeholders with random weights and the final input and output
              format. They have not been validated, so all metrics are pending. Do not use their results for anything.
            </Callout>
          ) : null}

          <div>
            <h2 className="text-2xl font-bold tracking-tight">At a glance</h2>
            <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              <OverviewCard
                icon={<IconShield size={20} />}
                title="Image type check"
                rows={[
                  ['Job', 'Recognizes fundus photos, OCT scans and other images'],
                  ['Input', `${manifest.gate.size} x ${manifest.gate.size} pixels`],
                  ['Auto-select confidence', thresholdPercent(manifest.gate.min_confidence)],
                  ['Accuracy', formatMetric(gate.accuracy, 'percent')],
                  ['Download', formatBytes(manifest.gate.bytes)],
                ]}
              />
              {(['fundus', 'oct'] as const).map((kind) => {
                const m = manifest.models[kind]
                const n = m.tasks.filter((t) => t.key !== ABNORMAL_KEY).length
                return (
                  <OverviewCard
                    key={kind}
                    icon={kind === 'fundus' ? <IconEye size={20} /> : <IconImage size={20} />}
                    title={MODEL_TITLE[kind]}
                    rows={[
                      [
                        'Outputs',
                        `${n} conditions${m.tasks.some((t) => t.key === ABNORMAL_KEY) ? ' plus an any-abnormality score' : ''}${
                          m.grade ? ` and a ${m.grade.labels.length}-level DR grade` : ''
                        }`,
                      ],
                      ['Network', 'EfficientNet-B0 convolutional network'],
                      ['Input', `${m.size} x ${m.size} pixels${kind === 'oct' ? ', grayscale' : ', color'}`],
                      ['Heatmap grid', `${m.cam_size} x ${m.cam_size}`],
                      ['Download', formatBytes(m.bytes)],
                    ]}
                  />
                )
              })}
            </div>
          </div>

          <ReadingGuide />
        </Container>
      </Section>

      {(['fundus', 'oct'] as const).map((kind) => (
        <ModelSection key={kind} kind={kind} spec={manifest.models[kind]} />
      ))}

      <Section aria-labelledby="gate-title" className="pb-0 sm:pb-0">
        <Container>
          <h2 id="gate-title" className="text-2xl font-bold tracking-tight">
            Image type check
          </h2>
          <p className="mt-2 max-w-3xl text-navy-700">
            A small classifier runs first and estimates whether the image is {gateLabelList(manifest.gate.labels)}. When the top answer is a fundus photo or OCT scan with at least {thresholdPercent(manifest.gate.min_confidence)}{' '}
            confidence, the matching model is selected automatically; otherwise you are asked to choose.
          </p>
          <dl className="mt-5 grid max-w-3xl gap-3 sm:grid-cols-3">
            <MiniStat label="Accuracy" value={formatMetric(gate.accuracy, 'percent')} />
            <MiniStat label="Balanced accuracy" value={formatMetric(gate.balanced, 'percent')} />
            <MiniStat label="Test images" value={formatMetric(gate.n, 'integer')} />
          </dl>
        </Container>
      </Section>

      <Section aria-labelledby="data-title" className="pb-0 sm:pb-0">
        <Container>
          <h2 id="data-title" className="text-2xl font-bold tracking-tight">
            Training and test data
          </h2>
          <p className="mt-2 max-w-3xl text-navy-700">
            The models were trained and tested on public research datasets. Images that nearly duplicate a test image
            were removed from training. Full citations are on the <Link to="/about#data" className="font-semibold text-brand-700 underline">About page</Link>.
          </p>
          {(['fundus', 'oct'] as const).map((kind) => (
            <DatasetTable key={kind} kind={kind} datasets={manifest.models[kind].datasets} />
          ))}
          {pretrained.length > 0 ? (
            <div className="mt-8">
              <h3 className="text-lg font-semibold">Starting weights</h3>
              <p className="mt-1 text-sm text-navy-600">The networks were initialized from these publicly shared pretrained weights.</p>
              <ul className="mt-3 space-y-2 text-[0.95rem]">
                {pretrained.map((p) => (
                  <li key={p.name}>
                    {p.url ? <ExternalLink href={p.url}>{p.name}</ExternalLink> : <span className="font-medium">{p.name}</span>}
                    {p.license ? <span className="text-navy-600">, license: {p.license}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Container>
      </Section>
    </>
  )
}

const GATE_LABEL_TEXT: Record<string, string> = {
  fundus: 'a retinal fundus photo',
  oct: 'an OCT scan',
  other: 'some other kind of image',
}

/** "a retinal fundus photo, an OCT scan or some other kind of image". */
function gateLabelList(labels: string[]): string {
  const words = labels.map((l) => GATE_LABEL_TEXT[l] ?? l)
  if (words.length <= 1) return words.join('')
  return `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`
}

function OverviewCard({ icon, title, rows }: { icon: ReactNode; title: string; rows: [string, string][] }) {
  return (
    <div className="rounded-(--radius-card) border border-navy-100 bg-white p-5 shadow-card">
      <h3 className="flex items-center gap-2 text-base font-semibold">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-700">{icon}</span>
        {title}
      </h3>
      <dl className="mt-4 space-y-2.5 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)] gap-3">
            <dt className="text-navy-600 [overflow-wrap:anywhere]">{k}</dt>
            <dd className={cn('[overflow-wrap:anywhere]', v === 'pending' ? 'text-navy-500 italic' : 'font-medium text-navy-900')}>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function MiniStat({ label, value }: { label: string; value: string }) {
  const pending = value === 'pending'
  return (
    <div className="rounded-xl border border-navy-100 bg-white px-4 py-3 shadow-card">
      <dt className="text-sm text-navy-600">{label}</dt>
      <dd
        className={
          pending
            ? 'mt-1 text-lg text-navy-500 italic'
            : value.length > 12
              ? 'mt-1 text-base leading-6 font-semibold text-navy-950'
              : 'mt-1 text-xl font-semibold text-navy-950 tabular-nums'
        }
      >
        {pending ? 'Pending' : value}
      </dd>
    </div>
  )
}

function ReadingGuide() {
  const terms: [string, ReactNode][] = [
    [
      'AUC',
      'Area under the ROC curve: how well the model ranks images with the condition above images without it, across all thresholds. 1.0 is perfect, 0.5 is chance.',
    ],
    ['95% CI', 'The range in which the true AUC probably lies, given the limited number of test images. Wide ranges mean more uncertainty.'],
    [
      'Sensitivity',
      'Of the test images with the condition, the share the model placed at or above the screening threshold (Possible or Likely). The rest were missed.',
    ],
    [
      'Specificity',
      'Of the test images without the condition, the share the model placed below the screening threshold (Low). The rest were false alarms.',
    ],
    [
      'Thresholds',
      'Each condition has its own two cut-offs on the calibrated probability. At or above the first the band is Possible (chosen for about 90 percent sensitivity on validation data); at or above the second it is Likely (chosen for about 95 percent specificity).',
    ],
    ['Test images', 'How many test images had the condition (positive) and did not (negative). Small numbers make every metric less certain.'],
  ]
  return (
    <Disclosure summary="How to read these numbers" defaultOpen>
      <dl className="grid gap-x-8 gap-y-4 md:grid-cols-2">
        {terms.map(([t, d]) => (
          <div key={t}>
            <dt className="font-semibold text-navy-950">{t}</dt>
            <dd className="mt-0.5 text-sm leading-6 text-navy-700">{d}</dd>
          </div>
        ))}
      </dl>
    </Disclosure>
  )
}

function Pending() {
  return <span className="text-navy-500 italic">pending</span>
}

function Metric({ value, kind = 'percent' }: { value: number | null | undefined; kind?: 'percent' | 'decimal' | 'integer' }) {
  const s = formatMetric(value ?? null, kind)
  return s === 'pending' ? <Pending /> : <span className="tabular-nums">{s}</span>
}

function TaskRow({ kind, task }: { kind: ModelKind; task: TaskSpec }) {
  const m = task.metrics
  const isAbnormal = task.key === ABNORMAL_KEY
  const reason = experimentalReason(task)
  const nPos = m?.n_pos ?? null
  const nNeg = m?.n_neg ?? null
  const hasCounts = (nPos ?? 0) + (nNeg ?? 0) > 0
  return (
    <tr className={isAbnormal ? 'bg-navy-50' : undefined}>
      <th
        scope="row"
        className={`sticky left-0 z-10 py-3 pr-4 pl-4 text-left align-top font-medium sm:pl-5 ${isAbnormal ? 'bg-navy-50' : 'bg-white'}`}
      >
        <span className="block min-w-[9rem] sm:min-w-[11rem]">
          {isAbnormal ? (
            <span className="font-semibold text-navy-950">{task.name} (summary score)</span>
          ) : (
            <Link to={conditionHref(kind, task.key)} className="font-semibold text-navy-950 underline decoration-navy-200 underline-offset-2 hover:decoration-brand-700">
              {task.name}
            </Link>
          )}
          {task.experimental ? (
            <span className="mt-1 block">
              <Badge tone="experimental" icon={<IconFlask size={12} />}>
                Experimental
              </Badge>
            </span>
          ) : null}
          {reason ? <span className="mt-1 block text-xs font-normal text-navy-600">{reason}</span> : null}
        </span>
      </th>
      <td className="px-3 py-3 align-top">
        <Metric value={m?.auc} kind="decimal" />
        {m?.auc_ci ? <span className="block text-xs whitespace-nowrap text-navy-600">{formatCI(m.auc_ci)}</span> : null}
      </td>
      <td className="px-3 py-3 align-top">
        <Metric value={m?.sensitivity} />
      </td>
      <td className="px-3 py-3 align-top">
        <Metric value={m?.specificity} />
      </td>
      <td className="px-3 py-3 align-top tabular-nums">
        {hasCounts ? (
          <>
            {formatMetric(nPos, 'integer')} / {formatMetric(nNeg, 'integer')}
          </>
        ) : (
          <Pending />
        )}
      </td>
      <td className="px-3 py-3 align-top text-navy-700">{m?.test_sets?.length ? m.test_sets.join(', ') : <Pending />}</td>
      <td className="py-3 pr-4 pl-3 align-top whitespace-nowrap tabular-nums sm:pr-5">
        {thresholdPercent(task.thresholds.screen)} / {thresholdPercent(task.thresholds.high)}
      </td>
    </tr>
  )
}

function ModelSection({ kind, spec }: { kind: ModelKind; spec: ModelSpec }) {
  const titleId = `${kind}-model-title`
  const tableId = `${kind}-table-caption`
  const ordered = [...spec.tasks.filter((t) => t.key === ABNORMAL_KEY), ...spec.tasks.filter((t) => t.key !== ABNORMAL_KEY)]
  const sources = spec.tasks.flatMap((t) => perSourceMetrics(t.metrics).map((s) => ({ task: t, ...s })))
  const grade = spec.grade ? gradeMetrics(spec) : null
  const gradeSources = spec.grade ? perSourceMetrics(spec.grade.metrics) : []
  const measured = hasAnyMetrics(spec)

  return (
    <Section aria-labelledby={titleId} id={`${kind}-model`} className="pb-0 sm:pb-0">
      <Container>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id={titleId} className="flex items-center gap-2 text-2xl font-bold tracking-tight">
              {kind === 'fundus' ? <IconEye size={24} className="text-brand-700" /> : <IconImage size={24} className="text-brand-700" />}
              {MODEL_TITLE[kind]}
            </h2>
            <p className="mt-1 text-navy-700">
              {kind === 'fundus' ? 'Color retinal photographs' : 'OCT B-scans of the macula'}, {spec.size} x {spec.size} pixels,{' '}
              {formatBytes(spec.bytes)} download.
            </p>
          </div>
          {!measured ? (
            <Badge tone="warning" icon={<IconFlask size={12} />}>
              Validation pending
            </Badge>
          ) : null}
        </div>

        <p className="mt-4 text-sm text-navy-700">
          Sensitivity and specificity are measured at the screening threshold (the start of the Possible band).
          <span className="sm:hidden"> Scroll the table sideways to see every column.</span>
        </p>
        <div
          className="mt-3 overflow-x-auto rounded-(--radius-card) border border-navy-100 bg-white shadow-card"
          role="region"
          aria-labelledby={tableId}
          tabIndex={0}
        >
          <table className="w-full min-w-[56rem] border-collapse text-left text-sm">
            <caption id={tableId} className="sr-only">
              {MODEL_TITLE[kind]}: test results per condition
            </caption>
            <thead>
              <tr className="border-b border-navy-100 bg-navy-50 text-xs font-semibold tracking-wide text-navy-700 uppercase">
                <th scope="col" className="sticky left-0 z-10 bg-navy-50 py-3 pr-4 pl-4 sm:pl-5">
                  Condition
                </th>
                <th scope="col" className="px-3 py-3">
                  AUC (95% CI)
                </th>
                <th scope="col" className="px-3 py-3">
                  Sensitivity
                </th>
                <th scope="col" className="px-3 py-3">
                  Specificity
                </th>
                <th scope="col" className="px-3 py-3">
                  Test images (pos / neg)
                </th>
                <th scope="col" className="px-3 py-3">
                  Test sets
                </th>
                <th scope="col" className="py-3 pr-4 pl-3 sm:pr-5">
                  Thresholds (Possible / Likely)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-100 bg-white">
              {ordered.map((t) => (
                <TaskRow key={t.key} kind={kind} task={t} />
              ))}
            </tbody>
          </table>
        </div>

        {sources.length > 0 ? (
          <Disclosure className="mt-4" summary="Results by test dataset">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[32rem] text-left text-sm">
                <thead>
                  <tr className="border-b border-navy-100 text-xs font-semibold tracking-wide text-navy-700 uppercase">
                    <th scope="col" className="py-2 pr-3">Condition</th>
                    <th scope="col" className="px-3 py-2">Test set</th>
                    <th scope="col" className="px-3 py-2">AUC</th>
                    <th scope="col" className="py-2 pl-3">Images (pos / neg)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-navy-100">
                  {sources.map((s) => (
                    <tr key={`${s.task.key}-${s.source}`}>
                      <th scope="row" className="py-2 pr-3 font-medium">
                        {s.task.name}
                      </th>
                      <td className="px-3 py-2">{s.source}</td>
                      <td className="px-3 py-2">
                        <Metric value={s.auc} kind="decimal" />
                      </td>
                      <td className="py-2 pl-3 tabular-nums">
                        {formatMetric(s.nPos, 'integer')} / {formatMetric(s.nNeg, 'integer')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Disclosure>
        ) : null}

        {spec.grade && grade ? (
          <div className="mt-6 rounded-(--radius-card) border border-navy-100 bg-white p-5 shadow-card sm:p-6">
            <h3 className="text-lg font-semibold">Diabetic retinopathy severity grade</h3>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-navy-700">
              Alongside the yes/no estimates, the fundus model predicts one of {spec.grade.labels.length} grades:{' '}
              {spec.grade.labels.join(', ')}. Agreement with expert grades is measured with the quadratic weighted
              kappa (1.0 is perfect agreement, 0 is chance).
            </p>
            <dl className="mt-4 grid max-w-3xl gap-3 sm:grid-cols-3">
              <MiniStat label="Quadratic weighted kappa" value={formatMetric(grade.qwk, 'decimal')} />
              <MiniStat label="Test images" value={formatMetric(grade.n, 'integer')} />
              <MiniStat label="Test sets" value={grade.testSets.length ? grade.testSets.join(', ') : 'pending'} />
            </dl>
            {gradeSources.length > 0 ? (
              <ul className="mt-4 space-y-1 text-sm text-navy-700">
                {gradeSources.map((s) => (
                  <li key={s.source}>
                    <span className="font-medium text-navy-900">{s.source}</span>: kappa {formatMetric(s.qwk, 'decimal')}
                    {s.referableAuc !== null ? `, referable DR AUC ${formatMetric(s.referableAuc, 'decimal')}` : ''}
                    {s.n !== null ? ` (${formatMetric(s.n, 'integer')} images)` : ''}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </Container>
    </Section>
  )
}

function imagesText(d: DatasetSpec): ReactNode {
  const c = datasetImages(d)
  if (!c || c.total === null) return <Pending />
  const parts: string[] = []
  if (c.train) parts.push(`${formatMetric(c.train, 'integer')} train`)
  if (c.val) parts.push(`${formatMetric(c.val, 'integer')} validation`)
  if (c.test) parts.push(`${formatMetric(c.test, 'integer')} test`)
  return (
    <>
      <span className="font-medium tabular-nums">{formatMetric(c.total, 'integer')}</span>
      {parts.length ? <span className="block text-xs text-navy-600">{parts.join(', ')}</span> : null}
    </>
  )
}

function DatasetTable({ kind, datasets }: { kind: ModelKind; datasets: DatasetSpec[] }) {
  const captionId = `${kind}-datasets-caption`
  return (
    <div className="mt-6">
      <h3 className="text-lg font-semibold">{MODEL_TITLE[kind]}</h3>
      {datasets.length === 0 ? (
        <p className="mt-2 rounded-xl border border-dashed border-navy-200 bg-navy-50/60 px-4 py-3 text-sm text-navy-700">
          Dataset details are pending. They will be listed here, with licenses and image counts, when the trained models
          are installed.
        </p>
      ) : (
        <div
          className="mt-3 overflow-x-auto rounded-(--radius-card) border border-navy-100 bg-white shadow-card"
          role="region"
          aria-labelledby={captionId}
          tabIndex={0}
        >
          <table className="w-full min-w-[44rem] text-left text-sm">
            <caption id={captionId} className="sr-only">
              Datasets used for the {MODEL_NOUN[kind]}
            </caption>
            <thead>
              <tr className="border-b border-navy-100 bg-navy-50 text-xs font-semibold tracking-wide text-navy-700 uppercase">
                <th scope="col" className="py-3 pr-3 pl-4 sm:pl-5">Dataset</th>
                <th scope="col" className="px-3 py-3">License</th>
                <th scope="col" className="px-3 py-3">Images used</th>
                <th scope="col" className="py-3 pr-4 pl-3 sm:pr-5">How it was used</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-100">
              {datasets.map((d) => (
                <tr key={d.name}>
                  <th scope="row" className="py-3 pr-3 pl-4 align-top font-medium sm:pl-5">
                    {d.url ? <ExternalLink href={d.url}>{d.name}</ExternalLink> : d.name}
                  </th>
                  <td className="px-3 py-3 align-top text-navy-700">{d.license || <Pending />}</td>
                  <td className="px-3 py-3 align-top">{imagesText(d)}</td>
                  <td className="py-3 pr-4 pl-3 align-top text-navy-700 sm:pr-5">{datasetUse(d)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

const LIMITATIONS: [string, string][] = [
  [
    'Dataset biases',
    'The public datasets come from a limited number of countries, clinics and screening programs, and some groups of people are under-represented. The models may work less well for populations, ethnicities and eye types that were rare in training.',
  ],
  [
    'Label noise',
    'Training labels were assigned by different graders with different standards, and some labels are wrong. Some datasets only label a few conditions, so the models learned each condition from a subset of the images.',
  ],
  [
    'Different cameras and image quality',
    'Results depend on the camera, field of view, focus, lighting and compression. Images from devices, settings or software that differ from the training data (including smartphone adapters and ultra-widefield cameras) can give unreliable results.',
  ],
  [
    'Not validated prospectively',
    'The metrics come from retrospective test sets of public images, not from a clinical study in real patients. Performance in everyday use is expected to be lower.',
  ],
  [
    'Probabilities depend on the population',
    'Calibrated probabilities reflect how common each condition was in the validation data. In a population where a condition is rarer (for example, people without symptoms), the same image would usually have a lower true probability, and more flags will be false alarms.',
  ],
  [
    'Not for children',
    'The training images come mostly from adult screening and eye clinic populations, and the models were not validated for children, so results for children (including babies born prematurely) are not reliable.',
  ],
  [
    'Not for anterior-segment photos',
    'Only color retinal fundus photos and OCT B-scans are supported. Photos of the front of the eye, eyelids or the white of the eye, angiograms and other scan types are out of scope.',
  ],
  [
    'One image is not an examination',
    'A single photo or scan shows only part of the eye. Many conditions need other tests (eye pressure, visual fields, examination of the periphery) that no image model can replace. A Low result never rules out disease.',
  ],
]

function Limitations() {
  return (
    <Section aria-labelledby="limitations-title" id="limitations">
      <Container>
        <div className="rounded-(--radius-card) border border-risk-possible-border bg-risk-possible-bg/60 p-5 sm:p-8">
          <h2 id="limitations-title" className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <IconAlertTriangle size={24} className="text-risk-possible" />
            Limitations
          </h2>
          <p className="mt-2 max-w-3xl text-navy-800">
            OpthaAI is an educational screening aid, not a medical device, and these limits apply to every result.
          </p>
          <dl className="mt-6 grid gap-x-10 gap-y-5 md:grid-cols-2">
            {LIMITATIONS.map(([t, d]) => (
              <div key={t}>
                <dt className="font-semibold text-navy-950">{t}</dt>
                <dd className="mt-1 text-[0.95rem] leading-7 text-navy-800">{d}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink to="/how-it-works" variant="outline" rightIcon={<IconArrowRight size={16} />}>
              How it works
            </ButtonLink>
            <ButtonLink to="/disclaimer" variant="ghost">
              Read the medical disclaimer
            </ButtonLink>
          </div>
        </div>
      </Container>
    </Section>
  )
}
