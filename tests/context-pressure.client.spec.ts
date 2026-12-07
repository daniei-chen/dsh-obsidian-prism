import { describe, expect, it } from 'vitest'
import { deriveSessionTelemetry, readContextPressure, type TelemetryContextPressure } from '../src/theme/client/runtime/telemetry-core.ts'

const legacy = { provider: 'older-provider', model: 'older-model', contextWindow: 128000 }

describe('native context-pressure projection', () => {
  it('uses the current Harness capacity and next-request estimate without a sampledContext object', () => {
    const telemetry = deriveSessionTelemetry({ nodes: [], running: false,
      contextPressure: { contextWindow: 1048576, pressureTokens: 170000, projectedTokens: 174300 },
      modelSelection: { lastUsed: { provider: 'deepseek-official', model: 'deepseek-flash' } },
    })
    expect(telemetry.maxTokens).toBe(1048576)
    expect(telemetry.usedTokens).toBe(174300)
    expect(telemetry.usedFraction).toBeCloseTo(174300 / 1048576)
    expect(telemetry.model).toBe('deepseek-flash')
  })

  it('keeps native capacity authoritative over an older embedded sample', () => {
    expect(readContextPressure({ contextWindow: 200000, projectedTokens: 100000, sampledContext: legacy }))
      .toEqual({ maxTokens: 200000, usedTokens: 100000 })
  })

  it('retains legacy samples and provider pressure when the projected estimate is absent', () => {
    const telemetry = deriveSessionTelemetry({ nodes: [], running: false,
      contextPressure: { pressureTokens: 64000, sampledContext: legacy },
    })
    expect(telemetry).toMatchObject({ maxTokens: 128000, usedTokens: 64000, usedFraction: .5, model: 'older-model' })
  })

  it.each([0, -1, NaN, Infinity])('does not turn invalid capacity %s into a default or a stale legacy capacity', capacity => {
    expect(readContextPressure({ contextWindow: capacity, projectedTokens: 174300, sampledContext: legacy }))
      .toEqual({ maxTokens: null, usedTokens: 174300 })
  })

  it.each([-1, NaN, Infinity])('does not show invalid usage %s as an empty context', used => {
    expect(readContextPressure({ contextWindow: 200000, projectedTokens: used })).toEqual({ maxTokens: 200000, usedTokens: null })
  })

  it('keeps zero, absent usage and absent capacity distinct and clamps only the visual fraction', () => {
    const telemetry = (contextPressure: TelemetryContextPressure) => deriveSessionTelemetry({ nodes: [], running: false, contextPressure })
    expect(telemetry({ contextWindow: 200000, projectedTokens: 0 })).toMatchObject({ usedTokens: 0, maxTokens: 200000, usedFraction: 0 })
    expect(telemetry({ contextWindow: 200000 })).toMatchObject({ usedTokens: null, maxTokens: 200000 })
    expect(telemetry({ projectedTokens: 174300 })).toMatchObject({ usedTokens: 174300, maxTokens: null, warning: false })
    expect(telemetry({ contextWindow: 200000, projectedTokens: 220000 })).toMatchObject({ usedTokens: 220000, usedFraction: 1, critical: true })
  })
})
