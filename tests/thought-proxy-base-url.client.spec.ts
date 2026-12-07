import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ThoughtProxyService, validateOpenAiBaseUrl } from '../src/theme/host/thought-proxy.ts'

const tempDirs: string[] = []

afterEach(() => {
  for (const directory of tempDirs.splice(0)) rmSync(directory, { recursive: true, force: true })
})

function createService(fetchImpl: (url: string) => Promise<Response>): ThoughtProxyService {
  const directory = mkdtempSync(join(tmpdir(), 'prism-thought-base-url-'))
  tempDirs.push(directory)
  return new ThoughtProxyService({
    configPath: join(directory, 'thought.json'),
    allowPrivateIp: true,
    dnsLookup: async () => [{ address: '8.8.8.8' }],
    fetchImpl: async input => fetchImpl(String(input)),
  })
}

describe('upstream custom Base URL compatibility', () => {
  it('preserves a caller supplied API path without adding /v1', () => {
    expect(validateOpenAiBaseUrl('https://relay.example.com/api/v3/')).toMatchObject({
      ok: true,
      url: 'https://relay.example.com/api/v3',
    })
    expect(validateOpenAiBaseUrl('https://relay.example.com')).toMatchObject({
      ok: true,
      url: 'https://relay.example.com',
    })
  })

  it('retries a bare OpenAI compatible origin at /v1/models only after a 404', async () => {
    const requests: string[] = []
    const service = createService(async url => {
      requests.push(url)
      if (url === 'https://relay.example.com/models') return new Response('route not found', { status: 404 })
      return new Response(JSON.stringify({ data: [{ id: 'relay-model' }] }), { status: 200 })
    })

    await expect(service.fetchModels({ baseUrl: 'https://relay.example.com/', apiKey: 'relay-key' }))
      .resolves.toEqual({ ok: true, models: ['relay-model'] })
    expect(requests).toEqual([
      'https://relay.example.com/models',
      'https://relay.example.com/v1/models',
    ])
  })

  it.each([
    ['custom API route', 'https://relay.example.com/api/v3', 'https://relay.example.com/api/v3/models', 404],
    ['authentication failure', 'https://relay.example.com', 'https://relay.example.com/models', 401],
  ])('does not probe /v1/models for %s', async (_label, baseUrl, expectedRequest, status) => {
    const requests: string[] = []
    const service = createService(async url => {
      requests.push(url)
      return new Response('unavailable', { status })
    })

    await expect(service.fetchModels({ baseUrl, apiKey: 'relay-key' })).resolves.toMatchObject({ ok: false })
    expect(requests).toEqual([expectedRequest])
  })
})
