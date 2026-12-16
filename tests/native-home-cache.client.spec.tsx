// @vitest-environment jsdom
import { useSyncExternalStore } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativeHomeUsageCache, NATIVE_HOME_CACHE_KEY, normalizeNativeHomeCache, type NativeHomeList } from '../src/theme/client/runtime/native-home-cache.ts'
import { HomeStudioStorage, HOME_STUDIO_CACHE_DB } from '../src/theme/client/runtime/home-studio-storage.ts'
import { buildNativeUsageRecords } from '../src/theme/client/runtime/native-task-usage.ts'
import { aggregateUsageRollup } from '../src/theme/client/runtime/usage-core.ts'
import { HomeStudioPanel } from '../src/theme/client/ui/HomeStudioPanel.tsx'

const NOW = new Date(2026, 11, 12, 12).getTime()
function list(tokens = 60, phase = 'loading', id = 'native'): NativeHomeList {
  return { phase, byId: { [id]: { updatedAt: NOW, cwd: 'C:/Native', projectionValues: {
    tokenUsage: { uncachedInputTokens: tokens, outputTokens: 10, cacheReadTokens: 40, cacheWriteTokens: 0 }, sessionStats: { turns: 2 },
  } } } }
}
const json = (source: NativeHomeList) => JSON.stringify(Object.fromEntries(buildNativeUsageRecords(source).map(record => [record.sessionId, record])))
function storage(initial: string | null = null) {
  const values = new Map<string, string>(initial === null ? [] : [[NATIVE_HOME_CACHE_KEY, initial]])
  const local = { getItem: vi.fn((key: string) => values.get(key) ?? null), setItem: vi.fn((key: string, value: string) => { values.set(key, value) }) }
  return { ...local, values }
}
function setup(initial = list(), raw: string | null = json(initial)) {
  let source = initial
  const local = storage(raw), pending = Promise.withResolvers<string | null>()
  const cache = { readFull: vi.fn(() => pending.promise), save: vi.fn(), close: vi.fn() }
  const usage = new NativeHomeUsageCache({ getList: () => source, getActiveCwd: () => source.byId.native?.cwd, storage: local, cache })
  return { local, cache, pending, usage, next: (next: NativeHomeList) => { source = next } }
}
const runtimes: NativeHomeUsageCache[] = []
function track<T extends { usage: NativeHomeUsageCache }>(value: T): T { runtimes.push(value.usage); return value }
afterEach(() => { cleanup(); runtimes.splice(0).forEach(usage => usage.dispose()); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear() })

