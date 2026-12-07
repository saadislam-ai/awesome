/**
 * Route code splitting helpers (src/lib/lazyPage.ts) and the route table in
 * src/App.tsx: lazy pages, Home in the main bundle, /index.html handled.
 *
 * By Dr. Saad Islam
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { lazyPage, RELOAD_WINDOW_MS, shouldReloadForChunkError } from '../src/lib/lazyPage.ts'

describe('shouldReloadForChunkError', () => {
  const now = 1_000_000
  it('reloads once when online and nothing would be lost', () => {
    expect(shouldReloadForChunkError({ online: true, canReload: true, lastReloadAt: null, now })).toBe(true)
    expect(shouldReloadForChunkError({ online: true, canReload: true, lastReloadAt: now - RELOAD_WINDOW_MS, now })).toBe(true)
  })
  it('does not loop, does not reload offline and never drops analyzer results', () => {
    expect(shouldReloadForChunkError({ online: true, canReload: true, lastReloadAt: now - 1000, now })).toBe(false)
    expect(shouldReloadForChunkError({ online: false, canReload: true, lastReloadAt: null, now })).toBe(false)
    expect(shouldReloadForChunkError({ online: true, canReload: false, lastReloadAt: null, now })).toBe(false)
  })
})

describe('lazyPage', () => {
  it('preloads once and shares the download with rendering', async () => {
    const load = vi.fn(async () => ({ default: () => null }))
    const Page = lazyPage(load)
    await Page.preload()
    await Page.preload()
    expect(load).toHaveBeenCalledTimes(1)
  })
  it('ignores preload errors and tries again next time', async () => {
    const load = vi
      .fn<() => Promise<{ default: () => null }>>()
      .mockRejectedValueOnce(new Error('Failed to fetch dynamically imported module'))
      .mockResolvedValueOnce({ default: () => null })
    const Page = lazyPage(load)
    await expect(Page.preload()).resolves.toBeUndefined()
    await Page.preload()
    expect(load).toHaveBeenCalledTimes(2)
  })
})

describe('route table', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  it('keeps Home in the main bundle and loads the other pages lazily', () => {
    expect(app).toMatch(/^import Home from '\.\/pages\/Home\.tsx'/m)
    for (const page of ['Analyze', 'HowItWorks', 'Models', 'Conditions', 'Privacy', 'Disclaimer', 'About', 'NotFound']) {
      expect(app, page).toMatch(new RegExp(`const ${page} = lazyPage\\(\\(\\) => import\\('\\./pages/${page}\\.tsx'\\)`))
      expect(app, page).not.toMatch(new RegExp(`^import ${page} from`, 'm'))
    }
  })
  it('renders the Layout (with the byline footer) outside the lazy boundary', () => {
    const layout = app.indexOf('<Route element={<Layout />}>')
    const boundary = app.indexOf('<Route element={<PageOutlet')
    expect(layout).toBeGreaterThan(0)
    expect(boundary).toBeGreaterThan(layout)
    const footer = readFileSync(new URL('../src/components/layout/Footer.tsx', import.meta.url), 'utf8')
    expect(footer).toMatch(/Dr\. Saad Islam/)
  })
  it('sends /index.html to the home page instead of "Page not found"', () => {
    expect(app).toMatch(/<Route path="index\.html" (caseSensitive )?element={<IndexHtmlRedirect \/>} \/>/)
  })
})
