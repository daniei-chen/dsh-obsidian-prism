// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SeasonalSnowController } from '../src/theme/client/runtime/seasonal-snow.ts'
import { PrismWindowVisibility } from '../src/theme/client/runtime/window-visibility.ts'
import type { PrismObserveSize, PrismObserveVisibility } from '../src/theme/client/runtime/dom-observation.ts'

const frames = new Map<number, FrameRequestCallback>()
const controllers: SeasonalSnowController[] = []
let sequence = 0
let hidden = false

function surface() {
  return {
    clearRect: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), stroke: vi.fn(), setTransform: vi.fn(),
    drawImage: vi.fn(), fillRect: vi.fn(),
    getImageData: vi.fn((_x: number, _y: number, width: number, height: number) => ({
      data: new Uint8ClampedArray(width * height * 4).fill(255),
    })),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 12, 12))
  hidden = false; sequence = 0; frames.clear()
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} closePath() {} })
  vi.stubGlobal('ResizeObserver', undefined)
  vi.stubGlobal('IntersectionObserver', undefined)
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { frames.set(++sequence, callback); return sequence })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 680, height: 100 } as DOMRect)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => surface() as never)
  document.body.innerHTML = '<main data-conversation-content data-conversation-session="a"><div data-composer-card><textarea></textarea></div></main>'
})

afterEach(() => {
  controllers.splice(0).forEach(controller => controller.destroy())
  document.body.replaceChildren()
  document.documentElement.removeAttribute('data-prism-motion-occluded')
  document.documentElement.removeAttribute('data-ag-cs-win-blur')
  frames.clear()
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers()
})

function mount(observeSize?: PrismObserveSize, observeVisibility?: PrismObserveVisibility, isBusy?: () => boolean) {
  let route = 'a'
  const controller = new SeasonalSnowController(document, undefined, () => route, observeSize, observeVisibility, isBusy)
  controllers.push(controller)
  controller.configure({ enabled: true, reducedMotion: false, dark: false })
  controller.attach()
  return { controller, switchTo: (value: string) => { route = value } }
}

async function flushMutations() { await Promise.resolve(); await Promise.resolve() }

function interact() {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
  document.dispatchEvent(new MouseEvent('pointermove', { clientY: window.innerHeight - 5, bubbles: true }))
}

function nextComposer() {
  const next = document.createElement('main')
  next.setAttribute('data-conversation-content', '')
  next.setAttribute('data-conversation-session', 'b')
  next.innerHTML = '<div data-composer-card><textarea></textarea></div>'
  document.body.append(next)
  return next.querySelector<HTMLElement>('[data-composer-card]')!
}

