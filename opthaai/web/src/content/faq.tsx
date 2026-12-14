/**
 * Questions and answers (the Home page "Questions" section).
 * Answers take a few manifest-derived values so nothing about the models is
 * hard coded: the download size, whether the models are demo models, and
 * how often the overall result was Low, Possible or Likely on test images
 * (`models.<m>.overall`; without it the answers say the numbers are pending).
 * By Dr. Saad Islam
 */
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  borderlineMoreCommonWithCondition,
  countOf,
  formatCount,
  frequencyWords,
  joinList,
  limitedGrading,
  overallOutcomes,
  sharedScale,
  type OverallOutcomes,
} from '../components/content/modelCard.ts'
import type { Manifest } from '../lib/manifest.ts'

export interface FaqContext {
  /** Total download size of all models, e.g. "38.2 MB", or null while loading. */
  totalDownload: string | null
  /** True while the installed models are random-weight demo models. */
  stub: boolean
  /** The loaded manifest, for the overall result's test outcomes; null or absent while loading. */
  manifest?: Pick<Manifest, 'models'> | null
}

const MODEL_IMAGES = { fundus: 'fundus photos', oct: 'OCT scans' } as const

/** Overall outcomes of both models, or null for each that has none. */
function outcomesOf(manifest: Pick<Manifest, 'models'> | null | undefined): { fundus: OverallOutcomes | null; oct: OverallOutcomes | null } {
  return { fundus: overallOutcomes(manifest?.models?.fundus), oct: overallOutcomes(manifest?.models?.oct) }
}

/** One test image, per model. */
const IMAGES = { fundus: 'photos', oct: 'scans' } as const

/**
 * "For fundus photos, borderline findings were common: about 48 in 100 test
 * photos graded as showing no condition (1,306 of 2,724) got a Low result with
 * at least one borderline finding, and so did about 9 in 100 of those graded
 * as showing a condition (457 of 4,984)." "Common" only from 20 percent up,
 * per model (OCT: 58 of 297 is not).
 */
function borderlineShares(o: ReturnType<typeof outcomesOf>): string[] {
  return (['fundus', 'oct'] as const).flatMap((kind) => {
    const nc = o[kind]?.noCondition
    if (!nc || nc.lowWithBorderline === null) return []
    const c = o[kind]?.condition
    // Both shares on one scale.
    const per = c && c.lowWithBorderline !== null ? sharedScale([nc.lowWithBorderline, nc.n], [c.lowWithBorderline, c.n]) : 10
    const share = frequencyWords(nc.lowWithBorderline, nc.n, per)
    if (!share) return []
    const lead = nc.lowWithBorderline / nc.n >= 0.2 ? 'borderline findings were common' : 'borderline findings came up less often'
    const ill = c && c.lowWithBorderline !== null ? frequencyWords(c.lowWithBorderline, c.n, per) : null
    return [
      `For ${MODEL_IMAGES[kind]}, ${lead}: ${share} test ${IMAGES[kind]} graded as showing no condition (${countOf(nc.lowWithBorderline, nc.n)}) got a Low result with at least one borderline finding${
        c && ill && c.lowWithBorderline ? `, and so did ${ill} of those graded as showing a condition (${countOf(c.lowWithBorderline, c.n)})` : ''
      }.`,
    ]
  })
}

/**
 * "For fundus photos that was the case for Glaucoma (suspect), ... and Optic
 * disc edema." The conditions for which a Low result with that borderline
 * finding was more common in test images with the condition than in those
 * without any condition (manifest `overall.borderline_by_condition`).
 */
function borderlinePointers(manifest: Pick<Manifest, 'models'> | null | undefined): string[] {
  return (['fundus', 'oct'] as const).flatMap((kind) => {
    const names = borderlineMoreCommonWithCondition(manifest?.models?.[kind]).map((t) => t.name)
    return names.length > 0 ? [`For ${MODEL_IMAGES[kind]} that was the case for ${joinList(names)}.`] : []
  })
}

/**
 * "For fundus photos graded as showing no condition, the overall result was
 * Low for about 80 in 100 (2,171 of 2,724), Possible for about 11 in 100 (309
 * of 2,724) and Likely for about 9 in 100 (244 of 2,724)." All three on one
 * scale, so that one sentence never mixes "in 10" and "in 100".
 */
