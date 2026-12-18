// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WallpaperController } from '../src/theme/client/runtime/wallpaper-controller.ts'
import { PRISM_API_DEFAULT_TIMEOUT_MS } from '../src/theme/client/runtime/prism-api.ts'

let controller: WallpaperController | null = null

function setBoot(enabled = true): void {
  document.querySelector<HTMLMetaElement>('meta[name="dsh-prism-boot-flags"]')!.content =
    JSON.stringify({ suggesterEnabled: false, wallpaperEnabled: enabled })
}

function requestAction(init: RequestInit | undefined): string | undefined {
  if (typeof init?.body !== 'string') return undefined
  return (JSON.parse(init.body) as { action?: string }).action
}

function deferResponse() {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>(yes => { resolve = yes })
  return { promise, resolve }
}

beforeEach(() => {
  document.head.innerHTML = `
    <meta name="dsh-prism-api-token" content="wallpaper-test-token">
    <meta name="dsh-prism-boot-flags" content='{"suggesterEnabled":false,"wallpaperEnabled":true}'>
  `
  document.body.replaceChildren()
  document.documentElement.removeAttribute('data-ag-cs-wallpaper')
  document.documentElement.removeAttribute('data-ag-prism-wallpaper')
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})

afterEach(() => {
  controller?.destroy()
  controller = null
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.head.replaceChildren()
  document.body.replaceChildren()
})

