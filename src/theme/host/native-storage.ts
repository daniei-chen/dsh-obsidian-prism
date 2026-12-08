import {
  isNativeStorageBytes,
  isNativeStorageId,
  isNativeStorageTimestamp,
  NATIVE_STORAGE_LIMITS,
  NATIVE_STORAGE_SCOPE,
  summarizeNativeStorage,
  type NativeStorageReadOptions,
  type NativeStorageResult,
  type NativeStorageSession,
  type NativeStorageSnapshot,
} from '../shared/native-storage.ts'

/**
 * Structural subset of the installed SessionPersistence API (0.2.2-rc.5).
 * Generic IDs preserve the native SessionId brand without importing the host runtime.
 * list/stat observe metadata only; inspect/open/read/flush/archive are deliberately absent.
 */
export interface NativeStoragePersistenceSnapshot<Id extends string = string> {
  readonly header: { readonly id: Id }
  readonly sizeBytes?: number
}

export interface NativeStoragePersistence<Id extends string = string> {
  list(options?: { readonly signal?: AbortSignal }): Promise<readonly NativeStoragePersistenceSnapshot<Id>[]>
  stat?(id: Id, options?: { readonly signal?: AbortSignal }): Promise<NativeStoragePersistenceSnapshot<Id> | undefined>
}

export interface NativeStorageServiceOptions {
  readonly cacheTtlMs?: number
  readonly maxSessions?: number
  readonly maxListEntries?: number
  readonly maxStatReads?: number
  readonly concurrency?: number
  readonly now?: () => number
}

interface Flight {
  readonly controller: AbortController
  promise: Promise<NativeStorageResult>
  readers: number
}

interface Candidate<Id extends string> {
  readonly id: Id
  bytes: number | null
  conflict: boolean
}

function limit(value: number | undefined, maximum: number, minimum = 1): number {
  return value !== undefined && Number.isSafeInteger(value) ? Math.max(minimum, Math.min(value, maximum)) : maximum
}

function cancelled(): DOMException {
  // Never propagate a backend error or a caller's potentially private signal.reason.
  return new DOMException('Storage snapshot cancelled', 'AbortError')
}

function check(signal?: AbortSignal): void {
  if (signal?.aborted) throw cancelled()
}

function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  return new Promise<T>((resolve, reject) => {
    const abort = () => { signal.removeEventListener('abort', abort); reject(cancelled()) }
    if (signal.aborted) { reject(cancelled()); return }
    signal.addEventListener('abort', abort, { once: true })
    void promise.then(value => {
      signal.removeEventListener('abort', abort)
      resolve(value)
    }, error => {
      signal.removeEventListener('abort', abort)
      reject(error)
    })
  })
}

/**
 * One service per injected, current-profile persistence instance. Construction is inert.
 * Native list has no pagination: its metadata allocation/I/O belongs to the backend;
 * the caps below bound plugin processing, retained rows, response size and extra stat I/O.
 */
export class NativeStorageService<Id extends string = string> {
  private readonly limits: { cacheTtlMs: number; maxSessions: number; maxListEntries: number; maxStatReads: number; concurrency: number }
  private readonly now: () => number
  private cache: NativeStorageSnapshot | undefined
  private flight: Flight | undefined
  private disposed = false

  constructor(private readonly persistence: NativeStoragePersistence<Id>, options: NativeStorageServiceOptions = {}) {
    this.limits = {
      cacheTtlMs: limit(options.cacheTtlMs, NATIVE_STORAGE_LIMITS.cacheTtlMs, 0),
      maxSessions: limit(options.maxSessions, NATIVE_STORAGE_LIMITS.maxSessions),
      maxListEntries: limit(options.maxListEntries, NATIVE_STORAGE_LIMITS.maxListEntries),
      maxStatReads: limit(options.maxStatReads, NATIVE_STORAGE_LIMITS.maxStatReads, 0),
      concurrency: limit(options.concurrency, NATIVE_STORAGE_LIMITS.concurrency),
    }
    this.now = options.now ?? Date.now
  }

  async snapshot(options: NativeStorageReadOptions = {}): Promise<NativeStorageResult> {
    check(options.signal)
    if (this.disposed) return { ok: false, reason: 'unavailable' }
    let active = this.flight
    if (active?.controller.signal.aborted) {
      // A cancelled, uncooperative backend must drain before another scan starts.
      // Waiting callers remain cancellable and never resurrect the abandoned result.
      await abortable(active.promise.then(() => undefined, () => undefined), options.signal)
      return this.snapshot(options)
    }
    if (!active && !options.refresh && this.cache) {
      const time = this.now()
      if (time >= this.cache.sampledAt && time < this.cache.expiresAt) {
        return { ok: true, snapshot: this.cache, cached: true }
      }
    }
    active ??= this.start()
    active.readers++
    const signal = options.signal
      ? AbortSignal.any([options.signal, active.controller.signal]) : active.controller.signal
    try {
      return await abortable(active.promise, signal)
    } finally {
      active.readers--
      if (active.readers === 0 && this.flight === active) active.controller.abort()
    }
  }

