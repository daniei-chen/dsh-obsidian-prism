/** Read only public Session event-window facts; retain no transcript or tool arguments. */
// Modified 2026-12-12: invalidate cached rate nodes when the loaded event window rolls.
export interface RateAssistantNode {
  readonly kind: 'assistant'
  readonly turn: number
  readonly step: number
  /** Stable public message identity used only to detect repeated settlement records. */
  readonly identity?: string
  readonly blocks: readonly { readonly kind: string; readonly text?: string }[]
  readonly usage?: { readonly outputTokens?: unknown; readonly reasoningTokens?: unknown }
  readonly providerMetadata?: { readonly provider: string; readonly model: string }
  readonly requestConfig?: { readonly provider: string; readonly model: string }
  readonly timing?: { readonly stepStartTime: number | null; readonly firstTokenTime: number | null; readonly completedTime: number }
}

export interface RateRetryNode {
  readonly kind: 'model-retry'
  readonly turn: number
  readonly step: number
  readonly retryState: string
}

export type RateNode = RateAssistantNode | RateRetryNode
interface EventEntry { readonly type: string; readonly event: unknown }
interface EventWindow { readonly entries: readonly EventEntry[]; readonly revision: number; readonly change?: { readonly kind: string; readonly entries?: readonly EventEntry[] } }
interface EventFeed { getSnapshot(): EventWindow; subscribe(listener: () => void): () => void }
const EMPTY: readonly RateNode[] = Object.freeze([])

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined
}
function finite(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value) }
function coordinate(data: Record<string, unknown>): string | undefined {
  return Number.isSafeInteger(data.turn) && Number.isSafeInteger(data.step) && (data.turn as number) >= 0 && (data.step as number) >= 0
    ? JSON.stringify([data.turn, data.step]) : undefined
}

/** Same compact run timestamp algebra as Harness assistantStreamFirstTokenTime, without copying text. */
export function firstNativeTokenTime(stream: unknown): number | null {
  if (!Array.isArray(stream)) return null
  for (const value of stream) {
    const run = record(value)
    if (!run) continue
    if (run.type === 'chunk') {
      const chunk = record(run.chunk)
      const token = chunk && ((chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') && typeof chunk.text === 'string' && chunk.text !== ''
        || chunk.type === 'tool-call-delta' && (typeof chunk.argumentsDelta === 'string' && chunk.argumentsDelta !== '' || typeof chunk.name === 'string'))
      if (token && finite(run.time)) return run.time
      continue
    }
    if (!['text-chunks', 'reasoning-chunks', 'tool-call-chunks'].includes(String(run.type)) || !finite(run.time0)) continue
    if (run.type === 'tool-call-chunks' && typeof run.name === 'string') return run.time0
    const fragments = run.type === 'tool-call-chunks' ? run.args : run.texts
    if (!Array.isArray(fragments) || !Array.isArray(run.dt)) continue
    let time = run.time0
    for (let index = 0; index < fragments.length; index += 1) {
      if (index > 0) {
        const delta = run.dt[index - 1]
        if (!finite(delta) || delta < 0) break
        time += delta
      }
      if (typeof fragments[index] === 'string' && fragments[index] !== '') return time
    }
  }
  return null
}

/** Fold the loaded window, including historical compact streams, into metadata-only rate nodes. */
export function readNativeRateEvents(entries: readonly EventEntry[]): readonly RateNode[] {
  const starts = new Map<string, number>()
  const nodes: RateNode[] = []
  for (const entry of entries) {
    if (entry.type !== 'event') continue
    const event = record(entry.event), data = record(event?.data)
    if (!event || !data) continue
    const key = coordinate(data)
    if (!key) continue
    const turn = data.turn as number, step = data.step as number
    if (event.type === 'step/start' && finite(event.time)) { starts.set(key, event.time); continue }
    if (event.type === 'llm/retry-started') {
      nodes.push({ kind: 'model-retry', turn, step, retryState: 'started' })
      continue
    }
    if (event.type !== 'assistant/message' || event.surfaceOp !== 'append' || !finite(event.time)) continue
    const message = record(data.message), usage = record(data.usage), source = record(message?.source)
    const content = Array.isArray(message?.content) ? message.content : []
    const toolOnly = content.some(block => record(block)?.type === 'tool-call')
    const visibleText = content.some(block => {
      const value = record(block)
      return value?.type === 'text' && typeof value.text === 'string' && value.text.trim() !== ''
    })
    const blocks: { kind: string; text?: string }[] = []
    if (toolOnly) blocks.push({ kind: 'tool-call' })
    if (visibleText) blocks.push({ kind: 'text', text: 'present' })
    const identity = source?.kind === 'model' && typeof source.provider === 'string' && typeof source.model === 'string'
      ? { provider: source.provider, model: source.model }
      : undefined
    const messageId = typeof message?.id === 'string' && message.id !== '' ? message.id : undefined
    // Keep malformed-count evidence as NaN for token-scope, never copy opaque payloads.
    const count = (value: unknown) => value === undefined || typeof value === 'number' ? value : Number.NaN
    const outputTokens = count(usage?.outputTokens)
    const reasoningTokens = count(usage?.reasoningTokens)
    nodes.push({ kind: 'assistant', turn, step, blocks,
      ...(messageId === undefined ? {} : { identity: messageId }),
      ...usage === undefined ? {} : { usage: {
        ...(outputTokens === undefined ? {} : { outputTokens }),
        ...(reasoningTokens === undefined ? {} : { reasoningTokens }),
      } },
      ...(identity === undefined ? {} : { providerMetadata: identity }),
      timing: { stepStartTime: starts.get(key) ?? null, firstTokenTime: firstNativeTokenTime(data.stream), completedTime: event.time },
    })
  }
  return nodes.length ? nodes : EMPTY
}

/** Subscribe only while a telemetry seat is mounted; streaming text deltas do not notify readers. */
export function createNativeRateSource(feed: EventFeed) {
  let revision: number | undefined
  let snapshot = EMPTY
  let signature = ''
  let entryCount = 0
  const listeners = new Set<() => void>()
  let unsubscribe: (() => void) | undefined
  const getSnapshot = (): readonly RateNode[] => {
    const current = feed.getSnapshot()
    if (current.revision === revision) return snapshot
    const consecutive = revision !== undefined && current.revision === revision + 1
    revision = current.revision
    const change = current.change
    const pureAppend = consecutive && change?.kind === 'append' && change.entries !== undefined
      && change.entries.length > 0 && current.entries.length === entryCount + change.entries.length
    entryCount = current.entries.length
    if (signature && pureAppend && change.entries!.every(entry => {
      const type = record(entry.event)?.type
      return entry.type !== 'event' || type !== 'assistant/message' && type !== 'llm/retry-started'
    })) return snapshot
    const next = readNativeRateEvents(current.entries)
    const nextSignature = JSON.stringify(next)
    if (signature !== nextSignature) { signature = nextSignature; snapshot = next }
    return snapshot
  }
  return { getSnapshot, subscribe(listener: () => void) {
    listeners.add(listener)
    unsubscribe ??= feed.subscribe(() => {
      const before = snapshot
      if (getSnapshot() !== before) for (const notify of listeners) notify()
    })
    return () => {
      listeners.delete(listener)
      if (!listeners.size) { unsubscribe?.(); unsubscribe = undefined; revision = undefined; signature = ''; snapshot = EMPTY; entryCount = 0 }
    }
  } }
}
