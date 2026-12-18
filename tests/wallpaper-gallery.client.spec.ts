import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { WallpaperService } from '../src/theme/host/wallpaper-service.ts'
import { isDefaultSteamWorkshopPath } from '../src/theme/host/wallpaper-workshop.ts'
import { isSensitivePath } from '../src/theme/host/path-guard.ts'
import { parseSteamLibraryFoldersForApp } from '../src/theme/host/wallpaper-upstream/steam-vdf.mjs'

const directories: string[] = []

function fixtureDirectory(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-wallpaper-gallery-'))
  directories.push(directory)
  return directory
}

function writePng(filePath: string): void {
  fs.writeFileSync(filePath, Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]))
}

afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

describe('portable wallpaper gallery persistence', () => {
  it('loads authorized Workshop videos and scene covers, then applies them through the local media owner', async () => {
    const directory = fixtureDirectory()
    const configPath = path.join(directory, 'wallpaper.json')
    const workshop = path.join(directory, 'steamapps', 'workshop', 'content', '431960')
    const item = (id: string, project: Record<string, unknown>) => {
      const folder = path.join(workshop, id)
      fs.mkdirSync(folder, { recursive: true })
      fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify(project))
      return folder
    }
    const video = item('1234', { Type: 'video', File: 'media\\loop.webm', Title: 'Quiet sky', Tags: ['Aurora'] })
    fs.mkdirSync(path.join(video, 'media'))
    fs.writeFileSync(path.join(video, 'media', 'loop.webm'), Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
    writePng(path.join(video, 'preview.png'))
    const scene = item('1235', { type: 'scene', title: 'Blue mountains', preview: 'poster.png' })
    writePng(path.join(scene, 'poster.png'))
    const web = item('1236', { type: 'web', file: 'index.html' })
    writePng(path.join(web, 'preview.png'))
    item('1237', { type: 'video', file: '../1234/media/loop.webm', preview: '../1235/poster.png' })
    const linked = path.join(workshop, '1238')
    fs.symlinkSync(video, linked, process.platform === 'win32' ? 'junction' : 'dir')
    const service = new WallpaperService({ configPath })
    expect(await service.handleAction('scan-steam', { root: workshop })).toMatchObject({ ok: false, code: 'steam-not-authorized' })
    const authorized = await service.handleAction('authorize-steam', { path: workshop })
    expect(authorized).toMatchObject({ ok: true, steamRoot: fs.realpathSync(workshop) })
    const root = authorized.steamRoot
    const presetKey = 'steam:1234'
    const seeded = service.setConfig({ expectedRevision: authorized.revision, steam: { filter: ' scene ' },
      mediaPresets: { [presetKey]: { opacity: 0.5, exposure: 0.71, fit: 'contain', convOverlay: null, updatedAt: 2 } },
      mediaRecipes: { [presetKey]: { blurPx: 6, customized: true } },
    })
    expect(seeded).toMatchObject({ steamFilter: 'scene' })
    const catalog = await service.handleAction('scan-steam', { root })
    expect(catalog).toMatchObject({
      ok: true, root, filter: 'scene', items: [
        { id: '1234', title: 'Quiet sky', kind: 'video', tags: ['Aurora'], hasPreview: true },
        { id: '1235', title: 'Blue mountains', kind: 'scene', tags: [], hasPreview: true },
      ],
    })
    expect(catalog.items).toEqual([
      expect.objectContaining({
        id: '1234', declaredType: 'video', playable: true, coverOnly: false, previewExt: '.png', sizeBytes: 4,
      }),
      expect.objectContaining({
        id: '1235', declaredType: 'scene', playable: false, coverOnly: false, previewExt: '.png', sizeBytes: 16,
      }),
    ])
    expect(catalog.stats).toEqual({
      total: 2, video: 1, scene: 1, web: 1, filtered: 3, scannedDirs: 4, candidateCount: 5,
      playable: 1, coverOnly: 0, truncated: false,
      rejected: {
        'not-a-directory': 0, symlink: 1, 'outside-root': 1, unreadable: 0, 'project-unreadable': 0,
        'project-invalid': 0, 'unsupported-type': 1, 'declared-type-mismatch': 0, 'missing-media': 0,
        'invalid-preview': 0, 'invalid-video': 0,
      },
    })
    expect(JSON.stringify(catalog.items)).not.toMatch(/loop\.webm|poster\.png|project\.json/)
    expect(JSON.stringify(catalog.stats)).not.toContain(workshop)
    expect(await service.handleAction('select-steam', { root, id: '1236', version: catalog.version }))
      .toMatchObject({ ok: false, code: 'steam-item-unavailable' })
    expect(await service.handleAction('select-steam', { root, id: '1234', version: catalog.version, expectedRevision: 'stale' }))
      .toMatchObject({ ok: false, code: 'settings-conflict' })
    const selected = await service.handleAction('select-steam', { root, id: '1234', version: catalog.version, expectedRevision: seeded.revision })
    expect(selected).toMatchObject({
      ok: true, source: 'local', enabled: true, mediaType: 'video', steamArtworkId: '1234', steamSceneId: '',
      opacity: 0.71, blurPx: 6, fit: 'contain',
      library: { recent: [{ name: 'Quiet sky', kind: 'video', steamArtworkId: '1234' }] },
    })
    const reloaded = new WallpaperService({ configPath })
    expect(reloaded.getConfig()).toMatchObject({ steamRoot: root, steamArtworkId: '1234',
      mediaPath: selected.mediaPath, opacity: 0.71, steamFilter: 'scene' })
    expect(await reloaded.handleAction('get-steam')).toMatchObject({ items: [], filter: 'scene' })
    reloaded.setConfig({ source: 'builtin' })
    expect(await reloaded.handleAction('select-recent', { id: selected.activeRecentId }))
      .toMatchObject({ steamArtworkId: '1234', mediaPath: selected.mediaPath, opacity: 0.71, blurPx: 6 })
    expect(await reloaded.handleAction('reset-media-preset', { expectedMediaKey: presetKey }))
      .toMatchObject({ ok: true, mediaKey: presetKey, opacity: 0.36, removed: true })
    expect(reloaded.getConfig().mediaPresets).not.toHaveProperty([presetKey])
    const disconnected = await reloaded.handleAction('authorize-steam', {
      path: '', expectedRevision: reloaded.getConfig().revision,
    })
    expect(disconnected).toMatchObject({ ok: true, steamRoot: '', steamArtworkId: '', mediaPath: selected.mediaPath })
    expect(await reloaded.handleAction('get-steam')).toMatchObject({ root: '', items: [] })
  })

  it('marks preview-only videos as cover-only, keeps scene covers image-only, and fails closed after declaration changes', async () => {
    const directory = fixtureDirectory()
    const configPath = path.join(directory, 'wallpaper.json')
    const workshop = path.join(directory, 'library', '431960')
    const createItem = (id: string, project: Record<string, unknown>) => {
      const folder = path.join(workshop, id)
      fs.mkdirSync(folder, { recursive: true })
      fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify(project))
      return folder
    }
    const video = createItem('2101', { type: 'video', file: 'clip.webm', preview: 'poster.png' })
    const videoPoster = path.join(video, 'poster.png')
    const videoClip = path.join(video, 'clip.webm')
    writePng(videoPoster)
    const scene = createItem('2102', { type: 'scene', file: 'scene.pkg', preview: 'poster.png' })
    const scenePoster = path.join(scene, 'poster.png')
    writePng(scenePoster)
    fs.writeFileSync(path.join(scene, 'scene.pkg'), 'scene')

    const service = new WallpaperService({ configPath })
    const authorized = await service.handleAction('authorize-steam', { path: workshop })
    const root = authorized.steamRoot as string
    const first = await service.handleAction('scan-steam', { root })
    const firstVersion = first.version as number
    expect(first.items).toMatchObject([
      {
        id: '2101', kind: 'cover', declaredType: 'video', playable: false, coverOnly: true,
        previewExt: '.png', sizeBytes: 16,
      },
      {
        id: '2102', kind: 'scene', declaredType: 'scene', playable: false, coverOnly: false,
        previewExt: '.png', sizeBytes: 16,
      },
    ])

    expect(await service.handleAction('select-steam', { root, version: firstVersion, id: '2101', autoEnable: false }))
      .toMatchObject({
        ok: true, mediaType: 'image', coverOnly: true, mediaPath: videoPoster, steamArtworkId: '2101',
      })
    const selectedScene = await service.handleAction('select-steam', {
      root, version: firstVersion, id: '2102', preferBaked: true,
    })
    expect(selectedScene).toMatchObject({
      ok: true, mediaType: 'image', steamSceneId: '2102', mediaPath: scenePoster,
    })
    expect(selectedScene).not.toHaveProperty('coverOnly')

    fs.writeFileSync(videoClip, Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
    expect(await service.handleAction('select-steam', { root, version: firstVersion, id: '2101' }))
      .toMatchObject({
        ok: true, mediaType: 'video', coverOnly: false, mediaPath: videoClip, steamArtworkId: '2101',
      })

    fs.unlinkSync(videoPoster)
    fs.writeFileSync(path.join(video, 'project.json'),
      JSON.stringify({ type: 'video', file: 'clip.webm', preview: 'clip.webm' }))
    const second = await service.handleAction('scan-steam', { root })
    const secondVersion = second.version as number
    expect(second.items).toMatchObject([
      {
        id: '2101', kind: 'video', declaredType: 'video', playable: true, coverOnly: false,
        hasPreview: false, previewExt: '',
      },
      { id: '2102', kind: 'scene', declaredType: 'scene', playable: false, coverOnly: false },
    ])
    expect(JSON.stringify(second.items)).not.toContain('clip.webm')

    fs.writeFileSync(path.join(scene, 'project.json'), JSON.stringify({ type: 'web', preview: 'poster.png' }))
    expect(await service.handleAction('select-steam', {
      root, version: secondVersion, id: '2102', preferBaked: true,
    })).toMatchObject({ ok: false })
    expect(service.getConfig()).toMatchObject({ mediaPath: videoClip, source: 'local' })
  })

  it('discards a scan that loses its authorized folder before publishing and requires a fresh catalog version', async () => {
    const directory = fixtureDirectory()
    const service = new WallpaperService({ configPath: path.join(directory, 'wallpaper.json') })
    const workshop = path.join(directory, 'Workshop')
    const item = path.join(workshop, '4711')
    fs.mkdirSync(item, { recursive: true })
    fs.writeFileSync(path.join(item, 'project.json'), JSON.stringify({ type: 'scene' }))
    writePng(path.join(item, 'preview.png'))
    const connected = await service.handleAction('authorize-steam', { path: workshop })
    const root = connected.steamRoot
    const running = service.handleAction('scan-steam', { root })
    await service.handleAction('authorize-steam', { path: '' })
    await expect(running).resolves.toMatchObject({ ok: false, code: 'steam-scan-cancelled' })
    expect(await service.handleAction('get-steam')).toMatchObject({ root: '', items: [] })
    await service.handleAction('authorize-steam', { path: workshop })
    const earlier = await service.handleAction('scan-steam', { root })
    const current = await service.handleAction('scan-steam', { root })
    expect(await service.handleAction('select-steam', { root, id: '4711', version: earlier.version }))
      .toMatchObject({ ok: false, code: 'steam-item-unavailable' })
    expect(await service.handleAction('select-steam', { root, id: '4711', version: current.version, autoEnable: false }))
      .toMatchObject({ ok: true, enabled: false, mediaType: 'image' })
  })

  it('limits default-install discovery and media to Steam metadata and Wallpaper Engine Workshop content', () => {
    const vdf = '"libraryfolders"\n{\n"0"\n{\n"path" "C:\\\\Program Files (x86)\\\\Steam"\n"apps"\n{\n"431960" "123"\n}\n}\n"1" "D:\\\\SteamLibrary"\n}'
    expect(parseSteamLibraryFoldersForApp(vdf)).toEqual({
      allRoots: ['C:\\Program Files (x86)\\Steam', 'D:\\SteamLibrary'],
      matchedRoots: ['C:\\Program Files (x86)\\Steam'],
    })
    const defaultItem = 'C:\\Program Files (x86)\\Steam\\steamapps\\workshop\\content\\431960\\1234\\video.webm'
    expect(isDefaultSteamWorkshopPath(defaultItem)).toBe(true)
    expect(isSensitivePath(defaultItem)).toBe(true)
    expect(isSensitivePath(defaultItem, { allowProgramFiles: true })).toBe(false)
    expect(isDefaultSteamWorkshopPath(defaultItem.replace('431960', '432000'))).toBe(false)
    expect(isDefaultSteamWorkshopPath(defaultItem.replace('1234', '1234\\..\\00'))).toBe(false)
    expect(isSensitivePath(defaultItem.replace('video.webm', '.ssh\\video.webm'), { allowProgramFiles: true })).toBe(true)
  })

  it('records local selections, toggles favorites, removes with undo, restores, and reloads', async () => {
    const directory = fixtureDirectory()
    const configPath = path.join(directory, 'wallpaper.json')
    const mediaPath = path.join(directory, 'gallery.png')
    writePng(mediaPath)
    const service = new WallpaperService({ configPath })

    const selected = service.setConfig({ mediaPath, enabled: true })
    expect(selected).toMatchObject({ ok: true, enabled: true, source: 'local' })
    const selectedLibrary = selected.library as { recent: Array<{ id: string; path: string; kind: string }>; favorites: string[] }
    expect(selectedLibrary.recent).toHaveLength(1)
    const entry = selectedLibrary.recent[0]
    expect(entry).toMatchObject({ path: fs.realpathSync(mediaPath), kind: 'image' })
    expect(entry.id).toMatch(/^recent-[a-f0-9]{24}$/)

    const library = await service.handleAction('get-library')
    expect(library).toMatchObject({ ok: true, library: selectedLibrary })

    const favoriteKey = `recent:${entry.id}`
    const favorited = await service.handleAction('toggle-favorite', {
      key: favoriteKey,
      expectedRevision: selected.revision,
    })
    expect(favorited).toMatchObject({ ok: true, key: favoriteKey, favorited: true })
    expect((favorited.library as typeof selectedLibrary).favorites).toContain(favoriteKey)

    const removed = await service.handleAction('remove-recent', {
      id: entry.id,
      expectedRevision: favorited.revision,
    })
    expect(removed).toMatchObject({ ok: true, id: entry.id, removed: true })
    expect(removed.undoToken).toEqual(expect.any(String))
    expect((removed.library as typeof selectedLibrary).recent).toHaveLength(0)

    const restored = await service.handleAction('restore-recent', {
      undoToken: removed.undoToken,
      expectedRevision: removed.revision,
    })
    expect(restored).toMatchObject({ ok: true, restored: true, id: entry.id })
    expect((restored.library as typeof selectedLibrary).recent[0]).toMatchObject({ id: entry.id, path: fs.realpathSync(mediaPath) })

    const selectedAgain = await service.handleAction('select-recent', {
      id: entry.id,
      autoEnable: true,
      expectedRevision: restored.revision,
    })
    expect(selectedAgain).toMatchObject({ ok: true, enabled: true, mediaPath: fs.realpathSync(mediaPath), source: 'local' })

    const reloaded = new WallpaperService({ configPath }).getConfig()
    expect(reloaded.library).toEqual(selectedAgain.library)
    expect(reloaded.mediaPath).toBe(fs.realpathSync(mediaPath))
  })

  it('rejects malformed gallery identifiers and stale library mutations without writing', async () => {
    const directory = fixtureDirectory()
    const configPath = path.join(directory, 'wallpaper.json')
    const service = new WallpaperService({ configPath })
    const initial = service.getConfig()

    expect(await service.handleAction('toggle-favorite', { key: '\u0000bad', expectedRevision: initial.revision }))
      .toMatchObject({ ok: false, code: 'invalid-favorite-key' })
    expect(await service.handleAction('remove-recent', { id: 'recent-invalid', expectedRevision: initial.revision }))
      .toMatchObject({ ok: false, code: 'invalid-recent-id' })
    expect(await service.handleAction('restore-recent', { undoToken: 'missing', expectedRevision: initial.revision }))
      .toMatchObject({ ok: false, code: 'undo-expired' })
    expect(await service.handleAction('toggle-favorite', { key: 'builtin:liquid-mica', expectedRevision: 'stale' }))
      .toMatchObject({ ok: false, code: 'settings-conflict', revision: initial.revision })
    expect(service.getConfig().library).toEqual({ recent: [], favorites: [] })
  })

  it('serves a validated recent item through the dedicated media route', async () => {
    const directory = fixtureDirectory()
    const configPath = path.join(directory, 'wallpaper.json')
    const mediaPath = path.join(directory, 'route.png')
    writePng(mediaPath)
    const service = new WallpaperService({ configPath })
    const saved = service.setConfig({ mediaPath })
    const entry = (saved.library as { recent: Array<{ id: string }> }).recent[0]
    expect(entry).toBeDefined()

    let status = 0
    let headers: Record<string, string | number> = {}
    let ended = false
    const response = {
      writeHead(code: number, nextHeaders: Record<string, string | number>) { status = code; headers = nextHeaders; return this },
      end() { ended = true; return this },
    } as never
    const request = { method: 'HEAD', headers: {} } as never
    service.handleRecentMediaRequest(request, response, entry.id)
    expect(status).toBe(200)
    expect(headers['Content-Type']).toBe('image/png')
    expect(headers['Accept-Ranges']).toBe('bytes')
    expect(headers['Cache-Control']).toBe('private, max-age=0, must-revalidate')
    expect(headers['Content-Security-Policy']).toBe("default-src 'none'; sandbox")
    expect(headers).not.toHaveProperty('ETag')
    expect(ended).toBe(true)

    service.handleRecentMediaRequest(request, response, 'recent-000000000000000000000000')
    expect(status).toBe(404)
  })

  it('seeds a legacy local selection once and keeps returned library snapshots isolated', async () => {
    const directory = fixtureDirectory()
    const configPath = path.join(directory, 'wallpaper.json')
    const mediaPath = path.join(directory, 'legacy.png')
    writePng(mediaPath)
    fs.writeFileSync(configPath, JSON.stringify({ enabled: true, mediaPath }))
    const service = new WallpaperService({ configPath })
    const snapshot = service.getConfig()
    expect(snapshot.library.recent).toHaveLength(1)
    snapshot.library.recent[0].name = 'external mutation'
    snapshot.library.favorites.push('builtin:liquid-mica')
    expect(service.getConfig().library.favorites).toEqual([])
    expect(service.getConfig().library.recent[0].name).toBe('legacy.png')
    await service.handleAction('remove-recent', { id: snapshot.library.recent[0].id })
    expect(new WallpaperService({ configPath }).getConfig().library.recent).toEqual([])
  })
})
