// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/dom'
import { WallpaperLivingStage } from '../src/theme/client/runtime/wallpaper-living.ts'
import { WALLPAPER_OPTICS_DEFAULTS } from '../src/theme/shared/wallpaper-optics.ts'
import { buildFallbackDna } from '../src/theme/client/runtime/wallpaper-upstream/optics-dna.cjs'

let stage: WallpaperLivingStage | undefined
let streaming = false
let objectSequence = 0
let blobs: Array<BlobCallback>
let draws: Array<{ width: number; height: number }>
const edit = vi.fn()
const dna = buildFallbackDna([80, 140, 210], false)
const revoked: string[] = []
const pixels = (width: number, height: number) => {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let index = 0; index < data.length; index += 4) data.set([80, 140, 210, 255], index)
  return { width, height, data }
}

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-09T12:00:00Z'))
  blobs = []; draws = []; streaming = false; revoked.length = 0; objectSequence = 0
  document.documentElement.setAttribute('data-ag-cs-theme', 'dark')
  document.documentElement.setAttribute('data-ag-cs-lang', 'zh-CN')
  document.documentElement.setAttribute('data-ag-cs-motion', 'standard')
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  Object.defineProperty(window.URL, 'createObjectURL', { configurable: true, value: vi.fn(() => `blob:mica-${++objectSequence}`) })
  Object.defineProperty(window.URL, 'revokeObjectURL', { configurable: true, value: vi.fn(value => revoked.push(value)) })
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function(callback) { blobs.push(callback) })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function() {
    const canvas = this
    return { fillRect() {}, clearRect() {}, drawImage() { draws.push({ width: canvas.width, height: canvas.height }) },
      getImageData: (_x: number, _y: number, width: number, height: number) => pixels(width, height) } as unknown as CanvasRenderingContext2D
  })
  document.body.innerHTML = `<header data-prism-compact-header></header><aside data-sidebar-root><div data-sidebar-scrollport></div></aside>
    <main data-prism-conversation-surface><div id="ag-prism-wallpaper-root"></div><div data-conversation-content></div><div data-composer-card contenteditable="true"></div><div data-prism-home-stack></div></main>
    <aside data-prism-guide-surface></aside>`
  stage = new WallpaperLivingStage(document, window, { edit, isStreaming: () => streaming })
})
afterEach(() => {
  stage?.destroy(); stage = undefined
  document.body.replaceChildren()
  for (const attribute of [...document.documentElement.attributes]) if (attribute.name.startsWith('data-ag-') || attribute.name.startsWith('data-prism-')) document.documentElement.removeAttribute(attribute.name)
  vi.restoreAllMocks(); vi.clearAllMocks(); vi.useRealTimers()
})
function configure(media: HTMLImageElement | HTMLVideoElement | undefined, options = { ...WALLPAPER_OPTICS_DEFAULTS }) {
  stage!.configure(document.getElementById('ag-prism-wallpaper-root')!, options, media, dna, '/artwork/Scenic image.png', 'cover')
}
function image() {
  const media = document.createElement('img')
  Object.defineProperties(media, { naturalWidth: { value: 960 }, naturalHeight: { value: 540 }, complete: { value: true } })
  media.src = 'blob:original-image'; document.getElementById('ag-prism-wallpaper-root')!.append(media)
  return media
}
function status() { return JSON.parse(document.getElementById('ag-prism-wallpaper-root')!.dataset.prismWallpaperLiving!) }

