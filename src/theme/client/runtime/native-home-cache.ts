/** Native Home cache: list-ready snapshots own all records; browser data never owns a Session. */
import { HomeStudioStorage } from './home-studio-storage.ts'
import { buildNativeUsageRecords, type NativeUsageList } from './native-task-usage.ts'
import { isPlainObject, type SessionDailyModelRollup } from './usage-core.ts'
import type { UsageCollectorSnapshot } from './usage-collector.ts'

export const NATIVE_HOME_CACHE_KEY = 'dsh:prism:usageRollup:v1'

export interface NativeHomeList extends NativeUsageList {
  phase: string
}

interface CacheStore {
  readFull(): Promise<string | null>
  save(records: Iterable<readonly [string, SessionDailyModelRollup]>): void
  close(): void
}

interface NativeHomeCacheOptions {
  getList(): NativeHomeList
  getActiveCwd(): string | undefined
  /** Explicit public Harness scope boundary when the host provides one. */
  getScopeKey?(): string | undefined
  /** Presentation opt-in gates browser IO; native usage remains available for telemetry. */
  isCacheEnabled?(): boolean
  storage?: Pick<Storage, 'getItem' | 'setItem'> | undefined
  /** Defaults to the private browser cache. A seam for deterministic lifetime/storage tests. */
  cache?: CacheStore | undefined
}

function failureMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim() !== '') return error.message
  if (typeof error === 'string' && error.trim() !== '') return error
  return fallback
}

function isOfflinePhase(phase: string): boolean {
  return phase === 'error' || phase === 'failed' || phase === 'offline' || phase === 'disconnected'
}

/** Compare parsed JSON only; every accepted scalar/field is corroborated by the native mapper. */
function sameValue(value: unknown, expected: unknown): boolean {
  if (Object.is(value, expected)) return true
  if (Array.isArray(expected)) return Array.isArray(value) && value.length === expected.length
    && expected.every((item, index) => sameValue(value[index], item))
  if (!isPlainObject(value) || !isPlainObject(expected)) return false
  const keys = Object.keys(expected)
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key) && sameValue(value[key], expected[key]))
}

/**
 * Reuse the native projection normalization and accept only exactly matching rows.
 * Returning the native-normalized object also prevents untrusted fields/prototypes
 * from escaping. Unknown identities/projections are never filled from browser data.
 */
export function normalizeNativeHomeCache(raw: string | null, list: NativeHomeList): SessionDailyModelRollup[] {
  if (!raw || list.phase !== 'loading') return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isPlainObject(parsed)) return []
    return buildNativeUsageRecords(list).filter(record => {
      if (!Object.hasOwn(list.byId, record.sessionId)) return false
      const row = list.byId[record.sessionId]
      // No catalog-only or untimestamped identity, missing workspace identity,
      // or absent numeric projection may authorize cached quantities.
      if (!row || typeof row.updatedAt !== 'number' || !Number.isFinite(row.updatedAt) || row.updatedAt <= 0
        || typeof row.cwd !== 'string' || !row.cwd || record.usageObservation?.tokens == null) return false
      return Object.hasOwn(parsed, record.sessionId) && sameValue(parsed[record.sessionId], record)
    })
  } catch { return [] }
}

/** Actual native list integration, intentionally independent of the history RPC collector. */
export class NativeHomeUsageCache {
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | undefined
  private readonly cache: CacheStore
  private readonly listeners = new Set<() => void>()
  private snapshot: UsageCollectorSnapshot = {
    records: [], activeCwd: '', loading: true, quotaLoading: false, quotaSnapshot: null, lastUpdatedAt: 0,
    freshness: 'initial', error: null, persistenceError: null,
  }
  private disposed = false
  private sequence = 0
  private reading: Promise<void> | null = null
  private full: string | null = null
  private fullLocal: string | null = null
  private read = false
  private saved: string | null = null
  private scopeKey: string | undefined
  private hasAuthoritativeSnapshot = false

  constructor(private readonly options: NativeHomeCacheOptions) {
    if (options.storage !== undefined) this.storage = options.storage
    else {
      try { this.storage = globalThis.localStorage } catch { /* private browser storage */ }
    }
    this.cache = options.cache ?? new HomeStudioStorage(this.storage, NATIVE_HOME_CACHE_KEY)
    this.scopeKey = options.getScopeKey?.()
  }

  getSnapshot = (): UsageCollectorSnapshot => this.snapshot

