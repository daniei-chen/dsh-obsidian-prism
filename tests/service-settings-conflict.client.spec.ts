/** Service-owned settings reject stale form submissions before touching durable state. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ThoughtProxyService } from '../src/theme/host/thought-proxy.ts'
import { PromptSuggesterService } from '../src/theme/host/suggester-service.ts'
import { WallpaperService } from '../src/theme/host/wallpaper-service.ts'

const directories: string[] = []
function services() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-service-conflict-'))
  directories.push(directory)
  const thought = new ThoughtProxyService({ configPath: path.join(directory, 'thought.json') })
  const suggester = new PromptSuggesterService({ configPath: path.join(directory, 'suggester.json'), thoughtProxy: thought })
  const pickMedia = vi.fn(async () => null)
  const wallpaper = new WallpaperService({ configPath: path.join(directory, 'wallpaper.json'), pickMediaImpl: pickMedia })
  return { thought, suggester, wallpaper, directory, pickMedia }
}

afterEach(() => {
  vi.restoreAllMocks()
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

describe('service settings revision preconditions', () => {
  it('publishes only the last committed UUID receipt and clears attribution on an unconditional owner save', () => {
    const { thought, suggester, wallpaper } = services()
    const mutationId = '50a41b0a-e465-470b-88de-d29a5fa81cdc'
    const cases = [
      { read: () => thought.getPublicState(), save: (patch: Record<string, unknown>) => thought.saveSettings({ ...patch, stylePreset: 'concise' }) },
      { read: () => suggester.getPublicState(),
        save: (patch: Record<string, unknown>) => suggester.saveWorkbenchConfig({ ...patch, ttlMinutes: 30 }) },
      { read: () => wallpaper.getConfig(), save: (patch: Record<string, unknown>) => wallpaper.setConfig({ ...patch, opacity: 0.6 }) },
    ]
    for (const service of cases) {
      const saved = service.save({ mutationId, expectedRevision: service.read().revision })
      expect(saved).toMatchObject({ ok: true, lastMutationId: mutationId })
      const conflict = service.save({ mutationId: 'arbitrary-private-text', expectedRevision: 'stale' })
      expect(conflict).toMatchObject({ ok: false, lastMutationId: mutationId })
      expect(JSON.stringify(conflict)).not.toContain('arbitrary-private-text')
      service.save({ mutationId: 'arbitrary-private-text' })
      expect(service.read().lastMutationId).toBeUndefined()
    }
  })

  it('rejects an older translation form and retains its newer profile and private key', async () => {
    const { thought, directory } = services()
    const initial = thought.getPublicState()
    expect(initial.revision).toEqual(expect.any(String))
    const saved = thought.saveSettings({
      expectedRevision: initial.revision,
      upsertProfile: { id: 'profile', name: 'Current', baseUrl: 'https://example.com/v1', model: 'current-model', apiKey: 'synthetic-private-key' },
    })
    expect(saved.ok).toBe(true)
    expect(saved.revision).not.toBe(initial.revision)
    const disk = fs.readFileSync(path.join(directory, 'thought.json'), 'utf8')
    for (const action of ['save-config', 'import-config']) {
      const rejected = await thought.handleAction(action, { expectedRevision: initial.revision, stylePreset: 'concise', profiles: [] })
      expect(rejected).toMatchObject({ ok: false, code: 'settings-conflict', revision: saved.revision })
      expect(JSON.stringify(rejected)).not.toContain('synthetic-private-key')
      expect(thought.getPublicState()).toEqual(saved)
      expect(fs.readFileSync(path.join(directory, 'thought.json'), 'utf8')).toBe(disk)
    }
    expect(thought.saveSettings({ expectedRevision: saved.revision, stylePreset: 'concise' })).toMatchObject({ ok: true, stylePreset: 'concise' })
  })

  it('rejects a delayed Beta TTL submission and permits an explicit fresh retry', async () => {
    const { suggester, directory } = services()
    const initial = suggester.getPublicState()
    const saved = suggester.saveWorkbenchConfig({ expectedRevision: initial.revision, ttlMinutes: 40 })
    const disk = fs.readFileSync(path.join(directory, 'suggester.json'), 'utf8')
    expect(await suggester.handleAction('save-config', { expectedRevision: initial.revision, ttlMinutes: 20 }))
      .toMatchObject({ ok: false, code: 'settings-conflict', revision: saved.revision, ttlMinutes: 40 })
    expect(fs.readFileSync(path.join(directory, 'suggester.json'), 'utf8')).toBe(disk)
    expect(suggester.saveWorkbenchConfig({ expectedRevision: saved.revision, ttlMinutes: 20 })).toMatchObject({ ok: true, ttlMinutes: 20 })
  })

  it.each(['set-config', 'clear-media', 'pick-media'])('rejects stale wallpaper %s before a write or native picker', async (action) => {
    const { wallpaper, directory, pickMedia } = services()
    const initial = wallpaper.getConfig()
    const saved = wallpaper.setConfig({ expectedRevision: initial.revision, opacity: 0.6 })
    const disk = fs.readFileSync(path.join(directory, 'wallpaper.json'), 'utf8')
    expect(await wallpaper.handleAction(action, { expectedRevision: initial.revision, opacity: 0.2 }))
      .toMatchObject({ ok: false, code: 'settings-conflict', revision: saved.revision, opacity: 0.6 })
    expect(pickMedia).not.toHaveBeenCalled()
    expect(fs.readFileSync(path.join(directory, 'wallpaper.json'), 'utf8')).toBe(disk)
    expect(wallpaper.getConfig()).toEqual(saved)
  })

  it('retains the revision on a failed commit and reproduces it from the same durable config', () => {
    const { wallpaper, directory } = services()
    const initial = wallpaper.getConfig()
    vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw new Error('Disk unavailable') })
    expect(() => wallpaper.setConfig({ expectedRevision: initial.revision, blurPx: 10 })).toThrow('Disk unavailable')
    expect(wallpaper.getConfig()).toEqual(initial)
    expect(new WallpaperService({ configPath: path.join(directory, 'wallpaper.json') }).getConfig()).toEqual(initial)
  })

  it.each(['', null, 0, {}])('rejects a supplied invalid revision %j instead of treating it as an unconditional save', (expectedRevision) => {
    const { thought, suggester, wallpaper } = services()
    expect(thought.saveSettings({ expectedRevision, stylePreset: 'concise' })).toMatchObject({ ok: false, code: 'settings-conflict' })
    expect(suggester.saveWorkbenchConfig({ expectedRevision, ttlMinutes: 40 })).toMatchObject({ ok: false, code: 'settings-conflict' })
    expect(wallpaper.setConfig({ expectedRevision, opacity: 0.6 })).toMatchObject({ ok: false, code: 'settings-conflict' })
  })
})
