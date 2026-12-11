import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { classifyNativeRateSamples, deriveSessionTelemetry, isShortBurstRateSample, type NativeRateSample } from '../src/theme/client/runtime/telemetry-core.ts'

function assistantNode({ ttftMs, decodeMs, tokens }: { ttftMs: number; decodeMs: number; tokens: number }) {
  return {
    kind: 'assistant',
    turn: 1,
    usage: { outputTokens: tokens },
    timing: { stepStartTime: 0, firstTokenTime: ttftMs, completedTime: ttftMs + decodeMs },
  } as never
}

describe('upstream short-burst throughput guard', () => {
  it('matches the beta.10 sub-second rate and TTFT-ratio boundaries', () => {
    expect(isShortBurstRateSample({ durationSeconds: 0.4, ttftSeconds: 0.2, tokens: 321, tps: 802.5 })).toBe(true)
    expect(isShortBurstRateSample({ durationSeconds: 0.2, ttftSeconds: 3, tokens: 100, tps: 500 })).toBe(true)
    expect(isShortBurstRateSample({ durationSeconds: 0.8, ttftSeconds: 0, tokens: 640, tps: 800 })).toBe(false)
    expect(isShortBurstRateSample({ durationSeconds: 1, ttftSeconds: 0.01, tokens: 2000, tps: 2000 })).toBe(false)
    expect(isShortBurstRateSample({ durationSeconds: 0.2, ttftSeconds: 0.1, tokens: 0, tps: 0 })).toBe(false)
  })

  it('suppresses only the latest implausible rate while retaining TTFT and token usage', () => {
    const telemetry = deriveSessionTelemetry({
      nodes: [assistantNode({ ttftMs: 1200, decodeMs: 300, tokens: 900 })],
      running: false,
      tokenUsage: { uncachedInputTokens: 40, outputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0 },
      sessionStats: { turns: 1, steps: 1, llmMs: 1500, toolMs: 0, ttftMs: 1200, ttftSteps: 1, decodeMs: 300, decodeTokens: 900 },
    })
    expect(telemetry).toMatchObject({
      ttftSeconds: 1.2,
      latestTps: null,
      latestTpsUnreliable: true,
      tps: null,
      totalTokens: 940,
    })
  })

  it('does not rebuild a whole-session average from a potentially partial node window after a burst', () => {
    const telemetry = deriveSessionTelemetry({
      nodes: [
        assistantNode({ ttftMs: 400, decodeMs: 2000, tokens: 100 }),
        assistantNode({ ttftMs: 900, decodeMs: 250, tokens: 600 }),
      ],
      running: false,
      sessionStats: { turns: 2, steps: 2, llmMs: 3550, toolMs: 0, ttftMs: 1300, ttftSteps: 2, decodeMs: 2250, decodeTokens: 700 },
    })
    expect(telemetry).toMatchObject({
      ttftSeconds: 0.9,
      latestTps: null,
      latestTpsUnreliable: true,
      tps: null,
    })

    const normal = deriveSessionTelemetry({ nodes: [assistantNode({ ttftMs: 250, decodeMs: 2000, tokens: 100 })], running: false })
    expect(normal).toMatchObject({ latestTps: 50, latestTpsUnreliable: false, tps: 50 })
  })

  it('keeps a later trustworthy latest sample instead of the contaminated session aggregate', () => {
    const telemetry = deriveSessionTelemetry({
      nodes: [
        assistantNode({ ttftMs: 1200, decodeMs: 300, tokens: 900 }),
        assistantNode({ ttftMs: 400, decodeMs: 2000, tokens: 100 }),
      ],
      running: false,
      sessionStats: { turns: 2, steps: 2, llmMs: 3900, toolMs: 0, ttftMs: 1600, ttftSteps: 2, decodeMs: 2300, decodeTokens: 1000 },
    })
    expect(telemetry).toMatchObject({ latestTps: 50, latestTpsUnreliable: false, tps: 50 })
  })
})

