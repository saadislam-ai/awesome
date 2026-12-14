/**
 * One image in the analyzer: thumbnail, image type check (gate) result with
 * an Auto / Fundus photo / OCT scan override, analysis status and, when done,
 * the full result (image quality hints with the other caveats, summary,
 * heatmap, conditions, DR severity, next steps, timing).
 *
 * No card box: the head row (thumbnail, file name, what it was analyzed as,
 * the image type control, Print and Remove as text buttons), then the
 * result. The page puts a 1.5px ink rule between images.
 * By Dr. Saad Islam
 */
import { memo, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button.tsx'
import { Callout } from '../../components/ui/Callout.tsx'
import { ProgressBar } from '../../components/ui/ProgressBar.tsx'
import { SegmentedControl } from '../../components/ui/SegmentedControl.tsx'
import type { GateResult, ModelResult } from '../../lib/inference-protocol.ts'
import { overallOutcomes } from '../../components/content/modelCard.ts'
import { formatBytes, modalityLabel, type Manifest } from '../../lib/manifest.ts'
import { formatPercent } from '../../lib/math.ts'
import { summarizeResult } from '../../lib/results.ts'
import { cn } from '../../lib/cn.ts'
import { shortName } from './files.ts'
import { ConditionList } from './ConditionList.tsx'
import { HeatmapViewer } from './HeatmapViewer.tsx'
import { heatmapShownFor, modalityInSentence, type HeatmapView } from './heatmapView.ts'
import {
  BUSY_STATUSES,
  CHOICE_LABEL,
  MODALITY_PHRASE,
  MODEL_PHRASE,
  type AnalyzerItem,
  type ModalityChoice,
  type ModalitySource,
} from './model.ts'
import { nextStepFor } from './advice.ts'
import { needsReload } from './loadError.ts'
import { NextSteps } from './NextSteps.tsx'
import { ResultSummary } from './ResultSummary.tsx'
import { analyzerStore, useAnalyzer } from './store.ts'
import { usePrefersReducedMotion } from './hooks.ts'

export interface ImageCardProps {
  item: AnalyzerItem
  manifest: Manifest | null
  index: number
  total: number
  /** Hide this card when printing (another card is being printed alone). */
  printExcluded?: boolean
  /** Start this card on a new page when printing. */
  printBreak?: boolean
  onPrint?: (id: string) => void
}

const CHOICES: ModalityChoice[] = ['auto', 'fundus', 'oct']

/**
 * Removes an image and keeps keyboard focus in a sensible place: the next
 * card, else the previous one, else the "Choose images" button.
 */
function removeAndRefocus(id: string): void {
  const el = document.getElementById(`item-${id}`)
  const li = el?.closest('li')
  const target =
    (li?.nextElementSibling?.querySelector('[data-testid="image-card"]') as HTMLElement | null) ??
    (li?.previousElementSibling?.querySelector('[data-testid="image-card"]') as HTMLElement | null)
  analyzerStore.remove(id)
  requestAnimationFrame(() => {
    const fallback = document.querySelector<HTMLElement>('[data-testid="choose-files"]')
    ;(target && target.isConnected ? target : fallback)?.focus({ preventScroll: false })
  })
}

/**
 * Sets the image type, then moves keyboard focus to the card itself: the
 * button that was pressed disappears (or is disabled) while the image is
 * re-analyzed, and focus must not fall back to the page body.
 */
function chooseAndKeepFocus(id: string, choice: ModalityChoice): void {
  analyzerStore.setChoice(id, choice)
  requestAnimationFrame(() => {
    const active = document.activeElement
    if (active && active !== document.body && active.isConnected) return
    document.getElementById(`item-${id}`)?.focus({ preventScroll: true })
  })
}

/** Retries an image and keeps focus on its card (the error box and its buttons go away). */
function retryAndKeepFocus(id: string): void {
  analyzerStore.retry(id)
  requestAnimationFrame(() => document.getElementById(`item-${id}`)?.focus({ preventScroll: true }))
}

// Gate probabilities are formatted against the auto-select confidence
// (gate.minConfidence), like condition probabilities against their band
// thresholds: a value just below it never reads as the threshold itself.
function gateSummary(gate: GateResult): string {
  return gate.labels.map((l, i) => `${l === 'oct' ? 'OCT' : l} ${formatPercent(gate.probs[i], [gate.minConfidence])}`).join(', ')
}

function sourceText(source: ModalitySource | null, gate: GateResult | null): string {
  switch (source) {
    case 'auto':
      return gate ? `detected automatically, ${formatPercent(gate.top.p, [gate.minConfidence])} confidence` : 'detected automatically'
    case 'user':
      return 'chosen by you'
    case 'sample':
      return 'known type of this sample image'
    default:
      return ''
  }
}

export const ImageCard = memo(function ImageCard({ item, manifest, index, total, printExcluded, printBreak, onPrint }: ImageCardProps) {
  const titleId = useId()
  const busy = BUSY_STATUSES.has(item.status)
  const r = item.result
  const done = item.status === 'done' && !!r

  return (
    <article
      id={`item-${item.id}`}
      aria-labelledby={titleId}
      data-testid="image-card"
      data-filename={item.name}
      data-status={item.status}
      data-modality={done ? r.kind : ''}
      data-gate-top={item.gate?.top.label ?? ''}
      data-gate-suggested={item.gate?.suggested ?? ''}
      aria-busy={busy || undefined}
      tabIndex={-1}
      // Focused by script when the image is added (so Tab continues from it): no outline around the whole result.
      data-focus-target=""
      className={cn('report-card', (printExcluded || !done) && 'print:hidden', printBreak && 'print-break-before')}
    >
      <CardHeader item={item} titleId={titleId} index={index} total={total} busy={busy} onPrint={onPrint} />
      <div className="mt-6 print:mt-3">
        {busy ? <BusyState item={item} /> : null}
        {item.status === 'needs-modality' ? <NeedsModality item={item} /> : null}
        {item.status === 'error' ? <ErrorState item={item} /> : null}
        {done ? <ResultView item={item} result={r} manifest={manifest} /> : null}
      </div>
    </article>
  )
})

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

function CardHeader({
  item,
  titleId,
  index,
  total,
  busy,
  onPrint,
}: {
  item: AnalyzerItem
  titleId: string
  index: number
  total: number
  busy: boolean
  onPrint?: (id: string) => void
}) {
  const [thumbOk, setThumbOk] = useState(true)
  const gate = item.gate
  const r = item.result
  const done = item.status === 'done' && !!r
  const dims = item.dims
  const size = `${formatBytes(item.size)}${dims ? `, ${dims.naturalWidth} × ${dims.naturalHeight} pixels` : ''}${dims?.downscaled ? ' (reduced for analysis)' : ''}.`
  return (
    <header className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 border-b border-rule pb-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] print:pb-2">
      <div className="row-span-2 h-16 w-16 shrink-0 overflow-hidden bg-black sm:row-span-1 sm:h-20 sm:w-20">
        {thumbOk ? (
          <img
            src={item.previewUrl}
            alt={`Thumbnail of ${item.name}`}
            className="h-full w-full object-cover"
            onError={() => setThumbOk(false)}
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center p-1 text-center font-sans text-[0.75rem] leading-tight text-white">
            No preview
          </span>
        )}
      </div>
      <div className="min-w-0">
        <p className="font-sans text-[0.875rem] text-ink-3 print:hidden">
          Image {index + 1} of {total}
          {item.source === 'sample' ? ' (sample)' : ''}
        </p>
        <h3 id={titleId} className="truncate font-sans text-base leading-snug font-bold" title={item.name}>
          {shortName(item.name, 60)}
        </h3>
        <p className="mt-0.5 font-serif text-[0.9375rem] leading-normal text-ink-2">
          {done ? (
            <>
              Analyzed as {r.kind === 'oct' ? 'an' : 'a'} <strong className="font-semibold text-ink">{modalityInSentence(r.kind)}</strong> (
              {sourceText(item.resultSource, gate)}).{' '}
            </>
          ) : gate ? (
            gate.suggested ? (
              <span title={gateSummary(gate)}>
                Detected: <strong className="font-semibold text-ink">{modalityLabel(gate.suggested)}</strong> (
                {formatPercent(gate.top.p, [gate.minConfidence])}).{' '}
              </span>
            ) : (
              <span title={gateSummary(gate)}>
                <strong className="font-sans text-[0.875rem] font-bold text-risk-possible">Image type unclear.</strong>{' '}
              </span>
            )
          ) : busy ? (
            <>Checking image type. </>
          ) : null}
          {size}
        </p>
        {dims?.transparencyLost ? (
          <p className="mt-1 font-serif text-[0.875rem] leading-normal text-risk-possible" data-testid="transparency-note">
            This image has transparent areas that this browser read as black, which can change the result. A JPG or a
            PNG without transparency is more reliable.
          </p>
        ) : null}
        <ModalityControl item={item} busy={busy} />
      </div>
      <div className="col-start-2 mt-2 flex items-center gap-x-4 sm:col-start-3 sm:row-start-1 sm:mt-0 print:hidden">
        {done && onPrint ? (
          <Button size="sm" variant="ghost" onClick={() => onPrint(item.id)}>
            Print
            <span className="sr-only"> the result for {item.name}</span>
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => removeAndRefocus(item.id)} data-testid="remove-image">
          Remove
          <span className="sr-only"> {item.name}</span>
        </Button>
      </div>
    </header>
  )
}

function ModalityControl({ item, busy }: { item: AnalyzerItem; busy: boolean }) {
  const gate = item.gate
  return (
    <div className="mt-2 print:hidden">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <p className="font-sans text-[0.875rem] font-semibold text-ink">
          Image type
        </p>
        <SegmentedControl<ModalityChoice>
          label={`Image type for ${item.name}`}
          size="sm"
          value={item.choice}
          onChange={(v) => analyzerStore.setChoice(item.id, v)}
          options={CHOICES.map((c) => ({
            value: c,
            label: CHOICE_LABEL[c],
            disabled: busy,
            description:
              c === 'auto' ? 'Use the automatic image type check' : `Analyze as ${MODALITY_PHRASE[c as 'fundus' | 'oct']}`,
          }))}
        />
      </div>
      <p className="mt-1 font-sans text-[0.8125rem] leading-normal text-ink-3">
        {gate
          ? `Image type check: ${gateSummary(gate)}.`
          : 'Auto uses the image type check. You can always choose the type yourself.'}
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------

function BusyState({ item }: { item: AnalyzerItem }) {
  const downloads = useAnalyzer((s) => s.downloads)
  let text: string
  let modelKey: 'gate' | 'fundus' | 'oct' | null = null
  switch (item.status) {
    case 'queued':
      text = 'Waiting for the previous image to finish'
      break
    case 'decoding':
      text = 'Reading the image'
      break
    case 'gating':
      text = 'Checking the image type'
      modelKey = 'gate'
      break
    default:
      text = item.activeKind ? `Analyzing as ${MODALITY_PHRASE[item.activeKind]}` : 'Analyzing'
      modelKey = item.activeKind
  }
  // The AI engine (WebAssembly runtime) downloads next to the first model.
  const runtimeDl = downloads.runtime?.stage === 'download' ? downloads.runtime : undefined
  const modelDl = modelKey ? downloads[modelKey] : undefined
  const dl = modelDl?.stage === 'download' ? modelDl : (runtimeDl ?? modelDl)
  const downloading = dl && dl.stage === 'download'
  const compiling = dl && dl.stage === 'compile'
  // No scroll anchor (overflow-anchor: none): this line changes when a model
  // starts to download, in the same update that puts the download panel above
  // the results, so Chromium lost it as its anchor and the panel pushed the
  // page down (a phone reader who had scrolled to this line saw the card head
  // again). The card body around it is the anchor instead and stays put.
  return (
    <div className="max-w-[40rem] space-y-2 [overflow-anchor:none]" data-testid="item-busy">
      <ProgressBar
        label={
          downloading
            ? `${text}: downloading the ${MODEL_PHRASE[dl.model]}`
            : compiling
              ? `${text}: preparing the ${MODEL_PHRASE[dl.model]}`
              : text
        }
        value={downloading && dl.total > 0 ? dl.loaded / dl.total : undefined}
        detail={
          downloading && dl.total > 0
            ? `${(dl.loaded / 1048576).toFixed(1)} of ${(dl.total / 1048576).toFixed(1)} MB`
            : undefined
        }
      />
      <p className="font-sans text-[0.875rem] text-ink-3">Running on this device. Nothing is uploaded.</p>
    </div>
  )
}

function NeedsModality({ item }: { item: AnalyzerItem }) {
  const gate = item.gate
  return (
    <div className="max-w-[40rem]" data-testid="needs-modality">
      <Callout tone="warning" title="This does not look like a retinal photo or OCT scan">
        <p>
          {gate?.top.label === 'other'
            ? `The image type check found that this is most likely not a fundus photo or OCT scan (other image, ${formatPercent(gate.top.p, [gate.minConfidence])}).`
            : `The image type check was not confident${gate ? ` (most likely: ${gate.top.label === 'oct' ? 'OCT scan' : 'fundus photo'}, ${formatPercent(gate.top.p, [gate.minConfidence])})` : ''}.`}{' '}
          OpthaAI only works with color photographs of the back of the eye (fundus photos) and OCT B-scans of the
          retina. Photos of the outside of the eye, faces or other images give meaningless results.
        </p>
        <p className="mt-2">If you are sure this is one of them, choose the type to continue. Otherwise remove the image.</p>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button size="sm" variant="outline" onClick={() => chooseAndKeepFocus(item.id, 'fundus')} data-testid="choose-fundus">
            Analyze as fundus photo
          </Button>
          <Button size="sm" variant="outline" onClick={() => chooseAndKeepFocus(item.id, 'oct')} data-testid="choose-oct">
            Analyze as OCT scan
          </Button>
          <Button size="sm" variant="ghost" onClick={() => removeAndRefocus(item.id)}>
            Remove image
          </Button>
        </div>
      </Callout>
    </div>
  )
}

function ErrorState({ item }: { item: AnalyzerItem }) {
  return (
    <Callout tone="warning" title="This image could not be analyzed" className="max-w-[40rem]">
      <p data-testid="item-error">{item.error}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        {needsReload(item.error) ? (
          // The site was (or may have been) updated since this page was opened: the message asks to reload, so offer it (results are kept until then).
          <Button size="sm" variant="outline" onClick={() => window.location.reload()} data-testid="reload-page">
            Reload page
          </Button>
        ) : null}
        {item.retryable ? (
          <Button size="sm" variant="outline" onClick={() => retryAndKeepFocus(item.id)}>
            Try again
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => removeAndRefocus(item.id)}>
          Remove image
        </Button>
      </div>
    </Callout>
  )
}

// ---------------------------------------------------------------------------
// Result
// ---------------------------------------------------------------------------

function ResultView({ item, result, manifest }: { item: AnalyzerItem; result: ModelResult; manifest: Manifest | null }) {
  const summary = useMemo(() => summarizeResult(result), [result])
  const step = useMemo(() => nextStepFor(result.kind, summary, result.grade), [result.kind, summary, result.grade])
  const [camKey, setCamKey] = useState<string | null>(summary.defaultCamKey)
  const [view, setView] = useState<HeatmapView>('heatmap')
  const heatmapRef = useRef<HTMLDivElement>(null)
  const reduced = usePrefersReducedMotion()
  const spec = manifest?.models[result.kind]
  const overall = useMemo(() => overallOutcomes(spec), [spec])
  const gate = item.gate

  // New result (for example after changing the image type): reset the heatmap selection.
  useEffect(() => {
    setCamKey(summary.defaultCamKey)
  }, [summary])

  const camTasks = useMemo(() => {
    const byP = [...summary.diseases].sort((a, b) => b.p - a.p)
    return summary.abnormal ? [...byP, summary.abnormal] : byP
  }, [summary])

  function showHeatmap(key: string) {
    setCamKey(key)
    setView('heatmap')
    // Bring the image block into view when the image is not all on screen: above or below a phone list,
    // at the end of a long list, where the sticky block has moved up with the end of its column, or when
    // the sticky block is scrolled down to its About text (scrollIntoView scrolls the block back too).
    const el = heatmapRef.current
    if (!el) return
    const rect = (el.querySelector('figure') ?? el).getBoundingClientRect()
    if (rect.top < 0 || rect.bottom > window.innerHeight) {
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
    }
  }

  const userOverrodeUnsure = item.resultSource === 'user' && gate && !gate.suggested
  const userContradicts = item.resultSource === 'user' && gate?.suggested && gate.suggested !== result.kind
  const sampleUnsure = item.resultSource === 'sample' && gate && !gate.suggested
  const t = result.timing
  const gateMs = gate?.timing.totalMs ?? 0

  // Image quality hints are a caveat on the whole result, so they sit with the other caveats above the summary
  // (on every screen and in print) rather than with the image, where the sticky viewer could hold them below
  // the bottom of the window. With no hints, a short line stays under the heatmap explanation.
  const qualityHints =
    result.quality.warnings.length > 0 ? (
      <div data-testid="quality-warnings" className="mb-6 max-w-[40rem]">
        <Callout tone="info" title="Image quality">
          <ul className="list-disc space-y-1 pl-5 text-[0.9375rem]">
            {result.quality.warnings.map((w) => (
              <li key={w.code}>{w.message}</li>
            ))}
          </ul>
          <p className="mt-1.5 text-[0.9375rem] text-ink-2">These are hints only; the analysis still ran.</p>
        </Callout>
      </div>
    ) : null
  const qualityOk = qualityHints ? null : (
    <p className="mt-2 font-serif text-[0.9375rem] leading-[1.55] text-ink-2">
      <strong className="font-[650] text-ink">Image quality.</strong> No obvious problems detected (very dark, low
      contrast or blurry images reduce reliability).
    </p>
  )

  return (
    <div data-testid="model-result">
      {result.stub ? (
        <p className="print-exact mb-6 max-w-[40rem] border-l-[3px] border-risk-possible bg-risk-possible-bg px-4 py-3 font-sans text-[0.9375rem] leading-normal text-ink">
          <strong className="font-bold">Demo models, predictions are random.</strong> The trained models are not
          installed yet, so these numbers are placeholders.
        </p>
      ) : null}

      {userOverrodeUnsure ? (
        <Callout tone="warning" className="mb-6 max-w-[40rem]">
          You chose to analyze this image as {MODALITY_PHRASE[result.kind]}, but the image type check was not confident
          that it is one. If it is not, these results are meaningless.
        </Callout>
      ) : null}
      {userContradicts && gate?.suggested ? (
        <Callout tone="warning" className="mb-6 max-w-[40rem]">
          You chose {MODALITY_PHRASE[result.kind]}, but the image type check suggested {MODALITY_PHRASE[gate.suggested]} (
          {formatPercent(gate.top.p, [gate.minConfidence])}). Check that the image type is right.
        </Callout>
      ) : null}
      {sampleUnsure ? (
        <Callout tone="neutral" className="mb-6 max-w-[40rem]">
          The image type check was unsure about this sample, so it was analyzed as {MODALITY_PHRASE[result.kind]}, the
          known type of the sample.
        </Callout>
      ) : null}
      {qualityHints}

      <ResultSummary
        summary={summary}
        step={step}
        abnormalSpec={spec?.tasks.find((t) => t.key === summary.abnormal?.key)}
        kind={result.kind}
        overall={overall}
      />

      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-10 print:grid-cols-[62mm_minmax(0,1fr)] print:gap-[6mm]">
        {/* The viewer column runs the full height of the row: on lg windows at least 600px tall (lg-sticky) the
            viewer stays in view in it beside the condition list (HeatmapViewer.tsx). */}
        <div className="min-w-0 print:self-start">
          <HeatmapViewer
            mediaRef={heatmapRef}
            result={result}
            tasks={camTasks}
            camKey={camKey}
            onCamKeyChange={setCamKey}
            view={view}
            onViewChange={setView}
            previewUrl={item.previewUrl}
            fileName={item.name}
          >
            {qualityOk}
          </HeatmapViewer>
        </div>
        <div className="min-w-0">
          <ConditionList
            result={result}
            diseases={summary.diseases}
            spec={spec}
            heatmapKey={heatmapShownFor(camKey, view)}
            onShowHeatmap={showHeatmap}
            heatmapAvailable={!!result.cam}
          />
        </div>
      </div>

      <NextSteps step={step} />

      <p
        className="mt-3 max-w-[40rem] font-sans text-[0.875rem] leading-normal text-ink-3 print:max-w-none"
        data-testid="timing"
      >
        Processed on your device in {((t.totalMs + gateMs) / 1000).toFixed(1)} s (image type check{' '}
        {Math.round(gateMs)} ms, preprocessing {Math.round(t.preprocessMs)} ms, AI model {Math.round(t.inferenceMs)} ms
        {t.loadMs > 50 ? `, model loading ${(t.loadMs / 1000).toFixed(1)} s` : ''}). Your image was not uploaded. Model
        version {result.manifestVersion}
        {item.completedAt ? `, analyzed ${new Date(item.completedAt).toLocaleString()}` : ''}.
      </p>
    </div>
  )
}
