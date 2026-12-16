// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UsageCollector, USAGE_CACHE_STORAGE_KEY } from '../src/theme/client/runtime/usage-collector.ts'
import { HOME_STUDIO_LOCAL_CHAR_BUDGET } from '../src/theme/client/runtime/home-studio-storage.ts'
import { aggregateUsageRollup, extractUsageFromEvents, homeDayKey, type UsageHistoryEntry, type UsageSessionSummary } from '../src/theme/client/runtime/usage-core.ts'

const now = Date.now()
const message = (seq: number, model = 'deepseek-chat'): UsageHistoryEntry => ({
  event: {
    type: 'assistant/message', seq, time: now,
    data: { usage: { inputTokens: 60, cacheReadTokens: 40, outputTokens: 10 }, message: { source: { model } } },
  },
})
const sample = (seq: number, turn: number, step: number, tokens: number, final = false): UsageHistoryEntry => ({
  event: { type: final ? 'assistant/message' : 'assistant/chunk', seq, time: now,
    data: { turn, step, ...final
      ? { usage: { inputTokens: tokens, outputTokens: 0 }, message: { source: { model: 'deepseek-chat' } } }
      : { chunk: { type: 'usage', usage: { inputTokens: tokens, outputTokens: 0 } } } },
  },
})
const summary = (asOfSeq: number, calls = 1): UsageSessionSummary => ({
  sessionId: 'session', updatedAt: now, cwd: '/workspace',
  projections: {
    asOfSeq,
    values: {
      tokenUsage: { uncachedInputTokens: 60 * calls, cacheReadTokens: 40 * calls, outputTokens: 10 * calls },
      sessionStats: { turns: 1, steps: calls },
    },
  },
})
const ok = <T>(value: T) => ({ result: { ok: true, value } })
type HistoryRequest = { sessionId: string; maxMessages?: number; beforeSeq?: number }
function setup(options: {
  list: () => Promise<unknown>
  history: (request: HistoryRequest, signal: AbortSignal) => Promise<unknown>
}) {
  let notify = () => {}
  const collector = new UsageCollector({
    getConnection: () => ({ api: { sessions: options } }) as never,
    getSessions: () => ({ list: {
      getSnapshot: () => ({ byId: {} }),
      subscribe: (callback: () => void) => { notify = callback; return () => { notify = () => {} } },
    } }) as never,
    getWorkspaces: () => undefined,
  })
  return { collector, notify: () => { notify() } }
}
afterEach(() => { localStorage.clear(); vi.restoreAllMocks() })

