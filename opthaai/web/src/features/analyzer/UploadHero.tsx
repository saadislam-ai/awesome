/**
 * The analyzer entry on the Home page: the drop zone, four lettered sample
 * images (the first three fundus samples and the first OCT sample) and one
 * line on cost and download size. No card around it. Images chosen here are
 * handed to the in-memory analyzer store and the user is taken to /analyze,
 * where the analysis runs and the results appear. Home places the notes on
 * where to get an image beside it.
 * By Dr. Saad Islam
 */
import { useCallback } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { formatBytes, totalDownloadBytes, useManifest, type SampleSpec } from '../../lib/manifest.ts'
import { browserSupport } from '../../lib/support.ts'
import { DropZone } from './DropZone.tsx'
import type { ItemSource } from './model.ts'
import { SampleGallery } from './SampleGallery.tsx'
import { featuredSamples } from './samples.ts'
import { analyzerStore, useAnalyzer } from './store.ts'
import { UnsupportedBrowser } from './UnsupportedBrowser.tsx'

export function UploadHero({ className }: { className?: string }) {
  const { manifest } = useManifest()
  const navigate = useNavigate()
  const count = useAnalyzer((s) => s.items.length)
  const support = browserSupport()

  const onFiles = useCallback(
    (files: File[], source: ItemSource) => {
      navigate('/analyze')
      void analyzerStore.addFiles(files, source)
    },
    [navigate],
  )
  const onSample = useCallback(
    (s: SampleSpec) => {
      navigate('/analyze')
      void analyzerStore.addSample(s)
    },
    [navigate],
  )

  // Three fundus samples and one OCT sample, so both modalities are represented (the same four lead the analyzer page).
  const samples = manifest ? featuredSamples(manifest.samples) : []

  if (!support.ok) {
    return (
      <div className={className} data-testid="upload-hero">
        <UnsupportedBrowser support={support} />
      </div>
    )
  }

  return (
    <div className={className} data-testid="upload-hero">
      <DropZone onFiles={onFiles} headingLevel="h2" />
      {count > 0 ? (
        <p className="mt-3 font-sans text-[0.9375rem] font-semibold">
          <Link to="/analyze">Back to your {count === 1 ? 'result' : `${count} results`}</Link>
        </p>
      ) : null}
      {samples.length > 0 ? (
        <SampleGallery
          samples={samples}
          onSample={onSample}
          layout="grid"
          columns={4}
          title="No image at hand? Try one of these public research images:"
          titleClassName="font-serif text-[1.0625rem] leading-normal font-normal"
          intro={null}
          className="mt-8"
        />
      ) : null}
      {manifest ? (
        <p className="mt-5 font-serif text-[0.9375rem] leading-normal text-ink-2">
          Free, no account. The first analysis downloads the models once (about{' '}
          {formatBytes(totalDownloadBytes(manifest))}); your browser keeps them.{' '}
          {manifest.samples.length > samples.length ? (
            <>
              <Link to="/analyze">All {manifest.samples.length} samples</Link> are on the analyze page.
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  )
}
