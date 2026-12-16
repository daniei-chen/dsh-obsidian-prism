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

function savedProvider() {
  const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => Response.json({
    data: [{ id: 'model' }], choices: [{ message: { content: 'OpenAI reply' } }],
    candidates: [{ content: { parts: [{ text: 'Gemini reply' }] } }], content: [{ type: 'text', text: 'Anthropic reply' }],
  }))
  const thought = createThought(fetchImpl)
  const profile = { id: 'saved', baseUrl: 'https://api.example.test/v1', apiKey: 'stored-secret', model: 'model' }
  expect(thought.saveSettings({ upsertProfile: profile })).toMatchObject({ ok: true })
  return { thought, profile, fetchImpl }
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

describe('auxiliary profile credential boundaries', () => {
  it.each(['https://api.example.test.other.test/v1', 'https://api.example.test:8443/v1', 'http://api.example.test/v1'])(
    'requires a replacement key before saving or probing %s', async baseUrl => {
      const { thought, profile, fetchImpl } = savedProvider()
      const before = fs.readFileSync(thought.configPath, 'utf8')
      for (const fields of [{ baseUrl }, { baseUrl, apiKey: '  ' }]) {
        expect(thought.saveSettings({ upsertProfile: { id: profile.id, ...fields } })).toMatchObject({ ok: false })
        expect(await thought.fetchModels({ profileId: profile.id, ...fields })).toMatchObject({ ok: false })
        expect(await thought.testConnection({ profileId: profile.id, ...fields })).toMatchObject({ ok: false })
      }
      expect(await thought.requestChat(profile.id, profile.model, [], { baseUrl })).toMatchObject({ ok: false })
      expect(fetchImpl).not.toHaveBeenCalled()
      expect(thought.resolveProfile()).toMatchObject(profile)
      expect(fs.readFileSync(thought.configPath, 'utf8')).toBe(before)
    },
  )

  it('keeps credentials across same-origin paths and supports omitted-id diagnostics', async () => {
    const { thought, profile, fetchImpl } = savedProvider()
    const baseUrl = 'https://API.EXAMPLE.TEST:443/other/'
    expect(await thought.fetchModels({ profileId: profile.id, baseUrl, apiKey: '' })).toMatchObject({ ok: true })
    expect(await thought.testConnection({ profileId: profile.id, baseUrl })).toMatchObject({ ok: true, engine: 'ai' })
    expect(thought.saveSettings({ upsertProfile: { id: profile.id, baseUrl, apiKey: ' ' } })).toMatchObject({ ok: true })
    expect(await thought.fetchModels()).toMatchObject({ ok: true })
    expect(await thought.testConnection()).toMatchObject({ ok: true, engine: 'ai' })
    expect(fetchImpl).toHaveBeenCalledTimes(4)
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(String(url)).toMatch(/^https:\/\/api\.example\.test\/other\//)
      expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${profile.apiKey}`)
    }
  })

  it('allows a changed keyless local endpoint without sending or persisting the previous key', async () => {
    const { thought, profile, fetchImpl } = savedProvider()
    const baseUrl = 'http://127.0.0.1:11434/v1'
    const target = { profileId: profile.id, baseUrl }
    expect(await thought.fetchModels(target)).toMatchObject({ ok: true })
    expect(await thought.testConnection(target)).toMatchObject({ ok: true, engine: 'ai' })
    expect(await thought.translate({ ...target, mode: 'ai', text: 'Local' })).toMatchObject({ engine: 'ai' })
    expect(thought.saveSettings({ upsertProfile: { id: profile.id, baseUrl } })).toMatchObject({ ok: true })
    expect(thought.resolveProfile()?.apiKey).toBe('')
    for (const [, init] of fetchImpl.mock.calls) expect(new Headers(init?.headers).has('authorization')).toBe(false)
  })

  it('isolates a clone even on the active origin and requires its own URL, key and model', async () => {
    const { thought, profile, fetchImpl } = savedProvider()
    const draft = { profileId: '', baseUrl: profile.baseUrl, model: profile.model, protocol: 'openai-compat' }
    expect(await thought.fetchModels(draft)).toMatchObject({ ok: false })
    expect(await thought.testConnection({ ...draft, apiKey: '' })).toMatchObject({ ok: false })
    expect(await thought.fetchModels({ profileId: '', apiKey: 'new-secret' })).toMatchObject({ ok: false })
    expect(await thought.testConnection({ ...draft, model: '', apiKey: 'new-secret' })).toMatchObject({ ok: false })
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(await thought.fetchModels({ ...draft, apiKey: 'new-secret' })).toMatchObject({ ok: true })
    expect(new Headers(fetchImpl.mock.calls[0]![1]?.headers).get('authorization')).toBe('Bearer new-secret')
  })

  it.each(['gemini', 'anthropic'])('keeps a local %s clone keyless on the active origin', async protocol => {
    const { thought, profile, fetchImpl } = savedProvider()
    const draft = { baseUrl: 'http://127.0.0.1:11434', model: profile.model, protocol }
    expect(thought.saveSettings({ upsertProfile: { ...draft, id: 'local', apiKey: 'local-secret' } })).toMatchObject({ ok: true })
    expect(await thought.fetchModels({ ...draft, profileId: '' })).toMatchObject({ ok: true })
    expect(await thought.testConnection({ ...draft, profileId: '', apiKey: '' })).toMatchObject({ ok: true, engine: 'ai' })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    for (const [, init] of fetchImpl.mock.calls) {
      const headers = new Headers(init?.headers)
      for (const name of ['authorization', 'x-api-key', 'x-goog-api-key']) expect(headers.has(name)).toBe(false)
    }
  })

  it.each(['fetch-models', 'test-connection', 'diagnose'])('rejects invalid or unavailable IDs before %s probes', async action => {
    const { thought, profile, fetchImpl } = savedProvider()
    thought.saveSettings({ upsertProfile: { ...profile, id: 'disabled' } })
    thought.saveSettings({ disableProfileId: 'disabled' })
    for (const profileId of ['disabled', 'deleted', null, 42]) {
      expect(await thought.handleAction(action, { profileId, baseUrl: profile.baseUrl, apiKey: 'new-secret', model: 'model' }))
        .toMatchObject({ ok: false, reason: 'profile-unavailable' })
    }
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it.each([
    ['gemini', '/v1beta/models/model:generateContent', 'x-goog-api-key', 'Gemini reply'],
    ['anthropic', '/v1/messages', 'x-api-key', 'Anthropic reply'],
  ])('uses an explicitly entered key and the selected %s protocol for drafts and edits', async (protocol, path, header, reply) => {
    const { thought, profile, fetchImpl } = savedProvider()
    const fields = { baseUrl: 'https://other.example.test', protocol, model: 'model', apiKey: ' new-secret ' }
    for (const profileId of ['', profile.id]) {
      expect(await thought.testConnection({ ...fields, profileId })).toMatchObject({ ok: true, engine: 'ai', translatedText: reply })
    }
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(url).toBe(fields.baseUrl + path)
      expect(new Headers(init?.headers).get(header)).toBe('new-secret')
      expect(new Headers(init?.headers).has('authorization')).toBe(false)
    }
    expect(thought.resolveProfile()).toMatchObject(profile)
    expect(thought.saveSettings({ upsertProfile: { id: profile.id, ...fields } })).toMatchObject({ ok: true })
    expect(thought.resolveProfile()).toMatchObject({ baseUrl: fields.baseUrl, apiKey: 'new-secret', protocol })
  })

  it('rejects unsupported protocols and reports failed connection tests without machine fallback', async () => {
    const { thought, fetchImpl } = savedProvider()
    for (const action of ['fetch-models', 'test-connection']) {
      expect(await thought.handleAction(action, { protocol: 'unknown' })).toMatchObject({ ok: false, error: expect.stringMatching(/protocol/i) })
    }
    expect(fetchImpl).not.toHaveBeenCalled()
    fetchImpl.mockResolvedValueOnce(new Response('failure', { status: 401 }))
    expect(await thought.testConnection()).toMatchObject({ ok: false, error: expect.stringContaining('401') })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})

describe('auxiliary AI provider profiles', () => {
  it('reads flat and mixed catalogs, ignores malformed entries and bounds the response before parsing', async () => {
    const { thought, fetchImpl, profile } = savedProvider()
    const read = (body: unknown) => {
      fetchImpl.mockResolvedValueOnce(Response.json(body))
      return thought.fetchModels({ profileId: 'saved' })
    }
    expect(await read(['models/a', ' a ', { id: 5, name: 'missing', model: 'b' }, null, false, {}, { id: ' ', name: 'models/ c ' }])).toMatchObject({ ok: true, models: ['a','b','c'] })
    expect(await read({ data: [{ id: 'a', name: 'label' }], models: [{ name: 'models/b', id: 'other' }], extra: 'x'.repeat(600_000) }))
      .toMatchObject({ ok: true, models: ['a', 'b'] })
    expect(await read({ data: ['find-me'], extra: '字'.repeat(1_500_000) })).toMatchObject({ ok: false })
    expect(await read(null)).toMatchObject({ ok: false })
    const other = { ...profile, id: 'other', apiKey: 'other-fixture-value' }
    expect(thought.saveSettings({upsertProfile: other}).ok).toBe(true)
    expect(await read(['clean', `models/${profile.apiKey}`, {id:`prefix-${other.apiKey}`}])).toMatchObject({ok:true,models:['clean']})
    fetchImpl.mockResolvedValueOnce(new Response(`denied ${other.apiKey}`, {status:403}))
    expect(JSON.stringify(await thought.fetchModels({profileId:'saved'}))).not.toContain(other.apiKey)
  })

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
    expect(thought.saveSettings({ enableProfileId: 'only' })).toMatchObject({ ok: true, activeProfileId: 'only' })
  })

  it('enables another provider without changing the active translation profile', () => {
    const { thought, profile } = savedProvider()
    thought.saveSettings({ upsertProfile: { ...profile, id: 'other' } })
    expect(thought.saveSettings({ disableProfileId: 'other' })).toMatchObject({ activeProfileId: profile.id })
    expect(thought.saveSettings({ enableProfileId: 'other' })).toMatchObject({
      ok: true, enabledProfileId: 'other', activeProfileId: profile.id,
    })
    const reloaded = new ThoughtProxyService({ configPath: thought.configPath })
    expect(reloaded.resolveProfile()?.id).toBe(profile.id)
    expect(reloaded.resolveProfile('other')?.id).toBe('other')
  })

  it.each(['disableProfileId', 'deleteProfileId'])('keeps translation independent of the ranked fallback for %s', action => {
    const { configPath } = createThought(vi.fn())
    fs.writeFileSync(configPath, JSON.stringify({
      activeProfileId: 'translation',
      profiles: [
        { id: 'translation', lastUsedAt: 1 }, { id: 'older', lastUsedAt: 2, updatedAt: 1 },
        { id: 'recent', lastUsedAt: 2, updatedAt: 2 }, { id: 'removed', lastUsedAt: 3 },
        { id: 'disabled', lastUsedAt: 4, enabled: false },
      ],
    }))
    const thought = new ThoughtProxyService({ configPath })
    const result = thought.saveSettings({ [action]: 'removed' })
    expect(result).toMatchObject({ ok: true, activeProfileId: 'translation', fallbackProfileId: 'recent' })
    expect(new ThoughtProxyService({ configPath }).resolveProfile()?.id).toBe('translation')
    expect(thought.resolveProfile('recent')?.lastUsedAt).toBe(2)
    expect(thought.saveSettings({ undoProfileToken: result.undoToken })).toMatchObject({
      ok: true, restored: true, activeProfileId: 'translation',
    })
  })

  it('ranks explicit switches by last use and keeps repeated selection revision-stable', () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1000)
    try {
      const { thought, profile } = savedProvider()
      clock.mockReturnValue(2000)
      thought.saveSettings({ upsertProfile: { ...profile, id: 'newer' } })
      thought.saveSettings({ upsertProfile: { ...profile, id: 'current' } })
      clock.mockReturnValue(3000)
      const selected = thought.saveSettings({ activeProfileId: profile.id })
      expect(thought.resolveProfile()).toMatchObject({ id: profile.id, lastUsedAt: 3000, updatedAt: 1000 })
      clock.mockReturnValue(4000)
      expect(thought.saveSettings({ activeProfileId: profile.id })).toMatchObject({ ok: true, revision: selected.revision })
      expect(thought.saveSettings({ activeProfileId: 'current', expectedRevision: selected.revision })).toMatchObject({ ok: true })
      const reloaded = new ThoughtProxyService({ configPath: thought.configPath })
      expect(reloaded.saveSettings({ deleteProfileId: 'current' })).toMatchObject({
        ok: true, activeProfileId: profile.id, fallbackProfileId: profile.id,
      })
    } finally { clock.mockRestore() }
  })

  it('rejects a missing deletion target without committing other settings', () => {
    const { thought } = savedProvider()
    const before = fs.readFileSync(thought.configPath, 'utf8')
    const state = thought.getPublicState()
    expect(thought.saveSettings({ deleteProfileId: 'missing', customPrompt: 'discard' })).toMatchObject({
      ok: false, error: expect.stringMatching(/not found/i),
    })
    expect(thought.getPublicState()).toEqual(state)
    expect(fs.readFileSync(thought.configPath, 'utf8')).toBe(before)
  })

  it('rejects a seventeenth profile on undo and allows retry after freeing a slot', () => {
    const { thought, profile } = savedProvider()
    for (let i = 1; i < 16; i++) {
      expect(thought.saveSettings({ upsertProfile: { ...profile, id: `p${i}` } }).ok).toBe(true)
    }
    const removed = thought.saveSettings({ deleteProfileId: profile.id })
    const full = thought.saveSettings({ upsertProfile: { ...profile, id: 'replacement' } })
    const before = fs.readFileSync(thought.configPath, 'utf8')
    expect(thought.saveSettings({ undoProfileToken: removed.undoToken })).toMatchObject({
      ok: false, code: 'undo-conflict', error: expect.stringContaining('16'), revision: full.revision,
    })
    expect(fs.readFileSync(thought.configPath, 'utf8')).toBe(before)
    expect(new ThoughtProxyService({ configPath: thought.configPath }).resolveProfile()?.id).toBe('replacement')
    const disabled = thought.saveSettings({ disableProfileId: 'p1' })
    expect(thought.saveSettings({ undoProfileToken: disabled.undoToken })).toMatchObject({ ok: true, restored: true })
    thought.saveSettings({ deleteProfileId: 'p1' })
    expect(thought.saveSettings({ undoProfileToken: removed.undoToken })).toMatchObject({
      ok: true, restored: true, activeProfileId: 'replacement',
    })
    expect(thought.getInternalProfiles()).toHaveLength(16)
    expect(thought.resolveProfile(profile.id)?.id).toBe(profile.id)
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

    expect((await call('get-config', {})).profileBindings).toEqual({ thought:'p2', suggester:'p2', promptEnhancer:'p2' })
    expect(await gateway.enhancer.handleAction('save-config', { profileId:'p2' })).toMatchObject({ ok: true })
    const switched = await call('save-config', { activeProfileId:'p1' })
    expect(switched.profileBindings).toEqual({ thought:'p1', suggester:'p2', promptEnhancer:'p2' })
    await call('save-config', { activeProfileId:'p2' })
    const disabled = await call('save-config', { disableProfileId: 'p2' })
    expect(disabled.profileBindings).toEqual({ thought:'p1', suggester:'p1', promptEnhancer:'p2' })
    expect(disabled).toMatchObject({ ok: true, bindingSync: 'ready', fallbackProfileId: 'p1' })
    expect(gateway.suggester.getPublicState()).toMatchObject({ activeProfileId: 'p1' })
    expect(gateway.enhancer.getPublicState()).toMatchObject({ config: { profileId: 'p2' }, resolvedProfileId: '', bindingStatus:'PAUSED_NEEDS_PROFILE' })

    gateway.suggester.saveWorkbenchConfig({ ttlMinutes: 48, profileId: 'p1', model: 'new-suggestion' })
    expect(await call('save-config', { undoProfileToken: disabled.undoToken })).toMatchObject({ ok: false, code: 'undo-conflict' })
    gateway.suggester.saveWorkbenchConfig({ profileId: 'p1', model: '' })
    expect(await gateway.enhancer.handleAction('save-config', { recentContextCount: 4 })).toMatchObject({ ok: true })
    const undone = await call('save-config', { undoProfileToken: disabled.undoToken })
    expect(undone.profileBindings).toEqual({ thought:'p2', suggester:'p2', promptEnhancer:'p2' })
    expect(gateway.enhancer.getPublicState()).toMatchObject({ config:{profileId:'p2'}, resolvedProfileId:'p2' })
    expect(undone).toMatchObject({ ok: true, restored: true })
    expect(gateway.suggester.getPublicState()).toMatchObject({ activeProfileId: 'p2', ttlMinutes: 48 })
    expect(gateway.enhancer.getPublicState()).toMatchObject({ config: { recentContextCount: 4 } })
  })

  it.each(['thought.json', 'enhancer.json'])('compensates staged dependent model changes on a failed write to %s', async failedFile => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-aux-gateway-'))
    directories.push(directory)
    const gateway = new PrismHostGateway({
      thought: { configPath: path.join(directory, 'thought.json') },
      suggesterConfigPath: path.join(directory, 'suggester.json'),
      enhancerConfigPath: path.join(directory, 'enhancer.json'),
      snapshots: { directory: path.join(directory, 'snapshots') },
    })
    const upsert = (model: string) => gateway.thought.saveSettings({ upsertProfile: { id: 'local', baseUrl: 'http://127.0.0.1:5192/v1', model } })
    expect(upsert('before').ok).toBe(true)
    gateway.thought.saveSettings({ translationProfileId: 'local', translationModel: 'before' })
    gateway.suggester.saveWorkbenchConfig({ activeProfileId: 'local', profileId: 'local', model: 'before' })
    expect(await gateway.enhancer.handleAction('save-config', { profileId: 'local', model: 'before' })).toMatchObject({ ok: true })
    const snapshot = () => ['thought.json', 'suggester.json', 'enhancer.json'].map(f => JSON.parse(fs.readFileSync(path.join(directory, f), 'utf8')))
    const before = snapshot()
    const renameSync = fs.renameSync
    const spy = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      if (path.resolve(String(to)) === path.join(directory, failedFile)) throw new Error('simulated failure')
      renameSync(from, to)
    })
    try { expect(() => upsert('after')).toThrow('simulated failure') } finally { spy.mockRestore() }
    expect(snapshot()).toEqual(before)
    expect(gateway.suggester.boundModel).toBe('before')
    expect(gateway.enhancer.getPublicState()).toMatchObject({ config: { model: 'before' } })
    expect(upsert('after').translationModels).toEqual({})
    expect(gateway.suggester.getPublicState().modelsByProfile).toEqual({})
    expect(gateway.suggester.boundModel).toBe('after')
    expect(gateway.enhancer.getPublicState()).toMatchObject({ config: { model: '' } })
    gateway.thought.saveSettings({ translationProfileId: 'local', translationModel: 'translate' })
    gateway.suggester.saveWorkbenchConfig({ profileId: 'local', model: 'suggest' })
    await gateway.enhancer.handleAction('save-config', { model: 'enhance' })
    expect(upsert('next').translationModels).toEqual({ local: 'translate' })
    expect(gateway.suggester.boundModel).toBe('suggest')
    expect(gateway.enhancer.getPublicState()).toMatchObject({ config: { model: 'enhance' } })
  })
})

describe('auxiliary test-connection preflight safety', () => {
  it.each([
    ['http://169.254.169.254/latest/meta-data', 'Blocked target host (SSRF protection)'],
    ['http://metadata.google.internal/v1', 'Blocked target host (SSRF protection)'],
    ['http://localhost:22/v1', 'Blocked target port: 22'],
    ['http://192.168.1.5:6379/v1', 'Blocked target port: 6379'],
    ['https://user:secret-pass@api.example.test/v1', 'Credentials inside Base URL are not allowed'],
    ['ftp://api.example.test/v1', 'Unsupported protocol: ftp:'],
    ['http://[::invalid', 'Invalid Base URL format'],
  ])('rejects unsafe draft endpoint %s before network or saved proxy use', async (baseUrl, error) => {
    const { thought, profile, fetchImpl } = savedProvider()
    expect(thought.saveSettings({
      proxyMode: 'custom',
      proxyUrl: 'http://127.0.0.1:7890',
    })).toMatchObject({ ok: true })

    expect(await thought.testConnection({
      profileId: profile.id,
      baseUrl,
      model: 'model',
    })).toMatchObject({ ok: false, error })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('rejects unsafe proxy saves atomically and preserves the prior validated proxy configuration', async () => {
    const { thought, profile, fetchImpl } = savedProvider()
    expect(thought.saveSettings({
      proxyMode: 'custom',
      proxyUrl: 'http://127.0.0.1:7890',
    })).toMatchObject({ ok: true })
    const persisted = fs.readFileSync(thought.configPath, 'utf8')

    expect(thought.saveSettings({
      proxyMode: 'custom',
      proxyUrl: 'http://169.254.169.254:8080',
    })).toMatchObject({ ok: false, error: 'Blocked SSRF proxy host' })
    expect(thought.saveSettings({
      proxyMode: 'custom',
      proxyUrl: 'http://127.0.0.1:22',
    })).toMatchObject({ ok: false, error: 'Blocked proxy port: 22' })
    expect(thought.saveSettings({
      proxyMode: 'custom',
      proxyUrl: 'ftp://proxy.example.test:21',
    })).toMatchObject({ ok: false, error: 'Unsupported proxy protocol: ftp:' })
    expect(thought.saveSettings({
      proxyMode: 'custom',
      proxyUrl: 'http://***@127.0.0.1:8080',
    })).toMatchObject({ ok: false, error: 'Invalid proxy credentials' })
    expect(thought.saveSettings({
      proxyMode: 'custom',
      proxyUrl: 'http://127.0.0.1:7890\n',
    })).toMatchObject({ ok: false, error: 'Invalid proxy URL' })

    expect(thought.getPublicState()).toMatchObject({ proxyMode: 'custom', proxyUrl: 'http://127.0.0.1:7890/' })
    expect(fs.readFileSync(thought.configPath, 'utf8')).toBe(persisted)
    expect(thought.resolveEffectiveProxyUrl('https://api.example.test/v1')).toContain('http://127.0.0.1:7890')
    expect(await thought.testConnection({ profileId: profile.id })).toMatchObject({ ok: true, engine: 'ai' })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['http://169.254.169.254:8080', 'Blocked SSRF proxy host'],
    ['http://metadata.google.internal:8080', 'Blocked SSRF proxy host'],
    ['http://127.0.0.1:22', 'Blocked proxy port: 22'],
    ['socks5://127.0.0.1:6379', 'Blocked proxy port: 6379'],
    ['ftp://proxy.example.test:21', 'Unsupported proxy protocol: ftp:'],
    ['http://***@127.0.0.1:8080', 'Invalid proxy credentials'],
    ['http://127.0.0.1:8080\n', 'Invalid proxy URL'],
    ['http://[::invalid', 'Malformed proxy URL'],
  ])('rejects unsafe test-connection proxy override %s before network use', async (customProxyUrl, error) => {
    const { thought, profile, fetchImpl } = savedProvider()
    expect(thought.saveSettings({
      proxyMode: 'custom',
      proxyUrl: 'http://127.0.0.1:7890',
    })).toMatchObject({ ok: true })

    expect(await thought.testConnection({
      profileId: profile.id,
      model: 'model',
      proxyMode: 'custom',
      customProxyUrl,
    })).toMatchObject({ ok: false, error })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('applies explicit proxy overrides without reusing a saved custom proxy', () => {
    const { thought } = savedProvider()
    const savedProxy = 'socks5://alice:secretPass@127.0.0.1:1080'
    const maskedProxy = 'socks5://***@127.0.0.1:1080'
    expect(thought.saveSettings({ proxyMode: 'custom', proxyUrl: savedProxy })).toMatchObject({
      ok: true, proxyMode: 'custom', proxyUrl: maskedProxy,
    })

    expect(thought.resolveEffectiveProxyUrl('https://api.example.test/v1')).toBe(savedProxy)
    expect(thought.resolveEffectiveProxyUrl('https://api.example.test/v1', {
      proxyMode: 'direct',
      customProxyUrl: '',
    })).toBe('')
    expect(thought.resolveEffectiveProxyUrl('https://api.example.test/v1', {
      proxyMode: 'custom',
      customProxyUrl: 'http://127.0.0.1:7891',
    })).toBe('http://127.0.0.1:7891/')
    expect(thought.resolveEffectiveProxyUrl('https://api.example.test/v1', {
      proxyMode: 'custom',
      customProxyUrl: maskedProxy,
    })).toBe(savedProxy)
    expect(thought.resolveEffectiveProxyUrl('https://api.example.test/v1', {
      proxyMode: 'custom',
      customProxyUrl: '',
    })).toBe('')
    expect(thought.resolveEffectiveProxyUrl('https://api.example.test/v1', {
      proxyMode: 'custom',
      customProxyUrl: 'socks5://***@127.0.0.1:9999',
    })).toBe('')
  })

  it('validates an explicitly supplied proxy URL even when the selected mode ignores it', async () => {
    const { thought, profile, fetchImpl } = savedProvider()
    expect(await thought.testConnection({
      profileId: profile.id,
      model: 'model',
      proxyMode: 'direct',
      customProxyUrl: 'http://169.254.169.254:8080',
    })).toMatchObject({ ok: false, error: 'Blocked SSRF proxy host' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('lets an explicit direct override prevent testConnection from using the saved proxy', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-aux-direct-override-'))
    directories.push(directory)
    const thought = new ThoughtProxyService({
      configPath: path.join(directory, 'thought.json'),
      allowPrivateIp: true,
      dnsLookup: async () => [{ address: '8.8.8.8' }],
    })
    expect(thought.saveSettings({
      proxyMode: 'custom',
      proxyUrl: 'http://127.0.0.1:7890',
      upsertProfile: {
        id: 'cloud',
        name: 'Cloud',
        baseUrl: 'https://api.example.test/v1',
        apiKey: '{{SECRET_test_direct_override}}',
        model: 'model',
      },
    })).toMatchObject({ ok: true })
    const directFetch = vi.fn(async () => Response.json({ choices: [{ message: { content: 'Direct reply' } }] }))
    vi.stubGlobal('fetch', directFetch)
    try {
      expect(await thought.testConnection({
        profileId: 'cloud',
        model: 'model',
        proxyMode: 'direct',
        customProxyUrl: '',
      })).toMatchObject({ ok: true, engine: 'ai', translatedText: 'Direct reply' })
      expect(directFetch).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
