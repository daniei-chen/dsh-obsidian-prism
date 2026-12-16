import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WallpaperLiveSceneHost } from '../src/theme/host/wallpaper-live-scene.ts'
import { WallpaperService, validateWallpaperMediaPath, type WallpaperPathValidationResult } from '../src/theme/host/wallpaper-service.ts'
import {
  describeWallpaperWorkshopRoots, detectWallpaperWorkshopCandidates, inspectWorkshopEntry,
  readSavedWorkshopSceneCover, scanWallpaperWorkshopDetailed,
} from '../src/theme/host/wallpaper-workshop.ts'
import {
  createEmptyWallpaperWorkshopStats, sortWorkshopItems, type WallpaperWorkshopItem,
} from '../src/theme/shared/wallpaper-workshop.ts'

vi.mock('../src/theme/host/wallpaper-workshop.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/theme/host/wallpaper-workshop.ts')>()
  return { ...actual, detectWallpaperWorkshopCandidates: vi.fn() }
})

const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
const webm = Buffer.from('1a45dfa3', 'hex')
const realTemp = fs.realpathSync(os.tmpdir())
const detectCandidatesMock = vi.mocked(detectWallpaperWorkshopCandidates)
let tempRoot: string
let workshop: string
let service: WallpaperService

beforeEach(() => {
  vi.spyOn(WallpaperLiveSceneHost.prototype, 'configured', 'get').mockReturnValue(false)
  tempRoot = fs.mkdtempSync(path.join(realTemp, 'prism-workshop-contract-'))
  workshop = path.join(tempRoot, '431960')
  fs.mkdirSync(workshop)
  service = new WallpaperService({ configPath: path.join(tempRoot, 'wallpaper.json') })
  detectCandidatesMock.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
  expect(path.dirname(tempRoot)).toBe(realTemp)
  fs.rmSync(tempRoot, { recursive: true, force: true })
})

function writeItem(base: string, id: string, project: Record<string, unknown> | string | undefined,
  files: Record<string, Buffer | string> = {},
): string {
  const directory = path.join(base, id)
  fs.mkdirSync(directory, { recursive: true })
  if (project !== undefined) {
    fs.writeFileSync(path.join(directory, 'project.json'),
      typeof project === 'string' ? project : JSON.stringify(project))
  }
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(directory, name)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, content)
  }
  return directory
}

const item = (id: string, project: Record<string, unknown> | string | undefined,
  files: Record<string, Buffer | string> = {}) => writeItem(workshop, id, project, files)

function symlinkType(): 'junction' | 'dir' {
  return process.platform === 'win32' ? 'junction' : 'dir'
}

