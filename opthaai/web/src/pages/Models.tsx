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
 * Layout: booktabs tables (each value with its 95 percent range under it;
 * wide tables scroll sideways on phones with the first column fixed), facts
 * lists for single numbers, margin notes on how to read AUC, sensitivity and
 * specificity, and plain ruled sections per condition. No tiles or cards.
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
import { Fact, FactList } from '../components/content/StatTile.tsx'
import { Container, PageIntro } from '../components/layout/Container.tsx'
import { Noted } from '../components/layout/Noted.tsx'
import { ROUTE_META } from '../components/seo/routeMeta.ts'
import { Badge } from '../components/ui/Badge.tsx'
import { Button } from '../components/ui/Button.tsx'
import { Callout, Caution, Note } from '../components/ui/Callout.tsx'
import { Disclosure } from '../components/ui/Disclosure.tsx'
import { RiskBadge } from '../components/ui/RiskBadge.tsx'
import { Spinner } from '../components/ui/Spinner.tsx'
import { Table } from '../components/ui/Table.tsx'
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

/** Margin notes beside each model's introduction (two of the page's notes). */
const MODEL_NOTE: Record<ModelKind, string> = {
  fundus:
    'AUC: 1.000 is perfect, 0.500 is no better than chance. The 95% range under each value shows how sure that number is; wide ranges come from few test images.',
  oct: 'Sensitivity: of the test images with the condition, the share shown as Possible or Likely. Specificity: of those without it, the share shown as Low.',
}

export default function Models() {
  usePageMeta(ROUTE_META['/models'])
  const { manifest, loading, error, reload } = useManifest()

  return (
    <Container>
      <PageIntro
        title="Models and accuracy"
        meta={manifest ? `models version ${manifest.version}` : undefined}
        lead={`How well each condition was detected on test images. Every number on this page is read from the published model manifest, the same file the analyzer uses.${
          manifest && hasPendingResults(manifest) ? ' Results that are not available yet are shown as pending.' : ''
        }`}
      />

      {loading ? (
        <p className="mt-10 flex items-center gap-3 text-ink-2">
          <Spinner label="" /> Loading model information...
        </p>
      ) : null}

      {error ? (
        <div className="mt-10 max-w-[40rem]">
          <ManifestLoadError error={error} onRetry={reload} />
        </div>
      ) : null}

      {manifest ? <ModelCard manifest={manifest} /> : null}

      <Limitations />
    </Container>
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
        <Button size="sm" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      }
    >
      <div data-testid="manifest-error" data-kind={kind}>
        <p>{MANIFEST_ERROR_TEXT[kind]}</p>
        <details className="mt-2 font-sans text-[0.8125rem] leading-normal text-ink-2">
          <summary className="cursor-pointer font-semibold text-ink select-none">Technical details</summary>
          <p className="mt-1 break-words">{manifestErrorDetail(error)}</p>
        </details>
      </div>
    </Callout>
  )
}

/** True when any condition of either model has no test AUC yet (demo models, or a model still being tested). */
function hasPendingResults(manifest: Manifest): boolean {
  return manifest.stub || (['fundus', 'oct'] as const).some((k) => !hasAnyMetrics(manifest.models[k]) || manifest.models[k].tasks.some((t) => t.metrics?.auc == null))
}

