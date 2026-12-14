/**
 * Results toolbar: the "Results" heading, the progress count and text
 * buttons on one wrapping line, separated by middle dots: "Add images"
 * (opens the file picker, when the page passes `onAddImages`), "Print or
 * save as PDF", "Download results (JSON)" and "Clear all". Not printed.
 * By Dr. Saad Islam
 */
import { Fragment } from 'react'
import { Button } from '../../components/ui/Button.tsx'
import type { Manifest } from '../../lib/manifest.ts'
import type { AnalyzerItem } from './model.ts'
import { buildReport, downloadJson, reportFileName } from './report.ts'
import { analyzerStore } from './store.ts'

export interface ReportToolbarProps {
  items: AnalyzerItem[]
  manifest: Manifest | null
  headingId: string
  onPrint: () => void
  /** Opens the file picker of the page's drop zone (which sits under the results). */
  onAddImages?: () => void
}

export function ReportToolbar({ items, manifest, headingId, onPrint, onAddImages }: ReportToolbarProps) {
  const done = items.filter((i) => i.status === 'done').length
  const waiting = items.filter((i) => i.status === 'needs-modality').length
  const failed = items.filter((i) => i.status === 'error').length
  const running = items.length - done - waiting - failed
  const parts: string[] = [`${done} of ${items.length} analyzed`]
  if (running > 0) parts.push(`${running} in progress`)
  if (waiting > 0) parts.push(`${waiting} waiting for you`)
  if (failed > 0) parts.push(`${failed} failed`)

  const actions = [
    onAddImages ? (
      <Button key="add" variant="ghost" size="sm" onClick={onAddImages}>
        Add images
      </Button>
    ) : null,
    <Button key="print" variant="ghost" size="sm" onClick={onPrint} disabled={done === 0} data-testid="print-report">
      Print or save as PDF
    </Button>,
    <Button
      key="json"
      variant="ghost"
      size="sm"
      disabled={done === 0}
      data-testid="download-json"
      onClick={() => {
        const now = new Date()
        downloadJson(buildReport(items, manifest, now), reportFileName(now))
      }}
    >
      Download results (JSON)
    </Button>,
    <Button
      key="clear"
      variant="ghost"
      size="sm"
      onClick={() => {
        analyzerStore.clear()
        requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="choose-files"]')?.focus())
      }}
      data-testid="clear-all"
    >
      Clear all
    </Button>,
  ]

  return (
    <div className="print:hidden">
      <h2 id={headingId} className="type-h2">
        Results
      </h2>
      <p className="mt-1 font-sans text-[0.9375rem] leading-normal text-ink-2" data-testid="results-count">
        {parts.join(', ')}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-x-2">
        {actions.filter((a) => a !== null).map((action, i) => (
          <Fragment key={action.key}>
            {i > 0 ? (
              <span aria-hidden="true" className="font-sans text-ink-3">
                ·
              </span>
            ) : null}
            {action}
          </Fragment>
        ))}
      </div>
    </div>
  )
}
