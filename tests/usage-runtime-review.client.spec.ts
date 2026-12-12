// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 RMvdesi / Obsidian Prism (upstream behavior).
// Added 2026-12-12: native usage aggregation and pinned-source regressions.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import {
  aggregateUsageRollup, axisMax, buildSummaryFallbackRollup, createHomeModelColours,
  extractUsageFromEvents, formatCompactTokens, formatHomeCount, groupQuotaPace,
  homeChartTicks, homeDayKey, homeHeatGrid, mergeUsageRecordDelta, quotaForecast, quotaRemaining, quotaWindows,
  type UsageSessionSummary,
} from '../src/theme/client/runtime/usage-core.ts'
import { UsageCollector } from '../src/theme/client/runtime/usage-collector.ts'
import { createNativeRateSource } from '../src/theme/client/runtime/native-rate-source.ts'

const NOW = new Date(2026, 11, 12, 12).getTime()
const DAY = homeDayKey(NOW)
const PIN = '6a8919dd41ee5db907692d79cbf7094f18787456'
const SHA256 = '84790517c08b1ab3ac5aecd8f915ac4e4738fa530d8bd60567d65e497b402a09'
const fixture = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const fixturePresent = existsSync(resolve(fixture, 'usage-core.js'))
const requireFixture = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const ok = <T>(value: T) => ({ result: { ok: true, value } })
function summary(tokens = 60): UsageSessionSummary {
  return { sessionId: 'native-session', updatedAt: NOW, cwd: 'C:\\Workspace', projections: {
    asOfSeq: tokens, values: { tokenUsage: {
      uncachedInputTokens: tokens, outputTokens: 10, cacheReadTokens: 40, cacheWriteTokens: 0,
    }, sessionStats: { turns: 1 } },
  } }
}
function baseline(tokens = 60) { return buildSummaryFallbackRollup(summary(tokens))! }
function collectorWith(list: () => Promise<unknown>, history: () => Promise<unknown>, cached?: unknown) {
  let stored = cached === undefined ? null : JSON.stringify(cached)
  const collector = new UsageCollector({
    getConnection: () => ({ api: { sessions: { list, history } } }) as never,
    getSessions: () => undefined, getWorkspaces: () => undefined,
    storage: { getItem: () => stored, setItem: (_key, value) => { stored = value } },
  })
  return { collector, saved: () => JSON.parse(stored!) }
}

