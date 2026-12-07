/**
 * Scrolling helpers for content that renders after navigation (lazy route
 * chunks, manifest-driven sections, new result cards).
 *
 * The sticky header is accounted for by `scroll-padding-top` on <html>
 * (src/index.css), so `scrollIntoView({ block: 'start' })` lands below it.
 *
 * By Dr. Saad Islam
 */

const USER_SCROLL_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const

/**
 * Scrolls the element returned by `find` to the top of the viewport as soon
 * as it exists, then keeps it there for `holdMs` while content above it is
 * still loading (images, manifest data), unless the reader scrolls first.
 * Returns a function that cancels it.
 */
export function scrollWhenReady(
  find: () => HTMLElement | null,
  { holdMs = 2500, intervalMs = 100 }: { holdMs?: number; intervalMs?: number } = {},
): () => void {
  let cancelled = false
  let timer = 0
  let lastY: number | null = null
  const start = performance.now()

  const stop = () => {
    cancelled = true
    window.clearTimeout(timer)
    for (const ev of USER_SCROLL_EVENTS) window.removeEventListener(ev, stop)
  }
  for (const ev of USER_SCROLL_EVENTS) window.addEventListener(ev, stop, { passive: true })

  const tick = () => {
    if (cancelled) return
    const el = find()
    if (el) {
      // The reader (or the browser's own fragment scroll) moved the page since our last scroll: leave it.
      if (lastY !== null && Math.abs(window.scrollY - lastY) > 4) return stop()
      el.scrollIntoView({ behavior: 'instant', block: 'start' })
      lastY = window.scrollY
    }
    if (performance.now() - start < holdMs) timer = window.setTimeout(tick, intervalMs)
    else stop()
  }
  // Two frames: let React commit and the browser lay the page out first.
  requestAnimationFrame(() => requestAnimationFrame(tick))
  return stop
}
