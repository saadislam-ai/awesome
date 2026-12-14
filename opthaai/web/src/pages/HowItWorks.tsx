/**
 * How it works: image type check, preprocessing, the models, what the
 * percentage means (calibrated on validation images, not the chance of
 * having the disease), how the band cut-offs are chosen (with the exact rule
 * collapsed), the overall result (the band of the any-abnormality score,
 * raised to Likely when any condition is Likely; Possible conditions are
 * borderline findings) with how often it was Low on test images without a
 * condition (from the manifest), heatmaps, on-device inference and limits.
 * Sizes, labels, task counts and the example thresholds come from the manifest.
 * Layout: a contents list, then one plain section per step (h2 with the step
 * number for screen readers) in the 40rem column with margin notes, a lettered
 * figure of prepared images and a plain band scale. No step circles or icons.
 * By Dr. Saad Islam
 */
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { MedicalDisclaimer } from '../components/common/SafetyNotices.tsx'
import {
  borderlineMoreCommonWithCondition,
  countOf,
  experimentalReasonText,
  frequencyWords,
  joinList,
  overallOutcomes,
  sharedScale,
  specificityFloorConditions,
  thresholdPercent,
} from '../components/content/modelCard.ts'
import { Container, PageIntro } from '../components/layout/Container.tsx'
import { Noted } from '../components/layout/Noted.tsx'
import { Note } from '../components/ui/Callout.tsx'
import { Disclosure } from '../components/ui/Disclosure.tsx'
import { BandIcon, BAND_STYLES, RiskBadge } from '../components/ui/RiskBadge.tsx'
import { ROUTE_META } from '../components/seo/routeMeta.ts'
import {
  ABNORMAL_KEY,
  diseaseTasks,
  formatBytes,
  publicUrl,
  useManifest,
  type Manifest,
  type TaskSpec,
} from '../lib/manifest.ts'
import { BAND_ADVICE, BAND_LABEL, type Band } from '../lib/math.ts'
import { cn } from '../lib/cn.ts'
import { usePageMeta } from '../lib/usePageMeta.ts'

/** The sections of the page, in order (the contents list at the top links to them). */
const STEPS = [
  { id: 'reading', title: 'Reading your image, on your device' },
  { id: 'image-check', title: 'Checking the image type' },
  { id: 'preprocessing', title: 'Preparing the image exactly as in training' },
  { id: 'models', title: 'The models' },
  { id: 'probabilities', title: 'What the percentage means, and the risk bands' },
  { id: 'heatmaps', title: 'Heatmaps: where the model looked' },
  { id: 'on-device', title: 'Running on your device' },
  { id: 'limitations', title: 'Limitations' },
] as const

type StepId = (typeof STEPS)[number]['id']

