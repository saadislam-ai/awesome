/**
 * Model download progress: shown while the AI engine (the WebAssembly
 * runtime) and the AI models are downloading or being prepared (first
 * analysis only; later runs reuse the cached files). "Cancel download" stops
 * it (tens of megabytes, which can take minutes on a slow connection); the
 * images then offer Try again.
 * By Dr. Saad Islam
 */
import { useLayoutEffect, useRef } from 'react'
import { Button } from '../../components/ui/Button.tsx'
import { ProgressBar } from '../../components/ui/ProgressBar.tsx'
import { Spinner } from '../../components/ui/Spinner.tsx'
import type { DownloadKind } from '../../lib/inference-protocol.ts'
import { formatBytes, totalDownloadBytes, type Manifest } from '../../lib/manifest.ts'
import { MODEL_LABEL, type DownloadState } from './model.ts'
import { analyzerStore, useAnalyzer } from './store.ts'

const ORDER: DownloadKind[] = ['runtime', 'gate', 'fundus', 'oct']

function mbPair(loaded: number, total: number): string {
  const f = (b: number) => (b / (1024 * 1024)).toFixed(1)
  return total > 0 ? `${f(Math.min(loaded, total))} of ${f(total)} MB` : `${f(loaded)} MB`
}

export function ModelDownloadPanel({ manifest }: { manifest: Manifest | null }) {
  const downloads = useAnalyzer((s) => s.downloads)
  const entries = ORDER.map((k) => downloads[k]).filter((d): d is DownloadState => !!d)
  const active = entries.filter((d) => d.stage !== 'ready')
  if (active.length === 0) return null

  return <Panel manifest={manifest} entries={entries} active={active} />
}

function Panel({ manifest, entries, active }: { manifest: Manifest | null; entries: DownloadState[]; active: DownloadState[] }) {
  const ref = useRef<HTMLDivElement>(null)
  // The panel goes away when the models are ready. A keyboard reader on its
  // "Cancel download" button would be left on nothing (the next Tab starts
  // over at the top of the page): focus moves on to the image being
  // analyzed, else the first result, as the next thing on the page. Without
  // scrolling: the results move up into the panel's place, where the reader
  // was looking.
  useLayoutEffect(() => {
    const panel = ref.current
    return () => {
      if (!panel?.contains(document.activeElement)) return
      const next =
        document.querySelector<HTMLElement>('[data-testid="image-card"][aria-busy="true"]') ??
        document.querySelector<HTMLElement>('[data-testid="image-card"]') ??
        document.getElementById('main')
      next?.focus({ preventScroll: true })
    }
  }, [])

  const downloading = active.filter((d) => d.stage === 'download')
  const loaded = downloading.reduce((s, d) => s + d.loaded, 0)
  const total = downloading.reduce((s, d) => s + d.total, 0)
  const all = manifest ? totalDownloadBytes(manifest) : 0

  return (
    <div ref={ref} className="border-[1.5px] border-rule-strong p-4 sm:p-5" data-testid="model-download">
      <h2 className="font-sans text-base leading-snug font-bold">
        Downloading the AI models (first time only)
      </h2>
      <p className="mt-1 max-w-[40rem] font-serif text-[0.9375rem] leading-normal text-ink-2">
        OpthaAI runs entirely in your browser, so it needs the AI engine and models on this device
        {all > 0 ? ` (about ${formatBytes(all)} for the engine and all three models)` : ''}. They are downloaded once and
        then reused from your browser cache. Only these files are downloaded: your images are never uploaded.
      </p>
      <div className="mt-3 max-w-[40rem] space-y-3">
        {downloading.length > 0 ? (
          <ProgressBar label="Downloading AI models" value={total > 0 ? loaded / total : undefined} detail={mbPair(loaded, total)} />
        ) : null}
        <ul className="font-sans text-[0.875rem] leading-normal text-ink-2">
          {entries.map((d) => (
            <li key={d.model} className="flex items-center justify-between gap-3 border-t border-rule py-1">
              <span>{MODEL_LABEL[d.model]}</span>
              <span className="inline-flex items-center gap-1.5 text-ink-3 tabular-nums">
                {d.stage === 'download' ? mbPair(d.loaded, d.total) : null}
                {d.stage === 'compile' ? (
                  <>
                    <Spinner size={14} label="" /> Preparing
                  </>
                ) : null}
                {d.stage === 'ready' ? 'Ready' : null}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button size="sm" variant="outline" onClick={() => analyzerStore.cancelDownloads()} data-testid="cancel-download">
            Cancel download
          </Button>
          <p className="font-sans text-[0.8125rem] leading-normal text-ink-3">You can start it again later with Try again.</p>
        </div>
      </div>
    </div>
  )
}
