import { describe, expect, it } from 'vitest'
import { parseTelemetryMetrics, resolveTelemetryBlockOrder, resolveTelemetryMetrics, sanitizeTelemetryBlockOrder, sanitizeTelemetryMetrics } from '../src/theme/shared/telemetry-presentation.ts'

describe('upstream telemetry preferences', () => {
  it('retains supported unique metrics and restores upstream defaults for empty or unknown choices', () => {
    expect([...parseTelemetryMetrics(' TTFT, speed, ttft, fake ')!]).toEqual(['ttft', 'speed'])
    expect([...parseTelemetryMetrics(new Set(['cache', 'context']))!]).toEqual(['cache', 'context'])
    expect(parseTelemetryMetrics([{}, 'unknown', false])).toBeNull()
    expect([...resolveTelemetryMetrics('', 'compact')]).toEqual(['auto', 'speed', 'cache', 'context'])
    expect([...resolveTelemetryMetrics(null, 'both')]).toEqual(['five', 'week', 'speed', 'cache', 'context'])
    expect([...resolveTelemetryMetrics('tokens', 'both')]).toEqual(['tokens'])
  })

  it('bounds storage, rejects invalid shapes and canonicalizes selection', () => {
    expect(sanitizeTelemetryMetrics(['tokens', 'speed', 'tokens'])).toBe('speed,tokens')
    expect(sanitizeTelemetryMetrics('')).toBe('')
    expect(sanitizeTelemetryMetrics([])).toBe('')
    for (const raw of [null, {}, 1, 'x'.repeat(129), Array(17).fill('speed'), 'unknown']) expect(sanitizeTelemetryMetrics(raw)).toBeUndefined()
  })

  it('completes a partial block order without duplicates and bounds imported values', () => {
    expect(resolveTelemetryBlockOrder('quota, perf,quota,invalid')).toEqual(['quota', 'perf', 'ctx'])
    expect(resolveTelemetryBlockOrder([false, 'PERF', 'ctx'])).toEqual(['perf', 'ctx', 'quota'])
    expect(sanitizeTelemetryBlockOrder('ctx,perf,quota')).toBe('')
    expect(sanitizeTelemetryBlockOrder('')).toBe('')
    expect(sanitizeTelemetryBlockOrder('quota')).toBe('quota,ctx,perf')
    for (const raw of [null, {}, false, 'x'.repeat(129), Array(17).fill('perf')]) expect(sanitizeTelemetryBlockOrder(raw)).toBeUndefined()
  })
})
