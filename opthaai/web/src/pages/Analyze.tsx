/**
 * Analyzer page: add fundus photos or OCT scans (drop, pick, paste or a
 * sample), see model download progress and analysis status, and read one
 * result per image. "Print or save as PDF" and the JSON download produce a
 * report. Everything runs on the device; state lives in memory only
 * (src/features/analyzer/store.ts).
 *
 * Layout before any image: page intro, the "not a diagnosis" caution box
 * (wide screens; phones get a one-line note under the title), the drop zone
 * with the privacy line under it, the children limit, four lettered sample
 * images (three fundus photos and one OCT scan, the rest behind "Show more"),
 * then tips and the emergency box, all in the 40rem reading column except
 * the sample grid. Once images are added, the results follow the intro
 * directly, one after another, divided by an ink rule ("Add images" in the
 * toolbar opens the file picker); the drop zone and every sample sit under
 * the results as small tiles. The result cards carry their own "not a
 * diagnosis", children and emergency lines, so the boxes of the empty page
 * are not repeated above them.
 *
 * By Dr. Saad Islam
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { EmergencyNotice, MedicalDisclaimer, OnDeviceNote } from '../components/common/SafetyNotices.tsx'
import { Container, PageIntro } from '../components/layout/Container.tsx'
import { Button } from '../components/ui/Button.tsx'
import { Callout } from '../components/ui/Callout.tsx'
import { Spinner } from '../components/ui/Spinner.tsx'
import { CHILDREN_LIMIT_SHORT, CHILDREN_LIMIT_TITLE } from '../content/site.ts'
import { DropZone } from '../features/analyzer/DropZone.tsx'
import { ImageCard } from '../features/analyzer/ImageCard.tsx'
import { ModelDownloadPanel } from '../features/analyzer/ModelDownloadPanel.tsx'
import type { ItemSource } from '../features/analyzer/model.ts'
import { PrintFooter, PrintHeader } from '../features/analyzer/PrintReport.tsx'
import { RejectedFiles } from '../features/analyzer/RejectedFiles.tsx'
import { ReportToolbar } from '../features/analyzer/ReportToolbar.tsx'
import { SampleGallery } from '../features/analyzer/SampleGallery.tsx'
import { featuredFirst, featuredSamples } from '../features/analyzer/samples.ts'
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
import { readerActedSince, scrollWhenReady } from '../lib/scroll.ts'
import { browserSupport } from '../lib/support.ts'
import { cn } from '../lib/cn.ts'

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
        <details className="mt-2 font-sans text-[0.875rem] text-ink-2">
          <summary className="cursor-pointer font-semibold text-ink select-none">Technical details</summary>
          <p className="mt-1 break-words">{manifestErrorDetail(error)}</p>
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
  const rejected = useAnalyzer((s) => s.rejected)
  const [printOnly, setPrintOnly] = useState<string | null>(null)
  const resultsHeadingId = useId()
  const printTimer = useRef<number | null>(null)

  const onFiles = useCallback((files: File[], source: ItemSource) => {
    void analyzerStore.addFiles(files, source)
  }, [])
  const onSample = useCallback((s: SampleSpec) => {
    void analyzerStore.addSample(s)
  }, [])

  // Bring a newly added image to the top of the window (deferred so the
  // layout's own scroll-to-top on navigation runs first). The page above the
  // card is still changing at that point (the empty page gives way to the
  // results, the download panel appears), so the card is scrolled into place
  // without animation and held there until the page settles, unless the
  // reader scrolls (a smooth scroll would aim at a stale position). Keyboard
  // focus moves to the card too (it has tabIndex -1), so the next Tab
  // continues from the result instead of jumping back to the button that
  // added the image. The same runs when the reader answers a card's image
  // type prompt (store.ts setChoice).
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
      // Focus stays where it is when it is already inside the card: the reader
      // who answered the image type prompt with the radio group in the card
      // head keeps it on that radio (the prompt's own buttons go away, and
      // chooseAndKeepFocus in ImageCard.tsx has put focus on the card). It
      // also stays where the reader took it after the click (a keyboard
      // reader who tabbed back, or clicked an earlier result, while a sample
      // downloaded) when that element comes before the new card on the page.
      // Not when focus was lost with the element that had it (the gallery
      // gives way to the results), nor when it is after the card: the card
      // grows by thousands of pixels as its result is drawn (after this
      // runs) and would push it far off screen.
      const active = document.activeElement
      const before = !!active && !!(active.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
      const keep =
        !!active &&
        active !== document.body &&
        (el.contains(active) || (readerActedSince(scrollRequest.at) && before))
      if (!keep) el.focus({ preventScroll: true })
      // Always to the top, and held there while the page above the card
      // settles; the hold ends at the reader's first scroll. The download
      // panel (first analysis only) comes and goes above the results, often
      // twice and seconds later on a busy device, and scroll anchoring does
      // not keep the card in place at scrollY 0: a one-off check let the
      // panel push the card below a laptop window and left it a third of the
      // way down a large one. The hold lasts while the panel is shown or the
      // card is analyzed (a large window cannot bring the card up before its
      // result is drawn), at most 20 s.
      const settling = () => !!document.querySelector('[data-testid="model-download"]') || find()?.getAttribute('aria-busy') === 'true'
      // `since`: a reader who scrolled after the click (while a sample was
      // still downloading, or in the short wait above) keeps their place.
      cancel = scrollWhenReady(find, { holdMs: 1500, holdWhile: settling, maxHoldMs: 20_000, since: scrollRequest.at })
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
  // Before any image: three fundus photos and one OCT scan, as on Home; the rest behind "Show more".
  const samples = useMemo(() => (manifest ? featuredFirst(manifest.samples) : []), [manifest])
  const featuredCount = useMemo(() => (manifest ? featuredSamples(manifest.samples).length : 0), [manifest])
  const addImages = useCallback(() => {
    document.querySelector<HTMLInputElement>('[data-testid="file-input"]')?.click()
  }, [])

  // With results on the page, files that could not be added are listed above
  // the results. When nothing else was added (so there is no new card to
  // scroll to), bring that list into view if it is off screen, for example
  // after a drop on the drop zone under the results.
  const seen = useRef({ rejected, count: items.length })
  useEffect(() => {
    const before = seen.current
    seen.current = { rejected, count: items.length }
    if (rejected === before.rejected || rejected.length === 0 || items.length === 0 || items.length > before.count) return
    const t = window.setTimeout(() => {
      const el = document.querySelector('[data-testid="rejected-files"]')
      if (!el) return
      const r = el.getBoundingClientRect()
      if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: 'center' })
    }, 50)
    return () => window.clearTimeout(t)
  }, [rejected, items.length])

  // At most 40rem wide, as the text and the emergency box around it (beside the samples on wide screens).
  const uploader = (
    <div className="max-w-[40rem]">
      <DropZone onFiles={onFiles} pageWide compact={hasItems} disabled={!manifest && !error && loading} />
      <OnDeviceNote className="mt-2" />
    </div>
  )
  const gallery = manifest ? (
    <SampleGallery
      samples={samples}
      onSample={onSample}
      layout={hasItems ? 'compact' : 'grid'}
      limit={hasItems || featuredCount === 0 ? undefined : featuredCount}
      columns={4}
    />
  ) : loading ? (
    <p className="flex items-center gap-2 font-sans text-[0.9375rem] text-ink-2">
      <Spinner label="Loading sample images" /> <span aria-hidden="true">Loading sample images</span>
    </p>
  ) : null

  return (
    <div data-analyzer-report="">
      <Container className="print:max-w-none print:px-0">
        <div className="print:hidden">
          {/* On phones the lead and the full disclaimer box would push "Choose
              images" below the fold: a one-line safety note stays under the
              title instead (the footer carries the full text). With results,
              the toolbar follows the title directly. */}
          <PageIntro
            title="Analyze an eye image"
            lead={
              hasItems
                ? undefined
                : 'Add a color fundus photo or an OCT B-scan of the retina. The models give each condition a percentage and a band (Low, Possible or Likely), here in your browser.'
            }
            leadClassName="max-sm:hidden"
          />
          <p className="mt-4 font-serif text-[0.9375rem] leading-normal text-ink-2 sm:hidden" data-testid="mobile-disclaimer">
            <strong className="font-semibold text-ink">Screening aid, not a diagnosis.</strong> Results can be wrong.{' '}
            <Link to="/disclaimer">Read the disclaimer</Link>
          </p>
        </div>

        <PrintHeader manifest={manifest} />

        {/* With results this block only holds passing notices (the model
            download panel, files that could not be added), so it is no scroll
            anchor (overflow-anchor: none): Chromium anchors to the results
            under it instead, and a card on screen stays put while the panel
            comes and goes (otherwise a phone scrolled down to the samples saw
            the new card leave the top of the window when the panel went). */}
        <div className={cn('mt-8 space-y-6 print:hidden', hasItems && '[overflow-anchor:none]')}>
          {hasItems ? null : <MedicalDisclaimer className="max-w-[40rem] max-sm:hidden" />}

          {error ? <ManifestError error={error} onRetry={reload} /> : null}

          {!support.ok ? <UnsupportedBrowser support={support} /> : hasItems ? null : uploader}

          <RejectedFiles />
          <ModelDownloadPanel manifest={manifest} />

          {hasItems ? null : (
            <div className="max-w-[40rem]" data-testid="children-limit">
              <Callout tone="warning" title={CHILDREN_LIMIT_TITLE}>
                <p>{CHILDREN_LIMIT_SHORT}</p>
              </Callout>
            </div>
          )}

          {support.ok && !hasItems ? <div className="pt-4">{gallery}</div> : null}
        </div>

        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="status">
          {announcement.text}
        </div>

        {hasItems ? (
          <>
            <section aria-labelledby={resultsHeadingId} className="mt-12 print:mt-4" data-testid="results">
              <ReportToolbar
                items={items}
                manifest={manifest}
                headingId={resultsHeadingId}
                onPrint={printAll}
                onAddImages={support.ok ? addImages : undefined}
              />
              <ol className="mt-8 print:mt-0">
                {items.map((item, i) => (
                  <li
                    key={item.id}
                    className={i > 0 ? 'mt-12 border-t-[1.5px] border-ink pt-8 print:mt-0 print:border-0 print:pt-0' : undefined}
                  >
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
              {/* Nothing after the list is a scroll anchor (overflow-anchor:
                  none here, under the results and on the site footer in
                  analyzer.css): a reader who scrolled past a card during the
                  analysis would otherwise see Chromium keep these blocks in
                  place while the long result renders above them, a jump down
                  to the end of the page. Now the result grows in place. */}
              {doneCount > 0 ? <EmergencyNotice className="mt-12 max-w-[40rem] print:hidden [overflow-anchor:none]" /> : null}
            </section>
            {support.ok ? (
              <div className="mt-12 grid grid-cols-[minmax(0,1fr)] gap-8 [overflow-anchor:none] print:hidden lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-10">
                {uploader}
                {gallery}
              </div>
            ) : null}
          </>
        ) : (
          <div className="mt-12 max-w-[40rem] print:hidden">
            <h2 className="type-h2">Tips for a useful result</h2>
            <ul className="bullets mt-4">
              {TIPS.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            <EmergencyNotice className="mt-8" />
          </div>
        )}

        <PrintFooter />
      </Container>
    </div>
  )
}
