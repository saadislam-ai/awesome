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
 * When the reader last used the wheel, touch, a key or the pointer
 * (`performance.now()`), seen in the capture phase so a handler that stops
 * the event cannot hide it. `scrollWhenReady({ since })` uses it to leave
 * the page alone when the reader acted after the click that asked for the
 * scroll, before the scroll could start (a sample still downloading, the
 * short wait for the layout).
 */
let lastReaderInputAt = -Infinity

/**
 * A modifier or lock key pressed on its own (a screen reader user may press
 * Ctrl to stop speech, or Insert as the NVDA or JAWS key): no scroll, no
 * focus move.
 */
const MODIFIER_KEYS = new Set([
  'Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'OS', 'Super', 'Hyper',
  'Fn', 'FnLock', 'NumLock', 'ScrollLock', 'Symbol', 'SymbolLock', 'Insert',
])
const isReaderInput = (e: Event) => !(e.type === 'keydown' && MODIFIER_KEYS.has((e as KeyboardEvent).key))

if (typeof window !== 'undefined') {
  for (const ev of USER_SCROLL_EVENTS) {
    window.addEventListener(ev, (e) => isReaderInput(e) && (lastReaderInputAt = performance.now()), { passive: true, capture: true })
  }
}

/** True when the reader used the wheel, touch, a key or the pointer after `t` (a `performance.now()` time). */
export function readerActedSince(t: number): boolean {
  return lastReaderInputAt > t
}

/**
 * Scrolls the element returned by `find` to the top of the viewport as soon
 * as it exists, then keeps it there for `holdMs` while content above it is
 * still loading (images, manifest data), and after that for as long as
 * `holdWhile` returns true (at most `maxHoldMs` in all), unless the reader
 * scrolls first: during the hold, or after `since` (a `performance.now()`
 * time, such as when the reader clicked) if that is given. Returns a
 * function that cancels it.
 */
export function scrollWhenReady(
  find: () => HTMLElement | null,
  {
    holdMs = 2500,
    holdWhile,
    maxHoldMs = 20_000,
    intervalMs = 100,
    since,
    onFound,
  }: {
    holdMs?: number
    /** Keeps holding after `holdMs` while this returns true (the page above the element is still changing). */
    holdWhile?: () => boolean
    maxHoldMs?: number
    intervalMs?: number
    /** Do nothing if the reader used the wheel, touch, a key or the pointer after this time (`performance.now()`). */
    since?: number
    /** Called once, when the element is first found (before it is scrolled to). */
    onFound?: (el: HTMLElement) => void
  } = {},
): () => void {
  let cancelled = false
  let timer = 0
  let lastY: number | null = null
  let lastHeight = 0
  let found = false
  const start = performance.now()

  const stop = () => {
    cancelled = true
    window.clearTimeout(timer)
    for (const ev of USER_SCROLL_EVENTS) window.removeEventListener(ev, onInput)
  }
  const onInput = (e: Event) => isReaderInput(e) && stop()
  for (const ev of USER_SCROLL_EVENTS) window.addEventListener(ev, onInput, { passive: true })

  const tick = () => {
    if (cancelled) return
    if (since !== undefined && readerActedSince(since)) return stop()
    const el = find()
    if (el) {
      // The page moved since our last scroll while its height stayed the same:
      // the reader (or the browser's own fragment scroll) moved it, so leave
      // it. A move while the height changed is Chromium's scroll anchoring
      // making up for content that changed size: keep holding.
      const height = document.documentElement.scrollHeight
      if (lastY !== null && Math.abs(window.scrollY - lastY) > 4 && height === lastHeight) return stop()
      if (!found) {
        found = true
        onFound?.(el)
      }
      el.scrollIntoView({ behavior: 'instant', block: 'start' })
      lastY = window.scrollY
      lastHeight = height
    }
    const held = performance.now() - start
    if (held < holdMs || (held < maxHoldMs && holdWhile?.())) timer = window.setTimeout(tick, intervalMs)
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