function healthyShares(o: ReturnType<typeof outcomesOf>): string[] {
  return (['fundus', 'oct'] as const).flatMap((kind) => {
    const nc = o[kind]?.noCondition
    if (!nc) return []
    // Low, Possible and Likely on one scale, so that close shares do not read as different.
    const per = sharedScale([nc.possible, nc.n], [nc.likely, nc.n]) === 100 || nc.low / nc.n < 0.2 ? 100 : 10
    const w = (k: number) => frequencyWords(k, nc.n, per)
    return [
      `For ${MODEL_IMAGES[kind]} graded as showing no condition, the overall result was Low for ${w(nc.low)} (${countOf(nc.low, nc.n)}), Possible for ${w(nc.possible)} (${countOf(nc.possible, nc.n)}) and Likely for ${w(nc.likely)} (${countOf(nc.likely, nc.n)}).`,
    ]
  })
}

/** "For fundus photos graded as showing a condition, the overall result was still Low for about 13 in 100 (655 of 4,984)." */
function missedShares(o: ReturnType<typeof outcomesOf>): string[] {
  return (['fundus', 'oct'] as const).flatMap((kind) => {
    const c = o[kind]?.condition
    const words = c ? frequencyWords(c.low, c.n) : null
    return c && words ? [`For ${MODEL_IMAGES[kind]} graded as showing a condition, the overall result was still Low for ${words} (${countOf(c.low, c.n)}).`] : []
  })
}

/**
 * "In APTOS 2019, IDRiD and Messidor-2 the graders looked only for diabetic
 * retinopathy, so there "no condition" means no diabetic retinopathy (1,431 of
 * the 2,724 fundus photos graded as showing no condition)."
 */
function gradingLimits(manifest: Pick<Manifest, 'models'> | null | undefined, o: ReturnType<typeof outcomesOf>): string[] {
  return (['fundus', 'oct'] as const).flatMap((kind) => {
    const nc = o[kind]?.noCondition
    if (!nc) return []
    return limitedGrading(manifest?.models?.[kind]).map(
      (g) =>
        `In ${joinList(g.sets)} the graders looked only for ${g.gradedFor}, so there "no condition" means no ${g.gradedFor} (${formatCount(g.noCondition)} of the ${formatCount(nc.n)} ${MODEL_IMAGES[kind]} graded as showing no condition).`,
    )
  })
}

export interface FaqItem {
  id: string
  question: string
  answer: ReactNode
}

