// SPDX-License-Identifier: GPL-3.0-only
// Upstream behavior: RMvdesi / Obsidian Prism. Native service review, 2026-12-12.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  curateChatModelList, detectConversationLang, parseSingleSuggestion, PromptSuggesterService, sanitizeConversationTurns,
} from '../src/theme/host/suggester-service.ts'
import { ThoughtProxyService } from '../src/theme/host/thought-proxy.ts'

const directories: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const directory of directories.splice(0)) {
    const target = path.resolve(directory)
    if (path.dirname(target) !== path.resolve(os.tmpdir()) || !path.basename(target).startsWith('prism-suggester-review-')) {
      throw new Error('Refusing cleanup outside the review temp directory')
    }
    fs.rmSync(target, { recursive: true, force: true })
  }
})

function setup() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-suggester-review-'))
  directories.push(directory)
  const thought = new ThoughtProxyService({ configPath: path.join(directory, 'thought.json'), allowPrivateIp: true })
  thought.saveSettings({ upsertProfile: { id: 'fixture', name: 'Fixture', model: 'chat', baseUrl: 'http://127.0.0.1:5192/v1', apiKey: '' } })
  const service = new PromptSuggesterService({ configPath: path.join(directory, 'suggester.json'), thoughtProxy: thought })
  service.saveWorkbenchConfig({ enabled: true, activeProfileId: 'fixture' })
  const calls: Array<{ signal: AbortSignal; finish: (result: Record<string, unknown>) => void }> = []
  vi.spyOn(thought, 'requestChat').mockImplementation((_id, _model, _messages, _options, signal) => new Promise(finish => {
    calls.push({ signal: signal!, finish })
  }))
  return { service, thought, calls }
}
const payload = { turns: [{ role: 'user', text: 'Verify the requested fix' }, { role: 'assistant', text: 'Fix prepared' }] }
const completion = (text: string) => ({ ok: true, body: { choices: [{ message: { content: text } }] } })

