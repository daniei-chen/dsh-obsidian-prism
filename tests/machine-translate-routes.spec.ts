import { getEventListeners } from 'node:events'
import { createServer } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MachineTranslateClient, mapBingTargetLang, mapGtxTargetLang, type FetchLike } from '../src/theme/host/thought-proxy.ts'

const tokenPage = (generation: number): string =>
  `<script>IG:"IG_${generation}";</script><div data-iid="translator.5023"></div><script>var params_AbusePreventionHelper = [1795769054797,"MOCK_TOKEN_${generation}",600000];</script>`

function client(fetchImpl: FetchLike, options: { now?: () => number } = {}): MachineTranslateClient {
  return new MachineTranslateClient({
    fetchImpl,
    now: options.now,
    requestTimeoutMs: 1_000,
    rateLimitCooldownMs: 60_000,
    forbiddenCooldownMs: 60_000,
    errorCooldownMs: 20_000,
  })
}

function pendingBody() {
  const cancel = vi.fn()
  let writer!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({ start: controller => { writer = controller }, cancel })
  return {
    body, cancel,
    finish: (text: string) => { writer.enqueue(new TextEncoder().encode(text)); writer.close() },
  }
}

afterEach(() => { vi.useRealTimers() })

describe('Thought Proxy free machine-translation routes', () => {
  it('falls back from GTX 429 to Bing using the bounded, allowlisted host transport', async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = []
    const fetchImpl: FetchLike = async (url, init) => {
      requests.push({ url, init })
      if (url.startsWith('https://translate.googleapis.com/')) return new Response('rate limited', { status: 429 })
      if (url === 'https://www.bing.com/translator') return new Response(tokenPage(1))
      const form = new URLSearchParams(String(init?.body ?? ''))
      expect(form.get('token')).toBe('MOCK_TOKEN_1')
      expect(form.get('key')).toBe('1795769054797')
      return Response.json([{ translations: [{ text: `Bing:${form.get('text')}` }] }])
    }
    const mt = client(fetchImpl)

    await expect(mt.translate('hello', 'zh-CN')).resolves.toEqual({ text: 'Bing:hello', route: 'bing' })
    expect(requests.map(({ url }) => new URL(url).hostname)).toEqual([
      'translate.googleapis.com', 'www.bing.com', 'www.bing.com',
    ])
    expect(requests.every(({ init }) => init?.redirect === 'error')).toBe(true)
    expect(mt.getRouteCooldowns()['google:direct']).toMatchObject({ status: 429, reason: 'rate_limited' })
  })

  it.each([
    ['HTTP 401', 401, null], ['HTTP 403', 403, null],
    ['JSON 205', 200, { statusCode: 205 }], ['JSON 401', 200, { statusCode: '401' }], ['JSON 403', 200, { statusCode: 403 }],
  ] as const)('refreshes an invalid Bing token exactly once after %s', async (_label, status, payload) => {
    let authCount = 0
    const postTokens: string[] = []
    const fetchImpl: FetchLike = async (url, init) => {
      if (url.startsWith('https://translate.googleapis.com/')) return new Response('unavailable', { status: 503 })
      if (url === 'https://www.bing.com/translator') return new Response(tokenPage(++authCount))
      const form = new URLSearchParams(String(init?.body ?? ''))
      postTokens.push(form.get('token') ?? '')
      expect(form.get('to')).toBe('zh-Hant')
      if (postTokens.length === 1) return payload === null ? new Response(null, { status }) : Response.json(payload)
      return Response.json([{ translations: [{ text: 'refreshed translation' }] }])
    }
    const mt = client(fetchImpl)

    await expect(mt.translate('source', 'zh-TW')).resolves.toEqual({ text: 'refreshed translation', route: 'bing' })
    expect(authCount).toBe(2)
    expect(postTokens).toEqual(['MOCK_TOKEN_1', 'MOCK_TOKEN_2'])
  })

  it('stops after one failed token refresh and applies the forbidden cooldown', async () => {
    let authCount = 0
    let postCount = 0
    const mt = client(async url => {
      if (url.startsWith('https://translate.googleapis.com/')) return new Response(null, { status: 503 })
      if (url === 'https://www.bing.com/translator') return new Response(tokenPage(++authCount))
      postCount += 1
      return new Response('sensitive provider error body', { status: 403 })
    }, { now: () => 1_795_769_054_797 })

    await expect(mt.translate('source')).rejects.toMatchObject({ status: 403, reason: 'forbidden' })
    expect(authCount).toBe(2)
    expect(postCount).toBe(2)
    expect(mt.getRouteCooldowns()['bing:direct']).toMatchObject({ status: 403, reason: 'forbidden', remainingMs: 60_000 })
    expect(JSON.stringify(mt.getRouteCooldowns())).not.toContain('sensitive provider error body')
    await expect(mt.translate('still cooling')).rejects.toMatchObject({ status: 403 })
    expect(postCount).toBe(2)
  })

  it('reuses Bing auth until the upstream TTL safety margin expires and increments IID per post', async () => {
    let now = 1_700_000_000_000
    let authCount = 0
    const posts: Array<{ iid: string | null; token: string | null }> = []
    const mt = new MachineTranslateClient({ now: () => now, rateLimitCooldownMs: 1_000_000, fetchImpl: async (url, init) => {
      if (url.startsWith('https://translate.googleapis.com/')) return new Response(null, { status: 429 })
      if (url === 'https://www.bing.com/translator') return new Response(tokenPage(++authCount))
      posts.push({ iid: new URL(url).searchParams.get('IID'), token: new URLSearchParams(String(init?.body)).get('token') })
      return Response.json([{ translations: [{ text: 'Bing result' }] }])
    } })

    await mt.translate('first')
    now += 539_999 // 600000 token TTL minus the upstream 60000 safety margin.
    await mt.translate('second')
    expect(authCount).toBe(1)
    now += 1
    await mt.translate('third')
    expect(authCount).toBe(2)
    expect(posts).toEqual([
      { iid: 'translator.5023.1', token: 'MOCK_TOKEN_1' },
      { iid: 'translator.5023.2', token: 'MOCK_TOKEN_1' },
      { iid: 'translator.5023.1', token: 'MOCK_TOKEN_2' },
    ])
  })

  it.each([
    ['zh-CN', 'zh-CN', 'zh-Hans'], ['zh-TW', 'zh-TW', 'zh-Hant'], ['zh_HK', 'zh-TW', 'zh-Hant'],
    ['en', 'en', 'en'], ['ja', 'ja', 'ja'], ['ko', 'ko', 'ko'], ['es', 'es', 'es'],
    ['fr', 'fr', 'fr'], ['de', 'de', 'de'], ['tr-TR', 'tr', 'tr'], ['jp', 'ja', 'ja'],
    ['kr', 'ko', 'ko'], ['yue', 'zh-CN', 'zh-Hans'],
  ])('retains the upstream language mapping for %s', (language, google, bing) => {
    expect(mapGtxTargetLang(language!)).toBe(google)
    expect(mapBingTargetLang(language!)).toBe(bing)
  })

  it('keeps beta.10 Bing paragraph separators and surrogate pairs intact across bounded requests', async () => {
    const posted: string[] = []
    const fetchImpl: FetchLike = async (url, init) => {
      if (url.startsWith('https://translate.googleapis.com/')) return new Response('unavailable', { status: 503 })
      if (url === 'https://www.bing.com/translator') return new Response(tokenPage(1))
      const text = new URLSearchParams(String(init?.body ?? '')).get('text') ?? ''
      posted.push(text)
      return Response.json([{ translations: [{ text }] }])
    }
    const mt = client(fetchImpl)
    const source = `${'A'.repeat(899)}🚀B\n\nSecond paragraph`

    await expect(mt.translate(source)).resolves.toEqual({ text: source, route: 'bing' })
    expect(posted).toEqual([`${'A'.repeat(899)}`, '🚀B', 'Second paragraph'])
    expect(posted.every(chunk => chunk.length <= 900)).toBe(true)
  })

  it('cools down GTX and Bing independently, skips both while cooling, then retries after expiry', async () => {
    let now = 1_700_000_000_000
    let googleStatus: 200 | 429 = 429
    let calls = 0
    const fetchImpl: FetchLike = async (url, init) => {
      calls += 1
      if (url.startsWith('https://translate.googleapis.com/')) {
        return googleStatus === 429 ? new Response('rate limited', { status: 429 }) : Response.json([[['Google recovered']]])
      }
      if (url === 'https://www.bing.com/translator') return new Response(tokenPage(1))
      return new Response('rate limited', { status: 429 })
    }
    const mt = client(fetchImpl, { now: () => now })

    await expect(mt.translate('source')).rejects.toMatchObject({ status: 429 })
    expect(mt.getRouteCooldowns()).toMatchObject({
      'google:direct': { status: 429, remainingMs: 60_000 },
      'bing:direct': { status: 429, remainingMs: 60_000 },
    })
    const callsWhileCooling = calls
    await expect(mt.translate('source')).rejects.toMatchObject({ status: 429 })
    expect(calls).toBe(callsWhileCooling)

    now += 60_001
    googleStatus = 200
    await expect(mt.translate('source')).resolves.toEqual({ text: 'Google recovered', route: 'gtx' })
    expect(mt.getRouteCooldowns()).toEqual({})
  })

  it('expires the Bing network cooldown independently while GTX is still rate limited', async () => {
    let now = 1_700_000_000_000
    let googleCount = 0
    let bingCount = 0
    const mt = client(async (url) => {
      if (url.startsWith('https://translate.googleapis.com/')) { googleCount += 1; return new Response(null, { status: 429 }) }
      if (url === 'https://www.bing.com/translator') return new Response(tokenPage(1))
      bingCount += 1
      if (bingCount === 1) throw new TypeError('network unavailable')
      return Response.json([{ translations: [{ text: 'Bing recovered' }] }])
    }, { now: () => now })
    await expect(mt.translate('first')).rejects.toMatchObject({ status: 429 })
    expect(mt.getRouteCooldowns()).toMatchObject({
      'google:direct': { remainingMs: 60_000 }, 'bing:direct': { remainingMs: 20_000 },
    })
    now += 19_999
    await expect(mt.translate('still cooling')).rejects.toMatchObject({ status: 429 })
    expect(bingCount).toBe(1)
    now += 1
    await expect(mt.translate('retry Bing')).resolves.toEqual({ text: 'Bing recovered', route: 'bing' })
    expect(googleCount).toBe(1)
    expect(bingCount).toBe(2)
    expect(mt.getRouteCooldowns()).toMatchObject({ 'google:direct': { remainingMs: 40_000 } })
    expect(mt.getRouteCooldowns()['bing:direct']).toBeUndefined()
  })

  it.each([{ showCaptcha: true }, { statusCode: '429' }])('cools down Bing captcha/rate-limit responses without refreshing (%j)', async payload => {
    let authCount = 0
    const mt = client(async url => {
      if (url.startsWith('https://translate.googleapis.com/')) return new Response(null, { status: 503 })
      if (url === 'https://www.bing.com/translator') return new Response(tokenPage(++authCount))
      return Response.json(payload)
    })
    await expect(mt.translate('source')).rejects.toMatchObject({ status: 429 })
    expect(authCount).toBe(1)
    expect(mt.getRouteCooldowns()['bing:direct']).toMatchObject({ status: 429, reason: 'rate_limited' })
  })

  it('blocks provider redirects, cancels both response bodies and never follows the Location', async () => {
    const cancels = [vi.fn(), vi.fn()]
    const destinations: string[] = []
    const mt = client(async (url, init) => {
      destinations.push(url)
      expect(init?.redirect).toBe('error')
      return new Response(new ReadableStream({ cancel: cancels[destinations.length - 1]! }), {
        status: 302, headers: { Location: 'http://169.254.169.254/latest/meta-data' },
      })
    })
    await expect(mt.translate('source')).rejects.toThrow('Machine translate failed')
    expect(destinations.map(url => new URL(url).hostname)).toEqual(['translate.googleapis.com', 'www.bing.com'])
    for (const cancel of cancels) expect(cancel).toHaveBeenCalledOnce()
  })

  it.each(['auth', 'translation'] as const)('rejects an oversized Bing %s body and cancels its reader', async kind => {
    const cancel = vi.fn()
    const body = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array(4 * 1024 * 1024 + 1)) }, cancel,
    })
    const mt = client(async url => {
      if (url.startsWith('https://translate.googleapis.com/')) return new Response(null, { status: 503 })
      if (url === 'https://www.bing.com/translator' && kind !== 'auth') return new Response(tokenPage(1))
      return new Response(body)
    })
    await expect(mt.translate('source')).rejects.toThrow('Machine translate failed')
    expect(cancel).toHaveBeenCalledOnce()
    expect(body.locked).toBe(false)
    expect(mt.getRouteCooldowns()['bing:direct']?.error).toContain('4194304 byte safety limit')
  })

  it('propagates caller abort and does not start the Bing fallback', async () => {
    const entered = vi.fn()
    const fetchImpl: FetchLike = (_url, init) => new Promise<Response>((_resolve, reject) => {
      entered()
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    })
    const mt = client(fetchImpl)
    const controller = new AbortController()
    const job = mt.translate('source', 'zh-CN', controller.signal)
    await vi.waitFor(() => expect(entered).toHaveBeenCalledOnce())
    controller.abort()

    await expect(job).rejects.toMatchObject({ name: 'AbortError' })
    expect(entered).toHaveBeenCalledOnce()
    expect(mt.getRouteCooldowns()).toEqual({})
  })

  it('times out a stalled Google body, cancels its reader and completes through Bing', async () => {
    vi.useFakeTimers()
    const pending = pendingBody()
    let googleSignal: AbortSignal | null | undefined
    const fetchImpl: FetchLike = async (url, init) => {
      if (url.startsWith('https://translate.googleapis.com/')) {
        googleSignal = init?.signal
        return new Response(pending.body)
      }
      if (url === 'https://www.bing.com/translator') return new Response(tokenPage(1))
      return Response.json([{ translations: [{ text: 'Bing after body timeout' }] }])
    }
    const mt = client(fetchImpl)
    const controller = new AbortController()
    const result = expect(mt.translate('source', 'zh-CN', controller.signal)).resolves.toEqual({ text: 'Bing after body timeout', route: 'bing' })

    await vi.advanceTimersByTimeAsync(1_000)
    await result
    expect(googleSignal?.aborted).toBe(true)
    expect(pending.cancel).toHaveBeenCalledOnce()
    expect(pending.body.locked).toBe(false)
    expect(mt.getRouteCooldowns()['google:direct']).toMatchObject({ reason: 'timeout' })
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['auth', 'translation'] as const)('bounds a stalled Bing %s body and releases all deadlines and readers', async kind => {
    vi.useFakeTimers()
    const pending = pendingBody()
    const fetchImpl: FetchLike = async url => {
      if (url.startsWith('https://translate.googleapis.com/')) return new Response(null, { status: 503 })
      if (url === 'https://www.bing.com/translator' && kind !== 'auth') return new Response(tokenPage(1))
      return new Response(pending.body)
    }
    const mt = client(fetchImpl)
    const result = expect(mt.translate('source')).rejects.toMatchObject({ reason: 'timeout', message: expect.stringContaining('bing:direct:timeout') })

    await vi.advanceTimersByTimeAsync(1_000)
    await result
    expect(pending.cancel).toHaveBeenCalledOnce()
    expect(pending.body.locked).toBe(false)
    expect(mt.getRouteCooldowns()['bing:direct']).toMatchObject({ reason: 'timeout' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([0, 1])('keeps a shared Bing auth request alive when caller %i cancels', async cancelledIndex => {
    const pending = pendingBody()
    const controllers = [new AbortController(), new AbortController()]
    const authEntered = vi.fn()
    let authSignal: AbortSignal | null | undefined
    const posted: string[] = []
    const mt = client(async (url, init) => {
      if (url.startsWith('https://translate.googleapis.com/')) return new Response(null, { status: 503 })
      if (url === 'https://www.bing.com/translator') {
        authEntered()
        authSignal = init?.signal
        return new Response(pending.body)
      }
      const text = new URLSearchParams(String(init?.body ?? '')).get('text') ?? ''
      posted.push(text)
      return Response.json([{ translations: [{ text: `Bing:${text}` }] }])
    })
    const jobs = [mt.translate('first', 'zh-CN', controllers[0]!.signal)]
    await vi.waitFor(() => expect(authEntered).toHaveBeenCalledOnce())
    jobs.push(mt.translate('second', 'zh-CN', controllers[1]!.signal))
    const cancelled = expect(jobs[cancelledIndex]).rejects.toMatchObject({ name: 'AbortError' })
    controllers[cancelledIndex]!.abort()
    await cancelled
    expect(authSignal?.aborted).toBe(false)
    expect(pending.cancel).not.toHaveBeenCalled()
    expect(authEntered).toHaveBeenCalledOnce()

    pending.finish(tokenPage(1))
    const remainingText = cancelledIndex === 0 ? 'second' : 'first'
    await expect(jobs[1 - cancelledIndex]).resolves.toEqual({ text: `Bing:${remainingText}`, route: 'bing' })
    expect(posted).toEqual([remainingText])
    expect(mt.getRouteCooldowns()['bing:direct']).toBeUndefined()
    for (const controller of controllers) expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0)
    expect(pending.body.locked).toBe(false)
  })

  it('cancels an unowned Bing auth read and starts a clean request for the next caller', async () => {
    const pending = pendingBody()
    const controller = new AbortController()
    const authEntered = vi.fn()
    let authSignal: AbortSignal | null | undefined
    const mt = client(async (url, init) => {
      if (url.startsWith('https://translate.googleapis.com/')) return new Response(null, { status: 503 })
      if (url === 'https://www.bing.com/translator') {
        authEntered()
        if (authEntered.mock.calls.length > 1) return new Response(tokenPage(2))
        authSignal = init?.signal
        return new Response(pending.body)
      }
      return Response.json([{ translations: [{ text: 'fresh caller' }] }])
    })
    const result = expect(mt.translate('cancel me', 'zh-CN', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(authEntered).toHaveBeenCalledOnce())
    controller.abort()
    await result
    expect(authSignal?.aborted).toBe(true)

    await expect(mt.translate('next')).resolves.toEqual({ text: 'fresh caller', route: 'bing' })
    expect(authEntered).toHaveBeenCalledTimes(2)
    expect(pending.cancel).toHaveBeenCalledOnce()
    expect(pending.body.locked).toBe(false)
    expect(mt.getRouteCooldowns()['bing:direct']).toBeUndefined()
  })

  it.each(['google', 'auth', 'translation'] as const)('closes the actual HTTP connection when the %s body stalls', async kind => {
    let bodyStarted = false
    let connectionClosed = false
    const server = createServer((request, response) => {
      request.resume()
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.write(' ')
      bodyStarted = true
      response.once('close', () => { connectionClosed = true })
    })
    await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve) })
    try {
      const address = server.address()
      if (address === null || typeof address === 'string') throw new Error('Missing local HTTP fixture')
      const target = `http://127.0.0.1:${address.port}`
      const mt = new MachineTranslateClient({
        requestTimeoutMs: 100,
        fetchImpl: async (url, init) => {
          const google = url.startsWith('https://translate.googleapis.com/')
          const auth = url === 'https://www.bing.com/translator'
          if (kind === 'google' && google || kind === 'auth' && auth || kind === 'translation' && !google && !auth) return fetch(target, init)
          if (google) return new Response(null, { status: 503 })
          if (auth) return new Response(tokenPage(1))
          return Response.json([{ translations: [{ text: 'local timeout recovered' }] }])
        },
      })

      if (kind === 'google') await expect(mt.translate('source')).resolves.toEqual({ text: 'local timeout recovered', route: 'bing' })
      else await expect(mt.translate('source')).rejects.toMatchObject({ reason: 'timeout' })
      expect(bodyStarted).toBe(true)
      await vi.waitFor(() => expect(connectionClosed).toBe(true))
    } finally {
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) => { server.close(error => { if (error) reject(error); else resolve() }) })
    }
  })
})
