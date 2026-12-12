/** Motion follows visible window area, independently of pointer position and focus. */
export const MOTION_OCCLUSION_THRESHOLD = 0.8
export const MOTION_VISIBILITY_EVENT = 'dsh:prism:motion-visibility'
export const MOTION_OCCLUDED_ATTRIBUTE = 'data-prism-motion-occluded'

export interface WindowRect { x: number; y: number; width: number; height: number }
export type WindowVisibility = { available: true; coveredRatio: number; minimized: boolean }
  | { available: false }

/** Exact rectangle union, clipped to the target. Overlapping windows count once. */
export function coveredWindowRatio(target: WindowRect, covers: readonly WindowRect[]): number {
  if (![target.x, target.y, target.width, target.height].every(Number.isFinite)
    || target.width <= 0 || target.height <= 0) return 0
  const clipped = covers.flatMap(rect => {
    if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0) return []
    const x = Math.max(target.x, rect.x), y = Math.max(target.y, rect.y)
    const right = Math.min(target.x + target.width, rect.x + rect.width)
    const bottom = Math.min(target.y + target.height, rect.y + rect.height)
    return right > x && bottom > y ? [{ x, y, right, bottom }] : []
  })
  const edges = [...new Set(clipped.flatMap(rect => [rect.x, rect.right]))].sort((a, b) => a - b)
  let area = 0
  for (let index = 1; index < edges.length; index++) {
    const left = edges[index - 1]!, right = edges[index]!
    const intervals = clipped.filter(rect => rect.x < right && rect.right > left)
      .map(rect => [rect.y, rect.bottom] as const).sort((a, b) => a[0] - b[0])
    let height = 0, end = -Infinity
    for (const [top, bottom] of intervals) {
      height += Math.max(0, bottom - Math.max(top, end))
      end = Math.max(end, bottom)
    }
    area += (right - left) * height
  }
  return Math.max(0, Math.min(1, area / (target.width * target.height)))
}

/** Hidden/minimized pages still sleep when the platform cannot measure overlap. */
export function isPrismMotionSuspended(doc: Document | undefined): boolean {
  return doc?.hidden === true || doc?.documentElement.getAttribute(MOTION_OCCLUDED_ATTRIBUTE) === '1'
}