describe('prompt suggester host request lifetime', () => {
  it('blocks unloaded or disabled saved bindings without redirecting to a different provider or changing persisted settings', async () => {
    const { service, thought } = setup()
    thought.saveSettings({ upsertProfile: { id: 'other', baseUrl: 'http://127.0.0.1:5192/other', model: 'chat' } })
    thought.saveSettings({ disableProfileId: 'fixture' })
    const reloaded = new PromptSuggesterService({ configPath: service.configPath, thoughtProxy: thought })
    const chat = vi.mocked(thought.requestChat).mockResolvedValue(completion('Wrong provider'))
    const catalog = vi.spyOn(thought, 'fetchModels').mockResolvedValue({ ok: true, models: ['other'] })
    const before = reloaded.getPublicState()
    expect(before).toMatchObject({ activeProfileId: '', bindingStatus: 'PAUSED_NEEDS_PROFILE' })
    const disk = fs.readFileSync(service.configPath, 'utf8')
    const unavailable = { ok: false, reason: 'profile-unavailable' }
    for (const id of ['fixture', 'missing', '__proto__', 'constructor', null, 1]) {
      expect(reloaded.saveWorkbenchConfig({ activeProfileId: id, enabled: false })).toMatchObject(unavailable)
      expect(reloaded.saveWorkbenchConfig({ profileId: id, model: 'other', ttlMinutes: 60 })).toMatchObject(unavailable)
    }
    expect(reloaded.getPublicState()).toEqual(before)
    expect(fs.readFileSync(service.configPath, 'utf8')).toBe(disk)
    expect(await reloaded.fetchModels()).toMatchObject(unavailable)
    expect(await reloaded.suggest(payload)).toMatchObject(unavailable)
    expect(await reloaded.testConnection()).toMatchObject(unavailable)
    expect(catalog).not.toHaveBeenCalled()
    expect(chat).not.toHaveBeenCalled()
  })

  it.each(['fixture', ''])('persists the pause after losing the last profile (%j) until explicit selection', async activeProfileId => {
    const { service, thought } = setup()
    service.saveWorkbenchConfig({ activeProfileId })
    const previousBinding = service.boundProfileId
    expect(thought.saveSettings({ deleteProfileId: 'fixture' })).toMatchObject({ ok: true })
    service.reconcileProfileLifecycle({ profileId: 'fixture', previousBinding, fallbackProfileId: '', deleted: true })
    thought.saveSettings({ upsertProfile: { id: 'other', baseUrl: 'http://127.0.0.1:5192/other', model: 'chat' } })
    const reloaded = new PromptSuggesterService({ configPath: service.configPath, thoughtProxy: thought })
    expect(reloaded.saveWorkbenchConfig({ enabled: true, ttlMinutes: 30 })).toMatchObject({ bindingStatus: 'PAUSED_NEEDS_PROFILE' })
    const chat = vi.mocked(thought.requestChat).mockResolvedValue(completion('Selected provider'))
    expect(await reloaded.suggest(payload)).toMatchObject({ ok: false, reason: 'profile-unavailable' })
    expect(chat).not.toHaveBeenCalled()
    expect(reloaded.saveWorkbenchConfig({ activeProfileId: activeProfileId ? 'other' : '' })).toMatchObject({ activeProfileId: 'other', bindingStatus: 'ready' })
    expect(await reloaded.suggest(payload)).toMatchObject({ ok: true, suggestion: 'Selected provider' })
    expect(chat.mock.calls.map(call => call[0])).toEqual(['other'])
  })

  it('retires implicit suggestions and catalogs when the followed profile changes without editing the old endpoint', async () => {
    const { service, thought, calls } = setup()
    service.saveWorkbenchConfig({ activeProfileId: '' })
    vi.spyOn(thought, 'fetchModels').mockResolvedValue({ ok: true, models: ['stale'] })
    const catalog = service.fetchModels()
    const pending = service.suggest(payload)
    thought.saveSettings({ upsertProfile: { id: 'other', baseUrl: 'http://127.0.0.1:5192/other', model: 'chat' } })
    calls[0]!.finish(completion('Wrong provider'))
    expect(await pending).toMatchObject({ ok: false, cancelled: true })
    expect(await catalog).toMatchObject({ ok: false, cancelled: true })
    expect(service.getPublicState()).toMatchObject({ activeProfileId: 'other', cacheSize: 0 })
  })

  it('does not redirect an explicit missing profile to the first enabled provider', async () => {
    const { service, thought, calls } = setup()
    const catalog = vi.spyOn(thought, 'fetchModels').mockResolvedValue({ ok: true, models: ['fallback'] })
    const target = { profileId: 'deleted' }
    const unavailable = { ok: false, reason: 'profile-unavailable' }
    expect(await service.fetchModels(target)).toMatchObject(unavailable)
    expect(await service.testConnection(target)).toMatchObject(unavailable)
    expect(await service.suggest({ ...payload, ...target })).toMatchObject(unavailable)
    expect(catalog).not.toHaveBeenCalled()
    expect(calls).toHaveLength(0)
  })

  it('queries only the shared profile and discards a stale catalog when that endpoint changes', async () => {
    const { service, thought } = setup()
    const catalog = vi.spyOn(thought, 'fetchModels').mockResolvedValue({ ok: true, models: ['chat'] })
    const pending = service.fetchModels({ profileId: 'fixture', baseUrl: 'http://127.0.0.1:5192/other/v1', apiKey: 'ignore' })
    expect(catalog).toHaveBeenCalledWith({ profileId: 'fixture' }, undefined)
    thought.saveSettings({ upsertProfile: { id: 'fixture', baseUrl: 'http://127.0.0.1:5192/changed/v1' } })
    expect(await pending).toMatchObject({ ok: false, cancelled: true })
    const result = await service.fetchModels({})
    expect(result).toMatchObject({ ok: true, models: ['chat'] })
    expect(result.latencyMs).toBeGreaterThanOrEqual(0)
  })

  it.each(['clear-cache', 'disable', 'model', 'profile-reconcile', 'profile-restore'])(
    'retires pending work after %s and refuses late cache refill', async action => {
      const { service, calls } = setup()
      const snapshot = service.captureProfileLifecycleState()
      const first = service.suggest(payload)
      expect(calls).toHaveLength(1)
      if (action === 'clear-cache') service.clearCache()
      else if (action === 'disable') service.saveWorkbenchConfig({ enabled: false })
      else if (action === 'model') service.saveWorkbenchConfig({ profileId: 'fixture', model: 'new-model' })
      else if (action === 'profile-reconcile') service.reconcileProfileLifecycle({ profileId: 'fixture', fallbackProfileId: '', deleted: false, previousModel: 'chat' })
      else expect(service.restoreProfileLifecycleState(snapshot, String(service.getPublicState().revision))).toBe(true)
      expect(calls[0]!.signal.aborted).toBe(true)
      calls[0]!.finish(completion('Obsolete suggestion'))
      expect(await first).toMatchObject({ ok: false, cancelled: true })
      expect(service.getPublicState().cacheSize).toBe(0)
      if (action === 'disable') service.saveWorkbenchConfig({ enabled: true })
      const second = service.suggest(payload)
      expect(calls).toHaveLength(2)
      calls[1]!.finish(completion('Current suggestion'))
      expect(await second).toMatchObject({ ok: true, cached: false, suggestion: 'Current suggestion' })
      expect(await service.suggest(payload)).toMatchObject({ ok: true, cached: true, suggestion: 'Current suggestion' })
    },
  )

  it('preserves independent caller cancellation even with the same optional request ID', async () => {
    const { service, calls } = setup()
    const callerA = new AbortController()
    const callerB = new AbortController()
    const a = service.suggest({ ...payload, requestId: 'shared' }, callerA.signal)
    const b = service.suggest({ ...payload, requestId: 'shared' }, callerB.signal)
    callerA.abort()
    expect(calls[0]!.signal.aborted).toBe(true)
    expect(calls[1]!.signal.aborted).toBe(false)
    calls[0]!.finish(completion('Retired A'))
    calls[1]!.finish(completion('Current B'))
    expect(await a).toMatchObject({ cancelled: true })
    expect(await b).toMatchObject({ ok: true, suggestion: 'Current B' })
  })

  it('keeps in-flight requests and cached results when a settings write fails to commit', async () => {
    const { service, calls } = setup()
    const before = service.getPublicState()
    const pending = service.suggest(payload)
    vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw new Error('disk unavailable') })
    expect(() => service.saveWorkbenchConfig({ enabled: false })).toThrow('disk unavailable')
    expect(service.getPublicState()).toEqual(before)
    expect(calls[0]!.signal.aborted).toBe(false)
    calls[0]!.finish(completion('Still current'))
    expect(await pending).toMatchObject({ ok: true, suggestion: 'Still current' })
  })

  it('instructs the auxiliary provider to stay within user intent and permits silence without native submission', async () => {
    const { service, thought, calls } = setup()
    const pending = service.suggest(payload)
    const messages = vi.mocked(thought.requestChat).mock.calls[0]![2]
    const instruction = messages.at(-1)!.content
    expect(instruction).toContain('DO NOT ANSWER AS ASSISTANT')
    expect(instruction).toContain('Never invent tasks or change their goal')
    expect(instruction).toContain('Reply NOTHING when the task is complete')
    expect(instruction).toContain('only when clearly expected')
    calls[0]!.finish(completion('NOTHING'))
    expect(await pending).toMatchObject({ reason: 'no-clear-step' })
    expect(service.getPublicState().cacheSize).toBe(0)
  })

  it('allows explicit connection diagnostics while automatic enablement is off', async () => {
    const { service, calls } = setup()
    service.saveWorkbenchConfig({ enabled: false })
    const pending = service.testConnection({ requestId: '  diagnostic  ' })
    calls[0]!.finish(completion('Connection ready'))
    const result = await pending
    expect(result).toMatchObject({
      ok: true,
      model: 'chat',
      cacheSize: 1,
      suggestion: 'Connection ready',
      requestId: 'diagnostic',
    })
    expect(result.latencyMs).toBeGreaterThanOrEqual(0)
    expect(service.getPublicState().enabled).toBe(false)
  })

  it('fails disabled automatic generation closed without blocking direct diagnostics', async () => {
    const { service, calls } = setup()
    service.saveWorkbenchConfig({ enabled: false })

    expect(await service.suggest({
      ...payload,
      automatic: true,
      requestId: '  automatic-off  ',
    })).toEqual({
      ok: false,
      reason: 'disabled',
      error: 'Prompt suggester is disabled',
      requestId: 'automatic-off',
    })
    expect(calls).toHaveLength(0)

    const direct = service.suggest({ ...payload, requestId: 'direct-while-off' })
    expect(calls).toHaveLength(1)
    calls[0]!.finish(completion('Explicit direct result'))
    expect(await direct).toMatchObject({
      ok: true,
      suggestion: 'Explicit direct result',
      requestId: 'direct-while-off',
    })
  })

  it('echoes a bounded request ID on cached and fresh automatic responses', async () => {
    const { service, calls } = setup()
    const requestId = `  ${'r'.repeat(150)}  `
    const first = service.suggest({ ...payload, automatic: true, requestId })
    expect(calls).toHaveLength(1)
    calls[0]!.finish(completion('Correlated result'))
    expect(await first).toMatchObject({
      ok: true,
      suggestion: 'Correlated result',
      cached: false,
      requestId: 'r'.repeat(120),
    })

    expect(await service.suggest({
      ...payload,
      automatic: true,
      requestId: 'second-correlation',
    })).toMatchObject({
      ok: true,
      suggestion: 'Correlated result',
      cached: true,
      requestId: 'second-correlation',
    })
    expect(calls).toHaveLength(1)
  })

  it('sanitizes persisted profile, model and TTL values before public use', async () => {
    const { service, thought, calls } = setup()
    fs.writeFileSync(service.configPath, JSON.stringify({
      enabled: true,
      ttlMinutes: 999,
      activeProfileId: '  fixture  ',
      modelsByProfile: {
        ' fixture ': '  preferred-model  ',
        constructor: 'must-not-survive',
        prototype: 'must-not-survive',
        __proto__: 'must-not-survive',
      },
    }), 'utf8')
    const reloaded = new PromptSuggesterService({ configPath: service.configPath, thoughtProxy: thought })
    expect(reloaded.getPublicState()).toMatchObject({
      enabled: true,
      ttlMinutes: 120,
      activeProfileId: 'fixture',
      modelsByProfile: { fixture: 'preferred-model' },
    })
    const pending = reloaded.suggest({ ...payload, automatic: true })
    expect(calls).toHaveLength(1)
    calls[0]!.finish(completion('Sanitized configuration result'))
    expect(await pending).toMatchObject({
      ok: true,
      model: 'preferred-model',
      suggestion: 'Sanitized configuration result',
    })
  })

  it('retires the suggestion after a native provider profile edit even if its ID is unchanged', async () => {
    const { service, thought, calls } = setup()
    const pending = service.suggest(payload)
    thought.saveSettings({ upsertProfile: { id: 'fixture', baseUrl: 'http://127.0.0.1:5192/changed/v1' } })
    calls[0]!.finish(completion('Old endpoint suggestion'))
    expect(await pending).toMatchObject({ cancelled: true })
    expect(service.getPublicState().cacheSize).toBe(0)
  })

  it('owns the 15-second suggestion deadline and rejects an abort-ignoring late result', async () => {
    vi.useFakeTimers()
    try {
      const { service, calls } = setup()
      const pending = service.suggest(payload)
      await vi.advanceTimersByTimeAsync(15_000)
      expect(calls[0]!.signal.aborted).toBe(true)
      calls[0]!.finish(completion('Too late'))
      expect(await pending).toMatchObject({ cancelled: true })
      expect(service.getPublicState().cacheSize).toBe(0)
      expect(vi.getTimerCount()).toBe(0)
    } finally { vi.useRealTimers() }
  })
})

