import { getEventListeners } from 'node:events'
import fs from 'node:fs'
import http, { type ClientRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { Duplex } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PrismHostGateway } from '../src/theme/host/prism-gateway.ts'
import { fetchViaProxy, MAX_CONCURRENCY, MAX_SINGLE_THOUGHT_CHARS, type FetchLike } from '../src/theme/host/thought-proxy.ts'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

const servers: Server[] = []
const clients: ClientRequest[] = []
const sockets: Duplex[] = []
const directories: string[] = []
const controllers: AbortController[] = []
const cancelled = { ok: false, cancelled: true, reason: 'cancelled' }
const completion = { choices: [{ message: { content: 'Run the focused tests' } }] }

function controller(): AbortController {
  const value = new AbortController()
  controllers.push(value)
  return value
}

async function listen(server: Server): Promise<string> {
  servers.push(server)
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('Missing local server address')
  return `http://127.0.0.1:${String(address.port)}`
}

function fixture(fetchImpl: FetchLike, baseUrl = 'http://127.0.0.1:11434/v1', pickMediaImpl?: (signal?: AbortSignal) => Promise<string | null>) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-http-cancel-'))
  directories.push(directory)
  const gateway = new PrismHostGateway({
    token: 'a'.repeat(64),
    thought: { configPath: path.join(directory, 'thought.json'), allowPrivateIp: true, fetchImpl },
    suggesterConfigPath: path.join(directory, 'suggester.json'),
    enhancerConfigPath: path.join(directory, 'enhancer.json'),
    wallpaper: { configPath: path.join(directory, 'wallpaper.json'), ...(pickMediaImpl === undefined ? {} : { pickMediaImpl }) },
  })
  gateway.thought.saveSettings({
    proxyMode: 'direct',
    upsertProfile: { id: 'local', name: 'Local test', baseUrl, model: 'local-model' },
  })
  return gateway
}

async function serveGateway(gateway: PrismHostGateway) {
  const exchanges: Array<{ req: IncomingMessage; res: ServerResponse; done: Promise<void> }> = []
  const url = await listen(http.createServer((req, res) => {
    const done = gateway.handleHttpRequest(req, res)
    exchanges.push({ req, res, done })
  }))
  return { url, exchanges }
}

function post(baseUrl: string, area: 'thought' | 'suggester' | 'wallpaper' | 'enhancer', action: string, params: Record<string, unknown> = {}) {
  const request = http.request(`${baseUrl}/prism-api/${area}/rpc`, {
    method: 'POST',
    headers: { 'X-Prism-Token': 'a'.repeat(64), 'Content-Type': 'application/json', Connection: 'close' },
  })
  clients.push(request)
  const finished = new Promise<{ body?: Record<string, unknown>; disconnected?: boolean; status?: number }>((resolve) => {
    request.once('error', () => { resolve({ disconnected: true }) })
    request.once('response', (response) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk: Buffer) => { chunks.push(chunk) })
      response.once('error', () => { resolve({ disconnected: true }) })
      response.once('end', () => {
        resolve({ status: response.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown> })
      })
    })
  })
  request.end(JSON.stringify({ action, params }))
  return { request, finished }
}

it('rejects ambiguous enhancer fields, bounds UTF-8 payloads and keeps storage failure details private', async () => {
  const fetcher = vi.fn()
  const gateway = fixture(fetcher)
  const { url } = await serveGateway(gateway)
  const rpc = async (action:string, params:Record<string,unknown>) => post(url,'enhancer',action,params).finished
  const initial = await rpc('get-config',{})
  expect((await rpc('save-config',{includeRecentContext:'false'})).body).toMatchObject({ok:false,reason:'invalid-params'})
  expect((await rpc('cancel',[] as unknown as Record<string,unknown>)).body).toMatchObject({ok:false,reason:'invalid-params'})
  expect((await rpc('get-config',{})).body?.revision).toBe(initial.body?.revision)
  expect((await rpc('enhance',{prompt:'界'.repeat(44000)})).status).toBe(413)
  vi.spyOn(gateway.enhancer, 'handleAction').mockRejectedValue(new Error('private diagnostic detail'))
  const failed = await rpc('save-config',{})
  expect(failed.body).toMatchObject({ok:false,reason:'service-error'})
  expect(JSON.stringify(failed.body)).not.toContain('private diagnostic detail')
  expect(fetcher).not.toHaveBeenCalled()
})

