/**
 * Analyzer entry card for the Home page hero (Home renders it next to the
 * headline): a drop zone plus a few sample images. Images chosen here are
 * handed to the in-memory analyzer store and the user is taken to /analyze,
 * where the analysis runs and the results appear.
 * By Dr. Saad Islam
 */
import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { ButtonLink } from '../../components/ui/Button.tsx'
import { Card } from '../../components/ui/Card.tsx'
import { IconArrowRight } from '../../components/ui/icons.tsx'
import { formatBytes, totalDownloadBytes, useManifest, type SampleSpec } from '../../lib/manifest.ts'
import { cn } from '../../lib/cn.ts'
import { browserSupport } from '../../lib/support.ts'
import { DropZone } from './DropZone.tsx'
import type { ItemSource } from './model.ts'
import { SampleGallery } from './SampleGallery.tsx'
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

  // Two fundus samples and one OCT sample, so both modalities are represented.
  const samples = manifest
    ? [
        ...manifest.samples.filter((s) => s.modality === 'fundus').slice(0, 2),
        ...manifest.samples.filter((s) => s.modality === 'oct').slice(0, 1),
      ]
    : []

  if (!support.ok) {
    return (
      <Card padding="none" className={cn('overflow-hidden', className)} data-testid="upload-hero">
        <UnsupportedBrowser support={support} className="p-4 sm:p-5" />
      </Card>
    )
  }

  return (
    <Card padding="none" className={cn('overflow-hidden', className)} data-testid="upload-hero">
      <div className="p-4 sm:p-5">
        <DropZone onFiles={onFiles} headingLevel="h2" />
        {count > 0 ? (
          <div className="mt-3 flex justify-center">
            <ButtonLink to="/analyze" variant="ghost" size="sm" rightIcon={<IconArrowRight size={16} />}>
              Back to your {count === 1 ? 'result' : `${count} results`}
            </ButtonLink>
          </div>
        ) : null}
      </div>
      {samples.length > 0 ? (
        <div className="border-t border-navy-100 bg-navy-50/40 p-4 sm:p-5">
          <SampleGallery samples={samples} onSample={onSample} layout="grid" title="Or try a sample image" columns={3} />
          {manifest ? (
            <p className="mt-3 text-xs leading-5 text-navy-600">
              The first analysis downloads the AI engine and models once (about{' '}
              {formatBytes(totalDownloadBytes(manifest))}). Your images are never uploaded.
            </p>
          ) : null}
        </div>
      ) : null}
    </Card>
  )
}