/** Everything below the page intro for a loaded manifest (exported for tests). */
export function ModelCard({ manifest }: { manifest: Manifest }) {
  const gate = gateMetrics(manifest)
  const pretrained = pretrainedWeights(manifest)
  return (
    <>
      <div className="mt-10 max-w-[40rem] space-y-6">
        {manifest.stub ? (
          <Caution title="Demo models: predictions are random">
            The models installed right now are placeholders with random weights and the final input and output
            format. They have not been validated, so all metrics are pending. Do not use their results for anything.
          </Caution>
        ) : null}
        <KeyFacts datasetNotes={hasDatasetNotes(manifest)} />
        <ReadingGuide />
      </div>

      <section aria-labelledby="glance-title" className="mt-18 max-sm:mt-12">
        <h2 id="glance-title" className="type-h2 mb-4 max-w-[40rem]">
          At a glance
        </h2>
        <GlanceTable manifest={manifest} gateAccuracy={formatMetric(gate.accuracy, 'percent')} />
      </section>

      {(['fundus', 'oct'] as const).map((kind) => (
        <ModelSection key={kind} kind={kind} spec={manifest.models[kind]} />
      ))}

      <section aria-labelledby="gate-title" className="mt-18 max-sm:mt-12">
        <h2 id="gate-title" className="type-h2 max-w-[40rem]">
          Image type check
        </h2>
        <p className="mt-4 max-w-[40rem]">
          A small classifier runs first and estimates whether the image is {gateLabelList(manifest.gate.labels)}. When the top answer is a fundus photo or OCT scan with at least {thresholdPercent(manifest.gate.min_confidence)}{' '}
          confidence, the matching model is selected automatically; otherwise you are asked to choose.
        </p>
        <FactList className="mt-6 max-w-[40rem]">
          <Fact label="Accuracy" value={formatMetric(gate.accuracy, 'percent')} />
          <Fact label="Balanced accuracy" value={formatMetric(gate.balanced, 'percent')} />
          <Fact label="Test images" value={formatMetric(gate.n, 'integer')} />
        </FactList>
      </section>

      <section aria-labelledby="data-title" className="mt-18 max-sm:mt-12">
        <h2 id="data-title" className="type-h2 max-w-[40rem]">
          Training and test data
        </h2>
        <p className="mt-4 max-w-[40rem]">
          The models were trained and tested on public research datasets. Images that nearly duplicate a test image
          were removed from training. Full citations are on the <Link to="/about#data">About page</Link>.
        </p>
        {(['fundus', 'oct'] as const).map((kind) => (
          <DatasetTable key={kind} kind={kind} datasets={manifest.models[kind].datasets} />
        ))}
        {pretrained.length > 0 ? (
          <div className="mt-10 max-w-[40rem]">
            <h3 className="type-h3">Starting weights</h3>
            <p className="mt-2 text-[0.9375rem] leading-[1.55] text-ink-2">The networks were initialized from these publicly shared pretrained weights.</p>
            <ul className="bullets mt-3 text-base">
              {pretrained.map((p) => (
                <li key={p.name}>
                  {p.url ? <ExternalLink href={p.url}>{p.name}</ExternalLink> : <span>{p.name}</span>}
                  {p.license ? <span className="font-sans text-[0.875rem] text-ink-3">, license: {p.license}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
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

/** An empty cell of the glance table: nothing to see, "Does not apply" for screen readers. */
function NoValue() {
  return <span className="sr-only">Does not apply</span>
}

/**
 * The three networks side by side: what each does, its input, heatmap grid
 * and download size, plus the image type check's confidence and accuracy.
 * Cells that do not apply to a network stay empty.
 */
function GlanceTable({ manifest, gateAccuracy }: { manifest: Manifest; gateAccuracy: string }) {
  const kinds = ['fundus', 'oct'] as const
  const outputs = (m: ModelSpec) => {
    const n = m.tasks.filter((t) => t.key !== ABNORMAL_KEY).length
    return `${n} conditions${m.tasks.some((t) => t.key === ABNORMAL_KEY) ? ' plus an any-abnormality score' : ''}${
      m.grade ? ` and a ${m.grade.labels.length}-level DR grade` : ''
    }`
  }
  const rows: [string, ReactNode, ReactNode, ReactNode][] = [
    ['Job', 'Recognizes fundus photos, OCT scans and other images', outputs(manifest.models.fundus), outputs(manifest.models.oct)],
    ['Network', <NoValue />, 'EfficientNet-B0 convolutional network', 'EfficientNet-B0 convolutional network'],
    [
      'Input',
      `${manifest.gate.size} x ${manifest.gate.size} pixels`,
      ...kinds.map((k) => `${manifest.models[k].size} x ${manifest.models[k].size} pixels${k === 'oct' ? ', grayscale' : ', color'}`),
    ] as [string, ReactNode, ReactNode, ReactNode],
    ['Heatmap grid', <NoValue />, ...kinds.map((k) => `${manifest.models[k].cam_size} x ${manifest.models[k].cam_size}`)] as [string, ReactNode, ReactNode, ReactNode],
    ['Auto-select confidence', thresholdPercent(manifest.gate.min_confidence), <NoValue />, <NoValue />],
    ['Accuracy', gateAccuracy === 'pending' ? <Pending /> : gateAccuracy, <NoValue />, <NoValue />],
    ['Download', formatBytes(manifest.gate.bytes), ...kinds.map((k) => formatBytes(manifest.models[k].bytes))] as [string, ReactNode, ReactNode, ReactNode],
  ]
  return (
    <>
      <Table label="The three networks at a glance" scrollHint>
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Detail</span>
            </th>
            <th scope="col" className="min-w-[10rem]">
              Image type check
            </th>
            {kinds.map((k) => (
              <th key={k} scope="col" className="min-w-[11rem]">
                {MODEL_TITLE[k]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, ...cells]) => (
            <tr key={label}>
              <th scope="row" className="min-w-[7.5rem]">
                {label}
              </th>
              {cells.map((c, i) => (
                <td key={i} className={label === 'Download' || label === 'Accuracy' || label === 'Auto-select confidence' ? 'font-sans tabular-nums' : undefined}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </Table>
      <p className="mt-2 max-w-[40rem] font-sans text-[0.875rem] leading-normal text-ink-3">
        Total download {formatBytes(totalDownloadBytes(manifest))}, with the engine that runs the models. Each file is
        downloaded only when it is first needed.
      </p>
    </>
  )
}

/** The four things to know before reading any number on this page, in plain words. */
function KeyFacts({ datasetNotes }: { datasetNotes: boolean }) {
  return (
    <Note title="Before you read the numbers">
      <ul className="bullets mt-1">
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
    </Note>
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
      `Whether the percentages matched how often the condition was really present on the test images, judged by the calibration intercept (0 is perfect). Between -${lim} and +${lim} this page says about right. Below -${lim} the percentages were somewhat too high, and at -${strong} or below much too high: there, of images shown as 10 percent, only about ${example(-CALIBRATION_STRONG_LIMIT)} or fewer had the condition. Above +${lim} they were somewhat too low, and at +${strong} or above much too low: of images shown as 10 percent, about ${example(CALIBRATION_STRONG_LIMIT)} or more had the condition. Like the percentages themselves, this depends on the mix of images in each dataset.`,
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
    <Disclosure summary="How to read these numbers" className="border-t border-rule">
      <dl className="space-y-4">
        {terms.map(([t, d]) => (
          <div key={t}>
            <dt className="font-[650] text-ink">{t}</dt>
            <dd className="mt-0.5 text-[0.9375rem] leading-[1.55] text-ink-2">{d}</dd>
          </div>
        ))}
      </dl>
    </Disclosure>
  )
}

function Pending({ children = 'pending' }: { children?: ReactNode }) {
  return <span className="font-serif font-normal text-ink-3 italic">{children}</span>
}

function Metric({ value, kind = 'percent' }: { value: number | null | undefined; kind?: 'percent' | 'decimal' | 'integer' }) {
  const s = formatMetric(value ?? null, kind)
  return s === 'pending' ? <Pending /> : <span className="tabular-nums">{s}</span>
}

/** Name cell content of a condition: the name and, if experimental, the label with its reasons. */
function ExperimentalNote({ task, compact }: { task: TaskSpec; compact?: boolean }) {
  if (!task.experimental) return null
  const reasons = experimentalReasons(task)
  if (compact) {
    // One sentence, later reasons in lower case: "Only 95 training images with the condition; trained on a single data source".
    const reasonText = experimentalReasonText(task)
    return (
      <>
        <span className="block">
          <Badge tone="experimental">Experimental</Badge>
        </span>
        {reasonText ? (
          <span className="mt-0.5 block max-w-[22rem] font-serif text-[0.8125rem] leading-snug font-normal text-exp">{reasonText}</span>
        ) : null}
      </>
    )
  }
  return (
    <div className="mt-2 max-w-[40rem] font-serif text-[0.9375rem] leading-[1.55] text-exp" data-testid="experimental-reason">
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
  )
}

function SummaryRow({ kind, task }: { kind: ModelKind; task: TaskSpec }) {
  const m = task.metrics
  const isAbnormal = task.key === ABNORMAL_KEY
  return (
    <tr>
      <th scope="row" className="min-w-[9rem] max-sm:max-w-[11rem]">
        <Link to={modelsHref(kind, task.key)}>{isAbnormal ? `${task.name} (summary score)` : task.name}</Link>
        <ExperimentalNote task={task} compact />
      </th>
      <td className="num">
        <Metric value={m?.auc} kind="decimal" />
        {m?.auc_ci ? <span className="ci">{formatCI(m.auc_ci)}</span> : null}
      </td>
      <td className="num">
        <Metric value={m?.sensitivity} />
      </td>
      <td className="num">
        <Metric value={m?.specificity} />
      </td>
      <td className="num">
        {thresholdPercent(task.thresholds.screen)} / {thresholdPercent(task.thresholds.high)}
      </td>
    </tr>
  )
}

function ModelSection({ kind, spec }: { kind: ModelKind; spec: ModelSpec }) {
  const titleId = `${kind}-model-title`
  const ordered = [...spec.tasks.filter((t) => t.key === ABNORMAL_KEY), ...spec.tasks.filter((t) => t.key !== ABNORMAL_KEY)]
  const grade = spec.grade ? gradeMetrics(spec) : null
  const gradeSources = spec.grade ? perSourceMetrics(spec.grade.metrics) : []
  const measured = hasAnyMetrics(spec)
  const notes = modelDatasetNotes(spec)
  // Dataset notes given under "Overall result" (as a note, or for datasets graded for one condition only, in the
  // limited-grading sentence that says the same): the conditions below do not repeat them.
  const overall = overallOutcomes(spec)
  const overallNotes = overall?.noCondition && overall.condition ? notesFor(overall.testSets, notes) : []

  return (
    <section aria-labelledby={titleId} id={`${kind}-model`} className="mt-18 max-sm:mt-12">
      <h2 id={titleId} className="type-h2 max-w-[40rem]">
        {MODEL_TITLE[kind]}
      </h2>
      {!measured ? (
        <p className="mt-1">
          <Badge tone="warning">Test results pending</Badge>
        </p>
      ) : null}
      <Noted className="mt-4" note={MODEL_NOTE[kind]}>
        <p>
          {kind === 'fundus' ? 'Color retinal photographs' : 'OCT B-scans of the macula'}, {spec.size} x {spec.size} pixels,{' '}
          {formatBytes(spec.bytes)} download. Sensitivity and specificity are measured at the Possible cut-off, the
          start of the Possible band.
        </p>
      </Noted>

      <Table className="mt-6" caption="Test results per condition" label={`${MODEL_TITLE[kind]}: test results per condition`} scrollHint>
        <thead>
          <tr>
            <th scope="col">Condition</th>
            <th scope="col" className="num">
              AUC (95% range)
            </th>
            <th scope="col" className="num">
              Sensitivity
            </th>
            <th scope="col" className="num">
              Specificity
            </th>
            <th scope="col" className="num">
              Cut-offs (Possible / Likely)
            </th>
          </tr>
        </thead>
        <tbody>
          {ordered.map((t) => (
            <SummaryRow key={t.key} kind={kind} task={t} />
          ))}
        </tbody>
      </Table>

      <OverallResultCard kind={kind} spec={spec} notes={notes} />

      <h3 className="type-h3 mt-12">Results per condition</h3>
      {ordered.map((t) => (
        <TaskAccuracyCard key={t.key} kind={kind} task={t} notes={notes} shown={overallNotes} datasets={spec.datasets} />
      ))}

      {spec.grade && grade ? (
        <div className="mt-12 max-w-[40rem]">
          <h3 className="type-h3">Diabetic retinopathy severity grade</h3>
          <p className="mt-2">
            Alongside the yes/no estimates, the fundus model predicts one of {spec.grade.labels.length} grades:{' '}
            {spec.grade.labels.join(', ')}. Agreement with expert grades is measured with the quadratic weighted
            kappa (1.0 is perfect agreement, 0 is chance).
          </p>
          <FactList className="mt-4">
            <Fact label="Quadratic weighted kappa" value={formatMetric(grade.qwk, 'decimal')} />
            <Fact label="Test images" value={formatMetric(grade.n, 'integer')} />
            <Fact label="Test sets" value={grade.testSets.length ? grade.testSets.join(', ') : 'pending'} />
          </FactList>
          {gradeSources.length > 0 ? (
            <ul className="bullets mt-4 text-[0.9375rem] leading-[1.55]">
              {gradeSources.map((s) => (
                <li key={s.source}>
                  <span className="font-semibold">{s.source}</span>: kappa {formatMetric(s.qwk, 'decimal')}
                  {s.referableAuc !== null ? `, referable DR AUC ${formatMetric(s.referableAuc, 'decimal')}` : ''}
                  {s.n !== null ? ` (${formatMetric(s.n, 'integer')} images)` : ''}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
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
  const tests = TEST_IMAGES[kind]
  const limited = limitedGrading(spec)
  // The limited-grading sentence already says what the notes of those datasets say: no note line repeats it.
  const limitedSets = new Set(limited.flatMap((g) => g.sets))
  const setNotes = (o ? notesFor(o.testSets, notes) : []).filter((n) => !limitedSets.has(n.source))
  const nc = o?.noCondition
  const c = o?.condition
  // An overall Possible that is at least as common in eyes without a condition as in eyes with one.
  const possibleNotInformative = !!nc && !!c && nc.possible / nc.n >= c.possible / c.n
  // The summary's three shares on one scale.
  const per = nc && c ? sharedScale([nc.low, nc.n], [c.likely, c.n], [c.low, c.n]) : 10
  const byCondition = o ? spec.tasks.filter((t) => t.key !== ABNORMAL_KEY && o.byCondition[t.key]) : []
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mt-12" data-testid="overall-result-card">
      <h3 id={`${id}-title`} className="type-h3">
        Overall result
      </h3>
      <p className="mt-3 max-w-[40rem]" data-testid="overall-rule">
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
          <p className="mt-4 max-w-[40rem]" data-testid="overall-summary">
            Of the {tests} graded as showing no condition, {frequencyWords(nc.low, nc.n, per)} were Low
            ({countOf(nc.low, nc.n)}). Of those graded as showing a condition, {frequencyWords(c.likely, c.n, per)} were
            Likely ({countOf(c.likely, c.n)}), and {frequencyWords(c.low, c.n, per)} were Low ({countOf(c.low, c.n)}), so
            a Low result does not rule out eye disease.
          </p>
          {/* Phones: each group as a short list of figures (the table would need sideways scrolling); the table from sm up. */}
          <div className="mt-6 grid gap-6 sm:hidden" data-testid="overall-stack">
            <OverallStack label="Without any condition" g={nc} />
            <OverallStack label="With a condition" g={c} />
          </div>
          <div className="mt-6 hidden sm:block" data-testid="overall-table">
            <Table
              caption="Overall result on test images without and with a condition"
              label={`${MODEL_TITLE[kind]}: overall result on test images without and with a condition`}
            >
              <OverallHead first="Test images" />
              <tbody>
                <OverallRow label="Without any condition" g={nc} />
                <OverallRow label="With a condition" g={c} />
              </tbody>
            </Table>
          </div>
          <p className="mt-3 max-w-[40rem] text-[0.9375rem] leading-[1.55] text-ink-2">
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
          <DatasetNotes notes={setNotes} className="mt-3" />
          {byCondition.length > 0 || o.perSource.length > 0 ? (
            <div className="mt-6 border-t border-rule">
              {byCondition.length > 0 ? (
                <Disclosure variant="plain" summary="Each condition as a borderline finding">
                  <BorderlineConditionTable kind={kind} tasks={byCondition} outcomes={o} />
                </Disclosure>
              ) : null}
              {o.perSource.length > 0 ? (
                <Disclosure variant="plain" summary="Each test dataset">
                  <OverallSourceTable kind={kind} sources={o.perSource} />
                </Disclosure>
              ) : null}
            </div>
          ) : null}
        </>
      ) : (
        <p className="mt-4 max-w-[40rem]" data-testid="overall-pending">
          How often the overall result was Low, Possible or Likely on test images: <Pending />.
        </p>
      )}
    </section>
  )
}

function OverallHead({ first }: { first: string }) {
  return (
    <thead>
      <tr>
        <th scope="col">{first}</th>
        <th scope="col" className="num">
          Low
        </th>
        <th scope="col" className="num">
          Possible
        </th>
        <th scope="col" className="num">
          Likely
        </th>
        <th scope="col" className="num">
          Low with a borderline finding
        </th>
      </tr>
    </thead>
  )
}

function OverallCells({ g }: { g: OverallGroup }) {
  return (
    <>
      <td className="num">{sharePercentCount(g.low, g.n)}</td>
      <td className="num">{sharePercentCount(g.possible, g.n)}</td>
      <td className="num">{sharePercentCount(g.likely, g.n)}</td>
      <td className="num">{g.lowWithBorderline === null ? <Pending /> : sharePercentCount(g.lowWithBorderline, g.n)}</td>
    </>
  )
}

/** Count under a row name, in the sans (a number read as data). */
function RowCount({ children }: { children: ReactNode }) {
  return <span className="mt-0.5 block font-sans text-[0.8125rem] leading-snug font-normal text-ink-3">{children}</span>
}

function OverallRow({ label, g }: { label: string; g: OverallGroup }) {
  return (
    <tr data-testid="overall-row">
      <th scope="row" className="min-w-[9rem]">
        {label}
        <RowCount>{formatCount(g.n)} images</RowCount>
      </th>
      <OverallCells g={g} />
    </tr>
  )
}

/** A group of the overall table as a short list of figures, for phones: each band with its share and count. */
function OverallStack({ label, g }: { label: string; g: OverallGroup }) {
  const items: [string, string | null][] = [
    ['Low', sharePercentCount(g.low, g.n)],
    ['Possible', sharePercentCount(g.possible, g.n)],
    ['Likely', sharePercentCount(g.likely, g.n)],
    ['Low with a borderline finding', g.lowWithBorderline === null ? null : sharePercentCount(g.lowWithBorderline, g.n)],
  ]
  return (
    <div data-testid="overall-stack-group">
      <p className="text-base font-semibold text-ink">
        {label} <span className="font-sans text-[0.875rem] font-normal text-ink-3">({formatCount(g.n)} images)</span>
      </p>
      <dl className="mt-2 border-t-[1.5px] border-ink">
        {items.map(([band, value]) => (
          <div key={band} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 border-b border-rule py-1.5 last:border-b-[1.5px] last:border-ink">
            <dt className="text-[0.9375rem] leading-snug text-ink">{band}</dt>
            <dd className="text-right font-sans text-[0.9375rem] text-ink tabular-nums">{value ?? <Pending />}</dd>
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
      <p className="max-w-[40rem]">
        How often a Low overall result listed each condition as a borderline finding. Where it was clearly more common in
        images with that condition than in images without any condition (at least {BORDERLINE_MORE_COMMON_RATIO} times as
        common), a borderline finding of that condition points towards it rather than away from it, and the result card
        says so. Where the shares are close, the result card says that it cannot tell the two apart.
      </p>
      <Table
        className="mt-4"
        label={`${MODEL_TITLE[kind]}: Low results with each condition as a borderline finding`}
        scrollHint
        data-testid="borderline-condition-table"
      >
        <thead>
          <tr>
            <th scope="col">Condition</th>
            <th scope="col" className="num">
              Images with this condition
            </th>
            <th scope="col" className="num">
              Images without any condition
            </th>
            <th scope="col">Compared</th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((t) => {
            const b = outcomes.byCondition[t.key]
            const how = compareBorderline(b)
            const more = how === 'more'
            return (
              <tr key={t.key} data-testid="borderline-condition-row" data-key={t.key} data-more-common-with-condition={more}>
                <th scope="row" className="min-w-[9rem] max-sm:max-w-[11rem]">
                  {nameWithExperimental(t.name, t.experimental)}
                  {more ? (
                    // Phones: the Compared column is off screen until the table is scrolled, so the cue also
                    // sits under the name (hidden from screen readers, which read the column).
                    <span aria-hidden="true" className="mt-0.5 block font-sans text-[0.8125rem] leading-snug font-bold text-risk-possible sm:hidden">
                      {BORDERLINE_COMPARED.more}
                    </span>
                  ) : null}
                </th>
                <td className={cn('num', more && 'font-bold')}>
                  {sharePercentCount(b.condition.lowWithBorderline, b.condition.n)}
                  <span className="ci">of {formatCount(b.condition.n)}</span>
                </td>
                <td className="num">
                  {sharePercentCount(b.noCondition.lowWithBorderline, b.noCondition.n)}
                  <span className="ci">of {formatCount(b.noCondition.n)}</span>
                </td>
                <td className="min-w-[9rem] font-sans text-[0.875rem]" data-testid="borderline-compared">
                  {more ? (
                    <span className="font-bold text-risk-possible">{BORDERLINE_COMPARED.more}</span>
                  ) : (
                    <span className="text-ink-2">{BORDERLINE_COMPARED[how]}</span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </Table>
      <p className="mt-3 max-w-[40rem] text-[0.9375rem] leading-[1.55] text-ink-2">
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
    <Table label={`${MODEL_TITLE[kind]}: overall result on each test dataset`} scrollHint>
      <OverallHead first="Dataset and images" />
      <tbody>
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
                    <th scope="row" className="min-w-[9rem] max-sm:max-w-[11rem]">
                      {s.name}
                      <RowCount>
                        {formatCount(g.n)} {who}
                      </RowCount>
                    </th>
                    <OverallCells g={g} />
                  </tr>,
                ]
              : [],
          ),
        )}
      </tbody>
    </Table>
  )
}

/** One headline number: label, value with its 95 percent range, and what it means. */
interface AccuracyFact {
  label: string
  value: string
  range: string | null
  meaning: string
}

/** The headline numbers of a condition as a facts list (label and meaning left, value and range right). */
function AccuracyFacts({ items }: { items: AccuracyFact[] }) {
  return (
    <dl className="mt-4 max-w-[40rem] border-t-[1.5px] border-ink">
      {items.map((f) => (
        <div
          key={f.label}
          className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 border-b border-rule py-2.5 last:border-b-[1.5px] last:border-ink"
        >
          <dt className="text-base leading-snug font-semibold text-ink">{f.label}</dt>
          <dd className="row-span-2 text-right font-sans">
            {f.value === 'pending' ? (
              <Pending />
            ) : (
              <span className="text-[1.125rem] leading-snug font-bold text-ink tabular-nums">{f.value}</span>
            )}
            {f.range ? <span className="block text-[0.8125rem] whitespace-nowrap text-ink-3 tabular-nums">95% range {f.range}</span> : null}
          </dd>
          <dd className="col-start-1 mt-0.5 text-[0.9375rem] leading-[1.5] text-ink-2">{f.meaning}</dd>
        </div>
      ))}
    </dl>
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
  shown,
  datasets,
}: {
  kind: ModelKind
  task: TaskSpec
  notes: ModelDatasetNotes
  /** Dataset notes already shown in this model's section (under "Overall result"). */
  shown: DatasetNoteRef[]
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
  // Dataset notes (e.g. split per image, not per patient) of the datasets behind the headline numbers, next to
  // them, unless the section already gave them under "Overall result".
  const shownSets = new Set(shown.map((n) => n.dataset))
  const headlineNotes = status === 'measured' && tested ? notesFor(a.testSets, notes).filter((n) => !shownSets.has(n.dataset)) : []
  return (
    <article
      id={id}
      aria-labelledby={titleId}
      className="mt-12 border-t-[1.5px] border-ink pt-4"
      data-testid="task-accuracy"
      data-key={task.key}
    >
      {/* The label follows the heading (not inside it), so the heading and the region it names keep the condition name alone. */}
      <div className="flex max-w-[40rem] flex-wrap items-baseline gap-x-2">
        <h4 id={titleId} className="font-serif text-[1.375rem] leading-[1.3] font-semibold text-ink">
          {isAbnormal ? `${task.name} (summary score)` : task.name}
        </h4>
        {task.experimental ? (
          <>
            {' '}
            <Badge tone="experimental">Experimental</Badge>
          </>
        ) : null}
      </div>
      <ExperimentalNote task={task} />

      {status === 'measured' ? (
        <>
          {tested ? <p className="mt-3 max-w-[40rem]">{tested}</p> : null}
          <DatasetNotes notes={headlineNotes} className="mt-3" />
          <AccuracyFacts
            items={[
              {
                label: 'AUC',
                value: formatMetric(a.auc, 'decimal'),
                range: formatAucRange(a.aucCi),
                meaning: 'How well it ranks images with the condition above those without (1 is perfect, 0.5 is chance).',
              },
              {
                label: 'Sensitivity',
                value: formatMetric(a.sensitivity.value, 'percent'),
                range: formatPercentRange(a.sensitivity.ci),
                meaning: `Of the test images with the condition, the share shown as Possible or Likely (${possible} or more).`,
              },
              {
                label: 'Specificity',
                value: formatMetric(a.specificity.value, 'percent'),
                range: formatPercentRange(a.specificity.ci),
                meaning: 'Of the test images without the condition, the share correctly shown as Low.',
              },
            ]}
          />
          {severity ? (
            <p className="mt-4 max-w-[40rem]" data-testid="severity-sentence">
              <strong className="font-[650]">By severity:</strong> {severitySentence(severity)} The pooled sensitivity
              above mixes both, so it overstates how often early disease is found.
            </p>
          ) : null}
          {cal ? (
            <p className="mt-4 max-w-[40rem]" data-testid="calibration-sentence">
              {cal}
            </p>
          ) : null}
        </>
      ) : status === 'too-few' ? (
        <p className="mt-3 max-w-[40rem]">
          There were too few test images with and without this condition to measure its accuracy. Results per dataset
          are in the details.
        </p>
      ) : (
        <p className="mt-3 max-w-[40rem]">
          Test results for this condition are <Pending />. Cut-offs: Possible from {possible}, Likely from{' '}
          {thresholdPercent(task.thresholds.high)}.
        </p>
      )}

      {status !== 'pending' ? (
        <Disclosure
          variant="plain"
          className="mt-4 border-t border-rule"
          summary={
            <>
              Details<span className="sr-only"> for {task.name}</span>: each dataset, each band, percentages and cut-offs
            </>
          }
        >
          <TaskDetails task={task} a={a} notes={notes} shown={[...shown, ...headlineNotes]} />
        </Disclosure>
      ) : null}

      {!isAbnormal ? (
        <p className="mt-3 font-sans text-[0.875rem]">
          <Link to={conditionHref(kind, task.key)}>
            Read about this condition in the guide<span className="sr-only">: {task.name}</span>
          </Link>
        </p>
      ) : null}
    </article>
  )
}

function DetailHeading({ children }: { children: ReactNode }) {
  return <h5 className="font-serif text-[1.0625rem] leading-snug font-semibold text-ink">{children}</h5>
}

/**
 * Dataset caveats ("Note on OCTDL: split per image ..."), one per line;
 * datasets with the same note share its line ("Note on APTOS 2019, IDRiD and
 * Messidor-2: ...").
 */
function DatasetNotes({ notes, className }: { notes: DatasetNoteRef[]; className?: string }) {
  if (notes.length === 0) return null
  const groups: { key: string; sources: string[]; note: string }[] = []
  for (const n of notes) {
    const same = groups.find((g) => g.note === n.note)
    if (same) same.sources.push(n.source)
    else groups.push({ key: n.dataset, sources: [n.source], note: n.note })
  }
  return (
    <ul className={cn('max-w-[40rem] space-y-2', className)} data-testid="task-dataset-notes">
      {groups.map((g) => (
        <li key={g.key} className="border-l-2 border-rule-strong pl-3 text-[0.9375rem] leading-[1.55] text-ink-2">
          <span className="font-[650] text-ink">Note on {joinList(g.sources)}:</span> {g.note}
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
    <div className="space-y-8 pt-1">
      <section>
        <DetailHeading>Each test dataset</DetailHeading>
        {a.sources.length > 0 ? (
          <>
            <p className="mt-1 max-w-[40rem]">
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
            <DatasetNotes notes={tableNotes} className="mt-3" />
          </>
        ) : (
          <p className="mt-1 max-w-[40rem]">Results per dataset are not available for this version.</p>
        )}
      </section>

      {a.bands.length > 0 ? (
        <section>
          <DetailHeading>What each result meant on test images</DetailHeading>
          <table className="booktabs mt-3 max-w-[40rem] border-t-[1.5px] border-ink">
            <caption className="sr-only">{task.name}: how many test images in each band had the condition</caption>
            <thead className="sr-only">
              <tr>
                <th scope="col">Shown as</th>
                <th scope="col">Test images with the condition</th>
              </tr>
            </thead>
            <tbody>
              {a.bands.map((b) => (
                <tr key={b.band}>
                  <th scope="row" className="w-px whitespace-nowrap sm:w-28">
                    <RiskBadge band={b.band} size="sm" />
                  </th>
                  <td>{bandOutcomeSentence(b)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {testShare ? (
            <p className="mt-2 max-w-[40rem] text-[0.9375rem] leading-[1.55] text-ink-2">
              These shares depend on how common the condition was among the test images ({testShare}), so they are not
              anyone&apos;s personal chance either.
            </p>
          ) : null}
        </section>
      ) : null}

      <section>
        <DetailHeading>How well the percentages matched</DetailHeading>
        <p className="mt-1 max-w-[40rem]">
          {calibrationSentence(c) ?? 'Not measured: too few test images with and without the condition.'}
        </p>
        {sourceCal.length > 1 ? (
          <ul className="bullets mt-2 max-w-[40rem] [&>li+li]:mt-1">
            {sourceCal.map((s) => (
              <li key={s.name}>
                {s.name}: {calibrationWords(s.calibration)}
              </li>
            ))}
          </ul>
        ) : null}
        {c && (c.intercept !== null || c.slope !== null || c.brier !== null) ? (
          <p className="mt-2 max-w-[40rem] font-sans text-[0.875rem] leading-normal text-ink-3">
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
    <div className="mt-1 max-w-[40rem] space-y-2">
      <p>
        Possible from <strong className="font-sans font-bold tabular-nums">{possible}</strong>, Likely from{' '}
        <strong className="font-sans font-bold tabular-nums">{likely}</strong>.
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
    <span className="font-serif text-ink-3 italic" title="Does not apply to this dataset">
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
      {range ? <span className="ci">{range}</span> : null}
    </>
  )
}

/** "Mild DR: 28.1% of 270 (23.1% to 33.8%)" under a dataset's sensitivity; nothing without the rate. */
function SeverityLine({ label, r }: { label: string; r: SeverityRate | null }) {
  if (!r || r.value === null) return null
  const range = formatPercentRange(r.ci)
  return (
    <span className="mt-1 block font-sans text-[0.8125rem] leading-snug text-ink-2" data-testid="severity-rate">
      {label}: <span className="font-bold text-ink tabular-nums">{formatMetric(r.value, 'percent')}</span>
      {r.n !== null ? ` of ${formatCount(r.n)}` : ''}
      {range ? ` (${range})` : ''}
    </span>
  )
}

/** Results per test dataset; one-class datasets show only the measure that applies, with a short note. */
function SourceTable({ task, sources }: { task: TaskSpec; sources: SourceResult[] }) {
  return (
    <Table className="mt-3" label={`${task.name}: results per test dataset`} scrollHint>
      <thead>
        <tr>
          <th scope="col">Dataset</th>
          <th scope="col" className="num">
            Images with / without
          </th>
          <th scope="col" className="num">
            Sensitivity
          </th>
          <th scope="col" className="num">
            Specificity
          </th>
          <th scope="col" className="num">
            AUC
          </th>
        </tr>
      </thead>
      <tbody>
        {sources.map((s) => {
          const note = s.headline ? null : oneClassNote(s.measures)
          const aucRange = formatAucRange(s.aucCi)
          return (
            <tr key={s.name} data-testid="source-row" data-source={s.name}>
              <th scope="row" className="min-w-[8rem] max-w-[16rem] max-sm:max-w-[10rem]">
                {s.name}
                {note ? <span className="mt-0.5 block text-[0.875rem] leading-snug font-normal text-ink-2">{note}</span> : null}
              </th>
              <td className="num">
                {formatCount(s.nPos)} / {formatCount(s.nNeg)}
              </td>
              <td className="num">
                <RateCell r={s.sensitivity} applies={s.measures === 'both' || s.measures === 'sensitivity'} />
                <SeverityLine label="Mild DR" r={s.mild} />
                <SeverityLine label="Moderate or worse DR" r={s.referable} />
              </td>
              <td className="num">
                <RateCell r={s.specificity} applies={s.measures === 'both' || s.measures === 'specificity'} />
              </td>
              <td className="num">
                {s.measures !== 'both' ? (
                  <NotApplicable />
                ) : s.auc === null ? (
                  <Pending>too few images</Pending>
                ) : (
                  <>
                    <span className="tabular-nums">{formatMetric(s.auc, 'decimal')}</span>
                    {aucRange ? <span className="ci">{aucRange}</span> : null}
                  </>
                )}
              </td>
            </tr>
          )
        })}
      </tbody>
    </Table>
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
      <span className="font-bold tabular-nums">{formatMetric(c.total, 'integer')}</span>
      {parts.length ? <span className="ci">{parts.join(', ')}</span> : null}
    </>
  )
}

function DatasetTable({ kind, datasets }: { kind: ModelKind; datasets: DatasetSpec[] }) {
  return (
    <div className="mt-10">
      <h3 className="type-h3 max-w-[40rem]">{MODEL_TITLE[kind]}</h3>
      {datasets.length === 0 ? (
        <p className="mt-3 max-w-[40rem] border-l-2 border-rule-strong pl-3 text-ink-2">
          Dataset details are pending. They will be listed here, with licenses and image counts, when the trained models
          are installed.
        </p>
      ) : (
        <Table
          className="mt-3"
          caption={<span className="sr-only">Datasets used for the {MODEL_NOUN[kind]}</span>}
          label={`Datasets used for the ${MODEL_NOUN[kind]}`}
          scrollHint
        >
          <thead>
            <tr>
              <th scope="col">Dataset</th>
              <th scope="col">License</th>
              <th scope="col" className="num">
                Images used
              </th>
              <th scope="col">How it was used</th>
            </tr>
          </thead>
          <tbody>
            {datasets.map((d) => {
              const note = datasetNote(d)
              return (
                <tr key={d.name}>
                  {/* Narrow on phones, so the next column peeks in and shows that the table scrolls. */}
                  <th scope="row" className="min-w-[10rem] max-w-[20rem] max-sm:max-w-[11rem]">
                    {d.url ? <ExternalLink href={d.url}>{d.name}</ExternalLink> : d.name}
                    {/* Under the name, so it is visible on phones without scrolling the table sideways. */}
                    {note ? (
                      <span className="mt-1.5 block text-[0.875rem] leading-snug font-normal text-ink-2" data-testid="dataset-note">
                        <span className="font-[650] text-ink">Note:</span> {note}
                      </span>
                    ) : null}
                  </th>
                  <td className="min-w-[9rem] text-[0.9375rem] text-ink-2">{d.license || <Pending />}</td>
                  <td className="num">{imagesText(d)}</td>
                  <td className="min-w-[8rem] text-[0.9375rem] text-ink-2">{datasetUse(d)}</td>
                </tr>
              )
            })}
          </tbody>
        </Table>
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
    <section aria-labelledby="limitations-title" id="limitations" className="mt-18 max-w-[40rem] max-sm:mt-12">
      <h2 id="limitations-title" className="type-h2">
        Limitations
      </h2>
      <p className="mt-4">OpthaAI is an educational screening aid, not a medical device, and these limits apply to every result.</p>
      <ol className="numbered mt-6">
        {LIMITATIONS.map(([t, d]) => (
          <li key={t}>
            <strong>{t}.</strong> {d}
          </li>
        ))}
      </ol>
      <p className="mt-8">
        See also <Link to="/how-it-works">How it works</Link> and the{' '}
        <Link to="/disclaimer">Terms and medical disclaimer</Link>.
      </p>
    </section>
  )
}
