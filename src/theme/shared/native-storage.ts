/** Read-only wire contract. No paths, headers, event data or write operations. */
export const NATIVE_STORAGE_SCOPE = 'current-profile-current-session-files' as const

export const NATIVE_STORAGE_LIMITS = Object.freeze({
  maxSessions: 5_000,
  maxListEntries: 10_000,
  maxStatReads: 128,
  concurrency: 4,
  maxIdLength: 256,
  cacheTtlMs: 30_000,
})

/** Advisory file-byte thresholds, unrelated to free space or archive savings. */
export const NATIVE_STORAGE_WARNING_BYTES = Object.freeze({ total: 1024 ** 3, session: 100 * 1024 ** 2 })

export interface NativeStorageSession {
  readonly id: string
  /** Missing, invalid, unsafe or unavailable sizes remain unknown, including pending sessions. */
  readonly bytes: number | null
}

export interface NativeStorageSummary {
  readonly knownCount: number
  readonly unknownCount: number
  /** Sum of known sizes only; null if all sizes are unknown or the sum overflows. */
  readonly knownBytes: number | null
  /** Largest known size; null when no size is known. Unknown sessions may be larger. */
  readonly maxBytes: number | null
  readonly overflow: boolean
}

export interface NativeStorageSnapshot extends NativeStorageSummary {
  readonly scope: typeof NATIVE_STORAGE_SCOPE
  readonly sampledAt: number
  readonly expiresAt: number
  readonly sessions: readonly NativeStorageSession[]
  /** Counts of raw list metadata, not a deduplicated full-profile session census. */
  readonly listedCount: number
  readonly scannedCount: number
  readonly duplicateCount: number
  readonly invalidCount: number
  readonly statCount: number
  /** The list processing or retained-session cap was reached. Totals cover only the sample. */
  readonly truncated: boolean
}

export type NativeStorageResult =
  | { readonly ok: true; readonly snapshot: NativeStorageSnapshot; readonly cached: boolean }
  | { readonly ok: false; readonly reason: 'disabled' | 'unavailable' | 'read-failed' }

export interface NativeStorageReadOptions {
  readonly signal?: AbortSignal
  /** Bypass a completed cache entry; still join any running scan. */
  readonly refresh?: boolean
}

export function isNativeStorageBytes(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function isNativeStorageTimestamp(value: unknown): value is number {
  return isNativeStorageBytes(value) && value <= 8_640_000_000_000_000
}

/** IDs stay opaque; never derive them from a location or a filename. */
export function isNativeStorageId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= NATIVE_STORAGE_LIMITS.maxIdLength
    && !/[/\\\u0000-\u001f\u007f]/.test(value)
}

export function summarizeNativeStorage(sessions: readonly NativeStorageSession[]): NativeStorageSummary {
  let knownCount = 0
  let total = 0
  let maxBytes: number | null = null
  let overflow = false
  for (const { bytes } of sessions) {
    if (!isNativeStorageBytes(bytes)) continue
    knownCount++
    maxBytes = maxBytes === null ? bytes : Math.max(maxBytes, bytes)
    if (total > Number.MAX_SAFE_INTEGER - bytes) overflow = true
    else if (!overflow) total += bytes
  }
  return {
    knownCount,
    unknownCount: sessions.length - knownCount,
    knownBytes: overflow || (knownCount === 0 && sessions.length > 0) ? null : total,
    maxBytes,
    overflow,
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** Reject malformed/unsafe payloads before the settings UI formats a value. */
export function isNativeStorageResult(value: unknown): value is NativeStorageResult {
  if (!record(value)) return false
  if (value.ok === false) return ['disabled', 'unavailable', 'read-failed'].includes(value.reason as string)
  if (value.ok !== true || typeof value.cached !== 'boolean' || !record(value.snapshot)) return false
  const sample = value.snapshot
  if (sample.scope !== NATIVE_STORAGE_SCOPE || !Array.isArray(sample.sessions)
    || sample.sessions.length > NATIVE_STORAGE_LIMITS.maxSessions
    || !isNativeStorageTimestamp(sample.sampledAt) || !isNativeStorageTimestamp(sample.expiresAt)
    || sample.expiresAt < sample.sampledAt || typeof sample.truncated !== 'boolean') return false
  const ids = new Set<string>()
  for (const entry of sample.sessions) {
    if (!record(entry) || !isNativeStorageId(entry.id) || ids.has(entry.id)
      || (entry.bytes !== null && !isNativeStorageBytes(entry.bytes))) return false
    ids.add(entry.id)
  }
  for (const key of ['listedCount', 'scannedCount', 'duplicateCount', 'invalidCount', 'statCount'] as const) {
    if (!isNativeStorageBytes(sample[key])) return false
  }
  const counts = sample as unknown as NativeStorageSnapshot
  if (counts.scannedCount > counts.listedCount || counts.scannedCount > NATIVE_STORAGE_LIMITS.maxListEntries
    || counts.scannedCount < counts.sessions.length + counts.duplicateCount + counts.invalidCount
    || counts.statCount > Math.min(counts.sessions.length, NATIVE_STORAGE_LIMITS.maxStatReads)
    || (!counts.truncated && counts.scannedCount !== counts.listedCount)) return false
  const summary = summarizeNativeStorage(counts.sessions)
  if (summary.knownCount === 0 && (counts.invalidCount > 0 || counts.truncated)) {
    return sample.knownBytes === null && (Object.keys(summary) as (keyof NativeStorageSummary)[])
      .filter(key => key !== 'knownBytes').every(key => sample[key] === summary[key])
  }
  return (Object.keys(summary) as (keyof NativeStorageSummary)[]).every(key => sample[key] === summary[key])
}
