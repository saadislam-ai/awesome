/**
 * Shown instead of the drop zone when this browser cannot run the on-device
 * AI (no WebAssembly with SIMD, no Web Workers or no image decoding), so
 * nobody adds an image only to get an error that "Try again" cannot fix.
 * By Dr. Saad Islam
 */
import { Callout } from '../../components/ui/Callout.tsx'
import { cn } from '../../lib/cn.ts'
import type { BrowserSupport, MissingFeature } from '../../lib/support.ts'

const FEATURE_TEXT: Record<MissingFeature, string> = {
  webassembly: 'WebAssembly is turned off or not available',
  'wasm-simd': 'WebAssembly SIMD is not available',
  worker: 'background workers (Web Workers) are not available',
  'image-decoding': 'images cannot be decoded in the page (createImageBitmap)',
}

export function UnsupportedBrowser({ support, className }: { support: BrowserSupport; className?: string }) {
  return (
    <div className={cn(className)} data-testid="unsupported-browser">
      <Callout tone="warning" title="This browser cannot run the on-device AI">
        <p>
          OpthaAI analyzes images inside your browser, and this browser is missing something it needs (
          {support.missing.map((m) => FEATURE_TEXT[m]).join('; ')}).
        </p>
        <p className="mt-2">
          Please open this page in a current version of Chrome, Edge, Firefox or Safari. On iPhone and iPad, Lockdown
          Mode turns WebAssembly off; work or school devices can also block it.
        </p>
      </Callout>
    </div>
  )
}
