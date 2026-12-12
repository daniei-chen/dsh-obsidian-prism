// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildHomeStudioCache, HOME_STUDIO_CACHE_DB, HOME_STUDIO_LOCAL_CHAR_BUDGET, HomeStudioStorage } from '../src/theme/client/runtime/home-studio-storage.ts'
import { buildSummaryFallbackRollup, aggregateUsageRollup, type SessionDailyModelRollup } from '../src/theme/client/runtime/usage-core.ts'
import { UsageCollector, USAGE_CACHE_STORAGE_KEY } from '../src/theme/client/runtime/usage-collector.ts'

const NOW = new Date(2026, 11, 12, 12).getTime()
function record(id: string, subagent = false): SessionDailyModelRollup {
  const rec = buildSummaryFallbackRollup({ sessionId: id, updatedAt: NOW, cwd: 'c:/native',
    projections: { values: { tokenUsage: { uncachedInputTokens: 60, outputTokens: 10, cacheReadTokens: 40, cacheWriteTokens: 0 } } } })!
  return { ...rec, subagent, historySeq: 3, historyVersion: 3, historyModel: `native-${id}` }
}
function memoryLocal() {
  const values = new Map<string, string>()
  return { values, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
}

/** Async transaction fake with upgrade, commit/abort and delayed-read control. */
function memoryIdb() {
  const values = new Map<string, unknown>()
  const databases: string[] = []
  let delayRead = false, failWrite = false
  const reads: Array<() => void> = []
  const factory = { open: (name: string) => {
    databases.push(name)
    const req: any = {}
    const db = {
      objectStoreNames: { contains: () => true }, createObjectStore: vi.fn(), close: vi.fn(), onversionchange: null,
      transaction: () => {
        const tx: any = { abort: () => tx.onabort?.() }
        tx.objectStore = () => ({
          get: (key: string) => {
            const get: any = {}
            const run = () => { get.result = structuredClone(values.get(key)); get.onsuccess?.(); tx.oncomplete?.() }
            if (delayRead) reads.push(run); else queueMicrotask(run)
            return get
          },
          put: (value: unknown, key: string) => {
            const put: any = {}
            queueMicrotask(() => {
              if (failWrite) { tx.onabort?.(); return }
              values.set(key, structuredClone(value)); put.result = key; tx.oncomplete?.()
            })
            return put
          },
        })
        return tx
      },
    }
    queueMicrotask(() => { req.result = db; req.onupgradeneeded?.(); req.onsuccess?.() })
    return req
  } } as unknown as IDBFactory
  return { factory, values, databases, reads, setDelayRead: (value: boolean) => { delayRead = value }, setFailWrite: (value: boolean) => { failWrite = value } }
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks() })

