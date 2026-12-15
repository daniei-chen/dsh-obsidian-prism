import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WallpaperLiveSceneHost } from '../src/theme/host/wallpaper-live-scene.ts'
import { validateWallpaperMediaPath, WallpaperService } from '../src/theme/host/wallpaper-service.ts'
import { inspectWorkshopEntry, readSavedWorkshopSceneCover } from '../src/theme/host/wallpaper-workshop.ts'

const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
const webm = Buffer.from('1a45dfa3', 'hex')
const fixture = fileURLToPath(new URL('../.artifacts/upstream-prism-audit/vendor/wallpaper/', import.meta.url))
const optionalFixtureMissing = !fs.existsSync(fixture) && process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE !== '1'

function upstream(file: string, digest: string) {
  const source = path.join(fixture, file)
  expect(createHash('sha256').update(fs.readFileSync(source)).digest('hex')).toBe(digest)
  return createRequire(import.meta.url)(source)
}

const temp = fs.realpathSync(os.tmpdir())
let directory: string
let root: string
let service: WallpaperService

beforeEach(async () => {
  vi.spyOn(WallpaperLiveSceneHost.prototype, 'configured', 'get').mockReturnValue(false)
  directory = fs.mkdtempSync(path.join(temp, 'prism-slot-selection-'))
  root = path.join(directory, '431960')
  fs.mkdirSync(root)
  service = new WallpaperService({ configPath: path.join(directory, 'wallpaper.json') })
  expect(await service.handleAction('authorize-steam', { path: root })).toMatchObject({ ok: true, steamRoot: root })
})

afterEach(() => {
  vi.restoreAllMocks()
  if (fs.realpathSync(directory) !== directory || path.dirname(directory) !== temp) throw new Error('Unexpected fixture path')
  fs.rmSync(directory, { recursive: true })
})

function project(id: string, data: Record<string, unknown>) {
  const folder = path.join(root, id)
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(path.join(folder, 'project.json'), '\uFEFF' + JSON.stringify(data))
  return folder
}

async function scan() {
  const catalog = await service.handleAction('scan-steam', { root })
  expect(catalog.ok).toBe(true)
  const select = (id: string, options = {}) => service.handleAction('select-steam', { root, version: catalog.version, id, ...options })
  return { items: catalog.items, select }
}

