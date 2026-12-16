import { describe, expect, it, vi } from 'vitest'
import { wallpaperVisualPreview } from '../src/theme/client/runtime/wallpaper-visual-preview.ts'
import type { WallpaperControllerConfig } from '../src/theme/client/runtime/wallpaper-controller.ts'

describe('wallpaper studio preview lifetime', () => {
  it('keeps independent gestures visible over a confirmed write and restores current server values including Auto', () => {
    const current = { enabled: true, mediaPath: 'a', blurPx: 4, convOverlay: null, dimOpacity: 0.3 }
    const paint = vi.fn()
    const studio = wallpaperVisualPreview(() => current, paint)
    const old = studio.preview('blurPx', 6)
    const blur = studio.preview('blurPx', 9)
    const dim = studio.preview('dimOverlay', 0.6)
    const overlay = studio.preview('convOverlay', 0.63)
    expect(current).toEqual({ enabled: true, mediaPath: 'a', blurPx: 4, convOverlay: null, dimOpacity: 0.3 })
    current.blurPx = 6
    studio.reapply(current)
    expect(paint).toHaveBeenLastCalledWith({ blurPx: 9, dimOpacity: 0.6, convOverlay: 0.63 })
    paint.mockClear()
    old?.()
    expect(paint).not.toHaveBeenCalled()
    blur?.(); dim?.(); overlay?.()
    expect(paint.mock.calls).toEqual([[{ blurPx: 6 }], [{ dimOpacity: 0.3 }], [{ convOverlay: null }]])
  })

  it('retires old previews even for two builtin artworks sharing an empty path or two scenes sharing a cover', () => {
    const state: Partial<WallpaperControllerConfig> = { enabled: true, source: 'builtin', mediaPath: '' }
    const paint = vi.fn()
    const studio = wallpaperVisualPreview(() => state, paint)
    const cancel = studio.preview('opacity', 0.45)
    state.builtinId = 'obsidian-caustics'
    studio.reapply(state)
    cancel?.()
    Object.assign(state, { source: 'local', mediaPath: 'cover.png', steamSceneId: '123' })
    const clear = studio.preview('blurPx', 12)
    state.steamSceneId = '999'
    studio.reapply(state)
    clear?.()
    const disable = studio.preview('dimOverlay', 0.5)
    studio.reapply({ ...state, enabled: false })
    studio.reapply(state)
    disable?.()
    expect(paint.mock.calls).toEqual([[{ opacity: 0.45 }], [{ blurPx: 12 }], [{ dimOpacity: 0.5 }]])
  })

  it('retires previews when the same Workshop scene reconnects or increments its switch sequence', () => {
    const scene = (id: string, switchSeq: number) => ({
      id, port: 5192, token: 'a'.repeat(48), fps: 30, switchSeq, workshopId: '123456',
    })
    const state: Partial<WallpaperControllerConfig> = {
      enabled: true, source: 'local', mediaPath: 'cover.png', liveScene: scene('a'.repeat(32), 1),
    }
    const paint = vi.fn()
    const studio = wallpaperVisualPreview(() => state, paint)
    const reconnect = studio.preview('opacity', 0.42)
    state.liveScene = scene('b'.repeat(32), 1)
    studio.reapply(state)
    reconnect?.()
    const hotSwitch = studio.preview('blurPx', 9)
    state.liveScene = scene('b'.repeat(32), 2)
    studio.reapply(state)
    hotSwitch?.()
    state.liveScene = scene('c'.repeat(32), 2)
    const current = studio.preview('dimOverlay', 0.6)
    studio.reapply(state)
    expect(paint.mock.calls).toEqual([
      [{ opacity: 0.42 }], [{ blurPx: 9 }], [{ dimOpacity: 0.6 }], [{ dimOpacity: 0.6 }],
    ])
    current?.()
    expect(paint).toHaveBeenCalledTimes(5)
  })
})
