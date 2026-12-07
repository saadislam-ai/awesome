/**
 * Lazy page boundary: the route Outlet wrapped in an error boundary and a
 * Suspense boundary, used inside the Layout (see App.tsx). The header, stub
 * banner and footer (with "By Dr. Saad Islam") live in the Layout, outside
 * this boundary, so they stay on screen while a page chunk downloads and if
 * it fails.
 *
 * The loading state appears only after a short delay (fast loads show no
 * spinner) and is announced politely; the space is kept so the footer does
 * not jump up.
 *
 * By Dr. Saad Islam
 */
import { Component, Suspense, useEffect, useState, type ErrorInfo, type ReactNode } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Button } from '../ui/Button.tsx'
import { Callout } from '../ui/Callout.tsx'
import { IconRefresh } from '../ui/icons.tsx'
import { Spinner } from '../ui/Spinner.tsx'
import { Container } from './Container.tsx'

/** Delay before the loading message is shown, in milliseconds. */
const SHOW_LOADING_AFTER_MS = 300

/** Placeholder shown while a page chunk downloads. */
export function PageLoading() {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const t = window.setTimeout(() => setVisible(true), SHOW_LOADING_AFTER_MS)
    return () => window.clearTimeout(t)
  }, [])
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4 py-16" data-testid="page-loading">
      {/* The status region exists from the start, so adding the text is announced. */}
      <p role="status" className="flex items-center gap-3 text-base text-navy-700">
        {visible ? (
          <>
            <Spinner size={22} label="" className="text-brand-700" />
            <span>Loading the page...</span>
          </>
        ) : null}
      </p>
    </div>
  )
}

interface BoundaryProps {
  /** The error is cleared when this changes (the reader went to another page). */
  resetKey: string
  /** Extra sentence for the error message (for example what a reload would clear). */
  reloadNote?: () => string | null
  children: ReactNode
}

interface BoundaryState {
  error: unknown
  key: string
}

/** Catches a page that failed to load or crashed while rendering. */
export class PageErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { error: null, key: this.props.resetKey }

  static getDerivedStateFromError(error: unknown): Partial<BoundaryState> {
    return { error: error ?? new Error('Unknown error') }
  }

  static getDerivedStateFromProps(props: BoundaryProps, state: BoundaryState): Partial<BoundaryState> | null {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.warn('OpthaAI: a page could not be shown', error, info.componentStack)
  }

  override render() {
    if (!this.state.error) return this.props.children
    const note = this.props.reloadNote?.() ?? null
    return (
      <Container size="md" className="py-14 sm:py-20">
        <Callout tone="warning" role="alert" title="This page could not be loaded">
          <p>
            The site may have been updated since this tab was opened, or the connection dropped. Check your internet
            connection, then reload the page.
          </p>
          {note ? <p className="mt-2">{note}</p> : null}
          <div className="mt-4">
            <Button size="sm" variant="secondary" leftIcon={<IconRefresh size={16} />} onClick={() => window.location.reload()}>
              Reload the page
            </Button>
          </div>
        </Callout>
      </Container>
    )
  }
}

/** Route outlet with the error and Suspense boundaries for lazy pages. */
export function PageOutlet({ reloadNote }: { reloadNote?: () => string | null }) {
  const { pathname } = useLocation()
  return (
    <PageErrorBoundary resetKey={pathname} reloadNote={reloadNote}>
      <Suspense fallback={<PageLoading />}>
        <Outlet />
      </Suspense>
    </PageErrorBoundary>
  )
}
