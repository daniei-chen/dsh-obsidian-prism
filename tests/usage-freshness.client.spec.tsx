// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativeHomeUsageCache, type NativeHomeList } from '../src/theme/client/runtime/native-home-cache.ts'
import { buildNativeUsageRecords } from '../src/theme/client/runtime/native-task-usage.ts'
import { UsageCollector, type UsageCollectorSnapshot } from '../src/theme/client/runtime/usage-collector.ts'
import type { SessionDailyModelRollup } from '../src/theme/client/runtime/usage-core.ts'
import { HomeStudioPanel } from '../src/theme/client/ui/HomeStudioPanel.tsx'

const NOW = new Date(2026, 11, 16, 12).getTime()
const DAY = '2026-12-16'
function ok<T>(value: T) { return { result: { ok: true, value } } }
const runtimes: Array<NativeHomeUsageCache | UsageCollector> = []

afterEach(() => {
  cleanup()
  runtimes.splice(0).forEach(runtime => {
    if (runtime instanceof NativeHomeUsageCache) runtime.dispose()
    else runtime.destroy()
  })
  vi.restoreAllMocks()
})

function nativeList(id = 'native', tokens = 60, phase = 'loading'): NativeHomeList {
  return {
    phase,
    byId: {
      [id]: {
        updatedAt: NOW,
        cwd: 'C:/Native',
        projectionValues: {
          tokenUsage: { uncachedInputTokens: tokens, outputTokens: 10, cacheReadTokens: 40, cacheWriteTokens: 0 },
          sessionStats: { turns: 1 },
        },
      },
    },
  }
}

const nativeJson = (source: NativeHomeList): string =>
  JSON.stringify(Object.fromEntries(buildNativeUsageRecords(source).map(record => [record.sessionId, record])))

function summary(sessionId: string, tokens: number) {
  return {
    sessionId, updatedAt: 1, cwd: 'C:/Native',
    projections: { values: {
      tokenUsage: { uncachedInputTokens: tokens, outputTokens: 10, cacheReadTokens: 40, cacheWriteTokens: 0 },
      sessionStats: { turns: 1 },
    } },
  }
}

function collector(list: ReturnType<typeof vi.fn>, options: {
  cache?: { readFull(): Promise<string | null>; save(records: Iterable<readonly [string, SessionDailyModelRollup]>): void; close(): void }
  getScopeKey?: () => string | undefined
} = {}) {
  const instance = new UsageCollector({
    getConnection: () => ({ api: { sessions: { list, history: vi.fn() } } }) as never,
    getSessions: () => undefined, getWorkspaces: () => undefined,
    storage: options.cache === undefined ? { getItem: () => null, setItem: () => {} } : undefined,
    ...options,
  })
  runtimes.push(instance)
  return instance
}

