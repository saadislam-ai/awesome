/**
 * Results toolbar: progress count, "Print / Save as PDF", "Download results
 * (JSON)" and "Clear all".
 * By Dr. Saad Islam
 */
import { Button } from '../../components/ui/Button.tsx'
import { IconPrinter, IconTrash } from '../../components/ui/icons.tsx'
import type { Manifest } from '../../lib/manifest.ts'
import { IconDownload } from './icons.tsx'
import type { AnalyzerItem } from './model.ts'
import { buildReport, downloadJson, reportFileName } from './report.ts'
import { analyzerStore } from './store.ts'

export interface ReportToolbarProps {
  items: AnalyzerItem[]
  manifest: Manifest | null
  headingId: string
  onPrint: () => void
}

export function ReportToolbar({ items, manifest, headingId, onPrint }: ReportToolbarProps) {
  const done = items.filter((i) => i.status === 'done').length
  const waiting = items.filter((i) => i.status === 'needs-modality').length
  const failed = items.filter((i) => i.status === 'error').length
  const running = items.length - done - waiting - failed
  const parts: string[] = [`${done} of ${items.length} analyzed`]
  if (running > 0) parts.push(`${running} in progress`)
  if (waiting > 0) parts.push(`${waiting} waiting for you`)
  if (failed > 0) parts.push(`${failed} failed`)

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between print:hidden">
      <div>
        <h2 id={headingId} className="text-2xl font-bold tracking-tight">
          Results
        </h2>
        <p className="mt-0.5 text-sm text-navy-600" data-testid="results-count">
          {parts.join(', ')}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          leftIcon={<IconPrinter size={16} />}
          onClick={onPrint}
          disabled={done === 0}
          data-testid="print-report"
        >
          Print / Save as PDF
        </Button>
        <Button
          variant="outline"
          size="sm"
          leftIcon={<IconDownload size={16} />}
          disabled={done === 0}
          data-testid="download-json"
          onClick={() => {
            const now = new Date()
            downloadJson(buildReport(items, manifest, now), reportFileName(now))
          }}
        >
          Download results (JSON)
        </Button>
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<IconTrash size={16} />}
          onClick={() => {
            analyzerStore.clear()
            requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="choose-files"]')?.focus())
          }}
          data-testid="clear-all"
        >
          Clear all
        </Button>
      </div>
    </div>
  )
}
