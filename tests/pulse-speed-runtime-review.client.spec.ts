// SPDX-License-Identifier: GPL-3.0-only
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { type RateAssistantNode, type RateNode } from '../src/theme/client/runtime/native-rate-source.ts'
import { deriveSessionTelemetry } from '../src/theme/client/runtime/telemetry-core.ts'
import { deriveTelemetrySpeedDetails, TELEMETRY_SPEED_LABELS } from '../src/theme/client/runtime/telemetry-speed.ts'
import { PRISM_LOCALE_CODES } from '../src/theme/shared/i18n.ts'

const model = { provider: 'fixture', model: 'A' }
const sessionStats = { turns: 3, steps: 7, llmMs: 25000, toolMs: 0, ttftMs: 1000, ttftSteps: 7, decodeMs: 20000, decodeTokens: 3000 }
function sample(step: number, outputTokens: number, duration = 2000, overrides: Partial<RateAssistantNode> = {}): RateAssistantNode {
  return { kind: 'assistant', turn: 1, step, blocks: [], providerMetadata: model,
    timing: { stepStartTime: 0, firstTokenTime: 250, completedTime: 250 + duration }, usage: { outputTokens }, ...overrides }
}

describe('Pulse native speed scopes', () => {
  it('weights the last five representative steps by decode time and keeps the actual latest step and session totals separate', () => {
    const nodes = [sample(1, 1000), sample(2, 100), sample(3, 100), sample(4, 200), sample(5, 100),
      sample(6, 100, 4000), sample(7, 1000, 2000, { providerMetadata: { ...model, provider: 'other' } }), sample(8, 10)]
    expect(deriveTelemetrySpeedDetails({ nodes, sessionStats, modelSelection: { lastUsed: model } })).toEqual({
      latestTps: 5, windowTps: 600 / 12, sessionTps: 150,
    })
    expect(deriveTelemetrySpeedDetails({ nodes: [sample(1, 20)] })).toEqual({ latestTps: 10, windowTps: 10, sessionTps: null })
  })

  it('does not label a preceding step or session mean as the latest rate when timing is missing', () => {
    const nodes = [sample(1, 120), sample(2, 100, 0)]
    expect(deriveTelemetrySpeedDetails({ nodes, sessionStats })).toEqual({ latestTps: null, windowTps: 60, sessionTps: 150 })
    expect(deriveTelemetrySpeedDetails({ nodes: [], sessionStats })).toEqual({ latestTps: null, windowTps: null, sessionTps: 150 })
  })

  it('uses stable message identity to ignore repeated settlements and quarantine conflicting copies', () => {
    const first = sample(1, 100, 2000, { identity: 'message-1' })
    const same = sample(1, 100, 2000, { identity: 'message-1' })
    expect(deriveTelemetrySpeedDetails({ nodes: [first, same] })).toEqual({ latestTps: 50, windowTps: 50, sessionTps: null })

    const conflict = sample(1, 200, 1000, { identity: 'message-1' })
    expect(deriveTelemetrySpeedDetails({ nodes: [first, conflict] })).toEqual({ latestTps: null, windowTps: null, sessionTps: null })
    const telemetry = deriveSessionTelemetry({ nodes: [first, conflict], running: false })
    expect(telemetry.latestTpsReasons).toEqual(['duplicate-scope'])
    expect(telemetry.rateReasonCounts['duplicate-scope']).toBe(1)
  })

  it('agrees with native rejection of started retries, token scope, tool-only waits and warmed model outliers before window selection', () => {
    const baseline = Array.from({ length: 5 }, (_, i) => sample(i, 100))
    const rejected: RateNode[][] = [
      [{ kind: 'model-retry', turn: 1, step: 5, retryState: 'started' }, sample(5, 400)],
      [sample(5, 100, 2000, { usage: { outputTokens: 100, reasoningTokens: 101 } })],
      [sample(5, 100, 500, { timing: { stepStartTime: 0, firstTokenTime: 10000, completedTime: 10500 }, blocks: [{ kind: 'tool-call' }] })],
      [sample(5, 400, 800)],
    ]
    for (const tail of rejected) {
      const nodes = [...baseline, ...tail]
      expect(deriveSessionTelemetry({ nodes, sessionStats, running: false }).latestTpsUnreliable).toBe(true)
      expect(deriveTelemetrySpeedDetails({ nodes, sessionStats })).toEqual({ latestTps: null, windowTps: 50, sessionTps: null })
      expect(deriveTelemetrySpeedDetails({ nodes: [...nodes, sample(6, 200)], sessionStats })).toEqual({
        latestTps: 100, windowTps: 60, sessionTps: null,
      })
    }
  })
})

const pin = '6a8919dd41ee5db907692d79cbf7094f18787456'
const override = process.env.PRISM_UPSTREAM_SEGMENT_FIXTURE ?? process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE
const fixture = resolve(override ?? '.artifacts/upstream-prism-audit')
const required = override !== undefined || process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const review = JSON.parse(readFileSync('docs/upstream-evidence/pulse-speed-runtime-review.json', 'utf8'))
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

it('maps both Pulse sources continuously to existing native files even without a local upstream fixture', () => {
  expect(review).toMatchObject({ kind: 'source-review', upstreamCommit: pin, completeParity: false })
  expect(review.sourceFiles.map((source: { file: string }) => source.file)).toEqual([
    'vendor/pulse-dashboard/telemetry-speed-card.js', 'vendor/pulse-dashboard/capsule-skin.js',
  ])
  for (const source of review.sourceFiles) {
    let start = 1
    for (const segment of source.segments) {
      expect(segment.startLine).toBe(start)
      expect(segment.endLine).toBeGreaterThanOrEqual(start)
      expect(segment.mapping.trim()).not.toBe('')
      expect(segment.nativeFiles.length).toBeGreaterThan(0)
      for (const file of segment.nativeFiles) expect(statSync(file).isFile()).toBe(true)
      start = segment.endLine + 1
    }
    expect(start).toBe(source.lines + 1)
  }
  for (const path of review.validation) expect(statSync(path).isFile()).toBe(true)
})

it.skipIf(!required && !existsSync(resolve(fixture, '.git')))('verifies both pinned Git blobs, every line hash and all nine pairs of upstream speed labels', () => {
  for (const source of review.sourceFiles) {
    const bytes = execFileSync('git', ['-C', fixture, 'show', `${pin}:${source.file}`])
    const lines = bytes.toString('utf8').split('\n')
    if (lines.at(-1) === '') lines.pop()
    expect(source).toMatchObject({ sha256: hash(bytes), bytes: bytes.length, lines: lines.length })
    for (const segment of source.segments) {
      expect(hash(lines.slice(segment.startLine - 1, segment.endLine).join('\n')), `${source.file}:${segment.startLine}`).toBe(segment.sha256)
    }
    if (source.file.endsWith('telemetry-speed-card.js')) {
      const api = runInNewContext(`${bytes.toString('utf8')}\n__agCsTelemetrySpeedCard`, {}, { timeout: 1000 })
      for (const locale of PRISM_LOCALE_CODES) {
        const labels = api.getLabels(locale)
        expect(TELEMETRY_SPEED_LABELS[locale]).toEqual({ window: labels.winTps, session: labels.sessTps })
      }
    }
  }
})
