// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi / Obsidian Prism beta.10: dock-ui-kit.js:88–92 and dock-tab-wallpaper-optics.js:43,51.
// React's range onChange runs for every input. Keep pointer and keyboard gestures local until release.
import { useLayoutEffect, useRef, useState } from 'react'
import { MAX_WALLPAPER_EXPOSURE } from '../../shared/wallpaper-recipes.ts'
import type { PrismServiceRevisionBaseline } from '../runtime/service-settings-revisions.ts'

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
  preview?: ((opacity: number) => (() => void) | undefined) | undefined
  commit: (value: number, revision: PrismServiceRevisionBaseline) => Promise<void>
}

export function WallpaperOpacitySlider({ value, title, className, capture, preview, commit }: Props) {
  const gesture = useRef<Gesture | null>(null)
  // Native range input/change events carry no pointer ID. Remember the interrupted
  // pointer so a later move can be ignored even after focus or keyboard recovery.
  const ignoredPointer = useRef<{ id: number; block: 'all' | 'input' | 'none' }>()
  const [draft, setDraft] = useState<number>()
  const shown = draft ?? value
  const finish = (kind?: Gesture['kind'], pointerId?: number, cancelled = false) => {
    const drag = gesture.current
    if (!drag || (kind !== undefined && drag.kind !== kind)
      || (pointerId !== undefined && pointerId !== drag.id)) return
    gesture.current = null
    setDraft(undefined)
    if (cancelled || drag.start === drag.value) drag.restore?.()
    else void commit(drag.value, drag.revision).finally(drag.restore)
  }
  const keyboardAdjustmentKeys = new Set(['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'End', 'Home', 'PageDown', 'PageUp'])
  useLayoutEffect(() => () => {
    gesture.current?.restore?.()
    gesture.current = null
    ignoredPointer.current = undefined
  }, [])
  return <label className={className}>
    {`${title}: ${shown.toFixed(2)}`}
    <input type="range" min={0.05} max={MAX_WALLPAPER_EXPOSURE} step={0.01} value={shown}
      onPointerDown={e => {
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
      }} />
  </label>
}