export default function HowItWorks() {
  usePageMeta(ROUTE_META['/how-it-works'])
  const { manifest } = useManifest()

  return (
    <Container>
      <PageIntro title="How OpthaAI reads an image" lead="OpthaAI runs a short pipeline of models on your own device.">
        <nav aria-labelledby="steps-title">
          <h2 id="steps-title" className="sr-only">
            The steps at a glance
          </h2>
          <ol className="list-decimal space-y-1 pl-6 text-base marker:font-sans marker:font-bold marker:text-ink-3">
            {STEPS.map((s) => (
              <li key={s.id} className="pl-1">
                <a href={`#${s.id}`}>{s.title}</a>
              </li>
            ))}
          </ol>
        </nav>
      </PageIntro>

      <Step id="reading">
        <p>
          When you choose an image, your browser opens it locally, the same way it would display a photo. The file is
          never sent anywhere. Orientation information from the camera is applied, and very large images are scaled
          down in memory so that the analysis stays fast. Common formats such as JPG, PNG and WebP are supported.
        </p>
      </Step>

      <Step id="image-check">
        <p>
          A small, fast classifier looks at a {manifest ? `${manifest.gate.size} x ${manifest.gate.size}` : 'small'}{' '}
          pixel version of the image and estimates whether it is a retinal fundus photo, an OCT scan or something else.
          If it is a fundus photo or OCT scan with at least{' '}
          {manifest ? thresholdPercent(manifest.gate.min_confidence) : 'moderate'} confidence, the matching model is
          selected automatically.
        </p>
        <p>
          If the image does not look like either, you will see a warning and can choose the image type yourself or
          stop. You can always override the automatic choice. Results for images that are not fundus photos or OCT
          scans are meaningless.
        </p>
      </Step>

      <Step
        id="preprocessing"
        note="Automated tests check that the browser version gives the same numbers as the training code."
      >
        <p>
          The models are sensitive to how an image is framed and scaled, so OpthaAI prepares every image with exactly
          the same steps that were used to train them.
        </p>
        <ul>
          <li>
            <strong>Fundus photos:</strong> the round, bright field of view is found against the black camera border,
            the image is cropped to it and resized, keeping its shape, onto a black square of{' '}
            {manifest ? `${manifest.models.fundus.size} x ${manifest.models.fundus.size}` : 'a few hundred'} pixels.
          </li>
          <li>
            <strong>OCT scans:</strong> the image is converted to grayscale and resized to{' '}
            {manifest ? `${manifest.models.oct.size} x ${manifest.models.oct.size}` : 'a fixed square of'} pixels.
          </li>
          <li>The pixel values are then normalized (shifted and scaled) the same way as during training.</li>
        </ul>
        {manifest ? <PreprocessFigure manifest={manifest} /> : null}
        <p>
          Simple quality checks also run at this stage. Very dark, overexposed, low-contrast or blurry images get a
          warning, because poor image quality is one of the most common reasons for a wrong result.
        </p>
      </Step>

      <Step id="models">
        <p>
          Each model is a convolutional neural network (EfficientNet-B0), a type of model that learns visual patterns
          from many example images labeled by experts. There is one model for fundus photos
          {manifest ? ` (${diseaseTasks(manifest.models.fundus).length} conditions)` : ''} and one for OCT scans
          {manifest ? ` (${diseaseTasks(manifest.models.oct).length} conditions)` : ''}.
        </p>
        <ul>
          <li>
            <strong>Multi-label:</strong> every condition gets its own independent probability. They do not add up to
            100 percent, because one eye can have several conditions at once, or none.
          </li>
          {manifest?.models.fundus.tasks.some((t) => t.key === ABNORMAL_KEY) ||
          manifest?.models.oct.tasks.some((t) => t.key === ABNORMAL_KEY) ? (
            <li>
              <strong>Any abnormality:</strong> a separate summary score estimates whether the image shows any disease
              at all. Its band is the overall result at the top of the result, raised to Likely when any single
              condition is Likely (see <a href="#overall-result">the overall result</a> below), and every condition is
              also checked on its own.
              {manifest ? <ExperimentalSummaryNote manifest={manifest} /> : null}
            </li>
          ) : null}
          {manifest?.models.fundus.grade ? (
            <li>
              <strong>Diabetic retinopathy grade:</strong> the fundus model also estimates the severity on a{' '}
              {manifest.models.fundus.grade.labels.length}-step scale ({manifest.models.fundus.grade.labels.join(', ')}),
              shown as supporting detail.
            </li>
          ) : null}
          <li>
            <strong>Experimental conditions</strong> are those whose data are thin (few training or test images with
            the condition, or a single data source), whose measured accuracy is lower, or that do clearly worse on any
            one test dataset, for example by missing more cases there. They are labeled as experimental, with the
            reason, and are never shown as the main finding when a better-supported condition is flagged.
          </li>
        </ul>
        <p>
          The models were trained on public research datasets and tested on images they never saw during training.
          The headline accuracy of each condition uses only test datasets that contain images both with and without
          that condition. The <Link to="/models">Models page</Link> has the results per condition and per dataset,
          and the datasets used.
        </p>
      </Step>

      <Step id="probabilities">
        <p>
          A network&apos;s raw output is a score, not a probability. For most conditions OpthaAI converts the score
          into a percentage with a calibration fitted on separate validation images, so that, on images like the
          validation set, a 30 percent estimate means that roughly 30 in 100 similar images had the condition. When
          there were too few validation images with the condition (or without it) to fit a calibration, or the fit was
          unreliable, the score is converted to a percentage without that correction. This mostly affects experimental
          conditions, whose percentages may be less well calibrated.
        </p>
        <Note className="my-6">
          <p className="m-0">
            <strong>The percentage is not your chance of having the disease.</strong> It is the model&apos;s estimate,
            calibrated on validation images whose mix of healthy and diseased eyes comes from research datasets and is
            not that of any real population. In people without symptoms most of these conditions are much rarer, so
            the true chance is usually lower; in an eye clinic it can be higher. Go by the band and the advice, not
            the exact number.
          </p>
        </Note>
        <p>
          Each percentage is then placed in one of three bands, using two cut-offs (thresholds) chosen separately for
          each condition on the same validation images:
        </p>
        <BandLegend />
        <p>
          The lower cut-off, where Possible starts, is usually set so that at least about 90 percent of the validation
          images with the condition are shown as Possible or Likely (about 90 percent sensitivity). So usually up to
          about 1 in 10 can still be labeled Low, and more for the conditions where this cut-off had to be raised (see
          the next paragraph). The higher cut-off, where Likely starts, is set so that about 95 percent of the
          validation images without the condition stay below it (about 95 percent specificity).
        </p>
        <p>
          If at that lower cut-off fewer than 80 percent of the validation images without the condition would stay
          Low, the Possible cut-off is raised until 80 percent of them do (80 percent specificity). This stops a weaker
          model from flagging most healthy eyes, but it then catches fewer of the eyes with the condition, so a Low
          result rules that condition out less well.
          <SpecificityFloorList manifest={manifest} />
        </p>
        <p>
          Two simple rules keep the band in line with the number you see: an estimate of 50 percent or more is never
          Low, 90 percent or more is always Likely, and Likely always means at least 50 percent. Conditions with too
          few validation images use cut-offs of 30 and 70 percent.
        </p>
        <BandScaleExample manifest={manifest} />
        <p>
          How well this worked was then measured on separate test images that played no part in choosing the
          cut-offs. The <Link to="/models">Models page</Link> shows, for each condition, how many test images in each
          band really had the condition, and whether the percentages were about right, too high or too low.
        </p>
        <ThresholdRule />
        <h3 id="overall-result">The overall result</h3>
        <p>
          The band at the top of each result is the overall result. It is the band of the any-abnormality score,
          raised to Likely when any single condition is Likely. A condition in its Possible band does not raise it:
          it is listed as a <strong>borderline finding</strong>, and its own row still says Possible. The reason is
          that each condition&apos;s Possible cut-off is set low enough to catch most cases, so across{' '}
          {manifest ? `the ${diseaseTasks(manifest.models.fundus).length} conditions of the fundus photo model` : 'a dozen conditions'}{' '}
          many healthy eyes cross at least one of them. If every borderline finding raised the overall result, most
          healthy eyes would get Possible or Likely, and an overall Possible would then tell you very little.
        </p>
        <p>
          Borderline findings come up in many images that the graders found no condition in, but also in eyes with a
          condition, and a Low result does not rule out eye disease. What a borderline finding means depends on the
          condition: for some, a Low result with that borderline finding was more common in test images with the
          condition than in those without any condition. So a borderline finding keeps its
          own advice from the conditions guide: a borderline optic disc swelling still needs a doctor the same or the
          next day, and only borderline findings that need no quicker check are left to the next routine eye exam. When
          a finding needs a check sooner than the advice of the overall result, whatever that result, the top of the
          result says so: it names the finding (a borderline one as uncertain) with its next step and time frame, and a
          Low result is then not shown as reassuring. Its
          warning signs, listed with the next steps, still apply: symptoms such as a sudden loss of vision need
          same-day or emergency care whatever the result says.
        </p>
        <OverallNumbers manifest={manifest} />
      </Step>

      <Step id="heatmaps">
        <p>
          For each condition the model also produces a coarse map (
          {manifest
            ? `${manifest.models.fundus.cam_size} x ${manifest.models.fundus.cam_size} for fundus photos, ${manifest.models.oct.cam_size} x ${manifest.models.oct.cam_size} for OCT scans`
            : 'a small grid'}
          ) of how much each region of the image contributed to its score. This is called a class activation map. It
          is smoothed, colored and laid over the prepared image that the model actually saw.
        </p>
        <p>
          Heatmaps help you see whether the model focused on a plausible area, such as the optic disc for glaucoma or
          the macula for macular disease. They are not a lesion map: they are blurry by design, can highlight
          irrelevant areas, and a hot spot does not prove that disease is there.
        </p>
      </Step>

      <Step id="on-device" note="Because the analysis happens on your device, there is nothing to store, sell or leak.">
        <p>
          The models run in your browser with ONNX Runtime Web, compiled to WebAssembly, in a background thread so the
          page stays responsive. When your browser allows it, several processor cores are used at once.
        </p>
        <p>
          The first analysis downloads the model it needs
          {manifest
            ? ` (image type check ${formatBytes(manifest.gate.bytes)}, fundus ${formatBytes(manifest.models.fundus.bytes)}, OCT ${formatBytes(manifest.models.oct.bytes)})`
            : ''}
          . Your browser caches the files, so later analyses start much faster. No image, result or personal
          information is sent to a server: see the <Link to="/privacy">privacy page</Link>.
        </p>
      </Step>

      <Step id="limitations">
        <ul>
          <li>Results can be wrong in both directions: missed disease and false alarms both happen.</li>
          <li>Performance was measured on public research images, not in a clinical study. Real-world accuracy is usually lower.</li>
          <li>Image quality, camera type and population all affect results. Probabilities depend on how common a condition is.</li>
          <li>A single image is not an eye examination. Many conditions need other tests, and the edges of the retina are often not visible.</li>
          <li>
            The disease models were trained only on color fundus photos and OCT B-scans, mostly from adult screening
            and eye clinic populations. They were not validated for children, so results for children (including
            babies born prematurely) are not reliable.
          </li>
        </ul>
        <p>
          The full list is on the <Link to="/models#limitations">Models page</Link>.
        </p>
      </Step>

      <section aria-label="Next" className="mt-18 max-w-[40rem] max-sm:mt-12">
        <MedicalDisclaimer />
        <p className="mt-6">
          <Link to="/analyze">Analyze an image</Link>, or read the <Link to="/conditions">conditions guide</Link>.
        </p>
      </section>
    </Container>
  )
}

