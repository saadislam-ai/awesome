/**
 * Keeps the canonical URL and og:url in step with the current route, so each
 * page is indexed under its own address (index.html ships the home page
 * values for crawlers that do not run JavaScript). Renders nothing.
 * By Dr. Saad Islam
 */
import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { SITE_URL } from '../../lib/usePageMeta.ts'

/** Absolute canonical URL of a path: no trailing slash except for the root. */
export function canonicalUrl(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '')
  return `${SITE_URL}${clean || '/'}`
}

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