describe('native Home Studio cache tiers', () => {
  it('bounds the local payload while retaining exact native full records, special IDs and main-session priority', () => {
    const entries = Array.from({ length: 1200 }, (_, i) => [String(i), { ...record(String(i), i >= 300), updatedAt: NOW + i }] as const)
    entries[0] = ['__proto__', record('__proto__')] as const
    const payload = buildHomeStudioCache(entries)
    expect(payload.local.length).toBeLessThanOrEqual(HOME_STUDIO_LOCAL_CHAR_BUDGET)
    const full = JSON.parse(payload.full)
    expect(Object.keys(full)).toHaveLength(600)
    expect(Object.values(full).filter((r: any) => !r.subagent)).toHaveLength(300)
    expect(full.__proto__.sessionId).toBe('__proto__')
    expect(full.__proto__).toEqual(entries[0]![1])
    expect(Object.values(JSON.parse(payload.local))).toEqual(expect.arrayContaining([expect.objectContaining({ historyVersion: 3, historySeq: 3 })]))
    expect(Object.values(full).some((r: any) => r.sessionId.startsWith('__ag_cold__:'))).toBe(false)
  })

  it('does not mutate live records or let one enormous record displace all hot entries', () => {
    const huge = { ...record('huge'), historyModel: 'native'.repeat(30_000), updatedAt: NOW + 1 }
    const small = record('small')
    const entries = new Map([['huge', huge], ['small', small]])
    const payload = buildHomeStudioCache(entries)
    expect(JSON.parse(payload.local)).toEqual({ small })
    expect(JSON.parse(payload.full)).toEqual({ huge, small })
    expect(entries.get('huge')).toBe(huge)
    expect(entries.size).toBe(2)
  })

  it('recovers a complete bounded record set from IDB after local hot-tier reload, preserving totals and checkpoints', async () => {
    const ls = memoryLocal(), idb = memoryIdb()
    const records = new Map(Array.from({ length: 400 }, (_, i) => [String(i), record(String(i))]))
    const first = new HomeStudioStorage(ls, 'usage', () => idb.factory)
    first.save(records); await first.settled(); first.close()
    const hot = JSON.parse(ls.getItem('usage')!)
    expect(Object.keys(hot).length).toBeLessThan(400)
    const second = new HomeStudioStorage(ls, 'usage', () => idb.factory)
    const restored = JSON.parse((await second.readFull())!)
    expect(restored).toEqual(Object.fromEntries(records))
    expect(aggregateUsageRollup(Object.values(restored))).toMatchObject({ tokens: 44_000, sessions: 400 })
    expect(idb.databases.every(name => name === HOME_STUDIO_CACHE_DB)).toBe(true)
    second.close()
  })

  it('preserves queued newest writes on retirement and rejects full tiers for a different or cleared local snapshot', async () => {
    const ls = memoryLocal(), idb = memoryIdb(), cache = new HomeStudioStorage(ls, 'usage', () => idb.factory)
    cache.save([['old', record('old')]]); cache.save([['new', record('new')]]); cache.close(); await cache.settled()
    const next = new HomeStudioStorage(ls, 'usage', () => idb.factory)
    expect(JSON.parse((await next.readFull())!)).toHaveProperty('new')
    ls.setItem('usage', '{}')
    expect(await next.readFull()).toBeNull()
    ls.values.clear()
    expect(await next.readFull()).toBeNull()
    next.close()
  })

  it('uses IDB after denied local writes, and tolerates missing/throwing/aborted IDB without mutating data', async () => {
    const idb = memoryIdb(), ls = { getItem: () => null, setItem: () => { throw new Error('denied') } }
    const cache = new HomeStudioStorage(ls, 'usage', () => idb.factory)
    cache.save([['native', record('native')]]); await cache.settled()
    expect(JSON.parse((await cache.readFull())!)).toHaveProperty('native')
    idb.setFailWrite(true)
    cache.save([['later', record('later')]]); await cache.settled()
    expect(JSON.parse((await cache.readFull())!)).toHaveProperty('native')
    cache.close()
    for (const getIdb of [() => undefined, () => { throw new Error('security') }]) {
      const local = memoryLocal(), unavailable = new HomeStudioStorage(local, 'usage', getIdb)
      unavailable.save([['native', record('native')]])
      await unavailable.settled()
      expect(await unavailable.readFull()).toBeNull()
      expect(JSON.parse(local.getItem('usage')!)).toHaveProperty('native')
      unavailable.close()
    }
  })

  it('times out a blocked open and closes a late successful handle', async () => {
    vi.useFakeTimers()
    const req: any = {}, db = { close: vi.fn() }
    const cache = new HomeStudioStorage(memoryLocal(), 'usage', () => ({ open: () => req }) as unknown as IDBFactory)
    const pending = cache.readFull()
    await vi.advanceTimersByTimeAsync(2500)
    expect(await pending).toBeNull()
    req.result = db; req.onsuccess()
    expect(db.close).toHaveBeenCalledOnce()
    cache.close()
  })

  it('hydrates through the real collector even offline, then saves only cache state through native refresh', async () => {
    const ls = memoryLocal(), idb = memoryIdb()
    vi.stubGlobal('indexedDB', idb.factory)
    const writer = new HomeStudioStorage(ls, USAGE_CACHE_STORAGE_KEY)
    const records = new Map(Array.from({ length: 400 }, (_, i) => [String(i), record(String(i))]))
    writer.save(records); await writer.settled(); writer.close()
    const collector = new UsageCollector({ storage: ls, getConnection: () => undefined, getSessions: () => undefined, getWorkspaces: () => undefined })
    expect(collector.getSnapshot().records.length).toBeLessThan(400)
    await collector.refresh()
    expect(collector.getSnapshot().records).toHaveLength(400)
    expect(aggregateUsageRollup(collector.getSnapshot().records).tokens).toBe(44_000)
    collector.destroy()
    expect([...ls.values.keys()]).toEqual([USAGE_CACHE_STORAGE_KEY])
  })

  it('does not publish late hydration after disabling the collector', async () => {
    const ls = memoryLocal(), idb = memoryIdb()
    vi.stubGlobal('indexedDB', idb.factory)
    idb.setDelayRead(true)
    const collector = new UsageCollector({ storage: ls, getConnection: () => undefined, getSessions: () => undefined, getWorkspaces: () => undefined })
    const pending = collector.refresh()
    await vi.waitFor(() => { expect(idb.reads).toHaveLength(1) })
    collector.setEnabled(false)
    const notify = vi.fn(), release = collector.subscribe(notify)
    idb.reads.shift()!(); await pending
    expect(notify).not.toHaveBeenCalled()
    release(); collector.destroy()
  })
})
