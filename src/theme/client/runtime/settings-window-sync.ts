/** Same-origin, same-browser invalidations carry no configuration values or credentials. */

/** Service-owned settings outside the native theme namespace. */
export type PrismServiceArea = 'thought' | 'suggester' | 'wallpaper'
type CacheArea = 'thought' | 'suggester'

/** One plugin instance's cross-window notification lifetime. */
export interface PrismSettingsWindowSync {
  /** Notify peer windows after service mutations settle. */
  publish(areas: readonly (PrismServiceArea | 'enhancer' | `${CacheArea}-cache`)[]): void
  /** Close the channel and remove its focus listener. */
  dispose(): void
}

/**
 * Observe peer invalidations and foreground returns without polling or sharing values.
 * Browser profiles and storage partitions have separate channels; focus still refreshes.
 * @param win - Owning browser window, absent during server-side rendering.
 * @param invalidate - Re-read the named services, or all services on foreground return.
 * @returns Notification and terminal cleanup callbacks.
 */
export function createPrismSettingsWindowSync(
  win: Window | undefined,
  invalidate: (areas: readonly PrismServiceArea[] | undefined) => void,
  invalidateEnhancer?: () => void,
  clearCache?: (area: CacheArea) => void,
): PrismSettingsWindowSync {
  let disposed = false
  let channel: BroadcastChannel | undefined
  const onMessage = (event: MessageEvent<unknown>): void => {
    if (disposed || !Array.isArray(event.data)) return
    if (event.data.includes('enhancer')) invalidateEnhancer?.()
    if (event.data.includes('thought-cache')) clearCache?.('thought')
    if (event.data.includes('suggester-cache')) clearCache?.('suggester')
    const areas = event.data.filter((area): area is PrismServiceArea =>
      area === 'thought' || area === 'suggester' || area === 'wallpaper')
    if (areas.length > 0) invalidate([...new Set(areas)])
  }
  const onFocus = (): void => {
    if (!disposed && win?.document.visibilityState === 'visible') invalidate(undefined)
  }
  const Channel = win?.window.BroadcastChannel
  if (typeof Channel === 'function') {
    try {
      channel = new Channel('dsh-prism-settings')
      channel.addEventListener('message', onMessage)
    } catch {
      // Storage policy may disallow channels; foreground refresh remains available.
    }
  }
  win?.addEventListener('focus', onFocus)
  return {
    publish(areas) {
      if (disposed || channel === undefined || areas.length === 0) return
      try { channel.postMessage([...new Set(areas)]) }
      catch {
        // A failed peer notification must not turn a persisted save into a reported failure.
      }
    },
    dispose() {
      disposed = true
      win?.removeEventListener('focus', onFocus)
      channel?.removeEventListener('message', onMessage)
      channel?.close()
      channel = undefined
    },
  }
}
