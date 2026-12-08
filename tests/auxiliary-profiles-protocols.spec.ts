import fs from 'node:fs'
import { EventEmitter } from 'node:events'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { PrismHostGateway } from '../src/theme/host/prism-gateway.ts'
import { ThoughtProxyService } from '../src/theme/host/thought-proxy.ts'

const directories: string[] = []
afterEach(() => { for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true }) })

function createThought(fetchImpl: typeof fetch) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-aux-profiles-'))
  directories.push(directory)
  return new ThoughtProxyService({
    configPath: path.join(directory, 'thought.json'),
    allowPrivateIp: true,
    dnsLookup: async () => [{ address: '8.8.8.8' }],
    fetchImpl,
  })
}

function rpcRequest(token: string, action: string, params: Record<string, unknown>, callback: (json: Record<string, unknown>) => void) {
  const req = Readable.from([Buffer.from(JSON.stringify({ action, params }), 'utf8')]) as unknown as IncomingMessage
  Object.assign(req, {
    method: 'POST',
    url: '/prism-api/thought/rpc',
    headers: { host: '127.0.0.1:4173', 'x-prism-token': token },
    socket: { remoteAddress: '127.0.0.1' },
  })
  let body = ''
  const res = new EventEmitter() as unknown as ServerResponse
  Object.assign(res, {
    headersSent: false,
    destroyed: false,
    writableEnded: false,
    writableFinished: false,
    writeHead: function (this: ServerResponse) { Object.assign(this, { headersSent: true }); return this },
    end: function (this: ServerResponse, chunk?: Buffer | string) {
      if (chunk !== undefined) body += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk)
      Object.assign(this, { writableEnded: true, writableFinished: true })
      this.emit('finish')
      return this
    },
  })
  return { req, res, read: () => { const json = JSON.parse(body) as Record<string, unknown>; callback(json); return json } }
}

