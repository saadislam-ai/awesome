/**
 * Global footer, on white under a 1px ink rule: "OpthaAI. By Dr. Saad Islam.",
 * the short disclaimer, the emergency line and a meta line (on-device note,
 * model version, copyright, byline), with a plain list of links beside it at
 * 64rem and wider (after it on narrower screens).
 *
 * The model version comes from the manifest the app already loads
 * (ManifestProvider wraps the whole router, Layout included); while it is
 * loading or failed to load, only "Models {version}." is left out.
 * By Dr. Saad Islam
 */
import { Link } from 'react-router-dom'
import { useManifest } from '../../lib/manifest.ts'
import { DISCLAIMER_SHORT, EMERGENCY_TEXT } from '../common/SafetyNotices.tsx'
import { Container } from './Container.tsx'
import { FOOTER_GROUPS } from './nav.ts'

const FOOTER_LINKS = FOOTER_GROUPS.flatMap((g) => g.items)

export function Footer() {
  const { manifest } = useManifest()
  const year = new Date().getFullYear()
  return (
    <footer className="mt-18" aria-labelledby="footer-heading">
      <h2 id="footer-heading" className="sr-only">
        Footer
      </h2>
      <Container>
        <div className="border-t border-ink pt-6 pb-12 font-serif text-[0.9375rem] leading-[1.55] text-ink-2 lg:grid lg:grid-cols-[40rem_16rem] lg:gap-x-12">
          <div className="space-y-3">
            <p className="text-[1.0625rem] text-ink">
              <strong className="font-[650]">OpthaAI.</strong> By Dr. Saad Islam.
            </p>
            <p>{DISCLAIMER_SHORT}</p>
            <p>
              <strong className="font-[650] text-ink">Emergency:</strong> {EMERGENCY_TEXT}
            </p>
            <p className="pt-1 font-sans text-[0.875rem] leading-normal text-ink-3">
              Images are analyzed on your device and never uploaded. {manifest ? `Models ${manifest.version}. ` : null}
              &copy; {year} OpthaAI (opthaai.com). By Dr. Saad Islam.
            </p>
          </div>
          <nav aria-label="Footer" className="mt-5 lg:mt-0">
            <ul className="flex flex-wrap gap-x-4 gap-y-1 font-sans text-[0.9375rem] leading-normal lg:block lg:space-y-1">
              {FOOTER_LINKS.map((it) => (
                <li key={it.to}>
                  <Link to={it.to}>{it.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </Container>
    </footer>
  )
}
