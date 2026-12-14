import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PromptSuggesterService } from '../src/theme/host/suggester-service.ts'
import { ThoughtProxyService } from '../src/theme/host/thought-proxy.ts'
import { WallpaperService } from '../src/theme/host/wallpaper-service.ts'

const directories: string[] = []

function fixtureDirectory() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-beta-persistence-'))
  directories.push(directory)
  return directory
}

afterEach(() => {
  vi.restoreAllMocks()
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

describe('Beta configuration commit points', () => {
  it('expires Host suggestions under the saved TTL and isolates edits to the same provider identity', async () => {
    const directory = fixtureDirectory()
    const start = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start)
    let completions = 0
    const thoughtProxy = new ThoughtProxyService({
      configPath: path.join(directory, 'thought.json'),
      allowPrivateIp: true,
      fetchImpl: async () => new Response(JSON.stringify({
        choices: [{ message: { content: 'Check the fixture result ' + (++completions) } }],
      })),
    })
    const profile = { id: 'local', name: 'Fixture', model: 'deepseek-chat', baseUrl: 'http://127.0.0.1:5192/v1', apiKey: '' }
    thoughtProxy.saveSettings({ upsertProfile: profile })
    const service = new PromptSuggesterService({ configPath: path.join(directory, 'suggester.json'), thoughtProxy })
    service.saveWorkbenchConfig({ enabled: true, ttlMinutes: 1, activeProfileId: 'local' })
    const payload = { turns: [{ role: 'user', text: 'Run the local fixture.' }] }
    expect(await service.handleAction('suggest', payload)).toMatchObject({ ok: true, suggestion: 'Check the fixture result 1', cached: false })
    clock.mockReturnValue(start + 59_999)
    expect(await service.handleAction('suggest', payload)).toMatchObject({ ok: true, suggestion: 'Check the fixture result 1', cached: true })
    clock.mockReturnValue(start + 60_000)
    expect(await service.handleAction('suggest', payload)).toMatchObject({ ok: true, suggestion: 'Check the fixture result 2', cached: false })
    thoughtProxy.saveSettings({ upsertProfile: { ...profile, baseUrl: 'http://127.0.0.1:5192/alternate/v1' } })
    expect(await service.handleAction('suggest', payload)).toMatchObject({ ok: true, suggestion: 'Check the fixture result 3', cached: false })
    expect(completions).toBe(3)
  })

  it.each([
    { enabled: false },
    { ttlMinutes: 30 },
    { activeProfileId: 'second' },
    { profileId: 'second', model: 'new-model' },
    { profileId: 'first', model: '' },
  ])('retains suggestion memory and disk on failed save, then allows retry (%j)', async (patch) => {
    const directory = fixtureDirectory()
    const configPath = path.join(directory, 'suggester.json')
    const thoughtProxy = new ThoughtProxyService({ configPath: path.join(directory, 'thought.json') })
    for (const id of ['first', 'second']) {
      expect(thoughtProxy.saveSettings({ upsertProfile: { id, baseUrl: `http://127.0.0.1:5192/${id}`, model: 'chat' } })).toMatchObject({ ok: true })
    }
    const service = new PromptSuggesterService({ configPath, thoughtProxy })
    service.saveWorkbenchConfig({ enabled: true, ttlMinutes: 15, activeProfileId: 'first', profileId: 'first', model: 'old-model' })
    const before = service.getPublicState()
    const persisted = fs.readFileSync(configPath, 'utf8')
    const originalRename = fs.renameSync
    const rename = vi.spyOn(fs, 'renameSync').mockImplementation((source, target) => {
      expect(service.getPublicState()).toEqual(before)
      expect(fs.readFileSync(configPath, 'utf8')).toBe(persisted)
      if (path.resolve(String(target)) === configPath) throw new Error('simulated disk commit failure')
      originalRename(source, target)
    })
    await expect(service.handleAction('save-config', patch)).rejects.toThrow('simulated disk commit failure')
    expect(service.getPublicState()).toEqual(before)
    expect(fs.readFileSync(configPath, 'utf8')).toBe(persisted)
    expect(new PromptSuggesterService({ configPath, thoughtProxy }).getPublicState()).toEqual(before)
    expect(fs.readdirSync(directory).filter(name => name.endsWith('.tmp'))).toEqual([])
    rename.mockRestore()

    const result = await service.handleAction('save-config', patch)
    expect(result.ok).toBe(true)
    expect(result).not.toEqual(before)
    expect(new PromptSuggesterService({ configPath, thoughtProxy }).getPublicState()).toEqual(result)
  })

  it.each(['set-config', 'clear-media', 'pick-media'])('retains wallpaper memory and disk on failed %s, then allows retry', async (action) => {
    const directory = fixtureDirectory()
    const configPath = path.join(directory, 'wallpaper.json')
    const mediaPath = path.join(directory, 'first.png')
    const nextMediaPath = path.join(directory, 'second.png')
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVIUAAAAASUVORK5CYII=', 'base64')
    fs.writeFileSync(mediaPath, png)
    fs.writeFileSync(nextMediaPath, png)
    const service = new WallpaperService({ configPath, pickMediaImpl: async () => nextMediaPath })
    expect(service.setConfig({ enabled: true, mediaPath })).toMatchObject({ ok: true, enabled: true })
    const before = service.getConfig()
    const persisted = fs.readFileSync(configPath, 'utf8')
    const originalRename = fs.renameSync
    const rename = vi.spyOn(fs, 'renameSync').mockImplementation((source, target) => {
      expect(service.getConfig()).toEqual(before)
      expect(fs.readFileSync(configPath, 'utf8')).toBe(persisted)
      if (path.resolve(String(target)) === configPath) throw new Error('simulated disk commit failure')
      originalRename(source, target)
    })
    const patch = { enabled: false, opacity: 0.7, blurPx: 12, mediaPath: nextMediaPath }
    await expect(service.handleAction(action, patch)).rejects.toThrow('simulated disk commit failure')
    expect(service.getConfig()).toEqual(before)
    expect(fs.readFileSync(configPath, 'utf8')).toBe(persisted)
    expect(new WallpaperService({ configPath }).getConfig()).toEqual(before)
    expect(fs.readdirSync(directory).filter(name => name.endsWith('.tmp'))).toEqual([])
    rename.mockRestore()

    const result = await service.handleAction(action, patch)
    expect(result.ok).toBe(true)
    expect(result).not.toEqual(before)
    expect(new WallpaperService({ configPath }).getConfig()).toEqual(result)
  })

  it('does not publish suggestion configuration until the successful atomic rename returns', () => {
    const directory = fixtureDirectory()
    const configPath = path.join(directory, 'suggester.json')
    const thoughtProxy = new ThoughtProxyService({ configPath: path.join(directory, 'thought.json') })
    const service = new PromptSuggesterService({ configPath, thoughtProxy })
    service.saveWorkbenchConfig({ enabled: false })
    const before = service.getPublicState()
    const originalRename = fs.renameSync
    vi.spyOn(fs, 'renameSync').mockImplementation((source, target) => {
      expect(service.getPublicState()).toEqual(before)
      originalRename(source, target)
      expect(service.getPublicState()).toEqual(before)
    })
    expect(service.saveWorkbenchConfig({ enabled: true })).toMatchObject({ enabled: true })
    expect(JSON.parse(fs.readFileSync(configPath, 'utf8'))).toMatchObject({ enabled: true })
  })
})