describe('auxiliary AI provider profiles', () => {
  it.each([
    ['gemini', 'https://api.example.test', 'https://api.example.test/v1beta/models', 'x-goog-api-key'],
    ['anthropic', 'https://api.example.test', 'https://api.example.test/v1/models', 'x-api-key'],
    ['openai-compat', 'https://api.example.test/v1', 'https://api.example.test/v1/models', 'Authorization'],
  ] as const)('discovers %s models using its route and credential header', async (protocol, baseUrl, expectedUrl, expectedHeader) => {
    const fetchImpl = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({
      data: [{ id: 'chat-model' }], models: [{ name: 'models/gemini-flash', supportedGenerationMethods: ['generateContent'] }],
    })))
    const thought = createThought(fetchImpl)
    const saved = thought.saveSettings({ upsertProfile: {
      id: `profile-${protocol}`, name: 'Provider', protocol, baseUrl, apiKey: 'provider-secret', model: 'chat-model',
    } })
    expect(saved.ok).toBe(true)
    const result = await thought.fetchModels({ profileId: `profile-${protocol}` })
    expect(result.ok).toBe(true)
    const [requestUrl, requestInit] = fetchImpl.mock.calls[0]!
    expect(String(requestUrl)).toBe(expectedUrl)
    expect(new Headers(requestInit?.headers).get(expectedHeader)).toContain(protocol === 'openai-compat' ? 'Bearer' : 'provider-secret')
    expect(JSON.stringify(thought.getPublicState())).not.toContain('provider-secret')
  })

  it.each([
    ['gemini', 'https://api.example.test/v1beta/models/gemini-flash:generateContent', { candidates: [{ content: { parts: [{ text: 'Gemini answer' }] } }] }, 'contents'],
    ['anthropic', 'https://api.example.test/v1/messages', { content: [{ type: 'text', text: 'Claude answer' }] }, 'system'],
  ] as const)('uses the %s chat request and response protocol for an auxiliary feature', async (protocol, expectedUrl, body, expectedRequestKey) => {
    const fetchImpl = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify(body)))
    const thought = createThought(fetchImpl)
    thought.saveSettings({ upsertProfile: {
      id: 'provider', name: 'Provider', protocol, baseUrl: 'https://api.example.test', apiKey: 'provider-secret', model: 'gemini-flash',
    } })
    const result = await thought.requestChat('provider', 'gemini-flash', [
      { role: 'system', content: 'System instruction' }, { role: 'user', content: 'Hello' },
    ])
    expect(result.ok).toBe(true)
    const [requestUrl, requestInit] = fetchImpl.mock.calls[0]!
    expect(String(requestUrl)).toBe(expectedUrl)
    expect(JSON.parse(String(requestInit?.body))).toHaveProperty(expectedRequestKey)
    const chat = await thought.translate({ mode: 'ai', text: 'Hello', profileId: 'provider', model: 'gemini-flash', noCache: true })
    expect(chat.engine).toBe('ai')
    expect(chat.translatedText).toMatch(/answer/u)
  })

  it('falls back to the most recently used enabled profile and supports guarded disable/delete undo', () => {
    const thought = createThought(vi.fn(async () => new Response('{}')))
    thought.saveSettings({ upsertProfile: { id: 'older', name: 'Older', baseUrl: 'http://127.0.0.1:5001/v1', model: 'one' } })
    thought.saveSettings({ upsertProfile: { id: 'newer', name: 'Newer', baseUrl: 'http://127.0.0.1:5002/v1', model: 'two' } })
    const disabled = thought.saveSettings({ disableProfileId: 'newer' })
    expect(disabled).toMatchObject({ ok: true, disabledProfileId: 'newer', fallbackProfileId: 'older', bindingStatus: 'ready' })
    expect(thought.resolveProfile('newer')?.id).toBe('older')
    const undone = thought.saveSettings({ undoProfileToken: disabled.undoToken })
    expect(undone).toMatchObject({ ok: true, restored: true })
    expect(thought.resolveProfile('newer')?.id).toBe('newer')

    const deleted = thought.saveSettings({ deleteProfileId: 'newer' })
    thought.saveSettings({ upsertProfile: { id: 'newer', name: 'Replaced', baseUrl: 'http://127.0.0.1:5002/v1', model: 'three' } })
    expect(thought.saveSettings({ undoProfileToken: deleted.undoToken })).toMatchObject({ ok: false, code: 'undo-conflict' })
  })

  it('reports a paused binding when no enabled profile remains', () => {
    const thought = createThought(vi.fn(async () => new Response('{}')))
    thought.saveSettings({ upsertProfile: { id: 'only', name: 'Only', baseUrl: 'http://127.0.0.1:5001/v1', model: 'one' } })
    expect(thought.saveSettings({ disableProfileId: 'only' })).toMatchObject({
      ok: true, fallbackProfileId: '', bindingStatus: 'PAUSED_NEEDS_PROFILE', activeProfileId: '',
    })
  })

  it('synchronizes lifecycle fallback and undo across the gateway services', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-aux-gateway-'))
    directories.push(directory)
    const gateway = new PrismHostGateway({
      token: 'a'.repeat(64),
      thought: { configPath: path.join(directory, 'thought.json'), allowPrivateIp: true },
      suggesterConfigPath: path.join(directory, 'suggester.json'),
      enhancerConfigPath: path.join(directory, 'enhancer.json'),
      snapshots: { directory: path.join(directory, 'snapshots') },
    })
    const call = async (action: string, params: Record<string, unknown>) => {
      const request = rpcRequest(gateway.token, action, params, () => {})
      await gateway.handleHttpRequest(request.req, request.res)
      return request.read()
    }

    await call('save-config', { upsertProfile: { id: 'p1', name: 'One', baseUrl: 'http://127.0.0.1:5001/v1', model: 'one' } })
    await call('save-config', { upsertProfile: { id: 'p2', name: 'Two', baseUrl: 'http://127.0.0.1:5002/v1', model: 'two' } })
    const suggesterReq = Readable.from([Buffer.from(JSON.stringify({ action: 'save-config', params: {
      activeProfileId: 'p2', profileId: 'p2', model: 'two', enabled: true,
    } }), 'utf8')]) as unknown as IncomingMessage
    Object.assign(suggesterReq, { method: 'POST', url: '/prism-api/suggester/rpc', headers: { host: '127.0.0.1:4173', 'x-prism-token': gateway.token }, socket: { remoteAddress: '127.0.0.1' } })
    const suggesterRes = new EventEmitter() as unknown as ServerResponse
    let suggesterBody = ''
    Object.assign(suggesterRes, { headersSent: false, destroyed: false, writableEnded: false, writableFinished: false,
      writeHead: function (this: ServerResponse) { Object.assign(this, { headersSent: true }); return this },
      end: function (this: ServerResponse, chunk?: Buffer | string) { if (chunk !== undefined) suggesterBody += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk); Object.assign(this, { writableEnded: true, writableFinished: true }); this.emit('finish'); return this },
    })
    await gateway.handleHttpRequest(suggesterReq, suggesterRes)
    expect(JSON.parse(suggesterBody)).toMatchObject({ ok: true, activeProfileId: 'p2' })

    const disabled = await call('save-config', { disableProfileId: 'p2' })
    expect(disabled).toMatchObject({ ok: true, bindingSync: 'ready', fallbackProfileId: 'p1' })
    expect(gateway.suggester.getPublicState()).toMatchObject({ activeProfileId: 'p1' })
    expect(gateway.enhancer.getPublicState()).toMatchObject({ config: { profileId: 'p1' } })

    const undone = await call('save-config', { undoProfileToken: disabled.undoToken })
    expect(undone).toMatchObject({ ok: true, restored: true })
    expect(gateway.suggester.getPublicState()).toMatchObject({ activeProfileId: 'p2' })
  })
})
