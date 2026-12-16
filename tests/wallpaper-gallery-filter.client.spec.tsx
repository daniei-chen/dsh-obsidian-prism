// @vitest-environment jsdom
import type { ComponentProps } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { callPrismApi } from '../src/theme/client/runtime/prism-api.ts'
import { WallpaperGallery } from '../src/theme/client/ui/WallpaperGallery.tsx'
import { matchesWorkshopSource } from '../src/theme/client/ui/wallpaper-gallery-filter.ts'

vi.mock('../src/theme/client/runtime/prism-api.ts', () => ({
  callPrismApi: vi.fn(),
  buildPrismApiUrl: (path: string) => path,
}))

const rpc = vi.mocked(callPrismApi)
const root = 'D:/Workshop'
const video = { id: '11', mediaId: 'clip', title: 'Lake', kind: 'video', tags: ['Aurora'], hasPreview: false }
const cover = { ...video, id: '12', mediaId: 'still', title: 'Pines', kind: 'cover', tags: [] }
const scene = { ...video, id: '13', mediaId: 'poster', title: 'Ocean', kind: 'scene', tags: ['Sunset'] }
const catalog = { ok: true, root, version: 8, items: [video, scene, cover] }
const local = { id: '11', name: 'Forest', path: 'D:/Night/forest.png', kind: 'image', addedAt: 1 } as const
const restoreSpies: Array<() => void> = []
const restoredCopy: Array<[ComponentProps<typeof WallpaperGallery>['locale'], string]> = [
  ['zh-CN', '已恢复最近壁纸'], ['zh-TW', '已恢復最近桌布'], ['en', 'Recent item restored'],
  ['ja', '最近の壁紙を復元しました'], ['ko', '최근 배경화면을 복원했습니다'], ['es', 'Elemento reciente restaurado'],
  ['fr', 'Élément récent restauré'], ['de', 'Letztes Element wiederhergestellt'], ['tr', 'Son öğe geri yüklendi'],
]

function mount(overrides: Partial<ComponentProps<typeof WallpaperGallery>> = {}) {
  const props: ComponentProps<typeof WallpaperGallery> = {
    locale: 'en', library: { recent: [local], favorites: [] }, source: 'builtin', builtinId: 'liquid-mica',
    mediaPath: '', activeRecentId: '', steamRoot: '', steamFilter: 'all',
    onSelectBuiltin: vi.fn(), onSelectRecent: vi.fn(), onToggleFavorite: vi.fn(), onRemoveRecent: vi.fn(),
    onRestoreRecent: vi.fn(), onAuthorizeSteam: vi.fn(), onSteamFilterChange: vi.fn(), onSelectSteam: vi.fn(),
    ...overrides,
  }
  const view = render(<WallpaperGallery {...props} />)
  return { ...props, update: (patch: Partial<typeof props>) => view.rerender(<WallpaperGallery {...props} {...patch} />) }
}

const source = (id: string) => document.querySelector<HTMLButtonElement>(`[data-prism-wallpaper-gallery-filter="${id}"]`)!
const cards = () => Array.from(document.querySelectorAll<HTMLElement>('[data-prism-wallpaper-gallery-card]'),
  node => node.dataset.prismWallpaperGalleryCard)
const search = (value: string) => fireEvent.change(screen.getByRole('searchbox'), { target: { value } })

afterEach(() => {
  cleanup()
  rpc.mockReset()
  for (const restore of restoreSpies.splice(0)) restore()
  vi.useRealTimers()
})