/**
 * One section of the page: an h2 (with "Step n:" for screen readers, as the
 * contents list numbers them) and the text in the reading column, with an
 * optional margin note beside it.
 */
function Step({ id, note, children }: { id: StepId; note?: ReactNode; children: ReactNode }) {
  const n = STEPS.findIndex((s) => s.id === id) + 1
  const title = STEPS[n - 1].title
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mt-18 max-sm:mt-12">
      <h2 id={`${id}-title`} className="type-h2 mb-4 max-w-[40rem]">
        <span className="sr-only">Step {n}: </span>
        {title}
      </h2>
      <Noted note={note}>
        <div className="prose-opthaai [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">{children}</div>
      </Noted>
    </section>
  )
}

/**
 * The original and the prepared image for a fundus and an OCT sample, as
 * lettered figures (a, b for the photo; c, d for the scan).
 */
function PreprocessFigure({ manifest }: { manifest: Manifest }) {
  const fundus = manifest.samples.find((s) => s.modality === 'fundus')
  const oct = manifest.samples.find((s) => s.modality === 'oct')
  if (!fundus && !oct) return null
  const pairs = [
    fundus && {
      sample: fundus,
      label: 'Fundus photo',
      after: `${manifest.models.fundus.size} x ${manifest.models.fundus.size}, cropped to the field of view`,
      afterClass: 'object-cover',
    },
    oct && {
      sample: oct,
      label: 'OCT scan',
      after: `${manifest.models.oct.size} x ${manifest.models.oct.size}, grayscale`,
      afterClass: 'object-fill grayscale',
    },
  ].filter((x): x is NonNullable<typeof x> => Boolean(x))
  const letters = 'abcd'
  return (
    <figure className="my-8">
      <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4">
        {pairs.flatMap((p, i) => [
          <div key={`${p.label}-original`} className="min-w-0">
            <img
              src={publicUrl(p.sample.file)}
              alt={`Original: ${p.sample.caption}`}
              loading="lazy"
              className="block aspect-square w-full bg-black object-contain"
            />
            <span className="mt-2 block font-serif text-[0.9375rem] leading-[1.35] text-ink">
              <b className="mr-1 font-sans text-[0.875rem] font-bold">{letters[2 * i]}</b>
              {p.label}, as added
            </span>
            <span className="mt-0.5 block font-sans text-[0.8125rem] leading-snug text-ink-3">{p.sample.credit}</span>
          </div>,
          <div key={`${p.label}-prepared`} className="min-w-0">
            <img
              src={publicUrl(p.sample.file)}
              alt={`Prepared for the model: ${p.after}`}
              loading="lazy"
              className={cn('block aspect-square w-full bg-black', p.afterClass)}
            />
            <span className="mt-2 block font-serif text-[0.9375rem] leading-[1.35] text-ink">
              <b className="mr-1 font-sans text-[0.875rem] font-bold">{letters[2 * i + 1]}</b>
              As the model sees it: {p.after}
            </span>
          </div>,
        ])}
      </div>
      <figcaption className="type-caption mt-4">
        Illustration of the preparation step. The analyzer shows the exact prepared image for your own upload.
      </figcaption>
    </figure>
  )
}