describe('usage history progress and complete pagination', () => {
  it('keeps main-chat usage in the bounded persistent cache when newer subagent sessions overflow it', async () => {
    const items = Array.from({ length: 603 }, (_, index) => ({ ...summary(0),
      sessionId: index === 0 ? 'main-chat' : `subagent-${index}`, updatedAt: now + index,
      ...index === 0 ? {} : { origin: 'subagent' as const, parentSessionId: 'main-chat' },
    }))
    const { collector } = setup({ list: async () => ok({ items }), history: async () => ok({ events: [], hasMore: false }) })
    try {
      await collector.refresh()
      const local = localStorage.getItem(USAGE_CACHE_STORAGE_KEY)!
      const saved = JSON.parse(local)
      expect(local.length).toBeLessThanOrEqual(HOME_STUDIO_LOCAL_CHAR_BUDGET)
      expect(Object.keys(saved).length).toBeGreaterThan(1)
      expect(Object.keys(saved).length).toBeLessThanOrEqual(120)
      expect(saved['main-chat']).toMatchObject({ subagent: false })
      expect(saved['subagent-1']).toBeUndefined()
      expect(saved['subagent-602']).toMatchObject({ subagent: true })
      expect(collector.getSnapshot().records).toHaveLength(603)
    } finally { collector.destroy() }
  })
  it.each(['lagging', 'missing'] as const)('rotates %s list-watermark probes behind sessions not yet attempted', async (watermark) => {
    const items = Array.from({ length: 31 }, (_, index) => ({ ...summary(0),
      sessionId: `session-${index}`, updatedAt: now - index,
      ...watermark === 'missing' ? { projections: undefined } : {},
    }))
    const history = vi.fn(async (_request: HistoryRequest) => ok({ events: [message(1)], hasMore: false }))
    const { collector } = setup({ list: async () => ok({ items }), history })
    await collector.refresh()
    expect(history).toHaveBeenCalledTimes(30)
    expect(history.mock.calls.map(([request]) => request.sessionId)).not.toContain('session-30')
    await collector.refresh()
    expect(history.mock.calls[30]?.[0].sessionId).toBe('session-30')
    expect(collector.getSnapshot().records.find(record => record.sessionId === 'session-30')?.hasModelDetail).toBe(true)
    expect(history).toHaveBeenCalledTimes(60)
    collector.destroy()
  })

  it('rotates repeated failures without starving older unverified sessions or suppressing retries', async () => {
    const items = Array.from({ length: 62 }, (_, index) => ({ ...summary(0),
      sessionId: `session-${index}`, updatedAt: now - index,
    }))
    const failed = new Set(items.slice(0, 30).map(item => item.sessionId))
    const history = vi.fn(async (request: HistoryRequest) => {
      if (failed.has(request.sessionId)) throw new Error('unavailable history')
      return ok({ events: [message(1)], hasMore: false })
    })
    const { collector } = setup({ list: async () => ok({ items }), history })
    await collector.refresh()
    await collector.refresh()
    await collector.refresh()
    expect(new Set(history.mock.calls.map(([request]) => request.sessionId)).size).toBe(62)
    expect(history.mock.calls.filter(([request]) => request.sessionId === 'session-0')).toHaveLength(2)
    expect(collector.getSnapshot().records.filter(record => record.hasModelDetail)).toHaveLength(32)
    expect(history).toHaveBeenCalledTimes(90)
    collector.destroy()
  })

  it.each(['failed', 'malformed'] as const)('retains queue progress through a %s list response', async (failure) => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
    const items = Array.from({ length: 31 }, (_, index) => ({ ...summary(0),
      sessionId: `session-${index}`, updatedAt: now - index,
    }))
    let listFails = false
    const history = vi.fn(async (_request: HistoryRequest) => ok({ events: [message(1)], hasMore: false }))
    const { collector } = setup({ list: async () => listFails
      ? failure === 'failed' ? { result: { ok: false } } : ok({})
      : ok({ items }), history })
    await collector.refresh()
    const before = collector.getSnapshot()
    const cached = localStorage.getItem(USAGE_CACHE_STORAGE_KEY)
    listFails = true
    clock.mockReturnValue(now + 1)
    await collector.refresh()
    expect(history).toHaveBeenCalledTimes(30)
    expect(collector.getSnapshot().lastUpdatedAt).toBe(before.lastUpdatedAt)
    expect(localStorage.getItem(USAGE_CACHE_STORAGE_KEY)).toBe(cached)
    listFails = false
    await collector.refresh()
    expect(history.mock.calls[30]?.[0].sessionId).toBe('session-30')
    collector.destroy()
  })

  it('retains usage from a failed request that never produces an assistant message', async () => {
    const { collector } = setup({ list: async () => ok({ items: [summary(4)] }),
      history: async () => ok({ events: [message(1), sample(3, 1, 2, 10),
        { event: { type: 'step/end', seq: 4, time: now, data: { turn: 1, step: 2 } } }], hasMore: false }) })
    await collector.refresh()
    const result = aggregateUsageRollup(collector.getSnapshot().records)
    expect(result.tokens).toBe(120)
    expect(result.calls).toBe(2)
    expect(result.models.find(model => model.id === 'unknown')?.tokens).toBe(10)
    collector.destroy()
  })

  it('replaces persisted chunk usage when a retry and final sample settle the same turn and step', async () => {
    const first = setup({ list: async () => ok({ items: [summary(1)] }),
      history: async () => ok({ events: [sample(1, 1, 1, 10)], hasMore: false }) })
    await first.collector.refresh()
    expect(aggregateUsageRollup(first.collector.getSnapshot().records).tokens).toBe(10)
    first.collector.destroy()
    const { collector } = setup({ list: async () => ok({ items: [summary(4)] }),
      history: async () => ok({ events: [sample(1, 1, 1, 10), sample(2, 1, 1, 15),
        sample(3, 1, 1, 20, true), sample(4, 1, 2, 5)], hasMore: false }) })
    await collector.refresh()
    const result = aggregateUsageRollup(collector.getSnapshot().records)
    expect(result.tokens).toBe(25)
    expect(result.calls).toBe(2)
    expect(result.models.find(model => model.id === 'deepseek-chat')?.tokens).toBe(20)
    expect(result.models.find(model => model.id === 'unknown')?.tokens).toBe(5)
    collector.destroy()
  })

  it('folds chunk and final samples chronologically across backward pages', async () => {
    const { collector } = setup({ list: async () => ok({ items: [summary(4)] }),
      history: async request => request.beforeSeq === undefined
        ? ok({ events: [sample(3, 1, 1, 20, true), sample(4, 1, 2, 5)], hasMore: true })
        : ok({ events: [sample(1, 1, 1, 10)], hasMore: false }) })
    await collector.refresh()
    expect(aggregateUsageRollup(collector.getSnapshot().records).tokens).toBe(25)
    expect(aggregateUsageRollup(collector.getSnapshot().records).calls).toBe(2)
    collector.destroy()
  })

  it('attributes chunk-only usage to logged routes across pages and incremental checkpoints', async () => {
    let later = false
    const { collector } = setup({ list: async () => ok({ items: [summary(later ? 4 : 2)] }),
      history: async request => later
        ? ok({ events: [sample(2, 1, 1, 10), sample(4, 2, 1, 15)], hasMore: false })
        : request.beforeSeq === undefined ? ok({ events: [sample(2, 1, 1, 10)], hasMore: true })
          : ok({ events: [{ event: { type: 'request/header', seq: 1, time: now,
            data: { header: { config: { provider: 'fixture', model: 'logged-model' } } } } }], hasMore: false }) })
    await collector.refresh()
    expect(aggregateUsageRollup(collector.getSnapshot().records).models[0]?.id).toBe('logged-model')
    later = true
    await collector.refresh()
    const result = aggregateUsageRollup(collector.getSnapshot().records)
    expect(result.tokens).toBe(25)
    expect(result.models.map(model => [model.id, model.tokens])).toEqual([['logged-model', 25]])
    collector.destroy()
  })

  it('keeps the last reported route when a legacy request header omits its configuration', () => {
    const legacyHeader: UsageHistoryEntry = { event: { type: 'request/header', seq: 2, time: now,
      data: { header: {} } } }
    const rollup = extractUsageFromEvents('session', '', now, [
      { event: { type: 'request/context', seq: 1, time: now, data: { model: 'deepseek-v4-flash' } } },
      legacyHeader,
      sample(3, 1, 1, 20),
    ])
    expect(aggregateUsageRollup([rollup]).models.map(model => [model.id, model.tokens]))
      .toEqual([['deepseek-v4-flash', 20]])
  })

  it('retains reported output when a legacy usage sample has an invalid input count', () => {
    const rollup = extractUsageFromEvents('session', '', now, [{ event: {
      type: 'assistant/message', seq: 1, time: now,
      data: { usage: { inputTokens: 'unavailable', outputTokens: 7 } },
    } }])
    const usage = aggregateUsageRollup([rollup])
    expect(usage.tokens).toBe(7)
    expect(usage.cacheHitRate).toBeNull()
  })

  it('replaces earlier usage with zero and preserves usage when the final message omits it', () => {
    const zero = extractUsageFromEvents('session', '', now, [sample(1, 1, 1, 10), sample(2, 1, 1, 0)])
    expect(zero.calls).toBe(0)
    expect(aggregateUsageRollup([zero]).tokens).toBe(0)
    const absent = extractUsageFromEvents('session', '', now, [sample(1, 1, 1, 10),
      { event: { type: 'assistant/message', seq: 2, time: now, data: { turn: 1, step: 1, message: { source: { model: 'deepseek-chat' } } } } }])
    expect(aggregateUsageRollup([absent]).tokens).toBe(10)
    expect(absent.calls).toBe(1)
  })

  it('does not present a partial session cache ratio or discard other models’ known rates', () => {
    const route: UsageHistoryEntry = { event: { type: 'request/context', seq: 1, time: now,
      data: { model: 'unreported' } } }
    const base = extractUsageFromEvents('session', '', now, [route, message(2, 'known'), sample(3, 1, 1, 20)])
    const mixed = aggregateUsageRollup([base])
    expect(mixed.tokens).toBe(130)
    expect(mixed.cacheHitRate).toBeNull()
    expect(mixed.models.map(model => [model.id, model.cacheHitRate])).toEqual([['known', 0.4], ['unreported', null]])

    const final: UsageHistoryEntry = { event: { type: 'assistant/message', seq: 4, time: now,
      data: { turn: 1, step: 1, usage: { inputTokens: 20, cacheReadTokens: 0, outputTokens: 0 },
        message: { source: { model: 'unreported' } } } } }
    const settled = aggregateUsageRollup([extractUsageFromEvents('session', '', now, [final], false, '', base)])
    expect(settled.tokens).toBe(130)
    expect(settled.cacheHitRate).toBe(40 / 120)
    expect(settled.models.find(model => model.id === 'unreported')?.cacheHitRate).toBe(0)
  })

  it('moves the replaced contribution to the final sample date and model after midnight', () => {
    const beforeMidnight = new Date(2026, 10, 28, 23, 59).getTime()
    const afterMidnight = new Date(2026, 10, 29, 0, 1).getTime()
    const chunk = sample(1, 1, 1, 10)
    chunk.event.time = beforeMidnight
    const final = sample(2, 1, 1, 20, true)
    final.event.time = afterMidnight
    const base = extractUsageFromEvents('session', '', now, [chunk])
    const settled = extractUsageFromEvents('session', '', now, [final], false, '', base)
    expect(Object.keys(settled.days)).toEqual([homeDayKey(afterMidnight)])
    expect(settled.days[homeDayKey(afterMidnight)]?.hours[0]).toBe(1)
    expect(aggregateUsageRollup([settled]).models.map(model => model.id)).toEqual(['deepseek-chat'])
    expect(aggregateUsageRollup([base]).tokens).toBe(10)
  })

  it('discards a cached prefix on connection reset even when replacement sequences have caught up', async () => {
    let restored = false
    const history = vi.fn(async () => ok({ events: restored ? [message(3, 'restored-model')] : [message(1), message(3)], hasMore: false }))
    const { collector } = setup({ list: async () => ok({ items: [summary(3, 2)] }), history })
    collector.attach()
    await vi.waitFor(() => { expect(aggregateUsageRollup(collector.getSnapshot().records).tokens).toBe(220) })
    restored = true
    collector.resetHistory()
    await vi.waitFor(() => { expect(aggregateUsageRollup(collector.getSnapshot().records).tokens).toBe(110) })
    expect(aggregateUsageRollup(collector.getSnapshot().records).models.map(model => model.id)).toEqual(['restored-model'])
    collector.destroy()
    collector.resetHistory()
    expect(history).toHaveBeenCalledTimes(2)
  })

  it('aborts pre-reset history and cannot publish its late response or restart a disabled collector', async () => {
    let finish!: (value: unknown) => void
    let oldSignal!: AbortSignal
    const history = vi.fn().mockImplementationOnce((_request: HistoryRequest, signal: AbortSignal) => {
      oldSignal = signal
      return new Promise((resolve) => { finish = resolve })
    }).mockResolvedValue(ok({ events: [message(3, 'new-host')], hasMore: false }))
    const { collector } = setup({ list: async () => ok({ items: [summary(3)] }), history })
    collector.attach()
    const oldRun = collector.refresh()
    await vi.waitFor(() => { expect(history).toHaveBeenCalledTimes(1) })
    collector.resetHistory()
    expect(oldSignal.aborted).toBe(true)
    await vi.waitFor(() => { expect(history).toHaveBeenCalledTimes(2) })
    finish(ok({ events: [sample(100, 1, 1, 9999, true)], hasMore: false }))
    await oldRun
    await vi.waitFor(() => { expect(collector.getSnapshot().loading).toBe(false) })
    expect(aggregateUsageRollup(collector.getSnapshot().records).tokens).toBe(110)
    expect(aggregateUsageRollup(collector.getSnapshot().records).models[0]?.id).toBe('new-host')
    collector.setEnabled(false)
    collector.resetHistory()
    expect(history).toHaveBeenCalledTimes(2)
    collector.destroy()
  })

  it('rebuilds a cached history after an authoritative projection rollback, including an empty log', async () => {
    let stage = 0
    const history = vi.fn(async () => ok({ events: stage === 0 ? [message(1), message(3)] : [], hasMore: false }))
    const first = setup({ list: async () => ok({ items: [summary(3, 2)] }), history })
    await first.collector.refresh()
    first.collector.destroy()
    stage = 1
    const second = setup({ list: async () => ok({ items: [summary(0, 0)] }), history })
    await second.collector.refresh()
    expect(history).toHaveBeenCalledTimes(2)
    expect(aggregateUsageRollup(second.collector.getSnapshot().records).tokens).toBe(0)
    second.collector.destroy()
  })

  it('rebuilds when the history tail rolls back between listing sessions and reading history', async () => {
    let restored = false
    const history = vi.fn(async () => ok({ events: restored ? [message(1, 'restored-model')] : [message(1), message(3)], hasMore: false }))
    const { collector } = setup({ list: async () => ok({ items: [summary(restored ? 4 : 3, 2)] }), history })
    await collector.refresh()
    restored = true
    await collector.refresh()
    const result = aggregateUsageRollup(collector.getSnapshot().records)
    expect(result.tokens).toBe(110)
    expect(result.models.map(model => model.id)).toEqual(['restored-model'])
    collector.destroy()
  })

  it('counts later model calls with the same human-prompt timestamp, without counting the overlap twice', async () => {
    let calls = 1
    const history = vi.fn(async () => ok({ events: calls === 1 ? [message(1)] : [message(1), message(3)], hasMore: false }))
    const { collector } = setup({ list: async () => ok({ items: [summary(calls === 1 ? 1 : 3, calls)] }), history })
    await collector.refresh()
    expect(aggregateUsageRollup(collector.getSnapshot().records).tokens).toBe(110)
    calls = 2
    await collector.refresh()
    const result = aggregateUsageRollup(collector.getSnapshot().records)
    expect(result.tokens).toBe(220)
    expect(result.calls).toBe(2)
    expect(result.cacheHitRate).toBe(0.4)
    await collector.refresh()
    expect(history).toHaveBeenCalledTimes(2)
    collector.destroy()
  })

  it('includes every page in a long session and keeps model buckets when a later page overlaps its checkpoint', async () => {
    let nextCall = false
    const history = vi.fn(async (request: HistoryRequest) => {
      if (request.beforeSeq === 200) return ok({ events: [message(1, 'earlier-model')], hasMore: false })
      if (nextCall) return ok({ events: [message(397), message(399), message(401)], hasMore: true })
      return ok({ events: Array.from({ length: 200 }, (_, index) => message(index + 200)), hasMore: true })
    })
    const { collector } = setup({ list: async () => ok({ items: [summary(nextCall ? 401 : 399, nextCall ? 202 : 201)] }), history })
    await collector.refresh()
    expect(history).toHaveBeenCalledTimes(2)
    expect(history).toHaveBeenLastCalledWith({ sessionId: 'session', beforeSeq: 200, maxMessages: 200 }, expect.any(AbortSignal))
    const complete = aggregateUsageRollup(collector.getSnapshot().records)
    expect(complete.tokens).toBe(22_110)
    expect(complete.calls).toBe(201)
    expect(complete.models.find(model => model.id === 'earlier-model')?.tokens).toBe(110)
    nextCall = true
    await collector.refresh()
    expect(history).toHaveBeenCalledTimes(3)
    expect(aggregateUsageRollup(collector.getSnapshot().records).tokens).toBe(22_220)
    expect(aggregateUsageRollup(collector.getSnapshot().records).models.find(model => model.id === 'earlier-model')?.tokens).toBe(110)
    collector.destroy()
  })

  it('keeps the full summary baseline when an older history page fails and retries the complete read', async () => {
    let fail = true
    const history = vi.fn(async (request: HistoryRequest) => {
      if (request.beforeSeq === undefined) return ok({ events: [message(3)], hasMore: true })
      if (fail) throw new Error('disconnected')
      return ok({ events: [message(1)], hasMore: false })
    })
    const { collector } = setup({ list: async () => ok({ items: [summary(3, 2)] }), history })
    await collector.refresh()
    expect(aggregateUsageRollup(collector.getSnapshot().records).tokens).toBe(220)
    expect(collector.getSnapshot().records[0]?.hasModelDetail).toBe(false)
    fail = false
    await collector.refresh()
    expect(aggregateUsageRollup(collector.getSnapshot().records).tokens).toBe(220)
    expect(collector.getSnapshot().records[0]?.hasModelDetail).toBe(true)
    collector.destroy()
  })

  it('does not publish or cache a partially read session after disable', async () => {
    let finish!: (value: unknown) => void
    let pageSignal!: AbortSignal
    const history = vi.fn(async (request: HistoryRequest, signal: AbortSignal) => {
      if (request.beforeSeq === undefined) return ok({ events: [message(3)], hasMore: true })
      pageSignal = signal
      return new Promise((resolve) => { finish = resolve })
    })
    const { collector } = setup({ list: async () => ok({ items: [summary(3, 2)] }), history })
    const pending = collector.refresh()
    await vi.waitFor(() => { expect(history).toHaveBeenCalledTimes(2) })
    collector.setEnabled(false)
    expect(pageSignal.aborted).toBe(true)
    finish(ok({ events: [message(1)], hasMore: false }))
    await pending
    expect(collector.getSnapshot().records[0]?.hasModelDetail).toBe(false)
    expect(localStorage.getItem(USAGE_CACHE_STORAGE_KEY)).toBeNull()
    collector.destroy()
  })

  it('stops a repeated pagination cursor without publishing an incomplete rollup', async () => {
    const history = vi.fn(async () => ok({ events: [message(3)], hasMore: true }))
    const { collector } = setup({ list: async () => ok({ items: [summary(3, 2)] }), history })
    await collector.refresh()
    expect(history).toHaveBeenCalledTimes(2)
    expect(collector.getSnapshot().records[0]?.hasModelDetail).toBe(false)
    expect(aggregateUsageRollup(collector.getSnapshot().records).tokens).toBe(220)
    collector.destroy()
  })

  it('repairs legacy cache metadata and revalidates persisted prefixes on each collector startup', async () => {
    const first = setup({ list: async () => ok({ items: [summary(3, 2)] }),
      history: async () => ok({ events: [message(1)], hasMore: false }) })
    await first.collector.refresh()
    first.collector.destroy()
    const cached = JSON.parse(localStorage.getItem(USAGE_CACHE_STORAGE_KEY)!) as Record<string, Record<string, unknown>>
    delete cached['session']!['historySeq']
    localStorage.setItem(USAGE_CACHE_STORAGE_KEY, JSON.stringify(cached))
    const history = vi.fn(async () => ok({ events: [message(1), message(3)], hasMore: false }))
    const second = setup({ list: async () => ok({ items: [summary(3, 2)] }), history })
    await second.collector.refresh()
    expect(history).toHaveBeenCalledTimes(1)
    expect(aggregateUsageRollup(second.collector.getSnapshot().records).tokens).toBe(220)
    second.collector.destroy()
    const third = setup({ list: async () => ok({ items: [summary(3, 2)] }), history })
    await third.collector.refresh()
    expect(history).toHaveBeenCalledTimes(2)
    expect(aggregateUsageRollup(third.collector.getSnapshot().records).tokens).toBe(220)
    third.collector.destroy()
  })

  it('collects projection progress received while an earlier refresh is pending', async () => {
    let finish!: (value: unknown) => void
    let calls = 1
    const list = vi.fn(async () => ok({ items: [summary(calls === 1 ? 1 : 3, calls)] }))
    const history = vi.fn().mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
      .mockResolvedValue(ok({ events: [message(1), message(3)], hasMore: false }))
    const { collector, notify } = setup({ list, history })
    collector.attach()
    await vi.waitFor(() => { expect(history).toHaveBeenCalledTimes(1) })
    calls = 2
    notify()
    notify()
    finish(ok({ events: [message(1)], hasMore: false }))
    await vi.waitFor(() => { expect(aggregateUsageRollup(collector.getSnapshot().records).tokens).toBe(220) })
    expect(list).toHaveBeenCalledTimes(2)
    collector.destroy()
  })

  it('keeps malformed token components unknown and exposes partial day coverage', () => {
    const malformed: UsageHistoryEntry = { event: {
      type: 'assistant/message', seq: 1, time: now,
      data: {
        turn: 1, step: 1,
        usage: { inputTokens: -5, cacheReadTokens: 1.5, cacheWriteTokens: 4, outputTokens: Number.MAX_SAFE_INTEGER + 1 },
        message: { source: { model: 'native' } },
      },
    } }
    const rollup = extractUsageFromEvents('session', '', now, [malformed])
    expect(rollup.days[homeDayKey(now)]).toMatchObject({
      input: 0, cacheRead: 0, cacheWrite: 4, output: 0, total: 4, calls: 1, partial: 1,
    })
    expect(rollup.lastUsage).toMatchObject({ partial: 1 })
    expect(aggregateUsageRollup([rollup])).toMatchObject({
      tokens: 4, cacheHitRate: null, partialSessions: 1,
    })
  })

  it('clears day partial coverage when a complete final sample replaces a partial chunk', () => {
    const partialChunk: UsageHistoryEntry = { event: {
      type: 'assistant/chunk', seq: 1, time: now,
      data: { turn: 2, step: 3, chunk: { type: 'usage', usage: { inputTokens: 20, outputTokens: 0 } } },
    } }
    const completeFinal: UsageHistoryEntry = { event: {
      type: 'assistant/message', seq: 2, time: now,
      data: {
        turn: 2, step: 3,
        usage: { inputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
        message: { source: { model: 'deepseek-chat' } },
      },
    } }
    const partial = extractUsageFromEvents('session', '', now, [partialChunk])
    expect(Object.values(partial.days)[0]?.partial).toBe(1)
    const settled = extractUsageFromEvents('session', '', now, [completeFinal], false, '', partial)
    const day = Object.values(settled.days)[0]!
    expect(day).toMatchObject({ input: 20, output: 5, total: 25, calls: 1 })
    expect(day.partial).toBeUndefined()
    expect(aggregateUsageRollup([settled])).toMatchObject({
      tokens: 25, cacheHitRate: 0, partialSessions: 0,
    })
  })
})
