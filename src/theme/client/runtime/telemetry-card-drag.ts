// SPDX-License-Identifier: GPL-3.0-only
// Adapted from RMvdesi/obsidian-prism 1.0.9-beta.10,
// vendor/pulse-dashboard/telemetry-popover-layout.js (bindD, apO).
import type { TelemetryBlockId } from '../../shared/telemetry-presentation.ts'
import { isPrismMotionSuspended, MOTION_VISIBILITY_EVENT } from '../../shared/window-visibility.ts'

/** Preview by CSS order only. React keeps ownership of the cards and the live bottle. */
export function bindTelemetryCardDrag(deck: HTMLElement, order: readonly TelemetryBlockId[], animate: boolean,
  commit: (next: TelemetryBlockId[]) => void): () => void {
  const doc = deck.ownerDocument, win = doc.defaultView!
  const rows = new Map<TelemetryBlockId, HTMLElement>()
  for (const id of order) {
    const row = deck.querySelector<HTMLElement>(`:scope > [data-prism-telemetry-block="${id}"]`)
    if (row) rows.set(id, row)
  }
  if (rows.size < 2) return () => {}
  let cancel: (() => void) | undefined
  let suppressUntil = 0
  const suppress = (e: MouseEvent) => {
    if (e.detail && win.performance.now() < suppressUntil) { e.preventDefault(); e.stopPropagation() }
  }
  const start = (e: PointerEvent) => {
    const target = e.target
    if (cancel || e.defaultPrevented || e.isPrimary === false || e.button !== 0 || isPrismMotionSuspended(doc)
      || !(target instanceof Element) || target.closest('button,a,input,select,textarea,[role="button"],[contenteditable]')) return
    const row = target.closest<HTMLElement>('[data-prism-telemetry-block]')
    const id = row?.dataset.prismTelemetryBlock as TelemetryBlockId
    if (!row || rows.get(id) !== row) return
    const next = [...order], pid = e.pointerId
    const effects = new Map<HTMLElement, Animation>()
    let active = false, origin = e.clientY, lastY = origin
    const stop = (save: boolean) => {
      if (!cancel) return
      cancel = undefined
      win.clearTimeout(timer)
      win.removeEventListener('pointermove', move, true)
      win.removeEventListener('pointerup', up, true)
      win.removeEventListener('pointercancel', lost, true)
      row.removeEventListener('lostpointercapture', lost)
      win.removeEventListener('blur', abort)
      win.removeEventListener('keydown', escape, true)
      win.removeEventListener(MOTION_VISIBILITY_EVENT, visibility)
      doc.removeEventListener('visibilitychange', visibility)
      delete row.dataset.pvlArm
      if (!active) return
      suppressUntil = win.performance.now() + 260
      if (row.hasPointerCapture?.(pid)) row.releasePointerCapture(pid)
      for (const animation of effects.values()) animation.cancel()
      for (const block of rows.values()) block.style.removeProperty('order')
      delete row.dataset.pvlDrag
      delete deck.dataset.pvlDragging
      row.style.removeProperty('--pvl-dy')
      if (save && next.some((key, i) => key !== order[i])) commit(next)
    }
    const abort = () => stop(false)
    const visibility = () => { if (isPrismMotionSuspended(doc)) abort() }
    const lost = (event: PointerEvent) => { if (event.pointerId === pid) abort() }
    const up = (event: PointerEvent) => { if (event.pointerId === pid) stop(true) }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault(); event.stopPropagation(); abort()
    }
    const shift = (y: number) => {
      const delta = Math.max(-220, Math.min(220, y - origin))
      row.style.setProperty('--pvl-dy', `${delta}px`)
    }
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pid) return
      lastY = event.clientY
      if (!active) {
        if (Math.hypot(event.clientX - e.clientX, lastY - e.clientY) > 6) abort()
        return
      }
      event.preventDefault(); event.stopPropagation()
      shift(lastY)
      const rect = row.getBoundingClientRect()
      const center = rect.top + rect.height / 2
      const visible = next.filter(key => rows.has(key)), index = visible.indexOf(id)
      for (const direction of [-1, 1]) {
        const neighborId = visible[index + direction]
        if (!neighborId) continue
        const neighbor = rows.get(neighborId)!
        const before = neighbor.getBoundingClientRect()
        if ((center - before.top - before.height / 2) * direction <= 0) continue
        const a = next.indexOf(id), b = next.indexOf(neighborId)
        next[a] = neighborId; next[b] = id
        effects.get(neighbor)?.cancel()
        next.forEach((key, i) => rows.get(key)?.style.setProperty('order', String(i)))
        origin += row.getBoundingClientRect().top - rect.top
        shift(lastY)
        const offset = before.top - neighbor.getBoundingClientRect().top
        if (animate && Math.abs(offset) > .5 && neighbor.animate) {
          effects.set(neighbor, neighbor.animate([{ translate: `0 ${offset}px` }, { translate: '0 0' }],
            { duration: 200, easing: 'cubic-bezier(.22,1,.36,1)' }))
        }
        break
      }
    }
    row.dataset.pvlArm = '1'
    cancel = abort
    const timer = win.setTimeout(() => {
      if (!row.isConnected || isPrismMotionSuspended(doc)) { abort(); return }
      active = true; origin = lastY; shift(lastY)
      delete row.dataset.pvlArm
      row.dataset.pvlDrag = '1'; deck.dataset.pvlDragging = '1'
      try { row.setPointerCapture?.(pid) } catch { abort() }
    }, 280)
    win.addEventListener('pointermove', move, { capture: true, passive: false })
    win.addEventListener('pointerup', up, true)
    win.addEventListener('pointercancel', lost, true)
    row.addEventListener('lostpointercapture', lost)
    win.addEventListener('blur', abort)
    win.addEventListener('keydown', escape, true)
    win.addEventListener(MOTION_VISIBILITY_EVENT, visibility)
    doc.addEventListener('visibilitychange', visibility)
  }
  deck.addEventListener('pointerdown', start)
  deck.addEventListener('click', suppress, true)
  return () => {
    cancel?.()
    deck.removeEventListener('pointerdown', start)
    deck.removeEventListener('click', suppress, true)
  }
}
