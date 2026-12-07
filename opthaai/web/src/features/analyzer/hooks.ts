/**
 * Small React hooks used by the analyzer UI.
 * By Dr. Saad Islam
 */
import { useSyncExternalStore } from 'react'

/** True while a CSS media query matches (false during SSR or without matchMedia). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => undefined
      const mql = window.matchMedia(query)
      mql.addEventListener('change', cb)
      return () => mql.removeEventListener('change', cb)
    },
    () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false),
    () => false,
  )
}

/** True when the user asked the system to reduce motion. */
export function usePrefersReducedMotion(): boolean {
  return useMediaQuery('(prefers-reduced-motion: reduce)')
}

/** True on touch-first devices (phones, tablets), where drag and drop and keyboard paste do not apply. */
export function useCoarsePointer(): boolean {
  return useMediaQuery('(pointer: coarse)')
}