export function faqItems({ totalDownload, stub, manifest = null }: FaqContext): FaqItem[] {
  const outcomes = outcomesOf(manifest)
  const borderline = borderlineShares(outcomes)
  const pointers = borderlinePointers(manifest)
  const healthy = healthyShares(outcomes)
  const missed = missedShares(outcomes)
  const limits = gradingLimits(manifest, outcomes)
  return [
    {
      id: 'faq-diagnosis',
      question: 'Is the result a diagnosis?',
      answer: (
        <>
          <p>
            No. OpthaAI is an educational screening aid, not a medical device. For each of several conditions it
            gives an estimate of whether an image shows signs of it, and those estimates can be wrong in both
            directions: it can miss disease and it can flag healthy eyes.
          </p>
          <p className="mt-3">
            Only a qualified eye care professional who examines you can make a diagnosis. Whatever the result, keep
            your regular eye checks. If you have sudden vision loss, flashes, new floaters, a curtain or shadow over
            your vision, a sudden dark or distorted spot in your central vision, or eye pain, seek emergency care
            immediately.
          </p>
        </>
      ),
    },
    {
      id: 'faq-images',
      question: 'What images work?',
      answer: (
        <>
          <p>Two kinds of images taken with eye clinic equipment:</p>
          <ul className="bullets mt-2">
            <li>
              <strong>Color retinal fundus photographs</strong>: a round photo of the back of the eye showing the optic
              disc, the macula and the blood vessels, taken with a fundus (retinal) camera.
            </li>
            <li>
              <strong>OCT B-scans</strong>: a grey cross-section of the retina through the macula from an optical
              coherence tomography scanner. If your OCT report has several panels, crop it to the single B-scan.
            </li>
          </ul>
          <p className="mt-3">
            JPG, PNG and WebP files work best. Use the original image at full resolution when you can, rather than a
            blurry screenshot. Angiograms, visual field printouts, ultra-widefield images and photos of the front of
            the eye are not supported.
          </p>
        </>
      ),
    },
    {
      id: 'faq-get-images',
      question: 'Where do I get my fundus photo or OCT scan?',
      answer: (
        <>
          <p>
            From the place that took it: your optometrist, ophthalmologist, hospital eye department or diabetic eye
            screening program. Ask for a digital copy of your retinal photographs or OCT scans. Many clinics can
            export them as image files, and some patient portals let you download them.
          </p>
          <p className="mt-3">
            In many countries you have a right to access copies of your own medical records. If you only have a
            printout, a sharp, straight, well-lit photo of the image can work, but quality matters.
          </p>
        </>
      ),
    },
    {
      id: 'faq-phone',
      question: 'Can I use phone photos of my eye?',
      answer: (
        <>
          <p>
            No. An ordinary phone photo shows the front of the eye (the colored iris, the pupil and the white of the
            eye), not the retina at the back of the eye. OpthaAI needs a retinal fundus photo or an OCT B-scan from an
            eye clinic or a retinal camera.
          </p>
          <p className="mt-3">
            Smartphone fundus adapters (devices that clip onto a phone and photograph the retina through the pupil)
            may work, but their image quality varies and the models were trained mostly on images from clinical
            fundus cameras, so results may be less reliable.
          </p>
        </>
      ),
    },
    {
      id: 'faq-uploaded',
      question: 'Is my image uploaded?',
      answer: (
        <>
          <p>
            No. Your image is opened and analyzed by your own browser, on your own device. It is never sent to a
            server, and OpthaAI does not store your images or results. There are no accounts, cookies or analytics.
          </p>
          <p className="mt-3">
            Technically minded users can confirm this in the browser developer tools: the only network requests are
            for the website itself and the model files. The <Link to="/privacy">privacy page</Link> has the details.
          </p>
        </>
      ),
    },
    {
      id: 'faq-download',
      question: 'Why does it need a download?',
      answer: (
        <p>
          Because the models run on your device instead of on a server, your browser first downloads the engine that
          runs them and the model files{totalDownload ? <> (about {totalDownload} in total)</> : null}. Each model is downloaded only when it is
          first needed and is then cached by your browser, so later analyses start much faster. This download is what
          makes it possible to keep your image private.
        </p>
      ),
    },
    {
      id: 'faq-accuracy',
      question: 'How accurate is it?',
      answer: (
        <>
          {stub ? (
            <p className="mb-3">
              <strong>
                The models currently installed on this site are demo models with random predictions. Do not use their
                results for anything.
              </strong>
            </p>
          ) : null}
          <p>
            Accuracy differs from condition to condition. The <Link to="/models">Models page</Link> lists, for each
            condition, the AUC with its 95 percent range and the sensitivity and specificity at the Possible cut-off,
            measured on test images the models never saw during training, plus the results on each test dataset. The
            headline numbers use only test datasets that contain images both with and without the condition.
          </p>
          <p className="mt-3">
            Those numbers come from public research datasets. Real-world performance is usually lower, especially
            with different cameras, image quality or populations. A condition is marked experimental when its data
            are thin or it does clearly worse on any one dataset; the Models page says why. Treat every result as a
            prompt to talk to a professional, not as an answer.
          </p>
        </>
      ),
    },
    {
      id: 'faq-percentage',
      question: 'What does the percentage mean?',
      answer: (
        <>
          <p>
            It is the model&apos;s estimate for one condition, calibrated on a set of validation images from
            research datasets. Those images have their own mix of healthy and diseased eyes, which is not that of any
            real population. So the percentage is <strong>not the chance that you have the disease</strong>. In
            people without symptoms most of these conditions are much rarer, so the true chance is usually lower.
          </p>
          <p className="mt-3">
            Each condition also has two cut-offs, chosen on the same validation images, that turn the percentage into
            a band: Low, Possible (consider an eye exam) or Likely (see an eye care professional). Possible is usually set
            to catch at least about 90 percent of the validation images with the condition, and Likely to keep about 95
            percent of those without it below Likely. For a few conditions where that would have flagged more than 1 in
            5 healthy eyes, Possible was raised so that at least 80 percent of them stay Low, so those conditions catch
            fewer cases; the Models page says which. An estimate of 50 percent or more is never Low, and 90 percent or
            more is always Likely. Go by the band and the advice rather than the exact number.{' '}
            <Link to="/how-it-works#probabilities">How it works</Link> explains the cut-offs in more detail.
          </p>
        </>
      ),
    },
    {
      id: 'faq-borderline',
      question: 'My result says Low but lists a borderline finding. What does that mean?',
      answer: (
        <>
          <p>
            The overall result at the top is the band of the any-abnormality score, raised to Likely when any single
            condition is Likely. A condition that reached its own Possible cut-off, but not its Likely cut-off, is a
            borderline finding: it is named on the result and its row says Possible, but it does not change the
            overall result. Each condition&apos;s Possible cut-off is set low enough to catch most cases, so with many
            conditions checked, eyes without any condition often cross at least one of them.
          </p>
          <p className="mt-3">
            {borderline.length > 0
              ? borderline.join(' ')
              : 'How often this happened on test images is shown once the trained models are installed.'}{' '}
            But what a borderline finding means depends on the condition. For some conditions, a Low result with that
            borderline finding was more common in test images with the condition than in those without any condition,
            so it points towards the condition rather than away from it.{pointers.length > 0 ? ` ${pointers.join(' ')}` : ''}{' '}
            The result card gives the numbers for the condition it names.
          </p>
          <p className="mt-3">
            So follow the next step shown with your result: a borderline finding keeps its own advice from the{' '}
            <Link to="/conditions">conditions guide</Link>, so a borderline optic disc swelling, for example, still
            needs a doctor the same or the next day, while a borderline finding that needs no quicker check can wait
            for your next routine eye exam. A Low result does not rule out eye disease, and the warning signs listed
            with your next steps still apply: a sudden loss of vision, flashes, new floaters, a curtain or shadow over
            your vision, or a sudden dark or distorted spot in your central vision need emergency care immediately.
          </p>
        </>
      ),
    },
    {
      id: 'faq-healthy-flagged',
      question: 'How often does the site flag healthy eyes?',
      answer: (
        <>
          <p>
            {healthy.length > 0
              ? `These numbers come from test images that the models never saw during training, by the graders' labels. ${healthy.join(' ')}`
              : 'These numbers are shown once the trained models are installed.'}
            {limits.length > 0 ? ` ${limits.join(' ')}` : ''} So a Possible or Likely result can be a false alarm, and an
            eye examination is the way to find out.
          </p>
          <p className="mt-3">
            It also misses disease.{missed.length > 0 ? ` ${missed.join(' ')}` : ''} Individual conditions are flagged
            more often than the overall result, because each has its own Possible cut-off; a condition in its Possible
            band on a Low result is listed as a borderline finding. Real-world results are usually worse than on
            research images. The <Link to="/models">Models page</Link> gives every number, for each model and each test
            dataset.
          </p>
        </>
      ),
    },
    {
      id: 'faq-children',
      question: 'Can it be used for children?',
      answer: (
        <p>
          No. The training images come mostly from adult screening and eye clinic populations, and the models were
          not validated for children, so their results for children, including babies born prematurely, are not
          reliable. Children's eyes and eye diseases also differ from those of adults. For any concern about a
          child's eyes or vision, see a pediatric eye care professional. Babies born prematurely need retinal
          screening arranged by their neonatal care team.
        </p>
      ),
    },
    {
      id: 'faq-cost',
      question: 'Does it cost anything?',
      answer: (
        <p>
          No. OpthaAI is free to use, with no sign-up. It is an educational project by Dr. Saad Islam.{' '}
          See the <Link to="/about">About page</Link>.
        </p>
      ),
    },
  ]
}