describe('native Home snapshot freshness', () => {
  it('retains the last ready snapshot across list errors and revalidation, then replaces it on ready', () => {
    let source = nativeList('first', 60, 'ready')
    const cache = { readFull: vi.fn(async () => null), save: vi.fn(), close: vi.fn() }
    const usage = new NativeHomeUsageCache({
      getList: () => source, getActiveCwd: () => 'C:/Native', storage: undefined, cache,
    })
    runtimes.push(usage)
    usage.sync()
    const ready = usage.getSnapshot()
    expect(ready).toMatchObject({ loading: false, freshness: 'live', error: null })

    source = { ...source, phase: 'error' }
    usage.sync()
    expect(usage.getSnapshot()).toMatchObject({
      records: ready.records, loading: false, freshness: 'offline',
      error: 'Usage list unavailable', lastUpdatedAt: ready.lastUpdatedAt,
    })

    source = { ...source, phase: 'loading' }
    usage.sync()
    expect(usage.getSnapshot()).toMatchObject({
      records: ready.records, loading: true, freshness: 'stale', error: 'Usage list unavailable',
    })

    source = nativeList('replacement', 90, 'ready')
    usage.sync()
    expect(usage.getSnapshot()).toMatchObject({
      records: buildNativeUsageRecords(source), loading: false, freshness: 'live', error: null,
    })
  })

  it('fences late hydration after scope changes and accepts only the current scope snapshot', async () => {
    let scope = 'scope-a'
    let source = nativeList('native-a', 60, 'loading')
    const rawA = nativeJson(source), rawB = nativeJson(nativeList('native-b', 90, 'loading'))
    const cacheA = Promise.withResolvers<string | null>(), cacheB = Promise.withResolvers<string | null>()
    const cache = {
      readFull: vi.fn().mockImplementationOnce(() => cacheA.promise).mockImplementationOnce(() => cacheB.promise),
      save: vi.fn(), close: vi.fn(),
    }
    const local = { getItem: () => rawA, setItem: vi.fn() }
    const usage = new NativeHomeUsageCache({
      getList: () => source, getActiveCwd: () => 'C:/Native', getScopeKey: () => scope, storage: local, cache,
    })
    runtimes.push(usage)
    usage.sync()
    expect(cache.readFull).toHaveBeenCalledOnce()

    scope = 'scope-b'
    source = nativeList('native-b', 90, 'loading')
    usage.sync()
    const scoped = usage.getSnapshot()
    expect(scoped).toMatchObject({ records: [], loading: true, freshness: 'initial' })
    expect(cache.readFull).toHaveBeenCalledTimes(2)

    cacheA.resolve(rawA)
    await Promise.resolve(); await Promise.resolve()
    expect(usage.getSnapshot()).toBe(scoped)

    cacheB.resolve(rawB)
    await vi.waitFor(() => {
      expect(usage.getSnapshot().records).toEqual(buildNativeUsageRecords(source))
    })
  })

  it('starts at initial without a matching cache and clears prior-scope records on a list failure', () => {
    let scope = 'scope-a'
    let source = nativeList('scope-a', 60, 'ready')
    const cache = { readFull: vi.fn(async () => null), save: vi.fn(), close: vi.fn() }
    const usage = new NativeHomeUsageCache({
      getList: () => source, getActiveCwd: () => 'C:/Native', getScopeKey: () => scope,
      storage: { getItem: () => null, setItem: vi.fn() }, cache,
    })
    runtimes.push(usage)
    usage.sync()
    expect(usage.getSnapshot()).toMatchObject({ records: buildNativeUsageRecords(source), freshness: 'live' })

    scope = 'scope-b'
    source = { ...source, phase: 'error' }
    usage.sync()
    expect(usage.getSnapshot()).toMatchObject({
      records: [], loading: false, freshness: 'offline', error: 'Usage list unavailable', lastUpdatedAt: 0,
    })

    source = nativeList('scope-b', 90, 'ready')
    usage.sync()
    expect(usage.getSnapshot()).toMatchObject({
      records: buildNativeUsageRecords(source), loading: false, freshness: 'live', error: null,
    })
  })

  it('reports initial instead of stale while loading when no local or full cache matches', async () => {
    const source = nativeList('native', 60, 'loading')
    const cache = { readFull: vi.fn(async () => null), save: vi.fn(), close: vi.fn() }
    const usage = new NativeHomeUsageCache({
      getList: () => source, getActiveCwd: () => 'C:/Native',
      storage: { getItem: () => null, setItem: vi.fn() }, cache,
    })
    runtimes.push(usage)
    usage.sync()
    expect(usage.getSnapshot()).toMatchObject({ records: [], loading: true, freshness: 'initial', error: null })
    await vi.waitFor(() => { expect(cache.readFull).toHaveBeenCalledOnce() })
    expect(usage.getSnapshot()).toMatchObject({ records: [], loading: true, freshness: 'initial' })

    const disabledCache = { readFull: vi.fn(async () => null), save: vi.fn(), close: vi.fn() }
    const disabled = new NativeHomeUsageCache({
      getList: () => ({ phase: 'loading', byId: {} }), getActiveCwd: () => 'C:/Native', isCacheEnabled: () => false,
      storage: undefined, cache: disabledCache,
    })
    runtimes.push(disabled)
    disabled.sync()
    expect(disabled.getSnapshot()).toMatchObject({ records: [], loading: true, freshness: 'initial' })
    expect(disabledCache.readFull).not.toHaveBeenCalled()
  })

  it('reports cache persistence failures without changing live freshness, then clears them on recovery', () => {
    const source = nativeList('native', 60, 'ready')
    const cache = {
      readFull: vi.fn(async () => null),
      save: vi.fn().mockImplementationOnce(() => { throw new Error('storage denied') }).mockImplementation(() => {}),
      close: vi.fn(),
    }
    const usage = new NativeHomeUsageCache({
      getList: () => source, getActiveCwd: () => 'C:/Native', storage: undefined, cache,
    })
    runtimes.push(usage)
    usage.sync()
    expect(usage.getSnapshot()).toMatchObject({
      records: buildNativeUsageRecords(source), freshness: 'live', error: null, persistenceError: 'storage denied',
    })
    usage.sync()
    expect(usage.getSnapshot()).toMatchObject({
      records: buildNativeUsageRecords(source), freshness: 'live', error: null, persistenceError: null,
    })
  })
})

