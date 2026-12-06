// SPDX-License-Identifier: GPL-3.0-only
/** Metric parsing and block order adapted from RMvdesi/obsidian-prism at
 * f9294d6bb617ed45a1830b441ac5e1ca2795d6b7, vendor/pulse-dashboard/
 * telemetry-speed-card.js and vendor/prism-dock/dock-tab-workspace.js. */

export const TELEMETRY_METRIC_KEYS = ['auto', 'five', 'week', 'speed', 'ttft', 'cache', 'tokens', 'context'] as const
export type TelemetryMetricKey = typeof TELEMETRY_METRIC_KEYS[number]
export const TELEMETRY_BLOCK_IDS = ['ctx', 'perf', 'quota'] as const
export type TelemetryBlockId = typeof TELEMETRY_BLOCK_IDS[number]
const metricKeys = new Set<string>(TELEMETRY_METRIC_KEYS)

/** Original upstream parsing/default semantics, with types at the native boundary. */
export function parseTelemetryMetrics(raw: unknown): Set<TelemetryMetricKey> | null {
  if (raw == null) return null
  const parts = typeof raw === 'string' ? (raw.trim() ? raw.split(',') : null)
    : Array.isArray(raw) ? raw : raw instanceof Set ? [...raw] : null
  if (!parts) return null
  const result = new Set<TelemetryMetricKey>()
  for (const value of parts) {
    if (typeof value !== 'string') continue
    const key = value.trim().toLowerCase()
    if (metricKeys.has(key)) result.add(key as TelemetryMetricKey)
  }
  return result.size ? result : null
}

export function resolveTelemetryMetrics(raw: unknown, quotaMode: 'compact' | 'both'): Set<TelemetryMetricKey> {
  return parseTelemetryMetrics(raw) ?? new Set(quotaMode === 'both'
    ? ['five', 'week', 'speed', 'cache', 'context'] : ['auto', 'speed', 'cache', 'context'])
}

/** Bounded canonical storage; empty means upstream defaults, not no metrics. */
export function sanitizeTelemetryMetrics(raw: unknown): string | undefined {
  if (typeof raw !== 'string' && !Array.isArray(raw)) return undefined
  if (typeof raw === 'string' && raw.length > 128 || Array.isArray(raw) && raw.length > 16) return undefined
  if (raw === '' || Array.isArray(raw) && raw.length === 0) return ''
  const parsed = parseTelemetryMetrics(raw)
  return parsed ? TELEMETRY_METRIC_KEYS.filter(key => parsed.has(key)).join(',') : undefined
}

/** Upstream order: retain known unique entries, then append every omitted block. */
export function resolveTelemetryBlockOrder(raw: unknown): TelemetryBlockId[] {
  const parts = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : []
  const result: TelemetryBlockId[] = []
  for (const entry of parts) {
    if (typeof entry !== 'string') continue
    const key = entry.trim().toLowerCase() as TelemetryBlockId
    if (TELEMETRY_BLOCK_IDS.includes(key) && !result.includes(key)) result.push(key)
  }
  for (const key of TELEMETRY_BLOCK_IDS) if (!result.includes(key)) result.push(key)
  return result
}

export function sanitizeTelemetryBlockOrder(raw: unknown): string | undefined {
  if (typeof raw !== 'string' && !Array.isArray(raw)) return undefined
  if (typeof raw === 'string' && raw.length > 128 || Array.isArray(raw) && raw.length > 16) return undefined
  const ordered = resolveTelemetryBlockOrder(raw)
  return ordered.every((key, index) => key === TELEMETRY_BLOCK_IDS[index]) ? '' : ordered.join(',')
}
