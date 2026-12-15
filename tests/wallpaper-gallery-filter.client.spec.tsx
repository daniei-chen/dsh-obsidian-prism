// @vitest-environment jsdom
import type { ComponentProps } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { callPrismApi } from '../src/theme/client/runtime/prism-api.ts'
import { WallpaperGallery } from '../src/theme/client/ui/WallpaperGallery.tsx'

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
