/** Optional real RPC test on a fresh, disposable Add Plugin profile only. */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export async function checkInstalledSuggester(page, home, checks) {
  const origin = 'http://127.0.0.1:5192'
  const profileId = 'installed-suggester-fixture'
  const model = 'claude-3-5-haiku'
  const requests = []
  const provider = createServer((request, response) => {
    const route = `${request.method} ${request.url}`
    requests.push(route)
    request.resume()
    response.setHeader('Content-Type', 'application/json')
    if (request.headers.authorization || request.headers['x-api-key'] || request.headers['x-goog-api-key']) {
      response.writeHead(403).end('{}')
    } else if (route === 'GET /v1/models') {
      response.end(JSON.stringify({ data: [{ id: model }, { id: 'text-embedding-3-small' }] }))
    } else if (route === 'POST /v1/messages') {
      response.end(JSON.stringify({ content: [{ type: 'text', text: 'Review the changes' }] }))
    } else {
      response.writeHead(404).end('{}')
    }
  })
  const rpc = (area, action, params = {}) => page.evaluate(async ({ area, action, params }) => {
    const token = document.querySelector('meta[name="dsh-prism-api-token"]')?.content
    if (!token) throw new Error('Missing installed Prism gateway')
    const response = await fetch(`/prism-api/${area}/rpc`, { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-prism-token': token },
      body: JSON.stringify({ action, params }), signal: AbortSignal.timeout(10000) })
    return response.json()
  }, { area, action, params })
  const thought = await rpc('thought', 'get-config')
  const initial = await rpc('suggester', 'get-config')
  assert.ok(thought.ok && initial.ok && !thought.profiles.length && !initial.enabled && !initial.cacheSize,
    'Suggester acceptance requires a fresh, empty test profile')
  provider.listen({ host: '127.0.0.1', port: 5192, exclusive: true })
  await once(provider, 'listening')
  try {
    const saved = await rpc('thought', 'save-config', { expectedRevision: thought.revision,
      upsertProfile: { id: profileId, name: 'Fixture', protocol: 'anthropic', baseUrl: origin, model } })
    assert.ok(saved.ok && saved.activeProfileId === profileId)
    const before = await rpc('suggester', 'get-config')
    const configured = await rpc('suggester', 'save-config', { expectedRevision: before.revision,
      enabled: false, activeProfileId: profileId, profileId, model, ttlMinutes: 30 })
    assert.equal(configured.ok, true)
    const disk = JSON.parse(await readFile(join(home, 'ui-prism-suggester.json'), 'utf8'))
    assert.ok(disk.modelsByProfile[profileId] === model && disk.ttlMinutes === 30 && !disk.enabled)
    checks.push('Installed Host persists the independent model and 30 minute TTL with automatic suggestions off.')
    for (const action of ['fetch-models', 'test-connection']) {
      const missing = await rpc('suggester', action, { profileId: 'removed-fixture' })
      assert.ok(!missing.ok && missing.reason === 'profile-unavailable')
    }
    assert.equal(requests.length, 0)
    checks.push('An unavailable explicit profile cannot start discovery or a diagnostic on the remaining provider.')
    const catalog = await rpc('suggester', 'fetch-models', { profileId })
    assert.deepEqual(catalog.models, [model])
    assert.ok(catalog.latencyMs >= 0)
    const test = await rpc('suggester', 'test-connection', { profileId })
    assert.ok(test.ok && test.model === model && test.latencyMs >= 0 && test.suggestion === 'Review the changes' && test.cacheSize === 1)
    assert.deepEqual(requests, ['GET /v1/models', 'POST /v1/messages'])
    checks.push('The installed gateway uses the loopback Anthropic catalog and diagnostic routes, filters embeddings, and reports the resolved model, elapsed time and cache count.')
    const clear = await rpc('suggester', 'clear-cache')
    const after = await rpc('suggester', 'get-config')
    assert.ok(clear.ok && clear.cleared === 1 && after.cacheSize === 0 && !after.enabled)
    checks.push('Clearing the real Host cache removes the diagnostic entry without enabling automatic suggestions.')
  } finally {
    provider.closeAllConnections()
    await new Promise(done => provider.close(done))
  }
}
