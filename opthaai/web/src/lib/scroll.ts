/**
 * Scrolling helpers for content that renders after navigation (lazy route
 * chunks, manifest-driven sections, new result cards).
 *
 * `scroll-padding-top` on <html> (src/index.css) keeps a small gap above
 * the target, so `scrollIntoView({ block: 'start' })` does not land flush
 * with the top edge.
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
  {
    holdMs = 2500,
    intervalMs = 100,
    onFound,
  }: {
    holdMs?: number
    intervalMs?: number
    /** Called once, when the element is first found (before it is scrolled to). */
    onFound?: (el: HTMLElement) => void
  } = {},
): () => void {
  let cancelled = false
  let timer = 0
  let lastY: number | null = null
  let found = false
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
      if (!found) {
        found = true
        onFound?.(el)
      }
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

/** Elements that take keyboard focus without a tabindex. */
const FOCUSABLE = 'a[href], area[href], button, input, select, textarea, summary, iframe, [contenteditable=""], [contenteditable="true"]'

/**
 * Moves keyboard focus to the target of an in-page link (#fragment) without
 * scrolling, so the next Tab continues from there instead of from the top of
 * the page. A target that cannot take focus gets `tabindex="-1"` (focusable
 * from script only, not added to the Tab order) and `data-focus-target`,
 * which hides the focus ring of such a non-interactive target (index.css).
 */
export function focusFragmentTarget(el: HTMLElement): void {
  if (!el.matches(FOCUSABLE) && !el.hasAttribute('tabindex')) {
    el.setAttribute('tabindex', '-1')
    el.setAttribute('data-focus-target', '')
  }
  el.focus({ preventScroll: true })
}