describe('native contracts for upstream living wallpaper modules', () => {
  it('updates theater and breathing on native session state without reconfiguring the media', () => {
    configure(undefined)
    expect(status().currentAct).toBe('home-editorial')
    streaming = true
    stage!.syncAgentSignals()
    expect(status().currentAct).toBe('agentic-thinking')
    expect(document.documentElement.getAttribute('data-ag-prism-wp-breath')).toBe('1')
    streaming = false
    stage!.syncAgentSignals()
    expect(status().currentAct).toBe('home-editorial')
    vi.advanceTimersByTime(1200)
    expect(document.documentElement.hasAttribute('data-ag-prism-wp-breath')).toBe(false)
  })
  it('creates the original nine-locale plaque on home only, retains its nodes during unchanged updates and delegates persistent edits to the native owner', () => {
    configure(undefined)
    const plaque = document.querySelector<HTMLElement>('[data-testid="prism-wp-home-plaque"]')!
    expect(plaque.hidden).toBe(false)
    expect(plaque.textContent).toContain('Scenic image')
    const swatch = plaque.querySelector('[data-swatch-index="1"]')!
    configure(undefined)
    expect(plaque.querySelector('[data-swatch-index="1"]')).toBe(swatch)
    fireEvent.click(swatch)
    expect(edit).toHaveBeenLastCalledWith({ selectedSwatchIndex: 1 })
    fireEvent.click(plaque.querySelector('[data-testid="prism-wp-plaque-hide"]')!)
    expect(edit).toHaveBeenLastCalledWith({ homePlaque: false })
    configure(undefined, { ...WALLPAPER_OPTICS_DEFAULTS, homePlaque: false })
    expect(document.querySelector('#ag-prism-wp-plaque')).toBeNull()
    configure(undefined)
    expect(document.querySelector('#ag-prism-wp-plaque')).not.toBeNull()
    document.querySelector('[data-prism-home-stack]')!.remove(); configure(undefined)
    expect((document.querySelector('#ag-prism-wp-plaque') as HTMLElement).hidden).toBe(true)
    expect(status().currentAct).toBe('focus-coding')
    for (const key of ['__agPrismWpLivingStage', '__agPrismWpMicaSampler', '__agPrismWpHomePlaque', '__agPrismWpAdmire']) expect((window as unknown as Record<string, unknown>)[key]).toBeUndefined()
  })

  it('commits all five original static Mica zones together, revokes their textures on teardown and rejects late asynchronous bakes', () => {
    configure(image())
    expect(blobs).toHaveLength(5)
    const pending = blobs.splice(0)
    for (const settle of pending) settle(new Blob(['pixels'], { type: 'image/webp' }))
    for (const [selector, variable] of [
      ['[data-prism-compact-header]', '--ag-wp-mica-top'], ['[data-sidebar-root]', '--ag-wp-mica-side'],
      ['[data-prism-guide-surface]', '--ag-wp-mica-aux'], ['[data-composer-card]', '--ag-wp-mica-input'], ['[data-conversation-content]', '--ag-wp-mica-read'],
    ]) expect(document.querySelector<HTMLElement>(selector)!.style.getPropertyValue(variable)).toMatch(/^url\("blob:mica-/)
    expect(document.documentElement.getAttribute('data-ag-wp-mica')).toBe('1')
    const media = image(); configure(media)
    expect(blobs).toHaveLength(5)
    stage!.destroy()
    for (const settle of blobs.splice(0)) settle(new Blob(['late']))
    expect(revoked.sort()).toEqual(['blob:mica-1', 'blob:mica-2', 'blob:mica-3', 'blob:mica-4', 'blob:mica-5'])
    expect(objectSequence).toBe(5)
    expect(document.querySelector('[style*="--ag-wp-mica"]')).toBeNull()
    expect(document.documentElement.hasAttribute('data-ag-wp-mica')).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('shares real video-frame scheduling, freezes on native streaming/input/capture and releases callbacks without changing native nodes', () => {
    const media = document.createElement('video')
    Object.defineProperties(media, { readyState: { value: 4 }, paused: { value: false } })
    let sequence = 0
    const frames = new Map<number, VideoFrameRequestCallback>()
    media.requestVideoFrameCallback = callback => { frames.set(++sequence, callback); return sequence }
    media.cancelVideoFrameCallback = id => { frames.delete(id) }
    configure(media)
    expect(frames.size).toBe(1)
    expect(status()).toMatchObject({ ambilightActive: true, micaActive: true })
    const runFrame = (time: number) => {
      const [id, callback] = [...frames][0]; frames.delete(id)
      callback(time, {} as VideoFrameCallbackMetadata)
    }
    runFrame(2000)
    const root = document.getElementById('ag-prism-wallpaper-root')!
    expect(root.getAttribute('data-ag-prism-wp-amb')).toBe('1')
    const sampled = draws.length
    streaming = true; configure(media, { ...WALLPAPER_OPTICS_DEFAULTS, vibe: 'ambient' })
    expect(document.documentElement.hasAttribute('data-ag-prism-wp-breath')).toBe(false)
    configure(media)
    expect(document.documentElement.getAttribute('data-ag-prism-wp-breath')).toBe('1')
    expect(status().currentAct).toBe('agentic-thinking')
    runFrame(4000)
    expect(draws).toHaveLength(sampled)
    streaming = false; configure(media, { ...WALLPAPER_OPTICS_DEFAULTS, vibe: 'static' })
    expect(status()).toMatchObject({ ambilightActive: false, micaActive: true })
    configure(media)
    stage!.pause(true)
    expect(frames.size).toBe(0)
    stage!.pause(false)
    expect(frames.size).toBe(1)
    document.documentElement.setAttribute('data-ag-cs-perf-mode', 'performance'); configure(media)
    expect(frames.size).toBe(0)
    expect(document.documentElement.hasAttribute('data-ag-wp-mica')).toBe(false)
    stage!.destroy()
    expect(root.querySelector('.ag-prism-wp-ambient')?.style.opacity).toBe('0')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('holds the last video Mica colors during native typing and scroll, resumes after the upstream cooldown and cancels the shared frame on source replacement', () => {
    const media = document.createElement('video')
    Object.defineProperties(media, { readyState: { value: 4 }, paused: { value: false } })
    let sequence = 0
    const frames = new Map<number, VideoFrameRequestCallback>()
    media.requestVideoFrameCallback = callback => { frames.set(++sequence, callback); return sequence }
    media.cancelVideoFrameCallback = id => { frames.delete(id) }
    configure(media, { ...WALLPAPER_OPTICS_DEFAULTS, ambilight: false })
    const runFrame = (time: number) => {
      expect(frames.size).toBe(1)
      const [id, callback] = [...frames][0]; frames.delete(id)
      callback(time, {} as VideoFrameCallbackMetadata)
    }
    runFrame(2000)
    const beforeInput = draws.length
    const input = document.querySelector('[data-composer-card]')!
    fireEvent.keyDown(input, { key: 'x' })
    runFrame(4000)
    expect(draws).toHaveLength(beforeInput)
    vi.advanceTimersByTime(251)
    runFrame(6000)
    expect(draws.length).toBeGreaterThan(beforeInput)
    const beforeScroll = draws.length
    fireEvent.scroll(document.querySelector('[data-conversation-content]')!)
    runFrame(8000)
    expect(draws).toHaveLength(beforeScroll)
    vi.advanceTimersByTime(321)
    runFrame(10000)
    expect(draws.length).toBeGreaterThan(beforeScroll)
    configure(image())
    expect(frames.size).toBe(0)
    expect(blobs).toHaveLength(5)
  })

  it('retains upstream keyboard admire while protecting the native editor, transcript, sidebar and theme capture', () => {
    configure(undefined)
    const composer = document.querySelector<HTMLElement>('[data-composer-card]')!
    composer.focus(); fireEvent.keyDown(composer, { key: 'v', altKey: true, shiftKey: true })
    expect(document.documentElement.hasAttribute('data-ag-wp-admire')).toBe(false)
    composer.blur(); fireEvent.keyDown(document.body, { key: 'v', altKey: true, shiftKey: true })
    expect(document.documentElement.getAttribute('data-ag-wp-admire')).toBe('1')
    vi.advanceTimersByTime(300); fireEvent.keyUp(document.body, { key: 'v' })
    expect(document.documentElement.hasAttribute('data-ag-wp-admire')).toBe(false)
    fireEvent.doubleClick(document.querySelector('[data-sidebar-root]')!)
    expect(document.documentElement.hasAttribute('data-ag-wp-admire')).toBe(false)
    fireEvent.doubleClick(document.querySelector('[data-prism-conversation-surface]')!)
    expect(document.documentElement.hasAttribute('data-ag-wp-admire')).toBe(true)
    stage!.pause(true)
    expect(document.documentElement.hasAttribute('data-ag-wp-admire')).toBe(false)
    fireEvent.keyDown(document.body, { key: 'v', altKey: true, shiftKey: true })
    fireEvent.doubleClick(document.querySelector('[data-prism-conversation-surface]')!)
    expect(document.documentElement.hasAttribute('data-ag-wp-admire')).toBe(false)
  })
})
