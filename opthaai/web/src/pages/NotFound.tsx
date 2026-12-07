/**
 * 404 page. The host serves dist/404.html (written after the build by
 * scripts/prerender-routes.mjs, already marked noindex) with HTTP status 404
 * for unknown addresses, and the app renders this page there. It also marks
 * itself noindex while mounted, for addresses the app reaches by navigation
 * and for local servers that answer every path with index.html.
 * By Dr. Saad Islam
 */
import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Container, Section } from '../components/layout/Container.tsx'
import { ButtonLink } from '../components/ui/Button.tsx'
import { IconArrowRight, IconEye } from '../components/ui/icons.tsx'
import { NOT_FOUND_META } from '../components/seo/routeMeta.ts'
import { usePageMeta } from '../lib/usePageMeta.ts'

const LINKS = [
  { to: '/analyze', label: 'Analyze an image', text: 'Check a fundus photo or OCT scan privately in your browser.' },
  { to: '/conditions', label: 'Eye conditions guide', text: 'Plain-language guide to every condition OpthaAI looks for.' },
  { to: '/how-it-works', label: 'How it works', text: 'What happens to your image, step by step.' },
  { to: '/models', label: 'Models and accuracy', text: 'Test results, datasets and limitations.' },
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
    <Section className="py-16 sm:py-24">
      <Container size="md">
        <div className="text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
            <IconEye size={28} />
          </span>
          <p className="mt-5 text-sm font-semibold tracking-wide text-brand-700 uppercase">Error 404</p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">Page not found</h1>
          <p className="mx-auto mt-4 max-w-xl text-lg text-navy-700">
            We could not find <span className="font-mono text-base break-all text-navy-900">{pathname}</span>. The page
            may have moved, or the address may contain a typo.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <ButtonLink to="/">Go to the home page</ButtonLink>
            <ButtonLink to="/analyze" variant="outline">
              Analyze an image
            </ButtonLink>
          </div>
        </div>
        <nav aria-label="Helpful pages" className="mt-12">
          <ul className="grid gap-3 sm:grid-cols-2">
            {LINKS.map((l) => (
              <li key={l.to}>
                <Link
                  to={l.to}
                  className="group flex h-full items-start justify-between gap-3 rounded-xl border border-navy-100 bg-white p-4 shadow-card transition-shadow hover:shadow-card-hover"
                >
                  <span>
                    <span className="block font-semibold text-navy-950 group-hover:text-brand-800">{l.label}</span>
                    <span className="mt-1 block text-sm text-navy-600">{l.text}</span>
                  </span>
                  <IconArrowRight size={18} className="mt-0.5 shrink-0 text-navy-400 group-hover:text-brand-700" />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </Container>
    </Section>
  )
}
