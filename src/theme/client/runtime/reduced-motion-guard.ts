// SPDX-License-Identifier: GPL-3.0-only
// Motion policy adapted from RMvdesi/obsidian-prism src/runtime/reduced-motion-guard.js
// at 6a8919dd41ee5db907692d79cbf7094f18787456. Native settings own root attributes.

const QUERY = '(prefers-reduced-motion: reduce)'
const ATTRIBUTES = ['data-ag-cs-motion', 'data-ag-cs-battery-saving', 'data-ag-cs-ignore-rm']
const queries = new WeakMap<Window, { matchMedia: Window['matchMedia']; query: MediaQueryList }>()

function systemQuery(win: Window): MediaQueryList | undefined {
  try {
    if (typeof win.matchMedia !== 'function') return undefined
    const cached = queries.get(win)
    if (cached?.matchMedia === win.matchMedia) return cached.query
    const query = win.matchMedia(QUERY)
    queries.set(win, { matchMedia: win.matchMedia, query })
    return query
  } catch { return undefined }
}

/** Explicit motion-off and battery saving win even when the OS preference is ignored. */
export function isReducedMotion(doc: Document, win: Window): boolean {
  const root = doc.documentElement
  if (root.getAttribute(ATTRIBUTES[0]) === 'off' || root.getAttribute(ATTRIBUTES[1]) === '1') return true
  if (root.getAttribute(ATTRIBUTES[2]) === '1') return false
  return systemQuery(win)?.matches === true
}

/** Observe native-owned motion policy without changing attributes, focus or host globals. */
export function observeReducedMotion(doc: Document, win: Window, changed: () => void): () => void {
  const query = systemQuery(win)
  const observer = new MutationObserver(changed)
  observer.observe(doc.documentElement, { attributes: true, attributeFilter: ATTRIBUTES })
  if (typeof query?.addEventListener === 'function') query.addEventListener('change', changed)
  else query?.addListener?.(changed)
  // Retained battery/wallpaper modules can notify synchronously before the DOM observer runs.
  win.addEventListener('ag-prism-rm-change', changed)
  return () => {
    observer.disconnect()
    if (typeof query?.removeEventListener === 'function') query.removeEventListener('change', changed)
    else query?.removeListener?.(changed)
    win.removeEventListener('ag-prism-rm-change', changed)
  }
}
