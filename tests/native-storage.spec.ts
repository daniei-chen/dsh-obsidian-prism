import { describe, expect, it, vi } from 'vitest'
import { NativeStorageService, type NativeStoragePersistence, type NativeStoragePersistenceSnapshot } from '../src/theme/host/native-storage.ts'
import { isNativeStorageResult, NATIVE_STORAGE_LIMITS, type NativeStorageResult, type NativeStorageSnapshot } from '../src/theme/shared/native-storage.ts'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

function row(id: string, sizeBytes?: number): NativeStoragePersistenceSnapshot {
  return { header: { id }, ...(sizeBytes === undefined ? {} : { sizeBytes }) }
}

function sample(result: NativeStorageResult): NativeStorageSnapshot {
  expect(result.ok).toBe(true)
  expect(isNativeStorageResult(result)).toBe(true)
  if (!result.ok) throw new Error('Expected a storage sample')
  return result.snapshot
}

describe('read-only native storage snapshots', () => {
  it('is inert until requested, projects only id/bytes and distinguishes unknown from real zero', async () => {
    const secret = 'private-path-header-and-content'
    const safe = row('known', 1024)
    Object.defineProperty(safe, 'location', { get: () => { throw new Error(secret) } })
    Object.defineProperty(safe.header, 'cwd', { get: () => { throw new Error(secret) } })
    const list = vi.fn(async () => [safe, row('zero', 0), row('pending'), row('unsafe', Number.MAX_SAFE_INTEGER + 1),
      row('fraction', 1.5), row('negative', -1), row('nan', NaN), row('infinity', Infinity), row('known', 1024)])
    const persistence = { list, inspect: vi.fn(), open: vi.fn(), read: vi.fn(), flush: vi.fn(), archive: vi.fn(), delete: vi.fn() }
    const service = new NativeStorageService(persistence)
    expect(list).not.toHaveBeenCalled()
    const result = await service.snapshot()
    const value = sample(result)
    expect(value).toMatchObject({ knownCount: 2, unknownCount: 6, knownBytes: 1024, maxBytes: 1024, duplicateCount: 1, truncated: false, statCount: 0 })
    expect(value.sessions.find(item => item.id === 'zero')?.bytes).toBe(0)
    expect(value.sessions.find(item => item.id === 'pending')?.bytes).toBeNull()
    expect(value.sessions.every(item => Object.keys(item).sort().join(',') === 'bytes,id')).toBe(true)
    expect(JSON.stringify(result)).not.toMatch(/location|cwd|revision|header|private-path|content/)
    for (const key of ['inspect', 'open', 'read', 'flush', 'archive', 'delete'] as const) expect(persistence[key]).not.toHaveBeenCalled()
    expect(Object.isFrozen(value)).toBe(true)
    expect(Object.isFrozen(value.sessions)).toBe(true)
    expect(value.sessions.every(Object.isFrozen)).toBe(true)
  })

  it('reports an empty listing as zero, and all-unknown or invalid-only listings as unknown', async () => {
    expect(sample(await new NativeStorageService({ list: async () => [] }).snapshot())).toMatchObject({ knownBytes: 0, maxBytes: null, unknownCount: 0 })
    expect(sample(await new NativeStorageService({ list: async () => [row('pending')] }).snapshot())).toMatchObject({ knownBytes: null, maxBytes: null, unknownCount: 1 })
    expect(sample(await new NativeStorageService({ list: async () => [row('D:\\private\\file', 100)] }).snapshot())).toMatchObject({ knownBytes: null, maxBytes: null, invalidCount: 1, sessions: [] })
  })

  it('fills missing sizes only with matching lightweight stats, bounded by concurrency and budget', async () => {
    const reads = new Map<string, ReturnType<typeof deferred<NativeStoragePersistenceSnapshot | undefined>>>()
    const twoStarted = deferred<void>()
    const thirdStarted = deferred<void>()
    let active = 0
    let maximum = 0
    const stat = vi.fn((id: string, options?: { signal?: AbortSignal }) => {
      expect(options?.signal).toBeInstanceOf(AbortSignal)
      const read = deferred<NativeStoragePersistenceSnapshot | undefined>()
      reads.set(id, read)
      maximum = Math.max(maximum, ++active)
      if (reads.size === 2) twoStarted.resolve()
      if (reads.size === 3) thirdStarted.resolve()
      return read.promise.finally(() => { active-- })
    })
    const service = new NativeStorageService({ list: async () => [row('known', 50), ...Array.from({ length: 6 }, (_, index) => row(`u${index}`))], stat },
      { maxStatReads: 3, concurrency: 2 })
    const pending = service.snapshot()
    await twoStarted.promise
    expect([...reads.keys()]).toEqual(['u0', 'u1'])
    reads.get('u0')!.resolve(row('u0', 0))
    await thirdStarted.promise
    reads.get('u1')!.resolve(row('wrong-id', 9999))
    reads.get('u2')!.reject(new Error('private path must not leave stat'))
    const result = sample(await pending)
    expect(maximum).toBe(2)
    expect(stat).toHaveBeenCalledTimes(3)
    expect(result).toMatchObject({ knownBytes: 50, maxBytes: 50, knownCount: 2, unknownCount: 5, statCount: 3 })
    expect(result.sessions.find(item => item.id === 'u0')?.bytes).toBe(0)
  })

  it('deduplicates IDs and treats conflicting duplicate sizes as unknown until a stat resolves them', async () => {
    const list = async () => [row('same', 10), row('same', 20), row('same', 10), row('missing'), row('missing', 7)]
    const unresolved = sample(await new NativeStorageService({ list }).snapshot())
    expect(unresolved.sessions).toEqual([{ id: 'same', bytes: null }, { id: 'missing', bytes: 7 }])
    expect(unresolved).toMatchObject({ duplicateCount: 3, knownBytes: 7, unknownCount: 1 })
    const stat = vi.fn(async (id: string) => row(id, 30))
    const resolved = sample(await new NativeStorageService({ list, stat }).snapshot())
    expect(stat).toHaveBeenCalledExactlyOnceWith('same', expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(resolved).toMatchObject({ knownBytes: 37, knownCount: 2, unknownCount: 0 })
  })

  it('marks list/retention caps as partial without counting omitted sessions as zero', async () => {
    const list = async () => [row('a', 1), row('b', 2), row('c', 4), row('d', 8)]
    const retained = sample(await new NativeStorageService({ list }, { maxSessions: 2 }).snapshot())
    expect(retained).toMatchObject({ knownBytes: 3, listedCount: 4, scannedCount: 3, truncated: true })
    expect(retained.sessions.map(item => item.id)).toEqual(['a', 'b'])
    const scanned = sample(await new NativeStorageService({ list }, { maxListEntries: 1 }).snapshot())
    expect(scanned).toMatchObject({ knownBytes: 1, listedCount: 4, scannedCount: 1, truncated: true })
    const invalid = sample(await new NativeStorageService({ list: async () => [row('bad/id', 900), row('a', 3), row('a', 3)] }).snapshot())
    expect(invalid).toMatchObject({ invalidCount: 1, duplicateCount: 1, knownBytes: 3 })
    expect(JSON.stringify(invalid)).not.toContain('bad/id')
  })

  it('keeps safe individual sizes and counts when their sum exceeds a safe integer', async () => {
    const value = sample(await new NativeStorageService({ list: async () => [row('huge', Number.MAX_SAFE_INTEGER), row('one', 1), row('unsafe', Number.MAX_SAFE_INTEGER + 1)] }).snapshot())
    expect(value).toMatchObject({ knownBytes: null, maxBytes: Number.MAX_SAFE_INTEGER, knownCount: 2, unknownCount: 1, overflow: true })
  })

  it('uses a TTL cache without timers, refreshes on demand, and never caches failures', async () => {
    let now = 1000
    const list = vi.fn(async () => [row('a', now)])
    const service = new NativeStorageService({ list }, { now: () => now, cacheTtlMs: 100 })
    const first = sample(await service.snapshot())
    now = 1099
    expect(await service.snapshot()).toEqual({ ok: true, cached: true, snapshot: first })
    expect(list).toHaveBeenCalledTimes(1)
    now = 1100
    expect(sample(await service.snapshot()).knownBytes).toBe(1100)
    expect(list).toHaveBeenCalledTimes(2)
    expect((await service.snapshot({ refresh: true })).ok).toBe(true)
    expect(list).toHaveBeenCalledTimes(3)
    now = 1050 // A clock rollback must not extend an old cache indefinitely.
    await service.snapshot()
    expect(list).toHaveBeenCalledTimes(4)
    const cancelled = new AbortController()
    cancelled.abort(new Error('secret cancellation reason'))
    await expect(service.snapshot({ signal: cancelled.signal })).rejects.toMatchObject({ name: 'AbortError', message: 'Storage snapshot cancelled' })
    expect(list).toHaveBeenCalledTimes(4)
    const failedList = vi.fn(async () => { throw new Error('private-location') })
    const failed = new NativeStorageService({ list: failedList })
    expect(await failed.snapshot()).toEqual({ ok: false, reason: 'read-failed' })
    expect(await failed.snapshot()).toEqual({ ok: false, reason: 'read-failed' })
    expect(failedList).toHaveBeenCalledTimes(2)
  })

  it('joins concurrent fresh/expired/forced requests, including force while cached data exists', async () => {
    let now = 1000
    const listing = deferred<readonly NativeStoragePersistenceSnapshot[]>()
    const list = vi.fn().mockResolvedValueOnce([row('old', 1)]).mockImplementation(() => listing.promise)
    const service = new NativeStorageService({ list }, { now: () => now, cacheTtlMs: 100 })
    await service.snapshot()
    now = 1100
    const requests = [service.snapshot(), service.snapshot(), service.snapshot({ refresh: true })]
    await Promise.resolve()
    expect(list).toHaveBeenCalledTimes(2)
    listing.resolve([row('new', 2)])
    const results = await Promise.all(requests)
    const value = sample(results[0]!)
    expect(results.every(result => result.ok && !result.cached && result.snapshot === value)).toBe(true)
    const fresh = deferred<readonly NativeStoragePersistenceSnapshot[]>()
    list.mockImplementation(() => fresh.promise)
    const forced = service.snapshot({ refresh: true })
    const join = service.snapshot()
    fresh.resolve([row('forced', 3)])
    expect(sample(await join)).toBe(sample(await forced))
    expect(list).toHaveBeenCalledTimes(3)
  })

  it('isolates cancellation of one reader and cancels underlying work only when all readers leave', async () => {
    const started = deferred<AbortSignal>()
    const listing = deferred<readonly NativeStoragePersistenceSnapshot[]>()
    const service = new NativeStorageService({ list: async options => { started.resolve(options!.signal!); return listing.promise } })
    const first = new AbortController()
    const second = new AbortController()
    const abandoned = service.snapshot({ signal: first.signal })
    const accepted = service.snapshot({ signal: second.signal })
    const backendSignal = await started.promise
    first.abort(new Error('private-reason'))
    await expect(abandoned).rejects.toMatchObject({ name: 'AbortError', message: 'Storage snapshot cancelled' })
    expect(backendSignal.aborted).toBe(false)
    listing.resolve([row('kept', 12)])
    expect(sample(await accepted).knownBytes).toBe(12)
    expect((await service.snapshot())).toMatchObject({ ok: true, cached: true })
  })

  it('cancels immediately but drains an uncooperative list before allowing another load', async () => {
    const started = deferred<AbortSignal>()
    const listing = deferred<readonly NativeStoragePersistenceSnapshot[]>()
    const list = vi.fn().mockImplementationOnce(async (options: { signal: AbortSignal }) => {
      started.resolve(options.signal)
      return listing.promise
    }).mockResolvedValue([row('new', 7)])
    const service = new NativeStorageService({ list })
    const owner = new AbortController()
    const abandoned = service.snapshot({ signal: owner.signal })
    const backend = await started.promise
    owner.abort()
    await expect(abandoned).rejects.toMatchObject({ name: 'AbortError' })
    expect(backend.aborted).toBe(true)
    const waitingOwner = new AbortController()
    const waiting = service.snapshot({ signal: waitingOwner.signal })
    waitingOwner.abort()
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
    const next = service.snapshot({ refresh: true })
    await Promise.resolve()
    expect(list).toHaveBeenCalledTimes(1)
    listing.resolve([row('abandoned', 999)])
    expect(sample(await next).sessions).toEqual([{ id: 'new', bytes: 7 }])
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('drains every active stat after cancellation and never starts the remaining stat queue', async () => {
    const started = deferred<void>()
    const slow = deferred<NativeStoragePersistenceSnapshot>()
    let calls = 0
    const stat = vi.fn(async (id: string, options?: { signal?: AbortSignal }) => {
      calls++
      if (calls === 2) started.resolve()
      if (id === 'slow') return slow.promise // Intentionally ignores cancellation.
      return new Promise<NativeStoragePersistenceSnapshot>((_, reject) => {
        options!.signal!.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })
      })
    })
    const list = vi.fn().mockResolvedValueOnce([row('fast-abort'), row('slow'), row('must-not-start')]).mockResolvedValue([row('next', 9)])
    const service = new NativeStorageService({ list, stat }, { concurrency: 2 })
    const owner = new AbortController()
    const result = service.snapshot({ signal: owner.signal })
    await started.promise
    owner.abort()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    const next = service.snapshot()
    await Promise.resolve()
    await Promise.resolve()
    expect(list).toHaveBeenCalledTimes(1)
    expect(stat).toHaveBeenCalledTimes(2)
    slow.resolve(row('slow', 800))
    expect(sample(await next).knownBytes).toBe(9)
    expect(list).toHaveBeenCalledTimes(2)
    expect(stat).toHaveBeenCalledTimes(2)
  })

  it('disposes service-scoped work and returns an unavailable result without later probing', async () => {
    const started = deferred<void>()
    const listing = deferred<readonly NativeStoragePersistenceSnapshot[]>()
    const list = vi.fn(async () => { started.resolve(); return listing.promise })
    const service = new NativeStorageService({ list })
    const result = service.snapshot()
    await started.promise
    service.dispose()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    expect(await service.snapshot()).toEqual({ ok: false, reason: 'unavailable' })
    listing.resolve([row('late', 100)])
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('preserves native-style branded ID signatures through the structural interface', async () => {
    type Id = string & { readonly nativeSessionId: unique symbol }
    const id = 'branded-session' as Id
    const persistence: NativeStoragePersistence<Id> = { list: async () => [{ header: { id } }], stat: async received => ({ header: { id: received }, sizeBytes: 4 }) }
    expect(sample(await new NativeStorageService(persistence).snapshot()).sessions).toEqual([{ id, bytes: 4 }])
  })

  it('validates the wire contract and rejects inconsistent, duplicate and unsafe payloads', async () => {
    const good = await new NativeStorageService({ list: async () => [row('known', 4), row('pending')] }).snapshot()
    const value = sample(good)
    const invalid = [
      null, { ok: true }, { ok: false, reason: 'private-error' },
      { ...good, snapshot: { ...value, knownBytes: 0 } },
      { ...good, snapshot: { ...value, unknownCount: 0 } },
      { ...good, snapshot: { ...value, sessions: [value.sessions[0], value.sessions[0]] } },
      { ...good, snapshot: { ...value, sessions: [{ id: 'unsafe', bytes: Number.MAX_SAFE_INTEGER + 1 }] } },
      { ...good, snapshot: { ...value, scannedCount: NATIVE_STORAGE_LIMITS.maxListEntries + 1 } },
      { ...good, snapshot: { ...value, sampledAt: Number.MAX_SAFE_INTEGER, expiresAt: Number.MAX_SAFE_INTEGER } },
    ]
    for (const entry of invalid) expect(isNativeStorageResult(entry)).toBe(false)
  })
})
