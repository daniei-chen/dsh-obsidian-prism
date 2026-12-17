// SPDX-License-Identifier: GPL-3.0-only
// Adapted from RMvdesi/obsidian-prism beta.10 vendor/side-panel-vtabs/
// vtabs-collapsed-ux.js and vtabs-constants.js. Only the header button and
// its owned popover participate; Harness's tab strip remains independent.
import { useLayoutEffect, type RefObject } from 'react'
import { SidePanelHoverSession } from './theme/shared/side-panel-vtabs-collapse.ts'

export { inSidebarSeam } from './theme/shared/side-panel-vtabs-collapse.ts'

export type SidebarPresentation = 'closed' | 'preview' | 'manual'

export function useSidebarHover(trigger: RefObject<HTMLElement | null>, panel: RefObject<HTMLElement | null>,
  enabled: boolean, mode: SidebarPresentation, preview: () => void, close: () => void) {
  useLayoutEffect(() => {
    if (!enabled || mode === 'manual') return
    const anchor = trigger.current
    const doc = anchor?.ownerDocument
    const win = doc?.defaultView
    if (!anchor || !doc || !win) return
    const session = new SidePanelHoverSession({
      trigger: anchor,
      panel: panel.current,
      mode: mode === 'preview' ? 'preview' : 'closed',
      preview,
      close,
    }).attach()
    return () => session.dispose()
  }, [enabled, mode, trigger, panel, preview, close])
}
