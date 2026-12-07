/**
 * Model download progress: shown while the AI engine (the WebAssembly
 * runtime) and the AI models are downloading or being prepared (first
 * analysis only; later runs reuse the cached files). "Cancel download" stops
 * it (tens of megabytes, which can take minutes on a slow connection); the
 * images then offer Try again.
 * By Dr. Saad Islam
 */
import { Button } from '../../components/ui/Button.tsx'
import { Card } from '../../components/ui/Card.tsx'
import { IconCpu } from '../../components/ui/icons.tsx'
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

  const downloading = active.filter((d) => d.stage === 'download')
  const loaded = downloading.reduce((s, d) => s + d.loaded, 0)
  const total = downloading.reduce((s, d) => s + d.total, 0)
  const all = manifest ? totalDownloadBytes(manifest) : 0

  return (
    <Card padding="sm" className="animate-fade-in border-brand-100 sm:p-5" data-testid="model-download">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
          <IconCpu size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">Downloading the AI models (first time only)</h2>
          <p className="mt-0.5 text-sm text-navy-700">
            OpthaAI runs entirely in your browser, so it needs the AI engine and models on this device
            {all > 0 ? ` (about ${formatBytes(all)} for the engine and all three models)` : ''}. They are downloaded
            once and then reused from your browser cache. Only these files are downloaded: your images are never
            uploaded.
          </p>
          <div className="mt-3 space-y-3">
            {downloading.length > 0 ? (
              <ProgressBar
                label="Downloading AI models"
                value={total > 0 ? loaded / total : undefined}
                detail={mbPair(loaded, total)}
              />
            ) : null}
            <ul className="space-y-1 text-sm text-navy-700">
              {entries.map((d) => (
                <li key={d.model} className="flex items-center justify-between gap-3">
                  <span>{MODEL_LABEL[d.model]}</span>
                  <span className="inline-flex items-center gap-1.5 tabular-nums text-navy-600">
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
              <Button
                size="sm"
                variant="outline"
                onClick={() => analyzerStore.cancelDownloads()}
                data-testid="cancel-download"
              >
                Cancel download
              </Button>
              <p className="text-xs leading-5 text-navy-600">You can start it again later with Try again.</p>
            </div>
          </div>
        </div>
      </div>
    </Card>
  )
}
