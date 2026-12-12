// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { SeasonalSnowController } from '../src/theme/client/runtime/seasonal-snow.ts'
import { createOfficialSnowRenderer, isOfficialSnowSeason, OFFICIAL_SNOW_LIGHT } from '../src/theme/client/runtime/antigravity-seasonal.js'

const controllers: SeasonalSnowController[] = []
let hidden = false
let frame = 0
const frames = new Map<number, FrameRequestCallback>()
const context = () => ({ clearRect: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), stroke: vi.fn(), setTransform: vi.fn(),
  drawImage: vi.fn(), fillRect: vi.fn(), getImageData: vi.fn(() => ({ data: new Uint8ClampedArray() })),
  createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })) }) as unknown as CanvasRenderingContext2D

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 4, 12))
  hidden = false; frame = 0; frames.clear()
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} closePath() {} })
  vi.stubGlobal('ResizeObserver', undefined)
  vi.stubGlobal('IntersectionObserver', undefined)
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { frames.set(++frame, callback); return frame })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context() as never)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 680, height: 100 } as DOMRect)
  document.body.innerHTML = '<main data-conversation-content data-conversation-session="a"><div data-composer-card><textarea></textarea></div></main>'
})
afterEach(() => {
  controllers.splice(0).forEach(controller => controller.destroy())
  frames.clear(); document.body.replaceChildren(); document.documentElement.removeAttribute('data-ag-cs-win-blur')
  document.documentElement.removeAttribute('data-prism-motion-occluded')
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers()
})

function mount(reducedMotion = false, isStreaming?: () => boolean) {
  let route = 'a'
  const controller = new SeasonalSnowController(document, undefined, () => route, undefined, undefined, isStreaming)
  controllers.push(controller)
  controller.configure({ enabled: true, reducedMotion, dark: false }); controller.attach()
  return { controller, switchTo: (value: string) => { route = value } }
}