async function localUpstream(sse = false) {
  const calls: Array<{ req: IncomingMessage; res: ServerResponse; closed: ReturnType<typeof deferred<undefined>> }> = []
  const url = await listen(http.createServer((req, res) => {
    req.resume()
    const closed = deferred<undefined>()
    res.once('close', () => { closed.resolve(undefined) })
    res.writeHead(200, { 'Content-Type': sse ? 'text/event-stream' : 'application/json' })
    res.write(sse ? 'data: {"choices":[{"delta":{"content":"Part "}}]}\n\n' : ' ')
    calls.push({ req, res, closed })
  }))
  const outbound: Array<{ url: string; signal: AbortSignal | null | undefined }> = []
  const fetchImpl: FetchLike = async (target, init) => {
    outbound.push({ url: target, signal: init?.signal })
    if (!target.startsWith(`${url}/`)) throw new Error('Non-local provider traffic is forbidden in this test')
    return fetch(target, init)
  }
  const finish = (index: number): void => {
    const call = calls[index]!
    call.res.end(sse
      ? 'data: {"choices":[{"delta":{"content":"complete"}}]}\n\ndata: [DONE]\n\n'
      : JSON.stringify(call.req.url?.endsWith('/models') ? { data: [{ id: 'local-model' }] } : completion))
  }
  return { url, calls, outbound, fetchImpl, finish }
}

afterEach(async () => {
  for (const client of clients.splice(0)) client.destroy()
  for (const value of controllers.splice(0)) value.abort()
  for (const socket of sockets.splice(0)) socket.destroy()
  await Promise.all(servers.splice(0).map(async (server) => {
    server.closeAllConnections()
    await new Promise<void>((resolve, reject) => {
      server.close((error) => { if (error) reject(error); else resolve() })
    })
  }))
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
  vi.restoreAllMocks()
})