  subscribe = (listener: () => void): (() => void) => {
    if (this.disposed) return () => {}
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private publish(patch: Partial<UsageCollectorSnapshot>): void {
    this.snapshot = { ...this.snapshot, activeCwd: this.options.getActiveCwd() ?? '', ...patch }
    for (const listener of this.listeners) listener()
  }

  private clearHydration(): void {
    this.full = null
    this.fullLocal = null
    this.read = false
    this.reading = null
  }

  private publishListFailure(phase: string, clearPersistenceError = false, clearSnapshot = false): void {
    this.sequence++
    this.clearHydration()
    this.publish({
      ...clearSnapshot ? { records: [], lastUpdatedAt: 0 } : {},
      loading: false,
      freshness: isOfflinePhase(phase) ? 'offline' : 'stale',
      error: isOfflinePhase(phase) ? 'Usage list unavailable' : `Usage list is ${phase || 'unavailable'}`,
      ...clearPersistenceError ? { persistenceError: null } : {},
    })
  }

  private local(): string | null {
    try { return this.storage?.getItem(NATIVE_HOME_CACHE_KEY) ?? null } catch { return null }
  }

  /** Called by existing list/current subscriptions; never sends a native RPC or mutates native state. */
  sync = (): void => {
    if (this.disposed) return
    const list = this.options.getList()
    const scopeKey = this.options.getScopeKey?.()
    const scopeChanged = scopeKey !== this.scopeKey
    if (scopeChanged) {
      this.scopeKey = scopeKey
      this.sequence++
      this.clearHydration()
      this.saved = null
      this.hasAuthoritativeSnapshot = false
    }
    const cacheEnabled = this.options.isCacheEnabled?.() !== false
    if (!cacheEnabled) {
      this.sequence++
      this.clearHydration()
      this.saved = null
      // Turning off presentation/cache does not turn off native telemetry.
      if (list.phase === 'ready') {
        this.hasAuthoritativeSnapshot = true
        this.publish({
          records: buildNativeUsageRecords(list), loading: false, lastUpdatedAt: Date.now(),
          freshness: 'live', error: null, persistenceError: null,
        })
      } else if (list.phase === 'loading') {
        const records = this.hasAuthoritativeSnapshot ? this.snapshot.records : buildNativeUsageRecords(list)
        this.publish({
          records,
          loading: true,
          lastUpdatedAt: this.hasAuthoritativeSnapshot ? this.snapshot.lastUpdatedAt : 0,
          freshness: this.hasAuthoritativeSnapshot && this.snapshot.freshness === 'live'
            ? 'live'
            : this.hasAuthoritativeSnapshot || records.length > 0 ? 'stale' : 'initial',
          error: scopeChanged ? null : this.snapshot.error,
          persistenceError: null,
        })
      } else {
        this.publishListFailure(list.phase, true, scopeChanged)
      }
      return
    }
    if (list.phase === 'ready') {
      const sequence = ++this.sequence
      this.clearHydration()
      const records = buildNativeUsageRecords(list)
      this.hasAuthoritativeSnapshot = true
      // Replace, never merge: deleted/changed/zero-use native records retire cached quantities.
      this.publish({
        records, loading: false, lastUpdatedAt: Date.now(),
        freshness: 'live', error: null,
      })
      if (this.disposed || sequence !== this.sequence || this.options.isCacheEnabled?.() === false) return
      const serialized = JSON.stringify(records)
      if (serialized !== this.saved) {
        try {
          this.cache.save(records.map(record => [record.sessionId, record] as const))
          if (!this.disposed && sequence === this.sequence) {
            this.saved = serialized
            if (this.snapshot.persistenceError != null) this.publish({ persistenceError: null })
          }
        } catch (error) {
          if (!this.disposed && sequence === this.sequence) {
            this.publish({ persistenceError: failureMessage(error, 'Usage cache could not be saved') })
          }
        }
      }
      return
    }
    if (list.phase !== 'loading') {
      this.publishListFailure(list.phase, false, scopeChanged)
      return
    }
    if (this.hasAuthoritativeSnapshot) {
      this.publish({
        loading: true,
        freshness: this.snapshot.freshness === 'live' ? 'live' : 'stale',
        error: scopeChanged ? null : this.snapshot.error,
      })
      return
    }
    const sequence = this.sequence
    const local = this.local()
    // A full-tier read must still belong to the local snapshot it was read against.
    const restored = normalizeNativeHomeCache(this.fullLocal === local ? this.full ?? local : local, list)
    this.publish({
      records: restored,
      loading: true,
      lastUpdatedAt: 0,
      freshness: restored.length > 0 ? 'stale' : 'initial',
      error: scopeChanged ? null : this.snapshot.error,
    })
    if (this.disposed || sequence !== this.sequence || this.options.isCacheEnabled?.() === false || this.read || this.reading) return
    const scopeAtRead = this.options.getScopeKey?.()
    const reading = this.cache.readFull().then(raw => {
      if (this.disposed || sequence !== this.sequence || this.options.isCacheEnabled?.() === false
        || this.options.getScopeKey?.() !== scopeAtRead) return
      this.read = true
      if (this.options.getList().phase !== 'loading' || this.local() !== local) return
      this.full = raw
      this.fullLocal = local
      // Re-read the current list and normalize again; it may have changed during IDB IO.
      const records = normalizeNativeHomeCache(raw ?? this.local(), this.options.getList())
      this.publish({
        records, loading: true, lastUpdatedAt: 0,
        freshness: records.length > 0 ? 'stale' : 'initial', error: this.snapshot.error,
      })
    }).catch((error: unknown) => {
      if (this.disposed || sequence !== this.sequence || this.options.isCacheEnabled?.() === false
        || this.options.getScopeKey?.() !== scopeAtRead) return
      this.publish({ persistenceError: failureMessage(error, 'Usage cache could not be read') })
    }).finally(() => {
      if (this.reading === reading) this.reading = null
    })
    this.reading = reading
  }

  /** Fence pending hydration on connection reset; no cached/native data is written or deleted. */
  reset(): void {
    if (this.disposed) return
    this.sequence++
    this.clearHydration()
    this.saved = null
    this.publish({ loading: false, freshness: 'offline', error: 'Connection reset' })
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.sequence++
    this.full = null
    this.fullLocal = null
    this.listeners.clear()
    this.cache.close()
  }
}
