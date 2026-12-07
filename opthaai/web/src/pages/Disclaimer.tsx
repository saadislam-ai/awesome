/**
 * Terms of use and medical disclaimer.
 * By Dr. Saad Islam
 */
import { Link } from 'react-router-dom'
import { EmergencyNotice } from '../components/common/SafetyNotices.tsx'
import { Container, PageHeader, Section } from '../components/layout/Container.tsx'
import { Callout } from '../components/ui/Callout.tsx'
import { IconStethoscope } from '../components/ui/icons.tsx'
import { CONTACT_EMAIL, POLICY_LAST_UPDATED } from '../content/site.ts'
import { usePageMeta } from '../lib/usePageMeta.ts'

export default function Disclaimer() {
  usePageMeta({
    title: 'Terms and medical disclaimer',
    description:
      'Terms of use and medical disclaimer for OpthaAI: an educational screening aid for retinal images, not a medical device and not a diagnosis.',
  })
  return (
    <>
      <PageHeader
        eyebrow="Legal"
        title="Terms and medical disclaimer"
        lead="Please read this before using OpthaAI. By using the site you agree to these terms."
      >
        <p className="text-sm text-navy-600">Last updated: {POLICY_LAST_UPDATED}</p>
      </PageHeader>

      <Section className="pb-0 sm:pb-0">
        <Container className="grid max-w-4xl gap-4">
          <Callout tone="warning" title="OpthaAI is not a medical device and does not diagnose" icon={<IconStethoscope />}>
            <p>
              OpthaAI is an educational screening aid. Its results are automated estimates that can be wrong. They are
              not a diagnosis, and they must not be used to start, change or stop any treatment. Always consult a
              qualified eye care professional about your eyes.
            </p>
          </Callout>
          <EmergencyNotice />
        </Container>
      </Section>

      <Section>
        <Container>
          <div className="prose-opthaai">
            <h2>1. Not a medical device</h2>
            <p>
              OpthaAI has not been cleared, approved, certified or CE marked as a medical device by any regulator, and
              it has not been evaluated in a clinical trial. It is not intended to diagnose, treat, cure, prevent or
              monitor any disease, and it must not be used as the basis for any medical decision.
            </p>

            <h2>2. Educational and research use</h2>
            <p>
              OpthaAI is provided for education, research and general information: to help people learn about eye
              conditions and about how AI screening tools behave. The probabilities, risk bands, heatmaps and grades it
              shows are statistical estimates from AI models trained on public research datasets. They can be wrong in
              both directions: the site can miss serious disease (a Low result does not mean your eyes are healthy)
              and can flag disease that is not there. Accuracy figures on the <Link to="/models">Models page</Link>{' '}
              come from research test sets and do not guarantee performance on your image.
            </p>

            <h2>3. No doctor-patient relationship</h2>
            <p>
              Using OpthaAI does not create a doctor-patient or any other professional relationship with Dr. Saad Islam
              or anyone else. Nobody reviews your images or results: OpthaAI never receives them. The information on
              this site, including the conditions guide, is general and is not personal medical advice.
            </p>

            <h2>4. Always see a professional, and get emergency care when needed</h2>
            <p>
              Regular eye examinations by an optometrist or ophthalmologist remain essential whatever OpthaAI shows. If
              you have any concern about your eyes or vision, see a qualified eye care professional. Do not delay or
              skip medical care because of a result on this site.
            </p>
            <p>
              <strong>
                If you have sudden vision loss, flashes of light, new floaters, a curtain or shadow over your vision,
                a sudden dark or distorted spot in your central vision, or eye pain, seek emergency care immediately.
              </strong>{' '}
              Do not use OpthaAI in an emergency.
            </p>

            <h2>5. Acceptable use</h2>
            <p>You agree to use OpthaAI lawfully and responsibly. In particular, you agree:</p>
            <ul>
              <li>to analyze only images you are entitled to use, such as your own images or images you have permission to use;</li>
              <li>not to use OpthaAI to make or justify clinical, insurance, employment or legal decisions about anyone;</li>
              <li>not to present OpthaAI results as a diagnosis or as the opinion of a doctor;</li>
              <li>not to use OpthaAI for children, for whom it was not designed;</li>
              <li>not to attack, overload, scrape at scale or interfere with the website or its hosting.</li>
            </ul>
            <p>
              Clinicians and researchers who explore OpthaAI do so for educational purposes only, outside patient
              care, and remain fully responsible for their own professional judgment.
            </p>

            <h2>6. No warranty</h2>
            <p>
              OpthaAI is provided free of charge, "as is" and "as available", without warranties of any kind, express
              or implied, including warranties of accuracy, reliability, availability, fitness for a particular purpose
              or non-infringement. The models, content and features may change or be withdrawn at any time.
            </p>

            <h2>7. Limitation of liability</h2>
            <p>
              To the fullest extent permitted by law, Dr. Saad Islam and anyone involved in creating or providing
              OpthaAI are not liable for any loss or damage of any kind arising from the use of, or inability to use,
              OpthaAI or its results, including any decision made or action taken or not taken based on them. Nothing
              in these terms limits liability that cannot be limited under applicable law.
            </p>

            <h2>8. Third-party data and software</h2>
            <p>
              The models were developed with public datasets and open source software whose authors are credited on
              the <Link to="/about">About page</Link>. Their inclusion does not imply that those authors endorse
              OpthaAI. Links to other websites are provided for convenience; OpthaAI is not responsible for their
              content.
            </p>

            <h2>9. Privacy</h2>
            <p>
              Images are analyzed on your device and are not uploaded. See the <Link to="/privacy">privacy page</Link>{' '}
              for details.
            </p>

            <h2>10. Changes to these terms</h2>
            <p>
              These terms may be updated from time to time. The date at the top of this page shows when they last
              changed. Continuing to use OpthaAI after a change means you accept the updated terms.
            </p>
            {CONTACT_EMAIL ? (
              <>
                <h2>11. Contact</h2>
                <p>
                  Questions about these terms: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
                </p>
              </>
            ) : null}
          </div>
        </Container>
      </Section>
    </>
  )
}
