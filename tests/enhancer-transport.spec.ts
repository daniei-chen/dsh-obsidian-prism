import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { redactWithKeys, ThoughtProxyService } from '../src/theme/host/thought-proxy.ts'

const origin = 'https://provider.example.test'
const options = { baseUrl: `${origin}/v1`, apiKey: 'fixture+key/only', enhancer: true, maxTokens: 1536 }
const messages = [{ role: 'system', content: 'Rewrite only.' }, { role: 'user', content: 'Improve this draft.' }] as const

function transport(...responses: Response[]) {
  const dnsLookup = vi.fn(async () => ['8.8.8.8'])
  const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => {
    const response = responses.shift()
    if (!response) throw new Error('Unexpected additional request')
    return response
  })
  const proxy = new ThoughtProxyService({ configPath: join(tmpdir(), randomUUID()), fetchImpl, dnsLookup })
  const body = (index = 0) => JSON.parse(String(fetchImpl.mock.calls[index]![1]!.body))
  return { proxy, fetchImpl, dnsLookup, body }
}

describe('enhancer provider requests', () => {
  it.each(['gpt-5-mini', 'provider/o3', 'o4-mini', 'o1'])('uses completion tokens without sampling for %s', async model => {
    const { proxy, body } = transport(Response.json({}))
    await proxy.requestChat('', model, messages, { ...options, temperature: 0.2 })
    expect(body()).toEqual({ model, messages, stream: false, max_completion_tokens: 1536 })
  })

  it.each(['deepseek-reasoner', 'deepseek-r1', 'qwq-32b'])('keeps max_tokens for %s without translation controls', async model => {
    const { proxy, body } = transport(Response.json({}))
    await proxy.requestChat('', model, messages, { ...options, temperature: 0.3 })
    expect(body()).toEqual({ model, messages, stream: false, max_tokens: 1536 })
  })

  it('defaults to 0.3, respects diagnostic temperature and preserves complete OpenAI routes', async () => {
    const { proxy, body, fetchImpl } = transport(Response.json({}), Response.json({}), Response.json({ data: [] }))
    const baseUrl = `${origin}/custom/chat/completions`
    await proxy.requestChat('', 'deepseek-chat', messages, { ...options, baseUrl: `${baseUrl}/` })
    await proxy.requestChat('', 'deepseek-chat', messages, { ...options, temperature: 0.2 })
    await proxy.fetchModels({ profileId: '', apiKey: options.apiKey, baseUrl: `${origin}/custom/models` })
    expect(body()).toEqual({ model: 'deepseek-chat', messages, stream: false, max_tokens: 1536, temperature: 0.3 })
    expect(body(1).temperature).toBe(0.2)
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([baseUrl, `${origin}/v1/chat/completions`, `${origin}/custom/models`])
  })

  it('retains Anthropic authentication, system text and required max_tokens on a sampling retry', async () => {
    const { proxy, body, fetchImpl } = transport(new Response('Unsupported temperature', { status: 400 }), Response.json({}))
    const baseUrl = `${origin}/v1/messages`
    await proxy.requestChat('', 'claude', messages, { ...options, baseUrl, protocol: 'anthropic' })
    expect(body().temperature).toBe(0.3)
    expect(body(1)).toEqual({ model: 'claude', max_tokens: 1536, stream: false, system: messages[0].content, messages: [messages[1]] })
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(url).toBe(baseUrl)
      expect(init?.headers).toMatchObject({ 'x-api-key': options.apiKey, 'anthropic-version': '2023-06-01' })
    }
  })

  it('keeps a complete Gemini endpoint and removes only the rejected generation field', async () => {
    const { proxy, body, fetchImpl } = transport(new Response('Unknown field generationConfig.temperature', { status: 422 }), Response.json({}))
    const baseUrl = `${origin}/v1beta/models/pinned:generateContent`
    await proxy.requestChat('', 'gemini-flash', messages, { ...options, baseUrl, protocol: 'gemini' })
    expect(body().generationConfig).toEqual({ maxOutputTokens: 1536, temperature: 0.3 })
    expect(body(1)).toEqual({ ...body(), generationConfig: { maxOutputTokens: 1536 } })
    expect(body(1).systemInstruction.parts).toEqual([{ text: messages[0].content }])
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(url).toBe(baseUrl)
      expect(init?.headers).toMatchObject({ 'x-goog-api-key': options.apiKey })
    }
  })

  it('drops an empty Gemini generationConfig when a thinking model rejects its token limit', async () => {
    const { proxy, body } = transport(Response.json({ error: { message: 'Unknown field maxOutputTokens' } }, { status: 400 }), Response.json({}))
    await proxy.requestChat('', 'gemini-thinking', messages, { ...options, protocol: 'gemini' })
    expect(body().generationConfig).toEqual({ maxOutputTokens: 1536 })
    expect(body(1)).not.toHaveProperty('generationConfig')
    expect(body(1).contents).toEqual(body().contents)
  })

  it('keeps non-enhancer sampling, reasoning controls, response budget and single attempt', async () => {
    const { proxy, body, fetchImpl } = transport(new Response('unsupported temperature', { status: 400 }), Response.json({ text: 'x'.repeat(270000) }))
    const normal = { baseUrl: options.baseUrl, apiKey: options.apiKey, temperature: 0.4 }
    expect(await proxy.requestChat('', 'gpt-5', messages, normal)).toMatchObject({ ok: false, status: 400 })
    expect(body()).toMatchObject({ max_tokens: 2048, temperature: 0.4, reasoning_effort: 'low' })
    expect(await proxy.requestChat('', 'qwen3', messages, { ...normal, enhancer: false })).toMatchObject({ ok: true })
    expect(body(1).enable_thinking).toBe(false)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })
})

