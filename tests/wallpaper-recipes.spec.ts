import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WallpaperService } from '../src/theme/host/wallpaper-service.ts'
import { upstreamLocalArtworkId } from '../src/theme/host/wallpaper-config-file.ts'
import {
  computeMediaKey,
  computeWallpaperMediaKey,
  hasWallpaperRecipeEdits,
  isWallpaperRecipeKey,
  MAX_WALLPAPER_RECIPES,
  normalizeWallpaperRecipeValues,
  resolveWallpaperResetField,
  sanitizeMediaRecipesMap,
  sanitizeRecipeEntry,
  WALLPAPER_RECIPE_DEFAULTS,
  WALLPAPER_SMART_PRESET,
  type WallpaperMediaRecipes,
  type WallpaperRecipeValues,
} from '../src/theme/shared/wallpaper-recipes.ts'

const require = createRequire(import.meta.url)
const upstreamDna = require('../src/theme/client/runtime/wallpaper-upstream/optics-dna.cjs') as {
  computeMediaKey: (source: unknown, theme?: string | boolean) => string
}
const directories: string[] = []
const firstLook: WallpaperRecipeValues = {
  stage: 'island', directorMood: 'focus', depthSandwich: 'off', opacity: 0.63,
  blurPx: 7, focalMode: 'left', selectedSwatchIndex: 2,
}
const secondLook: WallpaperRecipeValues = {
  stage: 'aperture', directorMood: 'immersive', depthSandwich: 'auto', opacity: 0.36,
  blurPx: 2, focalMode: 'right', selectedSwatchIndex: 1,
}

function fixture(pickMediaImpl?: (signal?: AbortSignal) => Promise<string | null>) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-wallpaper-recipes-'))
  directories.push(directory)
  const configPath = path.join(directory, 'wallpaper.json')
  const firstPath = path.join(directory, 'first.png')
  const secondPath = path.join(directory, 'second.png')
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVIUAAAAASUVORK5CYII=', 'base64')
  fs.writeFileSync(firstPath, png)
  fs.writeFileSync(secondPath, png)
  const service = new WallpaperService({ configPath, pickMediaImpl })
  const firstKey = computeWallpaperMediaKey({ source: 'local', mediaPath: fs.realpathSync(firstPath) })
  const secondKey = computeWallpaperMediaKey({ source: 'local', mediaPath: fs.realpathSync(secondPath) })
  return { directory, configPath, firstPath, secondPath, firstKey, secondKey, service }
}

function recipeMap(state: Record<string, unknown>): WallpaperMediaRecipes {
  return state.mediaRecipes as WallpaperMediaRecipes
}

function deferredPick() {
  let resolve!: (value: string | null) => void
  const promise = new Promise<string | null>(yes => { resolve = yes })
  return { promise, resolve }
}

afterEach(() => {
  vi.restoreAllMocks()
  const fixtureRoot = path.resolve(os.tmpdir()) + path.sep
  for (const directory of directories.splice(0)) {
    const resolved = path.resolve(directory)
    if (!resolved.startsWith(fixtureRoot) || !path.basename(resolved).startsWith('prism-wallpaper-recipes-')) {
      throw new Error('Refusing cleanup outside the recipe fixture directory')
    }
    fs.rmSync(resolved, { recursive: true, force: true })
  }
})

