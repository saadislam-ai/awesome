/**
 * Analyzer page: add fundus photos or OCT scans (drop, pick, paste or a
 * sample), see model download progress and analysis status, and read one
 * result card per image. Print / Save as PDF and JSON download produce a
 * report. Everything runs on the device; state lives in memory only
 * (src/features/analyzer/store.ts).
 *
 * By Dr. Saad Islam
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { EmergencyNotice, MedicalDisclaimer } from '../components/common/SafetyNotices.tsx'
import { Container, PageHeader, Section } from '../components/layout/Container.tsx'
import { Button } from '../components/ui/Button.tsx'
import { Callout } from '../components/ui/Callout.tsx'
import { Card } from '../components/ui/Card.tsx'
import { Spinner } from '../components/ui/Spinner.tsx'
import { IconAlertTriangle, IconCheckCircle, IconInfo, IconLock } from '../components/ui/icons.tsx'
import { CHILDREN_LIMIT_SHORT, CHILDREN_LIMIT_TITLE } from '../content/site.ts'
import { DropZone } from '../features/analyzer/DropZone.tsx'
import { ImageCard } from '../features/analyzer/ImageCard.tsx'
import { ModelDownloadPanel } from '../features/analyzer/ModelDownloadPanel.tsx'
import type { ItemSource } from '../features/analyzer/model.ts'
import { PrintFooter, PrintHeader } from '../features/analyzer/PrintReport.tsx'
import { RejectedFiles } from '../features/analyzer/RejectedFiles.tsx'
import { ReportToolbar } from '../features/analyzer/ReportToolbar.tsx'
import { SampleGallery } from '../features/analyzer/SampleGallery.tsx'
import { analyzerStore, useAnalyzer } from '../features/analyzer/store.ts'
import { UnsupportedBrowser } from '../features/analyzer/UnsupportedBrowser.tsx'
import '../features/analyzer/analyzer.css'
import {
  MANIFEST_ERROR_TEXT,
  MANIFEST_ERROR_TITLE,
  manifestErrorDetail,
  manifestErrorKind,
} from '../features/analyzer/loadError.ts'
import { useManifest, type SampleSpec } from '../lib/manifest.ts'
import { ROUTE_META } from '../components/seo/routeMeta.ts'
import { usePageMeta } from '../lib/usePageMeta.ts'
import { scrollWhenReady } from '../lib/scroll.ts'
import { browserSupport } from '../lib/support.ts'

/** Scroll requests already handled (survives remounts, so going back to the page does not jump). */
let handledScrollSeq = 0

const TIPS = [
  'Use the original file from the camera or OCT device rather than a screenshot or a photo of a screen.',
  'One eye per image. Fundus photos should show the optic disc and macula; OCT B-scans should pass through the macula.',
  'Sharp, evenly lit images without text overlays or heavy compression give the most reliable estimates.',
  'Photos of the outside of the eye (the iris or eyelids) cannot be analyzed.',
]

/**
 * Shown when the model manifest cannot be loaded: a plain-language reason and
 * Try again. The raw browser or validation message stays in a collapsed
 * "Technical details" section and the console.
 */
