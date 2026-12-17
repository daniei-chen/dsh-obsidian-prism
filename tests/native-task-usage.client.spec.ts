import { describe, expect, it } from 'vitest'
import { deriveUsageSubagentSplit, buildNativeUsageRecords } from '../src/theme/client/runtime/native-task-usage.ts'
import { aggregateUsageRollup, mergeUsageRecordDelta, type SessionDailyModelRollup } from '../src/theme/client/runtime/usage-core.ts'

const projection = (tokens: number) => ({ tokenUsage: {
  uncachedInputTokens: tokens, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0,
} })
const row = (updatedAt: number, options: {
  parentId?: string; origin?: 'subagent' | 'side' | 'rewind'; tokens?: number
  catalog?: { id: string; mode: string }[]
} = {}) => ({
  updatedAt, parentId: options.parentId, origin: options.origin,
  projectionValues: options.tokens === undefined && options.catalog === undefined ? undefined : {
    ...(options.tokens === undefined ? {} : projection(options.tokens)),
    ...(options.catalog === undefined ? {} : { subagentCatalog: options.catalog }),
  },
})

describe('native Pulse task usage adaptation', () => {
  it('uses native settled projections, recursive child catalogs and explicit missing coverage', () => {
    const records = buildNativeUsageRecords({ byId: {
      root: row(10, { tokens: 12, catalog: [
        { id: 'zero', mode: 'continuable' }, { id: 'loaded', mode: 'continuable' },
        { id: 'external', mode: 'external' },
      ] }),
      zero: row(9, { parentId: 'root', origin: 'subagent', tokens: 0, catalog: [
        { id: 'grand', mode: 'one-shot' }, { id: 'root', mode: 'one-shot' },
      ] }),
      loaded: row(8, { parentId: 'root', origin: 'subagent', tokens: 7 }),
      grand: row(7, { parentId: 'zero', origin: 'subagent' }),
      ordinaryFork: row(6, { parentId: 'root', tokens: 900 }),
    } })
    const split = deriveUsageSubagentSplit(records, 'root')
    expect(split).toEqual({ subagents: 4, loadedSubagents: 2, ownTokens: 12, delegatedTokens: 7,
      ownComplete: true, delegatedComplete: false, state: 'partial' })
    expect(records.find(record => record.sessionId === 'ordinaryFork')?.subagent).toBe(false)
    expect(records.find(record => record.sessionId === 'external')?.usageObservation).toEqual({ tokens: null, complete: false })
  })

  it('distinguishes an empty but complete subtree from an unknown subtree', () => {
    const knownZero = buildNativeUsageRecords({ byId: {
      root: row(10, { tokens: 0, catalog: [{ id: 'zero', mode: 'continuable' }] }),
      zero: row(9, { parentId: 'root', origin: 'subagent', tokens: 0 }),
    } })
    expect(deriveUsageSubagentSplit(knownZero, 'root')).toMatchObject({
      subagents: 1, loadedSubagents: 1, ownTokens: 0, delegatedTokens: 0, state: 'ready',
    })
    const unknown = buildNativeUsageRecords({ byId: {
      root: row(10, { tokens: 0, catalog: [{ id: 'unopened', mode: 'continuable' }] }),
    } })
    expect(deriveUsageSubagentSplit(unknown, 'root')).toMatchObject({
      subagents: 1, loadedSubagents: 0, ownTokens: 0, delegatedTokens: null, state: 'partial',
    })
  })

  it('leaves unsafe overflowing totals unavailable and marks the source incomplete', () => {
    const records = buildNativeUsageRecords({ byId: {
      root: { ...row(1), projectionValues: { tokenUsage: {
        uncachedInputTokens: Number.MAX_SAFE_INTEGER, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0,
      } } },
    } })
    expect(deriveUsageSubagentSplit(records, 'root')).toMatchObject({
      ownTokens: null, ownComplete: false, state: 'partial',
    })
  })

  it('folds a native Session identity only once rather than summing repeated rollup snapshots', () => {
    const session = (tokens: number): SessionDailyModelRollup => ({
      sessionId: 'same', updatedAt: 1, cwd: '', subagent: false, parentSessionId: '',
      calls: 1, hasModelDetail: false, days: { '2026-12-11': {
        calls: 1, input: tokens, output: 0, cacheRead: 0, cacheWrite: 0, missingCacheInput: 0,
        total: tokens, hours: new Array(24).fill(0), models: {},
      } },
    })
    expect(aggregateUsageRollup([session(3), session(3)]).tokens).toBe(3)
    expect(aggregateUsageRollup([session(3), session(5)]).tokens).toBe(5)
  })

  it('preserves native completeness metadata when an ordinary usage delta is merged', () => {
    const native = buildNativeUsageRecords({ byId: { root: row(10, { tokens: 12 }) } })[0]!
    const delta: SessionDailyModelRollup = { ...native, usageObservation: undefined,
      days: { '2026-12-11': { calls: 1, input: 1, output: 0, cacheRead: 0, cacheWrite: 0,
        missingCacheInput: 0, total: 1, hours: new Array(24).fill(0), models: {} } } }
    const merged = mergeUsageRecordDelta(native, delta)
    expect(aggregateUsageRollup([merged]).tokens).toBe(13)
    expect(deriveUsageSubagentSplit([merged], 'root')).toMatchObject({ ownTokens: 12, ownComplete: true })
  })

  it('counts duplicate, self, cyclic and malformed catalog members once without throwing', () => {
    const records = buildNativeUsageRecords({ byId: {
      root: row(10, { tokens: 5, catalog: [
        { id: 'a', mode: 'continuable' }, { id: 'a', mode: 'continuable' },
        { id: 'root', mode: 'continuable' }, null as never, { id: 5 } as never,
      ] }),
      a: row(9, { parentId: 'root', origin: 'subagent', tokens: 7, catalog: [
        { id: 'b', mode: 'one-shot' }, { id: 'root', mode: 'one-shot' },
      ] }),
      b: row(8, { parentId: 'a', origin: 'subagent', tokens: 3, catalog: [
        { id: 'root', mode: 'one-shot' }, { id: 'a', mode: 'one-shot' },
      ] }),
    } })
    expect(deriveUsageSubagentSplit(records, 'root')).toEqual({
      subagents: 2, loadedSubagents: 2, ownTokens: 5, delegatedTokens: 10,
      ownComplete: true, delegatedComplete: true, state: 'ready',
    })
  })

  it('infers history-only coverage from day buckets and keeps empty history unknown', () => {
    const complete: SessionDailyModelRollup = {
      sessionId: 'root', updatedAt: 1, cwd: '', subagent: false, parentSessionId: '',
      calls: 1, hasModelDetail: true,
      days: { '2026-12-12': { calls: 1, input: 10, output: 2, cacheRead: 0, cacheWrite: 0,
        missingCacheInput: 0, total: 12, hours: new Array(24).fill(0), models: {} } },
    }
    const child: SessionDailyModelRollup = {
      ...complete, sessionId: 'child', subagent: true, parentSessionId: 'root', days: {},
    }
    expect(deriveUsageSubagentSplit([complete, child], 'root')).toMatchObject({
      ownTokens: 12, ownComplete: true, subagents: 1, loadedSubagents: 0,
      delegatedTokens: null, delegatedComplete: false, state: 'partial',
    })
    expect(deriveUsageSubagentSplit([{ ...complete, days: {} }], 'root')).toMatchObject({
      ownTokens: null, ownComplete: false, state: 'partial',
    })
  })

  it('does not let a partial duplicate observation downgrade a richer Session in task totals', () => {
    const complete: SessionDailyModelRollup = {
      sessionId: 'child', updatedAt: 2, cwd: '', subagent: true, parentSessionId: 'root',
      calls: 1, hasModelDetail: false, days: {}, usageObservation: { tokens: 9, complete: true },
    }
    const partial: SessionDailyModelRollup = {
      ...complete, updatedAt: 3, usageObservation: { tokens: 4, complete: false },
    }
    const root: SessionDailyModelRollup = {
      ...complete, sessionId: 'root', subagent: false, parentSessionId: '',
      usageObservation: { tokens: 5, complete: true },
    }
    expect(deriveUsageSubagentSplit([root, complete, partial], 'root')).toMatchObject({
      delegatedTokens: 9, loadedSubagents: 1, delegatedComplete: true, state: 'ready',
    })
    expect(deriveUsageSubagentSplit([root, partial, complete], 'root')).toMatchObject({
      delegatedTokens: 9, loadedSubagents: 1, delegatedComplete: true, state: 'ready',
    })
  })

  it('treats a rc.3 rewind as an ordinary session rather than a subagent', () => {
    const records = buildNativeUsageRecords({ byId: {
      root: row(10, { tokens: 12 }),
      rewound: row(9, { parentId: 'root', origin: 'rewind', tokens: 7 }),
      side: row(8, { parentId: 'root', origin: 'side', tokens: 3 }),
      delegated: row(7, { parentId: 'root', origin: 'subagent', tokens: 2 }),
    } })

    expect(records.find(record => record.sessionId === 'rewound')).toMatchObject({
      subagent: false, parentSessionId: 'root', usageObservation: { tokens: 7, complete: true },
    })
    expect(records.find(record => record.sessionId === 'side')).toMatchObject({
      subagent: false, parentSessionId: 'root', usageObservation: { tokens: 3, complete: true },
    })
    expect(records.find(record => record.sessionId === 'delegated')).toMatchObject({
      subagent: true, parentSessionId: 'root', usageObservation: { tokens: 2, complete: true },
    })
    expect(deriveUsageSubagentSplit(records, 'root')).toEqual({
      subagents: 1, loadedSubagents: 1, ownTokens: 12, delegatedTokens: 2,
      ownComplete: true, delegatedComplete: true, state: 'ready',
    })
  })
})
