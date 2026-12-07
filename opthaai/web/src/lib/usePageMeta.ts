/**
 * Sets document.title, the meta description and the matching Open Graph and
 * Twitter tags for a page.
 *
 *   usePageMeta(ROUTE_META['/analyze'])
 *   usePageMeta({ title: 'How it works', description: '...' })
 *
 * Title format: "<title> | OpthaAI". Pass no title for the home page. The
 * titles and descriptions of the routes live in components/seo/routeMeta.ts,
 * which also feeds the per-route HTML written after the build.
 *
 * By Dr. Saad Islam
 */
import { useEffect } from 'react'
import { DEFAULT_DESCRIPTION, pageTitle, type PageMeta } from '../components/seo/routeMeta.ts'

export { DEFAULT_DESCRIPTION, pageTitle, SITE_NAME, SITE_URL, type PageMeta } from '../components/seo/routeMeta.ts'

export const SITE_AUTHOR = 'By Dr. Saad Islam'

function setMeta(selector: string, attr: 'name' | 'property', key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(selector)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

/** Applies title and description immediately (usable outside React). */
export function applyPageMeta({ title, description }: PageMeta): void {
  const full = pageTitle(title)
  const desc = description ?? DEFAULT_DESCRIPTION
  document.title = full
  setMeta('meta[name="description"]', 'name', 'description', desc)
  setMeta('meta[property="og:title"]', 'property', 'og:title', full)
  setMeta('meta[property="og:description"]', 'property', 'og:description', desc)
  setMeta('meta[name="twitter:title"]', 'name', 'twitter:title', full)
  setMeta('meta[name="twitter:description"]', 'name', 'twitter:description', desc)
}

/** React hook: sets the title and description while the page is mounted. */
export function usePageMeta(meta: PageMeta): void {
  const { title, description } = meta
  useEffect(() => {
    applyPageMeta({ title, description })
  }, [title, description])
}

/** Alias kept for readability in pages that only set a title. */
export function useDocumentTitle(title?: string, description?: string): void {
  usePageMeta({ title, description })
}
