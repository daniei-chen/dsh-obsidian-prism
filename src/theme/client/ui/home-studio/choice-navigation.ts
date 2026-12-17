export interface RovingChoiceKey {
  key: string
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  isComposing: boolean
  defaultPrevented: boolean
}

/**
 * Resolve one-axis roving focus for a group of toggle buttons.
 * Modified keys and IME composition stay with their native owners.
 */
export function nextRovingChoice(
  event: RovingChoiceKey,
  current: number,
  count: number,
  wrap = true,
): number | null {
  if (count <= 0 || current < 0 || current >= count) return null
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return null
  }
  if (event.key === 'Home') return 0
  if (event.key === 'End') return count - 1
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return null
  if (!wrap) {
    const next = current + (event.key === 'ArrowRight' ? 1 : -1)
    return next >= 0 && next < count ? next : null
  }
  return event.key === 'ArrowRight'
    ? (current + 1) % count
    : (current + count - 1) % count
}
