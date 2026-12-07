/**
 * Frequently asked questions (Home page accordion).
 * Answers take a few manifest-derived values so nothing about the models is
 * hard coded.
 * By Dr. Saad Islam
 */
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

export interface FaqContext {
  /** Total download size of all models, e.g. "38.2 MB", or null while loading. */
  totalDownload: string | null
  /** True while the installed models are random-weight demo models. */
  stub: boolean
}

export interface FaqItem {
  id: string
  question: string
  answer: ReactNode
}

export function faqItems({ totalDownload, stub }: FaqContext): FaqItem[] {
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
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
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
            for the website itself and the model files. <Link to="/privacy">Read the privacy page</Link>.
          </p>
        </>
      ),
    },
    {
      id: 'faq-download',
      question: 'Why does it need a download?',
      answer: (
        <p>
          Because the AI runs on your device instead of on a server, your browser first downloads the AI engine and
          the model files{totalDownload ? <> (about {totalDownload} in total)</> : null}. Each model is downloaded only when it is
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
            It is the AI model&apos;s estimate for one condition, calibrated on a set of validation images from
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
            <Link to="/how-it-works#probabilities">Read how it works</Link>.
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
          <Link to="/about">Learn more about OpthaAI</Link>.
        </p>
      ),
    },
  ]
}
