import { describe, expect, it, vi } from 'vitest'
import {
  ALLOWED_MT_HOSTS,
  MachineTranslateClient,
  mapBingTargetLang,
  mapGtxTargetLang,
} from '../src/theme/host/thought-proxy.ts'

function bingPage(token = 'fixture-token', ttl = 600_000): Response {
  return new Response(`<script>IG:"fixture-ig";</script><div data-iid="translator.5023"></div><script>params_AbusePreventionHelper = [123456,"${token}",${ttl}]</script>`, { status: 200 })
}

describe('upstream machine translation failover', () => {
  it('maps all nine locales and falls back from cooled Google to a cached Bing token', async () => {
    expect([...ALLOWED_MT_HOSTS]).toEqual(['translate.googleapis.com', 'www.bing.com'])
    expect(mapGtxTargetLang('zh-TW')).toBe('zh-TW')
    expect(mapBingTargetLang('zh-HK')).toBe('zh-Hant')
    expect(mapBingTargetLang('en-US')).toBe('en')
    let now = 1_800_000_000_000
    let googleMode: 'limited' | 'ok' = 'limited'
    let googleCalls = 0, pageCalls = 0
    const bingInputs: string[] = []
    const fetchImpl = vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input)
      if (url.hostname === 'translate.googleapis.com') {
        googleCalls++
        return googleMode === 'limited'
          ? new Response('limited', { status: 429 })
          : Response.json([[['Google recovered', 'fixture']]])
      }
      if (url.pathname === '/translator') { pageCalls++; return bingPage() }
      const form = new URLSearchParams(String(init?.body ?? ''))
      bingInputs.push(form.get('text') ?? '')
      return Response.json([{ translations: [{ text: `[${form.get('to')}]${form.get('text')}` }] }])
    })
    const client = new MachineTranslateClient({ fetchImpl, now: () => now, rateLimitCooldownMs: 60_000 })
    try {
      expect(await client.translate('first', 'zh-CN')).toEqual({ text: '[zh-Hans]first', route: 'bing' })
      expect(client.getRouteCooldowns()['google:direct']).toMatchObject({ status: 429, reason: 'rate_limited' })
      now += 10_000
      expect(await client.translate('second', 'zh-TW')).toEqual({ text: '[zh-Hant]second', route: 'bing' })
      expect(googleCalls).toBe(1)
      expect(pageCalls).toBe(1)
      now += 51_000
      googleMode = 'ok'
      expect(await client.translate('third', 'en')).toEqual({ text: 'Google recovered', route: 'gtx' })
      expect(googleCalls).toBe(2)
      expect(client.getRouteCooldowns()['google:direct']).toBeUndefined()
      expect(bingInputs).toEqual(['first', 'second'])
    } finally { client.clearCooldowns() }
  })

  it('refreshes a stale Bing token once and chunks long text without splitting surrogate pairs', async () => {
    let pageCalls = 0, postCalls = 0
    const attemptedPieces: string[] = []
    const translatedPieces: string[] = []
    const fetchImpl = vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input)
      if (url.hostname === 'translate.googleapis.com') return new Response('offline', { status: 503 })
      if (url.pathname === '/translator') return bingPage(`token-${++pageCalls}`)
      postCalls++
      const form = new URLSearchParams(String(init?.body ?? ''))
      const text = form.get('text') ?? ''
      attemptedPieces.push(text)
      if (postCalls === 1) return Response.json({ statusCode: 205 })
      translatedPieces.push(text)
      return Response.json([{ translations: [{ text }] }])
    })
    const client = new MachineTranslateClient({ fetchImpl, now: () => 1_800_000_000_000 })
    const source = `${'a'.repeat(899)}🌊${'b'.repeat(905)}`
    try {
      const result = await client.translate(source, 'ja')
      expect(result).toEqual({ text: source, route: 'bing' })
      expect(pageCalls).toBe(2)
      expect(postCalls).toBeGreaterThan(2)
      expect(attemptedPieces.every(piece => piece.length <= 900)).toBe(true)
      expect(attemptedPieces[0]).toBe(attemptedPieces[1])
      expect(translatedPieces.join('')).toBe(source)
      expect(translatedPieces.some(piece => piece.endsWith('\ud83c'))).toBe(false)
      expect(translatedPieces.some(piece => piece.startsWith('\udf0a'))).toBe(false)
    } finally { client.clearCooldowns() }
  })

  it('uses route-local cooldowns and reports both failures without exposing malformed tokens', async () => {
    let now = 10_000
    let googleCalls = 0, bingPageCalls = 0
    const client = new MachineTranslateClient({
      now: () => now,
      rateLimitCooldownMs: 200,
      errorCooldownMs: 100,
      fetchImpl: async input => {
        const url = new URL(input)
        if (url.hostname === 'translate.googleapis.com') { googleCalls++; return new Response('limited', { status: 429 }) }
        bingPageCalls++
        return new Response('invalid-token-fixture', { status: 200 })
      },
    })
    await expect(client.translate('hello')).rejects.toThrow(/Machine translate rate-limited/)
    expect(client.getRouteCooldowns()).toMatchObject({
      'google:direct': { status: 429, reason: 'rate_limited', remainingMs: 200 },
      'bing:direct': { reason: 'error', remainingMs: 100 },
    })
    await expect(client.translate('again')).rejects.toBeInstanceOf(Error)
    expect(googleCalls).toBe(1)
    expect(bingPageCalls).toBe(1)
    now += 201
    await expect(client.translate('recovered route attempts')).rejects.toThrow()
    expect(googleCalls).toBe(2)
    expect(bingPageCalls).toBe(2)
    client.clearCooldowns()
    expect(client.getRouteCooldowns()).toEqual({})
  })
})
