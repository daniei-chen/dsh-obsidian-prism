import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createSseDeltaScanner } from '../src/theme/host/thought-upstream/sse-delta-scanner.mjs'
import { ThoughtProxyService, type FetchLike } from '../src/theme/host/thought-proxy.ts'

const directories: string[] = []
afterEach(() => {
  for (const directory of directories.splice(0)) {
    if (dirname(resolve(directory)) !== resolve(tmpdir())) throw new Error('Unexpected fixture path')
    rmSync(directory, { force: true, recursive: true })
  }
})

function fixture(fetchImpl: FetchLike): ThoughtProxyService {
  const directory = mkdtempSync(join(tmpdir(), 'prism-thought-sse-'))
  directories.push(directory)
  const service = new ThoughtProxyService({
    configPath: join(directory, 'thought.json'),
    fetchImpl,
    dnsLookup: async () => [{ address: '8.8.8.8' }],
  })
  expect(service.saveSettings({ upsertProfile: {
    id: 'sse-test', baseUrl: 'https://translator.example/v1', model: 'fixture-model', apiKey: 'fixture-only-secret',
  } })).toMatchObject({ ok: true })
  return service
}

function sseFrame(text: string): Uint8Array {
  const payload = JSON.stringify({ choices: [{ delta: { content: text } }] })
  return new TextEncoder().encode(`data: ${payload}`)
}

describe('beta.10 synchronous SSE delta scanner adapter', () => {
  it('flushes an unterminated EOF line and reconstructs Chinese UTF-8 split across byte chunks', async () => {
    const full = sseFrame('Hello 中文')
    const splitAt = full.indexOf(0xe4) + 1 // split inside the first Chinese UTF-8 code point
    const chunks = [full.subarray(0, splitAt), full.subarray(splitAt)]
    let index = 0
    const fetchImpl: FetchLike = async () => new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        if (index < chunks.length) controller.enqueue(chunks[index++]!)
        else controller.close()
      },
    }), { headers: { 'content-type': 'text/event-stream' } })
    const service = fixture(fetchImpl)

    await expect(service.translate({ mode: 'ai', text: 'source thought' })).resolves.toMatchObject({
      ok: true, translatedText: 'Hello 中文', engine: 'ai',
    })
  })

  it('stops on [DONE] and cancels the upstream reader without waiting for EOF', async () => {
    let cancelled = false
    const payload = new TextEncoder().encode(`${new TextDecoder().decode(sseFrame('done result'))}\n\ndata: [DONE]\n`)
    const fetchImpl: FetchLike = async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(payload) },
      cancel() { cancelled = true },
    }), { headers: { 'content-type': 'text/event-stream' } })
    const service = fixture(fetchImpl)

    await expect(service.translate({ mode: 'ai', text: 'source thought' })).resolves.toMatchObject({
      ok: true, translatedText: 'done result', engine: 'ai',
    })
    expect(cancelled).toBe(true)
  })

  it('removes provider-emitted hidden think blocks from the installed streaming translation path', async () => {
    const fetchImpl: FetchLike = async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(sseFrame('Visible <think>private chain of thought</think> translated text'))
        controller.enqueue(new TextEncoder().encode('\n\ndata: [DONE]\n\n'))
        controller.close()
      },
    }), { headers: { 'content-type': 'text/event-stream' } })
    const service = fixture(fetchImpl)

    await expect(service.translate({ mode: 'ai', text: 'source thought' })).resolves.toMatchObject({
      ok: true, translatedText: 'Visible  translated text', engine: 'ai',
    })
  })

  it('removes an unclosed hidden think suffix from streaming provider output', async () => {
    const fetchImpl: FetchLike = async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(sseFrame('Visible answer<think>unfinished hidden reasoning'))
        controller.close()
      },
    }), { headers: { 'content-type': 'text/event-stream' } })
    const service = fixture(fetchImpl)

    await expect(service.translate({ mode: 'ai', text: 'source thought' })).resolves.toMatchObject({
      ok: true, translatedText: 'Visible answer', engine: 'ai',
    })
  })

  it('enforces the byte budget and flushes a final EOF [DONE] marker', () => {
    const bounded = createSseDeltaScanner({ maxBytes: 8, maxChars: 64 })
    expect(bounded.push(new Uint8Array(9)).error?.message).toMatch(/size limit/i)

    const eof = createSseDeltaScanner({ maxBytes: 64, maxChars: 64 })
    eof.push(new TextEncoder().encode('data: [DONE]'))
    expect(eof.push(null, true)).toMatchObject({ done: true, error: null })

    const chars = createSseDeltaScanner({ maxBytes: 1024, maxChars: 5 })
    const capped = chars.push(new TextEncoder().encode(`${new TextDecoder().decode(sseFrame('0123456789'))}\n`))
    expect(capped.full).toBe(true)
    expect(chars.acc).toBe('01234')
  })

  it('cancels an in-progress SSE body when the caller aborts', async () => {
    let cancelled = false
    const fetchImpl: FetchLike = async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(sseFrame('partial')) },
      cancel() { cancelled = true },
    }), { headers: { 'content-type': 'text/event-stream' } })
    const service = fixture(fetchImpl)
    const controller = new AbortController()
    const job = service.translate({ mode: 'ai', text: 'source thought' }, controller.signal)
    await new Promise(resolve => setTimeout(resolve, 0))
    controller.abort()

    await expect(job).resolves.toMatchObject({ ok: false, cancelled: true })
    expect(cancelled).toBe(true)
  })

  it('replays without rejected no-thinking parameters and remembers the provider capability', async () => {
    const cancelRejected = vi.fn()
    const signals: Array<AbortSignal | null | undefined> = []
    const bodies: Array<Record<string, unknown>> = []
    let call = 0
    const fetchImpl: FetchLike = async (_input, init) => {
      signals.push(init?.signal)
      bodies.push(JSON.parse(String(init?.body)))
      call += 1
      if (call === 1) {
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) { controller.enqueue(new TextEncoder().encode('unsupported enable_thinking')) },
          cancel: cancelRejected,
        }), { status: 400 })
      }
      return new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(sseFrame(`translation ${String(call)}`))
          controller.close()
        },
      }), { headers: { 'content-type': 'text/event-stream' } })
    }
    const service = fixture(fetchImpl)
    const request = { mode: 'ai' as const, model: 'qwen3:8b', text: 'source thought', noCache: true }

    await expect(service.translate(request)).resolves.toMatchObject({ ok: true, translatedText: 'translation 2' })
    await expect(service.translate(request)).resolves.toMatchObject({ ok: true, translatedText: 'translation 3' })

    expect(bodies).toHaveLength(3)
    expect(bodies[0]).toMatchObject({ enable_thinking: false, chat_template_kwargs: { enable_thinking: false } })
    expect(bodies[1]).not.toHaveProperty('enable_thinking')
    expect(bodies[1]).not.toHaveProperty('chat_template_kwargs')
    expect(bodies[2]).not.toHaveProperty('enable_thinking')
    expect(bodies[2]).not.toHaveProperty('chat_template_kwargs')
    expect(signals[0]).toBe(signals[1])
    expect(cancelRejected).toHaveBeenCalledOnce()
  })
})