/** Which conditions had their Possible cut-off raised to 80 percent specificity (from the manifest). */
function SpecificityFloorList({ manifest }: { manifest: Manifest | null }) {
  const names = manifest ? specificityFloorConditions(manifest) : []
  if (names.length === 0) return null
  return (
    <>
      {' '}
      In this model version that applies to {joinList(names)}.
    </>
  )
}

/**
 * How often the overall result was Low on test images graded as showing no
 * condition, how often it was Low with a borderline finding, and that a Low
 * result with a borderline finding also came up in images graded as showing
 * a condition, per model (manifest `overall`); then the conditions for which
 * a Low result with that borderline finding was more common with the
 * condition. Nothing when the manifest has no such numbers.
 */
function OverallNumbers({ manifest }: { manifest: Manifest | null }) {
  if (!manifest) return null
  const parts = (['fundus', 'oct'] as const).flatMap((kind) => {
    const o = overallOutcomes(manifest.models[kind])
    if (!o) return []
    const nc = o.noCondition
    const c = o.condition
    // All shares of one model on one scale, so that they can be compared.
    const said: Array<[number, number]> = [[nc.low, nc.n]]
    if (nc.lowWithBorderline) said.push([nc.lowWithBorderline, nc.n])
    if (c.lowWithBorderline) said.push([c.lowWithBorderline, c.n])
    const per = sharedScale(...said)
    const low = frequencyWords(nc.low, nc.n, per)
    if (!low) return []
    const border = nc.lowWithBorderline ? frequencyWords(nc.lowWithBorderline, nc.n, per) : null
    const ill = c.lowWithBorderline ? frequencyWords(c.lowWithBorderline, c.n, per) : null
    const what = kind === 'oct' ? 'OCT test scans' : 'fundus test photos'
    const pointers = borderlineMoreCommonWithCondition(manifest.models[kind]).map((t) => t.name)
    return [
      `Of the ${what} graded as showing no condition, the overall result was Low for ${low} (${countOf(nc.low, nc.n)})${
        border && nc.lowWithBorderline ? `, and Low with at least one borderline finding for ${border} (${countOf(nc.lowWithBorderline, nc.n)})` : ''
      }.${ill && c.lowWithBorderline ? ` A Low result with a borderline finding also came up for ${ill} of those graded as showing a condition (${countOf(c.lowWithBorderline, c.n)}).` : ''}${
        pointers.length > 0 ? ` It was more common with the condition than without any condition for ${joinList(pointers)}.` : ''
      }`,
    ]
  })
  if (parts.length === 0) return null
  return (
    <p>
      {parts.join(' ')} The <Link to="/models#fundus-overall">Models page</Link> gives every overall result, for each
      condition as a borderline finding, and for each test dataset.
    </p>
  )
}