describe('enhancer compatibility retry', () => {
  it.each([
    ['gpt-5-mini', 400, 'max_completion_tokens', 'max_tokens'],
    ['chat', 422, 'max_tokens', 'max_completion_tokens'],
  ] as const)('swaps the rejected token field once for %s', async (model, status, rejected, replacement) => {
    const { proxy, fetchImpl, body, dnsLookup } = transport(
      Response.json({ error: { message: `Unsupported parameter: ${rejected}` } }, { status }),
      new Response(`Unsupported parameter: ${replacement}`, { status: 400 }),
    )
    const signal = new AbortController().signal
    expect(await proxy.requestChat('', model, messages, options, signal)).toMatchObject({ ok: false, status: 400, error: expect.stringContaining(replacement) })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(dnsLookup).toHaveBeenCalledTimes(2)
    expect(body()[rejected]).toBe(1536)
    expect(body(1)[replacement]).toBe(1536)
    expect(body(1)).not.toHaveProperty(rejected)
    expect(body(1).messages).toEqual(messages)
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(url).toBe(`${origin}/v1/chat/completions`)
      expect(init?.signal).toBe(signal)
      expect(init?.redirect).toBe('error')
      expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${options.apiKey}`)
    }
  })

  it('folds the rejected system role into the user message without changing caller data', async () => {
    const { proxy, body } = transport(new Response('Unsupported role: system', { status: 400 }), Response.json({ ok: true }))
    const original = structuredClone(messages)
    expect(await proxy.requestChat('', 'chat', messages, options)).toMatchObject({ ok: true })
    expect(body(1)).toEqual({ ...body(), messages: [{ role: 'user', content: 'Rewrite only.\n\nImprove this draft.' }] })
    expect(messages).toEqual(original)
  })

  it('uses the named error parameter and ignores an echoed request', async () => {
    const { proxy, body } = transport(Response.json({
      error: { code: 'unsupported_value', param: 'temperature' },
      request: { max_tokens: 1536, messages },
    }, { status: 400 }), Response.json({}))
    await proxy.requestChat('', 'chat', messages, options)
    expect(body(1)).toEqual({ model: 'chat', stream: false, messages, max_tokens: 1536 })
  })

  it('does not retry an invalid model when the response echoes generation settings', async () => {
    const { proxy, fetchImpl } = transport(Response.json({
      error: { message: 'Invalid model' }, request: { temperature: 0.3, max_tokens: 1536 },
    }, { status: 422 }))
    expect(await proxy.requestChat('', 'chat', messages, options)).toMatchObject({ ok: false, status: 422 })
    expect(fetchImpl).toHaveBeenCalledOnce()
  })

  it('cancels an outstanding compatibility error read without replaying the prompt', async () => {
    const controller = new AbortController()
    const pending = Promise.withResolvers<void>()
    const cancel = vi.fn()
    const stream = new ReadableStream({
      start(reader) { reader.enqueue(Buffer.from('Unsupported temperature')) },
      pull() { pending.resolve() },
      cancel,
    })
    const { proxy, fetchImpl } = transport(new Response(stream, { status: 400 }))
    const result = proxy.requestChat('', 'chat', messages, options, controller.signal)
    await pending.promise
    controller.abort()
    expect(await result).toMatchObject({ ok: false, cancelled: true })
    expect(cancel).toHaveBeenCalledOnce()
    expect(fetchImpl).toHaveBeenCalledOnce()
    expect(stream.locked).toBe(false)
  })

  it.each([[400, 'model unavailable'], [422, 'unsupported parameter: top_p'], [401, 'temperature'], [429, 'max_tokens'], [500, 'unsupported role: system']] as const)(
    'does not replay unrelated or non-retryable HTTP %s (%s)', async (status, error) => {
      const { proxy, fetchImpl } = transport(new Response(error, { status }))
      expect(await proxy.requestChat('', 'chat', messages, options)).toMatchObject({ ok: false, status })
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })

  it('does not chain a body retry after the bare-origin route fallback', async () => {
    const { proxy, fetchImpl } = transport(new Response('missing', { status: 404 }), new Response('unsupported temperature', { status: 400 }))
    expect(await proxy.requestChat('', 'chat', messages, { ...options, baseUrl: origin })).toMatchObject({ ok: false, status: 404 })
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([`${origin}/chat/completions`, `${origin}/v1/chat/completions`])
  })

  it('checks outbound policy again before sending an adapted request', async () => {
    const { proxy, dnsLookup, fetchImpl } = transport(new Response('unsupported temperature', { status: 400 }))
    dnsLookup.mockResolvedValueOnce(['8.8.8.8']).mockResolvedValueOnce(['10.0.0.1'])
    expect(await proxy.requestChat('', 'chat', messages, options)).toMatchObject({ ok: false, error: expect.stringContaining('Blocked') })
    expect(dnsLookup).toHaveBeenCalledTimes(2)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})

describe('enhancer response boundaries', () => {
  it('accepts exactly 256 KiB and rejects the first excess UTF-8 byte', async () => {
    const exact = JSON.stringify('é'.repeat(131071))
    const { proxy } = transport(new Response(exact), new Response(exact + ' '))
    expect((await proxy.requestChat('', 'chat', messages, options)).ok).toBe(true)
    expect(await proxy.requestChat('', 'chat', messages, options)).toMatchObject({ ok: false, error: expect.stringContaining('262144') })
  })

  it('cancels a long error stream after the prefix and redacts the encoded credential', async () => {
    const cancel = vi.fn()
    const stream = new ReadableStream({
      start(controller) { controller.enqueue(Buffer.from(encodeURIComponent(options.apiKey) + 'x'.repeat(8192) + 'outside')) },
      cancel,
    })
    const { proxy } = transport(new Response(stream, { status: 422 }))
    const result = await proxy.requestChat('', 'chat', messages, options)
    expect(result).toMatchObject({ ok: false, status: 422, error: expect.stringContaining('[REDACTED]') })
    expect(result.error).not.toContain('outside')
    expect(result.error).not.toContain('fixture')
    expect(cancel).toHaveBeenCalledOnce()
    expect(stream.locked).toBe(false)
  })

  it('redacts longer literals and their encoded forms before shared prefixes', () => {
    const short = 'fixture+key'
    const long = `${short}/suffix`
    const values = [long, short, encodeURIComponent(long), encodeURIComponent(short)]
    expect(redactWithKeys(values.join(' '), [short, ` ${long} `, short])).toBe('[REDACTED] [REDACTED] [REDACTED] [REDACTED]')
    expect(redactWithKeys('test\ud800', ['test\ud800'])).toBe('[REDACTED]')
  })
})