  dispose(): void {
    this.disposed = true
    this.cache = undefined
    this.flight?.controller.abort()
  }

  private start(): Flight {
    const controller = new AbortController()
    // Defer I/O until the first reader has subscribed (also handles immediate abort).
    const promise: Promise<NativeStorageResult> = Promise.resolve().then(() => this.collect(controller.signal)).then(snapshot => {
      check(controller.signal)
      this.cache = snapshot
      return { ok: true, snapshot, cached: false } as const
    }).catch((): NativeStorageResult => {
      check(controller.signal)
      return { ok: false, reason: 'read-failed' }
    }).finally(() => {
      if (this.flight === active) this.flight = undefined
    })
    const active: Flight = { controller, promise, readers: 0 }
    this.flight = active
    // All readers may cancel before a backend which ignores AbortSignal eventually settles.
    void active.promise.catch(() => {})
    return active
  }

  private async list(signal: AbortSignal) {
    check(signal)
    const observed = await this.persistence.list({ signal })
    check(signal)
    if (!Array.isArray(observed)) throw new Error('Storage metadata unavailable')
    // Array.isArray narrows readonly arrays to any[]; restore the declared native ID brand.
    const listed: readonly NativeStoragePersistenceSnapshot<Id>[] = observed
    const candidates = new Map<Id, Candidate<Id>>()
    let scannedCount = 0
    let duplicateCount = 0
    let invalidCount = 0
    let truncated = false
    const end = Math.min(listed.length, this.limits.maxListEntries)
    for (let index = 0; index < end; index++) {
      check(signal)
      const item = listed[index]
      scannedCount++
      const id = item?.header?.id
      if (!isNativeStorageId(id)) { invalidCount++; continue }
      const bytes = isNativeStorageBytes(item.sizeBytes) ? item.sizeBytes : null
      const previous = candidates.get(id)
      if (previous) {
        duplicateCount++
        if (!previous.conflict && previous.bytes === null) previous.bytes = bytes
        else if (bytes !== null && previous.bytes !== bytes) {
          previous.bytes = null
          previous.conflict = true
        }
      } else {
        if (candidates.size >= this.limits.maxSessions) { truncated = true; break }
        candidates.set(id, { id, bytes, conflict: false })
      }
    }
    return {
      candidates: [...candidates.values()],
      listedCount: listed.length,
      scannedCount,
      duplicateCount,
      invalidCount,
      truncated: truncated || scannedCount < listed.length,
    }
  }

  private async collect(signal: AbortSignal): Promise<NativeStorageSnapshot> {
    const { candidates, ...counts } = await this.list(signal)
    check(signal)
    const pending = this.persistence.stat
      ? candidates.filter(item => item.bytes === null).slice(0, this.limits.maxStatReads) : []
    let cursor = 0
    let statCount = 0
    await Promise.allSettled(Array.from({ length: Math.min(pending.length, this.limits.concurrency) }, async () => {
      while (cursor < pending.length) {
        check(signal)
        const item = pending[cursor++]!
        statCount++
        try {
          const snapshot = await this.persistence.stat!(item.id, { signal })
          check(signal)
          if (snapshot?.header?.id === item.id && isNativeStorageBytes(snapshot.sizeBytes)) item.bytes = snapshot.sizeBytes
        } catch {
          // A vanished file, pending session or unsupported size stays unknown, never zero.
          check(signal)
        }
      }
    }))
    check(signal)
    const sessions: readonly NativeStorageSession[] = Object.freeze(candidates.map(({ id, bytes }) => Object.freeze({ id, bytes })))
    const summary = summarizeNativeStorage(sessions)
    // Dropped metadata cannot prove an empty total, even if no valid row was retained.
    const knownBytes = summary.knownCount === 0 && (counts.invalidCount > 0 || counts.truncated) ? null : summary.knownBytes
    const sampledAt = this.now()
    if (!isNativeStorageTimestamp(sampledAt) || !isNativeStorageTimestamp(sampledAt + this.limits.cacheTtlMs)) {
      throw new Error('Storage sample clock unavailable')
    }
    return Object.freeze({
      scope: NATIVE_STORAGE_SCOPE,
      sampledAt,
      expiresAt: sampledAt + this.limits.cacheTtlMs,
      sessions,
      ...summary,
      knownBytes,
      ...counts,
      statCount,
    })
  }
}
