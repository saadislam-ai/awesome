/**
 * Global footer: navigation, short disclaimer, emergency line, privacy promise,
 * "By Dr. Saad Islam" and copyright.
 * By Dr. Saad Islam
 */
import { Link } from 'react-router-dom'
import { DISCLAIMER_SHORT, EMERGENCY_TEXT, OnDeviceNote } from '../common/SafetyNotices.tsx'
import { Container } from './Container.tsx'
import { Logo } from './Logo.tsx'
import { FOOTER_GROUPS } from './nav.ts'

export function Footer() {
  const year = new Date().getFullYear()
  return (
    <footer className="mt-auto bg-navy-950 text-navy-100" aria-labelledby="footer-heading">
      <h2 id="footer-heading" className="sr-only">
        Footer
      </h2>
      <Container size="xl" className="py-12">
        <div className="grid gap-10 lg:grid-cols-[1.4fr_2fr]">
          <div className="max-w-md">
            <Link to="/" className="inline-block rounded-lg" aria-label="OpthaAI home">
              <Logo inverted />
            </Link>
            <p className="mt-3 text-base font-semibold text-white">By Dr. Saad Islam</p>
            <p className="mt-3 text-sm leading-6 text-navy-200">
              Free AI screening aid for retinal fundus photos and OCT scans.
            </p>
            <OnDeviceNote inverted className="mt-4" />
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            {FOOTER_GROUPS.map((g) => (
              <div key={g.title}>
                <h3 className="text-sm font-semibold text-white">{g.title}</h3>
                <ul className="mt-3 space-y-2">
                  {g.items.map((it) => (
                    <li key={it.to}>
                      <Link
                        to={it.to}
                        className="text-sm text-navy-200 underline-offset-4 hover:text-white hover:underline"
                      >
                        {it.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="mt-10 space-y-3 border-t border-navy-800 pt-6 text-sm leading-6 text-navy-200">
          <p>
            <strong className="font-semibold text-white">Not a medical device. Not a diagnosis.</strong> {DISCLAIMER_SHORT}
          </p>
          <p>
            <strong className="font-semibold text-white">Emergency:</strong> {EMERGENCY_TEXT}
          </p>
        </div>

        <div className="mt-6 flex flex-col gap-2 border-t border-navy-800 pt-6 text-sm text-navy-300 sm:flex-row sm:items-center sm:justify-between">
          <p>
            &copy; {year} OpthaAI (opthaai.com). By Dr. Saad Islam.
          </p>
          <p>Images are analyzed on your device.</p>
        </div>
      </Container>
    </footer>
  )
}
