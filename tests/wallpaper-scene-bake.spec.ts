import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WallpaperLiveSceneHost } from '../src/theme/host/wallpaper-live-scene.ts'
import { WallpaperService } from '../src/theme/host/wallpaper-service.ts'
import { projectUpstreamWallpaperConfig } from '../src/theme/host/wallpaper-config-file.ts'
import { computeWallpaperMediaKey } from '../src/theme/shared/wallpaper-recipes.ts'
import type { WallpaperLiveScene } from '../src/theme/shared/wallpaper-live-scene.ts'

const sceneId = '123456789'
const otherId = '987654321'
const preview = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVIUAAAAASUVORK5CYII=', 'base64')
const encoderOutput = Buffer.from('000000186674797069736f6d0000000069736f6d6d703432', 'hex')
const cleanups: (() => Promise<void>)[] = []

async function fixture(live = true) {
  const temp = await fs.realpath(os.tmpdir())
  const directory = await fs.mkdtemp(path.join(temp, 'prism-scene-bake-'))
  cleanups.push(async () => {
    if (path.dirname(await fs.realpath(directory)) !== temp) throw new Error('Unexpected fixture location')
    await fs.rm(directory, { recursive: true })
  })
  const workshop = path.join(directory, 'workshop')
  for (const id of [sceneId, otherId]) {
    const item = path.join(workshop, id)
    await fs.mkdir(path.join(item, 'materials'), { recursive: true })
    await fs.writeFile(path.join(item, 'materials', 'texture.bin'), 'asset')
    await fs.writeFile(path.join(item, 'scene.pkg'), 'scene fixture')
    await fs.writeFile(path.join(item, 'preview.png'), preview)
    await fs.writeFile(path.join(item, 'project.json'), JSON.stringify({
      type: 'scene', file: 'scene.pkg', title: id, preview: 'preview.png',
      general: { properties: { strength: { type: 'slider', min: 0, max: 10, value: 3 } } },
    }))
  }
  let descriptor: WallpaperLiveScene | null = null
  const configured = vi.spyOn(WallpaperLiveSceneHost.prototype, 'configured', 'get').mockReturnValue(live)
  const windowAvailable = vi.spyOn(WallpaperLiveSceneHost.prototype, 'canRender', 'get').mockReturnValue(!live)
  const windowRecorder = vi.spyOn(WallpaperLiveSceneHost.prototype, 'render').mockImplementation(async (_project, output) => {
    await fs.writeFile(output, encoderOutput)
    return true
  })
  vi.spyOn(WallpaperLiveSceneHost.prototype, 'canBake', 'get').mockImplementation(() => descriptor !== null)
  vi.spyOn(WallpaperLiveSceneHost.prototype, 'bridgePid', 'get').mockReturnValue(123)
  vi.spyOn(WallpaperLiveSceneHost.prototype, 'descriptor', 'get').mockImplementation(() => descriptor)
  const start = vi.spyOn(WallpaperLiveSceneHost.prototype, 'start').mockImplementation(async file => {
    descriptor = { id: 'a'.repeat(32), token: 'b'.repeat(48), port: 12345, fps: 12, workshopId: path.basename(path.dirname(file)) }
    return true
  })
  vi.spyOn(WallpaperLiveSceneHost.prototype, 'switchScene').mockResolvedValue(false)
  vi.spyOn(WallpaperLiveSceneHost.prototype, 'applyProperties').mockResolvedValue(true)
  vi.spyOn(WallpaperLiveSceneHost.prototype, 'stop').mockImplementation(() => { descriptor = null })
  const encoder = vi.spyOn(WallpaperLiveSceneHost.prototype, 'bake').mockImplementation(async output => {
    await fs.writeFile(output, encoderOutput)
    return true
  })
  const configPath = path.join(directory, 'wallpaper.json')
  const cache = path.join(directory, 'prism-wallpaper', 'rendered-cache')
  const service = new WallpaperService({ configPath })
  expect(await service.handleAction('authorize-steam', { path: workshop })).toMatchObject({ ok: true })
  const { version } = await service.handleAction('scan-steam', { root: workshop })
  const select = (id = sceneId, options: { durationSec?: number; preferBaked?: boolean } = {}) => service.handleAction('select-steam', {
    ...options,
    root: workshop, version, id, expectedRevision: service.getConfig().revision,
  })
  expect(await select()).toMatchObject({ ok: true, steamSceneId: sceneId })
  const bake = (durationSec = 15, force = false) => service.handleAction('bake-scene', {
    id: sceneId, durationSec, force, expectedRevision: service.getConfig().revision,
  })
  return { service, encoder, start, select, bake, cache, configPath, configured, windowAvailable, windowRecorder,
    entryPoint: path.join(workshop, sceneId, 'scene.pkg'), texture: path.join(workshop, sceneId, 'materials', 'texture.bin') }
}

