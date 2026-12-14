/**
 * Top strip shown only while the manifest describes stub models
 * (`manifest.stub === true`), in the caution colors. Dismissible for the
 * current browser session.
 * Dismissing it removes the focused button, so focus moves to the main
 * content landmark (`#main`, tabIndex -1 in Layout) instead of falling back
 * to the document body.
 * By Dr. Saad Islam
 */
import { useRef, useState } from 'react'
import { useManifest } from '../../lib/manifest.ts'
import { Container } from './Container.tsx'

const KEY = 'opthaai.stubBannerDismissed'

/** Id of the main content landmark (Layout), where focus goes after dismissing. */
const MAIN_ID = 'main'

function isDismissed(version: string): boolean {
  try {
    return sessionStorage.getItem(KEY) === version
  } catch {
    return false
  }
}

export function StubBanner() {
  const { manifest } = useManifest()
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null)
  const regionRef = useRef<HTMLDivElement>(null)
  if (!manifest?.stub) return null
  if (dismissedVersion === manifest.version || isDismissed(manifest.version)) return null

  function dismiss() {
    if (!manifest) return
    try {
      sessionStorage.setItem(KEY, manifest.version)
    } catch {
      // Storage can be unavailable (private mode); hiding for this render is enough.
    }
    // Move focus before the button disappears, only when it is in the banner
    // (a pointer user's focus elsewhere is left alone), without scrolling.
    const active = document.activeElement
    if (active && regionRef.current?.contains(active)) {
      document.getElementById(MAIN_ID)?.focus({ preventScroll: true })
    }
    setDismissedVersion(manifest.version)
  }

  return (
    <div
      ref={regionRef}
      role="region"
      aria-label="Demo models notice"
      className="no-print border-b border-risk-possible bg-risk-possible-bg text-ink"
    >
      <Container className="flex items-start gap-3 py-2.5 font-sans text-[0.9375rem] leading-normal sm:items-center">
        <p className="flex-1">
          <strong className="font-bold">Demo models: predictions are random.</strong> The trained models are not
          installed yet, so results on this site are placeholders. Do not use them for any decision.
        </p>
        <button
          type="button"
          onClick={dismiss}
          className="-my-1 inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-ctl text-[1.25rem] leading-none text-ink hover:bg-paper"
          aria-label="Dismiss demo models notice for this session"
        >
          <span aria-hidden="true">×</span>
        </button>
      </Container>
    </div>
  )
}
