// @vitest-environment jsdom
/** An authenticated rejection permits one fresh-token retry; uncertain saves never do. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { callPrismApi, getPrismApiToken } from '../src/theme/client/runtime/prism-api.ts'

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

afterEach(() => { vi.unstubAllGlobals(); document.head.innerHTML = '' })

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
