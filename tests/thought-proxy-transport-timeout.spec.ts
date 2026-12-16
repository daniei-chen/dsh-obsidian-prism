import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ThoughtProxyService } from '../src/theme/host/thought-proxy.ts'
import { THOUGHT_AI_NON_STREAM_TIMEOUT_MS, THOUGHT_AI_STREAM_TIMEOUT_MS } from '../src/theme/host/thought-transport-limits.ts'

const directories: string[] = []

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe('thought proxy provider deadlines', () => {
  it.each([
    ['openai-compat', THOUGHT_AI_STREAM_TIMEOUT_MS, 'text/event-stream', 'data: {"choices":[{"delta":{"content":"partial"}}]}\n\n'],
    ['anthropic', THOUGHT_AI_NON_STREAM_TIMEOUT_MS, 'application/json', '{"content":['],
  ] as const)('bounds %s translation requests and falls back after timeout', async (protocol, timeoutMs, contentType, pendingBody) => {
    vi.useFakeTimers()
    const directory = mkdtempSync(path.join(os.tmpdir(), 'prism-thought-timeout-'))
    directories.push(directory)
    let providerBodyCancelled = false
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes('translate.googleapis.com')) return new Response('[[["Fallback translation"]]]')
      const body = new ReadableStream<Uint8Array>({
        start(controller) { controller.enqueue(new TextEncoder().encode(pendingBody)) },
        cancel() { providerBodyCancelled = true },
      })
      return new Response(body, { headers: { 'content-type': contentType } })
    })
    const service = new ThoughtProxyService({
      configPath: path.join(directory, 'thought.json'),
      allowPrivateIp: true,
      dnsLookup: async () => [{ address: '8.8.8.8' }],
      fetchImpl,
    })
    expect(service.saveSettings({ upsertProfile: {
      id: 'timeout-profile', name: 'Timeout', protocol, baseUrl: 'https://api.example.test/v1', apiKey: 'test-key', model: 'chat-model',
    } }).ok).toBe(true)

    const pending = service.translate({
      mode: 'ai', profileId: 'timeout-profile', model: 'chat-model', text: 'Translate this thought', targetLang: 'zh-CN', noCache: true,
    })
    await vi.advanceTimersByTimeAsync(timeoutMs)
    const result = await pending

    expect(result).toMatchObject({ ok: true, engine: 'machine-fallback', translatedText: 'Fallback translation' })
    expect(result.fallbackReason).toMatch(/timeout/i)
    expect(providerBodyCancelled).toBe(true)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  })
})
