/**
 * 404 page. The host serves dist/404.html (written after the build by
 * scripts/prerender-routes.mjs, already marked noindex) with HTTP status 404
 * for unknown addresses, and the app renders this page there. It also marks
 * itself noindex while mounted, for addresses the app reaches by navigation
 * and for local servers that answer every path with index.html.
 * Layout: the page intro, one sentence naming the missing address and a
 * plain list of links. No illustration, big number or button.
 * By Dr. Saad Islam
 */
import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Container, PageIntro } from '../components/layout/Container.tsx'
import { NOT_FOUND_META } from '../components/seo/routeMeta.ts'
import { usePageMeta } from '../lib/usePageMeta.ts'

const LINKS = [
  { to: '/', label: 'Home' },
  { to: '/analyze', label: 'Analyze an image' },
  { to: '/conditions', label: 'Eye conditions guide' },
  { to: '/models', label: 'Models and accuracy' },
]

export default function NotFound() {
  usePageMeta(NOT_FOUND_META)
  const { pathname } = useLocation()

  useEffect(() => {
    let meta = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]')
    const previous = meta?.content ?? null
    if (!meta) {
      meta = document.createElement('meta')
      meta.name = 'robots'
      document.head.appendChild(meta)
    }
    meta.content = 'noindex'
    const el = meta
    return () => {
      if (previous === null) el.remove()
      else el.content = previous
    }
  }, [])

  return (
    <Container className="pb-24">
      <PageIntro title="Page not found">
        <p className="max-w-[40rem]">
          There is no page at <span className="font-sans font-semibold break-all">{pathname}</span>. It may have moved,
          or the address may have a typo.
        </p>
        <nav aria-label="Helpful pages" className="mt-8 max-w-[40rem]">
          <ul className="bullets">
            {LINKS.map((l) => (
              <li key={l.to}>
                <Link to={l.to}>{l.label}</Link>
              </li>
            ))}
          </ul>
        </nav>
      </PageIntro>
    </Container>
  )
}