describe('wallpaper gallery filters', () => {
  it('maps declared Workshop types and legacy kinds onto media and scene shortcuts', () => {
    const video = { kind: 'video' as const, declaredType: 'video' as const }
    const cover = { kind: 'cover' as const, declaredType: 'video' as const, playable: false, coverOnly: true }
    const scene = { kind: 'scene' as const, declaredType: 'scene' as const }
    expect(matchesWorkshopSource(video, 'steam-media', 'scene')).toBe(true)
    expect(matchesWorkshopSource(cover, 'steam-media', 'scene')).toBe(true)
    expect(matchesWorkshopSource(video, 'scene', 'all')).toBe(false)
    expect(matchesWorkshopSource(scene, 'scene', 'video')).toBe(true)
    expect(matchesWorkshopSource(scene, 'steam-media', 'all')).toBe(false)
    expect(matchesWorkshopSource(cover, 'steam', 'video')).toBe(true)
    expect(matchesWorkshopSource(cover, 'steam', 'scene')).toBe(false)
    expect(matchesWorkshopSource(scene, 'steam', 'scene')).toBe(true)
    expect(matchesWorkshopSource('cover', 'steam-media', 'scene')).toBe(true)
    expect(matchesWorkshopSource('scene', 'steam', 'video')).toBe(false)
  })

  it('sorts Workshop cards by upstream priority and exposes scan statistics and metadata', async () => {
    const clip10 = {
      id: '21', mediaId: 'clip10', title: 'Clip 10', kind: 'video', tags: [], hasPreview: true,
      declaredType: 'video', playable: true, coverOnly: false, previewExt: '.png', sizeBytes: 400,
    }
    const clip2 = { ...clip10, id: '22', mediaId: 'clip2', title: 'Clip 2' }
    const coverItem = {
      id: '23', mediaId: 'cover', title: 'Album', kind: 'cover', tags: [], hasPreview: true,
      declaredType: 'video', playable: false, coverOnly: true, previewExt: '.webp', sizeBytes: 200,
    }
    const sceneItem = {
      id: '24', mediaId: 'scene', title: 'Ocean', kind: 'scene', tags: [], hasPreview: true,
      declaredType: 'scene', playable: false, coverOnly: false, previewExt: '.png', sizeBytes: 300,
    }
    rpc.mockResolvedValue({
      ok: true, root, version: 9, items: [sceneItem, coverItem, clip10, clip2],
      stats: {
        total: 4, video: 3, scene: 1, web: 1, filtered: 2, scannedDirs: 6, candidateCount: 8,
        playable: 2, coverOnly: 1, truncated: true,
        rejected: {
          'not-a-directory': 0, symlink: 1, 'outside-root': 1, unreadable: 0, 'project-unreadable': 0,
          'project-invalid': 0, 'unsupported-type': 0, 'declared-type-mismatch': 0, 'missing-media': 0,
          'invalid-preview': 0, 'invalid-video': 0,
        },
      },
    })
    const gallery = mount({ steamRoot: root, steamFilter: 'all' })
    await screen.findByText('Album')
    const workshopCards = () => Array.from(document.querySelectorAll<HTMLElement>(
      '[data-prism-workshop-kind] [data-prism-wallpaper-gallery-card]'), node => node.dataset.prismWallpaperGalleryCard)
    expect(workshopCards()).toEqual(['steam-22', 'steam-21', 'steam-23', 'steam-24'])
    expect(screen.getByText('Steam media (3)')).toBeTruthy()
    expect(screen.getByText('Scenes (1)')).toBeTruthy()

    const statsNode = document.querySelector<HTMLElement>('[data-prism-workshop-stats]')!
    expect(statsNode.dataset).toMatchObject({
      prismWorkshopScannedDirs: '6', prismWorkshopCandidates: '8', prismWorkshopTotal: '4',
      prismWorkshopPlayable: '2', prismWorkshopCoverOnly: '1', prismWorkshopFiltered: '2',
    })
    expect(statsNode.textContent).toContain(
      'scanned 6 · items 4 · playable 2 · cover-only 1 · web filtered 1 · filtered 2 · scan limit reached')
    const clip2Card = screen.getByRole('button', { name: 'Clip 2' }).closest<HTMLElement>('[data-prism-workshop-kind]')!
    expect(clip2Card.dataset).toMatchObject({
      prismWorkshopKind: 'video', prismWorkshopDeclaredType: 'video', prismWorkshopPlayable: 'true',
      prismWorkshopCoverOnly: 'false', prismWorkshopPreviewExt: '.png', prismWorkshopSizeBytes: '400',
    })
    const coverCard = screen.getByRole('button', { name: 'Album' }).closest<HTMLElement>('[data-prism-workshop-kind]')!
    expect(coverCard.dataset).toMatchObject({
      prismWorkshopKind: 'cover', prismWorkshopDeclaredType: 'video', prismWorkshopPlayable: 'false',
      prismWorkshopCoverOnly: 'true', prismWorkshopPreviewExt: '.webp', prismWorkshopSizeBytes: '200',
    })

    fireEvent.click(source('steam-media'))
    expect(workshopCards()).toEqual(['steam-22', 'steam-21', 'steam-23'])
    fireEvent.click(source('scene'))
    expect(workshopCards()).toEqual(['steam-24'])
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(gallery.onSteamFilterChange).not.toHaveBeenCalled()
  })

  it('renders detected Workshop roots as opaque summaries and authorizes only after Connect', async () => {
    const candidateId = 'workshop-0123456789abcdef'
    rpc.mockResolvedValueOnce({
      ok: true, candidateCount: 3, manualAllowed: true,
      candidates: [
        {
          id: candidateId, source: 'steam-root', totalDirs: 4, videoCount: 2,
          root: 'D:/Private/Steam/431960', libraryRoot: 'D:/Private/Steam',
        },
        { id: 'bad id', source: 'steam-root', totalDirs: 1, videoCount: 0, path: 'D:/Private/Bad' },
        {
          id: 'workshop-fedcba9876543210', source: 'config-library-folders', totalDirs: 2,
          videoCount: 0, path: 'D:/Private/Config/431960',
        },
      ],
    })
    const gallery = mount()
    fireEvent.click(source('steam'))
    fireEvent.click(screen.getByRole('button', { name: 'Find Steam libraries' }))
    const chooseLibrary = await screen.findByRole('combobox', { name: 'Find Steam libraries' })
    expect(rpc).toHaveBeenCalledWith('/prism-api/wallpaper/rpc', expect.objectContaining({
      body: { action: 'detect-steam', params: { root: '' } },
    }))
    expect(document.body.textContent).not.toContain('D:/Private')
    expect(Array.from(chooseLibrary.querySelectorAll('option'), option => option.value)).toEqual([
      '', candidateId, 'workshop-fedcba9876543210',
    ])
    expect(chooseLibrary.textContent).toContain('Steam root · 4 items · 2 Video')
    expect(chooseLibrary.textContent).toContain('Steam config list · 2 items · 0 Video')
    expect(gallery.onAuthorizeSteam).not.toHaveBeenCalled()

    fireEvent.change(chooseLibrary, { target: { value: candidateId } })
    const folder = screen.getByRole('textbox', { name: 'Steam Workshop folder' }) as HTMLInputElement
    expect(folder.value).toBe(candidateId)
    expect(gallery.onAuthorizeSteam).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Connect folder' }))
    expect(gallery.onAuthorizeSteam).toHaveBeenCalledWith(candidateId)
  })

  it.each(restoredCopy)('shows the successful restore notice in %s', (locale, expectedCopy) => {
    const gallery = mount({ locale, library: { recent: [], favorites: [] }, undo: { token: 'undo-11', id: local.id } })
    fireEvent.click(document.querySelector<HTMLButtonElement>('[data-prism-wallpaper-gallery-undo] button')!)
    expect(document.querySelector('[data-prism-wallpaper-gallery-restored]')).toBeNull()

    gallery.update({ library: { recent: [local], favorites: [] }, undo: undefined })
    expect(document.querySelector('[data-prism-wallpaper-gallery-restored]')?.textContent).toBe(expectedCopy)
  })

  it('does not show a restore notice when the restore does not update the library', () => {
    const gallery = mount({ library: { recent: [], favorites: [] }, undo: { token: 'undo-11', id: local.id } })
    fireEvent.click(document.querySelector<HTMLButtonElement>('[data-prism-wallpaper-gallery-undo] button')!)
    gallery.update({ library: { recent: [], favorites: ['builtin:obsidian-caustics'] } })
    expect(document.querySelector('[data-prism-wallpaper-gallery-restored]')).toBeNull()
    expect(document.querySelector('[data-prism-wallpaper-gallery-undo]')).toBeTruthy()
  })

  it('restarts the success timer so an older restore cannot clear a newer notice', () => {
    vi.useFakeTimers()
    const second = { ...local, id: '22', name: 'Second', path: 'D:/Night/second.png' }
    const gallery = mount({ library: { recent: [], favorites: [] }, undo: { token: 'undo-11', id: local.id } })
    const clickUndo = () => fireEvent.click(document.querySelector<HTMLButtonElement>('[data-prism-wallpaper-gallery-undo] button')!)
    clickUndo()
    gallery.update({ library: { recent: [local], favorites: [] }, undo: undefined })
    act(() => vi.advanceTimersByTime(5_000))

    gallery.update({ undo: { token: 'undo-22', id: second.id } })
    clickUndo()
    gallery.update({ library: { recent: [local, second], favorites: [] }, undo: undefined })
    act(() => vi.advanceTimersByTime(1_000))
    expect(document.querySelector('[data-prism-wallpaper-gallery-restored]')).toBeTruthy()
    act(() => vi.advanceTimersByTime(4_999))
    expect(document.querySelector('[data-prism-wallpaper-gallery-restored]')).toBeTruthy()
    act(() => vi.advanceTimersByTime(1))
    expect(document.querySelector('[data-prism-wallpaper-gallery-restored]')).toBeNull()
  })

  it('clears a pending restore notice timer when the gallery unmounts', () => {
    vi.useFakeTimers()
    const setTimeoutSpy = vi.spyOn(window, 'setTimeout')
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout')
    restoreSpies.push(() => setTimeoutSpy.mockRestore(), () => clearTimeoutSpy.mockRestore())
    const gallery = mount({ library: { recent: [], favorites: [] }, undo: { token: 'undo-11', id: local.id } })
    fireEvent.click(document.querySelector<HTMLButtonElement>('[data-prism-wallpaper-gallery-undo] button')!)
    gallery.update({ library: { recent: [local], favorites: [] }, undo: undefined })
    const timeoutIndex = setTimeoutSpy.mock.calls.findIndex(([, delay]) => delay === 6_000)
    const restoreTimer = setTimeoutSpy.mock.results[timeoutIndex]?.value
    expect(restoreTimer).toBeDefined()
    cleanup()
    expect(clearTimeoutSpy).toHaveBeenCalledWith(restoreTimer)
  })

  it('separates media, cover and scene results without writing the saved Workshop preference', async () => {
    rpc.mockResolvedValue(catalog)
    const gallery = mount({ steamRoot: root, steamFilter: 'scene' })
    await screen.findByText('Ocean')
    expect(screen.getByText('Steam media (2)')).toBeTruthy()
    expect(screen.getByText('Scenes (1)')).toBeTruthy()
    fireEvent.click(source('steam-media'))
    expect(cards()).toEqual(['steam-11', 'steam-12'])
    expect(screen.queryByText('Scenes (1)')).toBeNull()
    search('  AURORA  ')
    expect(cards()).toEqual(['steam-11'])
    fireEvent.click(source('scene'))
    expect(cards()).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(document.activeElement).toBe(screen.getByRole('searchbox'))
    expect(source('scene').getAttribute('aria-pressed')).toBe('true')
    expect(cards()).toEqual(['steam-13'])
    fireEvent.click(screen.getByText('Ocean'))
    expect(gallery.onSelectSteam).toHaveBeenCalledWith({ id: '13', root, version: 8 })
    fireEvent.click(source('steam'))
    expect(cards()).toEqual(['steam-13'])
    expect(gallery.onSteamFilterChange).not.toHaveBeenCalled()
    fireEvent.click(document.querySelector('[data-prism-workshop-filter="video"]')!)
    expect(gallery.onSteamFilterChange).toHaveBeenCalledWith('video')
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('clears search independently and restores all sources from an empty result with no settings writes', () => {
    const gallery = mount({ locale: 'zh-CN', mediaPath: 'd:\\night\\FOREST.PNG', source: 'local' })
    fireEvent.click(source('local'))
    search(' night/ ')
    expect(screen.getByText('Forest').closest('button')?.getAttribute('aria-pressed')).toBe('true')
    search('missing')
    fireEvent.click(screen.getByRole('button', { name: '清除搜索' }))
    expect(cards()).toEqual(['recent-11'])
    expect(screen.queryByRole('button', { name: '清除搜索' })).toBeNull()
    fireEvent.click(source('fav'))
    search('nothing')
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('')
    expect(source('all').getAttribute('aria-pressed')).toBe('true')
    expect(cards()).toHaveLength(4)
    search('liquid-mica')
    expect(cards()).toEqual(['builtin-liquid-mica'])
    expect(gallery.onSelectBuiltin).not.toHaveBeenCalled()
    expect(gallery.onSteamFilterChange).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('keeps separate favorite identities, matches before deduplication and never selects through a star', async () => {
    rpc.mockResolvedValue(catalog)
    const gallery = mount({ steamRoot: root, steamFilter: 'scene', library: {
      recent: [{ ...local, name: 'Earlier', path: 'D:/earlier.png' }, local, local], favorites: ['recent:11', 'steam:11'],
    } })
    await screen.findByText('Lake')
    fireEvent.click(source('fav'))
    expect(cards().sort()).toEqual(['recent-11', 'steam-11'])
    search('forest')
    expect(cards()).toEqual(['recent-11'])
    expect(screen.getByText('Forest')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Unfavorite' }))
    expect(gallery.onToggleFavorite).toHaveBeenCalledWith('recent:11')
    expect(gallery.onSelectRecent).not.toHaveBeenCalled()
    gallery.update({ library: { recent: [local], favorites: ['steam:11'] } })
    expect(screen.getByText('No matching wallpapers')).toBeTruthy()
    search('11')
    expect(cards()).toEqual(['steam-11'])
  })

  it('can narrow just Recent to favorites and escape an empty recent list', () => {
    const other = { ...local, id: '22', name: '', path: 'D:\\Local\\cloud.png' }
    const gallery = mount({ library: { recent: [local, other], favorites: ['recent:22'] } })
    const recent = () => within(screen.getByRole('group', { name: 'Recent' }))
    fireEvent.click(recent().getByRole('button', { name: 'Favorites' }))
    expect(cards()).toContain('builtin-liquid-mica')
    expect(cards()).not.toContain('recent-11')
    expect(screen.getByText('cloud.png')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Remove from Recent' })).toBeNull()
    gallery.update({ library: { recent: [local, other], favorites: [] } })
    fireEvent.click(recent().getByRole('button', { name: 'Recent' }))
    expect(cards()).toContain('recent-11')
    expect(screen.getAllByRole('button', { name: 'Remove from Recent' })).toHaveLength(2)
  })

  it('keeps the scanned Workshop video selected when its cover replaces the missing file', async () => {
    rpc.mockResolvedValue(catalog)
    const gallery = mount({
      steamRoot: root, source: 'local', mediaPath: `${root}/11/loop.webm`, activeRecentId: video.mediaId,
    })
    await screen.findByText('Lake')
    const selected = () => Array.from(document.querySelectorAll<HTMLElement>('[data-prism-wallpaper-gallery-card][aria-pressed="true"]'),
      node => node.dataset.prismWallpaperGalleryCard)
    expect(selected()).toEqual(['steam-11'])

    // The scan still describes the video. Unrelated Recent wallpaper Forest also has id 11.
    const fallback = { mediaPath: `${root}/11/preview.png`, activeRecentId: 'preview', steamArtworkId: video.id }
    gallery.update(fallback)
    expect(selected()).toEqual(['steam-11'])
    gallery.update({ ...fallback, steamArtworkId: '' })
    expect(selected()).toEqual([])
    gallery.update({ ...fallback, steamArtworkId: scene.id })
    expect(selected()).toEqual([])
    gallery.update({ ...fallback, mediaPath: `${root}/12/cover.png`, activeRecentId: cover.mediaId })
    expect(selected()).toEqual(['steam-12'])
    search('Lake')
    expect(selected()).toEqual([])
    search('')
    gallery.update({ ...fallback, steamSceneId: scene.id })
    expect(selected()).toEqual(['steam-13'])
    gallery.update({ ...fallback, source: 'builtin' })
    expect(selected()).toEqual(['builtin-liquid-mica'])
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('filters before pagination, clears the page on source change and keeps the current selection in sync', async () => {
    const clips = Array.from({ length: 50 }, (_, index) => ({ ...video, id: String(100 + index), title: `Clip ${index}` }))
    rpc.mockResolvedValue({ ...catalog, items: [...clips, scene] })
    const gallery = mount({ steamRoot: root, source: 'local', steamSceneId: scene.id })
    fireEvent.click(source('steam'))
    await screen.findByText('Clip 0')
    expect(cards()).toHaveLength(48)
    expect(screen.getByText('Steam media (50)')).toBeTruthy()
    expect(screen.queryByText('Ocean')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(cards()).toHaveLength(51)
    expect(screen.getByRole('button', { name: 'Ocean' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(source('steam-media'))
    expect(cards()).toHaveLength(48)
    fireEvent.click(source('all'))
    search('sunset')
    expect(cards()).toEqual(['steam-13'])
    gallery.update({ source: 'builtin' })
    expect(screen.getByRole('button', { name: 'Ocean' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('waits for explicit authorization and scan and drops old cards and late replies on reconnect', async () => {
    const gallery = mount()
    fireEvent.click(source('scene'))
    const folder = screen.getByRole('textbox', { name: 'Steam Workshop folder' })
    fireEvent.change(folder, { target: { value: ` ${root} ` } })
    fireEvent.keyDown(folder, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(folder, { key: 'Enter', keyCode: 229 })
    expect(gallery.onAuthorizeSteam).not.toHaveBeenCalled()
    fireEvent.keyDown(folder, { key: 'Enter' })
    expect(gallery.onAuthorizeSteam).toHaveBeenCalledWith(root)
    expect(rpc).not.toHaveBeenCalled()
    rpc.mockResolvedValueOnce(catalog)
    gallery.update({ steamRoot: root })
    await screen.findByText('Ocean')
    expect(cards()).toEqual(['steam-13'])
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc.mock.calls[0][1]?.body).toEqual({ action: 'get-steam', params: { root } })
    fireEvent.click(source('steam'))
    const pending = Promise.withResolvers<typeof catalog>()
    rpc.mockReturnValueOnce(pending.promise)
    fireEvent.click(screen.getByRole('button', { name: 'Scan wallpapers' }))
    expect(rpc.mock.calls[1][1]?.body).toEqual({ action: 'scan-steam', params: { root } })
    gallery.update({ steamRoot: '' })
    expect(rpc.mock.calls[1][1]?.signal?.aborted).toBe(true)
    expect(cards()).toEqual([])
    const fresh = Promise.withResolvers<typeof catalog>()
    rpc.mockReturnValueOnce(fresh.promise)
    gallery.update({ steamRoot: root })
    expect(cards()).toEqual([])
    expect(screen.queryByText('No matching wallpapers')).toBeNull()
    await act(async () => pending.resolve(catalog))
    expect(cards()).toEqual([])
    await act(async () => fresh.resolve({ ...catalog, version: 10, items: [cover] }))
    expect(cards()).toEqual(['steam-12'])
    fireEvent.click(screen.getByText('Pines'))
    expect(gallery.onSelectSteam).toHaveBeenCalledWith({ id: '12', root, version: 10 })
  })
})
