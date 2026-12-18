// SPDX-License-Identifier: GPL-3.0-only
// Native sash recognition adapted from RMvdesi/obsidian-prism beta.10
// vendor/side-panel-vtabs/vtabs-sash.js. Harness keeps pointer capture, width,
// storage and double-click reset ownership; Prism only observes the gesture.

const NATIVE_SASH_SELECTOR = '[data-sash-handle], [role="separator"][aria-orientation="vertical"]'

export function isVtabsPrimaryPointer(event: Event): boolean {
  if (!('button' in event)) return true
  const button = (event as MouseEvent).button
  return typeof button !== 'number' || button === 0
}

export function isVtabsNativeSashTarget(target: EventTarget | null): boolean {
  if (target === null || typeof target !== 'object') return false
  const element = target as Element
  return typeof element.closest === 'function' && Boolean(element.closest(NATIVE_SASH_SELECTOR))
}