describe('native request scope and beta.10 model rate profiles', () => {
  const baseline = (profile = 'provider/model', count = 5): NativeRateSample[] => Array.from({ length: count }, () => ({
    durationSeconds: 2, ttftSeconds: 0.2, tokens: 100, tps: 50, profile, toolOnly: false,
  }))
  const short = (patch: Partial<NativeRateSample> = {}): NativeRateSample => ({
    durationSeconds: 0.8, ttftSeconds: 0.1, tokens: 400, tps: 500, profile: 'provider/model', toolOnly: false, ...patch,
  })

  it('warms MAD after five sustained samples and isolates opaque provider/model identities', () => {
    expect(classifyNativeRateSamples([...baseline(undefined, 4), short()]).at(-1)?.reasons).toEqual([])
    expect(classifyNativeRateSamples([...baseline(), short()]).at(-1)).toEqual({ outlier: true, reasons: ['short-outlier'] })
    expect(classifyNativeRateSamples([...baseline('another-provider/model'), short()]).at(-1)?.reasons).toEqual([])
    expect(classifyNativeRateSamples([...baseline(), short({ profile: null })]).at(-1)?.reasons).toEqual([])
  })

  it('flags sustained outliers without rejecting their real high throughput or contaminating the input', () => {
    const samples = [...baseline(), short({ durationSeconds: 2, tokens: 1000 })]
    const before = structuredClone(samples)
    expect(classifyNativeRateSamples(samples).at(-1)).toEqual({ outlier: true, reasons: [] })
    expect(samples).toEqual(before)
  })

  it('preserves median/MAD spread, exact threshold equality and excludes invalid baselines', () => {
    const spread = [10, 20, 30, 100, 200].map(tps => short({ tps, tokens: tps * 2, durationSeconds: 2 }))
    // median=30, MAD=20 => max(240,270)=270
    expect(classifyNativeRateSamples([...spread, short({ tps: 270 })]).at(-1)?.reasons).toEqual([])
    expect(classifyNativeRateSamples([...spread, short({ tps: 271 })]).at(-1)?.reasons).toEqual(['short-outlier'])
    const invalid = baseline().map(sample => ({ ...sample, initialReasons: ['retry-scope'] as const }))
    expect(classifyNativeRateSamples([...invalid, short()]).at(-1)?.reasons).toEqual([])
  })

  it('distinguishes a tool-only short wait from text and keeps the upstream reason priority', () => {
    const sample = short({ durationSeconds: 0.5, ttftSeconds: 10, tokens: 50, tps: 100, toolOnly: true })
    expect(classifyNativeRateSamples([sample])[0]?.reasons).toEqual(['short-tool-window'])
    expect(classifyNativeRateSamples([{ ...sample, toolOnly: false }])[0]?.reasons).toEqual([])
    expect(classifyNativeRateSamples([{ ...sample, ttftSeconds: 9.9 }])[0]?.reasons).toEqual([])
    expect(classifyNativeRateSamples([{ ...sample, durationSeconds: 1 }])[0]?.reasons).toEqual([])
  })

  it('retains the upstream nonfinite-rate guard without poisoning a model baseline', () => {
    expect(classifyNativeRateSamples([short({ tps: Infinity })])[0]?.reasons).toContain('nonfinite-rate')
    expect(classifyNativeRateSamples([short({ tps: null, tokens: null })])[0]?.reasons).toEqual([])
    const invalid = Array.from({ length: 5 }, () => short({ tps: Infinity, durationSeconds: 2 }))
    expect(classifyNativeRateSamples([...invalid, short()]).at(-1)?.outlier).toBe(false)
  })

  it('quarantines native tool-only windows but preserves token totals and latency', () => {
    const tool = { ...assistantNode({ ttftMs: 10000, decodeMs: 500, tokens: 50 }) as object,
      blocks: [{ kind: 'reasoning', text: 'Plan' }, { kind: 'tool-call', callId: 'test', name: 'read', argsRaw: '{}' }],
    } as never
    const result = deriveSessionTelemetry({ nodes: [tool], running: false,
      tokenUsage: { uncachedInputTokens: 20, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 } })
    expect(result).toMatchObject({ latestTps: null, latestTpsReasons: ['short-tool-window'], totalTokens: 70, ttftSeconds: 10 })
    const withText = { ...tool as object, blocks: [{ kind: 'tool-call' }, { kind: 'text', text: 'Result' }] } as never
    expect(deriveSessionTelemetry({ nodes: [withText], running: false }).latestTps).toBe(100)
  })

  it('correlates only a started retry with the same turn and step', () => {
    const node = { ...assistantNode({ ttftMs: 500, decodeMs: 2000, tokens: 100 }) as object, step: 2 } as never
    const retry = { kind: 'model-retry', turn: 1, step: 2, retryState: 'started' } as never
    expect(deriveSessionTelemetry({ nodes: [retry, node], running: false })).toMatchObject({
      latestTps: null, latestTpsReasons: ['retry-scope'], latestTpsUnreliable: true,
    })
    for (const patch of [{ retryState: 'scheduled' }, { retryState: 'cancelled' }, { turn: 2 }, { step: 1 }]) {
      expect(deriveSessionTelemetry({ nodes: [{ ...retry as object, ...patch } as never, node], running: false }).latestTps).toBe(50)
    }
  })

  it.each([-1, 1.5, Number.POSITIVE_INFINITY, Number.NaN])('rejects malformed output usage %s without showing an older rate', tokens => {
    const result = deriveSessionTelemetry({ nodes: [assistantNode({ ttftMs: 100, decodeMs: 2000, tokens: 100 }),
      assistantNode({ ttftMs: 400, decodeMs: 2000, tokens })], running: false })
    expect(result).toMatchObject({ latestTps: null, latestTpsReasons: ['token-scope'], ttftSeconds: 0.4 })
  })

  it('uses the native reasoning subset contract and never guesses a missing model from the current selection', () => {
    const node = { ...assistantNode({ ttftMs: 100, decodeMs: 800, tokens: 400 }) as object,
      usage: { outputTokens: 400, reasoningTokens: 401 },
    } as never
    expect(deriveSessionTelemetry({ nodes: [node], running: false }).latestTpsReasons).toEqual(['token-scope'])
    const nodes = baseline().map(() => ({ ...assistantNode({ ttftMs: 100, decodeMs: 2000, tokens: 100 }) as object,
      providerMetadata: { provider: 'fixture', model: 'model' },
    }) as never)
    const target = assistantNode({ ttftMs: 100, decodeMs: 800, tokens: 400 })
    expect(deriveSessionTelemetry({ nodes: [...nodes, target], running: false,
      modelSelection: { lastUsed: { provider: 'fixture', model: 'model' } } }).latestTpsUnreliable).toBe(false)
    const withIdentity = { ...target as object, requestConfig: { provider: 'fixture', model: 'model' } } as never
    expect(deriveSessionTelemetry({ nodes: [...nodes, withIdentity], running: false }).latestTpsReasons).toEqual(['short-outlier'])
  })

  const upstreamPath = '.artifacts/upstream-prism-audit/vendor/pulse-dashboard/sidecars/panel/rate-quality.mjs'
  it.skipIf(!existsSync(upstreamPath))('matches the fixed upstream classifier over boundary and spread samples', () => {
    const source = readFileSync(upstreamPath, 'utf8').replaceAll('export ', '')
    const upstream = runInNewContext(`${source}\nclassifyRates`)
    const cases = [...baseline(), ...[0.2, 0.5, 0.8, 1, 2].flatMap(durationSeconds => [100, 400, 800, 801].flatMap(tps => [true, false].map(toolOnly =>
      short({ durationSeconds, tps, tokens: tps * durationSeconds, toolOnly, ttftSeconds: 10 }))))]
    const expected = upstream(cases.map(sample => ({ duration: sample.durationSeconds, ttft: sample.ttftSeconds,
      decodeTokens: sample.tokens, tps: sample.tps, profile: sample.profile, toolOnly: sample.toolOnly, reasons: [] })))
    expect(classifyNativeRateSamples(cases)).toEqual(expected.map((sample: { reasons: string[]; outlier: boolean }) => ({ reasons: Array.from(sample.reasons), outlier: sample.outlier })))
  })
})
