// SPDX-License-Identifier: GPL-3.0-only
// Adapted from RMvdesi/obsidian-prism beta.10 vendor/side-panel-vtabs/
// vtabs-collapsed-ux.js and vtabs-constants.js. Only the header button and
// its owned popover participate; Harness's tab strip remains independent.
import { useLayoutEffect, type RefObject } from 'react'

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>

/** Allow a diagonal crossing of the seam, but never cover the whole header. */
export function inSidebarSeam(anchor: Box, panel: Box, x: number, y: number) {
  const [upper, lower] = anchor.top < panel.top ? [anchor, panel] : [panel, anchor]
  return lower.top - upper.bottom <= 64 && (x !== 0 || y !== 0)
    && x >= Math.min(anchor.left, panel.left) - 4 && x <= Math.max(anchor.right, panel.right) + 4
    && y >= upper.bottom - 4 && y <= lower.top + 4
}

export type SidebarPresentation = 'closed' | 'preview' | 'manual'

export function useSidebarHover(trigger: RefObject<HTMLElement | null>, panel: RefObject<HTMLElement | null>,
  enabled: boolean, mode: SidebarPresentation, preview: () => void, close: () => void) {
  useLayoutEffect(() => {
    if (!enabled || mode === 'manual') return
    const anchor = trigger.current
    const doc = anchor?.ownerDocument
    const win = doc?.defaultView
    if (!anchor || !doc || !win) return
    const popover = panel.current
    let timer: number | undefined
    const cancel = () => { win.clearTimeout(timer); timer = undefined }
    const inside = (node: EventTarget | null) => node instanceof Node && (anchor.contains(node) || popover?.contains(node))
    const stopWatching = () => doc.removeEventListener('pointermove', crossing, true)
    function enter(event: PointerEvent) {
      if (event.pointerType === 'touch' || event.buttons) return
      cancel()
      stopWatching()
      if (mode === 'closed') timer = win!.setTimeout(() => {
        if (anchor!.isConnected && !doc!.hidden) preview()
      }, 180)
    }
    function leave(event: PointerEvent) {
      if (event.pointerType === 'touch' || inside(event.relatedTarget)) return
      cancel()
      stopWatching()
      if (mode !== 'preview' || !popover) return
      const { clientX: x, clientY: y } = event
      if (event.relatedTarget && inSidebarSeam(anchor!.getBoundingClientRect(), popover.getBoundingClientRect(), x, y)) {
        doc!.addEventListener('pointermove', crossing, true)
      } else timer = win!.setTimeout(close, 260)
    }
    function crossing(event: PointerEvent) {
      if (inside(event.target)) { stopWatching(); cancel(); return }
      if (popover && inSidebarSeam(anchor!.getBoundingClientRect(), popover.getBoundingClientRect(), event.clientX, event.clientY)) return
      stopWatching()
      timer = win!.setTimeout(close, 260)
    }
    function abandon() {
      stopWatching()
      cancel()
      if (mode === 'preview') close()
    }
    const targets = popover ? [anchor, popover] : [anchor]
    for (const el of targets) {
      el.addEventListener('pointerenter', enter)
      el.addEventListener('pointerleave', leave)
    }
    anchor.addEventListener('pointerdown', cancel)
    win.addEventListener('blur', abandon)
    doc.addEventListener('visibilitychange', abandon)
    return () => {
      stopWatching()
      cancel()
      for (const el of targets) {
        el.removeEventListener('pointerenter', enter)
        el.removeEventListener('pointerleave', leave)
      }
      anchor.removeEventListener('pointerdown', cancel)
      win.removeEventListener('blur', abandon)
      doc.removeEventListener('visibilitychange', abandon)
    }
  }, [enabled, mode, trigger, panel, preview, close])
}