describe('native usage aggregation review', () => {
  it('keeps summary-only totals in an explicitly unknown model and chart without inventing identity', () => {
    const record = baseline()
    const result = aggregateUsageRollup([record], { nowDate: new Date(NOW) })
    expect(record.hasModelDetail).toBe(false)
    expect(result).toMatchObject({ tokens: 110, calls: 1, cacheHitRate: 0.4, topModel: 'unknown' })
    expect(result.models).toMatchObject([{ id: 'unknown', tokens: 110, calls: 1, sessions: 1, cacheHitRate: 0.4 }])
    expect(result.modelDays).toEqual([{ date: DAY, total: 110, models: { unknown: 110 } }])
  })

  it('repairs missing and partial legacy model coverage only in the aggregate without mutating records', () => {
    const record = baseline()
    const day = record.days[DAY]!
    day.calls = 2
    day.models = { known: { input: 30, output: 5, cacheRead: 20, cacheWrite: 0,
      missingCacheInput: 0, total: 55, calls: 1 } }
    const before = JSON.stringify(record)
    const result = aggregateUsageRollup([record], { nowDate: new Date(NOW) })
    expect(result.models.map(model => [model.id, model.tokens, model.calls])).toEqual([
      ['known', 55, 1], ['unknown', 55, 1],
    ])
    expect(result.modelDays[0]).toMatchObject({ total: 110, models: { known: 55, unknown: 55 } })
    expect(JSON.stringify(record)).toBe(before)
    day.models = {}
    expect(aggregateUsageRollup([record]).models[0]?.tokens).toBe(110)
  })

  it('does not report a known cache rate from a legacy bucket with missing completeness', () => {
    const record = baseline()
    const day = record.days[DAY]!
    Reflect.deleteProperty(day, 'missingCacheInput')
    day.models = {}
    const result = aggregateUsageRollup([record])
    expect(result.cacheHitRate).toBeNull()
    expect(result.models[0]?.cacheHitRate).toBeNull()
  })

  it.each(['__proto__', 'constructor', 'toString'])('preserves the literal native model id %s', model => {
    const record = extractUsageFromEvents('literal-model', '', NOW, [{ event: {
      type: 'assistant/message', seq: 1, time: NOW, data: { turn: 1, step: 1,
        usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0 }, message: { source: { model } } },
    } }])
    const result = aggregateUsageRollup([mergeUsageRecordDelta(undefined, record)])
    expect(result.models.map(row => [row.id, row.tokens])).toEqual([[model, 15]])
    expect(Object.hasOwn(result.modelDays[0]!.models, model)).toBe(true)
    const merged = mergeUsageRecordDelta(record, record)
    expect(aggregateUsageRollup([merged]).models[0]?.tokens).toBe(30)
    const colours = createHomeModelColours()([model])
    expect(Object.hasOwn(colours, model)).toBe(true)
    expect(colours[model]).toBeGreaterThanOrEqual(0)
    expect(Object.hasOwn(Object.prototype, 'tokens')).toBe(false)
  })

  it('normalizes inherited workspace paths but keeps native case-sensitive Session identity', () => {
    const root = { ...baseline(), sessionId: 'Root', cwd: 'C:\\Workspace\\' }
    const child = { ...baseline(), sessionId: 'child', cwd: '', subagent: true, parentSessionId: 'Root' }
    const other = { ...baseline(), sessionId: 'root', cwd: 'C:\\Elsewhere' }
    const result = aggregateUsageRollup([root, child, other], {
      scope: 'current', activeCwd: 'c:/workspace/', nowDate: new Date(NOW),
    })
    expect(result).toMatchObject({ tokens: 220, mainTokens: 110, subagentTokens: 110, sessions: 1, subagentSessions: 1 })
    expect(aggregateUsageRollup([root], { scope: 'current', activeCwd: '' }).isEmpty).toBe(true)
  })

  it('uses inclusive local calendar windows, retaining the longer heatmap and excluding future days', () => {
    const record = baseline()
    const day = record.days[DAY]!
    record.days = Object.fromEntries([-30, -7, -6, 0, 1].map(offset => {
      const date = new Date(NOW); date.setDate(date.getDate() + offset)
      return [homeDayKey(date), day]
    }))
    const result = aggregateUsageRollup([record], { rangeId: '7d', nowDate: new Date(NOW) })
    expect(result).toMatchObject({ tokens: 220, activeDays: 2, calls: 2 })
    expect(result.modelDays.map(point => point.date)).toEqual(['2026-12-06', DAY])
    expect(result.grid.cells.filter(cell => cell.tokens > 0)).toHaveLength(4)
    expect(result.grid.cells.at(-1)?.date).toBe(DAY)
    expect(aggregateUsageRollup([record], { rangeId: 'all', nowDate: new Date(NOW) }).tokens).toBe(440)
  })

  it('treats native origin as authoritative when a prior subagent record becomes an ordinary fork', () => {
    const base = { ...baseline(), subagent: true, parentSessionId: 'previous' }
    const delta = { ...baseline(), subagent: false, parentSessionId: '' }
    expect(mergeUsageRecordDelta(base, delta)).toMatchObject({ subagent: false, parentSessionId: '' })
  })
})

