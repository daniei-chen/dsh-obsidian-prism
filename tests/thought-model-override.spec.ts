import { randomUUID } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ThoughtProxyService, type FetchLike } from '../src/theme/host/thought-proxy.ts'

const files: string[] = []
afterEach(() => { for (const file of files.splice(0)) rmSync(file, { force: true }) })

const profile = { name: 'Shared', baseUrl: 'https://provider.example.test/v1', apiKey: 'fixture-credential', model: 'default' }
const input = { mode: 'ai', text: 'Inspect the change.' }
const reply = (text: string) => Response.json({ choices: [{ message: { content: text } }] })

function fixture() {
  const configPath = join(tmpdir(), `thought-override-${randomUUID()}.json`)
  files.push(configPath)
  const fetchImpl = vi.fn<FetchLike>(async (url, init) => url.endsWith('/models')
    ? Response.json({ data: [{ id: 'translate-a' }] }) : reply(JSON.parse(String(init?.body)).model))
  const reload = () => new ThoughtProxyService({ configPath, fetchImpl, dnsLookup: async () => ['8.8.8.8'] })
  const service = reload()
  for (const id of ['a', 'b']) expect(service.saveSettings({ upsertProfile: { ...profile, id, name: id } }).ok).toBe(true)
  const bind = (translationProfileId: string, translationModel: string) => service.saveSettings({ translationProfileId, translationModel })
  return { service, bind, reload, configPath, fetchImpl }
}