/** When a model's any-abnormality score is experimental: say so, with the reason (from the manifest). */
function ExperimentalSummaryNote({ manifest }: { manifest: Manifest }) {
  const notes = (['fundus', 'oct'] as const).flatMap((kind) => {
    const t = manifest.models[kind].tasks.find((x) => x.key === ABNORMAL_KEY)
    if (!t?.experimental) return []
    const why = experimentalReasonText(t)
    return [
      `For ${kind === 'oct' ? 'OCT scans' : 'fundus photos'} this summary score is marked experimental, so a Low summary score is not reassuring on its own.${why ? ` Why: ${why}.` : ''}`,
    ]
  })
  return notes.length ? <> {notes.join(' ')}</> : null
}

/** The exact cut-off rule (training/evaluate.py, thresholds()), collapsed for readers who want it. */
function ThresholdRule() {
  return (
    <Disclosure summary="The exact rule (technical details)" className="my-6">
      <ul className="bullets text-base leading-[1.6]">
        <li>
          Calibration and cut-offs use the validation images of the datasets that have images both with and without
          the condition (all labelled validation images if there are too few of those). Platt scaling needs at least
          10 validation images with and 10 without the condition; otherwise the raw score is used.
        </li>
        <li>
          Two starting points are found on the calibrated validation percentages: the highest cut-off that still
          keeps at least 90 percent sensitivity, and the lowest cut-off that gives about 95 percent specificity.
        </li>
        <li>
          The lower of the two becomes the Possible cut-off and the higher one the Likely cut-off. When the model
          separates images with and without the condition only moderately well, the 90 percent sensitivity point is
          the lower one; when it separates them very cleanly, the 95 percent specificity point is lower, and the two
          swap roles.
        </li>
        <li>
          The Possible cut-off is at most 50 percent. If it would be below 5 percent, it is raised to 5 percent only
          when validation sensitivity stays at or above 90 percent there.
        </li>
        <li>
          If fewer than 80 percent of the validation images without the condition would then stay Low, the Possible
          cut-off is raised to the 80 percent specificity point instead (still at most 50 percent). Validation
          sensitivity is then below 90 percent; the Models page gives it for each condition.
        </li>
        <li>
          The Likely cut-off is kept between 50 and 90 percent and never below the Possible cut-off.
        </li>
        <li>
          With fewer than 5 validation images with or without the condition, the cut-offs are 30 and 70 percent.
        </li>
        <li>
          Test results (AUC, sensitivity, specificity, calibration) are then measured on the test images. The headline
          numbers use only test datasets with both images with and without the condition; one-class datasets are
          reported per dataset only.
        </li>
      </ul>
    </Disclosure>
  )
}

