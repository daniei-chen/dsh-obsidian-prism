import { describe, expect, it, vi } from 'vitest'
import { createNativeRateSource, firstNativeTokenTime, readNativeRateEvents } from '../src/theme/client/runtime/native-rate-source.ts'
import { deriveSessionTelemetry } from '../src/theme/client/runtime/telemetry-core.ts'

const event = (type: string, time: number, data: Record<string, unknown>, surfaceOp?: string) => ({
  type: 'event', event: { type, time, data, ...(surfaceOp ? { surfaceOp } : {}) },
})

describe('native event-window rate projection', () => {
  it('reconstructs upstream packed text, reasoning and tool-call first-token times', () => {
    expect(firstNativeTokenTime([{ type: 'text-chunks', time0: 100, index: 0, dt: [300, 200], texts: ['', '  ', 'response'] }])).toBe(400)
    expect(firstNativeTokenTime([{ type: 'reasoning-chunks', time0: 400, index: 0, dt: [10], texts: ['plan', ''] }])).toBe(400)
    expect(firstNativeTokenTime([{ type: 'tool-call-chunks', time0: 500, index: 0, dt: [], name: 'read', args: [] }])).toBe(500)
    expect(firstNativeTokenTime([{ type: 'tool-call-chunks', time0: 500, index: 0, dt: [50], args: ['', '{}'] }])).toBe(550)
    expect(firstNativeTokenTime([{ type: 'chunk', time: 700, chunk: { type: 'text-delta', text: 'x' } }])).toBe(700)
    expect(firstNativeTokenTime([{ type: 'chunk', time: 700, chunk: { type: 'usage', usage: { outputTokens: 1 } } }])).toBeNull()
  })

  it('maps retries, provider identity, timing and token subsets without retaining transcript or tool arguments', () => {
    const nodes = readNativeRateEvents([
      event('step/start', 1000, { turn: 4, step: 2 }),
      event('llm/retry-started', 1400, { turn: 4, step: 2, retryId: 'private', retry: 1 }),
      event('assistant/message', 2200, {
        turn: 4, step: 2,
        message: { id: 'message-42', source: { kind: 'model', provider: 'native-provider', model: 'native-model' },
          content: [{ type: 'tool-call', name: 'read', arguments: 'private tool args' }, { type: 'reasoning', text: 'private reasoning' }] },
        usage: { outputTokens: 20, reasoningTokens: 4 },
        stream: [{ type: 'text-chunks', time0: 1200, index: 0, dt: [], texts: ['private stream text'] }],
      }, 'append'),
    ] as never)
    expect(nodes).toEqual([
      { kind: 'model-retry', turn: 4, step: 2, retryState: 'started' },
      { kind: 'assistant', turn: 4, step: 2, identity: 'message-42', blocks: [{ kind: 'tool-call' }],
        usage: { outputTokens: 20, reasoningTokens: 4 }, providerMetadata: { provider: 'native-provider', model: 'native-model' },
        timing: { stepStartTime: 1000, firstTokenTime: 1200, completedTime: 2200 } },
    ])
    expect(JSON.stringify(nodes)).not.toContain('private')
    const invalidCount = readNativeRateEvents([event('assistant/message', 3000, {
      turn: 1, step: 3,
      message: { source: { kind: 'model', provider: 'p', model: 'm' }, content: [{ type: 'text', text: 'private' }] },
      usage: { outputTokens: 'private usage payload' },
      stream: [{ type: 'text-chunks', time0: 2100, index: 0, dt: [], texts: ['private stream'] }],
    }, 'append')] as never)
    expect(Number.isNaN((invalidCount[0] as { usage: { outputTokens: number } }).usage.outputTokens)).toBe(true)
    expect(JSON.stringify(invalidCount)).not.toContain('private')
  })

  it('feeds real event identities into model-specific MAD and tool-window classification', () => {
    const entries = []
    for (let step = 0; step < 5; step += 1) {
      const start = step * 5000
      entries.push(event('step/start', start, { turn: 1, step }))
      entries.push(event('assistant/message', start + 2100, {
        turn: 1, step,
        message: { source: { kind: 'model', provider: 'p', model: 'm' }, content: [{ type: 'text', text: 'private' }] },
        usage: { outputTokens: 40 },
        stream: [{ type: 'text-chunks', time0: start + 100, index: 0, dt: [], texts: ['private'] }],
      }, 'append'))
    }
    const start = 25000
    entries.push(event('step/start', start, { turn: 1, step: 5 }))
    entries.push(event('assistant/message', start + 900, {
      turn: 1, step: 5,
      message: { source: { kind: 'model', provider: 'p', model: 'm' }, content: [{ type: 'text', text: 'private' }] },
      usage: { outputTokens: 300 },
      stream: [{ type: 'text-chunks', time0: start + 100, index: 0, dt: [], texts: ['private'] }],
    }, 'append'))
    const mad = deriveSessionTelemetry({ nodes: readNativeRateEvents(entries as never), running: false })
    expect(mad).toMatchObject({ latestTps: null, latestTpsReasons: ['short-outlier'] })

    const toolStart = 30000
    entries.push(event('step/start', toolStart, { turn: 2, step: 0 }))
    entries.push(event('assistant/message', toolStart + 2100, {
      turn: 2, step: 0,
      message: { source: { kind: 'model', provider: 'p', model: 'm' },
        content: [{ type: 'tool-call', name: 'read', arguments: 'private' }] },
      usage: { outputTokens: 50 },
      stream: [{ type: 'tool-call-chunks', time0: toolStart + 2000, index: 0, dt: [], name: 'read', args: ['private'] }],
    }, 'append'))
    const tool = deriveSessionTelemetry({ nodes: readNativeRateEvents(entries as never), running: false })
    expect(tool).toMatchObject({ latestTps: null, latestTpsReasons: ['short-tool-window'], ttftSeconds: 2 })
  })

  it('notifies only when settled assistant rates or started retries change and releases the event feed while inactive', () => {
    let snapshot = { revision: 0, entries: [] as readonly never[], change: { kind: 'replace', entries: [] as readonly never[] } }
    const listeners = new Set<() => void>()
    const feed = {
      getSnapshot: () => snapshot,
      subscribe: vi.fn((listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener) }),
    }
    const source = createNativeRateSource(feed)
    const changed = vi.fn()
    const release = source.subscribe(changed)
    expect(source.getSnapshot()).toEqual([])
    snapshot = { revision: 1, entries: [...snapshot.entries, event('step/start', 1000, { turn: 1, step: 1 })] as never,
      change: { kind: 'append', entries: [event('step/start', 1000, { turn: 1, step: 1 })] as never } }
    for (const listener of listeners) listener()
    expect(changed).not.toHaveBeenCalled()

    snapshot = { revision: 2, entries: [...snapshot.entries, { type: 'transient', event: { type: 'assistant/live-chunk', data: { turn: 1, step: 1 } } }] as never,
      change: { kind: 'append', entries: [{ type: 'transient', event: { type: 'assistant/live-chunk', data: { turn: 1, step: 1 } } }] as never } }
    for (const listener of listeners) listener()
    expect(changed).not.toHaveBeenCalled()

    const settled = event('assistant/message', 2000, { turn: 1, step: 1,
      message: { source: { kind: 'model', provider: 'p', model: 'm' }, content: [{ type: 'text', text: 'private' }] },
      usage: { outputTokens: 40 }, stream: [{ type: 'text-chunks', time0: 1100, index: 0, dt: [], texts: ['response'] }],
    }, 'append')
    snapshot = { revision: 3, entries: [...snapshot.entries, settled] as never, change: { kind: 'append', entries: [settled] as never } }
    for (const listener of listeners) listener()
    expect(changed).toHaveBeenCalledOnce()
    expect(source.getSnapshot()).toMatchObject([{ kind: 'assistant', timing: { firstTokenTime: 1100 } }])
    expect(JSON.stringify(source.getSnapshot())).not.toContain('private')
    release()
    expect(feed.subscribe).toHaveBeenCalledOnce()
    expect(listeners.size).toBe(0)
    expect(source.getSnapshot()).toMatchObject([{ kind: 'assistant' }])
  })
})