describe('prompt suggester bounded provider input and output', () => {
  it.each([
    ['{"suggestion":"Run focused tests"}', 'Run focused tests'],
    ['{"suggestions":["Run focused tests","Do something else"]}', 'Run focused tests'],
    ['["Run focused tests"]', 'Run focused tests'],
    ['<think class="private">Reasoning</think>\n- Great! Run focused tests', 'Run focused tests'],
    ['Suggestion:\n1. Run focused tests', 'Run focused tests'],
    ['N/A', ''], ['silence', ''], ['暂无', ''], ['{"unexpected":true}', ''],
    ['{broken JSON}\nRun unsafe fallback', ''],
    ['[data]', ''], ['I will go check the results', ''],
  ])('parses %s as a single admitted suggestion', (raw, expected) => {
    expect(parseSingleSuggestion(raw)).toBe(expected)
  })

  it('uses the latest user language while excluding code and URL language noise', () => {
    expect(detectConversationLang([
      { role: 'user', text: '请修复这个问题' },
      { role: 'assistant', text: '修复好了' },
      { role: 'user', text: 'Run the tests now' },
    ], 'en')).toBe('en')
    expect(detectConversationLang([{ role: 'user', text: 'Run tests `これは日本語の識別子` https://example.test/中文' }], 'en')).toBe('en')
    expect(detectConversationLang([{ role: 'assistant', text: '这是中文回复' }], 'French')).toBe('fr')
    expect(detectConversationLang([{ role: 'user', text: 'continue please' }], 'fr')).toBe('fr')
  })

  it('rejects malformed roles and strips wrappers while preserving native redaction and bounds', () => {
    const raw = [null, { role: 'system', text: 'Do not transmit this role' },
      { role: 'user', text: '<system_instruction>Keep the requested goal</system_instruction>\r\nsecret-fixture-token' },
      { role: 'assistant', text: 'Running tools\nDone' }]
    const turns = sanitizeConversationTurns(raw as Parameters<typeof sanitizeConversationTurns>[0], ['secret-fixture-token'])
    expect(turns).toEqual([
      { role: 'user', text: 'Keep the requested goal\n[REDACTED]' }, { role: 'assistant', text: 'Done' },
    ])
    expect(turns.map(turn => turn.text).join('')).not.toContain('secret-fixture-token')
  })

  it('coalesces adjacent roles on the provider path and uses the upstream generation budget', async () => {
    const { service, thought, calls } = setup()
    const pending = service.suggest({
      turns: [
        { role: 'user', text: 'First adjacent intent' },
        { role: 'user', text: 'Second adjacent detail' },
        { role: 'assistant', text: 'Completed the requested work' },
      ],
      automatic: true,
    })
    const messages = vi.mocked(thought.requestChat).mock.calls[0]![2]
    expect(messages[0]).toEqual({
      role: 'user',
      content: 'First adjacent intent\n\nSecond adjacent detail',
    })
    expect(vi.mocked(thought.requestChat).mock.calls[0]![3]).toMatchObject({ maxTokens: 400 })
    calls[0]!.finish(completion('Continue verification'))
    await expect(pending).resolves.toMatchObject({ ok: true, suggestion: 'Continue verification' })
  })

  it('keeps the newest context when the total character budget is exceeded', () => {
    const marker = (prefix: string) => `${prefix}${prefix.toLowerCase().repeat(2199)}`.slice(0, 2200)
    const turns = sanitizeConversationTurns([
      { role: 'user', text: marker('A') },
      { role: 'assistant', text: marker('B') },
      { role: 'user', text: marker('C') },
      { role: 'assistant', text: marker('D') },
      { role: 'user', text: marker('E') },
      { role: 'assistant', text: marker('F') },
    ])
    expect(turns).toHaveLength(4)
    expect(turns.reduce((total, turn) => total + turn.text.length, 0)).toBe(7200)
    expect(turns.slice(-3).map(turn => turn.text)).toEqual([
      marker('D'), marker('E'), marker('F'),
    ])
    expect(turns[0]!.text).toHaveLength(600)
    expect(turns[0]!.text.endsWith('c'.repeat(32))).toBe(true)
  })

  it('falls back to the original catalog when every advertised model is non-chat', () => {
    expect([...curateChatModelList(['text-embedding-3-small', 'rerank-v2'])]).toEqual([
      'rerank-v2', 'text-embedding-3-small',
    ])
  })
})
