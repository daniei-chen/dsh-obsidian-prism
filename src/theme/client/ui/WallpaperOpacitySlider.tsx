// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi / Obsidian Prism beta.10: dock-ui-kit.js:88–92, dock-tab-wallpaper-optics.js:43,51
// and wallpaper-settings-ui.js:136,295–309 (input previews, change persists).
// React's range onChange runs for every input. Keep pointer and keyboard gestures local until release.
import { useLayoutEffect, useRef, useState } from 'react'
import { MAX_WALLPAPER_EXPOSURE } from '../../shared/wallpaper-recipes.ts'
import type { PrismServiceRevisionBaseline } from '../runtime/service-settings-revisions.ts'
import type { WallpaperVisualField } from '../runtime/wallpaper-visual-preview.ts'

interface Gesture {
  kind: 'pointer' | 'keyboard'
  id: number
  keyBlocked?: boolean
  start: number
  value: number
  revision: PrismServiceRevisionBaseline
  restore?: (() => void) | undefined
}

interface Props {
  value: number
  title: string
  className: string
  capture: () => PrismServiceRevisionBaseline
  preview?: ((value: number) => (() => void) | undefined) | undefined
  commit: (value: number, revision: PrismServiceRevisionBaseline) => Promise<void>
  locked?: boolean | undefined
  onGestureChange?: ((active: boolean) => void) | undefined
}

