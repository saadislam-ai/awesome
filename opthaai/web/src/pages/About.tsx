/**
 * About OpthaAI: what it is for (with the one sentence about its maker), how
 * it is built, who it is for, data acknowledgements with citations and the
 * open source software it is built with. The dataset credits (names,
 * licenses, image counts, pretrained weights) are read from the model
 * manifest, with the hand-written citations of content/site.ts added and
 * used on their own until the manifest lists datasets.
 * Layout: plain headings in the 40rem column, a definition list for how it is
 * built, a booktabs table for the software. No cards, icons or dark band.
 * By Dr. Saad Islam
 */
import { Link } from 'react-router-dom'
import { DataCreditList } from '../components/content/DataCreditList.tsx'
import { creditsSourceText, dataCredits } from '../components/content/dataCredits.ts'
import { ExternalLink } from '../components/content/ExternalLink.tsx'
import { Container, PageIntro } from '../components/layout/Container.tsx'
import { Table } from '../components/ui/Table.tsx'
import { AUDIENCE_FOR, SOFTWARE_CREDITS } from '../content/site.ts'
import { useManifest } from '../lib/manifest.ts'
import { ROUTE_META } from '../components/seo/routeMeta.ts'
import { usePageMeta } from '../lib/usePageMeta.ts'

export default function About() {
  usePageMeta(ROUTE_META['/about'])
  const { manifest } = useManifest()
  const credits = dataCredits(manifest)
  return (
    <Container className="pb-20">
      <PageIntro title="About OpthaAI" />

      <section aria-labelledby="purpose-title" className="prose-opthaai mt-10">
        <h2 id="purpose-title" className="!mt-0">
          What it is for
        </h2>
        <p>
          Many eye diseases that cause permanent vision loss, such as diabetic retinopathy, glaucoma and age-related
          macular degeneration, develop silently and are treatable when they are found early. Retinal images hold a
          great deal of information, and research has shown that computer models can learn to recognize many of these
          conditions in them.
        </p>
        <p>
          OpthaAI brings that research to anyone with a retinal fundus photo or an OCT scan, for free, and keeps every
          image on the user's own device. Its goal is to help people learn about their eyes and about eye disease, and
          to encourage timely visits to qualified eye care professionals, never to replace them.
        </p>
        <p>
          <strong>OpthaAI is made by Dr. Saad Islam.</strong>
        </p>
      </section>

      <section aria-labelledby="built-title" className="mt-16 max-w-[40rem]">
        <h2 id="built-title" className="type-h2">
          How it is built
        </h2>
        <dl className="mt-5 border-t-[1.5px] border-b-[1.5px] border-ink">
          <div className="border-t border-rule py-3 first:border-t-0">
            <dt className="inline font-serif font-[650]">Private. </dt>
            <dd className="inline">
              Images are analyzed on the device and never uploaded. There are no accounts, cookies or analytics.
            </dd>
          </div>
          <div className="border-t border-rule py-3">
            <dt className="inline font-serif font-[650]">Open about accuracy. </dt>
            <dd className="inline">
              Test results, cut-offs, datasets and limitations are published on the{' '}
              <Link to="/models">Models page</Link>, including results that are not good.
            </dd>
          </div>
          <div className="border-t border-rule py-3">
            <dt className="inline font-serif font-[650]">Careful with safety. </dt>
            <dd className="inline">
              OpthaAI is a learning aid, not a diagnosis. Every result points people toward qualified eye care.
            </dd>
          </div>
          <div className="border-t border-rule py-3">
            <dt className="inline font-serif font-[650]">Free. </dt>
            <dd className="inline">
              Built on public research data and open source software, and free for anyone to use.
            </dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="audience-title" className="mt-16 max-w-[40rem]">
        <h2 id="audience-title" className="type-h2">
          Who it is for
        </h2>
        <ul className="bullets mt-5">
          {AUDIENCE_FOR.map((a) => (
            <li key={a}>{a}.</li>
          ))}
        </ul>
        <p className="mt-5">
          It is not for emergencies or for children, and it does not replace an eye examination. The home page lists{' '}
          <Link to="/#limits">what it cannot do</Link>.
        </p>
      </section>

      <section id="data" aria-labelledby="data-title" className="mt-16">
        <h2 id="data-title" className="type-h2 max-w-[40rem]">
          Open data acknowledgement
        </h2>
        <p className="mt-4 max-w-[40rem]">
          OpthaAI would not exist without the researchers, clinicians and patients who made these retinal image datasets
          publicly available. The models were trained and tested on them.{' '}
          {creditsSourceText(credits, manifest?.version ?? null)} Listing a dataset does not imply that its authors
          endorse OpthaAI.
        </p>
        <div className="max-w-[40rem]">
          <DataCreditList credits={credits} />
        </div>
        <p className="mt-6 max-w-[40rem] type-small">
          The <Link to="/models">Models page</Link> lists the same datasets next to the test results of each model. The
          image type check also learned from everyday photos (Imagenette), chest X-rays and photos of the front of the
          eye so that it can recognize images that are not of the retina.
        </p>
      </section>

      <section id="software" aria-labelledby="software-title" className="mt-16">
        <h2 id="software-title" className="type-h2 max-w-[40rem]">
          Open source software
        </h2>
        <p className="mt-4 max-w-[40rem]">
          OpthaAI is built with these open source projects. Thank you to their maintainers.
        </p>
        <Table caption="Open source software used by OpthaAI" className="mt-6" tableClassName="min-w-[36rem]" scrollHint>
          <thead>
            <tr>
              <th scope="col">Project</th>
              <th scope="col">Used for</th>
              <th scope="col">License</th>
            </tr>
          </thead>
          <tbody>
            {SOFTWARE_CREDITS.map((s) => (
              <tr key={s.name}>
                <th scope="row">
                  <ExternalLink href={s.url}>{s.name}</ExternalLink>
                </th>
                <td>{s.role}</td>
                <td className="font-sans text-[0.875rem] text-ink-2">{s.license}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </section>

      <p className="mt-12 max-w-[40rem]">
        <Link to="/analyze">Analyze an image</Link> or read <Link to="/how-it-works">how it works</Link>.
      </p>
      <p className="mt-4 max-w-[40rem]">OpthaAI. By Dr. Saad Islam.</p>
    </Container>
  )
}
