// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WallpaperCurator } from '../src/theme/client/runtime/wallpaper-curator.ts'
import { WALLPAPER_OPTICS_DEFAULTS } from '../src/theme/shared/wallpaper-optics.ts'

let curator: WallpaperCurator
let root: HTMLElement
const draws = vi.fn()
let canvases: HTMLCanvasElement[]
let darkFrame: boolean

beforeEach(() => {
  canvases = []
  darkFrame = false
  root = document.createElement('div'); document.body.append(root)
  document.documentElement.setAttribute('data-ag-cs-theme', 'dark')
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function(kind) {
    if (kind !== '2d') return null
    canvases.push(this)
    return { clearRect() {}, drawImage: draws, getImageData: (_x: number, _y: number, width: number, height: number) => {
      const data = new Uint8ClampedArray(width * height * 4)
      for (let index = 0; index < data.length; index += 4) {
        data.set(darkFrame ? [0, 0, 0, 255] : [40 + index % 137, 100, 180, 255], index)
      }
      return { data, width, height }
    } } as unknown as CanvasRenderingContext2D
  })
  curator = new WallpaperCurator(document, window)
})
afterEach(() => {
  curator.destroy(); root.remove(); document.documentElement.removeAttribute('data-ag-cs-theme')
  vi.restoreAllMocks(); vi.clearAllMocks()
})
const configure = (media?: HTMLImageElement) => curator.configure(root, { ...WALLPAPER_OPTICS_DEFAULTS }, 0.55, '/artwork/image.png', 'cover', 0, media)
function image(ready = true) {
  const media = document.createElement('img')
  media.src = 'blob:isolated-artwork'
  Object.defineProperty(media, 'naturalWidth', { value: ready ? 960 : 0, configurable: true })
  return media
}

describe('retained optical director on native wallpaper state', () => {
  it('replaces dark startup video DNA with a decoded color frame and ignores a released decoder', () => {
    const media = document.createElement('video')
    media.src = 'blob:isolated-video'
    Object.defineProperty(media, 'readyState', { value: 2 })
    darkFrame = true
    curator.configure(root, { ...WALLPAPER_OPTICS_DEFAULTS }, 0.55, '/artwork/video.webm', 'cover', 0, media)
    expect(curator.motionPaletteReady).toBe(false)
    expect(draws).toHaveBeenCalledTimes(1)
    darkFrame = false
    curator.resampleVideo(media)
    expect(curator.motionPaletteReady).toBe(true)
    expect(draws).toHaveBeenCalledTimes(2)
    configure(image())
    curator.resampleVideo(media)
    expect(draws).toHaveBeenCalledTimes(3)
  })

  it('waits for decode, reads only one bounded frame per source/theme and releases the sampling canvas', () => {
    const media = image(false)
    configure(media)
    expect(draws).not.toHaveBeenCalled()
    Object.defineProperty(media, 'naturalWidth', { value: 960 })
    expect(configure(media).pixelCount).toBe(64 * 36)
    expect(draws).toHaveBeenLastCalledWith(media, 0, 0, 64, 36)
    configure(media); configure(media)
    expect(draws).toHaveBeenCalledTimes(1)
    document.documentElement.setAttribute('data-ag-cs-theme', 'light')
    configure(media)
    expect(draws).toHaveBeenCalledTimes(2)
    configure(image())
    expect(draws).toHaveBeenCalledTimes(3)
    curator.destroy()
    expect(canvases.every(canvas => canvas.width === 0 && canvas.height === 0)).toBe(true)
  })

  it('publishes real recommendations and stage status only on change without persisting settings or messaging foreign frames', () => {
    const telemetry = vi.fn(), post = vi.spyOn(window, 'postMessage')
    window.addEventListener('dsh:prism:wallpaper-curator', telemetry)
    configure(image())
    const status = { currentAct: 'focus-coding', webglActive: true,
      depthSandwich: { active: false, reason: 'non-home-act' } }
    curator.publish(status, 0.6); curator.publish(status, 0.6)
    expect(telemetry).toHaveBeenCalledTimes(1)
    expect(JSON.parse(root.dataset.prismWallpaperCurator!)).toMatchObject({
      webglActive: true, theaterAct: 'focus-coding', mediaKey: 'path:/artwork/image.png',
      depthSandwichState: { active: false, reason: 'non-home-act' },
    })
    expect(post).not.toHaveBeenCalled()
    curator.publish({ ...status, webglActive: false }, 0.6)
    expect(telemetry).toHaveBeenCalledTimes(2)
    curator.destroy(); curator.publish(status, 0.6)
    expect(telemetry).toHaveBeenCalledTimes(2)
    window.removeEventListener('dsh:prism:wallpaper-curator', telemetry)
  })

  it('publishes active recipe customization and the rendered APCA measurement', () => {
    const optics = { ...WALLPAPER_OPTICS_DEFAULTS }
    const media = image()
    const snapshot = () => JSON.parse(root.dataset.prismWallpaperCurator!)
    const contrast = { currentContrast: 4.8, currentApcaLc: -61.2847 }
    curator.configure(root, optics, 0.93, '/artwork/image.png', 'cover', 0, media,
      { customized: true, mediaKey: 'steam:1234' })
    curator.publish({}, 0, contrast)
    expect(snapshot()).toMatchObject({ customized: true, apcaLc: -61.28, mediaKey: 'steam:1234' })

    curator.configure(root, optics, 0.36, '/artwork/image.png', 'cover', 0, media, { mediaKey: 'steam:1234' })
    curator.publish({}, 0, contrast)
    expect(snapshot()).toMatchObject({ customized: false, apcaLc: -61.28 })
    expect(draws).toHaveBeenCalledTimes(1)
  })

  it('analyzes live RGBA, samples a main-thread canvas, and clears the analysis on a hot scene switch', () => {
    const optics = { ...WALLPAPER_OPTICS_DEFAULTS }
    const canvas = document.createElement('canvas')
    const path = '/artwork/scene-cover.png'
    const render = (hasFrame: boolean, sample: { rgba: Uint8ClampedArray; width: number; height: number } | null,
      mediaKey = 'steam:1234') => curator.configure(root, optics, 0.55, path, 'cover', 0, undefined,
      { mediaKey, live: { canvas, hasFrame, sample } })
    expect(render(false, null).isFallbackDna).toBe(true)
    const black = new Uint8ClampedArray(8 * 8 * 4)
    const color = new Uint8ClampedArray(black.length)
    for (let i = 0; i < black.length; i += 4) {
      black.set([0, 0, 0, 255], i)
      color.set([12, 155 + i % 70, 62, 255], i)
    }
    render(true, { rgba: black, width: 8, height: 8 })
    expect(curator.motionPaletteReady).toBe(false)
    const analyzed = render(true, { rgba: color, width: 8, height: 8 })
    expect(analyzed.pixelCount).toBe(64)
    expect(analyzed.isFallbackDna).not.toBe(true)
    expect(curator.motionPaletteReady).toBe(true)
    expect(draws).not.toHaveBeenCalled()
    expect(render(false, null, 'steam:4567').isFallbackDna).toBe(true)
    expect(render(true, null, 'steam:4567').pixelCount).toBe(64 * 36)
    expect(draws).toHaveBeenLastCalledWith(canvas, 0, 0, 64, 36)
  })
})