describe('portable wallpaper recipe normalization and identity', () => {
  it.each([
    [{ kind: 'builtin', builtinId: 'liquid-mica' }, 'dark'],
    [{ source: { kind: 'builtin', builtinId: ' daylight-blinds ' } }, 'light'],
    [{ kind: 'local', assetId: ' asset-7 ', path: '/ignored.png' }, false],
    [{ kind: 'local', path: ' D:\\Art\\Mixed Case.PNG ' }, 'light'],
    [{ source: { kind: 'local', path: '/Media/Case.PNG' } }, true],
    [{ kind: 'steam', steamId: ' 12345 ' }, 'dark'],
    [{ kind: 'none' }, false],
    [{}, 'light'],
    [null, 'dark'],
  ] as const)('keeps the retained upstream key for %j (%s)', (source, theme) => {
    expect(computeMediaKey(source, theme)).toBe(upstreamDna.computeMediaKey(source, theme))
  })

  it('maps flat native media independently of appearance and feature toggles', () => {
    expect(computeWallpaperMediaKey({ source: 'builtin', builtinId: 'liquid-mica' })).toBe('builtin:liquid-mica')
    expect(computeWallpaperMediaKey({ source: 'local', mediaPath: ' /Media/Art.PNG ' })).toBe('path:/media/art.png')
    expect(computeWallpaperMediaKey({ source: 'local', builtinId: 'liquid-mica', mediaPath: '' })).toBe('')
    expect(computeWallpaperMediaKey({ source: 'https://invalid', mediaPath: '/media/art.png' })).toBe('')
    const f = fixture()
    f.service.setConfig({ source: 'builtin', builtinId: 'obsidian-facets', ...firstLook })
    expect(computeWallpaperMediaKey(f.service.getConfig())).toBe('builtin:obsidian-caustics')
    expect(Object.keys(f.service.getConfig().mediaRecipes)).toEqual(['builtin:obsidian-caustics'])
  })

  it('fills incomplete entries with native defaults and maps upstream exposure without numeric coercion', () => {
    expect(sanitizeRecipeEntry({ stage: 'island', customized: true })).toEqual({
      ...WALLPAPER_RECIPE_DEFAULTS, stage: 'island', customized: true, updatedAt: 0,
    })
    expect(sanitizeRecipeEntry({
      stage: 'constructor', directorMood: ' Focus ', depthSandwich: false, exposure: 0.951,
      blurPx: 9.6, focalMode: 'up', selectedSwatchIndex: 2.9, customized: 'true', updatedAt: -1,
      adaptiveTint: false, enabled: true, unknown: { huge: true },
    })).toEqual({
      stage: 'melt', directorMood: 'focus', depthSandwich: 'off', opacity: 0.95,
      blurPx: 10, focalMode: 'auto', selectedSwatchIndex: 2, customized: false, updatedAt: 0,
    })
    expect(sanitizeRecipeEntry({ opacity: 0.23, exposure: 0.7 })).toMatchObject({ opacity: 0.23 })
    expect(sanitizeRecipeEntry({
      opacity: '0.7', blurPx: null, selectedSwatchIndex: [], customized: {}, updatedAt: '123',
    })).toEqual({ ...WALLPAPER_RECIPE_DEFAULTS, customized: false, updatedAt: 0 })
    expect(sanitizeRecipeEntry({ opacity: -5, blurPx: 200, selectedSwatchIndex: -3, updatedAt: 12.8 }))
      .toMatchObject({ opacity: 0.05, blurPx: 24, selectedSwatchIndex: 0, updatedAt: 12 })
    expect(sanitizeRecipeEntry({ opacity: Infinity, blurPx: NaN, updatedAt: Infinity }))
      .toMatchObject({ opacity: 0.28, blurPx: 4, updatedAt: 0 })
    expect(normalizeWallpaperRecipeValues({ opacity: 'bad', stage: 'bad' }, firstLook)).toEqual(firstLook)
    expect(hasWallpaperRecipeEdits({ opacity: NaN, selectedSwatchIndex: '2' })).toBe(false)
    expect(hasWallpaperRecipeEdits({ stage: 'melt' })).toBe(true)
  })

  it('ignores arrays, prototypes and accessors without invoking supplied code', () => {
    const getter = vi.fn(() => { throw new Error('untrusted getter invoked') })
    const entry = Object.defineProperty({ customized: true }, 'opacity', { enumerable: true, get: getter })
    expect(sanitizeRecipeEntry(entry)).toMatchObject({ opacity: 0.28, customized: true })
    const map = Object.defineProperty({}, 'builtin:liquid-mica', { enumerable: true, get: getter })
    expect(Object.keys(sanitizeMediaRecipesMap(map))).toEqual([])
    expect(sanitizeRecipeEntry(Object.create({ customized: true, stage: 'aperture' }))).toBeNull()
    expect(sanitizeRecipeEntry([])).toBeNull()
    expect(sanitizeRecipeEntry(null)).toBeNull()
    expect(Object.keys(sanitizeMediaRecipesMap(Object.create({ inherited: firstLook })))).toEqual([])
    expect(Object.keys(sanitizeMediaRecipesMap([firstLook]))).toEqual([])
    expect(getter).not.toHaveBeenCalled()
  })

  it('merges null deletions safely, drops malicious keys and detaches every returned entry', () => {
    const previous = { keep: { ...firstLook, customized: true, updatedAt: 3 }, remove: { ...secondLook } }
    const attack = JSON.parse('{"__proto__":{"polluted":true},"constructor":{},"prototype":{},"":{},"  ":{}}')
    const result = sanitizeMediaRecipesMap({
      ...attack, remove: null, keep: { ...secondLook, customized: true, updatedAt: 4 },
      ['x'.repeat(321)]: {}, ['path:bad\u0000']: {}, invalid: [],
    }, previous)
    expect(Object.getPrototypeOf(result)).toBeNull()
    expect(Object.keys(result)).toEqual(['keep'])
    expect(result.keep).toMatchObject(secondLook)
    result.keep.opacity = 0.12
    expect(previous.keep.opacity).toBe(firstLook.opacity)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    for (const key of ['__proto__', 'constructor', 'prototype', '', ' ', 'x'.repeat(321), 'bad\n']) {
      expect(isWallpaperRecipeKey(key)).toBe(false)
    }
  })

  it('bounds merged data by timestamp and retains the latest patch on timestamp ties', () => {
    const entries = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [
      `builtin:item-${i}`, { ...firstLook, customized: true, updatedAt: i },
    ]))
    const result = sanitizeMediaRecipesMap(entries)
    expect(Object.keys(result)).toHaveLength(MAX_WALLPAPER_RECIPES)
    expect(result['builtin:item-35']).toBeUndefined()
    expect(result['builtin:item-36']).toBeDefined()
    const patched = sanitizeMediaRecipesMap({ newest: { ...secondLook, updatedAt: 99 } }, result)
    expect(Object.keys(patched)).toHaveLength(MAX_WALLPAPER_RECIPES)
    expect(patched.newest).toBeDefined()
    expect(patched['builtin:item-36']).toBeUndefined()
    const ties = Object.fromEntries(Array.from({ length: 64 }, (_, i) => [`tie-${i}`, { updatedAt: 7 }]))
    expect(sanitizeMediaRecipesMap({ latest: { updatedAt: 7 } }, ties).latest).toBeDefined()
  })
})

