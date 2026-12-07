/**
 * Sets document.title and the meta description for a page.
 *
 *   usePageMeta({ title: 'How it works', description: '...' })
 *
 * Title format: "<title> | OpthaAI". Pass no title for the home page.
 *
 * By Dr. Saad Islam
 */
import { useEffect } from 'react'

export const SITE_NAME = 'OpthaAI'
export const SITE_URL = 'https://opthaai.com'
export const SITE_AUTHOR = 'By Dr. Saad Islam'
export const DEFAULT_DESCRIPTION =
  'Free AI eye screening aid: upload a retinal fundus photo or OCT scan and get estimated probabilities of diabetic retinopathy, glaucoma, AMD and more. Images are analyzed on your device. Not a diagnosis. By Dr. Saad Islam.'

export interface PageMeta {
  /** Page title without the site name. Omit for the home page. */
  title?: string
  /** Meta description (about 150 characters). */
  description?: string
}

function setMeta(selector: string, attr: 'name' | 'property', key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(selector)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

/** Builds the full document title. */
export function pageTitle(title?: string): string {
  return title ? `${title} | ${SITE_NAME}` : `${SITE_NAME}: free AI eye screening for fundus and OCT images`
}

/** Applies title and description immediately (usable outside React). */
export function applyPageMeta({ title, description }: PageMeta): void {
  const full = pageTitle(title)
  const desc = description ?? DEFAULT_DESCRIPTION
  document.title = full
  setMeta('meta[name="description"]', 'name', 'description', desc)
  setMeta('meta[property="og:title"]', 'property', 'og:title', full)
  setMeta('meta[property="og:description"]', 'property', 'og:description', desc)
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
