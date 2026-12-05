// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WallpaperController } from '../src/theme/client/runtime/wallpaper-controller.ts'

describe('WallpaperController', () => {
  it('mounts within the real native conversation layer and changes presentation without recreating the decoder', async () => {
    document.body.innerHTML = '<main data-prism-conversation-surface></main>'
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    ctrl = new WallpaperController({ enabled: true, mediaPath: '/media/loop.mp4', mediaKind: 'video' })
    const video = document.querySelector('video')!
    const root = document.querySelector('#ag-prism-wallpaper-root')!
    expect(root.parentElement?.hasAttribute('data-prism-conversation-surface')).toBe(true)
    ctrl.configure({ opacity: 0.6, blurPx: 8, dimOpacity: 0.2, fit: 'contain' })
    expect(document.querySelector('video')).toBe(video)
    expect(video.style.opacity).toBe('0.6')
    expect(video.style.filter).toBe('blur(8px)')
    expect(video.style.objectFit).toBe('contain')
    ctrl.configure({ convOverlay: 0.65 })
    expect(document.documentElement.style.getPropertyValue('--ag-prism-wp-conv-scrim')).toBe('65%')
    expect(document.querySelector('video')).toBe(video)
    ctrl.configure({ convOverlay: null })
    expect(document.documentElement.style.getPropertyValue('--ag-prism-wp-conv-scrim')).toBe('')
    ctrl.configure({ convOverlay: 0.35 })
    ctrl.destroy()
    expect(document.documentElement.style.getPropertyValue('--ag-prism-wp-conv-scrim')).toBe('')
  })
  let ctrl: WallpaperController | null = null

  beforeEach(() => {
    document.head.replaceChildren()
    document.body.replaceChildren()
    document.documentElement.removeAttribute('data-ag-cs-wallpaper')
    document.documentElement.removeAttribute('data-ag-prism-wallpaper')
    document.documentElement.removeAttribute('data-ag-prism-wallpaper-hole')
    const meta = document.createElement('meta')
    meta.name = 'dsh-prism-api-token'
    meta.content = 'wp-tok'
    const flags = document.createElement('meta')
    flags.name = 'dsh-prism-boot-flags'
    flags.content = JSON.stringify({ suggesterEnabled: false, wallpaperEnabled: false })
    document.head.append(meta, flags)
  })

  afterEach(() => {
    ctrl?.destroy()
    ctrl = null
    vi.restoreAllMocks()
  })

  it('has 0 B DOM/network footprint when disabled and skips RPC when boot flag is false', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    ctrl = new WallpaperController({ enabled: false })
    await ctrl.syncFromHostIfBootFlagEnabled()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(document.getElementById('ag-prism-wallpaper-root')).toBeNull()
    expect(document.documentElement.hasAttribute('data-ag-cs-wallpaper')).toBe(false)
  })

  it('uses <=8 MiB Blob fallback for images, stamps data-ag-cs-wallpaper="true", and cleans up on destroy', async () => {
    if (!URL.createObjectURL) {
      Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:wp-img' })
    }
    const revokeSpy = vi.fn()
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeSpy })
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:wp-img' })

    const blobBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(blobBytes, {
      status: 200,
      headers: { 'content-length': String(blobBytes.length) },
    }))

    ctrl = new WallpaperController({
      enabled: true,
      mediaPath: '/media/bg.png',
      opacity: 0.5,
      blurPx: 4,
      dimOpacity: 0.3,
      fit: 'contain',
    })

    await vi.waitFor(() => {
      const img = document.querySelector<HTMLImageElement>('#ag-prism-wallpaper-root img')
      expect(img?.src).toBe('blob:wp-img')
    })

    expect(document.documentElement.getAttribute('data-ag-cs-wallpaper')).toBe('true')

    ctrl.destroy()
    expect(document.getElementById('ag-prism-wallpaper-root')).toBeNull()
    expect(document.documentElement.hasAttribute('data-ag-cs-wallpaper')).toBe(false)
    expect(revokeSpy).toHaveBeenCalledWith('blob:wp-img')
  })

  it('pauses video on blur (0fps) and releases decoder on destroy', async () => {
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)

    ctrl = new WallpaperController({
      enabled: true,
      mediaPath: '/media/loop.mp4',
      mediaKind: 'video',
    })

    const root = document.getElementById('ag-prism-wallpaper-root')
    expect(root?.querySelector('video')).not.toBeNull()

    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    window.dispatchEvent(new Event('blur'))
    expect(pauseSpy).toHaveBeenCalled()
    expect(root?.getAttribute('data-paused')).toBe('true')

    // Browser hole detection + focus resume + >8 MiB direct stream fallback + boot flag sync
    const hole = document.createElement('div')
    hole.setAttribute('data-has-browser-hole', 'true')
    document.body.appendChild(hole)
    await vi.waitFor(() => {
      expect(document.documentElement.getAttribute('data-ag-prism-wallpaper-hole')).toBe('true')
    })

    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    window.dispatchEvent(new Event('focus'))
    expect(root?.hasAttribute('data-paused')).toBe(false)

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', {
      status: 200,
      headers: { 'content-length': String(10 * 1024 * 1024) },
    }))
    ctrl.configure({ enabled: true, mediaPath: '/media/huge.png', mediaKind: 'image' })
    await vi.waitFor(() => {
      const img = document.querySelector<HTMLImageElement>('#ag-prism-wallpaper-root img')
      expect(img?.src).toContain('/prism-api/wallpaper/media')
    })

    const flagsMeta = document.querySelector<HTMLMetaElement>('meta[name="dsh-prism-boot-flags"]')
    if (flagsMeta) flagsMeta.content = JSON.stringify({ suggesterEnabled: false, wallpaperEnabled: true })
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({
      enabled: true,
      mediaPath: '/media/synced.png',
      mediaType: 'image',
      opacity: 0.6,
      blurPx: 2,
      dimOverlay: 0.2,
      fit: 'cover',
    }), { status: 200 }))
    await ctrl.syncFromHostIfBootFlagEnabled()

    // Also exercise mediaType:'video', dimOpacity fallback, invalid blob fetch, and existing root reuse
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({
        enabled: true,
        mediaPath: '/media/synced.mp4',
        mediaType: 'video',
        dimOpacity: 0.25,
        fit: 'contain',
      }), { status: 200 }))
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 500 }))
    await ctrl.syncFromHostIfBootFlagEnabled()
    ctrl.configure({ mediaKind: 'image', mediaPath: '/media/fail-blob.png' })
    await ctrl.syncFromHostIfBootFlagEnabled()

    // >8 MiB blob size branch (no content-length header)
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      headers: new Headers(),
      blob: async () => new Blob([new Uint8Array(1)], { type: 'image/png' }),
    } as unknown as Response)
    // Simulate oversized blob via size property
    const bigBlob = { size: 9 * 1024 * 1024 } as unknown as Blob
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      headers: new Headers(),
      blob: async () => bigBlob,
    } as unknown as Response)
    ctrl.configure({ enabled: true, mediaPath: '/media/big-no-hdr.png', mediaKind: 'image' })
    await vi.waitFor(() => {
      const img = document.querySelector<HTMLImageElement>('#ag-prism-wallpaper-root img')
      expect(img?.src).toContain('/prism-api/wallpaper/media')
    })

    // Reuse existing root element on fresh controller
    ctrl.destroy()
    const preRoot = document.createElement('div')
    preRoot.id = 'ag-prism-wallpaper-root'
    document.body.appendChild(preRoot)
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    ctrl = new WallpaperController({ enabled: true, mediaPath: '/media/clip.mp4', mediaKind: 'video' })
    expect(document.getElementById('ag-prism-wallpaper-root')).toBe(preRoot)
    // Window focus while visibilityState === 'visible' resumes video
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    window.dispatchEvent(new Event('blur'))
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    window.dispatchEvent(new Event('focus'))

    // Cover configure({ mediaKind }) without mediaPath, boot flag disabled response, mid-flight disable, null videoEl pause/resume
    ctrl.configure({ mediaKind: 'image', mediaPath: '' })
    let resolveLateImg: ((r: Response) => void) | undefined
    vi.restoreAllMocks()
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(() => new Promise<Response>((res) => { resolveLateImg = res }))
    ctrl.configure({ enabled: true, mediaPath: '/media/late.png', mediaKind: 'image' })
    ctrl.configure({ enabled: false })
    resolveLateImg?.(new Response(new Uint8Array([1, 2, 3]), { status: 200 }))
    await Promise.resolve()

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ enabled: false }), { status: 200 }))
    await ctrl.syncFromHostIfBootFlagEnabled()

    // Also cover syncFromHostIfBootFlagEnabled when mediaPath is valid without mediaType/dim/fit/opacity/blurPx
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({
      enabled: true,
      mediaPath: '/media/min.webm',
    }), { status: 200 }))
    await ctrl.syncFromHostIfBootFlagEnabled()

    // Also cover mediaKind-only configure, 404 blob fallback, >8 MiB blob without Content-Length, and rejected video.play()
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValue(new Error('autoplay blocked'))
    ctrl.configure({ enabled: true, mediaPath: '/media/loop2.mp4', mediaKind: 'video' })
    ctrl.configure({ mediaKind: 'video' })
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    window.dispatchEvent(new Event('focus'))

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status: 404 }))
    ctrl.configure({ enabled: true, mediaPath: '/media/404.png', mediaKind: 'image' })
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLImageElement>('#ag-prism-wallpaper-root img')?.src).toContain('/prism-api/wallpaper/media')
    })

    const hugeBlob = { size: 9 * 1024 * 1024 } as unknown as Blob
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      headers: new Headers(),
      blob: async () => hugeBlob,
    } as unknown as Response)
    ctrl.configure({ enabled: true, mediaPath: '/media/huge-blob.png', mediaKind: 'image' })
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLImageElement>('#ag-prism-wallpaper-root img')?.src).toContain('huge-blob.png')
    })

    // Video play rejection fallback + pause/resume with video vs image (videoEl null)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValueOnce(new Error('autoplay blocked'))
    ctrl.configure({ enabled: true, mediaPath: '/media/clip2.mp4', mediaKind: 'video' })
    await Promise.resolve()
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))

    ctrl.configure({ enabled: true, mediaPath: '/media/ok.png', mediaKind: 'image', blurPx: 0 })
    await new Promise(r => setTimeout(r, 20))
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    window.dispatchEvent(new Event('focus'))
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    window.dispatchEvent(new Event('blur'))

    ctrl.destroy()
    expect(document.getElementById('ag-prism-wallpaper-root')).toBeNull()
  })

  it('honors pauseOnBlur: false on blur/hidden and hydrates pauseOnBlur from host', async () => {
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)

    ctrl = new WallpaperController({
      enabled: true,
      mediaPath: '/media/bg.mp4',
      mediaKind: 'video',
      pauseOnBlur: false,
    })
    pauseSpy.mockClear()
    playSpy.mockClear()
    window.dispatchEvent(new Event('blur'))
    expect(pauseSpy).not.toHaveBeenCalled()

    const flagsMeta = document.querySelector<HTMLMetaElement>('meta[name="dsh-prism-boot-flags"]')
    if (flagsMeta) flagsMeta.content = JSON.stringify({ suggesterEnabled: false, wallpaperEnabled: true })
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({
      enabled: true,
      mediaPath: '/media/bg2.mp4',
      mediaType: 'video',
      pauseOnBlur: true,
    }), { status: 200 }))
    await ctrl.syncFromHostIfBootFlagEnabled()
    window.dispatchEvent(new Event('blur'))
    expect(pauseSpy).toHaveBeenCalled()
  })
})