describe('native collector cache and ownership review', () => {
  it('retains complete cached quantities under a partial projection without claiming new completeness', async () => {
    let item = summary()
    const { collector, saved } = collectorWith(async () => ok({ items: [item] }), async () => { throw new Error('offline history') })
    try {
      await collector.refresh()
      const before = collector.getSnapshot().records[0]!
      const beforeDays = JSON.stringify(before.days)
      expect(before.usageObservation).toEqual({ tokens: 110, complete: true })
      item = { ...summary(), updatedAt: NOW + 86_400_000,
        projections: { values: { tokenUsage: { outputTokens: 20 } } } }
      await collector.refresh()
      const after = collector.getSnapshot().records[0]!
      expect(JSON.stringify(after.days)).toBe(beforeDays)
      expect(after.updatedAt).toBe(NOW)
      expect(after.usageObservation).toEqual({ tokens: 20, complete: false })
      expect(aggregateUsageRollup([after], { nowDate: new Date(NOW) }).tokens).toBe(110)
      expect(saved()['native-session'].usageObservation).toEqual({ tokens: 20, complete: false })
      expect(saved()['native-session'].days[DAY]).toMatchObject({ input: 60, output: 10, cacheRead: 40, cacheWrite: 0 })
      item = summary(160); await collector.refresh()
      expect(aggregateUsageRollup(collector.getSnapshot().records, { nowDate: new Date(NOW) }).tokens).toBe(210)
      expect(collector.getSnapshot().records[0]?.usageObservation).toEqual({ tokens: 210, complete: true })
    } finally { collector.destroy() }
  })

  it('keeps partial first samples as lower bounds and never merges later partial snapshots into fake totals', async () => {
    let item: UsageSessionSummary = { ...summary(), projections: { values: { tokenUsage: { outputTokens: 20 } } } }
    const { collector } = collectorWith(async () => ok({ items: [item] }), async () => { throw new Error('offline history') })
    try {
      await collector.refresh()
      expect(collector.getSnapshot().records[0]?.usageObservation).toEqual({ tokens: 20, complete: false })
      item.projections!.values!.tokenUsage = { uncachedInputTokens: 90 }
      await collector.refresh()
      const current = collector.getSnapshot().records[0]!
      expect(current.usageObservation).toEqual({ tokens: 90, complete: false })
      expect(current.days[DAY]).toMatchObject({ input: 0, output: 20, total: 20 })
      expect(current.days[DAY]?.total).not.toBe(110)
    } finally { collector.destroy() }
  })

  it('does not turn a reported cache-read count into a complete rate when other input counts are absent', () => {
    const record = buildSummaryFallbackRollup({ ...summary(), projections: { values: { tokenUsage: { cacheReadTokens: 40 } } } })!
    expect(record.usageObservation).toEqual({ tokens: 40, complete: false })
    expect(aggregateUsageRollup([record], { nowDate: new Date(NOW) })).toMatchObject({ tokens: 40, cacheHitRate: null })
    expect(aggregateUsageRollup([record], { nowDate: new Date(NOW) }).models).toMatchObject([{ cacheHitRate: null }])
  })

  it('rejects malformed or overflowing first summary totals while retaining real reported categories', () => {
    const malformed = { uncachedInputTokens: '60', outputTokens: 20, cacheReadTokens: NaN, cacheWriteTokens: -1 }
    const partial = buildSummaryFallbackRollup({ ...summary(), projections: { values: { tokenUsage: malformed as never } } })!
    expect(partial.usageObservation).toEqual({ tokens: 20, complete: false })
    expect(partial.days[DAY]).toMatchObject({ input: 0, output: 20, cacheRead: 0, cacheWrite: 0, total: 20 })
    expect(buildSummaryFallbackRollup({ ...summary(), projections: { values: { tokenUsage: {
      uncachedInputTokens: Number.MAX_VALUE, outputTokens: Number.MAX_VALUE, cacheReadTokens: 0, cacheWriteTokens: 0,
    } } } })).toBeNull()
  })

  it.each([
    { outputTokens: 0 }, {}, { uncachedInputTokens: -1, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 },
    { uncachedInputTokens: Infinity, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 },
    { uncachedInputTokens: Number.MAX_VALUE, outputTokens: Number.MAX_VALUE, cacheReadTokens: 0, cacheWriteTokens: 0 },
    { uncachedInputTokens: 60, outputTokens: 10, cacheReadTokens: 80, cacheWriteTokens: 0, cacheReadIncomplete: true as const },
    { uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, cacheReadIncomplete: true as const },
  ])('does not let missing, invalid or explicitly incomplete counts retire known usage: %j', async tokenUsage => {
    let item = summary()
    const { collector } = collectorWith(async () => ok({ items: [item] }), async () => { throw new Error('offline history') })
    try {
      await collector.refresh(); item = { ...summary(), projections: { values: { tokenUsage } } }
      await collector.refresh()
      expect(aggregateUsageRollup(collector.getSnapshot().records, { nowDate: new Date(NOW) }).tokens).toBe(110)
      expect(collector.getSnapshot().records[0]?.usageObservation?.complete).toBe(false)
    } finally { collector.destroy() }
  })

  it('persists incomplete observation separately from cached quantities and restores it after reload', async () => {
    const record = { ...baseline(), usageObservation: { tokens: 20, complete: false } }
    const { collector } = collectorWith(async () => ok({ items: [] }), async () => ok({}), { 'native-session': record })
    try {
      expect(collector.getSnapshot().records[0]?.usageObservation).toEqual({ tokens: 20, complete: false })
      expect(aggregateUsageRollup(collector.getSnapshot().records, { nowDate: new Date(NOW) }).tokens).toBe(110)
    } finally { collector.destroy() }
  })

  it('lets successful complete history replace the preserved summary after a partial projection', async () => {
    let item = summary(), online = false
    const { collector } = collectorWith(async () => ok({ items: [item] }), async () => {
      if (!online) throw new Error('offline history')
      return ok({ hasMore: false, events: [{ event: { type: 'assistant/message', seq: 1, time: NOW,
        data: { usage: { inputTokens: 30, outputTokens: 5, cacheReadTokens: 0 }, message: { source: { model: 'native-model' } } } } }] })
    })
    try {
      await collector.refresh()
      item = { ...summary(), projections: { values: { tokenUsage: { outputTokens: 20 } } } }; online = true
      await collector.refresh()
      expect(collector.getSnapshot().records[0]).toMatchObject({ hasModelDetail: true, historySeq: 1 })
      expect(aggregateUsageRollup(collector.getSnapshot().records, { nowDate: new Date(NOW) })).toMatchObject({ tokens: 35, topModel: 'native-model' })
    } finally { collector.destroy() }
  })

  it('refreshes summary-only cached totals while history remains unavailable, including explicit zero', async () => {
    let item = summary()
    const { collector, saved } = collectorWith(async () => ok({ items: [item] }), async () => { throw new Error('offline history') })
    try {
      await collector.refresh()
      item = summary(160)
      await collector.refresh()
      expect(aggregateUsageRollup(collector.getSnapshot().records).tokens).toBe(210)
      expect(saved()['native-session'].days[DAY].total).toBe(210)
      // A real zero projection retires an older summary; an absent projection must retain it.
      item = { ...summary(), projections: undefined }
      await collector.refresh()
      expect(aggregateUsageRollup(collector.getSnapshot().records).tokens).toBe(210)
      item = summary(0)
      item.projections!.values!.tokenUsage = {}
      await collector.refresh()
      expect(aggregateUsageRollup(collector.getSnapshot().records).tokens).toBe(210)
      item.projections!.values!.tokenUsage = { uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }
      await collector.refresh()
      expect(aggregateUsageRollup(collector.getSnapshot().records).tokens).toBe(0)
    } finally { collector.destroy() }
  })

  it('retains legacy detailed model history while a replacement history read fails', async () => {
    const record = extractUsageFromEvents('native-session', '', NOW, [{ event: {
      type: 'assistant/message', seq: 1, time: NOW, data: {
        usage: { inputTokens: 10, cacheReadTokens: 0 }, message: { source: { model: 'native-model' } },
      },
    } }])
    const { collector } = collectorWith(async () => ok({ items: [summary(160)] }),
      async () => { throw new Error('offline history') }, { 'native-session': record })
    try {
      await collector.refresh()
      expect(aggregateUsageRollup(collector.getSnapshot().records).models).toMatchObject([{ id: 'native-model', tokens: 10 }])
    } finally { collector.destroy() }
  })

  it('keeps an ordinary parent-linked fork as main usage on the history path', async () => {
    const item = { ...summary(), parentSessionId: 'native-parent' }
    const { collector } = collectorWith(async () => ok({ items: [item] }), async () => ok({ hasMore: false, events: [{
      event: { type: 'assistant/message', seq: 1, time: NOW, data: { usage: { inputTokens: 10, cacheReadTokens: 0 } } },
    }] }))
    try {
      await collector.refresh()
      expect(collector.getSnapshot().records[0]).toMatchObject({ subagent: false, parentSessionId: 'native-parent' })
      expect(aggregateUsageRollup(collector.getSnapshot().records)).toMatchObject({ mainTokens: 10, subagentTokens: 0, sessions: 1 })
    } finally { collector.destroy() }
  })

  it('reloads literal model keys and legacy cache completeness without losing summary chart totals', () => {
    const record = baseline()
    record.days[DAY]!.models = JSON.parse('{"__proto__":{"input":60,"output":10,"cacheRead":40,"cacheWrite":0,"total":110,"calls":1}}')
    const { collector } = collectorWith(async () => ok({ items: [] }), async () => ok({}), { 'native-session': record })
    try {
      const result = aggregateUsageRollup(collector.getSnapshot().records)
      expect(result.models).toMatchObject([{ id: '__proto__', tokens: 110, cacheHitRate: null }])
      expect(result.modelDays[0]?.total).toBe(110)
    } finally { collector.destroy() }
  })

  it('cancels a replaced quota provider and rejects its late snapshot', async () => {
    let finish!: (value: { updatedAt: number; groups: [] }) => void
    let signal: AbortSignal | undefined
    const { collector } = collectorWith(async () => ok({ items: [] }), async () => ok({}))
    try {
      collector.setQuotaProvider({ fetchSnapshot: next => { signal = next; return new Promise(resolve => { finish = resolve }) } })
      const pending = collector.refreshQuotas()
      collector.setQuotaProvider({ fetchSnapshot: async () => ({ updatedAt: 2, groups: [] }) })
      expect(signal?.aborted).toBe(true)
      expect(collector.getSnapshot().quotaLoading).toBe(false)
      finish({ updatedAt: 1, groups: [] }); await pending
      expect(collector.getSnapshot().quotaSnapshot).toBeNull()
      await collector.refreshQuotas()
      expect(collector.getSnapshot().quotaSnapshot?.updatedAt).toBe(2)
    } finally { collector.destroy() }
  })
})