describe('seasonal composer ownership and retained motion policy', () => {
  it.each(['hidden', 'aria-hidden'] as const)('retires an unavailable composer (%s) until it returns, retaining the same canvas', async attribute => {
    mount()
    const card = document.querySelector<HTMLElement>('[data-composer-card]')!
    const root = card.querySelector<HTMLElement>('[data-prism-seasonal-snow]')!
    const canvas = root.querySelector('canvas')!
    const editor = card.querySelector('textarea')!
    editor.value = 'snow'
    editor.dispatchEvent(new Event('input', { bubbles: true }))
    expect(document.querySelector('.ag-cs-snow-shed-cv')).not.toBeNull()

    card.setAttribute(attribute, attribute === 'hidden' ? '' : 'true')
    await flushMutations()
    expect(frames.size).toBe(0)
    expect(document.querySelector('.ag-cs-snow-shed-cv')).toBeNull()
    expect(root.isConnected).toBe(false)
    interact()
    editor.value += '!'
    editor.dispatchEvent(new Event('input', { bubbles: true }))
    expect(frames.size).toBe(0)

    card.removeAttribute(attribute)
    await flushMutations()
    expect(card.querySelector('[data-prism-seasonal-snow] canvas')).toBe(canvas)
    expect(frames.size).toBe(1)
  })

  it('clears transient snow during a route gap and remounts the same renderer on the next composer', async () => {
    const { switchTo } = mount()
    const card = document.querySelector<HTMLElement>('[data-composer-card]')!
    const canvas = card.querySelector('canvas')!
    const editor = card.querySelector('textarea')!
    editor.value = 'snow'
    editor.dispatchEvent(new Event('input', { bubbles: true }))
    expect(frames.size).toBe(2)
    card.remove()
    await flushMutations()
    expect(frames.size).toBe(0)
    expect(card.querySelector('.ag-cs-snow-shed-cv')).toBeNull()
    interact()
    expect(frames.size).toBe(0)
    switchTo('b')
    const next = nextComposer()
    await flushMutations()
    expect(next.querySelector('canvas')).toBe(canvas)
    expect(frames.size).toBe(1)
  })

  it('ignores retired size and visibility callbacks across route changes, same-card return and disable', async () => {
    const sizes: Array<{ target: Element; receive: Parameters<PrismObserveSize>[1]; stop: ReturnType<typeof vi.fn> }> = []
    const visibility: Array<{ receive: Parameters<PrismObserveVisibility>[1]; stop: ReturnType<typeof vi.fn> }> = []
    const { controller, switchTo } = mount((target, receive) => {
      const stop = vi.fn(); sizes.push({ target, receive, stop }); return stop
    }, (_target, receive) => {
      const stop = vi.fn(); visibility.push({ receive, stop }); return stop
    })
    const size = (index: number, width: number) => sizes[index]!.receive({
      target: sizes[index]!.target, contentRect: { width, height: 100 },
    } as ResizeObserverEntry)
    const visible = (index: number, value: boolean) => visibility[index]!.receive({
      visible: value, detail: new Event('contentvisibilityautostatechange'), source: 'content-visibility',
    })
    size(0, 680)
    const canvas = document.querySelector<HTMLCanvasElement>('[data-prism-seasonal-snow] canvas')!
    switchTo('b')
    const card = nextComposer()
    await flushMutations()
    size(1, 390)
    expect(sizes[0]!.stop).toHaveBeenCalledOnce()
    expect(visibility[0]!.stop).toHaveBeenCalledOnce()
    expect(canvas.width).toBe(422)
    size(0, 1200)
    visible(0, false)
    expect(canvas.width).toBe(422)
    expect(frames.size).toBe(1)
    visible(1, false)
    visible(0, true)
    expect(frames.size).toBe(0)
    visible(1, true)
    expect(frames.size).toBe(1)

    card.hidden = true
    document.querySelector('[data-conversation-session="a"]')!.remove()
    await flushMutations()
    expect(sizes[1]!.stop).toHaveBeenCalledOnce()
    expect(visibility[1]!.stop).toHaveBeenCalledOnce()
    card.hidden = false
    await flushMutations()
    size(2, 390)
    visible(1, false)
    size(1, 1200)
    expect(canvas.width).toBe(422)
    expect(frames.size).toBe(1)

    controller.configure({ enabled: false, reducedMotion: false, dark: false })
    size(2, 680)
    visible(2, true)
    expect(document.querySelector('[data-prism-seasonal-snow]')).toBeNull()
    expect(frames.size).toBe(0)
    controller.destroy()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps idle, pointer-exit and blur snow moving, then pauses and resumes the same canvas for hidden or covered state', () => {
    const context = surface()
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(context as never)
    mount()
    const canvas = document.querySelector('[data-prism-seasonal-snow] canvas')!
    context.clearRect.mockClear()
    const tick = (time: number) => {
      vi.advanceTimersByTime(time - performance.now())
      const [id, callback] = [...frames][0]!
      frames.delete(id); callback(time)
    }
    document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
    window.dispatchEvent(new Event('blur'))
    document.dispatchEvent(new MouseEvent('pointerout', { relatedTarget: null, bubbles: true }))
    tick(3000); tick(3052)
    expect(frames.size).toBe(1)
    expect(context.clearRect).toHaveBeenCalledTimes(2)
    expect(document.querySelector('[data-prism-seasonal-snow] canvas')).toBe(canvas)
    document.documentElement.setAttribute('data-prism-motion-occluded', '1')
    window.dispatchEvent(new Event('dsh:prism:motion-visibility'))
    interact()
    expect(frames.size).toBe(0)
    document.documentElement.removeAttribute('data-prism-motion-occluded')
    window.dispatchEvent(new Event('dsh:prism:motion-visibility'))
    expect(frames.size).toBe(1)
    hidden = true; document.dispatchEvent(new Event('visibilitychange')); interact()
    expect(frames.size).toBe(0)
    hidden = false; document.dispatchEvent(new Event('visibilitychange'))
    expect(frames.size).toBe(1)
    expect(document.querySelector('[data-prism-seasonal-snow] canvas')).toBe(canvas)
  })

  it('uses the existing visibility owner to continue at 79%, pause at 80% or minimized, and resume without focus', async () => {
    mount()
    const canvas = document.querySelector('[data-prism-seasonal-snow] canvas')!
    let coveredRatio = .79, minimized = false
    const visibility = new PrismWindowVisibility(document, async () => ({ available: true, coveredRatio, minimized }))
    try {
      visibility.configure(true)
      await vi.advanceTimersByTimeAsync(0)
      expect(frames.size).toBe(1)
      coveredRatio = .8
      await vi.advanceTimersByTimeAsync(1000)
      interact()
      expect(frames.size).toBe(0)
      coveredRatio = .2
      await vi.advanceTimersByTimeAsync(1000)
      expect(frames.size).toBe(1)
      minimized = true
      await vi.advanceTimersByTimeAsync(1000)
      expect(frames.size).toBe(0)
      minimized = false
      await vi.advanceTimersByTimeAsync(1000)
      expect(frames.size).toBe(1)
      expect(document.querySelector('[data-prism-seasonal-snow] canvas')).toBe(canvas)
    } finally { visibility.destroy() }
  })
})
