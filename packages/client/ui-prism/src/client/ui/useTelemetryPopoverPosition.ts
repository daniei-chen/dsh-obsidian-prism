/** Viewport positioning and event cleanup for the portaled telemetry cards. */
import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react'

interface TelemetryPopoverOptions {
  open: boolean
  anchorRef: RefObject<HTMLElement | null>
  panelRef: RefObject<HTMLElement | null>
  /** Changes when the card or its display mode replaces the measured content. */
  layoutKey: string
}

/**
 * Right-align a telemetry card above its trigger, keeping 12px inside the visible viewport.
 * @param options - Mounted state, element refs, and content identity for immediate remeasurement.
 * @returns Fixed coordinates and size limits, or null until the mounted card is measured.
 */
export function useTelemetryPopoverPosition(options: TelemetryPopoverOptions): CSSProperties | null {
  const { open, anchorRef, panelRef, layoutKey } = options
  const [position, setPosition] = useState<CSSProperties | null>(null)

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null)
      return
    }
    const anchor = anchorRef.current
    const panel = panelRef.current
    if (anchor === null || panel === null) return

    const viewport = window.visualViewport
    const place = (): void => {
      const margin = 12
      const maxWidth = Math.max(0, (viewport?.width ?? window.innerWidth) - margin * 2)
      const maxHeight = Math.max(0, (viewport?.height ?? window.innerHeight) - margin * 2)
      const minLeft = (viewport?.offsetLeft ?? 0) + margin
      const minTop = (viewport?.offsetTop ?? 0) + margin
      // Resize can change wrapping before an observer tick, including when no observer exists.
      panel.style.maxWidth = `${maxWidth}px`
      panel.style.maxHeight = `${maxHeight}px`
      const trigger = anchor.getBoundingClientRect()
      const card = panel.getBoundingClientRect()
      const width = Math.min(card.width, maxWidth)
      const height = Math.min(card.height, maxHeight)
      const left = Math.max(minLeft, Math.min(trigger.right - width, minLeft + maxWidth - width))
      const top = Math.max(minTop, Math.min(trigger.top - height - 10, minTop + maxHeight - height))
      setPosition(previous => previous?.left === left && previous.top === top
        && previous.maxWidth === maxWidth && previous.maxHeight === maxHeight
        ? previous
        : { position: 'fixed', left, top, maxWidth, maxHeight })
    }

    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    viewport?.addEventListener('resize', place)
    viewport?.addEventListener('scroll', place)
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(place)
    observer?.observe(panel)
    observer?.observe(anchor)

    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      viewport?.removeEventListener('resize', place)
      viewport?.removeEventListener('scroll', place)
    }
  }, [open, anchorRef, panelRef, layoutKey])

  return position
}
