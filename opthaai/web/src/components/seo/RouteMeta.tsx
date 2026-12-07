/**
 * Keeps the canonical URL and og:url in step with the current route, so each
 * page is indexed under its own address. Crawlers that do not run JavaScript
 * get the same values from the per-route HTML files written after the build
 * (scripts/prerender-routes.mjs). Renders nothing.
 * By Dr. Saad Islam
 */
import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { canonicalUrl } from './routeMeta.ts'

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
    const url = canonicalUrl(pathname)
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