describe('Workshop slot selection', () => {
  it('uses exact keys first and keeps a normalized scene identity across scan, selection and saved cover lookup', async () => {
    const scene = project('101', { Type: 'video', type: ' ScEnE ', FILE: 'scene.pkg', Preview: 'poster.png', Title: 'old', title: 'Sky' })
    const poster = path.join(scene, 'poster.png')
    fs.writeFileSync(poster, png)
    fs.writeFileSync(path.join(scene, 'scene.pkg'), 'scene')
    fs.writeFileSync(path.join(project('102', { TYPE: 'scene', type: 'web' }), 'preview.png'), png)
    const { items, select } = await scan()
    expect(items).toMatchObject([{ id: '101', title: 'Sky', kind: 'scene' }])
    expect(await select('101', { autoEnable: false, preferBaked: true })).toMatchObject({
      ok: true, enabled: false, steamSceneId: '101', mediaType: 'image', mediaPath: poster,
    })
    expect(readSavedWorkshopSceneCover(root, '101', validateWallpaperMediaPath)).toBe(poster)
    expect(await select('102')).toMatchObject({ ok: false, code: 'steam-item-unavailable' })
  })

  it('keeps a valid scene source first, then recovers a moved poster from the current project without a rescan', async () => {
    const scene = project('201', { type: 'scene', file: 'scene.pkg', preview: 'first.png' })
    const first = path.join(scene, 'first.png')
    fs.writeFileSync(first, png)
    fs.writeFileSync(path.join(scene, 'scene.pkg'), 'scene')
    fs.writeFileSync(path.join(scene, 'preview.png'), png)
    const { select } = await scan()
    project('201', { type: 'scene', file: 'scene.pkg', preview: 'images\\second.png' })
    fs.mkdirSync(path.join(scene, 'images'))
    const second = path.join(scene, 'images', 'second.png')
    fs.writeFileSync(second, png)
    expect(await select('201')).toMatchObject({ ok: true, mediaPath: first, steamSceneId: '201' })
    fs.unlinkSync(first)
    const selected = await select('201', { autoEnable: false })
    expect(selected).toMatchObject({ ok: true, enabled: true, mediaPath: second, steamSceneId: '201', mediaType: 'image' })
    expect(await service.getMediaBlob(undefined, first)).toMatchObject({ ok: false, code: 'media-path-mismatch' })
    expect(await service.getMediaBlob(undefined, second)).toMatchObject({ ok: true, base64: png.toString('base64') })
  })

  it('prefers video, then uses a playable cover for a broken video and keeps the artwork on recent selection', async () => {
    const item = project('301', { type: 'video', File: 'other.webm', file: 'loop.webm', preview: 'cover.png' })
    const loop = path.join(item, 'loop.webm')
    const cover = path.join(item, 'cover.png')
    fs.writeFileSync(loop, webm)
    fs.writeFileSync(cover, png)
    const { select } = await scan()
    expect(await select('301', { autoEnable: false })).toMatchObject({ enabled: false, mediaType: 'video', mediaPath: loop })
    fs.writeFileSync(loop, 'broken video')
    const selected = await select('301')
    expect(selected).toMatchObject({ ok: true, mediaPath: cover, mediaType: 'image', steamArtworkId: '301', enabled: true })
    service.setConfig({ source: 'builtin' })
    expect(await service.handleAction('select-recent', { id: selected.activeRecentId, autoEnable: false }))
      .toMatchObject({ ok: true, mediaPath: cover, mediaType: 'image', steamArtworkId: '301', enabled: true })
  })

  it('keeps thumbnails image-only when the project supplies a replacement video and an invalid preview', async () => {
    const item = project('302', { type: 'video', file: 'loop.webm', preview: 'cover.png' })
    fs.writeFileSync(path.join(item, 'loop.webm'), webm)
    fs.writeFileSync(path.join(item, 'cover.png'), png)
    const entry = await inspectWorkshopEntry(item, '302', new AbortController().signal, validateWallpaperMediaPath)
    fs.renameSync(path.join(item, 'loop.webm'), path.join(item, 'new.webm'))
    fs.unlinkSync(path.join(item, 'cover.png'))
    project('302', { type: 'video', file: 'new.webm', preview: 'new.webm' })
    expect(entry?.mediaPath).toBe(path.join(item, 'new.webm'))
    expect(entry?.previewPath).toBeUndefined()
    fs.writeFileSync(path.join(item, 'preview.png'), png)
    expect(entry?.previewPath).toBe(path.join(item, 'preview.png'))
  })

  it('retries a video after losing a cover-only source without using a linked replacement image', async () => {
    const item = project('303', { type: 'video', file: 'clip.webm' })
    const cover = path.join(item, 'preview.png')
    const clip = path.join(item, 'clip.webm')
    const outside = path.join(root, 'other.png')
    fs.writeFileSync(cover, png)
    fs.writeFileSync(outside, png)
    const { items, select } = await scan()
    expect(items).toMatchObject([{ id: '303', kind: 'cover' }])
    fs.unlinkSync(cover)
    fs.linkSync(outside, cover)
    expect(await select('303')).toMatchObject({ ok: false })
    fs.writeFileSync(clip, webm)
    expect(await select('303')).toMatchObject({ ok: true, mediaType: 'video', mediaPath: clip, steamArtworkId: '303' })
  })

  it('rejects mismatched IDs and preserves the active wallpaper when all same-item candidates fail', async () => {
    const other = project('401', { type: 'video', file: 'loop.webm' })
    fs.writeFileSync(path.join(other, 'loop.webm'), webm)
    fs.writeFileSync(path.join(other, 'cover.png'), png)
    const item = project('402', { type: 'scene' })
    fs.writeFileSync(path.join(item, 'preview.png'), png)
    const { select } = await scan()
    const previous = await select('401')
    expect(previous.ok).toBe(true)
    const saved = fs.readFileSync(path.join(directory, 'wallpaper.json'))
    await expect(inspectWorkshopEntry(other, '402', new AbortController().signal, validateWallpaperMediaPath)).resolves.toBeUndefined()
    fs.unlinkSync(path.join(item, 'preview.png'))
    project('402', { type: 'scene', preview: '..\\401\\cover.png' })
    expect(await select('402')).toMatchObject({ ok: false })
    project('402', { type: 'web', preview: 'new.png' })
    fs.writeFileSync(path.join(item, 'new.png'), png)
    expect(await select('402')).toMatchObject({ ok: false })
    expect(service.getConfig()).toMatchObject({ mediaPath: previous.mediaPath, revision: previous.revision })
    expect(fs.readFileSync(path.join(directory, 'wallpaper.json'))).toEqual(saved)
  })

  it.skipIf(optionalFixtureMissing)('matches the pinned selection of a video or its cover with auto-enable off', async () => {
    const { createSteamSelectionService } = upstream('steam-selection.mjs',
      '5ec5608be8e4c8ec16112cee866f89e4059e741248809cd2a4bf111179c172da')
    const item = project('501', { type: 'video', file: 'loop.webm' })
    const loop = path.join(item, 'loop.webm')
    const preview = path.join(item, 'preview.png')
    fs.writeFileSync(preview, png)
    fs.writeFileSync(loop, webm)
    const { select } = await scan()
    const { resolveAuthorizedSteamItem } = createRequire(import.meta.url)(path.join(fixture, 'steam-connector.mjs'))
    const oracle = createSteamSelectionService({
      getConfig: () => ({ enabled: false, steam: { authorizedRoot: root } }), getSteamCache: () => ({ root: '' }),
      getWorkshopId: () => '501', getValidateOpts: () => ({}), resolveItem: resolveAuthorizedSteamItem,
      bumpSwitchEpoch: () => 1, getSwitchEpoch: () => 1, enqueueWrite: (write: () => unknown) => write(),
      getActiveTheme: () => 'dark', getLiveSceneState: () => null, savePatchUnlocked: (patch: unknown) => ({ patch }),
    })
    for (const coverOnly of [false, true]) {
      if (coverOnly) fs.unlinkSync(loop)
      const expected = await oracle.selectSteamItem({ autoEnable: false })
      expect(expected.coverOnly).toBe(coverOnly)
      expect(await select('501', { autoEnable: false })).toMatchObject({ ok: true, enabled: expected.patch.enabled,
        mediaType: expected.coverOnly ? 'image' : 'video', mediaPath: expected.patch.slots.dark.source.path })
    }
  })

  it.skipIf(optionalFixtureMissing)('matches the pinned slot resolver when a scene image is missing or outside its item', async () => {
    const { createSlotMediaResolver } = upstream('slot-media-resolver.mjs',
      '09a1fef609a25aa9534d968e775d482bcd08b924873300169e1737e5d91953ea')
    const scene = project('502', { type: 'scene', file: 'scene.pkg', preview: 'old.png' })
    fs.writeFileSync(path.join(scene, 'scene.pkg'), 'scene')
    const old = path.join(scene, 'old.png')
    fs.writeFileSync(old, png)
    const outside = path.join(root, 'other.png')
    fs.writeFileSync(outside, png)
    const { select } = await scan()
    fs.unlinkSync(old)
    const next = path.join(scene, 'preview.png')
    fs.writeFileSync(next, png)
    const oracle = createSlotMediaResolver({
      getConfig: () => ({ steam: { authorizedRoot: root } }), getSteamCache: () => ({ root: '' }),
      validateOpts: {}, isPathUnderRenderedCache: () => false, fail: (code: string) => ({ ok: false, code }),
    })
    for (const sourcePath of [old, outside]) {
      const expected = oracle.validateSlotSource({ source: { kind: 'steam', steamId: '502', path: sourcePath, mediaType: 'scene' } })
      expect(expected).toMatchObject({ ok: true, media: { realPath: next, scenePendingBake: true } })
      expect(await select('502', { preferBaked: true, mediaPath: sourcePath })).toMatchObject({ ok: true,
        mediaPath: expected.media.realPath, mediaType: expected.media.mediaType, steamSceneId: expected.media.sceneId })
    }
  })
})
