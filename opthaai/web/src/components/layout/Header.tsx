/**
 * Global header: logo with "By Dr. Saad Islam" byline, navigation to every
 * route, "Analyze" call to action and an accessible mobile menu.
 * By Dr. Saad Islam
 */
import { useEffect, useId, useRef, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { cn } from '../../lib/cn.ts'
import { ButtonLink } from '../ui/Button.tsx'
import { IconArrowRight, IconMenu, IconX } from '../ui/icons.tsx'
import { Container } from './Container.tsx'
import { Logo } from './Logo.tsx'
import { NAV_ITEMS } from './nav.ts'

const secondary = NAV_ITEMS.filter((n) => n.to !== '/analyze')

export function Header() {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const location = useLocation()
  const buttonRef = useRef<HTMLButtonElement>(null)

  // Close the mobile menu on navigation, including a tap on the link of the
  // page already shown (location.key changes on every navigation).
  useEffect(() => {
    setOpen(false)
  }, [location.key])

  // Close on Escape and return focus to the toggle.
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <header className="no-print sticky top-0 z-40 border-b border-navy-100 bg-white/90 backdrop-blur supports-[backdrop-filter]:bg-white/80">
      <Container size="xl" className="flex h-16 items-center justify-between gap-4 sm:h-18">
        {/* The accessible name is the visible text ("OpthaAI By Dr. Saad Islam") plus "(home)" (WCAG 2.5.3). */}
        <Link to="/" className="rounded-lg">
          <Logo byline />
          <span className="sr-only"> (home)</span>
        </Link>

        <nav aria-label="Main" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {secondary.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  className={({ isActive }) =>
                    cn(
                      'rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                      isActive ? 'bg-navy-50 text-navy-950' : 'text-navy-700 hover:bg-navy-50 hover:text-navy-950',
                    )
                  }
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-2">
          <div className="hidden sm:block">
            <ButtonLink to="/analyze" size="sm" rightIcon={<IconArrowRight size={16} />}>
              Analyze an image
            </ButtonLink>
          </div>
          <button
            ref={buttonRef}
            type="button"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-navy-800 hover:bg-navy-50 lg:hidden"
            aria-expanded={open}
            aria-controls={menuId}
            aria-label={open ? 'Close menu' : 'Open menu'}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <IconX size={24} /> : <IconMenu size={24} />}
          </button>
        </div>
      </Container>

      <div id={menuId} hidden={!open} className="border-t border-navy-100 bg-white lg:hidden">
        <nav aria-label="Main mobile">
          <Container size="xl" className="py-3">
            <ul className="flex flex-col">
              {NAV_ITEMS.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    onClick={() => setOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex min-h-12 items-center rounded-lg px-3 text-base font-medium',
                        isActive ? 'bg-navy-50 text-navy-950' : 'text-navy-800 hover:bg-navy-50',
                      )
                    }
                  >
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
            <p className="px-3 pt-3 pb-1 text-sm text-navy-600">By Dr. Saad Islam</p>
          </Container>
        </nav>
      </div>
    </header>
  )
}
