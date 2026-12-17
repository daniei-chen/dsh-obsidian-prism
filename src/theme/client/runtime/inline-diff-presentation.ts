/** Initial number of delivered diff rows shown without an explicit reveal action. */
export const INLINE_DIFF_PREVIEW_LINES = 120

/** Hard client-side ceiling for rendering rows returned by the host. */
export const INLINE_DIFF_MAX_CLIENT_LINES = 1200

/** A bounded view over the rows already delivered by the host. */
export interface InlineDiffWindow<T> {
  lines: readonly T[]
  hiddenDelivered: number
  remainingTotal: number
  canShowMore: boolean
}

function normalizedTotal(value: number | undefined, delivered: number): number {
  if (value === undefined || !Number.isFinite(value)) return delivered
  return Math.max(delivered, Math.max(0, Math.trunc(value)))
}

/**
 * Keep rendering work bounded and mirror the upstream 120-row first view.
 * This never asks the host to read or execute anything; it only reveals rows
 * that are already present in the current response.
 */
export function createInlineDiffWindow<T>(
  lines: readonly T[],
  expanded: boolean,
  totalLines?: number,
): InlineDiffWindow<T> {
  const delivered = lines.slice(0, INLINE_DIFF_MAX_CLIENT_LINES)
  const limit = expanded ? INLINE_DIFF_MAX_CLIENT_LINES : INLINE_DIFF_PREVIEW_LINES
  const visible = delivered.slice(0, limit)
  const total = normalizedTotal(totalLines, delivered.length)
  return {
    lines: visible,
    hiddenDelivered: delivered.length - visible.length,
    remainingTotal: Math.max(0, total - visible.length),
    canShowMore: !expanded && delivered.length > INLINE_DIFF_PREVIEW_LINES,
  }
}