function ManifestError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  useEffect(() => {
    console.error('OpthaAI: the model manifest could not be loaded.', error)
  }, [error])
  const online = typeof navigator === 'undefined' || navigator.onLine !== false
  const kind = manifestErrorKind(error, online)
  return (
    <Callout
      tone="warning"
      title={MANIFEST_ERROR_TITLE}
      role="alert"
      action={
        <Button size="sm" variant="outline" onClick={onRetry}>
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

export default function Analyze() {
  usePageMeta(ROUTE_META['/analyze'])
  const { manifest, loading, error, reload } = useManifest()
  const items = useAnalyzer((s) => s.items)
  const announcement = useAnalyzer((s) => s.announcement)
  const scrollRequest = useAnalyzer((s) => s.scrollRequest)
  const [printOnly, setPrintOnly] = useState<string | null>(null)
  const resultsHeadingId = useId()
  const printTimer = useRef<number | null>(null)

  const onFiles = useCallback((files: File[], source: ItemSource) => {
    void analyzerStore.addFiles(files, source)
  }, [])
  const onSample = useCallback((s: SampleSpec) => {
    void analyzerStore.addSample(s)
  }, [])

  // Bring newly added images into view (deferred so the layout's own
  // scroll-to-top on navigation runs first). The page above the card is still
  // changing at that point (compact drop zone, compact samples, download panel),
  // so the card is scrolled into place without animation and held there for a
  // moment unless the reader scrolls (a smooth scroll would aim at a stale
  // position and leave the card under the sticky header). Keyboard focus moves
  // to the card too (it has tabIndex -1), so the next Tab continues from the
  // result instead of jumping back to the button that added the image.
  useEffect(() => {
    if (!scrollRequest || scrollRequest.seq <= handledScrollSeq) return
    const find = () => document.getElementById(`item-${scrollRequest.id}`)
    let cancel: (() => void) | null = null
    // Marked as handled only when it runs, so an effect that is set up twice
    // (React StrictMode in development) does not drop the request.
    const t = window.setTimeout(() => {
      handledScrollSeq = scrollRequest.seq
      const el = find()
      if (!el) return
      el.focus({ preventScroll: true })
      const top = el.getBoundingClientRect().top
      const pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0
      if (top > window.innerHeight * 0.65 || top < pad) cancel = scrollWhenReady(find, { holdMs: 1500 })
    }, 120)
    return () => {
      window.clearTimeout(t)
      cancel?.()
    }
  }, [scrollRequest])

  // Printing a single card: restore the full report afterwards.
  useEffect(() => {
    const reset = () => setPrintOnly(null)
    window.addEventListener('afterprint', reset)
    return () => {
      window.removeEventListener('afterprint', reset)
      if (printTimer.current) window.clearTimeout(printTimer.current)
    }
  }, [])

  const printAll = useCallback(() => {
    setPrintOnly(null)
    printTimer.current = window.setTimeout(() => window.print(), 50)
  }, [])
  const printOne = useCallback((id: string) => {
    setPrintOnly(id)
    printTimer.current = window.setTimeout(() => window.print(), 50)
  }, [])

  // Which cards are printed, and which of them start a new page.
  const printBreaks = useMemo(() => {
    const printed = items.filter((i) => i.status === 'done' && (!printOnly || i.id === printOnly)).map((i) => i.id)
    return new Set(printed.slice(1))
  }, [items, printOnly])

  const support = browserSupport()
  const hasItems = items.length > 0
  const doneCount = items.filter((i) => i.status === 'done').length

  return (
    <div data-analyzer-report="">
      <div className="print:hidden">
        {/* On phones the lead, the privacy pill (repeated in the drop zone) and
            the full disclaimer box would push "Choose images" below the fold:
            a one-line safety note stays above it and the full box follows the
            drop zone. */}
        <PageHeader
          size="xl"
          eyebrow="Analyzer"
          title="Analyze an eye image"
          lead="Add a retinal fundus photograph or an OCT B-scan. OpthaAI gives an AI estimate (a percentage and a Low, Possible or Likely band) for common eye conditions right here in your browser."
          leadClassName="hidden sm:block"
        >
          <p className="hidden items-center gap-2 rounded-full bg-brand-50 px-3.5 py-1.5 text-sm font-semibold text-brand-800 ring-1 ring-brand-200 sm:inline-flex">
            <IconLock size={16} />
            Your image never leaves this device.
          </p>
          <p
            className="flex items-start gap-2 rounded-lg border border-risk-possible-border bg-risk-possible-bg px-3 py-2 text-sm leading-6 text-navy-900 sm:hidden"
            data-testid="mobile-disclaimer"
          >
            <IconAlertTriangle size={18} className="mt-0.5 shrink-0 text-risk-possible" />
            <span>
              <strong className="font-semibold">Screening aid, not a diagnosis.</strong> Results can be wrong.{' '}
              <Link to="/disclaimer" className="font-semibold underline underline-offset-2">
                Read the disclaimer
              </Link>
            </span>
          </p>
        </PageHeader>
      </div>

      <Section className="print:py-0">
        <Container size="xl" className="space-y-8 print:max-w-none print:px-0">
          <PrintHeader manifest={manifest} />

          <div className="space-y-6 print:hidden">
            <div className="hidden sm:block">
              <MedicalDisclaimer />
            </div>

            {error ? <ManifestError error={error} onRetry={reload} /> : null}

            {!support.ok ? (
              <UnsupportedBrowser support={support} />
            ) : (
              <div
                className={
                  hasItems
                    ? 'grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'
                    : 'grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]'
                }
              >
                <DropZone onFiles={onFiles} pageWide compact={hasItems} disabled={!manifest && !error && loading} />
                {manifest ? (
                  <Card padding="sm" className="sm:p-5">
                    <SampleGallery
                      samples={manifest.samples}
                      onSample={onSample}
                      layout={hasItems ? 'compact' : 'grid'}
                      limit={hasItems ? undefined : 6}
                    />
                  </Card>
                ) : loading ? (
                  <Card className="flex items-center justify-center">
                    <Spinner label="Loading sample images" />
                  </Card>
                ) : null}
              </div>
            )}

            <p className="flex items-start gap-2 text-sm leading-6 text-navy-700" data-testid="children-limit">
              <IconInfo size={18} className="mt-0.5 shrink-0 text-navy-500" />
              <span>
                <strong className="font-semibold text-navy-900">{CHILDREN_LIMIT_TITLE}</strong> {CHILDREN_LIMIT_SHORT}
              </span>
            </p>

            <div className="sm:hidden">
              <MedicalDisclaimer />
            </div>
            <RejectedFiles />
            <ModelDownloadPanel manifest={manifest} />
          </div>

          <div role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="status">
            {announcement.text}
          </div>

          {hasItems ? (
            <section aria-labelledby={resultsHeadingId} className="space-y-6" data-testid="results">
              <ReportToolbar items={items} manifest={manifest} headingId={resultsHeadingId} onPrint={printAll} />
              <ol className="space-y-8 print:space-y-0">
                {items.map((item, i) => (
                  <li key={item.id}>
                    <ImageCard
                      item={item}
                      manifest={manifest}
                      index={i}
                      total={items.length}
                      printExcluded={printOnly !== null && printOnly !== item.id}
                      printBreak={printBreaks.has(item.id)}
                      onPrint={printOne}
                    />
                  </li>
                ))}
              </ol>
              {doneCount > 0 ? <EmergencyNotice className="print:hidden" /> : null}
            </section>
          ) : (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-6 print:hidden lg:grid-cols-2">
              <Card>
                <h2 className="text-lg font-semibold">Tips for a useful result</h2>
                <ul className="mt-3 space-y-2.5">
                  {TIPS.map((t) => (
                    <li key={t} className="flex gap-2.5 text-[0.95rem] leading-6 text-navy-800">
                      <IconCheckCircle size={18} className="mt-1 shrink-0 text-brand-700" />
                      <span>{t}</span>
                    </li>
                  ))}
                </ul>
              </Card>
              <EmergencyNotice />
            </div>
          )}

          <PrintFooter />
        </Container>
      </Section>
    </div>
  )
}