describe('quota reset and rate window review', () => {
  it.each([NOW - 1, NOW, String(NOW / 1000), new Date(NOW).toISOString()])(
    'preserves provider-reported exhaustion across reset %s until the provider updates', resetAt => {
      const bucket = { remaining: 0, resetAt }
      expect(quotaRemaining(bucket, NOW)).toBe(0)
      expect(quotaForecast(bucket, '5h', NOW)).toMatchObject({ remaining: 0, status: 'exhaust', willExhaust: true, resetInMs: 0 })
      expect(groupQuotaPace({ id: 'native', name: 'Native', fiveHour: bucket }, NOW).status).toBe('exhaust')
    },
  )

  it.each([
    { resetAt: NOW - 1 }, { resetTime: String(NOW / 1000) }, { expired: true },
    { remaining: NaN, resetAt: NOW - 1 }, { remainingFraction: Infinity, expired: true },
  ])('keeps an unknown quota bucket unknown despite reset/expired metadata: %j', bucket => {
    expect(quotaRemaining(bucket, NOW)).toBeNull()
    expect(quotaForecast(bucket, '5h', NOW)).toBeNull()
    const group = { id: 'native', name: 'Native', fiveHour: bucket }
    expect(quotaWindows(group, NOW)).toEqual([])
    expect(groupQuotaPace(group, NOW)).toMatchObject({ forecasts: [], primary: null })
  })

  it('leaves remaining ownership with the provider across reset and explicit expired flags', () => {
    const bucket = { remainingFraction: .2, expired: true, resetAt: NOW - 1 }
    expect(quotaRemaining(bucket, NOW)).toBe(.2)
    expect(quotaForecast(bucket, 'weekly', NOW)).toMatchObject({ remaining: .2, endRemaining: .2, forecastDrop: 0 })
    expect(bucket).toEqual({ remainingFraction: .2, expired: true, resetAt: NOW - 1 })
    expect(quotaRemaining({ ...bucket, remainingFraction: .6, expired: false, resetAt: NOW + 1 }, NOW)).toBe(.6)
  })

  it('lets only the active provider replace a reported remaining value after reset', async () => {
    const oldBucket = { remaining: .2, resetAt: NOW - 1 }
    const currentBucket = { remaining: .6, resetAt: NOW + 18_000_000 }
    const { collector } = collectorWith(async () => ok({ items: [] }), async () => ok({}))
    try {
      collector.setQuotaProvider({ fetchSnapshot: async () => ({ updatedAt: NOW - 10, groups: [{ id: 'native', name: 'Native', fiveHour: oldBucket }] }) })
      await collector.refreshQuotas()
      expect(quotaRemaining(collector.getSnapshot().quotaSnapshot!.groups[0]!.fiveHour, NOW)).toBe(.2)
      collector.setQuotaProvider({ fetchSnapshot: async () => ({ updatedAt: NOW, groups: [{ id: 'native', name: 'Native', fiveHour: currentBucket }] }) })
      expect(collector.getSnapshot().quotaSnapshot).toBeNull()
      await collector.refreshQuotas()
      expect(collector.getSnapshot().quotaSnapshot!.groups[0]!.fiveHour).toBe(currentBucket)
      expect(quotaRemaining(currentBucket, NOW)).toBe(.6)
    } finally { collector.destroy() }
  })

  it('does not manufacture quota without a provider value and keeps availability guards before expiry', () => {
    expect(quotaRemaining(undefined, NOW)).toBeNull()
    expect(quotaRemaining({ available: false, expired: true }, NOW)).toBeNull()
    expect(quotaRemaining({ disabled: true, resetAt: NOW - 1 }, NOW)).toBeNull()
    expect(quotaRemaining({ remaining: Number.NaN }, NOW)).toBeNull()
    expect(quotaForecast({ remaining: 0.2 }, '5h', NOW)).toMatchObject({ status: 'ok', resetAtMs: null })
  })

  it('evicts cached rates when an append also advances the loaded event window', () => {
    const settled = { type: 'event', event: { type: 'assistant/message', surfaceOp: 'append', time: 2000,
      data: { turn: 1, step: 1, usage: { outputTokens: 10 }, message: { content: [] } } } }
    const delta = { type: 'transient', event: { type: 'assistant/live-chunk' } }
    let window = { revision: 1, entries: [settled], change: { kind: 'replace', entries: [settled] } }
    const listeners = new Set<() => void>()
    const source = createNativeRateSource({ getSnapshot: () => window, subscribe: fn => {
      listeners.add(fn); return () => { listeners.delete(fn) }
    } })
    const notify = vi.fn(), release = source.subscribe(notify)
    try {
      expect(source.getSnapshot()).toHaveLength(1)
      window = { revision: 2, entries: [delta], change: { kind: 'append', entries: [delta] } } as typeof window
      for (const listener of listeners) listener()
      expect(source.getSnapshot()).toEqual([])
      expect(notify).toHaveBeenCalledOnce()
    } finally { release() }
  })

  it('rebuilds after missed revisions even when the latest append has matching window growth', () => {
    const settled = (step: number) => ({ type: 'event', event: { type: 'assistant/message', surfaceOp: 'append', time: 2000,
      data: { turn: 1, step, usage: { outputTokens: 10 }, message: { content: [] } } } })
    const delta = { type: 'transient', event: { type: 'assistant/live-chunk' } }
    let window = { revision: 1, entries: [settled(1)], change: { kind: 'replace', entries: [settled(1)] } }
    const source = createNativeRateSource({ getSnapshot: () => window, subscribe: () => () => {} })
    expect(source.getSnapshot()).toMatchObject([{ step: 1 }])
    // The reader did not observe revision 2 replacing the window before the text-only append.
    window = { revision: 3, entries: [settled(2), delta], change: { kind: 'append', entries: [delta] } } as typeof window
    expect(source.getSnapshot()).toMatchObject([{ step: 2 }])
  })
})

