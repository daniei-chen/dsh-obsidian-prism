import { createServer, type Server } from 'node:http'
import { once } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PrismHostGateway } from '../src/theme/host/prism-gateway.ts'
import type { NativeStorageReadOptions } from '../src/theme/shared/native-storage.ts'

let server: Server | undefined
afterEach(async () => {
  if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server!.close(() => resolve())); server = undefined }
})

async function mount(storage: NonNullable<ConstructorParameters<typeof PrismHostGateway>[0]>['storage']) {
  const token = 'a'.repeat(64)
  const gateway = new PrismHostGateway({ token, storage })
  server = createServer((request, response) => { void gateway.handleHttpRequest(request, response) })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing test port')
  return { url: `http://127.0.0.1:${address.port}/prism-api/storage`, headers: { 'X-Prism-Token': token } }
}

describe('authenticated read-only native storage route', () => {
  it('rejects missing tokens, foreign origins and mutations before touching persistence', async () => {
    const storage = vi.fn(async () => ({ ok: false as const, reason: 'disabled' as const }))
    const { url, headers } = await mount(storage)
    expect((await fetch(url)).status).toBe(401)
    expect((await fetch(url, { headers: { ...headers, Origin: 'https://foreign.example' } })).status).toBe(403)
    expect((await fetch(url, { method: 'POST', headers })).status).toBe(405)
    expect(storage).not.toHaveBeenCalled()
    const response = await fetch(url + '?refresh=1', { headers })
    expect(await response.json()).toEqual({ ok: false, reason: 'disabled' })
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(storage).toHaveBeenCalledExactlyOnceWith({ refresh: true, signal: expect.any(AbortSignal) })
  })

  it('propagates a real disconnected reader to the shared metadata request', async () => {
    const started = Promise.withResolvers<AbortSignal>()
    const ended = Promise.withResolvers<void>()
    const { url, headers } = await mount(async ({ signal }: NativeStorageReadOptions) => {
      started.resolve(signal!)
      await new Promise<void>(resolve => signal!.addEventListener('abort', () => { ended.resolve(); resolve() }, { once: true }))
      throw new DOMException('cancelled', 'AbortError')
    })
    const reader = new AbortController()
    const pending = fetch(url, { headers, signal: reader.signal }).catch(error => error)
    const signal = await started.promise
    reader.abort()
    await ended.promise
    expect(signal.aborted).toBe(true)
    expect((await pending).name).toBe('AbortError')
  })

  it('returns a bounded generic failure without leaking backend paths', async () => {
    const { url, headers } = await mount(async () => { throw new Error('PRIVATE_PROFILE_DIRECTORY') })
    const response = await fetch(url, { headers })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: false, reason: 'read-failed' })
  })
})
