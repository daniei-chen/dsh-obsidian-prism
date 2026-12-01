/** Cache hit-rate labels shared by the dashboard and context telemetry. */

/**
 * Format a whole-percent cache hit rate, reserving `100%` for an exact ratio of one.
 * @param rate - Hit ratio in [0, 1], or null/undefined when input usage is unavailable.
 * @param unavailable - Existing caller label for unavailable or invalid ratios.
 * @returns Rounded percentage, `<100%` when rounding would hide misses, or the unavailable label.
 */
export function formatCacheHitRate(rate: number | null | undefined, unavailable = '—'): string {
  if (rate === null || rate === undefined || !Number.isFinite(rate) || rate < 0 || rate > 1) return unavailable
  const percent = Math.round(rate * 100)
  return rate < 1 && percent === 100 ? '<100%' : `${percent}%`
}
