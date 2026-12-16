import { describe, expect, it } from 'vitest'
import { formatCacheHitRate } from '../src/theme/client/runtime/cache-rate-format.ts'
import { deriveSessionTelemetry } from '../src/theme/client/runtime/telemetry-core.ts'
import { aggregateUsageRollup, buildSummaryFallbackRollup } from '../src/theme/client/runtime/usage-core.ts'
import { deriveUsageSubagentSplit } from '../src/theme/client/runtime/native-task-usage.ts'

describe('cache hit-rate formatting', () => {
  it.each([
    [0, '0%'],
    [-0, '0%'],
    [0.25, '25%'],
    [0.457, '46%'],
    [0.99, '99%'],
    [0.9949, '99%'],
    [1, '100%'],
  ] as const)('formats %s without changing ordinary integer-percentage rounding', (rate, label) => {
    expect(formatCacheHitRate(rate)).toBe(label)
  })

  it.each([0.995, 0.999, 0.9995, 0.999999, 1 - Number.EPSILON])(
    'does not label a non-perfect hit rate of %s as 100%%', (rate) => {
      expect(formatCacheHitRate(rate)).toBe('<100%')
    },
  )

  it.each([null, undefined, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0.001, 1.001])(
    'keeps unavailable or invalid rate %s unavailable instead of clamping it to a success value', (rate) => {
      expect(formatCacheHitRate(rate)).toBe('—')
      expect(formatCacheHitRate(rate, '--')).toBe('--')
    },
  )

  it('keeps incomplete cache data unavailable in the dashboard and session telemetry', () => {
    const tokenUsage = { uncachedInputTokens: 60, cacheReadTokens: 40, cacheWriteTokens: 0, outputTokens: 10,
      cacheReadIncomplete: true as const }
    const record = buildSummaryFallbackRollup({ sessionId: 'incomplete', updatedAt: 1,
      projections: { values: { tokenUsage } } })!
    expect(aggregateUsageRollup([record])).toMatchObject({ tokens: 110, cacheHitRate: null })
    expect(deriveSessionTelemetry({ nodes: [], running: false, tokenUsage })).toMatchObject({ totalTokens: 110, cacheHitRate: null })
  })

  it('keeps malformed or overflowing token usage out of totals while retaining a still-valid cache rate', () => {
    expect(deriveSessionTelemetry({ nodes: [], running: false, tokenUsage: {
      uncachedInputTokens: 60, cacheReadTokens: 40, cacheWriteTokens: 0, outputTokens: Number.NaN,
    } })).toMatchObject({ totalTokens: null, cacheHitRate: 0.4 })
    expect(deriveSessionTelemetry({ nodes: [], running: false, tokenUsage: {
      uncachedInputTokens: Number.MAX_SAFE_INTEGER, cacheReadTokens: 1, cacheWriteTokens: 0, outputTokens: 0,
    } })).toMatchObject({ totalTokens: null, cacheHitRate: null })
    expect(deriveSessionTelemetry({ nodes: [], running: false, tokenUsage: {
      uncachedInputTokens: '60' as never, cacheReadTokens: '40' as never, cacheWriteTokens: 0, outputTokens: 10,
    } })).toMatchObject({ totalTokens: null, cacheHitRate: null })
  })

  it('keeps pending task totals unknown instead of showing partial totals as complete zeroes', () => {
    const split = deriveUsageSubagentSplit([
      { sessionId: 'parent', updatedAt: 1, cwd: '', subagent: false, parentSessionId: '', calls: 0,
        hasModelDetail: false, days: {}, usageObservation: { tokens: 3, complete: true } },
      { sessionId: 'child', updatedAt: 1, cwd: '', subagent: true, parentSessionId: 'parent', calls: 0,
        hasModelDetail: false, days: {}, usageObservation: { tokens: null, complete: false } },
    ], 'parent')
    expect(split).toMatchObject({ ownTokens: 3, delegatedTokens: null, subagents: 1,
      loadedSubagents: 0, state: 'partial' })
    expect(deriveSessionTelemetry({ nodes: [], running: false, subagentSplit: split }))
      .toMatchObject({ ownTokens: 3, delegatedTokens: null, subagents: 1 })
  })

  it.each([
    [1, 999, 0, '<100%'],
    [0, 999, 1, '<100%'],
    [0, 1000, 0, '100%'],
    [1000, 0, 0, '0%'],
    [0, 0, 0, '—'],
  ] as const)('formats dashboard and telemetry data consistently for uncached=%s, hits=%s, writes=%s', (
    uncachedInputTokens, cacheReadTokens, cacheWriteTokens, label,
  ) => {
    const tokenUsage = { uncachedInputTokens, cacheReadTokens, cacheWriteTokens, outputTokens: 10 }
    const record = buildSummaryFallbackRollup({
      sessionId: 'cache-format-regression',
      updatedAt: Date.parse('2026-11-29T00:00:00Z'),
      projections: { values: { tokenUsage } },
    })
    expect(record).not.toBeNull()
    const dashboard = aggregateUsageRollup([record!])
    const telemetry = deriveSessionTelemetry({ nodes: [], running: false, tokenUsage })
    expect(dashboard.cacheHitRate).toBe(telemetry.cacheHitRate)
    expect(formatCacheHitRate(dashboard.cacheHitRate)).toBe(label)
    expect(formatCacheHitRate(telemetry.cacheHitRate)).toBe(label)
    if (label === '—') expect(formatCacheHitRate(dashboard.cacheHitRate, '--')).toBe('--')
  })
})
