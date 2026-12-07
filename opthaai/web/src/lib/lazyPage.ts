/**
 * Route-level code splitting helpers: React.lazy with a `preload()` method
 * and one recovery step for chunks that fail to download.
 *
 * Why the recovery: every deploy gives the page chunks new hashed names, so a
 * tab opened before a deploy asks for chunks that no longer exist when the
 * reader opens another page. Reloading the page once fetches the new
 * index.html and its chunks. It is done automatically only when it loses
 * nothing (`canReload`, for example no analyzer results in memory), when the
 * browser is online and when no such reload happened in the last 30 seconds
 * (no reload loops). Otherwise the error reaches the page error boundary,
 * which explains it and offers a reload button.
 *
 * By Dr. Saad Islam
 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react'

const RELOAD_KEY = 'opthaai-chunk-reload-at'
export const RELOAD_WINDOW_MS = 30_000

/**
 * Pure decision: reload the page to recover from a failed chunk import?
 * `lastReloadAt` is the time of the previous automatic reload (null if none).
 */
export function shouldReloadForChunkError(
  { online, canReload, lastReloadAt, now }: { online: boolean; canReload: boolean; lastReloadAt: number | null; now: number },
  windowMs = RELOAD_WINDOW_MS,
): boolean {
  if (!online || !canReload) return false
  return lastReloadAt === null || !Number.isFinite(lastReloadAt) || Math.abs(now - lastReloadAt) >= windowMs
}

function readReloadMark(): number | null {
  try {
    const v = sessionStorage.getItem(RELOAD_KEY)
    return v === null ? null : Number(v)
  } catch {
    return null
  }
}

function writeReloadMark(at: number | null): void {
  try {
    if (at === null) sessionStorage.removeItem(RELOAD_KEY)
    else sessionStorage.setItem(RELOAD_KEY, String(at))
  } catch {
    // Storage unavailable (private mode, disabled): no automatic reload loop guard,
    // so do not reload automatically at all.
  }
}

function storageWorks(): boolean {
  try {
    sessionStorage.setItem(`${RELOAD_KEY}-test`, '1')
    sessionStorage.removeItem(`${RELOAD_KEY}-test`)
    return true
  } catch {
    return false
  }
}

export interface LazyPageOptions {
  /** False when reloading would lose something (for example analyzer results). */
  canReload?: () => boolean
}

export type LazyPage<T extends ComponentType<object>> = LazyExoticComponent<T> & {
  /** Starts downloading the chunk (errors are ignored; rendering retries and reports them). */
  preload: () => Promise<void>
}

/** React.lazy for a route page, with `preload()` and reload-once recovery. */
export function lazyPage<T extends ComponentType<object>>(
  load: () => Promise<{ default: T }>,
  options: LazyPageOptions = {},
): LazyPage<T> {
  let pending: Promise<{ default: T }> | null = null
  const loadOnce = (): Promise<{ default: T }> => {
    if (!pending) {
      pending = load().then(
        (m) => {
          if (readReloadMark() !== null) writeReloadMark(null)
          return m
        },
        (e: unknown) => {
          pending = null
          throw e
        },
      )
    }
    return pending
  }
  const recover = (e: unknown): Promise<{ default: T }> => {
    const reload =
      typeof window !== 'undefined' &&
      storageWorks() &&
      shouldReloadForChunkError({
        online: typeof navigator === 'undefined' || navigator.onLine !== false,
        canReload: options.canReload ? options.canReload() : true,
        lastReloadAt: readReloadMark(),
        now: Date.now(),
      })
    if (!reload) return Promise.reject(e)
    writeReloadMark(Date.now())
    window.location.reload()
    // Keep the loading state on screen while the page reloads.
    return new Promise<{ default: T }>(() => undefined)
  }
  const Component = lazy(() => loadOnce().catch(recover))
  return Object.assign(Component, {
    preload: () => loadOnce().then(
      () => undefined,
      () => undefined,
    ),
  })
}
