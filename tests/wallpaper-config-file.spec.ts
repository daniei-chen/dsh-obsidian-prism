import fs from 'node:fs'
import { createHash } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_WALLPAPER_CONFIG_BYTES, projectUpstreamLocalArtworkMaps, projectUpstreamWallpaperConfig, readWallpaperConfigText, serializeWallpaperConfig } from '../src/theme/host/wallpaper-config-file.ts'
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
    expect(new WallpaperService({ configPath }).getConfig()).toMatchObject(DEFAULT_WALLPAPER_CONFIG)
    expect(fs.readFileSync(configPath, 'utf8')).toBe(text)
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
