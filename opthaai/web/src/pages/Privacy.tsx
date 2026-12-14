/**
 * Privacy: images are analyzed on the device and never uploaded; no cookies,
 * accounts or analytics; models are downloaded and cached by the browser.
 * Layout: page intro with the policy date, a four-line summary (each line a
 * bold heading and its sentence), then the policy as plain prose sections.
 * By Dr. Saad Islam
 */
import { Link } from 'react-router-dom'
import { ExternalLink } from '../components/content/ExternalLink.tsx'
import { Container, PageIntro } from '../components/layout/Container.tsx'
import { CONTACT_EMAIL, POLICY_LAST_UPDATED } from '../content/site.ts'
import { formatBytes, totalDownloadBytes, useManifest } from '../lib/manifest.ts'
import { ROUTE_META } from '../components/seo/routeMeta.ts'
import { usePageMeta } from '../lib/usePageMeta.ts'

const SUMMARY = [
  { title: 'No upload', text: 'Your image is analyzed by your own browser and never leaves your device.' },
  { title: 'No tracking', text: 'No cookies, no analytics, no advertising and no account.' },
  { title: 'Nothing stored', text: 'OpthaAI does not keep your images or results anywhere.' },
  { title: 'Models come to you', text: 'Your browser downloads and caches the AI models, like any other web file.' },
]

export default function Privacy() {
  usePageMeta(ROUTE_META['/privacy'])
  const { manifest } = useManifest()
  const size = manifest ? formatBytes(totalDownloadBytes(manifest)) : null

  return (
    <Container className="pb-20">
      <PageIntro
        title="Privacy"
        meta={`Last updated: ${POLICY_LAST_UPDATED}`}
        leadSize="lg"
        lead="Eye images are health information. OpthaAI is built so that your image never leaves your device."
      />

      <section aria-labelledby="privacy-summary" className="mt-10 max-w-[40rem]">
        <h2 id="privacy-summary" className="sr-only">
          Summary
        </h2>
        <ul className="border-t-[1.5px] border-b-[1.5px] border-ink">
          {SUMMARY.map((s) => (
            <li key={s.title} className="border-t border-rule py-3 first:border-t-0">
              <h3 className="inline font-serif text-[1em] leading-[inherit] font-[650]">{s.title}</h3>. {s.text}
            </li>
          ))}
        </ul>
      </section>

      <div className="prose-opthaai">
        <h2>Your images are never uploaded</h2>
        <p>
          When you add an image to OpthaAI, whether you choose a file, drag and drop it or paste it, it is opened by
          your web browser on your own phone or computer. The image check, the preparation of the image, the AI models
          and the heatmaps all run inside your browser. The image is never sent to OpthaAI or to anyone else, and the
          results are calculated and displayed on your device.
        </p>
        <p>
          You can verify this yourself: after the models have downloaded, the developer tools of your browser (Network
          tab) show no request that contains your image.
        </p>

        <h2>What happens to the AI models</h2>
        <p>
          To analyze images on your device, your browser downloads the AI engine (a WebAssembly runtime) and the AI
          model files from opthaai.com{size ? ` (about ${size} in total)` : ''}, each one only when it is first needed.
          Your browser keeps them in its normal cache so that later visits are faster. These files are the same for
          everyone and contain no information about you. You can remove them at any time by clearing your browser's
          cached files for opthaai.com.
        </p>

        <h2>What is stored</h2>
        <p>
          <strong>Nothing about you or your images.</strong> OpthaAI has no user accounts and no database of images or
          results. Your images and results stay in the memory of the open tab (so they are still there if you open
          another page of the site and come back) and disappear when you close or reload the tab, remove them, or choose
          Clear all. They are never written to storage unless you choose to print or save a report yourself. Any report
          you save is a file on your own device.
        </p>
        <p>
          The site may keep tiny interface settings in your browser's own storage, for example that you dismissed a
          notice. These settings never contain images or results, are never sent anywhere and can be cleared with your
          browser's site data.
        </p>

        <h2>No cookies, no tracking, no advertising</h2>
        <p>
          OpthaAI does not use cookies, analytics, tracking pixels, fingerprinting, advertising or social media plugins.
          It does not load fonts, scripts or other resources from third-party servers: everything is served from
          opthaai.com.
        </p>

        <h2>Hosting and server logs</h2>
        <p>
          opthaai.com is hosted by ChemiCloud. Like any web host, ChemiCloud's servers receive the standard technical
          information that a browser sends with every request for a page or file, and ChemiCloud may keep standard
          server access logs, such as the IP address, the browser type, the time and the page or file requested, under
          its own <ExternalLink href="https://chemicloud.com/privacy-policy">privacy policy</ExternalLink>. This is
          needed to deliver the site and protect it from abuse.
        </p>
        <p>
          These requests never contain your images or results: images are never uploaded, to ChemiCloud or anyone else.
          OpthaAI does not use request information to identify or profile visitors.
        </p>

        <h2>Children</h2>
        <p>
          OpthaAI is not intended for children. Its training images come mostly from adult screening and eye clinic
          populations, and the models were not validated for children, so results for children (including babies born
          prematurely) are not reliable. OpthaAI collects no personal information from anyone, including children.
        </p>

        <h2>Changes to this page</h2>
        <p>
          If the way OpthaAI handles data ever changes, this page will be updated first and the date at the top will
          change. A change that would involve uploading images would only ever be optional and clearly explained before
          use.
        </p>

        <h2>Contact</h2>
        {CONTACT_EMAIL ? (
          <p>
            For questions about privacy, contact <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
          </p>
        ) : (
          <>
            <p>
              OpthaAI is made by Dr. Saad Islam. A contact address is not yet available; it will be published on this
              page. For medical questions about your eyes or about a result, please ask an eye care professional, such
              as an optometrist or ophthalmologist.
            </p>
            <p>
              Because OpthaAI never receives your images or results, there is no personal health data held by OpthaAI to
              access, correct or delete.
            </p>
          </>
        )}
        <p>
          See also the <Link to="/disclaimer">terms and medical disclaimer</Link> and{' '}
          <Link to="/how-it-works#on-device">how the on-device analysis works</Link>.
        </p>
      </div>
    </Container>
  )
}