afterEach(async () => {
  vi.restoreAllMocks()
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

describe('Workshop scene baking through the Host action', () => {
  it('applies the matching recording from a validated cover without a capture companion', async () => {
    const { service, configured, start, select, bake, encoder, windowRecorder, texture } = await fixture()
    const baked = await bake()
    const hash = /-([a-f0-9]{24})\.mp4$/.exec(String(baked.mediaPath))![1]
    configured.mockReturnValue(false)
    expect(await select(sceneId, { durationSec: 1 })).toMatchObject({ ok: true, mediaType: 'image' })
    expect(await service.handleAction('get-scene-properties', { id: sceneId })).toMatchObject({
      ok: true, bakeAvailable: false, cachedRecording: true,
    })
    start.mockClear()
    encoder.mockClear()
    expect(await service.handleAction('apply-baked-scene', { id: sceneId, expectedRevision: service.getConfig().revision }))
      .toMatchObject({ ok: true, cached: true, mediaPath: baked.mediaPath, steamSceneId: sceneId })
    expect(await select(sceneId, { durationSec: 1 })).toMatchObject({ ok: true, mediaType: 'image' })
    await fs.appendFile(texture, 'revised scene')
    expect(await service.handleAction('get-scene-properties', { id: sceneId })).toMatchObject({ cachedRecording: false })
    expect(await service.handleAction('apply-baked-scene', { id: sceneId }))
      .toMatchObject({ ok: false, code: 'scene-recording-unavailable' })
    expect(await service.handleAction('apply-baked-scene', { id: sceneId, propsHash: hash.toUpperCase() }))
      .toMatchObject({ ok: true, cached: true, mediaPath: baked.mediaPath })
    expect(start).not.toHaveBeenCalled()
    expect(encoder).not.toHaveBeenCalled()
    expect(windowRecorder).not.toHaveBeenCalled()
  })

  it('rejects an outdated recording selection, paths and invalid cached media', async () => {
    const { service, select, bake } = await fixture()
    const baked = await bake()
    await select()
    const current = service.getConfig()
    expect(await service.handleAction('apply-baked-scene', { id: sceneId, expectedRevision: 'old' }))
      .toMatchObject({ ok: false, code: 'settings-conflict' })
    expect(await service.handleAction('apply-baked-scene', { id: sceneId, path: baked.mediaPath }))
      .toMatchObject({ ok: false, code: 'invalid-scene-recording' })
    expect(await service.handleAction('apply-baked-scene', { id: otherId }))
      .toMatchObject({ ok: false, code: 'scene-recording-unavailable' })
    expect(await service.handleAction('apply-baked-scene', { id: sceneId }, AbortSignal.abort()))
      .toMatchObject({ ok: false, cancelled: true })
    await fs.writeFile(String(baked.mediaPath), 'invalid MP4')
    expect(await service.handleAction('apply-baked-scene', { id: sceneId }))
      .toMatchObject({ ok: false, code: 'scene-recording-unavailable' })
    expect(service.getConfig()).toMatchObject({ mediaPath: current.mediaPath, revision: current.revision })
  })

  it('records from a validated cover when the live bridge is unconfigured', async () => {
    const { service, start, encoder, windowRecorder, bake, select } = await fixture(false)
    expect(service.getConfig()).toMatchObject({ mediaType: 'image', restoreLiveScene: false })
    expect(await service.handleAction('get-scene-properties', { id: sceneId })).toMatchObject({ bakeAvailable: true })
    expect(await service.handleAction('set-scene-properties', { id: sceneId, values: { strength: 7 } })).toMatchObject({ ok: true })
    const rendered = await bake()
    expect(rendered).toMatchObject({ ok: true, baked: true, mediaType: 'video', steamSceneId: sceneId })
    expect(await select()).toMatchObject({ ok: true, cached: true, mediaPath: rendered.mediaPath })
    expect(start).not.toHaveBeenCalled()
    expect(encoder).not.toHaveBeenCalled()
    expect(windowRecorder).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/project\.json$/), expect.stringMatching(/\.mp4$/),
      15, { strength: 7 }, expect.any(AbortSignal), expect.any(Function))
  })

  it('prefers the validated recording when requested and keeps a cache miss on its cover across restart', async () => {
    const { service, select, bake, configPath, start, encoder, windowRecorder } = await fixture()
    const recording = await bake()
    await select(otherId)
    start.mockClear()
    encoder.mockClear()
    expect(await select(sceneId, { preferBaked: true })).toMatchObject({
      ok: true, mediaType: 'video', mediaPath: recording.mediaPath, cached: true, steamSceneId: sceneId,
    })
    const cover = await select(sceneId, { preferBaked: true, durationSec: 12 })
    expect(cover).toMatchObject({ ok: true, mediaType: 'image', steamScenePreferBaked: true, restoreLiveScene: false })
    const reopened = new WallpaperService({ configPath })
    expect(reopened.getConfig()).toMatchObject({ mediaPath: cover.mediaPath, restoreLiveScene: false })
    await reopened.handleAction('restore-live-scene')
    expect(start).not.toHaveBeenCalled()
    expect(encoder).not.toHaveBeenCalled()
    expect(windowRecorder).not.toHaveBeenCalled()
    reopened.dispose()
  })

  it('falls back to the same Workshop recording when the live source fails to start', async () => {
    const { select, bake, start, encoder, windowRecorder } = await fixture()
    const recording = await bake()
    await select(otherId)
    start.mockClear()
    encoder.mockClear()
    start.mockResolvedValueOnce(false)
    expect(await select()).toMatchObject({ ok: true, mediaPath: recording.mediaPath,
      steamSceneId: sceneId, liveScene: null, baked: true, cached: true })
    expect(start).toHaveBeenCalledTimes(1)
    expect(encoder).not.toHaveBeenCalled()
    expect(windowRecorder).not.toHaveBeenCalled()
  })

  it('uses a distinct output for the fallback and cleans up an interrupted fallback', async () => {
    const { service, encoder, bake, windowAvailable, windowRecorder, cache } = await fixture()
    windowAvailable.mockReturnValue(true)
    let bridgeOutput = ''
    encoder.mockImplementationOnce(async output => {
      bridgeOutput = output
      await fs.writeFile(output, encoderOutput)
      return false
    })
    const started = Promise.withResolvers<void>()
    windowRecorder.mockImplementationOnce(async (_project, output, _seconds, _properties, signal) => {
      expect(output).not.toBe(bridgeOutput)
      await fs.writeFile(output, encoderOutput)
      const cancelled = Promise.withResolvers<void>()
      signal.addEventListener('abort', () => cancelled.resolve(), { once: true })
      started.resolve()
      await cancelled.promise
      return false
    })
    const recording = bake()
    await Promise.race([started.promise, recording.then(() => { throw new Error('Fallback did not start') })])
    expect(await service.handleAction('cancel-scene-bake', { id: sceneId })).toMatchObject({ ok: true })
    expect(await recording).toMatchObject({ ok: false, cancelled: true })
    expect(await fs.readdir(cache)).toEqual([])
    expect(service.getConfig()).toMatchObject({ mediaType: 'image', steamSceneId: sceneId })
  })

  it('retains the Workshop identity, property edits and optical recipe across baked playback and restart', async () => {
    const { service, start, configPath, select } = await fixture()
    const cover = service.getConfig().mediaPath
    expect(service.setConfig({ opacity: 0.66, fit: 'contain' })).toMatchObject({ ok: true })
    const baked = await service.handleAction('switch-scene-mode', { id: sceneId, mode: 'baked-loop' })
    expect(baked).toMatchObject({ ok: true, mediaType: 'video', steamSceneId: sceneId,
      opacity: 0.66, fit: 'contain', liveScene: null, restoreLiveScene: false })
    const recording = service.getConfig().activeRecentId
    await select(otherId)
    const reopened = new WallpaperService({ configPath })
    expect(await reopened.handleAction('select-recent', { id: recording })).toMatchObject({
      ok: true, mediaPath: baked.mediaPath, steamSceneId: sceneId, opacity: 0.66,
    })
    const legacy = JSON.parse(await fs.readFile(configPath, 'utf8'))
    delete legacy.steamSceneId
    await fs.writeFile(configPath, JSON.stringify(legacy))
    const playback = new WallpaperService({ configPath })
    start.mockClear()
    expect(await playback.handleAction('restore-live-scene')).toMatchObject({
      mediaPath: baked.mediaPath, steamSceneId: sceneId, restoreLiveScene: false, liveScene: null,
    })
    expect(start).not.toHaveBeenCalled()
    expect(await playback.handleAction('get-scene-properties', { id: sceneId }))
      .toMatchObject({ ok: true, bakeAvailable: false, liveAvailable: true })
    expect(await playback.handleAction('set-scene-properties', { id: sceneId, values: { strength: 8 } }))
      .toMatchObject({ ok: true, applied: false, values: { strength: 8 } })
    expect(await playback.handleAction('switch-scene-mode', {
      id: sceneId, mode: 'live-wgc', expectedRevision: playback.getConfig().revision,
    })).toMatchObject({ mediaPath: cover, steamSceneId: sceneId, mediaType: 'image', opacity: 0.66, fit: 'contain',
      liveScene: { workshopId: sceneId } })
    expect(start).toHaveBeenCalledOnce()
    expect(start).toHaveBeenCalledWith(expect.any(String), expect.any(AbortSignal), { strength: 8 })
  })

  it('does not infer a Workshop scene from a similarly named video outside the render cache', async () => {
    const { service, configPath, bake } = await fixture()
    const baked = await bake()
    const unrelated = path.join(path.dirname(configPath), path.basename(String(baked.mediaPath)))
    await fs.copyFile(String(baked.mediaPath), unrelated)
    expect(service.setConfig({ mediaPath: unrelated })).toMatchObject({ steamSceneId: '', mediaPath: unrelated })
    expect(new WallpaperService({ configPath }).getConfig()).toMatchObject({ steamSceneId: '' })
  })

  it('migrates the live cover’s saved path recipe to the shared Workshop identity', async () => {
    const { service, configPath } = await fixture()
    const { mediaPath } = service.getConfig()
    const saved = JSON.parse(await fs.readFile(configPath, 'utf8'))
    const legacyKey = computeWallpaperMediaKey({ source: 'local', mediaPath })
    saved.mediaRecipes[legacyKey] = { opacity: 0.68, blurPx: 3, customized: true, updatedAt: 1 }
    saved.mediaPresets[legacyKey] = { fit: 'contain', updatedAt: 1 }
    await fs.writeFile(configPath, JSON.stringify(saved))
    service.dispose()
    const reopened = new WallpaperService({ configPath })
    const restored = reopened.getConfig()
    expect(restored).toMatchObject({ steamSceneId: sceneId, opacity: 0.68, blurPx: 3, fit: 'contain' })
    expect(restored.mediaRecipes).not.toHaveProperty([legacyKey])
    expect(restored.mediaPresets).not.toHaveProperty([legacyKey])
    await reopened.handleAction('restore-live-scene')
    const state = await reopened.handleAction('switch-scene-mode', { id: sceneId, mode: 'baked-loop' })
    expect(state).toMatchObject({ ok: true, mediaType: 'video', opacity: 0.68, blurPx: 3, fit: 'contain',
      mediaRecipes: { [`steam:${sceneId}`]: { opacity: 0.68 } } })
  })

  it('uses explicit V2 scene identity for recipe import and preserves existing native artwork', () => {
    const alias = 'steam-scene:11111111111111111111'
    const canonical = `steam:${sceneId}`
    const native = { exposure: 0.71, customized: true }
    const projected = projectUpstreamWallpaperConfig({
      enabled: true, slots: { dark: { source: { kind: 'steam', mediaType: 'scene', steamId: sceneId,
        sceneId: alias.slice('steam-scene:'.length), path: 'unresolved-cover.png' } } },
      mediaRecipes: { [alias]: { exposure: 0.55 }, [canonical]: native },
      mediaPresets: { [alias]: { fit: 'contain', dimOverlay: 0.22 } },
    })
    expect(projected).toMatchObject({ enabled: false, mediaPath: '', mediaRecipes: { [canonical]: native },
      mediaPresets: { [canonical]: { fit: 'contain', dimOverlay: 0.22 } } })
    expect(projected.mediaRecipes).not.toHaveProperty([alias])
    expect(projected.mediaPresets).not.toHaveProperty([alias])
  })

  it.each(['set-config', 'reset-media-preset'])('removes legacy cover and scene aliases after cold recording reset through %s', async (action) => {
    const { service, configPath, bake, entryPoint } = await fixture()
    const savedVideo = await bake()
    const raw = JSON.parse(await fs.readFile(configPath, 'utf8'))
    const canonical = `steam:${sceneId}`
    const alias = `steam-scene:${sceneId}`
    const coverKey = computeWallpaperMediaKey({ source: 'local', mediaPath: path.join(path.dirname(entryPoint), 'preview.png') })
    const independent = `steam:${otherId}`
    raw.mediaRecipes = { [alias]: { exposure: 0.74, blurPx: 3, stage: 'island', customized: true },
      [coverKey]: { exposure: 0.51, customized: true }, [independent]: { exposure: 0.6, customized: true } }
    raw.mediaPresets = { [coverKey]: { fit: 'contain', dimOverlay: 0.22 } }
    await fs.writeFile(configPath, JSON.stringify(raw))
    service.dispose()
    const reopened = new WallpaperService({ configPath })
    const cached = reopened.getConfig()
    expect(cached).toMatchObject({ steamSceneId: sceneId, mediaPath: savedVideo.mediaPath, opacity: 0.74, stage: 'island',
      fit: 'contain', dimOverlay: 0.22 })
    expect(cached.mediaRecipes).not.toHaveProperty([alias])
    expect(cached.mediaRecipes).not.toHaveProperty([coverKey])
    expect(cached.mediaPresets).not.toHaveProperty([coverKey])
    const patched = reopened.setConfig({ expectedRevision: cached.revision, mediaRecipes: { [alias]: { focalMode: 'right' } } })
    expect(patched).toMatchObject({ opacity: 0.74, focalMode: 'right' })
    expect(patched.mediaRecipes).not.toHaveProperty([alias])
    const payload = action === 'set-config'
      ? { resetRecipeKey: alias, resetSlotValues: { exposure: 0.36 } } : { mediaKey: alias }
    const reset = await reopened.handleAction(action, { ...payload, expectedRevision: patched.revision })
    expect(reset).toMatchObject({ ok: true, opacity: 0.36, blurPx: 0 })
    expect(reset.mediaRecipes).toHaveProperty([independent, 'opacity'], 0.6)
    for (const key of [canonical, alias, coverKey]) {
      expect(reset.mediaRecipes).not.toHaveProperty([key])
      expect(reset.mediaPresets).not.toHaveProperty([key])
    }
    const resumed = await reopened.handleAction('switch-scene-mode', { id: sceneId, mode: 'live-wgc' })
    expect(resumed).toMatchObject({ ok: true, mediaType: 'image', opacity: 0.36, blurPx: 0, fit: 'cover' })
    expect(resumed.mediaRecipes).not.toHaveProperty([canonical])
    reopened.dispose()
  })

  it('retains the recording when resuming fails or another window edits the current settings', async () => {
    const { service, bake, start } = await fixture()
    const baked = await bake()
    const resume = () => service.handleAction('switch-scene-mode', { id: sceneId, mode: 'live-wgc' })
    start.mockResolvedValueOnce(false)
    expect(await resume()).toMatchObject({ ok: false, code: 'live-scene-start-failed' })
    expect(service.getConfig()).toMatchObject({ mediaPath: baked.mediaPath, liveScene: null })
    const entering = Promise.withResolvers<void>()
    const ready = Promise.withResolvers<boolean>()
    start.mockImplementationOnce(async () => { entering.resolve(); return ready.promise })
    const pending = resume()
    await entering.promise
    service.setConfig({ opacity: 0.57 })
    ready.resolve(true)
    expect(await pending).toMatchObject({ ok: false, code: 'settings-conflict' })
    expect(service.getConfig()).toMatchObject({ mediaPath: baked.mediaPath, opacity: 0.57, liveScene: null })
  })

  it('reuses a validated result for the same scene and changes the key when any input changes', async () => {
    const { service, encoder, select, bake, entryPoint, texture } = await fixture()
    const first = await bake()
    expect(first).toMatchObject({ ok: true, baked: true, mediaType: 'video', liveScene: null })
    await select()
    expect(await bake()).toMatchObject({ cached: true, mediaPath: first.mediaPath })
    expect(encoder).toHaveBeenCalledTimes(1)
    await select()
    expect(await bake(8)).toMatchObject({ ok: true, baked: true })
    await select()
    await fs.appendFile(entryPoint, 'updated')
    expect(await bake()).toMatchObject({ ok: true, baked: true })
    await select()
    await fs.appendFile(texture, 'updated')
    const revised = await bake()
    expect(revised).toMatchObject({ ok: true, baked: true })
    await select()
    expect(await service.handleAction('set-scene-properties', { id: sceneId, values: { strength: 8 } }))
      .toMatchObject({ ok: true, values: { strength: 8 } })
    const withProperties = await bake()
    expect(withProperties).toMatchObject({ ok: true, baked: true })
    expect(withProperties.mediaPath).not.toBe(revised.mediaPath)
    expect(encoder).toHaveBeenCalledTimes(5)
  })

  it('does not reuse an invalid cache file and supports an explicit fresh capture', async () => {
    const { encoder, select, bake } = await fixture()
    const first = await bake()
    await select()
    const forced = await bake(15, true)
    expect(forced).toMatchObject({ ok: true, baked: true })
    expect(forced.mediaPath).not.toBe(first.mediaPath)
    await select()
    await fs.writeFile(String(first.mediaPath), 'not an MP4')
    const replacement = await bake()
    expect(replacement).toMatchObject({ ok: true, baked: true })
    expect(replacement.mediaPath).not.toBe(first.mediaPath)
    expect(encoder).toHaveBeenCalledTimes(3)
  })

  it.each(['cancel', 'switch', 'edit'] as const)('cleans up a superseded recording after %s', async change => {
    const { service, encoder, cache, select, bake } = await fixture()
    const started = Promise.withResolvers<void>()
    const finish = Promise.withResolvers<void>()
    encoder.mockImplementationOnce(async (output, _duration, _signal, progress) => {
      await fs.writeFile(output.replace(/\.mp4$/, '.part.123.mp4'), encoderOutput)
      progress(32)
      started.resolve()
      await finish.promise
      await fs.writeFile(output, encoderOutput)
      return true
    })
    const pending = bake()
    try {
      await started.promise
      expect(await service.handleAction('bake-scene-status', { id: sceneId })).toEqual({ ok: true, active: true, progress: 32 })
      expect(await bake()).toMatchObject({ ok: false, code: 'scene-bake-unavailable' })
      if (change === 'cancel') expect(await service.handleAction('cancel-scene-bake', { id: sceneId })).toEqual({ ok: true })
      if (change === 'switch') expect(await select(otherId)).toMatchObject({ ok: true, steamSceneId: otherId })
      if (change === 'edit') expect(service.setConfig({ opacity: 0.59 })).toMatchObject({ ok: true, opacity: 0.59 })
    } finally { finish.resolve() }
    expect(await pending).toMatchObject(change === 'edit'
      ? { ok: false, code: 'settings-conflict' }
      : { ok: false, cancelled: true, code: 'scene-bake-cancelled' })
    expect(await fs.readdir(cache)).toEqual([])
    expect(service.getConfig()).toMatchObject({ steamSceneId: change === 'switch' ? otherId : sceneId, mediaType: 'image' })
  })

  it('discards output when a scene asset changes during recording', async () => {
    const { service, encoder, cache, bake, texture } = await fixture()
    encoder.mockImplementationOnce(async output => {
      await fs.appendFile(texture, 'updated during capture')
      await fs.writeFile(output, encoderOutput)
      return true
    })
    expect(await bake()).toEqual({ ok: false, code: 'scene-bake-source-changed' })
    expect(await fs.readdir(cache)).toEqual([])
    expect(service.getConfig()).toMatchObject({ steamSceneId: sceneId, mediaType: 'image' })
  })

  it('cleans up published output when the settings commit fails', async () => {
    const { service, encoder, cache, configPath, bake } = await fixture()
    encoder.mockImplementationOnce(async output => {
      await fs.writeFile(output, encoderOutput)
      await fs.unlink(configPath)
      await fs.mkdir(configPath)
      return true
    })
    await expect(bake()).rejects.toThrow()
    expect(await fs.readdir(cache)).toEqual([])
    expect(service.getConfig()).toMatchObject({ steamSceneId: sceneId, mediaType: 'image' })
  })
})