describe('original Antigravity seasonal renderer and Harness lifetime', () => {
  it('uses delivered layout sizes, suspends zero-width scenes and refreshes density without forcing layout', () => {
    let resize: ResizeObserverCallback | undefined
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { resize = callback }
      observe() {}
      disconnect() {}
    })
    const bounds = vi.mocked(HTMLElement.prototype.getBoundingClientRect)
    bounds.mockClear()
    mount()
    const root = document.querySelector<HTMLElement>('[data-prism-seasonal-snow]')!
    const canvas = root.querySelector('canvas')!
    const deliver = (width: number) => resize!([{ target: root, contentRect: { width, height: 100 } } as ResizeObserverEntry], {} as ResizeObserver)
    expect(frames.size).toBe(0)
    deliver(680.39)
    expect(canvas.width).toBe(712)
    expect(frames.size).toBe(1)
    deliver(0)
    expect(frames.size).toBe(0)
    deliver(680)
    expect(frames.size).toBe(1)
    vi.stubGlobal('devicePixelRatio', 2)
    window.dispatchEvent(new Event('resize'))
    expect(canvas.width).toBe(1424)
    expect(bounds).not.toHaveBeenCalled()
  })

  it('retains the extracted official renderer statements byte for byte', () => {
    const source = readFileSync(resolve(import.meta.dirname, '../src/theme/client/runtime/antigravity-seasonal.js'), 'utf8')
    const renderer = source.slice(source.indexOf('function JDd('), source.lastIndexOf('\nexport '))
    expect(createHash('sha256').update(renderer).digest('hex')).toBe('2d1a59abcd57a9c58b6ee734d474d543efdc27b437d55ac66aa3f5094f5a7356')
  })

  it('uses the upstream-calibrated four-pixel snow ridge offset at the composer edge', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../src/native-layout.css'), 'utf8')
    expect(css).toContain('.prism-seasonal-overlay > canvas { position: absolute; left: -16px; top: -100px;')
    expect(css).toContain('.prism-seasonal-overlay > .ag-cs-snow-shed-cv { left: 0; top: 0; margin-top: -16px;')
  })

  it('keeps falling snow through blur and pauses only for measured occlusion', () => {
    const { controller } = mount()
    const canvas = document.querySelector('[data-prism-seasonal-snow] canvas')
    expect(frames.size).toBe(1)
    document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
    window.dispatchEvent(new Event('blur'))
    expect(document.querySelector('[data-prism-seasonal-snow] canvas')).toBe(canvas)
    expect(frames.size).toBe(1)
    document.documentElement.setAttribute('data-prism-motion-occluded', '1')
    window.dispatchEvent(new Event('dsh:prism:motion-visibility'))
    expect(frames.size).toBe(0)
    document.documentElement.removeAttribute('data-prism-motion-occluded')
    window.dispatchEvent(new Event('dsh:prism:motion-visibility'))
    expect(frames.size).toBe(1)
    document.documentElement.removeAttribute('data-ag-cs-win-blur')
    window.dispatchEvent(new Event('focus'))
    expect(frames.size).toBe(1)
    controller.destroy()
    expect(frames.size).toBe(0)
  })

  it('creates a coverage-driven shed canvas only over real snow and releases it after its particles fade', async () => {
    const surface = context()
    const bandHeight = 21
    const pixels = new Uint8ClampedArray(712 * bandHeight * 4)
    for (let y = 0; y < bandHeight; y += 1) {
      for (let x = 0; x < 712; x += 1) {
        const at = (y * 712 + x) * 4
        pixels[at] = pixels[at + 1] = pixels[at + 2] = pixels[at + 3] = 255
      }
    }
    vi.mocked(surface.getImageData).mockReturnValue({ data: pixels } as ImageData)
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(surface)
    const { controller } = mount()
    const editor = document.querySelector<HTMLTextAreaElement>('[data-composer-card] textarea')!
    editor.value = 'snow'; editor.setSelectionRange(2, 2)
    editor.dispatchEvent(new Event('input', { bubbles: true }))
    expect(surface.getImageData).toHaveBeenCalled()
    expect((controller as unknown as { shed: { getStatus: () => { snowLoad: number } } }).shed.getStatus().snowLoad).toBeGreaterThan(.04)
    const shed = document.querySelector<HTMLCanvasElement>('.prism-seasonal-overlay > .ag-cs-snow-shed-cv')
    expect(shed).not.toBeNull()
    expect(shed!.width).toBe(680)
    const step = () => {
      const entry = [...frames].find(([, callback]) => callback.name === 'stepShed')
      expect(entry).toBeDefined()
      frames.delete(entry![0])
      entry![1](performance.now() + 16)
    }
    step()
    expect(surface.createRadialGradient).toHaveBeenCalledTimes(2)
    expect(surface.drawImage).toHaveBeenCalled()
    for (let index = 0; index < 60 && document.querySelector('.ag-cs-snow-shed-cv'); index += 1) {
      vi.advanceTimersByTime(16)
      step()
    }
    expect(document.querySelector('.ag-cs-snow-shed-cv')).toBeNull()
    controller.destroy()
  })

  it('adds no shed DOM or animation when snow is absent and ignores composing input until commit', () => {
    const surface = context()
    vi.mocked(surface.getImageData).mockReturnValue({ data: new Uint8ClampedArray(712 * 21 * 4) } as ImageData)
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(surface)
    const { controller } = mount()
    const editor = document.querySelector<HTMLTextAreaElement>('[data-composer-card] textarea')!
    editor.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    editor.value = 'snow'
    editor.dispatchEvent(new Event('input', { bubbles: true }))
    expect(surface.getImageData).not.toHaveBeenCalled()
    expect(document.querySelector('.ag-cs-snow-shed-cv')).toBeNull()
    editor.dispatchEvent(new Event('compositionend', { bubbles: true }))
    expect(surface.getImageData).toHaveBeenCalledOnce()
    expect(document.querySelector('.ag-cs-snow-shed-cv')).toBeNull()
    expect(frames.size).toBe(1)
    controller.destroy()
  })

  it('ignores empty input notifications but admits equal-length edits and history actions', () => {
    const { controller } = mount()
    const trigger = vi.spyOn((controller as unknown as { shed: { trigger: (...args: unknown[]) => void } }).shed, 'trigger')
    const editor = document.querySelector<HTMLTextAreaElement>('textarea')!
    editor.dispatchEvent(new Event('input', { bubbles: true }))
    expect(trigger).not.toHaveBeenCalled()
    editor.value = 'ab'
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'ab' }))
    editor.value = 'cd'
    editor.dispatchEvent(new Event('input', { bubbles: true }))
    expect(trigger).toHaveBeenCalledTimes(2)
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'historyUndo' }))
    expect(trigger).toHaveBeenCalledTimes(3)
    editor.dispatchEvent(new Event('input', { bubbles: true }))
    expect(trigger).toHaveBeenCalledTimes(3)
  })

  it('emits one shed for an IME commit and its duplicate input, then accepts the next actual edit', () => {
    const { controller } = mount()
    const trigger = vi.spyOn((controller as unknown as { shed: { trigger: (...args: unknown[]) => void } }).shed, 'trigger')
    const editor = document.querySelector<HTMLTextAreaElement>('textarea')!
    editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    editor.value = '雪'
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', isComposing: true, data: '雪' }))
    expect(trigger).not.toHaveBeenCalled()
    editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '雪' }))
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '雪' }))
    expect(trigger).toHaveBeenCalledOnce()
    editor.value += '!'
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '!' }))
    expect(trigger).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(41)
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'historyRedo' }))
    expect(trigger).toHaveBeenCalledTimes(3)
  })

  it('deduplicates an empty IME clear and its final delete input without delaying the next edit', () => {
    const surface = context()
    const pixels = new Uint8ClampedArray(712 * 21 * 4).fill(255)
    vi.mocked(surface.getImageData).mockReturnValue({ data: pixels } as ImageData)
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(surface)
    const editor = document.querySelector<HTMLTextAreaElement>('textarea')!
    editor.value = 'ab'
    const { controller } = mount()
    const shed = (controller as unknown as { shed: {
      trigger: (...args: unknown[]) => boolean
      getStatus: () => { particleCount: number }
    } }).shed
    const trigger = vi.spyOn(shed, 'trigger')

    editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    editor.value = ''
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', isComposing: true, data: '' }))
    expect(trigger).not.toHaveBeenCalled()
    editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '' }))
    expect(trigger).toHaveBeenCalledOnce()
    expect(trigger.mock.calls[0]?.[3]).toEqual({ mode: 'burst' })
    expect(trigger.mock.results[0]?.value).toBe(true)
    const committedParticles = shed.getStatus().particleCount
    expect(committedParticles).toBeGreaterThan(0)

    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward', data: null }))
    expect(trigger).toHaveBeenCalledOnce()
    expect(shed.getStatus().particleCount).toBe(committedParticles)

    // No clock advance: a changed value must bypass commit deduplication immediately.
    editor.value = '雪'
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '雪' }))
    expect(trigger).toHaveBeenCalledTimes(2)
    expect(trigger.mock.calls[1]?.[3]).toMatchObject({ mode: 'type' })
    expect(trigger.mock.results[1]?.value).toBe(true)
    expect(shed.getStatus().particleCount).toBeGreaterThan(committedParticles)
  })

  it.each([
    [new Date(2026, 10, 30), false], [new Date(2026, 11, 1), true], [new Date(2026, 11, 31), true],
    [new Date(2027, 0, 1, 23, 59), true], [new Date(2027, 0, 2), false], [new Date(2027, 11, 1), false],
  ])('keeps the official date gate for %s', (date, expected) => { expect(isOfficialSnowSeason(date)).toBe(expected) })

  it('uses the original deterministic 34 particles and original puff/reduced-motion behavior', () => {
    const a = createOfficialSnowRenderer(), b = createOfficialSnowRenderer()
    const left = context(), right = context()
    for (const renderer of [a, b]) renderer.resize(712, 124, { x: 11, y: 96, w: 690 })
    a.stepAndDraw(left, 1, .016, OFFICIAL_SNOW_LIGHT)
    b.stepAndDraw(right, 1, .016, OFFICIAL_SNOW_LIGHT)
    expect(vi.mocked(left.arc).mock.calls).toEqual(vi.mocked(right.arc).mock.calls)
    expect(vi.mocked(left.arc).mock.calls.length).toBeGreaterThan(20)
    expect(vi.mocked(left.arc).mock.calls.length).toBeLessThanOrEqual(34)
    const still = context(); a.stepAndDraw(still, 0, 0, OFFICIAL_SNOW_LIGHT)
    expect(still.arc).not.toHaveBeenCalled(); expect(still.fill).toHaveBeenCalled()
    a.puff(22, .04); expect(a.hasActivePuffs()).toBe(true)
    for (let i = 0; i < 100; i++) a.stepAndDraw(left, i / 30, .05, OFFICIAL_SNOW_LIGHT)
    expect(a.hasActivePuffs()).toBe(false)
  })

  it('keeps one original canvas through routes and blur, stops when hidden, and releases on disable', async () => {
    const { controller, switchTo } = mount()
    const canvas = document.querySelector<HTMLCanvasElement>('[data-prism-seasonal-snow] canvas')!
    expect(canvas.width).toBeGreaterThan(680); expect(canvas.height).toBeGreaterThanOrEqual(124)
    document.documentElement.setAttribute('data-ag-cs-win-blur', '1'); window.dispatchEvent(new Event('blur'))
    expect(document.querySelector('[data-prism-seasonal-snow] canvas')).toBe(canvas)
    const next = document.createElement('main'); next.setAttribute('data-conversation-content', ''); next.setAttribute('data-conversation-session', 'b')
    next.innerHTML = '<div data-composer-card><textarea></textarea></div>'; document.body.append(next); switchTo('b')
    await Promise.resolve(); await Promise.resolve()
    expect(next.querySelector('canvas')).toBe(canvas)
    document.documentElement.removeAttribute('data-ag-cs-win-blur')
    window.dispatchEvent(new Event('focus'))
    hidden = true; document.dispatchEvent(new Event('visibilitychange')); expect(frames.size).toBe(0)
    hidden = false; document.dispatchEvent(new Event('visibilitychange')); expect(frames.size).toBe(1)
    controller.configure({ enabled: false, reducedMotion: false, dark: false })
    expect(document.querySelector('[data-prism-seasonal-snow]')).toBeNull(); expect(frames.size).toBe(0)
  })

  it('retains static original snow with reduced motion and starts no animation', () => {
    mount(true); expect(document.querySelector('[data-prism-seasonal-snow] canvas')).not.toBeNull(); expect(frames.size).toBe(0)
  })

  it('throttles falling snow during streaming and keeps the same canvas moving without pointer activity', () => {
    const surface = context()
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(surface)
    let running = true
    mount(false, () => running)
    const canvas = document.querySelector('[data-prism-seasonal-snow] canvas')
    const tick = (time: number) => {
      vi.advanceTimersByTime(time - performance.now())
      const [id, callback] = [...frames][0]!
      frames.delete(id)
      callback(time)
    }
    tick(16)
    const afterFirstFrame = vi.mocked(surface.clearRect).mock.calls.length
    tick(80)
    expect(surface.clearRect).toHaveBeenCalledTimes(afterFirstFrame)
    tick(128)
    expect(surface.clearRect).toHaveBeenCalledTimes(afterFirstFrame + 1)
    tick(2516)
    expect(frames.size).toBe(1)

    running = false
    document.dispatchEvent(new MouseEvent('pointermove', { clientY: 40 }))
    expect(frames.size).toBe(1)
    document.dispatchEvent(new MouseEvent('pointermove', { clientY: window.innerHeight - 5 }))
    expect(frames.size).toBe(1)
    tick(2532)
    expect(surface.clearRect).toHaveBeenCalledTimes(afterFirstFrame + 3)
    expect(document.querySelector('[data-prism-seasonal-snow] canvas')).toBe(canvas)
  })

  it('does not rescan composer routes for every streamed transcript text update', async () => {
    const { controller } = mount()
    const sync = vi.spyOn(controller as unknown as { syncCanvas: () => void }, 'syncCanvas')
    const text = document.createTextNode('one')
    const paragraph = document.createElement('p')
    paragraph.append(text)
    document.querySelector('[data-conversation-content]')!.prepend(paragraph)
    await Promise.resolve()
    sync.mockClear()
    text.data = 'two'
    await Promise.resolve()
    expect(sync).not.toHaveBeenCalled()
  })

  it('keeps snow alive past the old idle deadline and releases the capture listener', () => {
    const { controller } = mount()
    const canvas = document.querySelector('[data-prism-seasonal-snow] canvas')
    const editor = document.querySelector('textarea')!
    editor.addEventListener('keydown', event => event.stopPropagation())
    const [id, tick] = [...frames][0]!
    frames.delete(id)
    vi.advanceTimersByTime(2600)
    tick(performance.now())
    expect(frames.size).toBe(1)
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    expect(frames.size).toBe(1)
    expect(document.querySelector('[data-prism-seasonal-snow] canvas')).toBe(canvas)
    controller.destroy()
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(frames.size).toBe(0)
  })

  it('activates across midnight and retires after the official holiday window', async () => {
    vi.setSystemTime(new Date(2026, 10, 30, 23, 59, 59))
    mount(); expect(document.querySelector('[data-prism-seasonal-snow]')).toBeNull()
    await vi.advanceTimersByTimeAsync(1100); expect(document.querySelector('[data-prism-seasonal-snow]')).not.toBeNull()
    vi.setSystemTime(new Date(2027, 0, 1, 23, 59, 59))
    document.dispatchEvent(new Event('visibilitychange'))
    // Existing midnight timers keep their monotonic delay; reconfigure the adapter's date state.
    vi.setSystemTime(new Date(2027, 0, 2)); document.dispatchEvent(new Event('visibilitychange'))
    expect(document.querySelector('[data-prism-seasonal-snow]')).toBeNull()
  })
})
