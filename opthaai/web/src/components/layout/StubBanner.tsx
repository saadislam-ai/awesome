/**
 * Top banner shown only while the manifest describes stub models
 * (`manifest.stub === true`). Dismissible for the current browser session.
 * By Dr. Saad Islam
 */
import { useState } from 'react'
import { useManifest } from '../../lib/manifest.ts'
import { IconFlask, IconX } from '../ui/icons.tsx'
import { Container } from './Container.tsx'

const KEY = 'opthaai.stubBannerDismissed'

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
  if (!manifest?.stub) return null
  if (dismissedVersion === manifest.version || isDismissed(manifest.version)) return null

  function dismiss() {
    if (!manifest) return
    try {
      sessionStorage.setItem(KEY, manifest.version)
    } catch {
      // Storage can be unavailable (private mode); hiding for this render is enough.
    }
    setDismissedVersion(manifest.version)
  }

  return (
    <div role="region" aria-label="Demo models notice" className="no-print border-b border-amber-300 bg-amber-50 text-amber-950">
      <Container size="xl" className="flex items-start gap-3 py-2.5 text-sm sm:items-center">
        <IconFlask size={18} className="mt-0.5 shrink-0 text-amber-800 sm:mt-0" />
        <p className="flex-1">
          <strong className="font-semibold">Demo models: predictions are random.</strong> The trained models are not
          installed yet, so results on this site are placeholders. Do not use them for any decision.
        </p>
        <button
          type="button"
          onClick={dismiss}
          className="-my-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-amber-900 hover:bg-amber-100"
          aria-label="Dismiss demo models notice for this session"
        >
          <IconX size={18} />
        </button>
      </Container>
    </div>
  )
}