describe('Prism HTTP operation cancellation', () => {
  it('passes a real HTTP disconnection to an uncommitted wallpaper picker and releases its request listeners', async () => {
    const selected = deferred<string | null>()
    const pick = vi.fn((_signal?: AbortSignal) => selected.promise)
    const gateway = fixture(async () => { throw new Error('Provider calls are forbidden') }, undefined, pick)
    const host = await serveGateway(gateway)
    const client = post(host.url, 'wallpaper', 'pick-media')
    await vi.waitFor(() => { expect(pick).toHaveBeenCalledOnce() })
    const signal = pick.mock.calls[0]![0]!
    expect(signal.aborted).toBe(false)
    client.request.destroy()
    await client.finished
    await vi.waitFor(() => { expect(signal.aborted).toBe(true) })
    selected.resolve('C:/does-not-exist/image.png')
    await host.exchanges[0]!.done
    expect(gateway.wallpaper.getConfig()).toMatchObject({ enabled: false, mediaPath: '' })
    expect(fs.existsSync(gateway.wallpaper.configPath)).toBe(false)
    expect(host.exchanges[0]!.req.listenerCount('aborted')).toBe(0)
    expect(host.exchanges[0]!.res.listenerCount('close')).toBe(0)
  })

  const operations = [
    { area: 'thought', action: 'translate', params: { mode: 'ai', text: 'Translate this local fixture' } },
    { area: 'thought', action: 'test-connection', params: {} },
    { area: 'thought', action: 'fetch-models', params: {} },
    { area: 'suggester', action: 'suggest', params: { turns: [{ role: 'user', text: 'What comes next?' }] } },
    { area: 'suggester', action: 'test-connection', params: {} },
    { area: 'suggester', action: 'fetch-models', params: {} },
    { area: 'thought', action: 'translate', params: { mode: 'ai', text: 'Translate an SSE fixture' }, sse: true },
  ] as const

  it.each(operations)('closes the real local upstream when HTTP $area/$action disconnects ($sse)', async (operation) => {
    const upstream = await localUpstream('sse' in operation)
    const gateway = fixture(upstream.fetchImpl, `${upstream.url}/v1`)
    const host = await serveGateway(gateway)
    const client = post(host.url, operation.area, operation.action, operation.params)
    await vi.waitFor(() => { expect(upstream.calls).toHaveLength(1) })
    expect(host.exchanges[0]!.req.complete).toBe(true)
    client.request.destroy()
    expect(await client.finished).toMatchObject({ disconnected: true })
    await upstream.calls[0]!.closed.promise
    await host.exchanges[0]!.done
    expect(upstream.outbound).toHaveLength(1)
    expect(upstream.outbound[0]!.signal?.aborted).toBe(true)
    expect(gateway.thought.clearCache().cleared).toBe(0)
    expect(gateway.suggester.clearCache().cleared).toBe(0)
    expect(host.exchanges[0]!.req.listenerCount('aborted')).toBe(0)
    expect(host.exchanges[0]!.res.listenerCount('close')).toBe(0)

    const retry = post(host.url, operation.area, operation.action, operation.params)
    await vi.waitFor(() => { expect(upstream.calls).toHaveLength(2) })
    upstream.finish(1)
    expect((await retry.finished).body).toMatchObject({ ok: true })
    await host.exchanges[1]!.done
    expect(upstream.outbound[1]!.signal?.aborted).toBe(false)
    expect(host.exchanges[1]!.req.listenerCount('aborted')).toBe(0)
    expect(host.exchanges[1]!.res.listenerCount('close')).toBe(0)
  })

  it.each(['thought', 'suggester-default-id', 'suggester-shared-id'] as const)('keeps concurrent callers independent for %s', async (kind) => {
    const upstream = await localUpstream()
    const gateway = fixture(upstream.fetchImpl, `${upstream.url}/v1`)
    const host = await serveGateway(gateway)
    const area = kind === 'thought' ? 'thought' : 'suggester'
    const action = area === 'thought' ? 'translate' : 'suggest'
    const params = area === 'thought'
      ? { mode: 'ai', text: 'Shared text with independent HTTP lifetimes' }
      : { turns: [{ role: 'user', text: 'Shared suggestion context' }], ...(kind === 'suggester-shared-id' ? { requestId: 'same-id' } : {}) }
    const first = post(host.url, area, action, params)
    await vi.waitFor(() => { expect(upstream.calls).toHaveLength(1) })
    const second = post(host.url, area, action, params)
    await vi.waitFor(() => { expect(upstream.calls).toHaveLength(2) })
    expect(upstream.outbound.every(call => call.signal?.aborted === false)).toBe(true)
    first.request.destroy()
    await upstream.calls[0]!.closed.promise
    await host.exchanges[0]!.done
    expect(upstream.outbound[0]!.signal?.aborted).toBe(true)
    expect(upstream.outbound[1]!.signal?.aborted).toBe(false)
    upstream.finish(1)
    expect((await second.finished).body).toMatchObject({ ok: true })
    await host.exchanges[1]!.done
    expect(upstream.outbound[1]!.signal?.aborted).toBe(false)
  })

  it.each(['machine', 'diagnose'] as const)('propagates a real HTTP close to the injected %s transport', async (kind) => {
    const started = deferred<AbortSignal>()
    const aborted = deferred<undefined>()
    const fetchImpl = vi.fn<FetchLike>((_url, init) => new Promise((_resolve, reject) => {
      const signal = init?.signal
      if (!signal) throw new Error('Expected an operation signal')
      started.resolve(signal)
      signal.addEventListener('abort', () => {
        aborted.resolve(undefined)
        reject(new DOMException('Client disconnected', 'AbortError'))
      }, { once: true })
    }))
    const gateway = fixture(fetchImpl)
    const host = await serveGateway(gateway)
    const client = post(host.url, 'thought', kind === 'machine' ? 'translate' : 'diagnose', { text: 'Machine-only fixture' })
    const signal = await started.promise
    client.request.destroy()
    await aborted.promise
    await host.exchanges[0]!.done
    expect(signal.aborted).toBe(true)
    expect(fetchImpl).toHaveBeenCalledOnce()
    expect(gateway.thought.clearCache().cleared).toBe(0)
  })

  it('settles an interrupted request body without starting an outbound operation', async () => {
    const fetchImpl = vi.fn<FetchLike>()
    const gateway = fixture(fetchImpl)
    const action = vi.spyOn(gateway.thought, 'handleAction')
    const host = await serveGateway(gateway)
    const request = http.request(`${host.url}/prism-api/thought/rpc`, {
      method: 'POST',
      headers: { 'X-Prism-Token': gateway.token, 'Content-Type': 'application/json', 'Content-Length': '200' },
    })
    clients.push(request)
    const disconnected = new Promise<void>((resolve) => { request.once('error', () => { resolve() }) })
    request.write('{"action":"translate","params":')
    await vi.waitFor(() => { expect(host.exchanges).toHaveLength(1) })
    expect(host.exchanges[0]!.req.complete).toBe(false)
    request.destroy()
    await disconnected
    await host.exchanges[0]!.done
    expect(action).not.toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(host.exchanges[0]!.res.headersSent).toBe(false)
    expect(host.exchanges[0]!.req.listenerCount('aborted')).toBe(0)
    expect(host.exchanges[0]!.res.listenerCount('close')).toBe(0)
  })

  it('closes a stalled proxy TLS handshake when its HTTP caller disconnects', async () => {
    const hello = deferred<undefined>()
    let closed = false
    const proxy = http.createServer()
    proxy.on('connect', (req, socket) => {
      expect(req.url).toBe('localhost:11434')
      sockets.push(socket)
      socket.once('close', () => { closed = true })
      socket.once('end', () => { socket.end() })
      socket.once('data', () => { hello.resolve(undefined) })
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    })
    const proxyUrl = await listen(proxy)
    const signals: Array<AbortSignal | null | undefined> = []
    const gateway = fixture(async (url, init) => {
      signals.push(init?.signal)
      return fetchViaProxy(proxyUrl, url, init)
    }, 'https://localhost:11434/v1')
    const host = await serveGateway(gateway)
    const client = post(host.url, 'thought', 'translate', { mode: 'ai', text: 'A stalled local TLS handshake' })
    await hello.promise
    client.request.destroy()
    await vi.waitFor(() => { expect(signals[0]?.aborted).toBe(true) })
    await host.exchanges[0]!.done
    await vi.waitFor(() => { expect(closed).toBe(true) })
    expect(signals).toHaveLength(1)
    expect(signals[0]?.aborted).toBe(true)
    expect(getEventListeners(signals[0]!, 'abort')).toHaveLength(0)
    expect(gateway.thought.clearCache().cleared).toBe(0)
  })

  it.each(['thought', 'suggester'] as const)('finishes an accepted %s config save after the client disconnects', async (area) => {
    const fetchImpl = vi.fn<FetchLike>()
    const gateway = fixture(fetchImpl)
    const host = await serveGateway(gateway)
    const service = gateway[area]
    const original = service.handleAction.bind(service)
    const started = deferred<AbortSignal>()
    const release = deferred<undefined>()
    vi.spyOn(service, 'handleAction').mockImplementation(async (action, payload, signal) => {
      if (!signal) throw new Error('Missing HTTP operation signal')
      started.resolve(signal)
      await release.promise
      return original(action, payload, signal)
    })
    const patch = area === 'thought' ? { translateTitles: true } : { enabled: true, ttlMinutes: 37 }
    const client = post(host.url, area, 'save-config', patch)
    const signal = await started.promise
    client.request.destroy()
    await vi.waitFor(() => { expect(signal.aborted).toBe(true) })
    release.resolve(undefined)
    await host.exchanges[0]!.done
    expect(service.getPublicState()).toMatchObject(patch)
    expect(JSON.parse(fs.readFileSync(service.configPath, 'utf8')) as Record<string, unknown>).toMatchObject(patch)
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(host.exchanges[0]!.res.listenerCount('close')).toBe(0)
  })
})

