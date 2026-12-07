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
  createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })) }) as unknown as CanvasRenderingContext2D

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
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers()
})

function mount(reducedMotion = false) {
  let route = 'a'
  const controller = new SeasonalSnowController(document, undefined, () => route)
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
    const deliver = (width: number) => resize!([{ target: root, contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver)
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
    hidden = true; document.dispatchEvent(new Event('visibilitychange')); expect(frames.size).toBe(0)
    hidden = false; document.dispatchEvent(new Event('visibilitychange')); expect(frames.size).toBe(1)
    controller.configure({ enabled: false, reducedMotion: false, dark: false })
    expect(document.querySelector('[data-prism-seasonal-snow]')).toBeNull(); expect(frames.size).toBe(0)
  })

  it('retains static original snow with reduced motion and starts no animation', () => {
    mount(true); expect(document.querySelector('[data-prism-seasonal-snow] canvas')).not.toBeNull(); expect(frames.size).toBe(0)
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