type Oracle = Record<string, (...args: any[]) => any>
describe.skipIf(!fixturePresent && !requireFixture)('pinned usage-core source comparison', () => {
  function upstream() {
    const raw = execFileSync('git', ['-C', fixture, 'show', `${PIN}:usage-core.js`], { encoding: null })
    expect(createHash('sha256').update(raw).digest('hex')).toBe(SHA256)
    expect(raw.equals(readFileSync(resolve(fixture, 'usage-core.js')))).toBe(true)
    const module = { exports: {} as Oracle }
    runInNewContext(raw.toString('utf8'), { module, Date }, { timeout: 1000 })
    return { raw, core: module.exports }
  }

  it('matches actual upstream aggregation, heatmap, sorting and chart primitives for equivalent native facts', () => {
    const { core } = upstream()
    const record = extractUsageFromEvents('native-session', 'c:/workspace', NOW, [
      { event: { type: 'assistant/message', seq: 1, time: NOW, data: {
        usage: { inputTokens: 60, cacheReadTokens: 40, outputTokens: 10 }, message: { source: { model: 'native-model' } },
      } } },
    ])
    const foreignShape = { cascadeId: record.sessionId, workspace: record.cwd, calls: record.calls, days: record.days }
    const original = core.aggregateUsageRollup!([foreignShape], '7d', 0, 'en', new Date(NOW))
    const native = aggregateUsageRollup([record], { rangeId: '7d', nowDate: new Date(NOW) })
    for (const key of ['tokens', 'calls', 'mainTokens', 'subagentTokens', 'sessions', 'activeDays', 'totalInput', 'cacheHitRate', 'grid'] as const) {
      expect(native[key], key).toEqual(original[key])
    }
    // Upstream exposes an unused model.total=0; the native row contract has no such field.
    expect(native.models).toEqual(original.models.map(({ total: _total, ...row }: Record<string, unknown>) => row))
    expect(native.topModel).toBe(original.model)
    expect(native.modelDays.map(({ date, models }) => ({ date, models }))).toEqual(original.modelDays)
    const totals = { [DAY]: 100, '2026-12-01': 5 }
    expect(homeHeatGrid(totals, new Date(NOW))).toEqual(core.homeHeatGrid!(totals, new Date(NOW)))
    for (const value of [0, 1, 999, 1000, 1200, 2_500_000, 1e9]) {
      expect(formatHomeCount(value)).toBe(core.formatHomeCount!(value))
      expect(formatCompactTokens(value)).toBe(core.formatCompactTokens!(value))
      expect(axisMax(value)).toBe(core.axisMax!(value))
    }
    expect(homeChartTicks([16, 22, 38, 20, 15, 60], 170)).toEqual(core.homeChartTicks!([16, 22, 38, 20, 15, 60], 170))
  })

  it.each(['5h', 'weekly'] as const)('matches actual upstream %s burn forecasts within the reported live window', window => {
    const { core } = upstream()
    const span = window === '5h' ? 18_000_000 : 604_800_000
    for (const remaining of [0, 0.1, 0.4, 0.99, 1]) {
      // Native reset ownership deliberately differs: elapsed time cannot invent provider remaining.
      for (const fraction of [0.01, 0.2, 0.6, 1]) {
        const bucket = { remaining, resetAt: NOW + fraction * span }
        expect(quotaForecast(bucket, window, NOW)).toEqual(core.quotaForecast!(bucket, window, NOW))
      }
    }
  })

  it('explicitly differs from foreign reset inference to preserve the native provider remaining owner', () => {
    const { core } = upstream()
    const bucket = { remaining: .2, resetAt: NOW - 1 }
    expect(core.quotaRemaining!(bucket, NOW)).toBe(1)
    expect(quotaRemaining(bucket, NOW)).toBe(.2)
    expect(core.quotaRemaining!({ resetAt: NOW - 1 }, NOW)).toBe(1)
    expect(quotaRemaining({ resetAt: NOW - 1 }, NOW)).toBeNull()
  })

  it('accounts for raw git-show bytes and every source line with contiguous disjoint hashed segments', () => {
    const { raw } = upstream()
    const review = JSON.parse(readFileSync(resolve('docs/upstream-evidence/usage-runtime-review.json'), 'utf8'))
    expect(review).toMatchObject({ schemaVersion: 1, upstreamCommit: PIN, completeParity: false })
    expect(review.sourceFiles).toHaveLength(1)
    const file = review.sourceFiles[0]
    expect(file).toMatchObject({ file: 'usage-core.js', bytes: 30561, lines: 396, sha256: SHA256 })
    const lines = raw.toString('utf8').split('\n'); if (lines.at(-1) === '') lines.pop()
    let next = 1
    for (const segment of file.segments) {
      expect(segment.startLine).toBe(next)
      expect(segment.endLine).toBeGreaterThanOrEqual(next)
      expect(segment.sha256).toBe(createHash('sha256').update(lines.slice(next - 1, segment.endLine).join('\n')).digest('hex'))
      expect(['adapted', 'adapted-with-differences', 'native-owned', 'no-active-consumer', 'partial']).toContain(segment.status)
      expect(segment.behavior.length).toBeGreaterThan(15)
      expect(segment.mapping.length).toBeGreaterThan(50)
      for (const path of [...segment.nativeFiles, ...segment.tests]) expect(existsSync(resolve(path)), path).toBe(true)
      next = segment.endLine + 1
    }
    expect(next).toBe(397)
  })
})