describe('usage collector freshness and persistence isolation', () => {
  it('retains collected records across list failures and clears the error after revalidation succeeds', async () => {
    const list = vi.fn()
      .mockResolvedValueOnce(ok({ items: [summary('first', 60)] }))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(ok({ items: [summary('second', 90)] }))
    const usage = collector(list)
    await usage.refresh()
    const live = usage.getSnapshot()
    expect(live).toMatchObject({ loading: false, freshness: 'live', error: null })

    await usage.refresh()
    expect(usage.getSnapshot()).toMatchObject({
      records: live.records, loading: false, freshness: 'offline', error: 'offline', lastUpdatedAt: live.lastUpdatedAt,
    })

    await usage.refresh()
    expect(usage.getSnapshot()).toMatchObject({ loading: false, freshness: 'live', error: null })
    expect(usage.getSnapshot().records.some(record => record.sessionId === 'second')).toBe(true)
  })

  it('keeps cache read/write failures separate from live freshness and clears persistence state on success', async () => {
    const list = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(ok({ items: [summary('native', 60)] }))
    const cache = {
      readFull: vi.fn().mockRejectedValueOnce(new Error('cache read denied')).mockResolvedValue(null),
      save: vi.fn().mockImplementationOnce(() => { throw new Error('cache write denied') }).mockImplementation(() => {}),
      close: vi.fn(),
    }
    const usage = collector(list, { cache })
    await usage.refresh()
    expect(usage.getSnapshot()).toMatchObject({
      loading: false, freshness: 'offline', error: 'offline', persistenceError: 'cache read denied',
    })

    await usage.refresh()
    expect(usage.getSnapshot()).toMatchObject({
      loading: false, freshness: 'live', error: null, persistenceError: 'cache write denied',
    })

    await usage.refresh()
    expect(usage.getSnapshot()).toMatchObject({
      loading: false, freshness: 'live', error: null, persistenceError: null,
    })
  })

  it('rejects late pre-reset and pre-scope list responses without disturbing the current snapshot', async () => {
    const oldList = Promise.withResolvers<unknown>()
    const resetList = vi.fn().mockImplementationOnce(() => oldList.promise)
      .mockResolvedValue(ok({ items: [summary('new-host', 90)] }))
    const reset = collector(resetList)
    const oldRun = reset.refresh()
    await vi.waitFor(() => { expect(resetList).toHaveBeenCalledOnce() })
    reset.resetHistory()
    await reset.refresh(true)
    expect(reset.getSnapshot()).toMatchObject({ freshness: 'live', error: null })
    oldList.resolve(ok({ items: [summary('old-host', 10)] }))
    await oldRun
    expect(reset.getSnapshot().records.some(record => record.sessionId === 'new-host')).toBe(true)
    expect(reset.getSnapshot().records.some(record => record.sessionId === 'old-host')).toBe(false)

    let scope = 'scope-a'
    const oldScope = Promise.withResolvers<unknown>()
    const scopedList = vi.fn()
      .mockResolvedValueOnce(ok({ items: [summary('scope-a-chat', 20)] }))
      .mockImplementationOnce(() => oldScope.promise)
      .mockResolvedValue(ok({ items: [summary('scope-b-chat', 80)] }))
    const scoped = collector(scopedList, { getScopeKey: () => scope })
    await scoped.refresh()
    expect(scoped.getSnapshot().records.map(record => record.sessionId)).toEqual(['scope-a-chat'])
    const oldScopedRun = scoped.refresh()
    await vi.waitFor(() => { expect(scopedList).toHaveBeenCalledTimes(2) })
    scope = 'scope-b'
    const scopedRun = scoped.refresh()
    expect(scoped.getSnapshot().records).toEqual([])
    await scopedRun
    oldScope.resolve(ok({ items: [summary('scope-a-chat', 20)] }))
    await oldScopedRun
    expect(scoped.getSnapshot().records.map(record => record.sessionId)).toContain('scope-b-chat')
    expect(scoped.getSnapshot().records.map(record => record.sessionId)).not.toContain('scope-a-chat')
  })

  it('settles without publishing a late response when scope changes during collection and no refresh follows', async () => {
    let scope = 'scope-a'
    const pending = Promise.withResolvers<unknown>()
    const list = vi.fn().mockImplementationOnce(() => pending.promise)
    const usage = collector(list, { getScopeKey: () => scope })
    const run = usage.refresh()
    await vi.waitFor(() => { expect(list).toHaveBeenCalledOnce() })
    scope = 'scope-b'
    pending.resolve(ok({ items: [summary('scope-a-chat', 20)] }))
    await run
    expect(usage.getSnapshot()).toMatchObject({
      records: [], loading: false, freshness: 'initial', error: null, lastUpdatedAt: 0,
    })
  })
})

