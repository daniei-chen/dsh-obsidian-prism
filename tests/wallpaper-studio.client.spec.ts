// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WallpaperController } from '../src/theme/client/runtime/wallpaper-controller.ts'
import { WALLPAPER_COMPARE_TOGGLE } from '../src/theme/client/runtime/wallpaper-comparison.ts'
import { readWallpaperRuntimeStatus, WALLPAPER_RUNTIME_STATUS_EVENT, type WallpaperRuntimeStatus } from '../src/theme/shared/wallpaper-runtime-status.ts'

describe('WallpaperController', () => {
  it('shares performance and reduced-motion decoder gates with live scenes', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    document.documentElement.setAttribute('data-ag-cs-perf-mode', 'performance')
    ctrl = new WallpaperController({ enabled: true, mediaPath: '/media/performance.webm', mediaKind: 'video' })
    expect(document.querySelector('video')?.autoplay).toBe(false)
    expect(play).not.toHaveBeenCalled()
    expect(pause).toHaveBeenCalled()
    document.documentElement.removeAttribute('data-ag-cs-perf-mode')
    window.dispatchEvent(new Event('focus'))
    await vi.waitFor(() => expect(play).toHaveBeenCalledTimes(1))
    document.documentElement.setAttribute('data-ag-cs-motion', 'off')
    await vi.waitFor(() => expect(document.querySelector('#ag-prism-wallpaper-root')?.getAttribute('data-paused')).toBe('true'))
    expect(play).toHaveBeenCalledTimes(1)
    document.documentElement.removeAttribute('data-ag-cs-motion')
    window.dispatchEvent(new Event('focus'))
    await vi.waitFor(() => expect(play).toHaveBeenCalledTimes(2))
  })

  it('does not retry an autoplay-policy rejection on every DOM mutation or focus event', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValue(new DOMException('Gesture required', 'NotAllowedError'))
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    ctrl = new WallpaperController({ enabled: true, mediaPath: '/media/gesture.webm', mediaKind: 'video' })
    await vi.waitFor(() => expect(play).toHaveBeenCalledTimes(1))
    await Promise.resolve(); await Promise.resolve()
    for (let index = 0; index < 6; index++) {
      document.body.append(document.createElement('span'))
      window.dispatchEvent(new Event('focus'))
      await Promise.resolve()
    }
    expect(play).toHaveBeenCalledTimes(1)
    ctrl.configure({ mediaPath: '/media/other.webm' })
    await vi.waitFor(() => expect(play).toHaveBeenCalledTimes(2))
  })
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

  it('retries a failed video load once and cancels old deadlines after switching to a new source', async () => {
    vi.useFakeTimers()
    try {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
      const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
      ctrl = new WallpaperController({ enabled: true, mediaPath: '/media/first.webm', pauseOnBlur: false })
      const root = document.querySelector('#ag-prism-wallpaper-root')!
      const first = root.querySelector('video')!
      first.dispatchEvent(new Event('error'))
      first.dispatchEvent(new Event('error'))
      await vi.advanceTimersByTimeAsync(239)
      expect(load).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(load.mock.instances).toEqual([first])
      expect(root.querySelector('video')).toBe(first)
      first.dispatchEvent(new Event('error'))
      expect(root.getAttribute('data-prism-wallpaper-media-fallback')).toBe('video-stream-blocked')
      expect(root.querySelector('video')).toBeNull()
      expect(root.querySelector('canvas[data-prism-wallpaper-builtin]')).not.toBeNull()
      ctrl.configure({ mediaPath: '/media/second.webm' })
      const second = root.querySelector('video')!
      expect(root.hasAttribute('data-prism-wallpaper-media-fallback')).toBe(false)
      second.dispatchEvent(new Event('error'))
      ctrl.configure({ mediaPath: '/media/third.webm' })
      await vi.advanceTimersByTimeAsync(240)
      expect(load.mock.instances.filter(video => video === second)).toHaveLength(1) // Decoder disposal.
      expect(root.querySelector('video')?.getAttribute('src')).toContain('third.webm')
    } finally { vi.useRealTimers() }
  })

  it('finishes a media reveal at decode or its own deadline and clears it on disable', async () => {
    vi.useFakeTimers()
    try {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
      vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 404 }))
      ctrl = new WallpaperController({ enabled: true, mediaPath: '/media/first.webm', pauseOnBlur: false })
      const pending = () => document.querySelector('.ag-prism-wp-stage[data-prism-wallpaper-loading]')
      const first = pending()!.querySelector('video')!
      await vi.advanceTimersByTimeAsync(379)
      expect(pending()).not.toBeNull()
      await vi.advanceTimersByTimeAsync(1)
      expect(pending()).toBeNull()

      ctrl.configure({ mediaPath: '/media/first.png' })
      await vi.advanceTimersByTimeAsync(0)
      const image = pending()!.querySelector('img')!
      first.dispatchEvent(new Event('loadeddata'))
      await vi.advanceTimersByTimeAsync(319)
      expect(pending()?.querySelector('img')).toBe(image)
      image.dispatchEvent(new Event('load'))
      expect(pending()).toBeNull()

      ctrl.configure({ mediaPath: '/media/second.png' })
      await vi.advanceTimersByTimeAsync(0)
      const stage = pending()!
      expect(stage).not.toBeNull()
      ctrl.configure({ enabled: false })
      expect(stage.hasAttribute('data-prism-wallpaper-loading')).toBe(false)
      await vi.advanceTimersByTimeAsync(380)
      expect(document.querySelector('#ag-prism-wallpaper-root')).toBeNull()
    } finally { vi.useRealTimers() }
  })

  it('asks the Host for the failed image once and revokes the recovered Blob when disabled', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const makeUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:recovered-wallpaper')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).includes('/prism-api/wallpaper/media?')) return new Response(null, { status: 503 })
      expect(JSON.parse(String(init?.body))).toEqual({
        action: 'get-media-blob', params: { mediaPath: '/media/recovery.png' },
      })
      return new Response(JSON.stringify({ ok: true, mediaType: 'image', mimeType: 'image/png', base64: 'iVBORw0KGgo=' }))
    })
    ctrl = new WallpaperController({ enabled: true, mediaPath: '/media/recovery.png' })
    await vi.waitFor(() => expect(document.querySelector('#ag-prism-wallpaper-root img')).not.toBeNull())
    const image = document.querySelector<HTMLImageElement>('#ag-prism-wallpaper-root img')!
    image.dispatchEvent(new Event('error'))
    await vi.waitFor(() => expect(image.src).toBe('blob:recovered-wallpaper'))
    expect(image.getAttribute('data-render-mode')).toBe('blob-fallback')
    expect(makeUrl).toHaveBeenCalledTimes(1)
    image.dispatchEvent(new Event('error'))
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const root = document.getElementById('ag-prism-wallpaper-root')!
    expect(root.getAttribute('data-prism-wallpaper-media-fallback')).toBe('image-decode-failed')
    expect(root.getAttribute('data-prism-wallpaper-error')).toBe('image-decode-failed')
    expect(root.querySelector('canvas[data-prism-wallpaper-builtin]')).not.toBeNull()
    expect(ctrl.getDebugState()).toMatchObject({
      mediaPath: '/media/recovery.png', renderMode: 'fallback-builtin', lastError: 'image-decode-failed',
    })
    ctrl.configure({ enabled: false })
    expect(revoke).toHaveBeenCalledWith('blob:recovered-wallpaper')
  })

  let ctrl: WallpaperController | null = null
  const runtimeStatuses: WallpaperRuntimeStatus[] = []
  const onRuntimeStatus = (event: Event) => runtimeStatuses.push((event as CustomEvent<WallpaperRuntimeStatus>).detail)

  beforeEach(() => {
    runtimeStatuses.length = 0
    window.addEventListener(WALLPAPER_RUNTIME_STATUS_EVENT, onRuntimeStatus)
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
    window.removeEventListener(WALLPAPER_RUNTIME_STATUS_EVENT, onRuntimeStatus)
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

  it('publishes loading, decoded video and disabled states without claiming decode from a saved source', () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    ctrl = new WallpaperController({ enabled:true, mediaPath:'/media/runtime.webm', mediaKind:'video' })
    expect(runtimeStatuses.at(-1)).toMatchObject({ enabled:true, mediaKind:'video', mediaReady:false })
    const video = document.querySelector('video')!
    Object.defineProperty(video, 'readyState', { configurable:true, value:2 })
    video.dispatchEvent(new Event('loadeddata'))
    expect(runtimeStatuses.at(-1)).toMatchObject({ enabled:true, renderMode:'http', mediaReady:true })
    expect(readWallpaperRuntimeStatus(document)).toEqual(runtimeStatuses.at(-1))
    ctrl.configure({ enabled:false })
    expect(readWallpaperRuntimeStatus(document)).toBeUndefined()
    expect(runtimeStatuses.at(-1)).toMatchObject({ enabled:false, renderMode:'idle', mediaReady:false, lastError:'', mediaFallback:'' })
  })

  it('releases a held custom peek shortcut on reconfiguration and preserves editor input', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 404 }))
    ctrl = new WallpaperController({ enabled: true, mediaPath: '/media/wallpaper.png', peekHotkey: 'Ctrl+Shift+Q' })
    await vi.waitFor(() => expect(document.querySelector('#ag-prism-wallpaper-root img')).not.toBeNull())
    const held = () => document.documentElement.hasAttribute('data-prism-wallpaper-peek')
    const press = (target: EventTarget, key: string, init: KeyboardEventInit = {}) => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))
    press(document, 'q', { ctrlKey: true, shiftKey: true })
    expect(held()).toBe(true)
    ctrl.configure({ peekHotkey: 'Alt+Shift+P' })
    expect(held()).toBe(false)
    press(document, 'q', { ctrlKey: true, shiftKey: true })
    expect(held()).toBe(false)
    const editor = document.createElement('div')
    editor.setAttribute('role', 'textbox')
    const inside = editor.appendChild(document.createElement('span'))
    document.body.append(editor)
    expect(press(inside, 'p', { altKey: true, shiftKey: true })).toBe(true)
    expect(held()).toBe(false)
    press(document, 'p', { altKey: true, shiftKey: true })
    expect(held()).toBe(true)
    window.dispatchEvent(new Event('blur'))
    expect(held()).toBe(false)
  })

  it('clears still-image comparison on browser ownership and invalidates the old image before a replacement finishes', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 404 }))
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    ctrl = new WallpaperController({ enabled: true, mediaPath: '/media/first.png' })
    const root = document.getElementById('ag-prism-wallpaper-root')!
    await vi.waitFor(() => expect(root.querySelector('img')).not.toBeNull())
    const first = root.querySelector('img')!
    Object.defineProperty(first, 'naturalWidth', { value: 960 })
    first.dispatchEvent(new Event('load'))
    const toggle = () => window.dispatchEvent(new CustomEvent(WALLPAPER_COMPARE_TOGGLE, { detail: 'Compare original' }))
    const curtain = () => document.getElementById('ag-prism-wp-split-curtain')
    toggle()
    expect(curtain()).not.toBeNull()
    expect(root.querySelector<HTMLImageElement>('.ag-prism-wp-raw-mirror')?.src).toBe(first.src)

    const browser = document.createElement('div')
    browser.setAttribute('data-has-browser-hole', 'true')
    document.body.append(browser)
    await vi.waitFor(() => expect(curtain()).toBeNull())
    expect(root.hasAttribute('data-prism-wallpaper-compare-ready')).toBe(false)
    toggle()
    expect(curtain()).toBeNull()
    browser.remove()
    await vi.waitFor(() => expect(root.hasAttribute('data-prism-wallpaper-compare-ready')).toBe(true))
    expect(curtain()).toBeNull()
    toggle()

    let resolveReplacement!: (response: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { resolveReplacement = resolve }))
    ctrl.configure({ mediaPath: '/media/next.png' })
    expect(curtain()).toBeNull()
    expect(root.querySelector('img')).toBe(first)
    ctrl.configure({ opacity: 0.6 })
    toggle()
    expect(curtain()).toBeNull()
    resolveReplacement(new Response(null, { status: 404 }))
    await vi.waitFor(() => expect(first.isConnected).toBe(false))
    const next = root.querySelector('img')!
    Object.defineProperty(next, 'naturalWidth', { value: 960 })
    next.dispatchEvent(new Event('load'))
    toggle()
    expect(root.querySelector<HTMLImageElement>('.ag-prism-wp-raw-mirror')?.src).toBe(next.src)
    ctrl.destroy()
    expect(curtain()).toBeNull()
    expect(document.documentElement.hasAttribute('data-ag-prism-wp-split')).toBe(false)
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

    const root = document.getElementById('ag-prism-wallpaper-root')!
    const stage = root.querySelector(':scope > .ag-prism-wp-stage')
    expect(stage).not.toBeNull()
    expect(stage?.querySelector(':scope > img.ag-prism-wp-media.ag-prism-wallpaper-media')).not.toBeNull()
    expect(root.querySelector(':scope > .ag-prism-wp-dim.ag-prism-wallpaper-scrim')).not.toBeNull()

    expect(document.documentElement.getAttribute('data-ag-cs-wallpaper')).toBe('true')

    ctrl.destroy()
    expect(document.getElementById('ag-prism-wallpaper-root')).toBeNull()
    expect(document.documentElement.hasAttribute('data-ag-cs-wallpaper')).toBe(false)
    expect(revokeSpy).toHaveBeenCalledWith('blob:wp-img')
  })

  it('keeps video playing on blur, pauses for occlusion and releases decoder on destroy', async () => {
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
    expect(root?.hasAttribute('data-paused')).toBe(false)
    document.documentElement.setAttribute('data-prism-motion-occluded','1')
    window.dispatchEvent(new Event('dsh:prism:motion-visibility'))
    expect(pauseSpy).toHaveBeenCalled()
    expect(root?.getAttribute('data-paused')).toBe('true')

    document.documentElement.removeAttribute('data-prism-motion-occluded')

    // Browser hole detection + focus resume + >8 MiB direct stream fallback + boot flag sync
    const hole = document.createElement('div')
    hole.setAttribute('data-has-browser-hole', 'true')
    document.body.appendChild(hole)
    await vi.waitFor(() => {
      expect(document.documentElement.getAttribute('data-ag-prism-wallpaper-hole')).toBe('true')
    })

    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    window.dispatchEvent(new Event('focus'))
    expect(root?.hasAttribute('data-paused')).toBe(true)
    hole.remove()
    await vi.waitFor(() => expect(root?.hasAttribute('data-paused')).toBe(false))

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

  it('keeps playing after blur even when imported pauseOnBlur is true', async () => {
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
    pauseSpy.mockClear()
    window.dispatchEvent(new Event('blur'))
    expect(pauseSpy).not.toHaveBeenCalled()
  })

  it('keeps video muted, re-locks on volumechange, and removes the guard on release', () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    ctrl = new WallpaperController({ enabled: true, mediaPath: '/media/muted.webm', mediaKind: 'video' })
    const root = document.querySelector<HTMLElement>('#ag-prism-wallpaper-root')!
    const first = root.querySelector<HTMLVideoElement>('video')!
    expect(first.muted).toBe(true)
    expect(first.defaultMuted).toBe(true)
    expect(first.volume).toBe(0)

    first.muted = false
    first.defaultMuted = false
    first.volume = 0.75
    first.dispatchEvent(new Event('volumechange'))
    expect(first.muted).toBe(true)
    expect(first.defaultMuted).toBe(true)
    expect(first.volume).toBe(0)

    ctrl.configure({ mediaPath: '/media/muted-next.webm' })
    const second = root.querySelector<HTMLVideoElement>('video')!
    expect(second).not.toBe(first)
    expect(first.isConnected).toBe(false)
    expect(first.muted).toBe(true)
    expect(first.defaultMuted).toBe(true)
    expect(first.volume).toBe(0)
    first.muted = false
    first.volume = 0.4
    expect(first.muted).toBe(false)
    expect(first.volume).toBe(0.4)

    expect(second.muted).toBe(true)
    expect(second.defaultMuted).toBe(true)
    expect(second.volume).toBe(0)
    ctrl.destroy()
    expect(second.muted).toBe(true)
    expect(second.defaultMuted).toBe(true)
    expect(second.volume).toBe(0)
    second.muted = false
    second.volume = 0.3
    expect(second.muted).toBe(false)
    expect(second.volume).toBe(0.3)
  })

  it('preserves the saved image selection and shows a recoverable builtin fallback when decoding fails', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).includes('/prism-api/wallpaper/media?')) return new Response(null, { status: 503 })
      const body = JSON.parse(String(init?.body)) as { action?: string }
      if (body.action === 'get-media-blob') return new Response(JSON.stringify({ ok: false, error: 'blob-unavailable' }))
      return new Response(JSON.stringify({ ok: true }))
    })
    ctrl = new WallpaperController({ enabled: true, mediaPath: '/media/broken.png', opacity: 0.6, blurPx: 4 })
    await vi.waitFor(() => expect(document.querySelector('#ag-prism-wallpaper-root img')).not.toBeNull())
    const root = document.querySelector<HTMLElement>('#ag-prism-wallpaper-root')!
    const image = root.querySelector<HTMLImageElement>('img')!
    image.dispatchEvent(new Event('error'))
    await vi.waitFor(() => expect(root.querySelector('canvas[data-prism-wallpaper-builtin]')).not.toBeNull())

    expect(root.getAttribute('data-prism-wallpaper-media-fallback')).toBe('image-decode-failed')
    expect(root.getAttribute('data-prism-wallpaper-error')).toBe('image-decode-failed')
    expect(root.getAttribute('data-prism-wallpaper-render-mode')).toBe('fallback-builtin')
    expect(runtimeStatuses.at(-1)).toMatchObject({ enabled:true, renderMode:'fallback-builtin', mediaReady:true, mediaFallback:'image-decode-failed' })
    expect(root.querySelector('img')).toBeNull()
    expect(root.style.getPropertyValue('--ag-wp-opacity')).toBe('0.6')
    expect(root.style.getPropertyValue('--ag-wp-blur')).toBe('4px')
    expect(ctrl.getDebugState()).toMatchObject({
      enabled: true,
      source: 'local',
      mediaKind: 'image',
      mediaPath: '/media/broken.png',
      renderMode: 'fallback-builtin',
      lastError: 'image-decode-failed',
      mediaFallback: 'image-decode-failed',
    })
    const rpcActions = fetchMock.mock.calls
      .filter(([input]) => String(input).includes('/prism-api/wallpaper/rpc'))
      .map(([, init]) => (JSON.parse(String(init?.body)) as { action?: string }).action)
    expect(rpcActions).toEqual(['get-media-blob'])

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }))
    ctrl.configure({ mediaPath: '/media/working.png' })
    await vi.waitFor(() => expect(root.querySelector('img')?.getAttribute('src')).toContain('working.png'))
    expect(root.hasAttribute('data-prism-wallpaper-media-fallback')).toBe(false)
    expect(root.hasAttribute('data-prism-wallpaper-error')).toBe(false)
    expect(runtimeStatuses.at(-1)).toMatchObject({ enabled:true, renderMode:'http', mediaReady:false, lastError:'', mediaFallback:'' })
    expect(ctrl.getDebugState()).toMatchObject({
      mediaPath: '/media/working.png', renderMode: 'http', lastError: '', mediaFallback: '',
    })
  })

  it('preserves the active wallpaper while classifying startup config failures', async () => {
    const flags = document.querySelector<HTMLMetaElement>('meta[name="dsh-prism-boot-flags"]')!
    flags.content = JSON.stringify({ suggesterEnabled: false, wallpaperEnabled: true })
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).includes('/prism-api/wallpaper/media?')) return new Response(null, { status: 404 })
      throw new Error('unexpected rpc')
    })
    ctrl = new WallpaperController({ enabled: true, mediaPath: '/media/saved.png', opacity: 0.55 })
    await vi.waitFor(() => expect(document.querySelector('#ag-prism-wallpaper-root img')).not.toBeNull())
    const root = document.querySelector<HTMLElement>('#ag-prism-wallpaper-root')!
    const image = root.querySelector<HTMLImageElement>('img')!

    fetchMock.mockRejectedValueOnce(new Error('gateway offline'))
    await ctrl.syncFromHostIfBootFlagEnabled()
    expect(root.querySelector('img')).toBe(image)
    expect(root.getAttribute('data-prism-wallpaper-error')).toBe('bridge-offline')
    expect(ctrl.getDebugState()).toMatchObject({ lastError: 'bridge-offline' })
    expect(ctrl.getDebugState()).toMatchObject({
      enabled: true,
      source: 'local',
      mediaPath: '/media/saved.png',
      renderMode: 'http',
      lastError: 'bridge-offline',
    })
    const rpcCalls = () => fetchMock.mock.calls
      .filter(([input]) => String(input).includes('/prism-api/wallpaper/rpc'))
      .map(([, init]) => JSON.parse(String(init?.body)) as { action?: string })
    expect(rpcCalls()).toEqual([{ action: 'get-config' }])

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error: 'config unavailable' }), { status: 200 }))
    await ctrl.syncFromHostIfBootFlagEnabled()
    expect(root.querySelector('img')).toBe(image)
    expect(root.getAttribute('data-prism-wallpaper-error')).toBe('rpc-error')

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      ok: true,
      enabled: true,
      source: 'local',
      mediaPath: '/media/recovered.png',
      mediaType: 'image',
      opacity: 0.7,
    }), { status: 200 }))
    await ctrl.syncFromHostIfBootFlagEnabled()
    await vi.waitFor(() => expect(root.querySelector('img')?.getAttribute('src')).toContain('recovered.png'))
    expect(root.hasAttribute('data-prism-wallpaper-error')).toBe(false)
    expect(ctrl.getDebugState()).toMatchObject({
      enabled: true,
      source: 'local',
      mediaPath: '/media/recovered.png',
      renderMode: 'http',
      lastError: '',
    })
    expect(rpcCalls()).toEqual([
      { action: 'get-config' },
      { action: 'get-config' },
      { action: 'get-config' },
    ])
  })
})