describe('native Home list cache validation', () => {
  it('reuses the real native mapper, validates all cached quantities and returns only normalized native objects', () => {
    const native = list(), raw = json(native)
    const restored = normalizeNativeHomeCache(raw, native)
    expect(restored).toEqual(buildNativeUsageRecords(native))
    expect(aggregateUsageRollup(restored).tokens).toBe(110)
    expect(restored[0]).not.toBe(JSON.parse(raw).native)
    // Literal opaque IDs are not prototype property lookups.
    const special = list(60, 'loading', '__proto__')
    expect(normalizeNativeHomeCache(json(special), special)[0]?.sessionId).toBe('__proto__')
  })

  it.each(['not-json', '[]', 'null', '{"native":null}', '{"native":{"days":{}}}'])('ignores malformed/untrusted JSON %s', raw => {
    expect(normalizeNativeHomeCache(raw, list())).toEqual([])
  })

  it.each(['identity', 'timestamp', 'workspace', 'lineage', 'origin', 'tokens', 'day-total', 'models', 'hours', 'extra-history'])('rejects mismatched cached %s instead of believing structurally valid storage', changed => {
    const source = list(), raw = JSON.parse(json(source)), record = raw.native, day = Object.values(record.days)[0] as any
    if (changed === 'identity') record.sessionId = 'foreign'
    if (changed === 'timestamp') record.updatedAt++
    if (changed === 'workspace') record.cwd = 'c:/other'
    if (changed === 'lineage') record.parentSessionId = 'foreign-parent'
    if (changed === 'origin') record.subagent = true
    if (changed === 'tokens') record.usageObservation.tokens = 999
    if (changed === 'day-total') day.total = 999
    if (changed === 'models') day.models.unknown.total = 999
    if (changed === 'hours') day.hours[0] = 999
    if (changed === 'extra-history') record.historySeq = 999
    expect(normalizeNativeHomeCache(JSON.stringify(raw), source)).toEqual([])
  })

  it('does not revive unknown, removed, catalog-only, unversioned or workspace-less identities', () => {
    const source = list(), raw = json(source)
    expect(normalizeNativeHomeCache(raw, { phase: 'loading', byId: {} })).toEqual([])
    expect(normalizeNativeHomeCache(raw, { phase: 'ready', byId: {} })).toEqual([])
    expect(normalizeNativeHomeCache(raw, { ...source, phase: 'error' })).toEqual([])
    for (const patch of [{ updatedAt: 0 }, { updatedAt: NaN }, { cwd: undefined }, { cwd: '' }, { projectionValues: undefined }]) {
      const incomplete = { ...source, byId: { native: { ...source.byId.native!, ...patch } } }
      expect(normalizeNativeHomeCache(raw, incomplete)).toEqual([])
    }
    const catalog: NativeHomeList = { phase: 'loading', byId: { root: { updatedAt: NOW, cwd: 'c:/native',
      projectionValues: { subagentCatalog: [{ id: 'unopened', mode: 'external' }] } } } }
    expect(normalizeNativeHomeCache(json(catalog), catalog)).toEqual([])
  })

  it('rejects a changed live projection even when the native timestamp has not advanced', () => {
    const source = list(), current = { ...source, projectionsBySession: { native: { values: {
      tokenUsage: { uncachedInputTokens: 1, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    } } } }
    expect(normalizeNativeHomeCache(json(source), current)).toEqual([])
  })
})

describe('actual native Home observable and authoritative ready list', () => {
  it.each(['disabled', 'classic'] as const)('does no browser cache IO for %s while native usage still updates telemetry', mode => {
    let enabled = mode !== 'disabled', layout = mode === 'classic' ? 'classic' : 'studio', source = list()
    const local = storage(json(source)), cache = { readFull: vi.fn(async () => json(source)), save: vi.fn(), close: vi.fn() }
    const usage = new NativeHomeUsageCache({ getList: () => source, getActiveCwd: () => 'C:/Native',
      isCacheEnabled: () => enabled && layout === 'studio', storage: local, cache })
    runtimes.push(usage)
    usage.sync()
    expect(local.getItem).not.toHaveBeenCalled(); expect(cache.readFull).not.toHaveBeenCalled(); expect(cache.save).not.toHaveBeenCalled()
    expect(usage.getSnapshot().records).toEqual(buildNativeUsageRecords(source))
    source = list(100, 'ready'); usage.sync()
    expect(aggregateUsageRollup(usage.getSnapshot().records).tokens).toBe(150)
    expect(usage.getSnapshot().loading).toBe(false); expect(cache.save).not.toHaveBeenCalled()
    enabled = true; layout = 'studio'; usage.sync()
    expect(cache.save).toHaveBeenCalledOnce()
    layout = 'classic'; source = list(10, 'ready'); usage.sync()
    expect(cache.save).toHaveBeenCalledOnce()
    expect(aggregateUsageRollup(usage.getSnapshot().records).tokens).toBe(60)
    layout = 'studio'; usage.sync()
    expect(cache.save).toHaveBeenCalledTimes(2)
  })

  it.each(['loading', 'ready'])('does not begin cache IO if a synchronous %s subscriber disables it', phase => {
    let enabled = true
    const source = list(60, phase), local = storage(json(source))
    const cache = { readFull: vi.fn(async () => json(source)), save: vi.fn(), close: vi.fn() }
    const usage = new NativeHomeUsageCache({ getList: () => source, getActiveCwd: () => 'C:/Native',
      isCacheEnabled: () => enabled, storage: local, cache })
    runtimes.push(usage)
    usage.subscribe(() => { if (enabled) { enabled = false; usage.sync() } })
    usage.sync()
    expect(cache.readFull).not.toHaveBeenCalled()
    expect(cache.save).not.toHaveBeenCalled()
    expect(usage.getSnapshot().records).toEqual(buildNativeUsageRecords(source))
  })

  it('fences hydration on opt-out and permits a fresh read after opt-in without an old finally clearing its lifetime', async () => {
    let enabled = true
    const local = storage('{}'), old = Promise.withResolvers<string | null>(), fresh = Promise.withResolvers<string | null>()
    const cache = { readFull: vi.fn().mockImplementationOnce(() => old.promise).mockImplementation(() => fresh.promise), save: vi.fn(), close: vi.fn() }
    const source = list(), usage = new NativeHomeUsageCache({ getList: () => source, getActiveCwd: () => 'C:/Native',
      isCacheEnabled: () => enabled, storage: local, cache })
    runtimes.push(usage)
    usage.sync(); expect(cache.readFull).toHaveBeenCalledTimes(1)
    enabled = false; usage.sync()
    const off = usage.getSnapshot(), notify = vi.fn(), release = usage.subscribe(notify)
    enabled = true; usage.sync()
    expect(cache.readFull).toHaveBeenCalledTimes(2)
    notify.mockClear()
    old.resolve(json(source)); await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    expect(notify).not.toHaveBeenCalled()
    usage.sync(); expect(cache.readFull).toHaveBeenCalledTimes(2)
    fresh.resolve(json(source))
    await vi.waitFor(() => { expect(usage.getSnapshot().records).toEqual(buildNativeUsageRecords(source)) })
    expect(off.records).toEqual(buildNativeUsageRecords(source))
    enabled = false; usage.sync(); notify.mockClear()
    usage.sync(); expect(cache.save).not.toHaveBeenCalled()
    release()
  })

  it('publishes only safe local cache while loading and does not save until the native list is ready', async () => {
    const { usage, cache, pending } = track(setup())
    usage.sync()
    expect(usage.getSnapshot()).toMatchObject({
      loading: true, freshness: 'stale', lastUpdatedAt: 0, quotaSnapshot: null, quotaLoading: false, activeCwd: 'C:/Native',
    })
    expect(aggregateUsageRollup(usage.getSnapshot().records).tokens).toBe(110)
    expect(cache.save).not.toHaveBeenCalled()
    pending.resolve(null)
    await vi.waitFor(() => { expect(cache.readFull).toHaveBeenCalledOnce() })
  })

  it('ready replaces cached deleted/changed records, writes exact native records and clears an empty ready list', async () => {
    const { usage, cache, pending, next } = track(setup())
    usage.sync()
    const ready = list(2, 'ready', 'replacement')
    next(ready); usage.sync()
    expect(usage.getSnapshot().records).toEqual(buildNativeUsageRecords(ready))
    expect(cache.save.mock.calls[0]?.[0]).toEqual(buildNativeUsageRecords(ready).map(record => [record.sessionId, record]))
    const snapshot = usage.getSnapshot()
    pending.resolve(json(list()))
    await Promise.resolve(); await Promise.resolve()
    expect(usage.getSnapshot()).toBe(snapshot)
    next({ phase: 'ready', byId: {} }); usage.sync()
    expect(usage.getSnapshot().records).toEqual([])
    expect(cache.save).toHaveBeenLastCalledWith([])
    expect(usage.getSnapshot().loading).toBe(false)
  })

  it('preserves zero and unknown native records instead of merging historical cached quantities', () => {
    const { usage, next } = track(setup())
    usage.sync()
    const zero = list(0, 'ready')
    zero.byId.native!.projectionValues!.tokenUsage = { uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }
    next(zero); usage.sync()
    expect(usage.getSnapshot().records).toEqual(buildNativeUsageRecords(zero))
    expect(aggregateUsageRollup(usage.getSnapshot().records).tokens).toBe(0)
    const unknown: NativeHomeList = { phase: 'ready', byId: { native: { updatedAt: NOW, cwd: 'C:/Native' } } }
    next(unknown); usage.sync()
    expect(usage.getSnapshot().records[0]?.usageObservation).toEqual({ tokens: null, complete: false })
    expect(aggregateUsageRollup(usage.getSnapshot().records).tokens).toBe(0)
  })

  it('restores a matching full tier during loading and rechecks the latest native identity on resolution', async () => {
    const source = list(), second = list(10, 'loading', 'second')
    const both = { phase: 'loading', byId: { ...source.byId, ...second.byId } }
    const { usage, pending, next } = track(setup(both, json(source)))
    usage.sync(); expect(usage.getSnapshot().records).toHaveLength(1)
    pending.resolve(json(both))
    await vi.waitFor(() => { expect(usage.getSnapshot().records).toHaveLength(2) })
    next({ ...source, byId: {} }); usage.sync()
    expect(usage.getSnapshot().records).toHaveLength(0)
  })

  it('refuses full hydration for a changed loading projection, changed local manifest or missing native identity', async () => {
    for (const change of ['projection', 'manifest', 'identity']) {
      const original = list(), { usage, pending, next, local } = track(setup(original, '{}'))
      usage.sync()
      if (change === 'projection') next(list(10))
      if (change === 'identity') next({ phase: 'loading', byId: {} })
      if (change === 'manifest') local.values.set(NATIVE_HOME_CACHE_KEY, 'null')
      pending.resolve(json(original))
      await Promise.resolve(); await Promise.resolve()
      expect(usage.getSnapshot().records).toEqual([])
    }
  })

  it('drops already hydrated full records if the local snapshot changes afterwards', async () => {
    const source = list(), { usage, pending, local } = track(setup(source, '{}'))
    usage.sync(); pending.resolve(json(source))
    await vi.waitFor(() => { expect(usage.getSnapshot().records).toHaveLength(1) })
    local.values.set(NATIVE_HOME_CACHE_KEY, '{}changed')
    usage.sync()
    expect(usage.getSnapshot().records).toEqual([])
  })

  it('closes only owned browser cache and prevents late publication/save after disposal', async () => {
    const { usage, cache, pending, next } = track(setup())
    const notify = vi.fn(), release = usage.subscribe(notify)
    usage.sync(); notify.mockClear()
    const before = usage.getSnapshot()
    usage.dispose(); usage.dispose()
    pending.resolve(json(list())); await Promise.resolve(); await Promise.resolve()
    next(list(100, 'ready')); usage.sync(); usage.reset()
    expect(usage.getSnapshot()).toBe(before)
    expect(notify).not.toHaveBeenCalled(); expect(cache.save).not.toHaveBeenCalled()
    expect(cache.close).toHaveBeenCalledOnce()
    release()
  })

  it('retains the last usable snapshot across reset and list errors while fencing old hydration', async () => {
    const { usage, pending, next, cache } = track(setup())
    usage.sync(); usage.reset()
    const reset = usage.getSnapshot()
    expect(reset).toMatchObject({ loading: false, freshness: 'offline', error: 'Connection reset' })
    expect(reset.records).toEqual(buildNativeUsageRecords(list()))
    pending.resolve(json(list())); await Promise.resolve(); await Promise.resolve()
    expect(usage.getSnapshot()).toBe(reset)
    next({ ...list(), phase: 'error' }); usage.sync()
    expect(usage.getSnapshot()).toMatchObject({
      records: buildNativeUsageRecords(list()), loading: false, freshness: 'offline', error: 'Usage list unavailable',
    })
    expect(cache.save).not.toHaveBeenCalled()
  })

  it('does not duplicate unchanged ready saves and preserves native publication when storage throws', () => {
    const { usage, next, cache } = track(setup(list(60, 'ready')))
    usage.sync(); usage.sync()
    expect(cache.save).toHaveBeenCalledOnce()
    cache.save.mockImplementationOnce(() => { throw new Error('denied') })
    next(list(10, 'ready')); usage.sync()
    expect(aggregateUsageRollup(usage.getSnapshot().records).tokens).toBe(60)
    usage.sync()
    expect(cache.save).toHaveBeenCalledTimes(3)
  })

  it('does not let a synchronous subscriber save an older ready snapshot after a newer native publication', () => {
    const { usage, next, cache } = track(setup(list(10, 'ready')))
    let switched = false
    usage.subscribe(() => { if (!switched) { switched = true; next(list(100, 'ready')); usage.sync() } })
    usage.sync()
    expect(cache.save).toHaveBeenCalledOnce()
    expect(aggregateUsageRollup(usage.getSnapshot().records).tokens).toBe(150)
    expect(cache.save.mock.calls[0]?.[0][0][1].usageObservation.tokens).toBe(150)
  })

  it('renders the actual Home component from the observable; ready removal updates it immediately', async () => {
    const { usage, next } = track(setup())
    function Home() {
      const snapshot = useSyncExternalStore(usage.subscribe, usage.getSnapshot)
      return <HomeStudioPanel snapshot={snapshot} localeCode="en" motionLevel="off" />
    }
    act(() => usage.sync())
    const view = render(<Home />)
    expect(view.container.querySelector('[data-prism-home-empty="overview"]')).toBeNull()
    expect(view.container.querySelector('[data-ag-cs-home-heat]')).not.toBeNull()
    act(() => { next({ phase: 'ready', byId: {} }); usage.sync() })
    expect(view.container.querySelector('[data-prism-home-empty="overview"]')).not.toBeNull()
    expect(view.container.querySelector('[data-ag-cs-home-heat]')).toBeNull()
  })
})

/** Minimal asynchronous IDB transactions; all writes are issued by the real cache implementation. */
function idb() {
  const values = new Map<string, unknown>(), opened: string[] = []
  const db = { objectStoreNames: { contains: () => true }, close: vi.fn(), onversionchange: null,
    transaction: () => {
      const tx: any = {}
      tx.objectStore = () => ({
        get: (key: string) => {
          const req: any = {}
          queueMicrotask(() => { req.result = structuredClone(values.get(key)); tx.oncomplete?.() })
          return req
        },
        put: (row: unknown, key: string) => {
          const req: any = {}
          queueMicrotask(() => { values.set(key, structuredClone(row)); req.result = key; tx.oncomplete?.() })
          return req
        },
      })
      return tx
    },
  }
  const factory = { open: (name: string) => {
    opened.push(name)
    const req: any = {}
    queueMicrotask(() => { req.result = db; req.onsuccess?.() })
    return req
  } } as unknown as IDBFactory
  return { factory, values, opened }
}

it('the real native source saves actual mapped records to HomeStudioStorage, reloads matching tiers and replaces deleted records', async () => {
  const local = storage(), memory = idb()
  vi.stubGlobal('indexedDB', memory.factory)
  let native = list(60, 'ready')
  const first = new NativeHomeUsageCache({ getList: () => native, getActiveCwd: () => 'C:/Native', storage: local })
  runtimes.push(first)
  first.sync()
  await vi.waitFor(() => { expect(memory.values.has(NATIVE_HOME_CACHE_KEY)).toBe(true) })
  expect(JSON.parse(local.values.get(NATIVE_HOME_CACHE_KEY)!)).toEqual(JSON.parse(json(native)))
  const row = memory.values.get(NATIVE_HOME_CACHE_KEY) as { v: number; local: string; full: string }
  expect(row).toEqual({ v: 1, local: local.values.get(NATIVE_HOME_CACHE_KEY), full: json(native) })
  first.dispose()
  native = { ...native, phase: 'loading' }
  const second = new NativeHomeUsageCache({ getList: () => native, getActiveCwd: () => 'C:/Native', storage: local })
  runtimes.push(second); second.sync()
  expect(second.getSnapshot().records).toEqual(buildNativeUsageRecords(native))
  const reader = new HomeStudioStorage(local, NATIVE_HOME_CACHE_KEY)
  expect(await reader.readFull()).toBe(json(native)); reader.close()
  native = { phase: 'ready', byId: {} }; second.sync()
  await vi.waitFor(() => {
    expect(local.values.get(NATIVE_HOME_CACHE_KEY)).toBe('{}')
    expect((memory.values.get(NATIVE_HOME_CACHE_KEY) as any).full).toBe('{}')
  })
  expect(second.getSnapshot().records).toEqual([])
  expect([...local.values.keys()]).toEqual([NATIVE_HOME_CACHE_KEY])
  expect(memory.opened.every(name => name === HOME_STUDIO_CACHE_DB)).toBe(true)
})