describe('wallpaper RPC lifecycle', () => {
  it('classifies a startup config deadline without replacing the active cover', async () => {
    vi.useFakeTimers()
    let configSignal: AbortSignal | undefined
    const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (String(input).includes('/prism-api/wallpaper/media?')) return Promise.resolve(new Response(null, { status: 404 }))
      configSignal = init?.signal ?? undefined
      return new Promise<Response>(() => {})
    })
    controller = new WallpaperController({ enabled: true, mediaPath: '/media/saved.png', opacity: 0.55 })
    await vi.advanceTimersByTimeAsync(0)
    const root = document.getElementById('ag-prism-wallpaper-root') as HTMLElement
    const image = root.querySelector('img')
    expect(image).not.toBeNull()

    const sync = controller.syncFromHostIfBootFlagEnabled()
    await vi.advanceTimersByTimeAsync(PRISM_API_DEFAULT_TIMEOUT_MS)
    await sync

    expect(configSignal?.aborted).toBe(true)
    expect(root.querySelector('img')).toBe(image)
    expect(root.getAttribute('data-prism-wallpaper-error')).toBe('rpc-timeout')
    expect(controller.getDebugState()).toMatchObject({ enabled: true, renderMode: 'http', lastError: 'rpc-timeout' })
    expect(fetcher.mock.calls.filter(([, init]) => requestAction(init) === 'get-config')).toHaveLength(1)
  })

  it('settles pending requests on destroy and ignores a late config response', async () => {
    vi.useFakeTimers()
    const late = deferResponse()
    let configSignal: AbortSignal | undefined
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (String(input).includes('/prism-api/wallpaper/media?')) return Promise.resolve(new Response(null, { status: 404 }))
      configSignal = init?.signal ?? undefined
      return late.promise
    })
    controller = new WallpaperController({ enabled: true, mediaPath: '/media/saved.png' })
    await vi.advanceTimersByTimeAsync(0)
    const pending = controller.syncFromHostIfBootFlagEnabled()
    await vi.advanceTimersByTimeAsync(0)

    controller.destroy()
    await pending
    expect(configSignal?.aborted).toBe(true)
    expect(document.getElementById('ag-prism-wallpaper-root')).toBeNull()

    late.resolve(new Response(JSON.stringify({
      ok: true, enabled: true, source: 'local', mediaPath: '/media/late.png', mediaType: 'image',
    }), { status: 200 }))
    await vi.advanceTimersByTimeAsync(0)
    expect(document.getElementById('ag-prism-wallpaper-root')).toBeNull()
    expect(controller.getDebugState()).toMatchObject({ enabled: false, renderMode: 'idle', lastError: '' })
  })

  it('times out live-scene restore once and leaves the selected cover in place', async () => {
    vi.useFakeTimers()
    const late = deferResponse()
    const actions: string[] = []
    let restoreSignal: AbortSignal | undefined
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (String(input).includes('/prism-api/wallpaper/media?')) return Promise.resolve(new Response(null, { status: 404 }))
      const action = requestAction(init)
      if (action) actions.push(action)
      if (action === 'restore-live-scene') {
        restoreSignal = init?.signal ?? undefined
        return late.promise
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    })
    controller = new WallpaperController({
      enabled: true,
      mediaPath: '/media/cover.png',
      restoreLiveScene: true,
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(actions).toEqual(['restore-live-scene'])
    const cover = document.querySelector('#ag-prism-wallpaper-root img')

    await vi.advanceTimersByTimeAsync(30_000)
    const root = document.getElementById('ag-prism-wallpaper-root')!
    expect(restoreSignal?.aborted).toBe(true)
    expect(root.querySelector('img')).toBe(cover)
    expect(root.getAttribute('data-prism-wallpaper-error')).toBe('rpc-timeout')
    expect(actions).toEqual(['restore-live-scene'])

    late.resolve(new Response(JSON.stringify({
      ok: true, enabled: true, mediaPath: '/media/cover.png',
      liveScene: { id: 'late-scene', port: 5192, token: 'synthetic', fps: 30, workshopId: '12345678' },
    }), { status: 200 }))
    await vi.advanceTimersByTimeAsync(0)
    expect(controller.getDebugState().renderMode).toBe('http')
    expect(actions).toEqual(['restore-live-scene'])
  })

  it('times out direct media fallback, classifies it, and still mounts the direct stream', async () => {
    vi.useFakeTimers()
    let mediaSignal: AbortSignal | undefined
    const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (String(input).includes('/prism-api/wallpaper/media?')) {
        mediaSignal = init?.signal ?? undefined
        return new Promise<Response>(() => {})
      }
      return Promise.reject(new Error('unexpected RPC'))
    })
    controller = new WallpaperController({ enabled: true, mediaPath: '/media/hanging.png' })
    await vi.advanceTimersByTimeAsync(PRISM_API_DEFAULT_TIMEOUT_MS)

    const root = document.getElementById('ag-prism-wallpaper-root')!
    expect(mediaSignal?.aborted).toBe(true)
    expect(root.getAttribute('data-prism-wallpaper-error')).toBe('rpc-timeout')
    expect(root.querySelector('img')?.getAttribute('src')).toContain('/prism-api/wallpaper/media?path=')
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it('times out Blob recovery once and never replays the late response', async () => {
    vi.useFakeTimers()
    const late = deferResponse()
    const actions: string[] = []
    const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (String(input).includes('/prism-api/wallpaper/media?')) return Promise.resolve(new Response(null, { status: 404 }))
      const action = requestAction(init)
      if (action) actions.push(action)
      if (action === 'get-media-blob') return late.promise
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    })
    controller = new WallpaperController({ enabled: true, mediaPath: '/media/broken.png' })
    await vi.advanceTimersByTimeAsync(0)
    const root = document.getElementById('ag-prism-wallpaper-root')!
    const image = root.querySelector('img')!
    image.dispatchEvent(new Event('error'))
    await vi.advanceTimersByTimeAsync(PRISM_API_DEFAULT_TIMEOUT_MS)

    expect(actions).toEqual(['get-media-blob'])
    expect(root.getAttribute('data-prism-wallpaper-error')).toBe('rpc-timeout')
    expect(root.getAttribute('data-prism-wallpaper-media-fallback')).toBe('image-decode-failed')
    expect(root.querySelector('[data-prism-wallpaper-builtin]')).not.toBeNull()
    const callsAtTimeout = fetcher.mock.calls.length

    late.resolve(new Response(JSON.stringify({
      ok: true, mediaType: 'image', mimeType: 'image/png', base64: 'iVBORw0KGgo=',
    }), { status: 200 }))
    await vi.advanceTimersByTimeAsync(0)
    expect(fetcher).toHaveBeenCalledTimes(callsAtTimeout)
    expect(actions).toEqual(['get-media-blob'])
    expect(root.getAttribute('data-prism-wallpaper-error')).toBe('rpc-timeout')
  })

  it('aborts an in-flight Blob recovery on destroy and ignores its late response', async () => {
    vi.useFakeTimers()
    const late = deferResponse()
    let blobSignal: AbortSignal | undefined
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (String(input).includes('/prism-api/wallpaper/media?')) return Promise.resolve(new Response(null, { status: 404 }))
      if (requestAction(init) === 'get-media-blob') {
        blobSignal = init?.signal ?? undefined
        return late.promise
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    })
    controller = new WallpaperController({ enabled: true, mediaPath: '/media/broken.png' })
    await vi.advanceTimersByTimeAsync(0)
    const image = document.querySelector('#ag-prism-wallpaper-root img')!
    image.dispatchEvent(new Event('error'))
    await vi.advanceTimersByTimeAsync(0)
    expect(blobSignal?.aborted).toBe(false)

    controller.destroy()
    await vi.advanceTimersByTimeAsync(0)
    expect(blobSignal?.aborted).toBe(true)
    expect(document.getElementById('ag-prism-wallpaper-root')).toBeNull()

    late.resolve(new Response(JSON.stringify({
      ok: true, mediaType: 'image', mimeType: 'image/png', base64: 'iVBORw0KGgo=',
    }), { status: 200 }))
    await vi.advanceTimersByTimeAsync(0)
    expect(document.getElementById('ag-prism-wallpaper-root')).toBeNull()
  })
})
