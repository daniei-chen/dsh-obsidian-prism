import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ThoughtProxyService } from '../src/theme/host/thought-proxy.ts'
import { buildSanitizedConfigExport, DEFAULT_PRISM_SETTINGS, validateImportedConfigJson } from '../src/theme/shared/schema.ts'

const directories: string[] = []

function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-profile-import-'))
  directories.push(directory)
  const configPath = path.join(directory, 'thought.json')
  const fetchImpl = vi.fn(async () => new Response('{}'))
  return { directory, configPath, fetchImpl, service: new ThoughtProxyService({ configPath, fetchImpl }) }
}

afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

describe('portable translation profile backups', () => {
  it('round-trips the active profile name and position, including duplicate display names', () => {
    const thought = {
      profiles: [
        { name: 'Work', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
        { name: 'Work', baseUrl: 'https://api.openai.com/v1', model: 'gpt-5' },
      ],
      activeProfile: 'Work',
      activeProfileIndex: 1,
    }
    const exported = buildSanitizedConfigExport(DEFAULT_PRISM_SETTINGS, { thought })
    const imported = validateImportedConfigJson(JSON.stringify(exported))
    expect(imported).toMatchObject({ ok: true, thought })
    const filtered = validateImportedConfigJson(JSON.stringify({ thought: {
      ...thought, profiles: [{ baseUrl: 'ftp://invalid' }, ...thought.profiles], activeProfileIndex: 1,
    } }))
    expect(filtered.ok && filtered.thought?.activeProfileIndex).toBeUndefined()
  })

  it('restores keyless backup metadata and active selection durably without making network requests', async () => {
    const { service, configPath, fetchImpl } = fixture()
    const profiles = [
      { name: 'Work', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
      { name: 'Work', baseUrl: 'https://api.openai.com/v1', model: 'gpt-5', apiKey: 'must-not-be-imported' },
    ]
    const result = await service.handleAction('import-config', { profiles, activeProfile: 'Work', activeProfileIndex: 1 })
    expect(result).toMatchObject({ ok: true, importedProfilesNeedingKeys: 2 })
    expect(service.resolveProfile()?.model).toBe('gpt-5')
    expect(service.getInternalProfiles().every(p => p.apiKey === '')).toBe(true)
    expect(JSON.stringify(result)).not.toContain('must-not-be-imported')
    const reloaded = new ThoughtProxyService({ configPath, fetchImpl })
    expect(reloaded.getPublicState()).toEqual(service.getPublicState())
    expect(await reloaded.fetchModels({})).toMatchObject({ ok: false })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('preserves an exact existing endpoint credential and does not duplicate repeated imports', async () => {
    const { service } = fixture()
    const profile = { name: 'Cloud', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' }
    service.saveSettings({ upsertProfile: { ...profile, id: 'original', apiKey: 'local-secret-value' } })
    const payload = { profiles: [profile], activeProfile: 'Cloud' }
    expect(await service.handleAction('import-config', payload)).toMatchObject({ ok: true, importedProfilesNeedingKeys: 0 })
    await service.handleAction('import-config', payload)
    expect(service.getInternalProfiles()).toHaveLength(1)
    expect(service.resolveProfile()).toMatchObject({ id: 'original', apiKey: 'local-secret-value' })
    const changedEndpoint = { profiles: [{ ...profile, baseUrl: 'https://another.example/v1' }], activeProfile: 'Cloud' }
    await service.handleAction('import-config', changedEndpoint)
    expect(service.resolveProfile()?.apiKey).toBe('')
    expect(service.getInternalProfiles()[0]?.apiKey).toBe('local-secret-value')
  })

  it('keeps localhost profiles usable without keys and supports old name-based backups', async () => {
    const { service } = fixture()
    const result = await service.handleAction('import-config', {
      profiles: [{ name: 'Local', baseUrl: 'http://localhost:11434/v1', model: 'qwen3' }],
      activeProfile: 'Local',
    })
    expect(result).toMatchObject({ ok: true, importedProfilesNeedingKeys: 0 })
    expect(service.resolveProfile()?.name).toBe('Local')
  })

  it.each([
    { profiles: [{ baseUrl: 'https://api.deepseek.com/v1' }, { baseUrl: 'ftp://invalid' }] },
    { profiles: [{ baseUrl: 'https://api.deepseek.com:22/v1' }] },
    { profiles: [{ name: 'Cloud', baseUrl: 'https://api.deepseek.com/v1' }], activeProfile: 'Missing' },
    { profiles: [{ name: 'Cloud', baseUrl: 'https://api.deepseek.com/v1' }], activeProfileIndex: 2 },
    { profiles: Array.from({ length: 17 }, () => ({ baseUrl: 'https://api.deepseek.com/v1' })) },
  ])('rejects invalid batches without publishing or persisting partial profiles (%j)', async (payload) => {
    const { service, configPath } = fixture()
    const before = service.getPublicState()
    expect(await service.handleAction('import-config', payload)).toMatchObject({ ok: false })
    expect(service.getPublicState()).toEqual(before)
    expect(fs.existsSync(configPath)).toBe(false)
  })

  it('rejects capacity overflow without changing the active profile or persisted state', async () => {
    const { service, configPath } = fixture()
    for (let index = 0; index < 15; index++) {
      service.saveSettings({ upsertProfile: { id: String(index), name: String(index), baseUrl: 'http://localhost:11434/v1', model: 'qwen3' } })
    }
    const before = service.getPublicState()
    const persisted = fs.readFileSync(configPath, 'utf8')
    expect(await service.handleAction('import-config', { profiles: [
      { name: 'New A', baseUrl: 'https://api.deepseek.com/v1' },
      { name: 'New B', baseUrl: 'https://api.deepseek.com/v1' },
    ] })).toMatchObject({ ok: false })
    expect(service.getPublicState()).toEqual(before)
    expect(fs.readFileSync(configPath, 'utf8')).toBe(persisted)
    expect(service.saveSettings({ activeProfileId: 'missing' })).toMatchObject({ ok: false })
    expect(service.getPublicState()).toEqual(before)
  })

  it('does not publish rejected normal edits or a write that fails on disk', async () => {
    const { service, configPath } = fixture()
    const before = service.getPublicState()
    expect(service.saveSettings({ stylePreset: 'custom', upsertProfile: { baseUrl: 'ftp://invalid' } })).toMatchObject({ ok: false })
    expect(service.getPublicState()).toEqual(before)
    fs.mkdirSync(configPath)
    const profile = { name: 'Local', baseUrl: 'http://localhost:11434/v1', model: 'qwen3' }
    await expect(service.handleAction('import-config', { profiles: [profile] })).rejects.toThrow()
    expect(() => service.saveSettings({ upsertProfile: profile })).toThrow()
    expect(service.getPublicState()).toEqual(before)
  })

  it('clears cloud credentials explicitly while retaining profile metadata and refusing keyless requests', async () => {
    const { service, fetchImpl } = fixture()
    service.saveSettings({ upsertProfile: { id: 'cloud', name: 'My cloud', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', apiKey: 'local-secret' } })
    expect(service.saveSettings({ upsertProfile: { id: 'cloud', clearApiKey: true } })).toMatchObject({ ok: true })
    expect(service.resolveProfile()).toMatchObject({ id: 'cloud', name: 'My cloud', model: 'deepseek-chat', apiKey: '' })
    expect(await service.fetchModels({})).toMatchObject({ ok: false })
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
describe('portable thought policy backups', () => {
  it('round-trips global stylePreset and customPrompt without promoting profile fields or leaking secrets', async () => {
    const prompt = `Use concise notes. Bearer ${'abcdefghijklmnop'}.`
    const exported = buildSanitizedConfigExport(DEFAULT_PRISM_SETTINGS, {
      thought: {
        stylePreset: 'custom',
        customPrompt: prompt,
        profiles: [{
          name: 'Work',
          baseUrl: 'https://user:secret-pass@api.example.test/v1',
          model: 'deepseek-chat',
          protocol: 'anthropic',
          stylePreset: 'concise',
          customPrompt: 'profile-only prompt must not be exported',
        }],
        activeProfile: 'Work',
        activeProfileIndex: 0,
      },
    })
    expect(exported.thought).toMatchObject({
      stylePreset: 'custom',
      customPrompt: 'Use concise notes. Bearer [REDACTED]',
      activeProfile: 'Work',
      activeProfileIndex: 0,
    })
    expect(exported.thought?.profiles?.[0]).toEqual({
      name: 'Work',
      baseUrl: 'https://***@api.example.test/v1',
      model: 'deepseek-chat',
      protocol: 'anthropic',
    })
    expect(JSON.stringify(exported.thought)).not.toContain('secret-pass')
    expect(JSON.stringify(exported.thought)).not.toContain('profile-only prompt')

    const imported = validateImportedConfigJson(JSON.stringify(exported))
    expect(imported).toMatchObject({
      ok: true,
      thought: {
        stylePreset: 'custom',
        customPrompt: 'Use concise notes. Bearer [REDACTED]',
        activeProfile: 'Work',
        activeProfileIndex: 0,
      },
    })
    if (imported.ok) expect(imported.thought?.profiles?.[0]).not.toHaveProperty('customPrompt')

    const profileOnlyFields = validateImportedConfigJson(JSON.stringify({
      thought: {
        profiles: [{
          name: 'Cloud',
          baseUrl: 'https://api.example.test/v1',
          model: 'model',
          stylePreset: 'concise',
          customPrompt: 'must stay at profile scope and be discarded',
        }],
      },
    }))
    expect(profileOnlyFields).toMatchObject({ ok: true, thought: { profiles: [{ name: 'Cloud' }] } })
    if (profileOnlyFields.ok) {
      expect(profileOnlyFields.thought?.stylePreset).toBeUndefined()
      expect(profileOnlyFields.thought?.customPrompt).toBeUndefined()
      expect(profileOnlyFields.thought?.profiles?.[0]).not.toHaveProperty('customPrompt')
    }
  })

  it('imports global-only thought policy with legacy tech normalization and bounded prompt text', () => {
    const longPrompt = `Bearer ${'secret-token-value'} ${'x'.repeat(5000)}`
    const exported = buildSanitizedConfigExport(DEFAULT_PRISM_SETTINGS, {
      thought: { stylePreset: 'tech' as never, customPrompt: longPrompt, profiles: [] },
    })
    expect(exported.thought?.stylePreset).toBe('technical')
    expect(exported.thought?.customPrompt?.length).toBe(4000)
    expect(exported.thought?.customPrompt).not.toContain('secret-token-value')

    const imported = validateImportedConfigJson(JSON.stringify({
      thought: { stylePreset: 'tech', customPrompt: longPrompt },
    }))
    expect(imported).toMatchObject({ ok: true, thought: { stylePreset: 'technical' } })
    if (imported.ok) {
      expect(imported.thought?.customPrompt?.length).toBe(4000)
      expect(imported.thought?.customPrompt).not.toContain('secret-token-value')
    }

    expect(validateImportedConfigJson(JSON.stringify({
      thought: { stylePreset: 'invalid', customPrompt: 42 },
    }))).toEqual({ ok: false, error: 'no-valid-keys' })
  })

  it('bounds overlong policy and profile fields and ignores malformed thought metadata', async () => {
    const { service } = fixture()
    service.saveSettings({ stylePreset: 'concise', customPrompt: 'existing prompt' })
    const result = await service.handleAction('import-config', {
      stylePreset: 'bogus',
      customPrompt: `prefix ${'p'.repeat(5000)}`,
      profiles: [{
        name: `Name-${'n'.repeat(200)}`,
        baseUrl: `https://api.example.test/v1/${'a'.repeat(600)}`,
        model: `model-${'m'.repeat(200)}`,
        protocol: 'gemini',
      }],
    })
    expect(result).toMatchObject({ ok: true, stylePreset: 'concise' })
    expect((result.customPrompt as string).length).toBe(4000)
    const [profile] = service.getInternalProfiles()
    expect(profile?.name.length).toBe(120)
    expect(profile?.model.length).toBe(120)
    expect(profile?.baseUrl.length).toBeLessThanOrEqual(500)
    expect(profile?.protocol).toBe('gemini')
    expect(profile?.apiKey).toBe('')
  })

  it('imports a full global configuration with thought policy alongside sanitized profiles', async () => {
    const { service } = fixture()
    service.saveSettings({ stylePreset: 'technical', customPrompt: 'old policy' })
    const document = buildSanitizedConfigExport(
      { ...DEFAULT_PRISM_SETTINGS, palette: 'warm' },
      {
        thought: {
          stylePreset: 'custom',
          customPrompt: 'Keep the reply concise.',
          profiles: [{ name: 'Local', baseUrl: 'http://192.168.1.8:11434/v1', model: 'qwen3' }],
          activeProfile: 'Local',
          activeProfileIndex: 0,
        },
      },
    )
    const imported = validateImportedConfigJson(JSON.stringify(document))
    expect(imported).toMatchObject({
      ok: true,
      settings: { palette: 'warm' },
      thought: {
        stylePreset: 'custom',
        customPrompt: 'Keep the reply concise.',
        profiles: [{ name: 'Local', baseUrl: 'http://192.168.1.8:11434/v1', model: 'qwen3' }],
        activeProfile: 'Local',
        activeProfileIndex: 0,
      },
    })
    if (imported.ok && imported.thought) {
      // The client applies settings through its native store and forwards the
      // sanitized thought block to the host in one batch.
      expect(imported.thought.profiles?.[0]).not.toHaveProperty('apiKey')
      expect(await service.handleAction('import-config', imported.thought)).toMatchObject({
        ok: true,
        stylePreset: 'custom',
        customPrompt: 'Keep the reply concise.',
        importedProfilesNeedingKeys: 0,
      })
      expect(service.getInternalProfiles()[0]).toMatchObject({
        name: 'Local',
        baseUrl: 'http://192.168.1.8:11434/v1',
        model: 'qwen3',
        apiKey: '',
      })
    }
  })

  it('restores thought-only policy without changing profiles or stored credentials', async () => {
    const { service } = fixture()
    service.saveSettings({
      stylePreset: 'technical',
      customPrompt: 'old prompt',
      upsertProfile: {
        id: 'local', name: 'Local', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen3', apiKey: 'stored-local-secret',
      },
    })
    const before = service.getInternalProfiles()
    const exported = buildSanitizedConfigExport(DEFAULT_PRISM_SETTINGS, {
      thought: {
        stylePreset: 'custom',
        customPrompt: `new ${'p'.repeat(4100)}`,
        profiles: [],
      },
    })
    const validated = validateImportedConfigJson(JSON.stringify(exported))
    expect(validated).toMatchObject({ ok: true, thought: { stylePreset: 'custom' } })
    if (!validated.ok || validated.thought === undefined) throw new Error('thought-only backup did not validate')
    const result = await service.handleAction('import-config', {
      ...validated.thought,
      profiles: [],
    })
    expect(result).toMatchObject({ ok: true, stylePreset: 'custom' })
    expect(typeof result.customPrompt).toBe('string')
    expect((result.customPrompt as string).length).toBe(4000)
    expect(service.getInternalProfiles()).toEqual(before)
    expect(service.getInternalProfiles()[0]?.apiKey).toBe('stored-local-secret')
    expect(JSON.stringify(result)).not.toContain('stored-local-secret')

    expect(await service.handleAction('import-config', {
      stylePreset: 'concise',
      customPrompt: 'short prompt',
    })).toMatchObject({ ok: true, stylePreset: 'concise', customPrompt: 'short prompt' })
    expect(service.getInternalProfiles()).toEqual(before)
  })

  it('keeps the current global policy when an older profile-only backup omits style fields', async () => {
    const { service } = fixture()
    service.saveSettings({ stylePreset: 'custom', customPrompt: 'keep this policy' })
    const result = await service.handleAction('import-config', {
      profiles: [{
        name: 'Cloud',
        baseUrl: 'https://api.example.test/v1',
        model: 'model',
        stylePreset: 'concise',
        customPrompt: 'legacy profile prompt must not become global policy',
      }],
      activeProfile: 'Cloud',
    })
    expect(result).toMatchObject({
      ok: true,
      stylePreset: 'custom',
      customPrompt: 'keep this policy',
      importedProfilesNeedingKeys: 1,
    })
    expect(service.getInternalProfiles().map(profile => profile.name)).toEqual(['Cloud'])
  })
})