describe('translation-only model selection', () => {
  it('persists only the requested binding, preserving the active profile, shared model and revision checks', async () => {
    const { service, reload, bind, fetchImpl } = fixture()
    const before = structuredClone(service.getInternalProfiles())
    const { revision } = await service.handleAction('get-config')
    const saved = await service.handleAction('save-config', {
      expectedRevision: revision, translationProfileId: 'a', translationModel: ' translate-a ',
    })
    expect(saved).toMatchObject({ ok: true, activeProfileId: 'b', translationModels: { a: 'translate-a' } })
    expect(saved.revision).not.toBe(revision)
    expect(service.saveSettings({ expectedRevision: revision, translationProfileId: 'a', translationModel: '' }))
      .toMatchObject({ ok: false, code: 'settings-conflict' })
    bind('b', 'translate-b')
    expect(service.getInternalProfiles()).toEqual(before)
    const restored = reload()
    expect(restored.getPublicState().translationModels).toEqual({ a: 'translate-a', b: 'translate-b' })
    expect(restored.resolveProfile()).toMatchObject({ id: 'b', model: 'default' })
    expect(restored.resolveProfile('a')?.model).toBe('default')
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(bind('a', '').translationModels).toEqual({ b: 'translate-b' })
    expect(reload().getPublicState().translationModels).toEqual({ b: 'translate-b' })
  })

  it('uses the explicit, translation or shared model in order for requests and diagnostics', async () => {
    const { service, bind, fetchImpl } = fixture()
    bind('b', 'translate-b')
    expect(await service.translate(input)).toMatchObject({ engine: 'ai', translatedText: 'translate-b' })
    expect(await service.translate({ ...input, model: 'explicit' })).toMatchObject({ translatedText: 'explicit' })
    expect(await service.testConnection()).toMatchObject({ translatedText: 'translate-b' })
    expect(await service.testConnection({ model: 'explicit' })).toMatchObject({ translatedText: 'explicit' })
    expect(await service.diagnose({ mode: 'ai' })).toMatchObject({ ok: true, ai: { model: 'translate-b' } })
    expect(await service.diagnose({ mode: 'ai', model: 'explicit' })).toMatchObject({ ai: { model: 'explicit' } })
    expect(await service.translate({ ...input, profileId: 'a' })).toMatchObject({ translatedText: 'default' })
    bind('b', '')
    expect(await service.translate(input)).toMatchObject({ translatedText: 'default' })
    expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === 'POST').map(([, init]) => JSON.parse(String(init?.body)).model))
      .toEqual(['translate-b', 'explicit', 'translate-b', 'explicit', 'default', 'default'])
  })

  it('allows a translation-only model on a profile with no shared model', async () => {
    const { service, bind } = fixture()
    service.saveSettings({ upsertProfile: { id: 'a', model: '' } })
    expect(await service.diagnose({ mode: 'ai' })).toMatchObject({ ok: false, ai: { reason: 'missing-model' } })
    bind('a', 'translate-a')
    expect(await service.diagnose({ mode: 'ai' })).toMatchObject({ ok: true, ai: { model: 'translate-a' } })
    expect(await service.testConnection()).toMatchObject({ translatedText: 'translate-a' })
    expect(service.resolveProfile()?.model).toBe('')
  })

  it('rejects unavailable targets, incomplete pairs and malformed values without writing or probing', async () => {
    const { service, bind, configPath, fetchImpl } = fixture()
    bind('a', 'translate-a')
    const disabled = service.saveSettings({ disableProfileId: 'a' })
    const before = readFileSync(configPath, 'utf8')
    for (const id of ['a', '', 'missing', '__proto__', 'constructor', 'prototype']) {
      expect(bind(id, 'other')).toMatchObject({ ok: false, reason: 'profile-unavailable' })
    }
    for (const value of [undefined, null, 42, 'invalid\nname', 'x'.repeat(141)]) {
      expect(service.saveSettings({ translationProfileId: 'b', translationModel: value }).ok).toBe(false)
    }
    expect(service.saveSettings({ translationModel: 'orphan' }).ok).toBe(false)
    expect(service.saveSettings({ translationProfileId: 'b' }).ok).toBe(false)
    expect(readFileSync(configPath, 'utf8')).toBe(before)
    expect(await service.translate({ ...input, profileId: 'a' })).toMatchObject({ ok: false, reason: 'profile-unavailable' })
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(service.saveSettings({ undoProfileToken: disabled.undoToken }).translationModels).toEqual({ a: 'translate-a' })
  })

  it('deletes and restores one binding without rolling back another or rebinding a reused ID', () => {
    const { service, bind, reload } = fixture()
    bind('a', 'translate-a')
    bind('b', 'translate-b')
    const removed = service.saveSettings({ deleteProfileId: 'b' })
    expect(removed.translationModels).toEqual({ a: 'translate-a' })
    expect(reload().getPublicState().translationModels).toEqual({ a: 'translate-a' })
    bind('a', 'new-a')
    expect(service.saveSettings({ undoProfileToken: removed.undoToken })).toMatchObject({ ok: false, code: 'undo-conflict', translationModels: { a: 'new-a' } })
    bind('a', 'translate-a')
    expect(service.saveSettings({ undoProfileToken: removed.undoToken }).translationModels).toEqual({ a: 'translate-a', b: 'translate-b' })
    bind('a', 'new-a')
    const again = service.saveSettings({ deleteProfileId: 'b' })
    service.saveSettings({ upsertProfile: { ...profile, id: 'b', name: 'Replacement' } })
    expect(service.saveSettings({ undoProfileToken: again.undoToken })).toMatchObject({ ok: false, code: 'undo-conflict' })
    expect(reload().getPublicState().translationModels).toEqual({ a: 'new-a' })
  })

  it('never transfers a binding by name, position or supplied ID on catalog import', async () => {
    const { service, bind, reload } = fixture()
    bind('b', 'translate-b')
    const imported = await service.handleAction('import-config', {
      profiles: [{ id: 'b', name: 'b', baseUrl: 'http://localhost:11434/v1', model: 'fresh' }],
      activeProfileIndex: 0, translationModels: { b: 'foreign' },
    })
    expect(imported.ok).toBe(true)
    expect(imported.activeProfileId).not.toBe('b')
    expect(imported.translationModels).toEqual({ b: 'translate-b' })
    expect(await reload().translate(input)).toMatchObject({ translatedText: 'fresh' })
  })

  it('filters orphaned and invalid bindings on load and returns detached snapshots', () => {
    const { configPath, reload } = fixture()
    const saved = JSON.parse(readFileSync(configPath, 'utf8'))
    saved.translationModels = { a: 'kept', b: 1, orphan: 'old', ['__proto__']: 'ignored' }
    writeFileSync(configPath, JSON.stringify(saved))
    const service = reload()
    const models = service.getPublicState().translationModels as Record<string, string>
    expect(models).toEqual({ a: 'kept' })
    models.a = 'changed'
    expect(service.getPublicState().translationModels).toEqual({ a: 'kept' })
  })

  it('separates identical providers and rejects a late translation after its binding changes', async () => {
    const { service, bind, fetchImpl } = fixture()
    await service.translate({ ...input, profileId: 'a' })
    await service.translate({ ...input, profileId: 'b' })
    expect(await service.translate({ ...input, profileId: 'b' })).toMatchObject({ cached: true })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    const sent = Promise.withResolvers<void>()
    const held = Promise.withResolvers<Response>()
    fetchImpl.mockImplementationOnce(() => { sent.resolve(); return held.promise })
    const pending = service.translate({ ...input, noCache: true })
    await sent.promise
    bind('b', 'new-model')
    held.resolve(reply('stale'))
    expect(await pending).toMatchObject({ ok: false, cancelled: true })
    expect(await service.translate(input)).toMatchObject({ translatedText: 'new-model' })
  })
})
