/** Refresh service-owned runtime settings when a peer window saves or this window regains focus. */
import type { PrismServiceArea } from './settings-window-sync.ts'

const AREAS: readonly PrismServiceArea[] = ['thought', 'suggester', 'wallpaper']

/** One cancellable read per service; local confirmations always supersede pending reads. */
export function createPrismServiceRuntimeSync<State>(options: {
  read: (area: PrismServiceArea, signal: AbortSignal) => Promise<State>
  apply: (area: PrismServiceArea, state: State) => void
  version?: (state: State, area: PrismServiceArea) => unknown
}): {
  refresh: (areas?: readonly PrismServiceArea[]) => void
  confirmed: (area: PrismServiceArea, version?: unknown) => boolean
  dispose: () => void
} {
  const requests = new Map<PrismServiceArea, AbortController>()
  const versions = new Map<PrismServiceArea, unknown>()
  let disposed = false
  const confirmed = (area: PrismServiceArea, version?: unknown): boolean => {
    requests.get(area)?.abort()
    requests.delete(area)
    if (version === undefined) return false
    const changed = versions.get(area) !== version
    versions.set(area, version)
    return changed
  }
  return {
    confirmed,
    refresh(areas) {
      if (disposed) return
      for (const area of new Set(areas ?? AREAS)) {
        // Foreground events share a read. Named mutation invalidations supersede
        // it because that read may predate a peer save.
        if (areas === undefined && requests.has(area)) continue
        confirmed(area)
        const request = new AbortController()
        requests.set(area, request)
        void options.read(area, request.signal).then(state => {
          if (disposed || request.signal.aborted || requests.get(area) !== request) return
          const version = options.version?.(state, area)
          if (version !== undefined && versions.get(area) === version) return
          options.apply(area, state)
          if (version !== undefined) versions.set(area, version)
        }).catch(() => {
          // A failed refresh preserves the confirmed runtime; the next focus or save can retry.
        }).finally(() => { if (requests.get(area) === request) requests.delete(area) })
      }
    },
    dispose() {
      disposed = true
      for (const area of requests.keys()) confirmed(area)
    },
  }
}