describe('portable Workshop scan contract', () => {
  it('classifies rejected items, records bounded scan statistics, sorts stably, and exposes portable metadata', async () => {
    const outside = path.join(tempRoot, 'outside')
    writeItem(outside, '9001', { type: 'video', file: 'clip.webm', preview: 'poster.png' },
      { 'clip.webm': webm, 'poster.png': png })

    item('1001', { type: 'video', title: 'Clip 10', file: 'clip.webm', preview: 'poster.png' },
      { 'clip.webm': webm, 'poster.png': png })
    item('1002', { type: 'video', title: 'Clip 2', file: 'clip.webm' }, { 'clip.webm': webm })
    item('1003', { type: 'video', title: 'Album', file: 'missing.webm', preview: 'cover.png' }, { 'cover.png': png })
    item('1004', { type: 'scene', title: 'Zulu', preview: 'poster.png' }, { 'poster.png': png })
    item('1005', { type: 'web', file: 'index.html' }, { 'index.html': '<html></html>', 'preview.png': png })
    item('1006', { type: 'application' })
    item('1007', '{"type":"video"')
    item('1008', undefined)
    item('1009', { type: 'video', file: 'still.png' }, { 'still.png': png })
    item('1010', { type: 'video', file: 'clip.webm' }, { 'clip.webm': Buffer.from('broken') })
    item('1011', { type: 'scene', preview: 'preview.png' }, { 'preview.png': Buffer.from('broken') })
    item('1012', { type: 'scene', preview: '../outside/9001/poster.png' })
    item('1013', { type: 'video', title: 'No media' })
    const linkedPreview = item('1014', { type: 'scene', preview: 'preview.png' })
    fs.symlinkSync(path.join(outside, '9001'), path.join(linkedPreview, 'preview.png'), symlinkType())
    const hardlinkedProject = item('1015', undefined)
    const sharedProject = path.join(tempRoot, 'shared-project.json')
    fs.writeFileSync(sharedProject, JSON.stringify({ type: 'scene', preview: 'poster.png' }))
    fs.linkSync(sharedProject, path.join(hardlinkedProject, 'project.json'))
    fs.writeFileSync(path.join(workshop, '1016'), 'not a directory')
    fs.symlinkSync(outside, path.join(workshop, '1017'), symlinkType())
    item('1018', { type: 'scene', preview: 'clip.webm' }, { 'clip.webm': webm })
    fs.writeFileSync(path.join(workshop, 'notes.txt'), 'ignored')
    item('content', { type: 'video', file: 'clip.webm' }, { 'clip.webm': webm })

    const { entries, stats } = await scanWallpaperWorkshopDetailed(workshop,
      new AbortController().signal, validateWallpaperMediaPath)
    const expected = createEmptyWallpaperWorkshopStats()
    expected.total = 4
    expected.video = 3
    expected.scene = 1
    expected.web = 1
    expected.filtered = 14
    expected.scannedDirs = 16
    expected.candidateCount = 18
    expected.playable = 2
    expected.coverOnly = 1
    expected.rejected['not-a-directory'] = 1
    expected.rejected.symlink = 2
    expected.rejected['outside-root'] = 1
    expected.rejected['project-unreadable'] = 2
    expected.rejected['project-invalid'] = 1
    expected.rejected['unsupported-type'] = 2
    expected.rejected['declared-type-mismatch'] = 2
    expected.rejected['missing-media'] = 1
    expected.rejected['invalid-preview'] = 1
    expected.rejected['invalid-video'] = 1
    expect(stats).toEqual(expected)
    expect(stats.total + stats.filtered).toBe(stats.candidateCount)
    expect(JSON.stringify(stats)).not.toContain(tempRoot)

    expect(entries.map(entry => entry.item)).toEqual([
      expect.objectContaining({
        id: '1002', title: 'Clip 2', kind: 'video', hasPreview: false, declaredType: 'video',
        playable: true, coverOnly: false, previewExt: '', sizeBytes: webm.length,
      }),
      expect.objectContaining({
        id: '1001', title: 'Clip 10', kind: 'video', hasPreview: true, declaredType: 'video',
        playable: true, coverOnly: false, previewExt: '.png', sizeBytes: webm.length,
      }),
      expect.objectContaining({
        id: '1003', title: 'Album', kind: 'cover', hasPreview: true, declaredType: 'video',
        playable: false, coverOnly: true, previewExt: '.png', sizeBytes: png.length,
      }),
      expect.objectContaining({
        id: '1004', title: 'Zulu', kind: 'scene', hasPreview: true, declaredType: 'scene',
        playable: false, coverOnly: false, previewExt: '.png', sizeBytes: png.length,
      }),
    ])
  })

  it('describes read-only detected roots with source, counts, deduplication and path-free public fields', async () => {
    const rootA = path.join(tempRoot, 'library-a', '431960')
    const rootB = path.join(tempRoot, 'library-b', '431960')
    const videoDir = writeItem(rootA, '11', { type: 'video', file: 'clip.webm' }, { 'clip.webm': webm })
    writeItem(rootA, '12', { type: 'scene' }, { 'preview.png': png })
    writeItem(rootA, '13', { type: 'web' })
    fs.symlinkSync(videoDir, path.join(rootA, '14'), symlinkType())
    writeItem(rootB, '21', { type: 'video', file: 'clip.webm' }, { 'clip.webm': webm })

    const candidates = await describeWallpaperWorkshopRoots([
      { root: rootA, source: 'steam-root' },
      { root: path.join(rootA, '.'), source: 'config-library-folders' },
      { root: rootB, source: 'steamapps-library-folders' },
    ], new AbortController().signal)
    expect(candidates).toHaveLength(2)
    expect(candidates.map(({ id, source, totalDirs, videoCount }) => ({ id, source, totalDirs, videoCount })))
      .toEqual([
        { id: expect.stringMatching(/^workshop-[a-f0-9]{16}$/), source: 'steam-root', totalDirs: 3, videoCount: 1 },
        { id: expect.stringMatching(/^workshop-[a-f0-9]{16}$/), source: 'steamapps-library-folders', totalDirs: 1, videoCount: 1 },
      ])
    expect(candidates[0].id).not.toBe(candidates[1].id)
    expect(candidates[0].root).toBe(fs.realpathSync(rootA))
    expect(candidates[1].root).toBe(fs.realpathSync(rootB))
    const publicCandidates = candidates.map(({ id, source, totalDirs, videoCount }) => ({ id, source, totalDirs, videoCount }))
    expect(publicCandidates.every(candidate => !Object.hasOwn(candidate, 'root'))).toBe(true)
    expect(JSON.stringify(publicCandidates)).not.toContain(tempRoot)
  })

  it('keeps detected Workshop candidates opaque and requires explicit authorization', async () => {
    const detectedRoot = path.join(tempRoot, 'detected', '431960')
    writeItem(detectedRoot, '31', { type: 'video', file: 'clip.webm' }, { 'clip.webm': webm })
    const candidate = {
      id: 'workshop-0123456789abcdef', source: 'steam-root' as const, root: detectedRoot,
      totalDirs: 1, videoCount: 1,
    }
    detectCandidatesMock.mockResolvedValueOnce([candidate])

    const detected = await service.handleAction('detect-steam', {})
    expect(detected).toEqual({
      ok: true, candidateCount: 1, manualAllowed: true,
      candidates: [{ id: candidate.id, source: 'steam-root', totalDirs: 1, videoCount: 1 }],
    })
    expect(JSON.stringify(detected)).not.toContain(tempRoot)
    expect(service.getConfig().steamRoot).toBe('')
    expect(await service.handleAction('scan-steam', { root: detectedRoot }))
      .toMatchObject({ ok: false, code: 'steam-not-authorized' })
    expect(await service.handleAction('authorize-steam', { path: 'workshop-ffffffffffffffff' }))
      .toMatchObject({ ok: false, code: 'invalid-steam-root' })

    expect(await service.handleAction('authorize-steam', { path: candidate.id }))
      .toMatchObject({ ok: true, steamRoot: fs.realpathSync(detectedRoot) })
  })

  it('keeps previews image-only, prefers playable video, and fails closed when declarations change', async () => {
    const coverItem = item('2001', { type: 'video', file: 'clip.webm', preview: 'poster.png' }, { 'poster.png': png })
    const sceneItem = item('2002', { type: 'scene', file: 'scene.pkg', preview: 'poster.png' },
      { 'poster.png': png, 'scene.pkg': 'scene' })
    const coverPoster = path.join(coverItem, 'poster.png')
    const clip = path.join(coverItem, 'clip.webm')
    const scenePoster = path.join(sceneItem, 'poster.png')
    const authorized = await service.handleAction('authorize-steam', { path: workshop })
    const root = authorized.steamRoot as string
    const catalog = await service.handleAction('scan-steam', { root })
    const version = catalog.version as number
    expect(catalog.items).toEqual([
      expect.objectContaining({
        id: '2001', kind: 'cover', declaredType: 'video', playable: false, coverOnly: true,
        hasPreview: true, previewExt: '.png', sizeBytes: png.length,
      }),
      expect.objectContaining({
        id: '2002', kind: 'scene', declaredType: 'scene', playable: false, coverOnly: false,
        hasPreview: true, previewExt: '.png', sizeBytes: png.length,
      }),
    ])

    expect(await service.handleAction('select-steam', { root, version, id: '2001', autoEnable: false }))
      .toMatchObject({ ok: true, mediaType: 'image', coverOnly: true, mediaPath: coverPoster })
    const selectedScene = await service.handleAction('select-steam', { root, version, id: '2002', preferBaked: true })
    expect(selectedScene).toMatchObject({
      ok: true, mediaType: 'image', steamSceneId: '2002', mediaPath: scenePoster,
    })
    expect(selectedScene).not.toHaveProperty('coverOnly')
    expect(readSavedWorkshopSceneCover(root, '2002', validateWallpaperMediaPath)).toBe(scenePoster)

    const scannedCover = await inspectWorkshopEntry(coverItem, '2001', new AbortController().signal,
      validateWallpaperMediaPath)
    expect(scannedCover?.mediaPath).toBe(coverPoster)
    expect(scannedCover?.previewPath).toBe(coverPoster)
    fs.writeFileSync(clip, webm)
    expect(scannedCover?.mediaPath).toBe(clip)
    expect(await service.handleAction('select-steam', { root, version, id: '2001' }))
      .toMatchObject({ ok: true, mediaType: 'video', coverOnly: false, mediaPath: clip })

    fs.unlinkSync(coverPoster)
    fs.writeFileSync(path.join(coverItem, 'project.json'),
      JSON.stringify({ type: 'video', file: 'clip.webm', preview: 'clip.webm' }))
    expect(scannedCover?.mediaPath).toBe(clip)
    expect(scannedCover?.previewPath).toBeUndefined()

    const scannedScene = await inspectWorkshopEntry(sceneItem, '2002', new AbortController().signal,
      validateWallpaperMediaPath)
    expect(scannedScene?.mediaPath).toBe(scenePoster)
    fs.writeFileSync(path.join(sceneItem, 'clip.webm'), webm)
    fs.writeFileSync(path.join(sceneItem, 'project.json'), JSON.stringify({ type: 'video', file: 'clip.webm' }))
    expect(readSavedWorkshopSceneCover(root, '2002', validateWallpaperMediaPath)).toBeUndefined()
    expect(readSavedWorkshopSceneCover(root, '../2002', validateWallpaperMediaPath)).toBeUndefined()
    expect(scannedScene?.mediaPath).toBe('')
    expect(scannedScene?.previewPath).toBeUndefined()
    expect(await service.handleAction('select-steam', { root, version, id: '2002', preferBaked: true }))
      .toMatchObject({ ok: false })
  })

  it('sorts playable media, covers and scenes by upstream precedence with stable tie-breakers', () => {
    const items: WallpaperWorkshopItem[] = [
      { id: '5', title: 'Same', kind: 'scene', hasPreview: true, tags: [], declaredType: 'scene', playable: false },
      { id: '2', title: 'Same', kind: 'video', hasPreview: true, tags: [], declaredType: 'video', playable: false, coverOnly: true },
      { id: '9', title: 'Scene playable', kind: 'scene', hasPreview: true, tags: [], declaredType: 'scene', playable: true },
      { id: '10', title: 'Clip 10', kind: 'video', hasPreview: true, tags: [], declaredType: 'video', playable: true },
      { id: '3', title: 'Clip 2', kind: 'video', hasPreview: true, tags: [], declaredType: 'video', playable: true },
      { id: '1', title: 'Same', kind: 'video', hasPreview: true, tags: [], declaredType: 'video', playable: false, coverOnly: true },
    ]
    const original = items.map(item => item.id)
    expect(sortWorkshopItems(items).map(item => item.id)).toEqual(['3', '10', '9', '1', '2', '5'])
    expect(items.map(item => item.id)).toEqual(original)
  })

  it('sanitizes unknown preview extensions and oversized validator sizes to safe metadata values', async () => {
    const withVideo = item('3001', { type: 'video', file: 'clip.webm', preview: 'preview.png' },
      { 'clip.webm': webm, 'preview.png': png })
    const coverOnly = item('3002', { type: 'video', file: 'missing.webm', preview: 'preview.png' },
      { 'preview.png': png })
    const maxVideo = 512 * 1024 * 1024
    const maxImage = 64 * 1024 * 1024
    const validate = (candidate: string): WallpaperPathValidationResult => {
      if (!fs.existsSync(candidate)) return { ok: false, code: 'file-not-found', error: 'missing' }
      const realPath = fs.realpathSync(candidate)
      if (candidate.toLowerCase().endsWith('.webm')) {
        return {
          ok: true, realPath, ext: '.webm', mediaType: 'video', mimeType: 'video/webm',
          size: maxVideo + 1, mtimeMs: 1,
        }
      }
      if (candidate.includes('3001')) {
        return {
          ok: true, realPath, ext: '.EXE', mediaType: 'image', mimeType: 'image/png',
          size: maxImage + 1, mtimeMs: 1,
        }
      }
      return {
        ok: true, realPath, ext: '.PNG', mediaType: 'image', mimeType: 'image/png',
        size: maxImage, mtimeMs: 1,
      }
    }
    const videoEntry = await inspectWorkshopEntry(withVideo, '3001', new AbortController().signal, validate)
    const coverEntry = await inspectWorkshopEntry(coverOnly, '3002', new AbortController().signal, validate)
    expect(videoEntry?.item).toMatchObject({ playable: true, coverOnly: false, previewExt: '', sizeBytes: 0 })
    expect(coverEntry?.item).toMatchObject({
      playable: false, coverOnly: true, previewExt: '.png', sizeBytes: maxImage,
    })
  })
})
