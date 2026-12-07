/**
 * One image in the analyzer: thumbnail, image type check (gate) result with
 * an Auto / Fundus photo / OCT scan override, analysis status and, when done,
 * the full result (summary, heatmap, conditions, DR severity, quality hints,
 * next steps, timing).
 * By Dr. Saad Islam
 */
import { memo, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Badge } from '../../components/ui/Badge.tsx'
import { Button } from '../../components/ui/Button.tsx'
import { Callout } from '../../components/ui/Callout.tsx'
import { ProgressBar } from '../../components/ui/ProgressBar.tsx'
import { SegmentedControl } from '../../components/ui/SegmentedControl.tsx'
import { IconAlertTriangle, IconFlask, IconInfo, IconLock, IconPrinter, IconRefresh, IconTrash } from '../../components/ui/icons.tsx'
import type { GateResult, ModelResult } from '../../lib/inference-protocol.ts'
import { overallOutcomes } from '../../components/content/modelCard.ts'
import { formatBytes, modalityLabel, type Manifest } from '../../lib/manifest.ts'
import { formatPercent } from '../../lib/math.ts'
import { summarizeResult } from '../../lib/results.ts'
import { cn } from '../../lib/cn.ts'
import { shortName } from './files.ts'
import { ConditionList } from './ConditionList.tsx'
import { HeatmapViewer } from './HeatmapViewer.tsx'
import { heatmapShownFor, type HeatmapView } from './heatmapView.ts'
import {
  BUSY_STATUSES,
  CHOICE_LABEL,
  MODALITY_NOUN,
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
      className={cn(
        'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand-500',
        'report-card rounded-(--radius-card) border border-navy-100 bg-white shadow-card print:rounded-none print:border-0 print:shadow-none',
        (printExcluded || !done) && 'print:hidden',
        printBreak && 'print-break-before',
      )}
    >
      <CardHeader item={item} titleId={titleId} index={index} total={total} busy={busy} onPrint={onPrint} />
      <div className="border-t border-navy-100 p-4 sm:p-6 print:border-0 print:p-0 print:pt-3">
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
  return (
    <header className="flex flex-col gap-4 p-4 sm:p-6 print:p-0 print:pb-2">
      <div className="flex items-start gap-3 sm:gap-4">
        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-navy-950 ring-1 ring-navy-200 sm:h-20 sm:w-20">
          {thumbOk ? (
            <img
              src={item.previewUrl}
              alt={`Thumbnail of ${item.name}`}
              className="h-full w-full object-cover"
              onError={() => setThumbOk(false)}
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-navy-300">
              <IconAlertTriangle size={22} />
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-navy-500 print:hidden">
            Image {index + 1} of {total}
            {item.source === 'sample' ? ' (sample)' : ''}
          </p>
          <h3 id={titleId} className="truncate text-base font-semibold sm:text-lg" title={item.name}>
            {shortName(item.name, 60)}
          </h3>
          <p className="mt-0.5 text-xs text-navy-600">
            {formatBytes(item.size)}
            {dims ? `, ${dims.naturalWidth} x ${dims.naturalHeight} pixels` : ''}
            {dims?.downscaled ? ' (reduced for analysis)' : ''}
          </p>
          {dims?.transparencyLost ? (
            <p className="mt-0.5 text-xs text-amber-900" data-testid="transparency-note">
              This image has transparent areas that this browser read as black, which can change the result. A JPG or a
              PNG without transparency is more reliable.
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1 print:hidden">
          {done && onPrint ? (
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<IconPrinter size={16} />}
              onClick={() => onPrint(item.id)}
              className="max-sm:hidden"
            >
              Print
              <span className="sr-only"> the result for {item.name}</span>
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<IconTrash size={16} />}
            onClick={() => removeAndRefocus(item.id)}
            data-testid="remove-image"
          >
            <span className="max-sm:sr-only">Remove</span>
            <span className="sr-only"> {item.name}</span>
          </Button>
        </div>
      </div>
      <div className="-mt-1 flex flex-wrap items-center gap-2 empty:hidden">
        {done ? (
          <span className="inline-flex flex-wrap items-baseline gap-x-1 rounded-2xl bg-navy-50 px-2.5 py-0.5 text-xs font-semibold text-navy-900 ring-1 ring-navy-200 ring-inset">
            <span>Analyzed as {MODALITY_NOUN[r.kind]}</span>
            <span className="font-normal text-navy-700">({sourceText(item.resultSource, gate)})</span>
          </span>
        ) : null}
        {gate && !done ? (
          gate.suggested ? (
            <Badge tone="brand" title={gateSummary(gate)}>
              Detected: {modalityLabel(gate.suggested)} ({formatPercent(gate.top.p, [gate.minConfidence])})
            </Badge>
          ) : (
            <Badge tone="warning" icon={<IconAlertTriangle size={12} />} title={gateSummary(gate)}>
              Image type unclear
            </Badge>
          )
        ) : null}
        {!gate && busy ? <Badge tone="neutral">Checking image type</Badge> : null}
      </div>
      <ModalityControl item={item} busy={busy} />
    </header>
  )
}

function ModalityControl({ item, busy }: { item: AnalyzerItem; busy: boolean }) {
  const gate = item.gate
  const hintId = useId()
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-navy-50/70 p-3 sm:flex-row sm:items-center sm:justify-between print:hidden">
      <div className="min-w-0">
        <p className="text-sm font-medium text-navy-900">Image type</p>
        <p id={hintId} className="text-xs leading-5 text-navy-600">
          {gate
            ? `Image type check: ${gateSummary(gate)}.`
            : 'Auto uses the image type check. You can always choose the type yourself.'}
        </p>
      </div>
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
  return (
    <div className="space-y-2" data-testid="item-busy">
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
      <p className="inline-flex items-center gap-1.5 text-xs text-navy-600">
        <IconLock size={13} /> Running on this device. Nothing is uploaded.
      </p>
    </div>
  )
}

function NeedsModality({ item }: { item: AnalyzerItem }) {
  const gate = item.gate
  return (
    <div data-testid="needs-modality">
      <Callout tone="warning" title="This does not look like a retinal photo or OCT scan">
        <p>
          {gate?.top.label === 'other'
            ? `The image type check found that this is most likely not a fundus photo or OCT scan (other image, ${formatPercent(gate.top.p, [gate.minConfidence])}).`
            : `The image type check was not confident${gate ? ` (most likely: ${gate.top.label === 'oct' ? 'OCT scan' : 'fundus photo'}, ${formatPercent(gate.top.p, [gate.minConfidence])})` : ''}.`}{' '}
          OpthaAI only works with color photographs of the back of the eye (fundus photos) and OCT B-scans of the
          retina. Photos of the outside of the eye, faces or other images give meaningless results.
        </p>
        <p className="mt-2">If you are sure this is one of them, choose the type to continue. Otherwise remove the image.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => chooseAndKeepFocus(item.id, 'fundus')} data-testid="choose-fundus">
            Analyze as fundus photo
          </Button>
          <Button size="sm" variant="secondary" onClick={() => chooseAndKeepFocus(item.id, 'oct')} data-testid="choose-oct">
            Analyze as OCT scan
          </Button>
          <Button size="sm" variant="outline" leftIcon={<IconTrash size={16} />} onClick={() => removeAndRefocus(item.id)}>
            Remove image
          </Button>
        </div>
      </Callout>
    </div>
  )
}

function ErrorState({ item }: { item: AnalyzerItem }) {
  return (
    <Callout tone="danger" title="This image could not be analyzed">
      <p data-testid="item-error">{item.error}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {needsReload(item.error) ? (
          // The site was (or may have been) updated since this page was opened: the message asks to reload, so offer it (results are kept until then).
          <Button size="sm" variant="secondary" leftIcon={<IconRefresh size={16} />} onClick={() => window.location.reload()} data-testid="reload-page">
            Reload page
          </Button>
        ) : null}
        {item.retryable ? (
          <Button size="sm" variant="secondary" leftIcon={<IconRefresh size={16} />} onClick={() => retryAndKeepFocus(item.id)}>
            Try again
          </Button>
        ) : null}
        <Button size="sm" variant="outline" leftIcon={<IconTrash size={16} />} onClick={() => removeAndRefocus(item.id)}>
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
    const el = heatmapRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.bottom < 80 || rect.top > window.innerHeight - 120) {
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
    }
  }

  const userOverrodeUnsure = item.resultSource === 'user' && gate && !gate.suggested
  const userContradicts = item.resultSource === 'user' && gate?.suggested && gate.suggested !== result.kind
  const sampleUnsure = item.resultSource === 'sample' && gate && !gate.suggested
  const t = result.timing
  const gateMs = gate?.timing.totalMs ?? 0

  return (
    <div className="space-y-6" data-testid="model-result">
      {result.stub ? (
        <p className="print-exact inline-flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950 ring-1 ring-amber-200">
          <IconFlask size={16} className="mt-0.5 shrink-0 text-amber-800" />
          <span>
            <strong className="font-semibold">Demo models, predictions are random.</strong> The trained models are not
            installed yet, so these numbers are placeholders.
          </span>
        </p>
      ) : null}

      {userOverrodeUnsure ? (
        <Callout tone="warning" icon={<IconAlertTriangle />}>
          You chose to analyze this image as {MODALITY_PHRASE[result.kind]}, but the image type check was not confident
          that it is one. If it is not, these results are meaningless.
        </Callout>
      ) : null}
      {userContradicts && gate?.suggested ? (
        <Callout tone="warning" icon={<IconAlertTriangle />}>
          You chose {MODALITY_PHRASE[result.kind]}, but the image type check suggested {MODALITY_PHRASE[gate.suggested]} (
          {formatPercent(gate.top.p, [gate.minConfidence])}). Check that the image type is right.
        </Callout>
      ) : null}
      {sampleUnsure ? (
        <Callout tone="neutral" icon={<IconInfo />}>
          The image type check was unsure about this sample, so it was analyzed as {MODALITY_PHRASE[result.kind]}, the
          known type of the sample.
        </Callout>
      ) : null}

      <ResultSummary
        summary={summary}
        step={step}
        abnormalSpec={spec?.tasks.find((t) => t.key === summary.abnormal?.key)}
        kind={result.kind}
        overall={overall}
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-8 print:grid print:grid-cols-[16rem_minmax(0,1fr)] print:gap-5">
        <div ref={heatmapRef} className="lg:sticky lg:top-24 lg:self-start print:static">
          <HeatmapViewer
            result={result}
            tasks={camTasks}
            camKey={camKey}
            onCamKeyChange={setCamKey}
            view={view}
            onViewChange={setView}
            previewUrl={item.previewUrl}
            fileName={item.name}
          />
        </div>
        <div className="min-w-0 space-y-6">
          <ConditionList
            result={result}
            diseases={summary.diseases}
            spec={spec}
            heatmapKey={heatmapShownFor(camKey, view)}
            onShowHeatmap={showHeatmap}
            heatmapAvailable={!!result.cam}
          />
          {result.quality.warnings.length > 0 ? (
            <div data-testid="quality-warnings">
              <Callout tone="info" title="Image quality">
                <ul className="list-disc space-y-1 pl-5">
                  {result.quality.warnings.map((w) => (
                    <li key={w.code}>{w.message}</li>
                  ))}
                </ul>
                <p className="mt-1.5 text-xs">These are hints only; the analysis still ran.</p>
              </Callout>
            </div>
          ) : (
            <p className="text-sm text-navy-600">
              <span className="font-medium text-navy-800">Image quality:</span> no obvious problems detected (very dark,
              low contrast or blurry images reduce reliability).
            </p>
          )}
        </div>
      </div>

      <NextSteps step={step} />

      <p className="text-xs leading-5 text-navy-600" data-testid="timing">
        <IconLock size={14} className="mr-1.5 inline-block align-[-2px] text-brand-700" />
        <span>
          Processed on your device in {((t.totalMs + gateMs) / 1000).toFixed(1)} s (image type check{' '}
          {Math.round(gateMs)} ms, preprocessing {Math.round(t.preprocessMs)} ms, AI model {Math.round(t.inferenceMs)} ms
          {t.loadMs > 50 ? `, model loading ${(t.loadMs / 1000).toFixed(1)} s` : ''}). Your image was not uploaded.
        </span>
        <span className="text-navy-500">
          {' '}Model version {result.manifestVersion}
          {item.completedAt ? `, analyzed ${new Date(item.completedAt).toLocaleString()}` : ''}.
        </span>
      </p>
    </div>
  )
}
