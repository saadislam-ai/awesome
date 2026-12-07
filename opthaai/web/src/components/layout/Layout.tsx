/**
 * App shell: skip link, stub banner, header, page outlet and footer.
 * Scrolls to the top and moves focus to the main region on navigation, and
 * scrolls to the target of a #fragment link once it has rendered (on a fresh
 * load the browser's own fragment scroll runs before React renders it).
 * By Dr. Saad Islam
 */
import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { scrollWhenReady } from '../../lib/scroll.ts'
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
        el.scrollIntoView({ block: 'start' })
        return
      }
      return scrollWhenReady(() => document.getElementById(id))
    }
    window.scrollTo(0, 0)
    mainRef.current?.focus({ preventScroll: true })
  }, [pathname, hash])

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-navy-950 font-semibold text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:px-4 focus:py-2.5 focus:shadow-lg"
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
    </div>
  )
}
