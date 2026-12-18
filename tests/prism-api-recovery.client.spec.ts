// @vitest-environment jsdom
/** An authenticated rejection permits one fresh-token retry; uncertain saves never do. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { callPrismApi, getPrismApiToken, PrismApiError } from '../src/theme/client/runtime/prism-api.ts'

const oldToken = 'a'.repeat(64)
const newToken = 'b'.repeat(64)
const unauthorized = () => new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })
const boot = (token: string) => new Response(`<html><head><meta name="dsh-prism-api-token" content="${token}"></head></html>`, {
  headers: { 'Content-Type': 'text/html' },
})
const saved = () => new Response(JSON.stringify({ ok: true, ttlMinutes: 30 }))

function prepare() {
  document.head.innerHTML = `<meta name="dsh-prism-api-token" content="${oldToken}">`
  const fetcher = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.head.innerHTML = ''
})

describe('Prism API authentication recovery', () => {
  it('refreshes boot metadata and retries once after the Host explicitly refuses the old token', async () => {
    const fetcher = prepare()
    const sent: Array<{ url: unknown; token: string | null; body: BodyInit | null | undefined }> = []
    fetcher.mockImplementationOnce(async (url, options) => {
      sent.push({ url, token: new Headers(options?.headers).get('X-Prism-Token'), body: options?.body })
      return unauthorized()
    }).mockResolvedValueOnce(boot(newToken)).mockImplementationOnce(async (url, options) => {
      sent.push({ url, token: new Headers(options?.headers).get('X-Prism-Token'), body: options?.body })
      return saved()
    })
    const body = { action: 'save-config', params: { ttlMinutes: 30 } }
    await expect(callPrismApi('/prism-api/suggester/rpc', { body })).resolves.toEqual({ ok: true, ttlMinutes: 30 })
    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(fetcher.mock.calls[1]).toEqual(['/', expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' })])
    expect(sent.map(request => request.token)).toEqual([oldToken, newToken])
    expect(sent.map(request => request.body)).toEqual([JSON.stringify(body), JSON.stringify(body)])
    expect(getPrismApiToken()).toBe(newToken)
  })

  it.each(['same token', 'missing token', 'invalid token', 'unavailable index'] as const)('retains the original rejection with %s', async (mode) => {
    const fetcher = prepare().mockResolvedValueOnce(unauthorized()).mockResolvedValueOnce(
      mode === 'unavailable index' ? new Response('Unavailable', { status: 503 })
        : boot(mode === 'same token' ? oldToken : mode === 'invalid token' ? 'not-a-boot-token' : ''),
    )
    await expect(callPrismApi('/prism-api/wallpaper/rpc', { body: { action: 'clear-media' } })).rejects.toThrow('Unauthorized')
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(getPrismApiToken()).toBe(oldToken)
  })

  it('does not retry after the fresh token is also rejected', async () => {
    const fetcher = prepare().mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(boot(newToken)).mockResolvedValueOnce(unauthorized())
    await expect(callPrismApi('/prism-api/thought/rpc', { body: { action: 'get-config' } })).rejects.toThrow('Unauthorized')
    expect(fetcher).toHaveBeenCalledTimes(3)
  })

  it.each(['transport', 'forbidden', 'server'] as const)('does not replay an ambiguous or non-authentication %s failure', async (mode) => {
    const fetcher = prepare()
    if (mode === 'transport') fetcher.mockRejectedValueOnce(new Error('lost acknowledgement'))
    else fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ error: mode }), { status: mode === 'forbidden' ? 403 : 500 }))
    await expect(callPrismApi('/prism-api/suggester/rpc', { body: { action: 'save-config', params: { ttlMinutes: 30 } } })).rejects.toThrow()
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it('does not publish refreshed credentials or replay after caller cancellation', async () => {
    const fetcher = prepare()
    const cancellation = new AbortController()
    fetcher.mockResolvedValueOnce(unauthorized()).mockImplementationOnce(async () => {
      cancellation.abort()
      return boot(newToken)
    })
    await expect(callPrismApi('/prism-api/thought/rpc', { body: { action: 'get-config' }, signal: cancellation.signal })).rejects.toThrow()
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(getPrismApiToken()).toBe(oldToken)
  })

  it('keeps credentials already refreshed by another request instead of publishing a delayed boot response', async () => {
    const fetcher = prepare()
    const latestToken = 'c'.repeat(64)
    fetcher.mockResolvedValueOnce(unauthorized()).mockImplementationOnce(async () => {
      document.querySelector('meta')!.setAttribute('content', latestToken)
      return boot(newToken)
    }).mockResolvedValueOnce(saved())
    await expect(callPrismApi('/prism-api/suggester/rpc', { body: { action: 'get-config' } })).resolves.toMatchObject({ ok: true })
    expect(getPrismApiToken()).toBe(latestToken)
    expect(new Headers(fetcher.mock.calls[2]?.[1]?.headers).get('X-Prism-Token')).toBe(latestToken)
  })

  it('recovers a missing boot token after an explicit 401 and retries only once', async () => {
    const fetcher = prepare().mockResolvedValueOnce(unauthorized()).mockResolvedValueOnce(boot(newToken)).mockResolvedValueOnce(saved())
    document.head.innerHTML = ''
    await expect(callPrismApi('/prism-api/thought/rpc', { body: { action: 'get-config' } })).resolves.toMatchObject({ ok: true })
    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(getPrismApiToken()).toBe(newToken)
  })
})

describe('Prism API deadlines and failure classes', () => {
  it('classifies transport, server, and malformed-response failures', async () => {
    const fetcher = prepare()
    fetcher.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(callPrismApi('/prism-api/wallpaper/rpc', { body: { action: 'get-config' } }))
      .rejects.toMatchObject({ name: 'PrismApiError', code: 'offline' })

    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'temporarily unavailable' }), { status: 503 }))
    await expect(callPrismApi('/prism-api/wallpaper/rpc', { body: { action: 'get-config' } }))
      .rejects.toMatchObject({ name: 'PrismApiError', code: 'rpc-error', status: 503, message: 'temporarily unavailable' })

    fetcher.mockResolvedValueOnce(new Response('{not-json', { status: 200 }))
    await expect(callPrismApi('/prism-api/wallpaper/rpc', { body: { action: 'get-config' } }))
      .rejects.toMatchObject({ name: 'PrismApiError', code: 'rpc-error', status: 200 })
  })

  it('times out a mutating request once and ignores its late response', async () => {
    vi.useFakeTimers()
    const fetcher = prepare()
    let finish!: (response: Response) => void
    let requestSignal: AbortSignal | undefined
    fetcher.mockImplementationOnce((_input, init) => {
      requestSignal = init?.signal ?? undefined
      return new Promise<Response>(resolve => { finish = resolve })
    })
    const result = callPrismApi('/prism-api/wallpaper/rpc', {
      body: { action: 'save-config', params: { opacity: 0.4 } },
      timeoutMs: 25,
    })
    const rejection = expect(result).rejects.toMatchObject({ name: 'PrismApiError', code: 'rpc-timeout' })
    await vi.advanceTimersByTimeAsync(25)
    await rejection
    expect(requestSignal?.aborted).toBe(true)
    expect(fetcher).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)

    finish(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    await vi.advanceTimersByTimeAsync(0)
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it('settles caller cancellation immediately and never commits a late response', async () => {
    vi.useFakeTimers()
    const fetcher = prepare()
    const owner = new AbortController()
    let finish!: (response: Response) => void
    fetcher.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve }))
    const result = callPrismApi('/prism-api/wallpaper/rpc', {
      body: { action: 'restore-live-scene' },
      signal: owner.signal,
      timeoutMs: 1_000,
    })
    const rejection = expect(result).rejects.toMatchObject({ name: 'AbortError' })
    owner.abort(new DOMException('Wallpaper destroyed', 'AbortError'))
    await rejection
    expect(fetcher).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)

    finish(new Response(JSON.stringify({ ok: true, enabled: true }), { status: 200 }))
    await vi.advanceTimersByTimeAsync(0)
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it('classifies a deadline reached while the boot token is refreshing as rpc-timeout', async () => {
    vi.useFakeTimers()
    const fetcher = prepare()
    fetcher.mockResolvedValueOnce(unauthorized()).mockImplementationOnce(() => new Promise<Response>(() => {}))
    const result = callPrismApi('/prism-api/wallpaper/rpc', {
      body: { action: 'restore-live-scene' },
      timeoutMs: 25,
    })
    const rejection = expect(result).rejects.toMatchObject({ name: 'PrismApiError', code: 'rpc-timeout' })
    await vi.advanceTimersByTimeAsync(25)
    await rejection
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps unclassified transport errors typed for callers that branch on the cause', async () => {
    const fetcher = prepare()
    const cause = new Error('socket closed')
    fetcher.mockRejectedValueOnce(cause)
    const failure = await callPrismApi('/prism-api/wallpaper/rpc', { body: { action: 'get-config' } })
      .catch(error => error)
    expect(failure).toBeInstanceOf(PrismApiError)
    expect(failure).toMatchObject({ code: 'offline', cause })
  })
})
