// SPDX-License-Identifier: GPL-3.0-only
// Read-only native tab discovery adapted from RMvdesi/obsidian-prism beta.10
// vendor/side-panel-vtabs/vtabs-dom.js. Harness remains the tab DOM owner.

export interface VtabsActiveTabView {
  readonly chip: HTMLElement
  readonly strip: HTMLElement
  readonly title: HTMLElement
  readonly session: string
  readonly pane: string
  readonly tab: string
  readonly occurrence: string
}

function asElement(target: EventTarget | null): Element | null {
  return target !== null && typeof target === 'object'
    && (target as Node).nodeType === 1
    && typeof (target as Element).matches === 'function'
    ? target as Element
    : null
}

/** Explicit native active markers take precedence over inferred styling. */
export function readVtabsTabActiveState(tab: Element): boolean | null {
  const ariaSelected = tab.getAttribute('aria-selected')
  if (ariaSelected === 'true') return true
  if (ariaSelected === 'false') return false
  const dataActive = tab.getAttribute('data-active')
  if (dataActive === 'true') return true
  if (dataActive === 'false') return false
  const dataState = tab.getAttribute('data-state')
  if (dataState === 'active') return true
  if (dataState === 'inactive') return false
  return null
}

export function isVtabsTabActive(tab: Element): boolean {
  return readVtabsTabActiveState(tab) === true
}

export function isVtabsElementVisible(element: Element): boolean {
  if (element.isConnected === false || element.hasAttribute('hidden')
    || element.classList.contains('hidden')) return false
  const style = (element as HTMLElement).style
  return style?.display?.trim().toLowerCase() !== 'none'
    && style?.visibility?.trim().toLowerCase() !== 'hidden'
}

export function isVtabsTreeVisible(element: Element, doc: Document): boolean {
  let current: Element | null = element
  const stop = doc.documentElement
  for (let depth = 0; current && current !== stop && depth < 48; depth += 1) {
    if (!isVtabsElementVisible(current)) return false
    current = current.parentElement
  }
  return true
}

/**
 * Harness currently exposes DockKit active state through ARIA. These explicit
 * data-active/data-state fallbacks keep motion read-only when its native
 * primitives use one of the host's equivalent active markers.
 */
export function collectVtabsActiveTabs(doc: Document): VtabsActiveTabView[] {
  const strips = [...doc.querySelectorAll<HTMLElement>('[data-sidebar-right-session] [data-dockkit-strip]')]
  const views: VtabsActiveTabView[] = []
  for (const strip of strips) {
    for (const chip of strip.querySelectorAll<HTMLElement>('[role="tab"]')) {
      if (!isVtabsTabActive(chip) || !isVtabsTreeVisible(chip, doc)) continue
      const candidates = [chip, ...chip.querySelectorAll<HTMLElement>('[data-sidebar-right-occurrence][data-sidebar-right-tab]')]
      const title = candidates.find(node => node.hasAttribute('data-sidebar-right-occurrence')
        && node.hasAttribute('data-sidebar-right-tab'))
      const occurrence = title?.dataset.sidebarRightOccurrence
      const tab = title?.dataset.sidebarRightTab
      const session = strip.closest<HTMLElement>('[data-sidebar-right-session]')?.dataset.sidebarRightSession
      const pane = strip.dataset.dockkitStrip
      if (!title || !occurrence || !tab || !session || !pane) continue
      views.push({ chip, strip, title, session, pane, tab, occurrence })
    }
  }
  return views
}

export function isVtabsEventWithin(target: EventTarget | null, element: Element | null): boolean {
  const candidate = asElement(target)
  return Boolean(candidate && element?.contains(candidate))
}