describe('Home Studio freshness presentation', () => {
  const record: SessionDailyModelRollup = {
    sessionId: 'native', updatedAt: NOW, cwd: 'C:/Native', subagent: false, parentSessionId: '',
    calls: 1, hasModelDetail: true, days: { [DAY]: {
      input: 90, output: 10, cacheRead: 40, cacheWrite: 0, total: 140, calls: 1, missingCacheInput: 0,
      hours: [], models: { native: { input: 90, output: 10, cacheRead: 40, cacheWrite: 0, total: 140,
        calls: 1, missingCacheInput: 0 } },
    } },
  }
  const base: UsageCollectorSnapshot = {
    records: [record], activeCwd: 'C:/Native', loading: false, quotaLoading: false, quotaSnapshot: null,
    lastUpdatedAt: NOW, freshness: 'offline', error: 'RPC offline', persistenceError: 'storage denied',
  }

  it('shows retained usage with stale/error state and a separate cache warning, then clears both on live data', () => {
    const view = render(<HomeStudioPanel snapshot={base} localeCode="en" motionLevel="off" />)
    expect(view.container.textContent).toContain('140')
    expect(view.container.querySelector('[data-state]')?.getAttribute('data-state')).toBe('offline')
    const freshness = view.container.querySelector('[data-prism-home-freshness="offline"]')
    expect(freshness?.getAttribute('data-prism-home-error')).toBe('true')
    expect(freshness?.getAttribute('title')).toBe('RPC offline')
    expect(freshness?.textContent).toContain('RPC offline')
    const persistence = view.container.querySelector('[data-prism-home-persistence="failed"]')
    expect(persistence?.getAttribute('title')).toBe('storage denied')
    expect(persistence?.textContent).toContain('cache could not be saved')
    expect(persistence?.textContent).not.toContain('Live usage')

    view.rerender(<HomeStudioPanel snapshot={{
      ...base, freshness: 'stale', error: 'Revalidating', lastUpdatedAt: NOW,
    }} localeCode="en" motionLevel="off" />)
    expect(view.container.querySelector('[data-state]')?.getAttribute('data-state')).toBe('stale')
    expect(view.container.querySelector('[data-prism-home-freshness="stale"]')?.textContent).toContain('Revalidating')

    view.rerender(<HomeStudioPanel snapshot={{
      ...base, freshness: 'live', error: null, lastUpdatedAt: NOW + 1000,
    }} localeCode="en" motionLevel="off" />)
    expect(view.container.querySelector('[data-state]')?.getAttribute('data-state')).toBe('ready')
    expect(view.container.querySelector('[data-prism-home-freshness]')).toBeNull()
    expect(view.container.querySelector('[data-prism-home-persistence="failed"]')).not.toBeNull()
    expect(view.container.textContent).toContain('140')

    view.rerender(<HomeStudioPanel snapshot={{
      ...base, freshness: 'live', error: null, persistenceError: null, lastUpdatedAt: NOW + 1000,
    }} localeCode="en" motionLevel="off" />)
    expect(view.container.querySelector('[data-prism-home-persistence]')).toBeNull()
    expect(view.container.textContent).toContain('140')
  })

  it('keeps initial loading free of stale claims and isolates usage freshness from the Quotas tab', () => {
    const view = render(<HomeStudioPanel snapshot={{
      ...base, records: [], loading: true, freshness: 'initial', error: null, persistenceError: null,
    }} localeCode="en" motionLevel="off" />)
    expect(view.container.querySelector('[data-prism-home-freshness]')).toBeNull()
    expect(view.container.querySelector('[data-prism-home-skeleton]')).not.toBeNull()
    expect(view.container.querySelector('[data-state]')?.getAttribute('data-state')).toBe('loading')

    view.rerender(<HomeStudioPanel snapshot={base} localeCode="en" motionLevel="off" />)
    expect(view.container.querySelector('[data-prism-home-freshness="offline"]')).not.toBeNull()
    expect(view.container.querySelector('[data-prism-home-persistence="failed"]')).not.toBeNull()
    fireEvent.click(view.getByRole('tab', { name: 'Quotas' }))
    expect(view.container.querySelector('[data-prism-home-freshness]')).toBeNull()
    expect(view.container.querySelector('[data-prism-home-persistence]')).toBeNull()
  })
})
