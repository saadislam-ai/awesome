/**
 * App shell: skip link, stub banner, header, page outlet and footer, plus a
 * print-only running footer ("By Dr. Saad Islam", opthaai.com and
 * "Educational screening aid, not a diagnosis") that the browser repeats at
 * the bottom of every printed page (position: fixed in print; the shell
 * reserves room for it on every page, see .print-page in index.css).
 * Scrolls to the top and moves focus to the main region on navigation. An
 * in-site link with a #fragment scrolls to its target once it has rendered
 * (on a fresh load the browser's own fragment scroll runs before React
 * renders it) and moves focus there, so keyboard users continue from the
 * target and not from the top of the page.
 *
 * Printing starts from the top of the page: Chromium places the fixed
 * running footer at the scroll offset the page had when printing started,
 * so from a scrolled page it fell off every printed page (and with it the
 * byline). The page scrolls to the top on `beforeprint` and back on
 * `afterprint`, with behavior 'instant' so a smooth scroll setting (from a
 * user style sheet, for example) cannot leave the page unmoved when it is
 * laid out for print.
 * By Dr. Saad Islam
 */
import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { focusFragmentTarget, scrollWhenReady } from '../../lib/scroll.ts'
import { RouteMeta } from '../seo/RouteMeta.tsx'
import { Footer } from './Footer.tsx'
import { Header } from './Header.tsx'
import { StubBanner } from './StubBanner.tsx'

export function Layout() {
  const { pathname, hash } = useLocation()
  const mainRef = useRef<HTMLElement>(null)
  const first = useRef(true)

  useEffect(() => {
    const id = hash ? decodeURIComponent(hash.slice(1)) : ''
    if (first.current) {
      // Fresh load: keep the browser's focus and scroll position, but bring a
      // deep link target (/models#limitations) into view once it exists.
      first.current = false
      return id ? scrollWhenReady(() => document.getElementById(id)) : undefined
    }
    if (id) {
      const el = document.getElementById(id)
      if (el) {
        focusFragmentTarget(el)
        el.scrollIntoView({ block: 'start' })
        return
      }
      // Not rendered yet (lazy page chunk, manifest data): focus the main
      // region now, and the target as soon as it exists.
      mainRef.current?.focus({ preventScroll: true })
      return scrollWhenReady(() => document.getElementById(id), { onFound: focusFragmentTarget })
    }
    window.scrollTo(0, 0)
    mainRef.current?.focus({ preventScroll: true })
  }, [pathname, hash])

  useEffect(() => {
    let restore: { x: number; y: number } | null = null
    const before = () => {
      restore = { x: window.scrollX, y: window.scrollY }
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    }
    const after = () => {
      if (!restore) return
      const { x, y } = restore
      restore = null
      window.scrollTo({ top: y, left: x, behavior: 'instant' })
    }
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => {
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
    }
  }, [])

  return (
    <div className="print-page flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only z-50 font-sans font-bold focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:bg-paper focus:px-4 focus:py-2.5 focus:text-ink focus:no-underline focus:[box-shadow:none] focus:outline-3 focus:outline-offset-0 focus:outline-ink focus:outline-solid"
      >
        Skip to main content
      </a>
      <RouteMeta />
      <StubBanner />
      <Header />
      <main id="main" ref={mainRef} tabIndex={-1} className="flex-1 focus:outline-none">
        <Outlet />
      </main>
      <Footer />
      <div className="print-running-footer" aria-hidden="true" data-testid="print-running-footer">
        <span className="font-semibold">By Dr. Saad Islam</span>
        <span>opthaai.com</span>
        <span>Educational screening aid, not a diagnosis</span>
      </div>
    </div>
  )
}