const BANDS: Band[] = ['low', 'possible', 'likely']

const BAND_RANGE: Record<Band, string> = {
  low: 'Below the Possible cut-off.',
  possible: 'From the Possible cut-off up to the Likely cut-off.',
  likely: 'At or above the Likely cut-off.',
}

/** The three bands: glyph and word, where each starts, and the advice that goes with it. */
function BandLegend() {
  return (
    <dl className="my-6 border-t-[1.5px] border-ink">
      {BANDS.map((b) => (
        <div
          key={b}
          className="grid gap-x-6 gap-y-0.5 border-b border-rule py-3 last:border-b-[1.5px] last:border-ink sm:grid-cols-[7rem_minmax(0,1fr)]"
        >
          <dt>
            <RiskBadge band={b} />
          </dt>
          <dd className="text-base leading-[1.55]">
            {BAND_RANGE[b]} {BAND_ADVICE[b]}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function exampleTask(manifest: Manifest | null): TaskSpec | null {
  if (!manifest) return null
  const tasks = diseaseTasks(manifest.models.fundus)
  return tasks.find((t) => t.key === 'dr') ?? tasks.find((t) => !t.experimental) ?? tasks[0] ?? null
}

/** Share of the scale a stretch needs to hold its glyph and band name on a 20rem track. */
const MIN_STRETCH: Record<Band, number> = { low: 0.14, possible: 0.24, likely: 0.18 }

/** Where a tick label sits: centred on its tick, or against the edge it would run past. */
function tickAlign(t: number): string {
  if (t < 0.06) return 'translate-x-0'
  if (t > 0.94) return '-translate-x-full'
  return '-translate-x-1/2'
}

/**
 * The cut-offs of one condition on a 0 to 100 percent scale: a plain track
 * with an ink tick at each cut-off (labelled P and L, as on the result bars)
 * and the band names under the three stretches when there is room for them.
 */
function BandScaleExample({ manifest }: { manifest: Manifest | null }) {
  const task = exampleTask(manifest)
  if (!task) return null
  const { screen, high } = task.thresholds
  const segs: { band: Band; from: number; to: number }[] = [
    { band: 'low', from: 0, to: screen },
    { band: 'possible', from: screen, to: high },
    { band: 'likely', from: high, to: 1 },
  ]
  // Band names under the track only when every stretch is wide enough to hold its name on a phone.
  const roomy = segs.every((s) => s.to - s.from >= MIN_STRETCH[s.band])
  return (
    <figure className="my-8">
      <p className="m-0 font-sans text-[0.9375rem] font-bold text-ink">Example: cut-offs for {task.name}</p>
      <div className="mt-7" aria-hidden="true">
        <div className="relative h-3 border border-rule-strong bg-paper">
          {[
            ['P', screen],
            ['L', high],
          ].map(([label, t]) => (
            <span key={label as string} className="absolute -top-px -bottom-px w-0.5 bg-ink" style={{ left: `calc(${(t as number) * 100}% - 1px)` }}>
              <span
                className={cn(
                  'absolute -top-5 left-0 font-sans text-[0.75rem] leading-none font-semibold whitespace-nowrap text-ink-2 tabular-nums',
                  tickAlign(t as number),
                )}
              >
                {label} {thresholdPercent(t as number)}
              </span>
            </span>
          ))}
        </div>
        {roomy ? (
          <div className="relative mt-1.5 h-5">
            {segs.map((s) => (
              <span
                key={s.band}
                className={cn('absolute top-0 inline-flex items-center gap-1 pl-1 font-sans text-[0.8125rem] font-bold whitespace-nowrap', BAND_STYLES[s.band].text)}
                style={{ left: `${s.from * 100}%` }}
              >
                <BandIcon band={s.band} />
                {BAND_LABEL[s.band]}
              </span>
            ))}
          </div>
        ) : null}
        <div className="mt-1 flex justify-between font-sans text-[0.75rem] text-ink-3 tabular-nums">
          <span>0%</span>
          <span>100%</span>
        </div>
      </div>
      <figcaption className="type-caption mt-3">
        For this condition, an estimate below {thresholdPercent(screen)} is Low, from {thresholdPercent(screen)} up to{' '}
        {thresholdPercent(high)} is Possible, and {thresholdPercent(high)} or more is Likely. Other conditions have their
        own cut-offs, listed on the <Link to="/models">Models page</Link>.
      </figcaption>
    </figure>
  )
}