describe('Prism service cancellation boundaries', () => {
  it.each(['machine', 'ai-json', 'ai-sse', 'models', 'suggester'] as const)('cancels and unlocks the pending %s response reader', async (kind) => {
    const reading = deferred<undefined>()
    const cancel = vi.fn()
    const stream = new ReadableStream<Uint8Array>({ pull: () => { reading.resolve(undefined) }, cancel })
    const fetchImpl = vi.fn<FetchLike>(async () => new Response(stream, {
      headers: { 'Content-Type': kind === 'ai-sse' ? 'text/event-stream' : 'application/json' },
    }))
    const gateway = fixture(fetchImpl)
    const owner = controller()
    const result = kind === 'suggester'
      ? gateway.suggester.suggest({ turns: [{ role: 'user', text: 'Read cancellation fixture' }] }, owner.signal)
      : kind === 'models'
        ? gateway.thought.fetchModels({}, owner.signal)
        : gateway.thought.translate({ mode: kind === 'machine' ? 'machine' : 'ai', text: 'Read cancellation fixture' }, owner.signal)
    await reading.promise
    await vi.waitFor(() => { expect(stream.locked).toBe(true) })
    owner.abort()
    expect(await result).toMatchObject(cancelled)
    expect(cancel).toHaveBeenCalledOnce()
    expect(stream.locked).toBe(false)
    expect(fetchImpl).toHaveBeenCalledOnce()
    expect(gateway.thought.clearCache().cleared).toBe(0)
    expect(gateway.suggester.clearCache().cleared).toBe(0)
  })

  it('does not publish, fallback or cache a late response from a transport that ignores its signal', async () => {
    const response = deferred<Response>()
    const fetchImpl = vi.fn<FetchLike>(() => response.promise)
    const gateway = fixture(fetchImpl)
    const owner = controller()
    const result = gateway.thought.translate({ mode: 'ai', text: 'Late response' }, owner.signal)
    await vi.waitFor(() => { expect(fetchImpl).toHaveBeenCalledOnce() })
    owner.abort()
    const cancel = vi.fn()
    response.resolve(new Response(new ReadableStream<Uint8Array>({ cancel })))
    expect(await result).toMatchObject(cancelled)
    expect(cancel).toHaveBeenCalledOnce()
    expect(fetchImpl).toHaveBeenCalledOnce()
    expect(gateway.thought.clearCache().cleared).toBe(0)
  })

  it('removes a cancelled queue entry before any slot frees, without leaking concurrency slots or listeners', async () => {
    const pending: Array<ReturnType<typeof deferred<Response>>> = []
    const fetchImpl = vi.fn<FetchLike>(() => {
      const response = deferred<Response>()
      pending.push(response)
      return response.promise
    })
    const gateway = fixture(fetchImpl)
    const running = Array.from({ length: MAX_CONCURRENCY }, (_, index) => gateway.thought.translate({ mode: 'ai', text: `Running ${String(index)}` }))
    await vi.waitFor(() => { expect(pending).toHaveLength(MAX_CONCURRENCY) })
    const owner = controller()
    const queued = gateway.thought.translate({ mode: 'ai', text: 'Cancelled queue entry' }, owner.signal)
    const nextOwner = controller()
    const next = gateway.thought.translate({ mode: 'ai', text: 'Next live queue entry' }, nextOwner.signal)
    expect(getEventListeners(owner.signal, 'abort')).toHaveLength(1)
    owner.abort()
    expect(await queued).toMatchObject(cancelled)
    expect(pending).toHaveLength(MAX_CONCURRENCY)
    expect(getEventListeners(owner.signal, 'abort')).toHaveLength(0)
    pending[0]!.resolve(new Response(JSON.stringify(completion)))
    await vi.waitFor(() => { expect(pending).toHaveLength(MAX_CONCURRENCY + 1) })
    expect(fetchImpl.mock.calls.some(([, init]) => typeof init?.body === 'string' && init.body.includes('Cancelled queue entry'))).toBe(false)
    for (const response of pending.slice(1)) response.resolve(new Response(JSON.stringify(completion)))
    expect((await Promise.all([...running, next])).every(result => result.ok === true)).toBe(true)
    expect(getEventListeners(nextOwner.signal, 'abort')).toHaveLength(0)
  })

  it('does not start another chunk or fallback when the current chunk is aborted', async () => {
    const fetchImpl = vi.fn<FetchLike>((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => { reject(new DOMException('Chunk aborted', 'AbortError')) }, { once: true })
    }))
    const gateway = fixture(fetchImpl)
    const owner = controller()
    const result = gateway.thought.translate({ mode: 'ai', text: 'x'.repeat(MAX_SINGLE_THOUGHT_CHARS + 100) }, owner.signal)
    await vi.waitFor(() => { expect(fetchImpl).toHaveBeenCalledOnce() })
    owner.abort()
    expect(await result).toMatchObject(cancelled)
    expect(fetchImpl).toHaveBeenCalledOnce()
    expect(gateway.thought.clearCache().cleared).toBe(0)
  })

  it('cancels an already-running machine fallback without another chunk or cache write', async () => {
    const fallback = deferred<AbortSignal>()
    const fetchImpl = vi.fn<FetchLike>(async (url, init) => {
      if (url.endsWith('/chat/completions')) return new Response('Local upstream failure', { status: 503 })
      return new Promise((_resolve, reject) => {
        const signal = init?.signal
        if (!signal) throw new Error('Missing fallback signal')
        fallback.resolve(signal)
        signal.addEventListener('abort', () => { reject(new DOMException('Fallback cancelled', 'AbortError')) }, { once: true })
      })
    })
    const gateway = fixture(fetchImpl)
    const owner = controller()
    const result = gateway.thought.translate({ mode: 'ai', text: 'x'.repeat(MAX_SINGLE_THOUGHT_CHARS + 100) }, owner.signal)
    const fallbackSignal = await fallback.promise
    expect(fallbackSignal).toBeInstanceOf(AbortSignal)
    expect(fallbackSignal).not.toBe(owner.signal)
    owner.abort()
    expect(fallbackSignal.aborted).toBe(true)
    expect(await result).toMatchObject(cancelled)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(gateway.thought.clearCache().cleared).toBe(0)
  })

  it('returns cancellation for already-aborted operations, including cached translations, but still imports shared config', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => new Response(JSON.stringify(completion)))
    const gateway = fixture(fetchImpl)
    const params = { mode: 'ai', text: 'Cached response' }
    expect(await gateway.thought.translate(params)).toMatchObject({ ok: true })
    fetchImpl.mockClear()
    const owner = controller()
    owner.abort()
    for (const action of ['translate', 'test-connection', 'fetch-models', 'diagnose']) {
      expect(await gateway.thought.handleAction(action, params, owner.signal)).toMatchObject(cancelled)
    }
    for (const action of ['suggest', 'test-connection', 'fetch-models']) {
      expect(await gateway.suggester.handleAction(action, {}, owner.signal)).toMatchObject(cancelled)
    }
    expect(await gateway.thought.handleAction('import-config', { profiles: [{ name: 'Imported local', baseUrl: 'http://127.0.0.1:11434/v1', model: 'imported' }] }, owner.signal)).toMatchObject({ ok: true })
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