const ranges = {
  opacity: { min: 0.05, max: MAX_WALLPAPER_EXPOSURE, step: 0.01 },
  blurPx: { min: 0, max: 24, step: 1, 'data-prism-wallpaper-blur': '' },
  dimOverlay: { min: 0, max: 0.85, step: 0.01, 'data-prism-wallpaper-dim': '' },
  convOverlay: { min: 0, max: 1, step: 0.01, 'data-prism-wallpaper-conv-overlay': '' },
} as const
const keyboardAdjustmentKeys = new Set(['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'End', 'Home', 'PageDown', 'PageUp'])

export function WallpaperOpacitySlider(props: Props) {
  return <WallpaperVisualSlider {...props} field="opacity" />
}

export function WallpaperVisualSlider({ field, value, title, className, capture, preview, commit, automatic, locked, onGestureChange }: Props & {
  field: WallpaperVisualField
  automatic?: string | undefined
}) {
  const gesture = useRef<Gesture | null>(null)
  const lockedRef = useRef(Boolean(locked))
  lockedRef.current = Boolean(locked)
  const onGestureChangeRef = useRef(onGestureChange)
  onGestureChangeRef.current = onGestureChange
  const gestureNotified = useRef(false)
  const notifyGesture = (active: boolean) => {
    if (gestureNotified.current === active) return
    gestureNotified.current = active
    onGestureChangeRef.current?.(active)
  }
  // Native range input/change events carry no pointer ID. Remember the interrupted
  // pointer so a later move can be ignored even after focus or keyboard recovery.
  const ignoredPointer = useRef<{ id: number; block: 'all' | 'input' | 'none' }>()
  const [draft, setDraft] = useState<number>()
  const shown = draft ?? value
  const formatted = draft === undefined && automatic ? automatic
    : field === 'blurPx' ? shown + 'px' : field === 'convOverlay' ? Math.round(shown * 100) + '%' : shown.toFixed(2)
  const cancelGesture = () => {
    const drag = gesture.current
    if (!drag) return
    gesture.current = null
    setDraft(undefined)
    drag.restore?.()
    ignoredPointer.current = undefined
    notifyGesture(false)
  }
  const finish = (kind?: Gesture['kind'], pointerId?: number, cancelled = false) => {
    const drag = gesture.current
    if (!drag || (kind !== undefined && drag.kind !== kind)
      || (pointerId !== undefined && pointerId !== drag.id)) return
    gesture.current = null
    setDraft(undefined)
    notifyGesture(false)
    if (cancelled || lockedRef.current || drag.start === drag.value) drag.restore?.()
    else void commit(drag.value, drag.revision).finally(drag.restore)
  }
  useLayoutEffect(() => {
    if (lockedRef.current) cancelGesture()
  }, [locked])
  useLayoutEffect(() => () => {
    gesture.current?.restore?.()
    gesture.current = null
    ignoredPointer.current = undefined
    notifyGesture(false)
  }, [])
  return <label className={className}>
    {title}: {formatted}
    <input type="range" {...ranges[field]} value={shown} aria-label={field === 'opacity' || field === 'dimOverlay' ? undefined : title} aria-valuetext={formatted}
      onPointerDown={e => {
        if (lockedRef.current) return
        if (e.button > 0 || e.isPrimary === false) return
        const pointerId = e.pointerId ?? -1
        if (gesture.current) {
          // A second modality cannot take ownership of a live gesture.
          e.preventDefault()
          ignoredPointer.current = { id: pointerId, block: 'all' }
          return
        }
        // A fresh press proves the previous pointer gesture has ended, even if
        // its terminal event was lost while focus or capture changed.
        ignoredPointer.current = undefined
        gesture.current = { kind: 'pointer', id: pointerId, start: value, value, revision: capture() }
        e.currentTarget.setPointerCapture?.(pointerId)
      }}
      onPointerMove={e => {
        const pointerId = e.pointerId ?? -1
        if (ignoredPointer.current?.id === pointerId) ignoredPointer.current.block = 'all'
        else if (gesture.current?.kind === 'pointer' && gesture.current.id === pointerId) {
          gesture.current.keyBlocked = false
          if (ignoredPointer.current) ignoredPointer.current.block = 'none'
        }
      }}
      onPointerUp={e => {
        const pointerId = e.pointerId ?? -1
        finish('pointer', pointerId)
        if (ignoredPointer.current?.id === pointerId) ignoredPointer.current = undefined
      }}
      onPointerCancel={e => {
        const pointerId = e.pointerId ?? -1
        finish('pointer', pointerId, true)
        // Cancel is terminal; no pointerup is required to resume assistive input.
        if (ignoredPointer.current?.id === pointerId) ignoredPointer.current = undefined
      }}
      onLostPointerCapture={e => {
        const pointerId = e.pointerId ?? -1
        if (gesture.current?.kind === 'pointer' && gesture.current.id === pointerId) {
          finish('pointer', pointerId, true)
          // A standalone change without further motion can still come from AT.
          ignoredPointer.current = { id: pointerId, block: 'input' }
        }
      }}
      onFocus={() => {
        if (ignoredPointer.current) ignoredPointer.current.block = 'none'
      }}
      onKeyDown={e => {
        if (!keyboardAdjustmentKeys.has(e.key)) return
        if (lockedRef.current) return
        if (gesture.current?.kind === 'pointer') {
          e.preventDefault()
          gesture.current.keyBlocked = true
          return
        }
        if (ignoredPointer.current) ignoredPointer.current.block = 'none'
        if (gesture.current?.kind === 'keyboard') return
        gesture.current = { kind: 'keyboard', id: 0, start: value, value, revision: capture() }
      }}
      onKeyUp={e => {
        if (!keyboardAdjustmentKeys.has(e.key)) return
        if (gesture.current?.kind === 'pointer') gesture.current.keyBlocked = false
        if (gesture.current?.kind === 'keyboard') finish('keyboard')
      }}
      onBlur={() => {
        // A lost pointer focus cancels a partial drag. A keyboard adjustment is
        // complete on blur, so save its last previewed value.
        if (gesture.current?.kind === 'pointer') {
          const pointerId = gesture.current.id
          finish('pointer', pointerId, true)
          ignoredPointer.current = { id: pointerId, block: 'all' }
        }
        else if (gesture.current?.kind === 'keyboard') finish('keyboard')
      }}
      onChange={e => {
        const next = e.currentTarget.valueAsNumber
        if (lockedRef.current) { cancelGesture(); return }
        const block = ignoredPointer.current?.block
        if (block === 'all' || (block === 'input' && e.nativeEvent.type === 'input')) return
        const drag = gesture.current
        if (drag?.keyBlocked) return
        if (!drag) {
          if (next !== value) void commit(next, capture())
          return
        }
        if (next === drag.value) return
        drag.value = next
        setDraft(next)
        drag.restore = preview?.(next)
        notifyGesture(true)
      }} />
  </label>
}
