/**
 * Global header: the mark and "OpthaAI" with the byline "By Dr. Saad Islam",
 * then one plain line of underlined links to every page. It scrolls with the
 * page and has no menu button: below 64rem the links wrap under the
 * wordmark as a flowing list.
 * By Dr. Saad Islam
 */
import { Link, NavLink } from 'react-router-dom'
import { cn } from '../../lib/cn.ts'
import { Container } from './Container.tsx'
import { Logo } from './Logo.tsx'
import { NAV_ITEMS } from './nav.ts'

export function Header() {
  return (
    <header className="no-print border-b border-rule">
      <Container className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3 pt-6 pb-4">
        {/* The accessible name is the visible text ("OpthaAI By Dr. Saad Islam") plus "(home)" (WCAG 2.5.3). */}
        <Link to="/" className="text-ink no-underline hover:text-ink">
          <Logo byline />
          <span className="sr-only"> (home)</span>
        </Link>

        <nav aria-label="Main">
          <ul className="flex flex-wrap gap-x-5 gap-y-1">
            {NAV_ITEMS.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  className={({ isActive }) =>
                    cn(
                      'inline-block py-1 font-sans text-base leading-normal text-ink decoration-rule-strong hover:text-ink hover:decoration-ink',
                      isActive && 'font-bold decoration-ink decoration-2',
                    )
                  }
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </Container>
    </header>
  )
}
