/**
 * Keeps the canonical URL and og:url in step with the current route, so each
 * page is indexed under its own address. Crawlers that do not run JavaScript
 * get the same values from the per-route HTML files written after the build
 * (scripts/prerender-routes.mjs). An address that is not one of the site's
 * pages (the 404 page) gets neither, like dist/404.html; a variant of a
 * page's address (/Analyze) gets that page's own canonical URL. Renders
 * nothing.
 * By Dr. Saad Islam
 */
import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { canonicalFor } from './routeMeta.ts'

export { canonicalUrl } from './routeMeta.ts'

function upsert<T extends HTMLElement>(selector: string, create: () => T): T {
  const found = document.head.querySelector<T>(selector)
  if (found) return found
  const el = create()
  document.head.appendChild(el)
  return el
}

export function RouteMeta() {
  const { pathname } = useLocation()
  useEffect(() => {
    const url = canonicalFor(pathname)
    if (!url) {
      // Not a page of the site: no canonical URL or og:url (as in dist/404.html).
      document.head.querySelector('link[rel="canonical"]')?.remove()
      document.head.querySelector('meta[property="og:url"]')?.remove()
      return
    }
    const link = upsert<HTMLLinkElement>('link[rel="canonical"]', () => {
      const l = document.createElement('link')
      l.rel = 'canonical'
      return l
    })
    link.href = url
    const og = upsert<HTMLMetaElement>('meta[property="og:url"]', () => {
      const m = document.createElement('meta')
      m.setAttribute('property', 'og:url')
      return m
    })
    og.content = url
  }, [pathname])
  return null
}
