/**
 * Model card, rendered entirely from the manifest. Per model: a summary
 * table, the overall result (deep link /models#<kind>-overall: the rule, and
 * how often it was Low, Possible or Likely on test images without and with a
 * condition, pooled and per dataset; "pending" without manifest numbers),
 * then one section per condition (deep link /models#<kind>-<key>)
 * with the headline test results in plain words (AUC with its 95 percent
 * range and the datasets it comes from, sensitivity and specificity at the
 * Possible cut-off with their ranges, calibration on test images) and,
 * collapsed, the results per test dataset (one-class datasets with only the
 * measure that applies), what each band meant on test images, the
 * calibration numbers and how the cut-offs were chosen on validation images.
 * Also the DR grade kappa, image type check accuracy, datasets (with their
 * notes), pretrained weights, file sizes and version. Missing metrics show
 * as "pending". Ends with the limitations.
 * By Dr. Saad Islam
 */
import { useEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink } from '../components/content/ExternalLink.tsx'
import {
  accuracyStatus,
  bandOutcomeSentence,
  CALIBRATION_LIMIT,
  CALIBRATION_STRONG_LIMIT,
  calibratedShare,
  calibrationSentence,
  calibrationWords,
  compareBorderline,
  datasetImages,
  datasetNote,
  datasetUse,
  experimentalReasons,
  experimentalReasonText,
  formatAucRange,
  formatCount,
  formatPercentRange,
  gateMetrics,
  gradeMetrics,
  hasAnyMetrics,
  headlineSeveritySplit,
  hasDatasetNotes,
  joinList,
  modelsAnchor,
  modelDatasetNotes,
  modelsHref,
  nameWithExperimental,
  notesFor,
  oneClassNote,
  limitedGrading,
  overallOutcomes,
  perSourceMetrics,
  pretrainedWeights,
  severitySentence,
  sharePercent,
  sharePercentCount,
  taskAccuracy,
  testImagesSentence,
  thresholdPercent,
  BORDERLINE_MORE_COMMON_RATIO,
  countOf,
  frequencyWords,
  sharedScale,
  type DatasetNoteRef,
  type ModelDatasetNotes,
  type OverallGroup,
  type OverallOutcomes,
  type OverallSource,
  type Rate,
  type SeverityRate,
  type SourceResult,
  type TaskAccuracy,
} from '../components/content/modelCard.ts'
import { Container, PageHeader, Section } from '../components/layout/Container.tsx'
import { Badge } from '../components/ui/Badge.tsx'
import { Button, ButtonLink } from '../components/ui/Button.tsx'
import { Callout } from '../components/ui/Callout.tsx'
import { Disclosure } from '../components/ui/Disclosure.tsx'
import { IconAlertTriangle, IconArrowRight, IconEye, IconFlask, IconImage, IconRefresh, IconShield } from '../components/ui/icons.tsx'
import { RiskBadge } from '../components/ui/RiskBadge.tsx'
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
      'OpthaAI model card: test results for each condition (AUC, sensitivity, specificity, results per dataset), how the percentages and cut-offs were set, datasets, file sizes and known limitations of the fundus and OCT models.',
  })
  const { manifest, loading, error, reload } = useManifest()

  return (
    <>
      <PageHeader
        eyebrow="Model card"
        title="Models and accuracy"
        lead={`How well each condition was detected on test images, in plain words, with the full numbers one click away. Every number on this page is read from the published model manifest, the same file the analyzer uses.${
          manifest && hasPendingResults(manifest) ? ' Results that are not available yet are shown as pending.' : ''
        }`}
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

/** True when any condition of either model has no test AUC yet (demo models, or a model still being tested). */
function hasPendingResults(manifest: Manifest): boolean {
  return manifest.stub || (['fundus', 'oct'] as const).some((k) => !hasAnyMetrics(manifest.models[k]) || manifest.models[k].tasks.some((t) => t.metrics?.auc == null))
}

/** Everything below the page header for a loaded manifest (exported for tests). */
export function ModelCard({ manifest }: { manifest: Manifest }) {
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

          <KeyFacts datasetNotes={hasDatasetNotes(manifest)} />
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

/** The four things to know before reading any number on this page, in plain words. */
function KeyFacts({ datasetNotes }: { datasetNotes: boolean }) {
  return (
    <Callout tone="brand" title="Before you read the numbers" role="note">
      <ul className="mt-1 list-disc space-y-1.5 pl-5 leading-7">
        <li>
          <strong>The percentage is an estimate, not your chance of having the disease.</strong> It is calibrated on
          validation images whose mix of healthy and diseased eyes is not that of any real population.
        </li>
        <li>
          The <strong>Possible</strong> and <strong>Likely</strong> cut-offs were chosen on those validation images.
          All results below were then measured on separate test images.
          {datasetNotes
            ? ' Some datasets have a note, for example on whether they could be split by patient; it is shown with the results that use them.'
            : null}
        </li>
        <li>
          Headline accuracy uses only test datasets that have both images with and without the condition. Datasets with
          only one kind are listed in each condition&apos;s details.
        </li>
        <li>
          A condition is marked <strong>experimental</strong> when its data are thin or it does clearly worse on any
          one dataset.
        </li>
      </ul>
    </Callout>
  )
}

function ReadingGuide() {
  const lim = CALIBRATION_LIMIT.toFixed(1)
  const strong = CALIBRATION_STRONG_LIMIT.toFixed(0)
  const example = (b: number) => `${Math.round(100 * calibratedShare(0.1, b))} percent`
  const terms: [string, ReactNode][] = [
    [
      'What the percentage means',
      'The model\'s estimate for one condition, calibrated on validation images. Those images have their own mix of eyes with and without each condition, which is not that of any real population, so the percentage is not the chance that you have the disease. In people without symptoms most conditions are rarer, and the true chance is usually lower.',
    ],
    [
      'Validation and test images',
      'Validation images were used to calibrate the percentages and to choose the cut-offs. Test images were set aside and used only to measure the results on this page. Neither set was used to train the network. Where a dataset could only be split by image, not by patient, scans of one patient can be in more than one set, which can make its results look better; a note with that dataset\'s results says so.',
    ],
    [
      'Cut-offs (thresholds)',
      'Each condition has two cut-offs, chosen on its validation images. Possible usually starts at a level that still catches at least about 90 percent of the validation images with the condition (about 90 percent sensitivity). If that would flag more than 1 in 5 of the validation images without the condition, Possible is raised until at least 80 percent of them stay Low (80 percent specificity); that condition then catches fewer cases, and its details say so. Likely starts where about 95 percent of the images without the condition stay below it (about 95 percent specificity). So that the band never contradicts the number, 50 percent or more is never Low, 90 percent or more is always Likely, and Likely always means at least 50 percent. Conditions with too few validation images use 30 and 70 percent.',
    ],
    [
      'Headline numbers',
      'Use only the test datasets that contain images both with and without the condition. A dataset with only one kind would reward the model for recognizing the dataset rather than the disease, so it is shown separately, with the one measure that applies.',
    ],
    [
      'AUC',
      'Area under the ROC curve: how well the model ranks images with the condition above images without it, across all cut-offs. 1.0 is perfect, 0.5 is chance.',
    ],
    [
      '95% range',
      'The range in which the true value probably lies, given the limited number of test images (a 95 percent confidence interval). Wide ranges mean more uncertainty.',
    ],
    [
      'Sensitivity',
      'Of the test images with the condition, the share shown as Possible or Likely (at or above the Possible cut-off). The rest were missed.',
    ],
    [
      'Specificity',
      'Of the test images without the condition, the share shown as Low. The rest were false alarms.',
    ],
    [
      'Percentages on test images',
      `Whether the percentages matched how often the condition was really present on the test images, judged by the calibration intercept (0 is perfect). Between -${lim} and +${lim} we say about right. Below -${lim} the percentages were somewhat too high, and at -${strong} or below much too high: there, of images shown as 10 percent, only about ${example(-CALIBRATION_STRONG_LIMIT)} or fewer had the condition. Above +${lim} they were somewhat too low, and at +${strong} or above much too low: of images shown as 10 percent, about ${example(CALIBRATION_STRONG_LIMIT)} or more had the condition. Like the percentages themselves, this depends on the mix of images in each dataset.`,
    ],
    [
      'Overall result',
      'The band at the top of each analysis: the band of the any-abnormality score, raised to Likely when any single condition is Likely. A condition in its Possible band is listed as a borderline finding and does not raise it. Each model\'s section shows how often each overall result came up on its test images.',
    ],
    [
      'Experimental',
      'Marked when the data for a condition are thin (few training or test images with the condition, or a single training source), its measured accuracy is lower, or it does clearly worse on any one test dataset, for example by missing more cases there. These results are less reliable, and an experimental condition is never shown as the main finding when a better-supported one is flagged.',
    ],
  ]
  return (
    <Disclosure summary="How to read these numbers">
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

function Pending({ children = 'pending' }: { children?: ReactNode }) {
  return <span className="text-navy-500 italic">{children}</span>
}

function Metric({ value, kind = 'percent' }: { value: number | null | undefined; kind?: 'percent' | 'decimal' | 'integer' }) {
  const s = formatMetric(value ?? null, kind)
  return s === 'pending' ? <Pending /> : <span className="tabular-nums">{s}</span>
}

/** Name cell content of a condition: the name and, if experimental, the badge with its reasons. */
function ExperimentalNote({ task, compact }: { task: TaskSpec; compact?: boolean }) {
  if (!task.experimental) return null
  const reasons = experimentalReasons(task)
  if (compact) {
    // One sentence, later reasons in lower case: "Only 95 training images with the condition; trained on a single data source".
    const reasonText = experimentalReasonText(task)
    return (
      <>
        <span className="mt-1 block">
          <Badge tone="experimental" icon={<IconFlask size={12} />}>
            Experimental
          </Badge>
        </span>
        {reasonText ? <span className="mt-1 block text-xs font-normal text-violet-900">{reasonText}</span> : null}
      </>
    )
  }
  return (
    <div className="mt-3 flex gap-2.5 rounded-xl border border-violet-200 bg-violet-50 px-3.5 py-2.5 text-sm leading-6 text-violet-950" data-testid="experimental-reason">
      <IconFlask size={18} className="mt-0.5 shrink-0 text-violet-700" />
      <div>
        <p className="font-semibold">Experimental: treat this result with extra caution.</p>
        {reasons.length === 1 ? (
          <p>Why: {reasons[0]}.</p>
        ) : reasons.length > 1 ? (
          <>
            <p>Why:</p>
            <ul className="list-disc pl-5">
              {reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </>
        ) : (
          <p>The data for this condition are limited or less reliable.</p>
        )}
      </div>
    </div>
  )
}

function SummaryRow({ kind, task }: { kind: ModelKind; task: TaskSpec }) {
  const m = task.metrics
  const isAbnormal = task.key === ABNORMAL_KEY
  return (
    <tr className={isAbnormal ? 'bg-navy-50' : undefined}>
      <th
        scope="row"
        className={`sticky left-0 z-10 py-3 pr-4 pl-4 text-left align-top font-medium sm:pl-5 ${isAbnormal ? 'bg-navy-50' : 'bg-white'}`}
      >
        <span className="block min-w-[9rem] sm:min-w-[11rem]">
          <Link
            to={modelsHref(kind, task.key)}
            className="font-semibold text-navy-950 underline decoration-navy-200 underline-offset-2 hover:decoration-brand-700"
          >
            {isAbnormal ? `${task.name} (summary score)` : task.name}
          </Link>
          <ExperimentalNote task={task} compact />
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
  const grade = spec.grade ? gradeMetrics(spec) : null
  const gradeSources = spec.grade ? perSourceMetrics(spec.grade.metrics) : []
  const measured = hasAnyMetrics(spec)
  const notes = modelDatasetNotes(spec)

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
              Test results pending
            </Badge>
          ) : null}
        </div>

        <p className="mt-4 text-sm text-navy-700">
          Sensitivity and specificity are measured at the Possible cut-off, the start of the Possible band. Select a
          condition for its details.
          <span className="sm:hidden"> Scroll the table sideways to see every column.</span>
        </p>
        <div
          className="mt-3 overflow-x-auto rounded-(--radius-card) border border-navy-100 bg-white shadow-card"
          role="region"
          aria-labelledby={tableId}
          tabIndex={0}
        >
          <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
            <caption id={tableId} className="sr-only">
              {MODEL_TITLE[kind]}: test results per condition
            </caption>
            <thead>
              <tr className="border-b border-navy-100 bg-navy-50 text-xs font-semibold tracking-wide text-navy-700 uppercase">
                <th scope="col" className="sticky left-0 z-10 bg-navy-50 py-3 pr-4 pl-4 sm:pl-5">
                  Condition
                </th>
                <th scope="col" className="px-3 py-3">
                  AUC (95% range)
                </th>
                <th scope="col" className="px-3 py-3">
                  Sensitivity
                </th>
                <th scope="col" className="px-3 py-3">
                  Specificity
                </th>
                <th scope="col" className="py-3 pr-4 pl-3 sm:pr-5">
                  Cut-offs (Possible / Likely)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-100 bg-white">
              {ordered.map((t) => (
                <SummaryRow key={t.key} kind={kind} task={t} />
              ))}
            </tbody>
          </table>
        </div>

        <OverallResultCard kind={kind} spec={spec} notes={notes} />

        <h3 className="mt-10 text-xl font-bold tracking-tight">Results per condition</h3>
        <div className="mt-4 space-y-4">
          {ordered.map((t) => (
            <TaskAccuracyCard key={t.key} kind={kind} task={t} notes={notes} datasets={spec.datasets} />
          ))}
        </div>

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

/** What the test images were, per model. */
const TEST_IMAGES: Record<ModelKind, string> = { fundus: 'test photos', oct: 'test scans' }

/**
 * The overall result at the top of each analysis: the rule in plain words
 * (the band of the any-abnormality score, raised to Likely when any single
 * condition is Likely; a Possible condition is a borderline finding) and why,
 * then how often it was Low, Possible or Likely on the test images without
 * and with a condition (manifest `overall`), with the share of Low results
 * that listed a borderline finding, and the same per test dataset in a
 * collapsed table. "Pending" when the manifest has no such numbers.
 */
function OverallResultCard({ kind, spec, notes }: { kind: ModelKind; spec: ModelSpec; notes: ModelDatasetNotes }) {
  const o = overallOutcomes(spec)
  const n = spec.tasks.filter((t) => t.key !== ABNORMAL_KEY).length
  const hasAbnormal = spec.tasks.some((t) => t.key === ABNORMAL_KEY)
  const id = `${kind}-overall`
  const captionId = `${id}-caption`
  const tests = TEST_IMAGES[kind]
  const setNotes = o ? notesFor(o.testSets, notes) : []
  const nc = o?.noCondition
  const c = o?.condition
  // An overall Possible that is at least as common in eyes without a condition as in eyes with one.
  const possibleNotInformative = !!nc && !!c && nc.possible / nc.n >= c.possible / c.n
  // The summary's three shares on one scale.
  const per = nc && c ? sharedScale([nc.low, nc.n], [c.likely, c.n], [c.low, c.n]) : 10
  const limited = limitedGrading(spec)
  const byCondition = o ? spec.tasks.filter((t) => t.key !== ABNORMAL_KEY && o.byCondition[t.key]) : []
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mt-10 scroll-mt-24" data-testid="overall-result-card">
      <h3 id={`${id}-title`} className="text-xl font-bold tracking-tight">
        Overall result
      </h3>
      <div className="mt-3 rounded-(--radius-card) border border-navy-100 bg-white p-4 shadow-card sm:p-6">
        <p className="max-w-3xl text-[0.95rem] leading-7 text-navy-800" data-testid="overall-rule">
          {hasAbnormal ? (
            <>
              The overall result at the top of each analysis is the band of the any-abnormality score, raised to Likely
              when any single condition is Likely. A condition in its Possible band does not raise it: it is listed as a
              borderline finding, and its own row still says Possible. Why: each condition&apos;s Possible cut-off is
              usually set to catch about 90 percent of the images with that condition, so across {n} conditions many
              images of healthy eyes cross at least one of them.
              {kind === 'fundus'
                ? ' An earlier version of the site raised the overall result for those as well, and then most test photos of eyes without any condition came out Possible or Likely: an overall Possible was even more common in eyes without a condition than in eyes with one.'
                : ''}
              {o && possibleNotInformative
                ? ` With the current rule an overall Possible is uncommon in both groups (${frequencyWords(o.noCondition.possible, o.noCondition.n, 100)} images without any condition and ${frequencyWords(o.condition.possible, o.condition.n, 100)} with one), but it is still not more common in eyes with a condition. That is why it is described as uncertain: only an eye exam can tell.`
                : ''}
              {' '}A borderline finding keeps its own advice: the next step for a borderline condition that needs prompt
              care ({kind === 'fundus' ? 'optic disc swelling' : 'wet AMD (choroidal neovascularization)'}, for one) still
              asks for a check within days or sooner.
            </>
          ) : (
            'This model has no any-abnormality score, so the overall result is the highest band of its conditions.'
          )}
        </p>
        {o && nc && c ? (
          <>
            <p className="mt-3 max-w-3xl text-[0.95rem] leading-7 text-navy-800" data-testid="overall-summary">
              Of the {tests} graded as showing no condition, {frequencyWords(nc.low, nc.n, per)} were Low
              ({countOf(nc.low, nc.n)}). Of those graded as showing a condition, {frequencyWords(c.likely, c.n, per)} were
              Likely ({countOf(c.likely, c.n)}), and {frequencyWords(c.low, c.n, per)} were Low ({countOf(c.low, c.n)}), so
              a Low result does not rule out eye disease.
            </p>
            {/* Phones: one card per group (the table would need sideways scrolling); the table from sm up. */}
            <div className="mt-4 grid gap-3 sm:hidden" data-testid="overall-stack">
              <OverallStack label="Without any condition" g={nc} />
              <OverallStack label="With a condition" g={c} />
            </div>
            <div
              className="mt-4 hidden overflow-x-auto rounded-xl border border-navy-100 sm:block"
              role="region"
              aria-labelledby={captionId}
              tabIndex={0}
              data-testid="overall-table"
            >
              <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
                <caption id={captionId} className="sr-only">
                  {MODEL_TITLE[kind]}: overall result on test images without and with a condition
                </caption>
                <OverallHead first="Test images" />
                <tbody className="divide-y divide-navy-100 bg-white">
                  <OverallRow label="Without any condition" g={nc} />
                  <OverallRow label="With a condition" g={c} />
                </tbody>
              </table>
            </div>
            <p className="mt-2 max-w-3xl text-xs leading-5 text-navy-600">
              Percentages of each row, with the number of images in brackets. Test images of{' '}
              {o.testSets.length > 0 ? joinList(o.testSets) : 'the test datasets'}, the datasets with images both with and
              without a condition. &quot;With a condition&quot; means the graders labeled the image with at least one of the
              conditions (its any-abnormality label); the counts are of images, and some datasets have both eyes of a
              person or several scans of one eye. &quot;Low with a borderline finding&quot; is part of Low: Low results
              that listed at least one condition in its Possible band.
              {limited.map((g) => (
                <span key={g.gradedFor} data-testid="overall-limited-grading">
                  {' '}
                  {joinList(g.sets)} {g.sets.length === 1 ? 'was' : 'were'} graded only for {g.gradedFor}: there
                  &quot;without any condition&quot; means that no {g.gradedFor} was found, and other conditions were not
                  looked for ({formatCount(g.noCondition)} of the {formatCount(nc.n)} images without any condition).
                </span>
              ))}
            </p>
            <DatasetNotes notes={setNotes} className="mt-2" />
            {byCondition.length > 0 ? (
              <Disclosure variant="plain" className="mt-3 border-t border-navy-100" summary="Each condition as a borderline finding">
                <BorderlineConditionTable kind={kind} tasks={byCondition} outcomes={o} />
              </Disclosure>
            ) : null}
            {o.perSource.length > 0 ? (
              <Disclosure variant="plain" className="border-t border-navy-100" summary="Each test dataset">
                <OverallSourceTable kind={kind} sources={o.perSource} />
              </Disclosure>
            ) : null}
          </>
        ) : (
          <p className="mt-3 text-[0.95rem] leading-7 text-navy-700" data-testid="overall-pending">
            How often the overall result was Low, Possible or Likely on test images: <Pending />.
          </p>
        )}
      </div>
    </section>
  )
}

function OverallHead({ first }: { first: string }) {
  return (
    <thead>
      <tr className="border-b border-navy-100 bg-navy-50 text-xs font-semibold tracking-wide text-navy-700 uppercase">
        <th scope="col" className="sticky left-0 z-10 bg-navy-50 py-2.5 pr-3 pl-3">
          {first}
        </th>
        <th scope="col" className="px-3 py-2.5">
          Low
        </th>
        <th scope="col" className="px-3 py-2.5">
          Possible
        </th>
        <th scope="col" className="px-3 py-2.5">
          Likely
        </th>
        <th scope="col" className="py-2.5 pr-3 pl-3">
          Low with a borderline finding
        </th>
      </tr>
    </thead>
  )
}

function OverallCells({ g }: { g: OverallGroup }) {
  return (
    <>
      <td className="px-3 py-2.5 align-top whitespace-nowrap tabular-nums">{sharePercentCount(g.low, g.n)}</td>
      <td className="px-3 py-2.5 align-top whitespace-nowrap tabular-nums">{sharePercentCount(g.possible, g.n)}</td>
      <td className="px-3 py-2.5 align-top whitespace-nowrap tabular-nums">{sharePercentCount(g.likely, g.n)}</td>
      <td className="py-2.5 pr-3 pl-3 align-top whitespace-nowrap tabular-nums">
        {g.lowWithBorderline === null ? <Pending /> : sharePercentCount(g.lowWithBorderline, g.n)}
      </td>
    </>
  )
}

function OverallRow({ label, g }: { label: string; g: OverallGroup }) {
  return (
    <tr data-testid="overall-row">
      <th scope="row" className="sticky left-0 z-10 bg-white py-2.5 pr-3 pl-3 align-top font-medium text-navy-900">
        <span className="block min-w-[9rem]">
          {label}
          <span className="block text-xs font-normal text-navy-600">{formatCount(g.n)} images</span>
        </span>
      </th>
      <OverallCells g={g} />
    </tr>
  )
}

/** A group of the overall table as a small card, for phones: each band with its share and count. */
function OverallStack({ label, g }: { label: string; g: OverallGroup }) {
  const items: [string, string | null][] = [
    ['Low', sharePercentCount(g.low, g.n)],
    ['Possible', sharePercentCount(g.possible, g.n)],
    ['Likely', sharePercentCount(g.likely, g.n)],
    ['Low with a borderline finding', g.lowWithBorderline === null ? null : sharePercentCount(g.lowWithBorderline, g.n)],
  ]
  return (
    <div className="rounded-xl border border-navy-100 bg-white p-3" data-testid="overall-stack-group">
      <p className="text-sm font-semibold text-navy-900">
        {label} <span className="font-normal text-navy-600">({formatCount(g.n)} images)</span>
      </p>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
        {items.map(([band, value]) => (
          <div key={band}>
            <dt className="text-xs font-semibold tracking-wide text-navy-700 uppercase">{band}</dt>
            <dd className="text-navy-900 tabular-nums">{value ?? <Pending />}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** The last column of BorderlineConditionTable, per compareBorderline result. */
const BORDERLINE_COMPARED: Record<ReturnType<typeof compareBorderline>, string> = {
  more: 'More common with the condition',
  similar: 'About as common',
  less: 'Less common with the condition',
  none: 'Did not come up',
}

/**
 * Per condition (manifest `overall.borderline_by_condition`): how often a
 * Low overall result listed that condition as a borderline finding, in test
 * images graded as showing that condition and in those graded as showing no
 * condition. The result card quotes these numbers for the condition it names,
 * under the same name (experimental conditions marked the same way), and the
 * last column says in words how the two compared (compareBorderline).
 */
function BorderlineConditionTable({ kind, tasks, outcomes }: { kind: ModelKind; tasks: TaskSpec[]; outcomes: OverallOutcomes }) {
  return (
    <>
      <p className="mt-1 max-w-3xl text-sm leading-6 text-navy-800">
        How often a Low overall result listed each condition as a borderline finding. Where it was clearly more common in
        images with that condition than in images without any condition (at least {BORDERLINE_MORE_COMMON_RATIO} times as
        common), a borderline finding of that condition points towards it rather than away from it, and the result card
        says so. Where the shares are close, the result card says that it cannot tell the two apart.
      </p>
      <p className="mt-1 text-xs text-navy-600 sm:hidden">Scroll the table sideways to see every column.</p>
      <div
        className="mt-1 overflow-x-auto rounded-xl border border-navy-100"
        role="region"
        aria-label={`${MODEL_TITLE[kind]}: Low results with each condition as a borderline finding`}
        tabIndex={0}
        data-testid="borderline-condition-table"
      >
        <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-navy-100 bg-navy-50 text-xs font-semibold tracking-wide text-navy-700 uppercase">
              <th scope="col" className="sticky left-0 z-10 bg-navy-50 py-2.5 pr-3 pl-3">
                Condition
              </th>
              <th scope="col" className="px-3 py-2.5">
                Images with this condition
              </th>
              <th scope="col" className="px-3 py-2.5">
                Images without any condition
              </th>
              <th scope="col" className="py-2.5 pr-3 pl-3">
                Compared
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-navy-100 bg-white">
            {tasks.map((t) => {
              const b = outcomes.byCondition[t.key]
              const how = compareBorderline(b)
              const more = how === 'more'
              return (
                <tr key={t.key} data-testid="borderline-condition-row" data-key={t.key} data-more-common-with-condition={more}>
                  <th scope="row" className="sticky left-0 z-10 bg-white py-2.5 pr-3 pl-3 align-top font-medium text-navy-900">
                    <span className="block min-w-[10rem] max-w-[16rem]">{nameWithExperimental(t.name, t.experimental)}</span>
                    {more ? (
                      // Phones: the Compared column is off screen until the table is scrolled, so the cue also
                      // sits under the name (hidden from screen readers, which read the column).
                      <span aria-hidden="true" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-risk-possible sm:hidden">
                        <IconAlertTriangle size={12} className="shrink-0" />
                        {BORDERLINE_COMPARED.more}
                      </span>
                    ) : null}
                  </th>
                  <td className={cn('px-3 py-2.5 align-top whitespace-nowrap tabular-nums', more && 'font-semibold text-navy-950')}>
                    {sharePercentCount(b.condition.lowWithBorderline, b.condition.n)}
                    <span className="block text-xs font-normal text-navy-600">of {formatCount(b.condition.n)}</span>
                  </td>
                  <td className="px-3 py-2.5 align-top whitespace-nowrap tabular-nums">
                    {sharePercentCount(b.noCondition.lowWithBorderline, b.noCondition.n)}
                    <span className="block text-xs font-normal text-navy-600">of {formatCount(b.noCondition.n)}</span>
                  </td>
                  <td className="py-2.5 pr-3 pl-3 align-top" data-testid="borderline-compared">
                    {more ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-risk-possible-bg px-1.5 py-0.5 text-xs font-semibold text-risk-possible ring-1 ring-risk-possible-border ring-inset">
                        <IconAlertTriangle size={12} className="shrink-0" />
                        {BORDERLINE_COMPARED.more}
                      </span>
                    ) : (
                      <span className="text-xs text-navy-700">{BORDERLINE_COMPARED[how]}</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 mb-3 max-w-3xl text-xs leading-5 text-navy-600">
        Share of the images in each column that got a Low overall result with this condition as a borderline finding,
        with the number of images in brackets; pooled over the same test datasets as above. The last column says how the
        two compared; &quot;{BORDERLINE_COMPARED.more}&quot; (also in bold) marks the conditions for which a borderline
        finding points towards the condition.
      </p>
    </>
  )
}

function OverallSourceTable({ kind, sources }: { kind: ModelKind; sources: OverallSource[] }) {
  return (
    <>
      <p className="mt-1 text-xs text-navy-600 sm:hidden">Scroll the table sideways to see every column.</p>
      <div
        className="mt-1 overflow-x-auto rounded-xl border border-navy-100"
        role="region"
        aria-label={`${MODEL_TITLE[kind]}: overall result on each test dataset`}
        tabIndex={0}
      >
        <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
          <OverallHead first="Dataset and images" />
          <tbody className="divide-y divide-navy-100 bg-white">
            {sources.flatMap((s) =>
              (
                [
                  ['without any condition', s.noCondition],
                  ['with a condition', s.condition],
                ] as const
              ).flatMap(([who, g]) =>
                g
                  ? [
                      <tr key={`${s.name}-${who}`} data-testid="overall-source-row" data-source={s.name}>
                        <th scope="row" className="sticky left-0 z-10 bg-white py-2.5 pr-3 pl-3 align-top font-medium text-navy-900">
                          <span className="block min-w-[10rem] max-w-[16rem]">
                            {s.name}
                            <span className="block text-xs font-normal text-navy-600">
                              {formatCount(g.n)} {who}
                            </span>
                          </span>
                        </th>
                        <OverallCells g={g} />
                      </tr>,
                    ]
                  : [],
              ),
            )}
          </tbody>
        </table>
      </div>
    </>
  )
}

/** One headline number: label, value, its 95 percent range and what it means. */
function AccuracyStat({ label, value, range, meaning }: { label: string; value: string; range: string | null; meaning: string }) {
  const pending = value === 'pending'
  return (
    <div className="rounded-xl bg-navy-50/70 px-4 py-3">
      <dt className="text-sm font-medium text-navy-700">{label}</dt>
      <dd className={pending ? 'mt-0.5 text-lg text-navy-500 italic' : 'mt-0.5 text-xl font-semibold text-navy-950 tabular-nums'}>
        {value}
      </dd>
      {range ? <dd className="text-xs text-navy-600 tabular-nums">95% range {range}</dd> : null}
      <dd className="mt-1 text-xs leading-5 text-navy-700">{meaning}</dd>
    </div>
  )
}

/**
 * One condition: headline test results in plain words, experimental reason
 * next to the badge, and the details (each dataset, each band, calibration,
 * cut-offs) in a collapsed section. Target of /models#<kind>-<key>.
 */
function TaskAccuracyCard({
  kind,
  task,
  notes,
  datasets,
}: {
  kind: ModelKind
  task: TaskSpec
  notes: ModelDatasetNotes
  datasets: DatasetSpec[]
}) {
  const a = taskAccuracy(task)
  // Diabetic retinopathy by severity (dr and abnormal): the pooled sensitivity hides how often mild DR is missed.
  const severity = headlineSeveritySplit(task, Array.isArray(datasets) ? datasets : [])
  const status = accuracyStatus(a)
  const isAbnormal = task.key === ABNORMAL_KEY
  const id = modelsAnchor(kind, task.key)
  const titleId = `${id}-title`
  const tested = testImagesSentence(a)
  const cal = calibrationSentence(a.calibration)
  const possible = thresholdPercent(task.thresholds.screen)
  // Dataset notes (e.g. split per image, not per patient) of the datasets behind the headline numbers, next to them.
  const headlineNotes = status === 'measured' && tested ? notesFor(a.testSets, notes) : []
  return (
    <article
      id={id}
      aria-labelledby={titleId}
      className="rounded-(--radius-card) border border-navy-100 bg-white p-4 shadow-card sm:p-6"
      data-testid="task-accuracy"
      data-key={task.key}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h4 id={titleId} className="text-lg font-semibold text-navy-950">
          {isAbnormal ? `${task.name} (summary score)` : task.name}
        </h4>
        {task.experimental ? (
          <Badge tone="experimental" icon={<IconFlask size={12} />}>
            Experimental
          </Badge>
        ) : null}
      </div>
      <ExperimentalNote task={task} />

      {status === 'measured' ? (
        <>
          {tested ? <p className="mt-3 text-[0.95rem] leading-7 text-navy-800">{tested}</p> : null}
          <DatasetNotes notes={headlineNotes} className="mt-2" />
          <dl className="mt-3 grid gap-3 sm:grid-cols-3">
            <AccuracyStat
              label="AUC"
              value={formatMetric(a.auc, 'decimal')}
              range={formatAucRange(a.aucCi)}
              meaning="How well it ranks images with the condition above those without (1 is perfect, 0.5 is chance)."
            />
            <AccuracyStat
              label="Sensitivity"
              value={formatMetric(a.sensitivity.value, 'percent')}
              range={formatPercentRange(a.sensitivity.ci)}
              meaning={`Of the test images with the condition, the share shown as Possible or Likely (${possible} or more).`}
            />
            <AccuracyStat
              label="Specificity"
              value={formatMetric(a.specificity.value, 'percent')}
              range={formatPercentRange(a.specificity.ci)}
              meaning="Of the test images without the condition, the share correctly shown as Low."
            />
          </dl>
          {severity ? (
            <p className="mt-3 text-[0.95rem] leading-7 text-navy-800" data-testid="severity-sentence">
              <strong className="font-semibold">By severity:</strong> {severitySentence(severity)} The pooled sensitivity
              above mixes both, so it overstates how often early disease is found.
            </p>
          ) : null}
          {cal ? (
            <p className="mt-3 text-[0.95rem] leading-7 text-navy-800" data-testid="calibration-sentence">
              {cal}
            </p>
          ) : null}
        </>
      ) : status === 'too-few' ? (
        <p className="mt-3 text-[0.95rem] leading-7 text-navy-800">
          There were too few test images with and without this condition to measure its accuracy. Results per dataset
          are in the details.
        </p>
      ) : (
        <p className="mt-3 text-[0.95rem] leading-7 text-navy-700">
          Test results for this condition are <Pending />. Cut-offs: Possible from {possible}, Likely from{' '}
          {thresholdPercent(task.thresholds.high)}.
        </p>
      )}

      {status !== 'pending' ? (
        <Disclosure
          variant="plain"
          className="mt-3 border-t border-navy-100"
          summary={
            <>
              Details<span className="sr-only"> for {task.name}</span>: each dataset, each band, percentages and cut-offs
            </>
          }
        >
          <TaskDetails task={task} a={a} notes={notes} shown={headlineNotes} />
        </Disclosure>
      ) : null}

      {!isAbnormal ? (
        <p className="mt-2 text-sm">
          <Link to={conditionHref(kind, task.key)} className="font-semibold text-brand-700 underline underline-offset-2">
            Read about this condition in the guide<span className="sr-only">: {task.name}</span>
          </Link>
        </p>
      ) : null}
    </article>
  )
}

function DetailHeading({ children }: { children: ReactNode }) {
  return <h5 className="text-base font-semibold text-navy-950">{children}</h5>
}

/** Dataset caveats ("Note on OCTDL: split per image ..."), each on its own line. */
function DatasetNotes({ notes, className }: { notes: DatasetNoteRef[]; className?: string }) {
  if (notes.length === 0) return null
  return (
    <ul className={cn('space-y-1.5', className)} data-testid="task-dataset-notes">
      {notes.map((n) => (
        <li key={n.dataset} className="rounded-lg bg-risk-possible-bg/70 px-3 py-2 text-xs leading-5 text-navy-800">
          <span className="font-semibold">Note on {n.source}:</span> {n.note}
        </li>
      ))}
    </ul>
  )
}

function TaskDetails({ task, a, notes, shown }: { task: TaskSpec; a: TaskAccuracy; notes: ModelDatasetNotes; shown: DatasetNoteRef[] }) {
  const shownSets = new Set(shown.map((n) => n.dataset))
  const fresh = (list: DatasetNoteRef[]) => list.filter((n) => !shownSets.has(n.dataset))
  // Notes of the datasets in the table not already shown with the headline numbers, and notes that match no dataset name.
  const tableNotes = fresh([...notesFor(a.sources.map((s) => s.name), notes), ...notes.unmatched])
  tableNotes.forEach((n) => shownSets.add(n.dataset))
  // Validation datasets whose note is not on the card yet.
  const validationNotes = fresh(notesFor(a.validation?.sources ?? [], notes))
  const total = (a.nPos ?? 0) + (a.nNeg ?? 0)
  const testShare = a.nPos !== null && total > 0 ? sharePercent(a.nPos, total) : null
  const sourceCal = a.sources.filter((s) => calibrationWords(s.calibration) !== null)
  const c = a.calibration
  return (
    <div className="space-y-6">
      <section>
        <DetailHeading>Each test dataset</DetailHeading>
        {a.sources.length > 0 ? (
          <>
            <p className="mt-1 text-sm leading-6 text-navy-700">
              Sensitivity and specificity at the Possible cut-off ({thresholdPercent(task.thresholds.screen)}), with
              their 95% ranges.
              {a.testSets.length === 1
                ? ` The headline numbers come from ${a.testSets[0]}.`
                : a.testSets.length > 1
                  ? ` The headline numbers combine ${joinList(a.testSets)}.`
                  : ''}
              {a.sources.some((s) => s.mild || s.referable)
                ? ' On datasets graded for diabetic retinopathy severity, the sensitivity is also given separately for mild (early) diabetic retinopathy and for moderate or worse diabetic retinopathy, the stage that needs referral.'
                : ''}
            </p>
            <SourceTable task={task} sources={a.sources} />
            <DatasetNotes notes={tableNotes} className="mt-2" />
          </>
        ) : (
          <p className="mt-1 text-sm text-navy-700">Results per dataset are not available for this version.</p>
        )}
      </section>

      {a.bands.length > 0 ? (
        <section>
          <DetailHeading>What each result meant on test images</DetailHeading>
          <table className="mt-2 w-full text-left text-sm">
            <caption className="sr-only">{task.name}: how many test images in each band had the condition</caption>
            <thead className="sr-only">
              <tr>
                <th scope="col">Shown as</th>
                <th scope="col">Test images with the condition</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-100">
              {a.bands.map((b) => (
                <tr key={b.band}>
                  <th scope="row" className="w-px py-2 pr-3 align-top font-normal whitespace-nowrap sm:w-28">
                    <RiskBadge band={b.band} size="sm" />
                  </th>
                  <td className="py-2 align-top leading-6 text-navy-800">{bandOutcomeSentence(b)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {testShare ? (
            <p className="mt-2 text-xs leading-5 text-navy-600">
              These shares depend on how common the condition was among the test images ({testShare}), so they are not
              anyone&apos;s personal chance either.
            </p>
          ) : null}
        </section>
      ) : null}

      <section>
        <DetailHeading>How well the percentages matched</DetailHeading>
        <p className="mt-1 text-sm leading-6 text-navy-700">
          {calibrationSentence(c) ?? 'Not measured: too few test images with and without the condition.'}
        </p>
        {sourceCal.length > 1 ? (
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm leading-6 text-navy-700">
            {sourceCal.map((s) => (
              <li key={s.name}>
                {s.name}: {calibrationWords(s.calibration)}
              </li>
            ))}
          </ul>
        ) : null}
        {c && (c.intercept !== null || c.slope !== null || c.brier !== null) ? (
          <p className="mt-1 text-xs leading-5 text-navy-600">
            Technical: calibration intercept {formatMetric(c.intercept, 'decimal', 2)} and slope{' '}
            {formatMetric(c.slope, 'decimal', 2)} (perfect: 0 and 1), Brier score {formatMetric(c.brier, 'decimal', 3)}{' '}
            (lower is better).
          </p>
        ) : null}
      </section>

      <section>
        <DetailHeading>How the percentages and cut-offs were set</DetailHeading>
        <CutoffText task={task} a={a} noted={notesFor(a.validation?.sources ?? [], notes).map((n) => n.source)} />
        <DatasetNotes notes={validationNotes} className="mt-2" />
      </section>
    </div>
  )
}

/** `noted`: validation datasets that have a dataset note (shown on the card). */
function CutoffText({ task, a, noted }: { task: TaskSpec; a: TaskAccuracy; noted: string[] }) {
  const v = a.validation
  const possible = thresholdPercent(task.thresholds.screen)
  const likely = thresholdPercent(task.thresholds.high)
  const nVal = v && v.nPos !== null && v.nNeg !== null ? v.nPos + v.nNeg : null
  const sens = formatMetric(v?.sensitivity ?? null, 'percent')
  const specHigh = formatMetric(v?.specificityAtLikely ?? null, 'percent')
  const testSensHigh = formatMetric(a.sensitivity.atLikely, 'percent')
  const testSpecHigh = formatMetric(a.specificity.atLikely, 'percent')
  // Identity calibration (a = 1, b = 0): evaluate.py keeps the raw sigmoid when Platt scaling is not possible.
  const uncalibrated = !!v && task.calibration.a === 1 && task.calibration.b === 0
  return (
    <div className="mt-1 space-y-2 text-sm leading-6 text-navy-700">
      <p>
        Possible from <strong className="text-navy-900">{possible}</strong>, Likely from{' '}
        <strong className="text-navy-900">{likely}</strong>.
        {!v ? ' They were chosen on validation images; the details are pending.' : null}
      </p>
      {v && v.defaults ? (
        <p>
          There were too few validation images with and without the condition
          {nVal ? ` (${formatCount(v.nPos)} with it, ${formatCount(v.nNeg)} without)` : ''} to choose cut-offs, so the
          default cut-offs are used.
        </p>
      ) : null}
      {uncalibrated ? (
        <p>
          The percentages for this condition could not be calibrated (too few validation images, or an unreliable
          fit), so they are the model&apos;s uncorrected scores and may be less reliable.
        </p>
      ) : null}
      {v && !v.defaults && nVal ? (
        <p>
          Chosen on {formatCount(nVal)} validation images ({formatCount(v.nPos)} with the condition,{' '}
          {formatCount(v.nNeg)} without{v.sources.length ? `, from ${joinList(v.sources)}` : ''}), kept apart from the training
          and test images
          {noted.length ? ` (but see the dataset note${noted.length > 1 ? 's' : ''} on ${joinList(noted)} for how ${noted.length > 1 ? 'they were' : 'it was'} split)` : ''}.
          {sens !== 'pending' ? ` On them, ${sens} of the images with the condition were shown as Possible or Likely` : ''}
          {sens !== 'pending' && specHigh !== 'pending' ? ` and ${specHigh} of the images without it stayed below Likely` : ''}
          {sens !== 'pending' ? '.' : ''}
        </p>
      ) : null}
      {v?.floorApplied ? (
        <p>The Possible cut-off was raised to 5 percent, which still caught at least 90 percent of the validation images with the condition.</p>
      ) : null}
      {v?.specFloorApplied ? (
        <p data-testid="specificity-floor">
          The Possible cut-off was raised so that at least 80 percent of the validation images without the condition stay
          Low (80 percent specificity): at the usual cut-off, which catches about 90 percent of the images with the
          condition, more than 1 in 5 of those without it would have been flagged. So it catches fewer of the images
          with the condition
          {sens !== 'pending' ? ` (${sens} of them on the validation images)` : ''}, and a Low result rules this
          condition out less well than for most others.
        </p>
      ) : null}
      {v?.allSources ? (
        <p>
          Too few validation images came from datasets with both kinds of image, so every labelled validation image was
          used.
        </p>
      ) : null}
      {v && v.prevalence !== null ? (
        uncalibrated ? (
          <p>
            {formatMetric(v.prevalence, 'percent')} of these validation images had the condition. That mix is not that
            of any real population, and the percentages were not adjusted to it either, so they are not the chance that
            a person has the condition.
          </p>
        ) : (
          <p>
            {formatMetric(v.prevalence, 'percent')} of these validation images had the condition. The percentages are
            calibrated to that mix, which is not that of any real population, so they are not the chance that a person
            has the condition.
          </p>
        )
      ) : null}
      {testSensHigh !== 'pending' || testSpecHigh !== 'pending' ? (
        <p>
          On test images, the Likely cut-off
          {testSensHigh !== 'pending' ? ` caught ${testSensHigh} of the images with the condition` : ''}
          {testSensHigh !== 'pending' && testSpecHigh !== 'pending' ? ', and' : ''}
          {testSpecHigh !== 'pending' ? ` kept ${testSpecHigh} of the images without it below Likely` : ''}.
        </p>
      ) : null}
      {a.nTrainPos !== null ? <p>Training used {formatCount(a.nTrainPos)} images with the condition.</p> : null}
    </div>
  )
}

function NotApplicable() {
  return (
    <span className="text-navy-500 italic" title="Does not apply to this dataset">
      n/a
    </span>
  )
}

function RateCell({ r, applies }: { r: Rate; applies: boolean }) {
  if (!applies) return <NotApplicable />
  const range = formatPercentRange(r.ci)
  return (
    <>
      <Metric value={r.value} />
      {range ? <span className="block text-xs whitespace-nowrap text-navy-600">{range}</span> : null}
    </>
  )
}

/** "Mild DR: 28.1% of 270 (23.1% to 33.8%)" under a dataset's sensitivity; nothing without the rate. */
function SeverityLine({ label, r }: { label: string; r: SeverityRate | null }) {
  if (!r || r.value === null) return null
  const range = formatPercentRange(r.ci)
  return (
    <span className="mt-1 block min-w-[9rem] text-xs leading-5 text-navy-700" data-testid="severity-rate">
      {label}: <span className="font-medium text-navy-900 tabular-nums">{formatMetric(r.value, 'percent')}</span>
      {r.n !== null ? ` of ${formatCount(r.n)}` : ''}
      {range ? ` (${range})` : ''}
    </span>
  )
}

/** Results per test dataset; one-class datasets show only the measure that applies, with a short note. */
function SourceTable({ task, sources }: { task: TaskSpec; sources: SourceResult[] }) {
  return (
    <div
      className="mt-2 overflow-x-auto rounded-xl border border-navy-100"
      role="region"
      aria-label={`${task.name}: results per test dataset`}
      tabIndex={0}
    >
      <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-navy-100 bg-navy-50 text-xs font-semibold tracking-wide text-navy-700 uppercase">
            <th scope="col" className="sticky left-0 z-10 bg-navy-50 py-2.5 pr-3 pl-3">
              Dataset
            </th>
            <th scope="col" className="px-3 py-2.5">
              Images with / without
            </th>
            <th scope="col" className="px-3 py-2.5">
              Sensitivity
            </th>
            <th scope="col" className="px-3 py-2.5">
              Specificity
            </th>
            <th scope="col" className="py-2.5 pr-3 pl-3">
              AUC
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-navy-100 bg-white">
          {sources.map((s) => {
            const note = s.headline ? null : oneClassNote(s.measures)
            const aucRange = formatAucRange(s.aucCi)
            return (
              <tr key={s.name} data-testid="source-row" data-source={s.name}>
                <th scope="row" className="sticky left-0 z-10 bg-white py-2.5 pr-3 pl-3 align-top font-medium text-navy-900">
                  <span className="block min-w-[8rem] max-w-[14rem]">
                    {s.name}
                    {note ? <span className="mt-0.5 block text-xs leading-5 font-normal text-navy-600">{note}</span> : null}
                  </span>
                </th>
                <td className="px-3 py-2.5 align-top whitespace-nowrap tabular-nums">
                  {formatCount(s.nPos)} / {formatCount(s.nNeg)}
                </td>
                <td className="px-3 py-2.5 align-top">
                  <RateCell r={s.sensitivity} applies={s.measures === 'both' || s.measures === 'sensitivity'} />
                  <SeverityLine label="Mild DR" r={s.mild} />
                  <SeverityLine label="Moderate or worse DR" r={s.referable} />
                </td>
                <td className="px-3 py-2.5 align-top">
                  <RateCell r={s.specificity} applies={s.measures === 'both' || s.measures === 'specificity'} />
                </td>
                <td className="py-2.5 pr-3 pl-3 align-top">
                  {s.measures !== 'both' ? (
                    <NotApplicable />
                  ) : s.auc === null ? (
                    <Pending>too few images</Pending>
                  ) : (
                    <>
                      <span className="tabular-nums">{formatMetric(s.auc, 'decimal')}</span>
                      {aucRange ? <span className="block text-xs whitespace-nowrap text-navy-600">{aucRange}</span> : null}
                    </>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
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
              {datasets.map((d) => {
                const note = datasetNote(d)
                return (
                  <tr key={d.name}>
                    <th scope="row" className="py-3 pr-3 pl-4 align-top font-medium sm:pl-5">
                      {/* Narrow on phones, so the next column peeks in and shows that the table scrolls. */}
                      <span className="block min-w-[11rem] max-w-[15rem] sm:max-w-md">
                        {d.url ? <ExternalLink href={d.url}>{d.name}</ExternalLink> : d.name}
                        {/* Under the name, so it is visible on phones without scrolling the table sideways. */}
                        {note ? (
                          <span
                            className="mt-1.5 block rounded-lg bg-risk-possible-bg/70 px-2.5 py-1.5 text-xs leading-5 font-normal text-navy-800"
                            data-testid="dataset-note"
                          >
                            <span className="font-semibold">Note:</span> {note}
                          </span>
                        ) : null}
                      </span>
                    </th>
                    <td className="px-3 py-3 align-top text-navy-700">{d.license || <Pending />}</td>
                    <td className="px-3 py-3 align-top">{imagesText(d)}</td>
                    <td className="py-3 pr-4 pl-3 align-top text-navy-700 sm:pr-5">{datasetUse(d)}</td>
                  </tr>
                )
              })}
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
    'Percentages are not your personal chance',
    'The percentages are calibrated on validation images whose mix of healthy and diseased eyes is not that of any real population. In a population where a condition is rarer (for example, people without symptoms), the same image would usually have a lower true probability, and more flags will be false alarms.',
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
