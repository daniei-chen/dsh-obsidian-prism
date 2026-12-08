import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { MAX_SINGLE_THOUGHT_CHARS, ThoughtProxyService, type FetchLike } from '../src/theme/host/thought-proxy.ts'

const directories: string[] = []
afterEach(() => {
  for (const directory of directories.splice(0)) {
    if (dirname(resolve(directory)) !== resolve(tmpdir())) throw new Error('Unexpected fixture path')
    rmSync(directory, { force: true, recursive: true })
  }
  vi.restoreAllMocks()
})

function fixture(fetchImpl: FetchLike): ThoughtProxyService {
  const directory = mkdtempSync(join(tmpdir(), 'prism-beta10-translation-'))
  directories.push(directory)
  return new ThoughtProxyService({ configPath: join(directory, 'thought.json'), fetchImpl,
    dnsLookup: async () => [{ address: '8.8.8.8' }],
  })
}

function json(text: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }))
}

function profile(service: ThoughtProxyService, model = 'first-model', baseUrl = 'https://translator.example/v1') {
  expect(service.saveSettings({ upsertProfile: { id: 'primary', baseUrl, model, apiKey: 'fixture-private-key' } })).toMatchObject({ ok: true })
}

describe('beta.10 host translation pools and invalidation', () => {
  it('separates thoughts, tools and titles, caps each LRU and reports/clears their total', async () => {
    const fetch = vi.fn<FetchLike>(async url => {
      const query = new URL(url).searchParams.get('q')
      return new Response(JSON.stringify([[[`译:${query}`]]]))
    })
    const service = fixture(fetch)
    const request = (kind: string, text: string) => service.translate({ kind, text, mode: 'machine', targetLang: 'zh-CN' })
    for (const kind of ['thought', 'toolSummary', 'title']) await request(kind, 'Same source')
    expect(fetch).toHaveBeenCalledTimes(3)
    for (const kind of ['thought', 'toolSummary', 'title']) expect(await request(kind, 'Same source')).toMatchObject({ cached: true })
    for (let index = 0; index < 1501; index++) await request('toolSummary', `tool ${index}`)
    expect(await request('thought', 'Same source')).toMatchObject({ cached: true })
    expect(await request('title', 'Same source')).toMatchObject({ cached: true })
    expect(service.getPublicState().cacheSize).toBe(1502)
    expect(await request('toolSummary', 'tool 0')).not.toHaveProperty('cached')
    expect(await request('toolSummary', 'tool 1500')).toMatchObject({ cached: true })
    // Refresh a middle entry, then exceed capacity; true LRU must retain it.
    expect(await request('toolSummary', 'tool 2')).toMatchObject({ cached: true })
    await request('toolSummary', 'new tool')
    expect(await request('toolSummary', 'tool 2')).toMatchObject({ cached: true })
    expect(await request('toolSummary', 'tool 3')).not.toHaveProperty('cached')
    for (let index = 0; index < 1001; index++) await request('title', `title ${index}`)
    expect(await request('thought', 'Same source')).toMatchObject({ cached: true })
    expect(await request('toolSummary', 'tool 1500')).toMatchObject({ cached: true })
    expect(service.getPublicState().cacheSize).toBe(2501)
    for (let index = 0; index < 401; index++) await request('thought', `thought ${index}`)
    expect(service.getPublicState().cacheSize).toBe(2900)
    expect(service.clearCache()).toEqual({ ok: true, cleared: 2900 })
    expect(service.getPublicState().cacheSize).toBe(0)
  })

  it('also enforces character budgets and refuses single oversized entries without evicting other pools', async () => {
    let result = 'short translation'
    const fetch = vi.fn<FetchLike>(async () => json(result))
    const service = fixture(fetch)
    profile(service)
    const request = (kind: string, text: string) => service.translate({ kind, text, mode: 'ai' })
    await request('thought', 'Retained')
    result = '字'.repeat(170_000)
    await request('toolSummary', 'first large')
    await request('toolSummary', 'second large')
    expect(service.getPublicState().cacheSize).toBe(2)
    expect(await request('toolSummary', 'second large')).toMatchObject({ cached: true })
    expect(await request('toolSummary', 'first large')).not.toHaveProperty('cached')
    result = '字'.repeat(240_001)
    await request('title', 'oversized')
    await request('title', 'oversized')
    expect(await request('thought', 'Retained')).toMatchObject({ cached: true, translatedText: 'short translation' })
    expect(service.getPublicState().cacheSize).toBe(2)
    expect(fetch).toHaveBeenCalledTimes(6)
  })

  it('keys per-request AI endpoint, model and credentials independently, alongside language/mode/kind', async () => {
    const fetch = vi.fn<FetchLike>(async (url, init) => url.includes('googleapis.com')
      ? new Response(JSON.stringify([[['machine result']]]))
      : json(`${url}:${(JSON.parse(String(init?.body)) as { model: string }).model}`))
    const service = fixture(fetch)
    profile(service)
    const base = { mode: 'ai', text: 'Same text', targetLang: 'zh-CN' }
    await service.translate(base)
    expect(await service.translate(base)).toMatchObject({ cached: true })
    for (const patch of [
      { baseUrl: 'https://second.example/v1' }, { model: 'second-model' }, { apiKey: 'different-fixture-key' },
      { targetLang: 'ja' }, { kind: 'title' }, { mode: 'machine' },
    ]) expect(await service.translate({ ...base, ...patch })).not.toHaveProperty('cached')
    expect(fetch).toHaveBeenCalledTimes(7)
    expect(JSON.stringify(service.getPublicState())).not.toContain('fixture-private-key')
  })

  it.each(['endpoint', 'model', 'prompt', 'clear', 'import'] as const)('retires old queued/running writers after %s changes without refilling the cache', async (change) => {
    const pending: Array<(response: Response) => void> = []
    const fetch = vi.fn<FetchLike>(() => new Promise<Response>(resolve => { pending.push(resolve) }))
    const service = fixture(fetch)
    profile(service)
    const jobs = Array.from({ length: 4 }, (_, index) => service.translate({ mode: 'ai', text: `old ${index}` }))
    await vi.waitFor(() => { expect(pending).toHaveLength(3) })
    if (change === 'endpoint') profile(service, 'first-model', 'https://new.example/v1')
    if (change === 'model') profile(service, 'new-model')
    if (change === 'prompt') service.saveSettings({ stylePreset: 'custom', customPrompt: 'A new translation instruction' })
    if (change === 'clear') service.clearCache()
    if (change === 'import') expect(await service.handleAction('import-config', {
      activeProfileIndex: 0, profiles: [{ name: 'Imported', baseUrl: 'https://import.example/v1', model: 'imported-model' }],
    })).toMatchObject({ ok: true })
    for (const finish of pending) finish(json('Retired result'))
    expect(await Promise.all(jobs)).toEqual(Array.from({ length: 4 }, () => ({ ok: false, cancelled: true, reason: 'cancelled' })))
    expect(fetch).toHaveBeenCalledTimes(3) // The retired fourth job never reaches the network.
    expect(service.getPublicState().cacheSize).toBe(0)
    const next = service.translate({ mode: 'ai', text: 'old 0', baseUrl: 'https://live.example/v1', apiKey: 'live-fixture', model: 'current' })
    await vi.waitFor(() => { expect(pending).toHaveLength(4) })
    pending[3]!(json('Current result'))
    expect(await next).toMatchObject({ ok: true, translatedText: 'Current result' })
    expect(service.getPublicState().cacheSize).toBe(1)
  })

  it('preserves live work/cache through no-op settings and rejected conflicts', async () => {
    let finish!: (response: Response) => void
    const fetch = vi.fn<FetchLike>(() => new Promise<Response>(resolve => { finish = resolve }))
    const service = fixture(fetch)
    profile(service)
    const job = service.translate({ mode: 'ai', text: 'Current' })
    await vi.waitFor(() => { expect(fetch).toHaveBeenCalledOnce() })
    expect(service.saveSettings({ stylePreset: 'technical' })).toMatchObject({ ok: true })
    expect(service.saveSettings({ expectedRevision: 'retired', stylePreset: 'concise' })).toMatchObject({ ok: false, code: 'settings-conflict' })
    finish(json('Preserved'))
    expect(await job).toMatchObject({ ok: true, translatedText: 'Preserved' })
    expect(await service.translate({ mode: 'ai', text: 'Current' })).toMatchObject({ cached: true })
  })

  it('does not start another chunk or machine fallback after a settings change during an ignored abort', async () => {
    let finish!: (response: Response) => void
    const fetch = vi.fn<FetchLike>(() => new Promise<Response>(resolve => { finish = resolve }))
    const service = fixture(fetch)
    profile(service)
    const owner = new AbortController()
    const job = service.translate({ mode: 'ai', text: 'x'.repeat(MAX_SINGLE_THOUGHT_CHARS + 100) }, owner.signal)
    await vi.waitFor(() => { expect(fetch).toHaveBeenCalledOnce() })
    profile(service, 'changed')
    finish(new Response('old endpoint failed', { status: 503 }))
    expect(await job).toMatchObject({ ok: false, cancelled: true })
    expect(fetch).toHaveBeenCalledOnce()
    expect(owner.signal.aborted).toBe(false) // Caller still owns its cancellation signal.
    expect(service.clearCache().cleared).toBe(0)
  })

  it.each(['machine', 'ai fallback'] as const)('fences late %s responses after clearing all caches', async (mode) => {
    let finish!: (response: Response) => void
    const fetch = vi.fn<FetchLike>(() => new Promise<Response>(resolve => { finish = resolve }))
    const service = fixture(fetch)
    const job = service.translate({ mode: mode === 'machine' ? 'machine' : 'ai', text: 'Pending machine text' })
    await vi.waitFor(() => { expect(fetch).toHaveBeenCalledOnce() })
    service.clearCache()
    finish(new Response(JSON.stringify([[['Stale machine result']]])))
    expect(await job).toMatchObject({ ok: false, cancelled: true })
    expect(service.getPublicState().cacheSize).toBe(0)
  })
})
