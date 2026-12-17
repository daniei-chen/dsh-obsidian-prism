// SPDX-License-Identifier: GPL-3.0-only
// Motion policy adapted from RMvdesi/obsidian-prism beta.10
// vendor/side-panel-vtabs/vtabs-motion.js and vtabs-constants.js.

import { isReducedMotion, observeReducedMotion } from '../client/runtime/reduced-motion-guard.ts'
import { isPrismMotionSuspended, MOTION_VISIBILITY_EVENT } from './window-visibility.ts'
import { SIDE_PANEL_VTABS_MOTION_ATTRIBUTES } from './side-panel-vtabs-constants.ts'

export type SidePanelVtabsMotionTier = 'off' | 'subtle' | 'standard' | 'ultra'

export interface SidePanelVtabsMotionPolicy {
  readonly allowed: boolean
  readonly tier: SidePanelVtabsMotionTier
}

/**
 * Native policy remains authoritative. Prism only reads it and declines its
 * own transient effects when Harness is resizing, saving power, occluded or
 * running in a blurred performance/eco window.
 */
export function sidePanelVtabsMotionPolicy(doc: Document): SidePanelVtabsMotionPolicy {
  const root = doc.documentElement
  const rawTier = root.getAttribute('data-ag-cs-motion')
  const tier: SidePanelVtabsMotionTier = rawTier === 'off' || rawTier === 'subtle'
    || rawTier === 'standard' || rawTier === 'ultra' ? rawTier : 'off'
  if (tier !== 'standard' && tier !== 'ultra') return { allowed: false, tier }
  if (isPrismMotionSuspended(doc)) return { allowed: false, tier }
  const performance = root.getAttribute('data-ag-cs-perf-mode')
  if (performance === 'performance' || performance === 'eco') return { allowed: false, tier }
  if (root.getAttribute('data-ag-cs-battery-saving') === '1') return { allowed: false, tier }
  if (root.getAttribute('data-ag-cs-resizing') === '1') return { allowed: false, tier }
  if (root.getAttribute('data-ag-cs-win-blur') === '1'
    && (performance === 'performance' || performance === 'eco')) return { allowed: false, tier }
  const win = doc.defaultView
  if (win && isReducedMotion(doc, win)) return { allowed: false, tier }
  return { allowed: true, tier }
}

/** Observe only policy inputs that can invalidate an already-started Prism effect. */
export function observeSidePanelVtabsMotion(doc: Document, changed: () => void): () => void {
  const win = doc.defaultView
  const observer = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(changed)
  observer?.observe(doc.documentElement, {
    attributes: true,
    attributeFilter: [...SIDE_PANEL_VTABS_MOTION_ATTRIBUTES],
  })
  doc.addEventListener('visibilitychange', changed)
  win?.addEventListener(MOTION_VISIBILITY_EVENT, changed)
  const stopReduced = win ? observeReducedMotion(doc, win, changed) : undefined
  return () => {
    observer?.disconnect()
    doc.removeEventListener('visibilitychange', changed)
    win?.removeEventListener(MOTION_VISIBILITY_EVENT, changed)
    stopReduced?.()
  }
}
