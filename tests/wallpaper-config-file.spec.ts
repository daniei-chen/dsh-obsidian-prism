import fs from 'node:fs'
import { createHash } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_WALLPAPER_CONFIG_BYTES, projectUpstreamLocalArtworkMaps, projectUpstreamWallpaperConfig,
  readWallpaperConfigText, serializeWallpaperConfig, upstreamLocalArtworkId } from '../src/theme/host/wallpaper-config-file.ts'
import { DEFAULT_WALLPAPER_CONFIG, WallpaperService } from '../src/theme/host/wallpaper-service.ts'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const fixtureRoot = fileURLToPath(new URL('../.artifacts/upstream-prism-audit/', import.meta.url))

let directory: string
let configPath: string
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-wallpaper-config-'))
  configPath = path.join(directory, 'wallpaper.json')
})
afterEach(() => {
  vi.restoreAllMocks()
  const relative = path.relative(os.tmpdir(), directory)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)
    || !path.basename(directory).startsWith('prism-wallpaper-config-')) throw new Error('Unsafe fixture cleanup')
  fs.rmSync(directory, { recursive: true, force: true })
})

describe('native wallpaper config file compatibility', () => {
  it('applies the flat beta.10 exposure alias before opacity and persists it across reload', () => {
    const service = new WallpaperService({ configPath })
    const saved = service.setConfig({ exposure: 0.79, opacity: 0.21 })
    expect(saved).toMatchObject({ opacity: 0.79 })
    expect(new WallpaperService({ configPath }).getConfig()).toMatchObject({ opacity: 0.79 })
  })

  it('resets canonical builtin and validated local artworks through historical identities', async () => {
    const service = new WallpaperService({ configPath })
    const saved = service.setConfig({ source: 'builtin', builtinId: 'liquid-mica', opacity: 0.79, blurPx: 5 })
    const reset = await service.handleAction('reset-media-preset', {
      expectedRevision: saved.revision, mediaKey: 'builtin:monolith-meridian',
    })
    expect(reset).toMatchObject({ mediaKey: 'builtin:liquid-mica', opacity: 0.36, blurPx: 0 })
    expect(reset.mediaRecipes).not.toHaveProperty(['builtin:liquid-mica'])
    const image = path.join(directory, 'alias-reset.png')
    fs.writeFileSync(image, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVIUAAAAASUVORK5CYII=', 'base64'))
    const local = service.setConfig({ source: 'local', mediaPath: image, opacity: 0.83, blurPx: 7 })
    const key = `path:${fs.realpathSync(image).toLowerCase()}`
    const resetLocal = service.setConfig({ expectedRevision: local.revision,
      resetRecipeKey: `local:${upstreamLocalArtworkId(image)}`, resetSlotValues: { opacity: 0.42 } })
    expect(resetLocal).toMatchObject({ ok: true, opacity: 0.42, blurPx: 0 })
    expect(resetLocal.mediaRecipes).not.toHaveProperty([key])
    expect(new WallpaperService({ configPath }).getConfig().mediaRecipes).not.toHaveProperty([key])
  })

  it('restores the legacy V1 path and respects an explicitly cleared native source', () => {
    const mediaPath = path.join(directory, 'legacy.png')
    fs.writeFileSync(mediaPath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVIUAAAAASUVORK5CYII=', 'base64'))
    fs.writeFileSync(configPath, JSON.stringify({ version: 1, enabled: true, mediaPath: '', path: `  ${mediaPath}  `, opacity: 0.63 }))
    expect(new WallpaperService({ configPath }).getConfig()).toMatchObject({ mediaPath: fs.realpathSync(mediaPath), enabled: true, opacity: 0.63 })
    fs.writeFileSync(configPath, JSON.stringify({ version: 1, enabled: false, source: 'local', mediaPath: '', path: mediaPath }))
    expect(new WallpaperService({ configPath }).getConfig()).toMatchObject({ mediaPath: '', enabled: false })
  })

  it('retains a distinct inactive light artwork while its saved dark slot remains selected', async () => {
    const lightPath = path.join(directory, 'light.png')
    fs.writeFileSync(lightPath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVIUAAAAASUVORK5CYII=', 'base64'))
    fs.writeFileSync(configPath, JSON.stringify({ schemaVersion: 2, singleSlotMigrated: true, enabled: true,
      library: { recent: [], favorites: [`recent:${upstreamLocalArtworkId(lightPath)}`] },
      slots: {
        dark: { source: { kind: ' BUILTIN ', builtinId: ' monolith-meridian ' }, exposure: 0.44, stage: 'melt' },
        light: { source: { kind: ' LOCAL ', path: lightPath }, exposure: 0.71, blurPx: 8, stage: 'island',
          fit: 'contain', advanced: { focalMode: 'right', depthSandwich: 'off' } },
      },
    }))
    let service = new WallpaperService({ configPath })
    const initial = service.getConfig()
    expect(initial).toMatchObject({ source: 'builtin', builtinId: 'liquid-mica', opacity: 0.44, stage: 'melt' })
    expect(initial.library.recent).toHaveLength(1)
    expect(initial.library.favorites).toEqual([`recent:${initial.library.recent[0].id}`])
    service.setConfig({ pauseOnBlur: false })
    service = new WallpaperService({ configPath })
    const selected = await service.handleAction('select-recent', { id: initial.library.recent[0].id })
    expect(selected).toMatchObject({ source: 'local', mediaPath: fs.realpathSync(lightPath), opacity: 0.71, blurPx: 8,
      stage: 'island', fit: 'contain', focalMode: 'right', depthSandwich: 'off' })
    expect(service.getConfig().library.favorites).toEqual(initial.library.favorites)
  })

  it('persists nested light-slot edits and applies their recipe only when its distinct artwork is selected', async () => {
    const fixturePath = path.join(fixtureRoot, 'vendor/wallpaper/recipe-store.mjs')
    if (!fs.existsSync(fixturePath) && process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1') throw new Error('Pinned fixture required')
    const upstream = fs.existsSync(fixturePath) ? require(fixturePath) : undefined
    const service = new WallpaperService({ configPath })
    const active = service.setConfig({ source: 'builtin', builtinId: 'liquid-mica', opacity: 0.69, enabled: true })
    const light = { source: { kind: 'builtin', builtinId: 'daylight-blinds' }, preset: 'focus', fit: 'contain', scale: 1.8,
      focalX: 0.62, advanced: { focalMode: 'right', oklchTintStrength: 0.19, zonalSidebarTrans: 0.57, focusSink: false } }
    const saved = service.setConfig({ expectedRevision: active.revision,
      preWallpaperTheme: ' Light ', syncLightDarkSlot: false, slots: { light } })
    expect(saved).toMatchObject({ ok: true, builtinId: 'liquid-mica', opacity: 0.69, preWallpaperTheme: 'light',
      legacyLightSlot: { preset: 'focus', exposure: 0.18, blurPx: 12, fit: 'contain', scale: 1.8, focalX: 0.62,
        advanced: { focalMode: 'right', oklchTintStrength: 0.19, zonalReadingMask: 0.93, zonalSidebarTrans: 0.57, focusSink: false } },
    })
    if (upstream) expect(saved.legacyLightSlot).toEqual(upstream.applySlotPatchObject(upstream.DEFAULT_LIGHT_SLOT, light, 'light'))
    expect(service.setConfig({ expectedRevision: active.revision, slots: { light: { exposure: 0.92 } } }))
      .toMatchObject({ ok: false, code: 'settings-conflict' })
    const reopened = new WallpaperService({ configPath })
    expect(reopened.getConfig()).toMatchObject({ builtinId: 'liquid-mica', opacity: 0.69, preWallpaperTheme: 'light',
      legacyLightSlot: saved.legacyLightSlot })
    const picked = reopened.setConfig({ source: 'builtin', builtinId: 'daylight-blinds' })
    expect(picked).toMatchObject({ opacity: 0.18, blurPx: 12, focalMode: 'right', fit: 'contain' })
  })

  it('resets matching legacy light metadata without recreating the deleted artwork recipe after restart', async () => {
    const service = new WallpaperService({ configPath })
    const active = service.setConfig({ source: 'builtin', builtinId: 'liquid-mica', enabled: true, opacity: 0.72 })
    const saved = service.setConfig({ expectedRevision: active.revision, slots: { light: {
      source: { kind: 'builtin', builtinId: 'daylight-blinds' }, exposure: 0.51, blurPx: 7,
      advanced: { focalMode: 'left', depthSandwich: 'off', selectedSwatchIndex: 2 },
    } }, syncLightDarkSlot: true })
    const retired = service.setConfig({ expectedRevision: saved.revision, resetRecipeKey: 'builtin:liquid-mica',
      resetSlotValues: { exposure: 0.42, advanced: { selectedSwatchIndex: 1 } } })
    expect(retired).toMatchObject({ opacity: 0.42, legacyLightSlot: { exposure: 0.42, blurPx: 0,
      advanced: { focalMode: 'auto', depthSandwich: 'auto', selectedSwatchIndex: 1 } } })
    expect(retired.mediaRecipes).toHaveProperty(['builtin:daylight-blinds', 'opacity'], 0.51)
    await service.handleAction('reset-media-preset', { mediaKey: 'builtin:daylight-blinds', expectedRevision: retired.revision })
    const reopened = new WallpaperService({ configPath })
    expect(reopened.getConfig().mediaRecipes).not.toHaveProperty(['builtin:daylight-blinds'])
    expect(reopened.setConfig({ source: 'builtin', builtinId: 'daylight-blinds' }))
      .toMatchObject({ opacity: 0.36, blurPx: 0, focalMode: 'auto' })
  })

  it('restores the destination light recipe and preset before applying explicit tuning on a source switch', () => {
    const service = new WallpaperService({ configPath })
    const active = service.setConfig({ source: 'builtin', builtinId: 'obsidian-caustics', opacity: 0.59, enabled: true })
    const key = 'builtin:liquid-mica'
    const recipe = { exposure: 0.64, blurPx: 4, stage: 'melt', directorMood: 'editorial',
      focalMode: 'center', selectedSwatchIndex: 3, customized: true }
    const preset = { exposure: 0.71, blurPx: 8, stage: 'aperture', mood: 'focus', fit: 'contain',
      scale: 2, sat: 1.4, focalX: 0.52, focalY: 0.3 }
    const light = { source: { kind: 'builtin', builtinId: 'liquid-mica' }, preset: 'focus',
      stage: 'island', focalX: 0.65, advanced: { depthSandwich: 'off' } }
    const edited = service.setConfig({ expectedRevision: active.revision, mediaRecipes: { [key]: recipe },
      mediaPresets: { [key]: preset }, slots: { light } })
    expect(edited).toMatchObject({ builtinId: 'obsidian-caustics', opacity: 0.59,
      legacyLightSlot: { preset: 'focus', exposure: 0.71, blurPx: 8, directorMood: 'focus', stage: 'island',
        fit: 'contain', scale: 2, sat: 1.4, focalX: 0.65, focalY: 0.3,
        advanced: { focalMode: 'center', depthSandwich: 'off', selectedSwatchIndex: 3 } } })
    const checkout = path.join(fixtureRoot, 'vendor/wallpaper')
    const fixturePath = path.join(checkout, 'recipe-store.mjs')
    if (!fs.existsSync(fixturePath) && process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1') throw new Error('Pinned fixture required')
    if (fs.existsSync(fixturePath)) {
      const upstream = require(fixturePath)
      const { applyMediaPresetsLifecycle } = require(path.join(checkout, 'media-preset-lifecycle.mjs'))
      const oracle = upstream.sanitizeStoredConfig({ schemaVersion: 2, singleSlotMigrated: true,
        slots: { light: upstream.DEFAULT_LIGHT_SLOT }, mediaRecipes: { [key]: recipe }, mediaPresets: { [key]: preset } })
      const previous = { dark: oracle.slots.dark.source, light: oracle.slots.light.source }
      const request = { slots: { light } }
      upstream.applyTopAndSlotPatches(oracle, request, 'dark')
      upstream.applySourceSwitchRecipesAndReset(oracle, request, previous, 'dark')
      applyMediaPresetsLifecycle(oracle, request, previous, 'dark', 'dark',
        (_src: unknown, slot: string) => slot === 'light' ? { stage: true, focalX: true, any: true } : {},
        (_slot: unknown, _cfg: unknown, slot: string) => slot === 'light' ? key : 'builtin:obsidian-caustics')
      expect(edited.legacyLightSlot).toEqual(oracle.slots.light)
    }
    const reopened = new WallpaperService({ configPath })
    expect(reopened.getConfig().legacyLightSlot).toEqual(edited.legacyLightSlot)
    expect(reopened.setConfig({ source: 'builtin', builtinId: 'liquid-mica' })).toMatchObject({
      opacity: 0.71, blurPx: 8, stage: 'island', directorMood: 'focus', fit: 'contain',
      focalMode: 'center', depthSandwich: 'off', selectedSwatchIndex: 3,
      mediaPresets: { [key]: { focalX: 0.65, focalY: 0.3, scale: 2, sat: 1.4 } },
    })
  })

  it('uses light smart defaults for a fresh destination and avoids saving inherited optics as a recipe', () => {
    const service = new WallpaperService({ configPath })
    const initial = service.setConfig({ source: 'builtin', builtinId: 'obsidian-caustics', slots: { light: {
      exposure: 0.87, blurPx: 18, stage: 'aperture', directorMood: 'focus', fit: 'contain', focalX: 0.89,
    } } })
    const switched = service.setConfig({ expectedRevision: initial.revision, slots: { light: {
      source: { kind: 'builtin', builtinId: 'liquid-mica' },
    } } })
    expect(switched.legacyLightSlot).toMatchObject({
      exposure: 0.3, blurPx: 0, stage: 'melt', directorMood: 'auto', fit: 'cover', focalX: 0.5,
    })
    expect(switched.mediaRecipes).not.toHaveProperty(['builtin:liquid-mica'])
    expect(switched.mediaPresets).not.toHaveProperty(['builtin:liquid-mica'])
    const returned = service.setConfig({ expectedRevision: switched.revision, slots: { light: {
      source: { kind: 'builtin', builtinId: 'daylight-blinds' },
    } } })
    expect(returned.legacyLightSlot).toMatchObject({
      exposure: 0.87, blurPx: 18, stage: 'aperture', directorMood: 'focus', fit: 'contain', focalX: 0.89,
    })
  })

  it.each(['active', 'inactive'])('keeps a revisited %s preset in the 64-entry history without touching its recipe', (slot) => {
    const key = 'builtin:liquid-mica'
    const older = Object.fromEntries(Array.from({ length: 63 }, (_, i) => [`steam:${i + 20}`, { fit: 'contain', updatedAt: i + 2 }]))
    fs.writeFileSync(configPath, JSON.stringify({
      source: 'builtin', builtinId: 'obsidian-caustics', enabled: true,
      mediaPresets: { [key]: { fit: 'contain', updatedAt: 1 }, ...older },
      mediaRecipes: { [key]: { exposure: 0.72, customized: true, updatedAt: 1 } },
    }))
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const service = new WallpaperService({ configPath })
    const before = service.getConfig()
    expect(before.mediaPresets[key].updatedAt).toBe(1)
    const source = { kind: 'builtin', builtinId: 'liquid-mica' }
    const request = slot === 'active' ? { slots: { dark: { source } } } : { slots: { light: { source } } }
    const selected = service.setConfig({ expectedRevision: before.revision, ...request })
    expect(selected.mediaPresets).toHaveProperty([key, 'updatedAt'], 1000)
    expect(selected.mediaRecipes).toHaveProperty([key, 'updatedAt'], 1)
    const reopened = new WallpaperService({ configPath })
    expect(reopened.getConfig().mediaPresets).toEqual(selected.mediaPresets)
    now.mockReturnValue(1500)
    const same = reopened.setConfig(request)
    expect(same.mediaPresets).toHaveProperty([key, 'updatedAt'], 1000)
    const added = reopened.setConfig({ expectedRevision: same.revision, mediaPresets: { 'steam:99': { fit: 'cover' } } })
    expect(Object.keys(added.mediaPresets as object)).toHaveLength(64)
    expect(added.mediaPresets).toHaveProperty([key, 'updatedAt'], 1000)
    expect(added.mediaPresets).not.toHaveProperty(['steam:20'])
    const checkout = path.join(fixtureRoot, 'vendor/wallpaper')
    if (fs.existsSync(path.join(checkout, 'recipe-store.mjs'))) {
      const { sanitizeStoredConfig, applyTopAndSlotPatches } = require(path.join(checkout, 'recipe-store.mjs'))
      const { applyMediaPresetsLifecycle } = require(path.join(checkout, 'media-preset-lifecycle.mjs'))
      const oracle = sanitizeStoredConfig({ schemaVersion: 2, singleSlotMigrated: true,
        mediaPresets: { [key]: { fit: 'contain', updatedAt: 1 }, ...older } })
      const previous = { light: oracle.slots.light.source, dark: oracle.slots.dark.source }
      now.mockReturnValue(1000)
      applyTopAndSlotPatches(oracle, request, 'dark')
      applyMediaPresetsLifecycle(oracle, request, previous, 'dark', 'dark', () => ({}), () => key)
      expect(selected.mediaPresets).toHaveProperty([key, 'updatedAt'], oracle.mediaPresets[key].updatedAt)
      now.mockReturnValue(1500)
      applyTopAndSlotPatches(oracle, { mediaPresets: { 'steam:99': { fit: 'cover' } } }, 'dark')
      expect(Object.keys(added.mediaPresets as object).sort()).toEqual(Object.keys(oracle.mediaPresets).sort())
    } else if (process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1') {
      throw new Error('Pinned fixture required')
    }
  })

  it('round-trips V2 active framing and advanced storage fields through sparse edits and restart', () => {
    const dark = { source: { kind: 'builtin', builtinId: 'liquid-mica' }, scale: 1.75, sat: 1.15, focalX: 0.6821,
      focalY: 0.31, advanced: { oklchTintStrength: 0.19, galleryCurtain: false, focusSink: true } }
    fs.writeFileSync(configPath, JSON.stringify({ schemaVersion: 2, enabled: true, slots: { dark } }))
    const service = new WallpaperService({ configPath })
    expect(service.getConfig()).toMatchObject({ enabled: true, builtinId: 'liquid-mica', scale: 1.75, sat: 1.15,
      focalX: 0.682, focalY: 0.31, oklchTintStrength: 0.19, galleryCurtain: false, focusSink: true })
    const saved = service.setConfig({ slots: { dark: { sat: 1.4, advanced: { focusSink: false } } },
      slot: 'dark', patch: { scale: 2.51, advanced: { oklchTintStrength: 0.37 } } })
    expect(saved).toMatchObject({ scale: 2.5, sat: 1.4, focalX: 0.682, focalY: 0.31,
      oklchTintStrength: 0.25, galleryCurtain: false, focusSink: false })
    expect(new WallpaperService({ configPath }).getConfig()).toEqual(saved)
  })

  it('maps inactive Workshop scene aliases on edit, reload and reset without activating a Workshop path', async () => {
    const service = new WallpaperService({ configPath })
    const before = service.setConfig({ source: 'builtin', enabled: true })
    const key = 'steam:31002'
    const alias = 'steam-scene:12345678901234567890'
    const source = { kind: 'steam', steamId: '31002', mediaType: 'scene', sceneId: alias.slice(12), path: 'unresolved.png' }
    const chosen = service.setConfig({ expectedRevision: before.revision, slots: { light: { source } },
      mediaRecipes: { [alias]: { exposure: 0.7, customized: true } },
      mediaPresets: { [alias]: { fit: 'contain', blurPx: 3 } } })
    expect(chosen).toMatchObject({ ok: true, enabled: true, source: 'builtin', mediaPath: '',
      legacyLightSlot: { source, fit: 'contain', exposure: 0.7, blurPx: 3 },
      mediaRecipes: { [key]: { opacity: 0.7 } }, mediaPresets: { [key]: { fit: 'contain' } } })
    expect(chosen.mediaRecipes).not.toHaveProperty([alias])
    const reopened = new WallpaperService({ configPath })
    const reset = await reopened.handleAction('reset-media-preset', { expectedRevision: reopened.getConfig().revision, mediaKey: alias })
    expect(reset).toMatchObject({ ok: true, removed: true, mediaKey: key,
      legacyLightSlot: { exposure: 0.3, blurPx: 0 } })
    expect(reset.mediaRecipes).not.toHaveProperty([key])
    expect(reset.mediaPresets).not.toHaveProperty([key])
    const replaced = reopened.setConfig({ slots: { light: { source: { kind: 'steam', steamId: '31003', coverOnly: true } } } })
    expect(replaced).toMatchObject({ ok: true, source: 'builtin', mediaPath: '',
      legacyLightSlot: { source: { steamId: '31003', coverOnly: true } } })
    expect(replaced).not.toHaveProperty(['legacyLightSlot', 'source', 'sceneId'])
    expect(replaced).not.toHaveProperty(['legacyLightSlot', 'mediaType'])
    expect(new WallpaperService({ configPath }).getConfig().mediaRecipes).not.toHaveProperty([key])
  })

  it('gives existing artwork data priority over an imported inactive slot and avoids matching active keys', () => {
    const image = path.join(directory, 'legacy.png')
    fs.writeFileSync(image, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVIUAAAAASUVORK5CYII=', 'base64'))
    const hash = upstreamLocalArtworkId(fs.realpathSync(image))
    fs.writeFileSync(configPath, JSON.stringify({ schemaVersion: 2, singleSlotMigrated: true, enabled: true,
      slots: {
        dark: { source: { kind: 'builtin', builtinId: 'obsidian-caustics' }, exposure: 0.36 },
        light: { source: { kind: 'local', path: image }, exposure: 0.8, fit: 'contain' },
      },
      mediaRecipes: { [`local:${hash}`]: { exposure: 0.58, customized: true, updatedAt: 2 } },
    }))
    const service = new WallpaperService({ configPath })
    expect(service.setConfig({ mediaPath: image })).toMatchObject({ opacity: 0.58, fit: 'contain' })
    fs.writeFileSync(configPath, JSON.stringify({ schemaVersion: 2, enabled: true,
      slots: { dark: { source: { kind: 'builtin', builtinId: 'monolith-meridian' }, exposure: 0.46 },
        light: { source: { kind: 'builtin', builtinId: 'liquid-mica' }, exposure: 0.81 } } }))
    expect(new WallpaperService({ configPath }).getConfig()).toMatchObject({ opacity: 0.46, mediaRecipes: {} })
  })

  it.each([false, true])('resets against the patched source and keeps explicit slot fields with sync=%s', (syncLightDarkSlot) => {
    const service = new WallpaperService({ configPath })
    const initial = service.setConfig({ source: 'builtin', builtinId: 'liquid-mica', enabled: true, syncLightDarkSlot,
      slots: { dark: { exposure: 0.63 }, light: { source: { kind: 'builtin', builtinId: 'daylight-blinds' },
        exposure: 0.51, stage: 'aperture', blurPx: 7, advanced: { focalMode: 'left', depthSandwich: 'off' } } } })
    const updated = service.setConfig({ expectedRevision: initial.revision, resetRecipeKey: 'builtin:liquid-mica',
      resetSlotValues: { exposure: 0.42, stage: 'melt', blurPx: 3, advanced: { focalMode: 'auto', selectedSwatchIndex: 2 } },
      slots: { dark: { preset: 'balanced', stage: 'aperture' }, light: {
        source: { kind: 'builtin', builtinId: syncLightDarkSlot ? 'daylight-blinds' : 'liquid-mica' },
        preset: 'focus', exposure: 0.48, advanced: { focalMode: 'right' },
      } } })
    expect(updated).toMatchObject({ ok: true, builtinId: 'liquid-mica', opacity: 0.42, blurPx: 3, stage: 'aperture',
      legacyLightSlot: { stage: 'melt', exposure: 0.48, blurPx: 3, advanced: {
        focalMode: 'right', depthSandwich: 'auto', selectedSwatchIndex: 2,
      } } })
    expect(updated.mediaRecipes).not.toHaveProperty(['builtin:liquid-mica'])
    expect(new WallpaperService({ configPath }).getConfig().legacyLightSlot).toEqual(updated.legacyLightSlot)
  })

  it('clears legacy sources by scope while keeping the saved artwork data and native no-slot disable behavior', () => {
    const service = new WallpaperService({ configPath })
    const before = service.setConfig({ source: 'builtin', builtinId: 'liquid-mica', enabled: true,
      slots: { light: { source: { kind: 'builtin', builtinId: 'liquid-mica' }, exposure: 0.61, mediaType: 'image' } } })
    const scoped = service.clearMedia({ expectedRevision: before.revision, slot: 'light' })
    expect(scoped).toMatchObject({ enabled: true, builtinId: 'obsidian-caustics', mediaPath: '',
      legacyLightSlot: before.legacyLightSlot })
    expect(service.clearMedia({ expectedRevision: before.revision })).toMatchObject({ ok: false, code: 'settings-conflict' })
    const disabled = service.clearMedia({ expectedRevision: scoped.revision, slot: 'dark', disable: true })
    expect(disabled).toMatchObject({ enabled: false, legacyLightSlot: before.legacyLightSlot })
    const cleared = service.clearMedia({ expectedRevision: disabled.revision })
    expect(cleared).toMatchObject({ enabled: false, legacyLightSlot: {
      source: { kind: 'builtin', builtinId: 'daylight-blinds', path: '', steamId: '' }, exposure: 0.61,
    }, mediaRecipes: before.mediaRecipes, mediaPresets: before.mediaPresets })
    expect(cleared.legacyLightSlot).not.toHaveProperty('mediaType')
    expect(new WallpaperService({ configPath }).getConfig().legacyLightSlot).toEqual(cleared.legacyLightSlot)
  })

  it('preserves upstream favorites when recent ids and builtin aliases become native ids', async () => {
    const image = path.join(directory, 'favorite.png')
    fs.writeFileSync(image, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVIUAAAAASUVORK5CYII=', 'base64'))
    const upstream = upstreamLocalArtworkId(image)
    fs.writeFileSync(configPath, JSON.stringify({ source: 'local', enabled: false,
      library: { recent: [{ id: upstream, path: image, kind: 'image', name: 'Favorite', addedAt: 1 }],
        favorites: [`recent:${upstream}`, 'builtin:monolith-meridian', 'builtin:liquid-mica', 'steam:12345'] },
    }))
    const service = new WallpaperService({ configPath })
    const { library } = service.getConfig()
    const id = library.recent[0].id
    expect(id).toMatch(/^recent-[a-f0-9]{24}$/)
    expect(library.favorites).toEqual([`recent:${id}`, 'builtin:liquid-mica', 'steam:12345'])
    await service.handleAction('select-recent', { id })
    expect(new WallpaperService({ configPath }).getConfig().library.favorites).toEqual(library.favorites)
  })

  it('loads a real UTF-8 BOM config without rewriting it, then persists edits for restart', () => {
    const text = '\uFEFF' + JSON.stringify({ source: 'builtin', builtinId: 'liquid-mica', enabled: true,
      opacity: 0.61, zonalReadingMask: 0.94, zonalSidebarTrans: 0.44 })
    fs.writeFileSync(configPath, text)
    const service = new WallpaperService({ configPath })
    expect(service.getConfig()).toMatchObject({ source: 'builtin', builtinId: 'liquid-mica', enabled: true,
      opacity: 0.61, zonalReadingMask: 0.94, zonalSidebarTrans: 0.44 })
    expect(fs.readFileSync(configPath, 'utf8')).toBe(text)
    const saved = service.setConfig({ blurPx: 7 })
    expect(new WallpaperService({ configPath }).getConfig()).toEqual(saved)
  })

  it('projects the active beta.10 dark slot to the native flat contract and keeps Harness theme ownership', () => {
    const fixture = {
      schemaVersion: 2, enabled: true, singleSlotMigrated: true, preWallpaperTheme: 'light',
      slots: {
        dark: { source: { kind: 'builtin', builtinId: 'monolith-meridian' }, stage: 'aperture',
          directorMood: 'immersive', fit: 'contain', exposure: 0.47, blurPx: 9, vibe: 'static',
          advanced: { depthSandwich: 'off', focalMode: 'right', selectedSwatchIndex: 2,
            brandResonance: false, zonalReadingMask: 0.92 } },
        light: { source: { kind: 'builtin', builtinId: 'daylight-blinds' }, stage: 'island' },
      },
      mediaRecipes: {}, mediaPresets: {},
    }
    const projected = projectUpstreamWallpaperConfig(fixture)
    expect(projected).toMatchObject({ source: 'builtin', builtinId: 'liquid-mica', mediaPath: '', enabled: true,
      stage: 'aperture', directorMood: 'immersive', fit: 'contain', opacity: 0.47, blurPx: 9,
      vibe: 'static', depthSandwich: 'off', focalMode: 'right', selectedSwatchIndex: 2,
      brandResonance: false, zonalReadingMask: 0.92, preWallpaperTheme: 'light' })
    const service = new WallpaperService({ configPath })
    fs.writeFileSync(configPath, JSON.stringify(fixture))
    const loaded = new WallpaperService({ configPath }).getConfig()
    expect(loaded).toMatchObject({ source: 'builtin', builtinId: 'liquid-mica', stage: 'aperture',
      directorMood: 'immersive', opacity: 0.47, blurPx: 9, depthSandwich: 'off', brandResonance: false })
    expect(service.getConfig().builtinId).toBe(DEFAULT_WALLPAPER_CONFIG.builtinId)
  })

  it('performs the beta.10 one-time light-to-dark migration but never resurrects it after migration', () => {
    const fixture = {
      schemaVersion: 2, enabled: true,
      slots: {
        dark: { source: { kind: 'builtin', builtinId: 'obsidian-caustics' } },
        light: { source: { kind: 'local', path: 'C:\\fixture\\light.png' }, exposure: 0.52, blurPx: 3,
          stage: 'island', advanced: { focalMode: 'left' } },
      },
    }
    expect(projectUpstreamWallpaperConfig(fixture)).toMatchObject({ source: 'local', mediaPath: 'C:\\fixture\\light.png',
      opacity: 0.52, blurPx: 3, stage: 'island', focalMode: 'left' })
    expect(projectUpstreamWallpaperConfig({ ...fixture, singleSlotMigrated: true }))
      .toMatchObject({ source: 'builtin', builtinId: 'obsidian-caustics', mediaPath: '' })
    expect(projectUpstreamWallpaperConfig({ schemaVersion: 2, enabled: true, slots: {
      dark: { source: {} }, light: { source: { kind: 'builtin', builtinId: 'liquid-mica' }, exposure: 0.4 },
    } })).toMatchObject({ source: 'builtin', builtinId: 'liquid-mica', opacity: 0.4, enabled: true })
    expect(projectUpstreamWallpaperConfig({ schemaVersion: 2, enabled: true, slots: {
      dark: { source: { kind: 'none' } }, light: { source: { kind: 'builtin', builtinId: 'daylight-blinds' } },
    } })).toMatchObject({ source: 'builtin', builtinId: 'obsidian-caustics', enabled: true })
  })

  it('loads a migrated custom light local file once and persists it in the native flat schema', () => {
    const mediaPath = path.join(directory, 'legacy.png')
    fs.writeFileSync(mediaPath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVIUAAAAASUVORK5CYII=', 'base64'))
    fs.writeFileSync(configPath, JSON.stringify({ schemaVersion: 2, enabled: true, slots: {
      dark: { source: {} }, light: { source: { kind: 'local', path: mediaPath }, exposure: 0.52,
        blurPx: 3, stage: 'island', advanced: { focalMode: 'left' } },
    } }))
    const migrated = new WallpaperService({ configPath }).getConfig()
    expect(migrated).toMatchObject({ source: 'local', mediaPath: fs.realpathSync(mediaPath), enabled: true,
      opacity: 0.52, blurPx: 3, stage: 'island', focalMode: 'left' })
    const upstreamId = 'loc_' + createHash('sha256')
      .update(process.platform === 'win32' ? fs.realpathSync(mediaPath).toLowerCase() : fs.realpathSync(mediaPath))
      .digest('hex').slice(0, 16)
    fs.writeFileSync(configPath, JSON.stringify({ schemaVersion: 2, enabled: true, library: {
      recent: [{ id: upstreamId, path: mediaPath, kind: 'image', name: 'legacy.png', addedAt: 1 }], favorites: [],
    }, mediaRecipes: { [`local:${upstreamId}`]: { stage: 'island', exposure: 0.66, blurPx: 2, customized: true, updatedAt: 3 } },
    mediaPresets: { [`local:${upstreamId}`]: { fit: 'contain', dimOverlay: 0.31, updatedAt: 3 } }, slots: {
      dark: { source: {} }, light: { source: { kind: 'local', path: mediaPath }, exposure: 0.52,
        blurPx: 3, stage: 'island', advanced: { focalMode: 'left' } },
    } }))
    const withRecipe = new WallpaperService({ configPath }).getConfig()
    expect(withRecipe).toMatchObject({ mediaPath: fs.realpathSync(mediaPath), opacity: 0.66, blurPx: 2,
      stage: 'island', fit: 'contain', dimOverlay: 0.31 })
    expect(projectUpstreamLocalArtworkMaps({ mediaRecipes: { [`local:${upstreamId}`]: { customized: true } } }, mediaPath)
      .mediaRecipes).toHaveProperty([`path:${fs.realpathSync(mediaPath).toLowerCase()}`, 'customized'], true)
    const committed = new WallpaperService({ configPath }).setConfig({ blurPx: 5 })
    expect(committed.mediaPath).toBe(fs.realpathSync(mediaPath))
    expect(JSON.parse(fs.readFileSync(configPath, 'utf8'))).not.toHaveProperty('slots')
    expect(new WallpaperService({ configPath }).getConfig()).toMatchObject({ mediaPath: fs.realpathSync(mediaPath), blurPx: 5, opacity: 0.66 })
  })

  it('imports inactive local artwork aliases and restores their recipe when the artwork is selected later', () => {
    const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVIUAAAAASUVORK5CYII=', 'base64')
    const activePath = path.join(directory, 'active.png')
    const inactivePath = path.join(directory, 'inactive.png')
    fs.writeFileSync(activePath, image)
    fs.writeFileSync(inactivePath, image)
    const activeId = 'loc_aaaaaaaaaaaaaaaa'
    const inactiveId = 'loc_bbbbbbbbbbbbbbbb'
    fs.writeFileSync(configPath, JSON.stringify({ source: 'local', enabled: true, mediaPath: activePath,
      library: { recent: [
        { id: activeId, path: activePath, kind: 'image', name: 'active.png', addedAt: 2 },
        { id: inactiveId, path: inactivePath, kind: 'image', name: 'inactive.png', addedAt: 1 },
      ], favorites: [] },
      mediaRecipes: {
        [`local:${inactiveId}`]: { exposure: 0.74, blurPx: 2, stage: 'aperture', customized: true, updatedAt: 4 },
      },
      mediaPresets: {
        [`path:${inactivePath.toLowerCase()}`]: { fit: 'contain', dimOverlay: 0.23, updatedAt: 4 },
      },
    }))

    const service = new WallpaperService({ configPath })
    expect(service.getConfig()).toMatchObject({ mediaPath: fs.realpathSync(activePath), opacity: 0.28 })
    const selected = service.setConfig({ source: 'local', mediaPath: inactivePath })
    expect(selected).toMatchObject({ mediaPath: fs.realpathSync(inactivePath), opacity: 0.74, blurPx: 2,
      stage: 'aperture', fit: 'contain', dimOverlay: 0.23 })
    expect(selected.mediaRecipes).toHaveProperty([`path:${fs.realpathSync(inactivePath).toLowerCase()}`, 'customized'], true)
    expect(selected.mediaPresets).toHaveProperty([`path:${fs.realpathSync(inactivePath).toLowerCase()}`, 'fit'], 'contain')
  })

  it('keeps alias artwork edits under the canonical builtin identity across restart', () => {
    fs.writeFileSync(configPath, JSON.stringify({ schemaVersion: 2, singleSlotMigrated: true, enabled: true,
      slots: { dark: { source: { kind: 'builtin', builtinId: 'monolith-meridian' }, preset: 'custom' } },
      mediaRecipes: { 'builtin:monolith-meridian': { exposure: 0.73, blurPx: 8, customized: true, updatedAt: 1 } },
      mediaPresets: { 'builtin:monolith-meridian': { fit: 'contain', dimOverlay: 0.27, updatedAt: 1 } },
    }))
    const service = new WallpaperService({ configPath })
    expect(service.getConfig()).toMatchObject({ builtinId: 'liquid-mica', preset: 'custom', enabled: true,
      opacity: 0.73, blurPx: 8, fit: 'contain', dimOverlay: 0.27 })
    const saved = service.setConfig({ blurPx: 4 })
    expect(new WallpaperService({ configPath }).getConfig()).toEqual(saved)
  })

  it('restores hash-only local and inactive builtin aliases once, and never revives them after reset', () => {
    const image = path.join(directory, 'historic.png')
    fs.writeFileSync(image, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVIUAAAAASUVORK5CYII=', 'base64'))
    const canonicalPath = fs.realpathSync(image)
    const hashedPath = process.platform === 'win32' ? canonicalPath.toLowerCase() : canonicalPath
    const hash = createHash('sha256').update(hashedPath).digest('hex').slice(0, 16)
    const oldLocalKey = `local:loc_${hash}`
    const localKey = `path:${canonicalPath.toLowerCase()}`
    fs.writeFileSync(configPath, JSON.stringify({
      source: 'builtin', builtinId: 'obsidian-caustics', enabled: true,
      library: { recent: [], favorites: [] },
      mediaRecipes: {
        [oldLocalKey]: { exposure: 0.73, stage: 'island', customized: true, updatedAt: 3 },
        'builtin:monolith-meridian': { exposure: 0.61, customized: true, updatedAt: 4 },
      },
      mediaPresets: { [oldLocalKey]: { fit: 'contain', dimOverlay: 0.27, updatedAt: 3 } },
    }))

    let service = new WallpaperService({ configPath })
    expect(service.getConfig().mediaRecipes).toHaveProperty([oldLocalKey])
    const selected = service.setConfig({ mediaPath: image, blurPx: 6 })
    expect(selected).toMatchObject({ mediaPath: canonicalPath, opacity: 0.73, blurPx: 6, stage: 'island', fit: 'contain', dimOverlay: 0.27 })
    expect(selected.mediaRecipes).toHaveProperty([localKey, 'blurPx'], 6)
    expect(selected.mediaRecipes).not.toHaveProperty([oldLocalKey])
    expect(selected.mediaPresets).not.toHaveProperty([oldLocalKey])
    service.setConfig({ resetRecipeKey: localKey, resetSlotValues: { opacity: 0.36 } })
    service = new WallpaperService({ configPath })
    expect(service.getConfig()).toMatchObject({ opacity: 0.36, blurPx: 0 })
    expect(service.getConfig().mediaRecipes).not.toHaveProperty([localKey])
    const builtin = service.setConfig({ source: 'builtin', builtinId: 'liquid-mica' })
    expect(builtin).toMatchObject({ opacity: 0.61 })
    expect(builtin.mediaRecipes).not.toHaveProperty(['builtin:monolith-meridian'])
    expect(service.setConfig({ mediaPath: image })).toMatchObject({ opacity: 0.36, fit: 'cover', dimOverlay: 0.45 })
  })

  it('follows the pinned upstream migration oracle for source selection and explicit top-level tuning', () => {
    const fixturePath = path.join(fixtureRoot, 'vendor/wallpaper/recipe-store.mjs')
    if (!fs.existsSync(fixturePath)) {
      if (process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1') throw new Error('Pinned fixture required')
      return
    }
    const source = fs.readFileSync(fixturePath)
    expect(createHash('sha256').update(source).digest('hex'))
      .toBe('96c9973ccc6bb1ab0e404ab0531e858469bf2afe3e9f182acc403954532628b4')
    const pinned = require(fixturePath) as { sanitizeStoredConfig: (input: unknown) => any }
    const light = { source: { kind: 'local', path: path.join(directory, 'legacy.png') }, exposure: 0.52, blurPx: 3 }
    for (const dark of [undefined, { source: {} }, { source: { kind: 'builtin', builtinId: 'obsidian-caustics' } },
      { source: { kind: 'builtin', builtinId: 'liquid-mica' } }]) {
      for (const migrated of [false, true]) {
        const input = { schemaVersion: 2, enabled: true, singleSlotMigrated: migrated,
          opacity: 0.41, blurPx: 5, slots: { dark, light } }
        const expected = pinned.sanitizeStoredConfig(input)
        const actual = projectUpstreamWallpaperConfig(input)
        expect(actual.source).toBe(expected.slots.dark.source.kind)
        expect(actual.builtinId).toBe(expected.slots.dark.source.builtinId)
        expect(actual.mediaPath).toBe(expected.slots.dark.source.path)
        expect(actual.opacity).toBe(expected.opacity)
        expect(actual.blurPx).toBe(expected.blurPx)
      }
    }
  })

  it('projects nested dark preset tuples and explicit fields through the normal revisioned write', () => {
    const fixturePath = path.join(fixtureRoot, 'vendor/wallpaper/recipe-store.mjs')
    if (!fs.existsSync(fixturePath) && process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1') throw new Error('Pinned fixture required')
    const oracle = fs.existsSync(fixturePath) ? require(fixturePath) : undefined
    fs.writeFileSync(configPath, JSON.stringify({ source: 'builtin', builtinId: 'liquid-mica', enabled: true }))
    const service = new WallpaperService({ configPath })
    const original = service.getConfig()
    const first = { preset: 'focus', exposure: 0.42, advanced: { zonalSidebarTrans: 0.53 } }
    const direct = { preset: 'airy', blurPx: 7, advanced: { zonalReadingMask: 0.81 } }
    const saved = service.setConfig({ expectedRevision: original.revision,
      slots: { dark: first, light: { preset: 'balanced' } }, slot: 'dark', patch: direct })
    expect(saved).toMatchObject({
      ok: true, preset: 'airy', opacity: 0.56, blurPx: 7, zonalReadingMask: 0.81, zonalSidebarTrans: 0.48,
    })
    if (oracle) {
      const prior = oracle.applySlotPatchObject(oracle.DEFAULT_DARK_SLOT, first, 'dark')
      const expected = oracle.applySlotPatchObject(prior, direct, 'dark')
      expect(saved).toMatchObject({ opacity: expected.exposure, blurPx: expected.blurPx,
        zonalReadingMask: expected.advanced.zonalReadingMask, zonalSidebarTrans: expected.advanced.zonalSidebarTrans })
    }
    expect(service.setConfig({ expectedRevision: original.revision, slots: { dark: { preset: 'focus' } } }))
      .toMatchObject({ ok: false, code: 'settings-conflict' })
    expect(new WallpaperService({ configPath }).getConfig()).toMatchObject({
      preset: 'airy', opacity: 0.56, blurPx: 7, zonalReadingMask: 0.81,
    })
    expect(service.setConfig({ slots: { dark: { source: { kind: 'steam', path: configPath } } } }))
      .toMatchObject({ ok: false, code: 'invalid-wallpaper-source' })
    expect(service.getConfig().revision).toBe(saved.revision)
  })

  it('applies legacy recipe defaults in the upstream source-switch order', () => {
    fs.writeFileSync(configPath, JSON.stringify({ source: 'builtin', builtinId: 'daylight-blinds', enabled: true,
      mediaRecipes: { 'builtin:liquid-mica': { opacity: 0.64, blurPx: 8, customized: true } },
    }))
    const service = new WallpaperService({ configPath })
    const selected = service.setConfig({ slots: { dark: {
      source: { kind: 'builtin', builtinId: 'liquid-mica' }, preset: 'focus',
    } } })
    expect(selected).toMatchObject({ builtinId: 'liquid-mica', preset: 'focus', opacity: 0.64, blurPx: 8,
      zonalReadingMask: 0.92, zonalSidebarTrans: 0.72 })
    expect(service.setConfig({ slot: 'dark', patch: {
      source: { kind: 'builtin', builtinId: 'obsidian-caustics' }, preset: 'airy',
    } })).toMatchObject({ builtinId: 'obsidian-caustics', preset: 'airy', opacity: 0.56, blurPx: 0 })
  })

  it('accepts upstream slotKey, mood and path edits through native validation', () => {
    const mediaPath = path.join(directory, 'legacy-edit.png')
    fs.writeFileSync(mediaPath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVIUAAAAASUVORK5CYII=', 'base64'))
    const service = new WallpaperService({ configPath })
    const selected = service.setConfig({ path: ` ${mediaPath} `, enabled: true, mood: ' focus ' })
    expect(selected).toMatchObject({ ok: true, source: 'local', mediaPath: fs.realpathSync(mediaPath), enabled: true,
      directorMood: 'focus' })
    const tuned = service.setConfig({ slotKey: 'dark', patch: { exposure: 0.72, advanced: { focalMode: 'right' } } })
    expect(tuned).toMatchObject({ ok: true, opacity: 0.72, focalMode: 'right' })
    expect(service.setConfig({ path: path.join(directory, 'missing.png') }).ok).toBe(false)
    expect(service.getConfig().revision).toBe(tuned.revision)
    expect(service.setConfig({ path: '' })).toMatchObject({ ok: true, source: 'builtin', builtinId: 'obsidian-caustics',
      mediaPath: '', enabled: true })
    service.setConfig({ path: mediaPath, enabled: true })
    expect(service.setConfig({ path: mediaPath, mediaPath: '' })).toMatchObject({ source: 'local', mediaPath: '', enabled: false })
  })

  it('uses bounded positional reads on one descriptor, including partial reads', () => {
    const text = JSON.stringify({ source: 'builtin', enabled: true, opacity: 0.59, unused: 'x'.repeat(70_000) })
    fs.writeFileSync(configPath, text)
    const read = fs.readSync.bind(fs)
    const calls: number[] = []
    const spy = vi.spyOn(fs, 'readSync').mockImplementation(((fd, buffer, offset, length, position) => {
      calls.push(fd)
      return read(fd, buffer, offset, Math.min(length, 4096), position)
    }) as typeof fs.readSync)
    const close = vi.spyOn(fs, 'closeSync')
    expect(new WallpaperService({ configPath }).getConfig()).toMatchObject({ enabled: true, opacity: 0.59 })
    expect(spy.mock.calls.length).toBeGreaterThan(1)
    expect(new Set(calls).size).toBe(1)
    expect(close.mock.calls).toEqual([[calls[0]]])
  })

  it.each(['', '{', 'null', '[]', 'false', '"text"'])('retains defaults and original bytes for invalid root %j', text => {
    fs.writeFileSync(configPath, text)
    const service = new WallpaperService({ configPath })
    expect(service.getConfig()).toMatchObject({ ...DEFAULT_WALLPAPER_CONFIG, configLoadError: 'config-unreadable' })
    expect(service.setConfig({ enabled: true, source: 'builtin' })).toMatchObject({ ok: false, code: 'config-unreadable' })
    expect(fs.readFileSync(configPath, 'utf8')).toBe(text)
  })

  it('preserves an oversized existing config on subsequent mutations, and permits explicit disk repair after restart', async () => {
    const bytes = Buffer.alloc(MAX_WALLPAPER_CONFIG_BYTES + 1, 'x')
    fs.writeFileSync(configPath, bytes)
    const service = new WallpaperService({ configPath })
    expect(service.setConfig({ opacity: 0.7 })).toMatchObject({ ok: false, code: 'config-unreadable' })
    await expect(service.handleAction('clear-media')).rejects.toThrow('could not be read')
    expect(fs.readFileSync(configPath)).toEqual(bytes)
    fs.writeFileSync(configPath, '{"source":"builtin","enabled":true,"opacity":0.64}')
    const repaired = new WallpaperService({ configPath })
    expect(repaired.getConfig()).toMatchObject({ enabled: true, opacity: 0.64 })
    expect(repaired.getConfig().configLoadError).toBeUndefined()
    expect(repaired.setConfig({ opacity: 0.56 })).toMatchObject({ ok: true, opacity: 0.56 })
  })

  it('refuses replacement when a valid config becomes corrupt after boot', () => {
    const service = new WallpaperService({ configPath })
    service.setConfig({ source: 'builtin', enabled: true })
    fs.writeFileSync(configPath, '{broken after boot')
    expect(() => service.setConfig({ opacity: 0.72 })).toThrow('Original file preserved')
    expect(fs.readFileSync(configPath, 'utf8')).toBe('{broken after boot')
    expect(service.getConfig()).toMatchObject({ opacity: DEFAULT_WALLPAPER_CONFIG.opacity, configLoadError: 'config-unreadable' })
  })

  it('rejects oversized files before reading and uses the same UTF-8 byte limit for writes', () => {
    const text = ' '.repeat(MAX_WALLPAPER_CONFIG_BYTES + 1)
    fs.writeFileSync(configPath, text)
    const read = vi.spyOn(fs, 'readSync')
    const close = vi.spyOn(fs, 'closeSync')
    expect(new WallpaperService({ configPath }).getConfig()).toMatchObject(DEFAULT_WALLPAPER_CONFIG)
    expect(read).not.toHaveBeenCalled()
    expect(close).toHaveBeenCalledTimes(1)
    expect(() => serializeWallpaperConfig({ value: '汉'.repeat(MAX_WALLPAPER_CONFIG_BYTES / 2) })).toThrow('bytes limit')
    read.mockRestore()
    expect(fs.readFileSync(configPath, 'utf8')).toBe(text)
  })

  it('accepts the exact bound and refuses a directory or hardlinked config', () => {
    const base = '{"enabled":false}'
    fs.writeFileSync(configPath, base + ' '.repeat(MAX_WALLPAPER_CONFIG_BYTES - Buffer.byteLength(base)))
    expect(readWallpaperConfigText(configPath)).toHaveLength(MAX_WALLPAPER_CONFIG_BYTES)
    fs.linkSync(configPath, path.join(directory, 'hardlink.json'))
    expect(() => readWallpaperConfigText(configPath)).toThrow('hardlinked')
    expect(() => readWallpaperConfigText(directory)).toThrow('non-regular')
  })

  it('refuses a linked ancestor without reading its target', () => {
    const actual = path.join(directory, 'real')
    const linked = path.join(directory, 'linked')
    fs.mkdirSync(actual)
    fs.writeFileSync(path.join(actual, 'wallpaper.json'), '{"enabled":true,"source":"builtin"}')
    fs.symlinkSync(actual, linked, process.platform === 'win32' ? 'junction' : 'dir')
    const read = vi.spyOn(fs, 'readSync')
    expect(new WallpaperService({ configPath: path.join(linked, 'wallpaper.json') }).getConfig())
      .toMatchObject(DEFAULT_WALLPAPER_CONFIG)
    expect(read).not.toHaveBeenCalled()
  })

  it.each(['truncate', 'grow', 'replace', 'symlink-swap', 'read-error'] as const)('fails closed and closes the descriptor on %s during load', scenario => {
    fs.writeFileSync(configPath, '{"source":"builtin","enabled":true,"opacity":0.67}')
    const read = fs.readSync.bind(fs)
    const close = vi.spyOn(fs, 'closeSync')
    if (scenario === 'replace') {
      const open = fs.openSync.bind(fs)
      vi.spyOn(fs, 'openSync').mockImplementation(((...args: Parameters<typeof fs.openSync>) => {
        const originalPath = path.join(directory, 'original.json')
        fs.renameSync(configPath, originalPath)
        fs.writeFileSync(configPath, '{"source":"builtin","enabled":true,"opacity":0.67}')
        return open(...args)
      }) as typeof fs.openSync)
    } else if (scenario === 'symlink-swap') {
      const open = fs.openSync.bind(fs)
      const lstat = fs.lstatSync.bind(fs)
      let opened = false
      vi.spyOn(fs, 'openSync').mockImplementation(((...args: Parameters<typeof fs.openSync>) => {
        const fd = open(...args)
        opened = true
        return fd
      }) as typeof fs.openSync)
      vi.spyOn(fs, 'lstatSync').mockImplementation(((filePath: fs.PathLike, ...args: unknown[]) => {
        const stats = (lstat as (...values: unknown[]) => fs.Stats)(filePath, ...args)
        if (opened && path.resolve(String(filePath)) === path.resolve(configPath)) {
          return new Proxy(stats, { get(target, key, receiver) {
            return key === 'isSymbolicLink' ? () => true : Reflect.get(target, key, receiver)
          } })
        }
        return stats
      }) as typeof fs.lstatSync)
    } else {
      vi.spyOn(fs, 'readSync').mockImplementation(((fd, buffer, offset, length, position) => {
        if (scenario === 'read-error') throw new Error('fixture read failed')
        if (scenario === 'truncate') return 0
        fs.appendFileSync(configPath, ' ')
        return read(fd, buffer, offset, length, position)
      }) as typeof fs.readSync)
    }
    expect(new WallpaperService({ configPath }).getConfig()).toMatchObject(DEFAULT_WALLPAPER_CONFIG)
    if (scenario === 'symlink-swap') {
      expect(close).toHaveBeenCalledTimes(1)
      expect(fs.existsSync(configPath)).toBe(true)
    } else expect(close).toHaveBeenCalledTimes(1)
  })
})