describe('WallpaperService per-media recipe lifecycle', () => {
  it('restores legacy preset tuning after the recipe and keeps explicit changes across reload', () => {
    const f = fixture()
    const original = f.service.setConfig({ mediaPath: f.firstPath, ...firstLook, convOverlay: 0.68 })
    const key = 'builtin:liquid-mica'
    const patched = f.service.setConfig({ expectedRevision: original.revision,
      mediaRecipes: { [key]: { opacity: 0.59, customized: true, focalMode: 'right' } },
      mediaPresets: { [key]: { opacity: 0.43, exposure: 0.67, blurPx: 2, mood: 'focus', stage: 'island',
        fit: 'contain', dimOverlay: 0.22, convOverlay: 0.3, scale: 1.7, sat: 1.1, focalX: 0.72, focalY: 0.25 } },
    })
    const picked = f.service.setConfig({ expectedRevision: patched.revision, source: 'builtin', builtinId: 'liquid-mica' })
    expect(picked).toMatchObject({ ok: true, opacity: 0.67, blurPx: 2, stage: 'island', directorMood: 'focus',
      focalMode: 'right', fit: 'contain', dimOverlay: 0.22, convOverlay: 0.68 })
    expect(picked.mediaPresets).toHaveProperty([key, 'focalX'], 0.72)
    expect(picked.mediaPresets).toHaveProperty([key, 'opacity'], 0.43)
    expect(picked.mediaPresets).toHaveProperty([key, 'exposure'], 0.67)
    expect(picked.mediaPresets).toHaveProperty([key, 'convOverlay'], 0.3)
    expect(picked).toMatchObject({ scale: 1.7, sat: 1.1, focalX: 0.72, focalY: 0.25 })
    const edit = f.service.setConfig({ expectedRevision: picked.revision, opacity: 0.82, directorMood: 'editorial',
      slot: 'dark', patch: { scale: 1.6, focalY: 0.3456 } })
    expect(edit.mediaPresets).toHaveProperty([key, 'opacity'], 0.82)
    expect(edit.mediaPresets).toHaveProperty([key, 'exposure'], 0.82)
    expect(edit.mediaPresets).toHaveProperty([key, 'convOverlay'], 0.3)
    const reopened = new WallpaperService({ configPath: f.configPath })
    expect(reopened.getConfig()).toMatchObject({ opacity: 0.82, blurPx: 2, directorMood: 'editorial', convOverlay: 0.68,
      scale: 1.6, sat: 1.1, focalX: 0.72, focalY: 0.346 })
    expect(reopened.getConfig().mediaPresets).toEqual(edit.mediaPresets)
    expect(reopened.setConfig({ mediaPath: f.firstPath })).not.toHaveProperty('scale')
    expect(reopened.setConfig({ source: 'builtin', builtinId: 'liquid-mica' }))
      .toMatchObject({ opacity: 0.82, directorMood: 'editorial', fit: 'contain', scale: 1.6 })
  })

  it('merges revisioned legacy map patches before selection and keeps other artwork and conversation settings', async () => {
    const f = fixture()
    const original = f.service.setConfig({ mediaPath: f.firstPath, ...firstLook, fit: 'contain', dimOverlay: 0.23, convOverlay: 0.68 })
    const target = 'builtin:liquid-mica'
    const alias = 'builtin:monolith-meridian'
    const unguarded = f.service.setConfig({ mediaRecipes: { [target]: { exposure: 0.73, customized: true } } })
    expect(unguarded).toMatchObject({ ok: false, code: 'settings-conflict', revision: original.revision })
    const added = f.service.setConfig({ expectedRevision: original.revision,
      mediaRecipes: { [alias]: { exposure: 0.73, stage: 'island', customized: true } },
      mediaPresets: { [alias]: { fit: 'contain', dimOverlay: 0.25, convOverlay: 0.3 } },
    })
    expect(added).toMatchObject({ opacity: firstLook.opacity, convOverlay: 0.68 })
    expect(recipeMap(added)[target]).toMatchObject({ opacity: 0.73, stage: 'island', customized: true })
    expect(f.service.setConfig({ expectedRevision: original.revision, mediaRecipes: { [alias]: null } }))
      .toMatchObject({ ok: false, code: 'settings-conflict', revision: added.revision })
    const picked = f.service.setConfig({ expectedRevision: added.revision, source: 'builtin', builtinId: 'liquid-mica', blurPx: 6,
      mediaRecipes: { [alias]: { focalMode: 'right' } }, mediaPresets: { [alias]: { dimOverlay: 0.31 } },
    })
    expect(picked).toMatchObject({ ok: true, opacity: 0.73, stage: 'island', blurPx: 6, focalMode: 'right',
      fit: 'contain', dimOverlay: 0.31, convOverlay: 0.68 })
    expect(recipeMap(picked)[f.firstKey]).toMatchObject(firstLook)
    const reopened = new WallpaperService({ configPath: f.configPath })
    expect(reopened.getConfig()).toMatchObject({ opacity: 0.73, blurPx: 6, fit: 'contain', dimOverlay: 0.31 })
    const reset = reopened.setConfig({ expectedRevision: reopened.getConfig().revision,
      mediaRecipes: { [alias]: null }, mediaPresets: { [alias]: null } })
    expect(recipeMap(reset)[target]).toBeUndefined()
    expect(reset.mediaPresets).not.toHaveProperty([target])
    reopened.setConfig({ mediaPath: f.firstPath })
    expect(reopened.setConfig({ source: 'builtin', builtinId: 'liquid-mica' }))
      .toMatchObject({ opacity: 0.36, blurPx: 0, fit: 'cover', dimOverlay: 0.45, convOverlay: 0.68 })
  })

  it('maps a legacy local hash to the validated active path and applies partial edits without discarding its recipe', () => {
    const f = fixture()
    const before = f.service.setConfig({ mediaPath: f.firstPath, ...firstLook, fit: 'contain', dimOverlay: 0.23 })
    const alias = `local:${upstreamLocalArtworkId(fs.realpathSync(f.firstPath))}`
    const patched = f.service.setConfig({ expectedRevision: before.revision,
      mediaRecipes: { [alias]: { exposure: 0.8, focalMode: 'right' } }, mediaPresets: { [alias]: { dimOverlay: 0.4 } },
    })
    expect(patched).toMatchObject({ ...firstLook, opacity: 0.8, focalMode: 'right', fit: 'contain', dimOverlay: 0.4 })
    expect(recipeMap(patched)[alias]).toBeUndefined()
    expect(patched.mediaPresets).not.toHaveProperty([alias])
    expect(new WallpaperService({ configPath: f.configPath }).getConfig())
      .toMatchObject({ opacity: 0.8, focalMode: 'right', fit: 'contain', dimOverlay: 0.4 })
  })

  it('retains beta.10 zonal preset metadata without presenting a native rendering control', async () => {
    const f = fixture()
    const saved = f.service.setConfig({ source: 'builtin', builtinId: 'liquid-mica', zonalReadingMask: 0.94, zonalSidebarTrans: 0.44 })
    expect(saved).toMatchObject({ zonalReadingMask: 0.94, zonalSidebarTrans: 0.44 })
    expect(resolveWallpaperResetField('zonalReadingMask')).toBe('zonalReadingMask')
    const reset = await f.service.handleAction('reset-optics-field', { field: 'zonalReadingMask', expectedRevision: saved.revision })
    expect(reset).toMatchObject({ ok: true, zonalReadingMask: 0.86, zonalSidebarTrans: 0.44 })
    expect(new WallpaperService({ configPath: f.configPath }).getConfig())
      .toMatchObject({ zonalReadingMask: 0.86, zonalSidebarTrans: 0.44 })
  })

  it('restores explicit fit and dimming for each artwork without changing the global conversation surface', async () => {
    const f = fixture()
    const first = f.service.setConfig({ mediaPath: f.firstPath, fit: 'contain', dimOverlay: 0.3, convOverlay: 0.45 })
    const recent = (first.library as ReturnType<WallpaperService['getConfig']>['library']).recent[0]!
    f.service.setConfig({ mediaPath: f.secondPath, fit: 'cover', dimOverlay: 0.65, convOverlay: 0.7 })
    const reopened = new WallpaperService({ configPath: f.configPath, pickMediaImpl: async () => f.secondPath })
    const selected = await reopened.handleAction('select-recent', { id: recent.id })
    expect(selected).toMatchObject({ fit: 'contain', dimOverlay: 0.3, convOverlay: 0.7, mediaRecipes: {} })
    expect(await reopened.pickMedia()).toMatchObject({ fit: 'cover', dimOverlay: 0.65, convOverlay: 0.7 })
    const reset = reopened.setConfig({ resetRecipeKey: f.secondKey, resetSlotValues: {} })
    expect(reset.mediaPresets).not.toHaveProperty([f.secondKey])
    expect(reset.mediaPresets).toHaveProperty([f.firstKey, 'fit'], 'contain')
    reopened.setConfig({ mediaPath: f.firstPath })
    expect(reopened.setConfig({ mediaPath: f.secondPath })).toMatchObject({ fit: 'cover', dimOverlay: 0.45 })
  })

  it('saves edits, restores the target on local/builtin selection, survives restart, and isolates snapshots', () => {
    const f = fixture()
    const first = f.service.setConfig({ mediaPath: f.firstPath, enabled: true, ...firstLook, adaptiveTint: false })
    expect(first).toMatchObject({ ok: true, opacity: firstLook.opacity, blurPx: firstLook.blurPx, adaptiveTint: false })
    expect(recipeMap(first)[f.firstKey]).toMatchObject({ ...firstLook, customized: true })

    const second = f.service.setConfig({ source: 'local', mediaPath: f.secondPath, enabled: true })
    expect(second).toMatchObject({ mediaPath: fs.realpathSync(f.secondPath), ...WALLPAPER_SMART_PRESET })
    expect(recipeMap(second)[f.secondKey]).toBeUndefined()
    const builtin = f.service.setConfig({ source: 'builtin', builtinId: 'liquid-mica', enabled: true })
    expect(builtin).toMatchObject({ source: 'builtin', builtinId: 'liquid-mica', ...WALLPAPER_SMART_PRESET })
    const backToFirst = f.service.setConfig({ mediaPath: f.firstPath, enabled: true })
    expect(backToFirst).toMatchObject({ source: 'local', opacity: firstLook.opacity, blurPx: firstLook.blurPx, stage: firstLook.stage })
    expect(backToFirst).toMatchObject({ focalMode: firstLook.focalMode, selectedSwatchIndex: firstLook.selectedSwatchIndex })
    expect(backToFirst.adaptiveTint).toBe(false)

    const returned = backToFirst.mediaRecipes as WallpaperMediaRecipes
    returned[f.firstKey]!.opacity = 0.05
    returned['new-key'] = { ...firstLook, customized: true, updatedAt: 1 }
    const again = f.service.getConfig()
    expect(again.mediaRecipes[f.firstKey]!.opacity).toBe(firstLook.opacity)
    expect(again.mediaRecipes['new-key']).toBeUndefined()
    expect(new WallpaperService({ configPath: f.configPath }).getConfig()).toEqual(again)
  })

  it('applies explicit edits after target restoration and does not fabricate a recipe for an untouched new media', () => {
    const f = fixture()
    f.service.setConfig({ mediaPath: f.firstPath, enabled: true, ...firstLook })
    const switched = f.service.setConfig({ mediaPath: f.secondPath, enabled: true, stage: 'melt', opacity: 0.71 })
    expect(switched).toMatchObject({ stage: 'melt', opacity: 0.71, blurPx: 0, focalMode: 'auto' })
    expect(recipeMap(switched)[f.secondKey]).toMatchObject({ stage: 'melt', opacity: 0.71, customized: true })

    const noRecipeFixture = fixture()
    const initial = noRecipeFixture.service.setConfig({ mediaPath: noRecipeFixture.firstPath, enabled: true })
    expect(recipeMap(initial)[noRecipeFixture.firstKey]).toBeUndefined()
    expect(initial.opacity).toBe(WALLPAPER_RECIPE_DEFAULTS.opacity)
    expect(initial.mediaRecipes).not.toBe(noRecipeFixture.service.getConfig().mediaRecipes)
  })

  it('resets only the current key, accepts the upstream exposure alias, and removes customization', () => {
    const f = fixture()
    f.service.setConfig({ mediaPath: f.firstPath, enabled: true, ...firstLook })
    const second = f.service.setConfig({ mediaPath: f.secondPath, enabled: true, ...secondLook })
    expect(second).toMatchObject({ stage: secondLook.stage, opacity: secondLook.opacity })
    const rejected = f.service.setConfig({ resetRecipeKey: f.firstKey, resetSlotValues: { exposure: 0.2, blurPx: 0 } })
    expect(rejected).toMatchObject({ ok: false, code: 'invalid-recipe-reset' })
    expect(recipeMap(f.service.getConfig())[f.secondKey]).toMatchObject({ customized: true })

    const reset = f.service.setConfig({
      resetRecipeKey: f.secondKey,
      resetSlotValues: {
        stage: 'melt', directorMood: 'auto', exposure: 0.22, blurPx: 0,
        advanced: { focalMode: 'center', depthSandwich: 'auto', selectedSwatchIndex: 0 },
      },
    })
    expect(reset).toMatchObject({ stage: 'melt', directorMood: 'auto', opacity: 0.22, blurPx: 0, focalMode: 'center', depthSandwich: 'auto', selectedSwatchIndex: 0 })
    expect(recipeMap(reset)[f.secondKey]).toBeUndefined()
    expect(new WallpaperService({ configPath: f.configPath }).getConfig().mediaRecipes[f.secondKey]).toBeUndefined()
  })

  it('resets one field and then purges an artwork preset without editing another artwork or the conversation surface', async () => {
    const f = fixture()
    f.service.setConfig({ mediaPath: f.firstPath, enabled: true, ...firstLook, fit: 'contain' })
    const first = f.service.getConfig()
    const before = f.service.setConfig({ mediaPath: f.secondPath, ...secondLook, fit: 'contain', dimOverlay: 0.21, convOverlay: 0.71 })
    const invalid = await f.service.handleAction('reset-optics-field', { field: 'wp.source' })
    expect(invalid.code).toBe('invalid-optics-field')
    expect(await f.service.handleAction('reset-media-preset', { expectedMediaKey: f.firstKey }))
      .toMatchObject({ ok: false, code: 'settings-conflict', revision: before.revision })
    expect(await f.service.handleAction('reset-media-preset', { expectedRevision: first.revision }))
      .toMatchObject({ ok: false, code: 'settings-conflict', revision: before.revision })

    f.service.setConfig({ brandResonance: false })
    const brandBefore = f.service.getConfig()
    const brandReset = await f.service.handleAction('reset-optics-field', {
      field: 'advanced.brandResonance', expectedMediaKey: f.secondKey, expectedRevision: brandBefore.revision,
    })
    expect(brandReset).toMatchObject({ ok: true, brandResonance: true, adaptiveTint: true, stage: secondLook.stage })

    const field = await f.service.handleAction('reset-optics-field', { field: 'wp.exposure', expectedRevision: brandReset.revision })
    expect(field).toMatchObject({ ok: true, opacity: 0.36, fit: 'contain', blurPx: secondLook.blurPx, dimOverlay: 0.21 })
    const reset = await f.service.handleAction('reset-media-preset', { expectedMediaKey: f.secondKey, expectedRevision: field.revision })
    expect(reset).toMatchObject({ ok: true, ...WALLPAPER_SMART_PRESET, mediaPath: fs.realpathSync(f.secondPath), enabled: true, convOverlay: 0.71, removed: true })
    expect(reset.mediaPresets).not.toHaveProperty([f.secondKey])
    expect(reset.mediaRecipes).not.toHaveProperty([f.secondKey])
    expect(reset.mediaPresets).toHaveProperty([f.firstKey, 'fit'], 'contain')
    expect(recipeMap(reset)[f.firstKey]).toEqual(first.mediaRecipes[f.firstKey])
    const reopened = new WallpaperService({ configPath: f.configPath })
    expect(reopened.getConfig()).toMatchObject({ revision: reset.revision, convOverlay: 0.71, ...WALLPAPER_SMART_PRESET })
    expect(await reopened.handleAction('reset-media-preset', { mediaKey: f.firstKey, expectedRevision: reset.revision }))
      .toMatchObject({ ok: true, removed: true, mediaPath: fs.realpathSync(f.secondPath), ...WALLPAPER_SMART_PRESET })
  })

  it('keeps revision, memory, disk and picker ownership intact when an atomic recipe save fails', async () => {
    const picks: Array<ReturnType<typeof deferredPick>> = []
    const f = fixture(() => {
      const pick = deferredPick()
      picks.push(pick)
      return pick.promise
    })
    const initial = f.service.setConfig({ mediaPath: f.firstPath, enabled: true, ...firstLook })
    const before = f.service.getConfig()
    const bytes = fs.readFileSync(f.configPath, 'utf8')
    const rename = vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw new Error('recipe disk unavailable') })
    expect(() => f.service.setConfig({ opacity: 0.74, blurPx: 12, expectedRevision: initial.revision })).toThrow('recipe disk unavailable')
    expect(f.service.getConfig()).toEqual(before)
    expect(fs.readFileSync(f.configPath, 'utf8')).toBe(bytes)
    expect(fs.readdirSync(f.directory).filter(name => name.endsWith('.tmp'))).toEqual([])
    expect(new WallpaperService({ configPath: f.configPath }).getConfig()).toEqual(before)
    rename.mockRestore()

    const firstPicker = f.service.pickMedia()
    const secondPicker = f.service.pickMedia()
    picks[0]!.resolve(f.secondPath)
    expect(await firstPicker).toMatchObject({ ok: false, cancelled: true, reason: 'superseded' })
    picks[1]!.resolve(f.secondPath)
    expect(await secondPicker).toMatchObject({ ok: true, mediaPath: fs.realpathSync(f.secondPath) })
    expect(f.service.getConfig().mediaPath).toBe(fs.realpathSync(f.secondPath))
  })
})
