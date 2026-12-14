/**
 * Router: every route of the site, rendered inside the shared Layout.
 *
 * Code splitting: Home (the landing page with the upload box) is in the main
 * bundle so it renders without waiting for another request. Every other page
 * is its own chunk, loaded on first visit (React.lazy, see lib/lazyPage.ts):
 * content pages do not download the analyzer UI, and the analyzer does not
 * download the conditions guide. The Layout (skip link, header, stub banner,
 * footer with "By Dr. Saad Islam") renders outside the lazy boundary
 * (PageOutlet), so it stays visible while a page chunk loads.
 *
 * Chunks are preloaded on intent (pointer over, touch or keyboard focus on a
 * link to the page), and the analyzer chunk also when Home is idle, since
 * images dropped on Home open the analyzer.
 *
 * /index.html redirects to / (some hosts and bookmarks use it).
 *
 * Routes are case sensitive, like the host: the web server (public/.htaccess)
 * serves /analyze from analyze.html and answers /Analyze with 404.html
 * (status 404), where the app then shows the Page not found page too, not the
 * Analyze page.
 *
 * By Dr. Saad Islam
 */
import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Layout } from './components/layout/Layout.tsx'
import { PageOutlet } from './components/layout/PageOutlet.tsx'
import { analyzerStore } from './features/analyzer/store.ts'
import { lazyPage } from './lib/lazyPage.ts'
import { ManifestProvider } from './lib/manifest.ts'
import Home from './pages/Home.tsx'

/** Route table (also used by tests and the sitemap). */
export const ROUTES = [
  '/',
  '/analyze',
  '/how-it-works',
  '/models',
  '/conditions',
  '/privacy',
  '/disclaimer',
  '/about',
] as const

/** Reloading the page to recover a failed chunk would clear analyzer results kept in memory. */
const hasNoResults = () => analyzerStore.getSnapshot().items.length === 0
const lazyOptions = { canReload: hasNoResults }

const Analyze = lazyPage(() => import('./pages/Analyze.tsx'), lazyOptions)
const HowItWorks = lazyPage(() => import('./pages/HowItWorks.tsx'), lazyOptions)
const Models = lazyPage(() => import('./pages/Models.tsx'), lazyOptions)
const Conditions = lazyPage(() => import('./pages/Conditions.tsx'), lazyOptions)
const Privacy = lazyPage(() => import('./pages/Privacy.tsx'), lazyOptions)
const Disclaimer = lazyPage(() => import('./pages/Disclaimer.tsx'), lazyOptions)
const About = lazyPage(() => import('./pages/About.tsx'), lazyOptions)
const NotFound = lazyPage(() => import('./pages/NotFound.tsx'), lazyOptions)

/** Lazy pages by path, for preloading on intent. */
const PRELOAD: Record<string, { preload: () => Promise<void> }> = {
  '/analyze': Analyze,
  '/how-it-works': HowItWorks,
  '/models': Models,
  '/conditions': Conditions,
  '/privacy': Privacy,
  '/disclaimer': Disclaimer,
  '/about': About,
}

/** Path of a same-origin link target, or null. */
function linkPath(target: EventTarget | null): string | null {
  const a = target instanceof Element ? target.closest('a[href]') : null
  if (!(a instanceof HTMLAnchorElement) || a.origin !== window.location.origin) return null
  return a.pathname.replace(/\/+$/, '') || '/'
}

/** Starts loading a page chunk when the reader shows intent to open it. */
function usePreloadOnIntent(): void {
  useEffect(() => {
    const onIntent = (e: Event) => {
      const path = linkPath(e.target)
      if (path) void PRELOAD[path]?.preload()
    }
    const events = ['pointerover', 'touchstart', 'focusin'] as const
    for (const ev of events) document.addEventListener(ev, onIntent, { passive: true })
    return () => {
      for (const ev of events) document.removeEventListener(ev, onIntent)
    }
  }, [])
}

/** On Home, fetch the analyzer chunk once the page is idle (dropped images open the analyzer). */
function usePreloadAnalyzerFromHome(): void {
  const { pathname } = useLocation()
  useEffect(() => {
    if (pathname !== '/') return
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(() => void Analyze.preload(), { timeout: 4000 })
      return () => w.cancelIdleCallback?.(id)
    }
    const t = window.setTimeout(() => void Analyze.preload(), 2500)
    return () => window.clearTimeout(t)
  }, [pathname])
}

/** /index.html shows the home page (keeps the query string and fragment). */
function IndexHtmlRedirect() {
  const { search, hash } = useLocation()
  return <Navigate to={{ pathname: '/', search, hash }} replace />
}

function reloadNote(): string | null {
  return hasNoResults()
    ? null
    : 'Reloading clears the images and results on the Analyze page. Download or print your results first if you need them.'
}

function AppRoutes() {
  usePreloadOnIntent()
  usePreloadAnalyzerFromHome()
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route element={<PageOutlet reloadNote={reloadNote} />}>
          <Route index element={<Home />} />
          <Route path="index.html" caseSensitive element={<IndexHtmlRedirect />} />
          <Route path="analyze" caseSensitive element={<Analyze />} />
          <Route path="how-it-works" caseSensitive element={<HowItWorks />} />
          <Route path="models" caseSensitive element={<Models />} />
          <Route path="conditions" caseSensitive element={<Conditions />} />
          <Route path="privacy" caseSensitive element={<Privacy />} />
          <Route path="disclaimer" caseSensitive element={<Disclaimer />} />
          <Route path="about" caseSensitive element={<About />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <ManifestProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </ManifestProvider>
  )
}
