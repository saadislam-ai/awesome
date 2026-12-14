/**
 * scrollWhenReady (src/lib/scroll.ts): the `since` rule (a reader who used
 * the wheel, touch, a key or the pointer after the click that asked for the
 * scroll keeps their place; input before it does not count), the hold that
 * stops at the reader's first input, and lone modifier keys, which are not
 * reader input.
 *
 * Runs in Node with a minimal window (an EventTarget), document and
 * requestAnimationFrame, set up before the module is imported (it starts
 * listening for reader input when it loads).
 *
 * By Dr. Saad Islam
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

type ScrollModule = typeof import('../src/lib/scroll.ts')

const g = globalThis as Record<string, unknown>
const saved = { window: g.window, document: g.document, requestAnimationFrame: g.requestAnimationFrame }
let mod: ScrollModule
let win: EventTarget & { scrollY: number }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function target() {
  const scrolls: number[] = []
  const el = { scrollIntoView: () => scrolls.push(performance.now()) } as unknown as HTMLElement
  return { el, scrolls }
}

beforeAll(async () => {
  win = Object.assign(new EventTarget(), {
    scrollY: 0,
    setTimeout: (cb: () => void, ms?: number) => setTimeout(cb, ms),
    clearTimeout: (id: number) => clearTimeout(id),
  })
  g.window = win
  g.document = { documentElement: { scrollHeight: 2000 } }
  g.requestAnimationFrame = (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 0)
  vi.resetModules()
  mod = await import('../src/lib/scroll.ts')
})

afterAll(() => {
  Object.assign(g, saved)
})

describe('scrollWhenReady since', () => {
  it('scrolls when the reader did nothing after the click', async () => {
    const since = performance.now()
    await sleep(2)
    const { el, scrolls } = target()
    const stop = mod.scrollWhenReady(() => el, { holdMs: 30, intervalMs: 5, since })
    await sleep(60)
    stop()
    expect(scrolls.length).toBeGreaterThan(0)
  })

  it('does not count input made before the click', async () => {
    win.dispatchEvent(new Event('wheel'))
    await sleep(2)
    const since = performance.now()
    expect(mod.readerActedSince(since)).toBe(false)
    const { el, scrolls } = target()
    const stop = mod.scrollWhenReady(() => el, { holdMs: 30, intervalMs: 5, since })
    await sleep(60)
    stop()
    expect(scrolls.length).toBeGreaterThan(0)
  })

  it('leaves the page alone when the reader scrolled after the click, before the scroll started', async () => {
    for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
      const since = performance.now()
      await sleep(2)
      win.dispatchEvent(new Event(type))
      expect(mod.readerActedSince(since)).toBe(true)
      const { el, scrolls } = target()
      const stop = mod.scrollWhenReady(() => el, { holdMs: 30, intervalMs: 5, since })
      await sleep(60)
      stop()
      expect(scrolls, type).toHaveLength(0)
    }
  })

  it('without since, earlier input does not stop it (the #fragment holds in Layout.tsx)', async () => {
    win.dispatchEvent(new Event('wheel'))
    await sleep(2)
    const { el, scrolls } = target()
    const stop = mod.scrollWhenReady(() => el, { holdMs: 30, intervalMs: 5 })
    await sleep(60)
    stop()
    expect(scrolls.length).toBeGreaterThan(0)
  })

  it('stops at the first reader input during the hold', async () => {
    for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
      const { el, scrolls } = target()
      const stop = mod.scrollWhenReady(() => el, { holdMs: 200, intervalMs: 5 })
      await sleep(30)
      const before = scrolls.length
      win.dispatchEvent(type === 'keydown' ? Object.assign(new Event(type), { key: 'PageDown' }) : new Event(type))
      await sleep(60)
      stop()
      expect(before, type).toBeGreaterThan(0)
      expect(scrolls.length, type).toBe(before)
    }
  })

  it('a modifier key pressed on its own is not reader input', async () => {
    for (const key of ['Shift', 'Control', 'Alt', 'Meta', 'Insert', 'NumLock']) {
      const since = performance.now()
      await sleep(2)
      win.dispatchEvent(Object.assign(new Event('keydown'), { key }))
      expect(mod.readerActedSince(since), key).toBe(false)
      const { el, scrolls } = target()
      const stop = mod.scrollWhenReady(() => el, { holdMs: 60, intervalMs: 5, since })
      await sleep(20)
      const before = scrolls.length
      win.dispatchEvent(Object.assign(new Event('keydown'), { key }))
      await sleep(30)
      stop()
      expect(before, key).toBeGreaterThan(0)
      expect(scrolls.length, key).toBeGreaterThan(before)
    }
  })
})
