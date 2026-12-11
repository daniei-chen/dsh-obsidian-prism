// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import upstreamRimModule from '../src/theme/client/runtime/upstream-prism-rim-canvas.cjs'
import {
  PrismRimCanvasController,
  resolveRimStops,
  RIM_IDLE_RECLAIM_MS,
} from '../src/theme/client/runtime/prism-rim-canvas.ts'

describe('ui-prism cursor-reactive prism rim canvas', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.replaceChildren()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('forwards real delegated pointer input to the upstream runtime and removes it on unload', () => {
    const onPointerMove = vi.fn()
    const teardown = vi.fn()
    vi.spyOn(upstreamRimModule, 'createPrismRimCanvasController').mockReturnValue({
      onPointerMove, teardown, rescanNow: vi.fn(), mountNewBoxes: vi.fn(),
    })
    const controller = new PrismRimCanvasController(document, true)
    controller.attach()
    const event = new MouseEvent('pointermove', { bubbles: true, clientX: 120, clientY: 80 })
    // The upstream falloff also responds outside the card's own border.
    document.body.dispatchEvent(event)
    expect(onPointerMove).toHaveBeenCalledWith(event)
    controller.destroy()
    document.body.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
    expect(onPointerMove).toHaveBeenCalledTimes(1)
    expect(teardown).toHaveBeenCalledTimes(1)
  })

  it('feeds the retained rim the saved target cadence and the adaptive DPR ceiling', () => {
    const root = document.documentElement
    const previousMode = root.getAttribute('data-ag-cs-perf-mode')
    root.setAttribute('data-ag-cs-perf-mode', 'quality')
    vi.spyOn(window.navigator, 'hardwareConcurrency', 'get').mockReturnValue(4)
    const factory = vi.spyOn(upstreamRimModule, 'createPrismRimCanvasController').mockReturnValue({})
    const controller = new PrismRimCanvasController(document, true)
    const deps = factory.mock.calls[0]?.[0] as {
      getMinFrameGapMs(): number
      observation: { getAdaptiveDprCap(base: number): number }
    }
    try {
      controller.configure({ enabled: true, palette: 'obsidian', accent: 'follow', colorScheme: 'light', ambientMul: 1, targetFps: '120' })
      expect(deps.getMinFrameGapMs()).toBe(7.5)
      expect(deps.observation.getAdaptiveDprCap(1.5)).toBe(1.25)
      root.setAttribute('data-ag-cs-perf-mode', 'performance')
      expect(deps.getMinFrameGapMs()).toBe(14.5)
      expect(deps.observation.getAdaptiveDprCap(1.5)).toBe(1)
      controller.configure({ enabled: true, palette: 'obsidian', accent: 'follow', colorScheme: 'light', ambientMul: 1, targetFps: '60' })
      expect(deps.getMinFrameGapMs()).toBe(15.2)
    } finally {
      controller.destroy()
      if (previousMode === null) root.removeAttribute('data-ag-cs-perf-mode')
      else root.setAttribute('data-ag-cs-perf-mode', previousMode)
    }
  })

  it('re-measures the composer after a sibling sidebar layout transition', () => {
    const observed = new Set<Element>()
    const frameQueue: FrameRequestCallback[] = []
    vi.stubGlobal('ResizeObserver', class {
      constructor(_callback: ResizeObserverCallback) {}
      observe(element: Element) { observed.add(element) }
      unobserve(element: Element) { observed.delete(element) }
      disconnect() { observed.clear() }
    })
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frameQueue.push(callback); return frameQueue.length })
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
    document.documentElement.setAttribute('data-ag-cs-motion', 'ultra')
    document.documentElement.setAttribute('data-ag-cs-perf-mode', 'balanced')
    document.body.innerHTML = '<aside data-sidebar-root></aside><main data-prism-center-column><section data-conversation-content><div class="surface-composer-card" data-ag-cs-prism-box="1"></div></section></main>'
    const sidebar = document.querySelector('[data-sidebar-root]')!
    const center = document.querySelector('[data-prism-center-column]')!
    const card = document.querySelector<HTMLElement>('[data-ag-cs-prism-box]')!
    let left = 200
    const readRect = vi.fn(() => new DOMRect(left, 20, 300, 80))
    card.getBoundingClientRect = readRect

    const controller = upstreamRimModule.createPrismRimCanvasController({
      isDestroyed: () => false,
      isDarkTheme: () => false,
      motionReduced: () => false,
      getMinFrameGapMs: () => 0,
      getAmbientIntensity: () => 1,
      getAccentTone: () => 'follow',
      canMountRealCanvas: () => false,
      setAttrIfChanged: (element: Element, name: string, value: string) => element.setAttribute(name, value),
      runGuardedMut: (callback: () => void) => callback(),
      getActiveCrystalTrack: () => null,
      setCrystalPointerClient: () => undefined,
      onPointerActivity: () => undefined,
      onComposerRimUpdate: () => undefined,
    })
    const flushFrame = () => frameQueue.shift()?.(performance.now())
    try {
      controller.rescanNow()
      expect(observed.has(sidebar)).toBe(true)
      expect(observed.has(center)).toBe(true)

      controller.onPointerMove(new MouseEvent('pointermove', { bubbles: true, clientX: 250, clientY: 40 }))
      flushFrame()
      readRect.mockClear()
      left = 500
      const transition = new Event('transitionend', { bubbles: true })
      Object.defineProperty(transition, 'propertyName', { value: 'transform' })
      sidebar.dispatchEvent(transition)
      flushFrame()

      expect(readRect).toHaveBeenCalled()
    } finally {
      controller.teardown()
      document.body.replaceChildren()
      document.documentElement.removeAttribute('data-ag-cs-motion')
      document.documentElement.removeAttribute('data-ag-cs-perf-mode')
    }
  })

  it('resolves palette and accent rim stops for dark and light schemes', () => {
    expect(resolveRimStops('obsidian', 'follow', 'dark').length).toBeGreaterThan(2)
    expect(resolveRimStops('warm', 'follow', 'light')[0]?.[1]).toBe('#9A3412')
    expect(resolveRimStops('obsidian', 'cobalt', 'dark')[1]?.[1]).toBe('#7CE2FF')
    expect(resolveRimStops('obsidian', 'iris', 'light')[1]?.[1]).toBe('#7C3AED')
    expect(resolveRimStops('obsidian', 'amber', 'dark')[2]?.[1]).toBe('#F2B84B')
    expect(resolveRimStops('obsidian', 'mono', 'light')[0]?.[1]).toBe('#1E293B')
  })

  it('draws 2D gradient rim, skips <1.5px jitter, reclaims to 0x0 after 1800ms, and supports CSS fallback', () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    card.getBoundingClientRect = () => ({ left: 0, top: 0, right: 300, bottom: 80, width: 300, height: 80, x: 0, y: 0, toJSON: () => ({}) })
    document.body.appendChild(card)

    const addColorStop = vi.fn()
    const strokeRect = vi.fn()
    const mockCtx2d = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      createRadialGradient: vi.fn(() => ({ addColorStop })),
      save: vi.fn(),
      restore: vi.fn(),
      strokeRect,
      globalAlpha: 1,
      strokeStyle: '',
      lineWidth: 1,
    }
    const origGetContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'getContext')
    HTMLCanvasElement.prototype.getContext = vi.fn(() => mockCtx2d) as never

    const ctrl = new PrismRimCanvasController(document)
    ctrl.attach()
    ctrl.configure({
      enabled: true,
      palette: 'obsidian',
      accent: 'cobalt',
      colorScheme: 'dark',
      ambientMul: 1,
    })

    ctrl.renderForCard(card, 120, 40)
    const canvas = card.querySelector<HTMLCanvasElement>('.ag-cs-prism-rim-cv')
    expect(canvas).not.toBeNull()
    expect(canvas?.width).toBe(302)
    expect(strokeRect).toHaveBeenCalledTimes(1)
    expect(card.style.getPropertyValue('--ag-px')).toBe('120px')

    // < 1.5px delta skips redraw
    ctrl.renderForCard(card, 120.5, 40.5)
    expect(strokeRect).toHaveBeenCalledTimes(1)

    // Idle timeout reclaims VRAM to 0x0
    vi.advanceTimersByTime(RIM_IDLE_RECLAIM_MS + 10)
    expect(canvas?.width).toBe(0)
    expect(canvas?.height).toBe(0)

    // Returning to the same position after reclamation must restore the canvas.
    ctrl.renderForCard(card, 120.5, 40.5)
    expect(canvas?.width).toBe(302)
    expect(strokeRect).toHaveBeenCalledTimes(2)

    // Fallback when 2D context is null
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never
    ctrl.renderForCard(card, 160, 40)
    expect(card.getAttribute('data-ag-cs-prism-fallback')).toBe('1')

    // Disabling reclaims canvases immediately
    ctrl.configure({
      enabled: false,
      palette: 'obsidian',
      accent: 'follow',
      colorScheme: 'dark',
      ambientMul: 0,
    })
    expect(canvas?.width).toBe(0)

    // Delegated pointermove and pointerleave events
    ctrl.configure({
      enabled: true,
      palette: 'obsidian',
      accent: 'follow',
      colorScheme: 'dark',
      ambientMul: 1,
    })
    card.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 50, clientY: 20 }))
    card.dispatchEvent(new MouseEvent('pointerleave', { bubbles: false }))
    expect(canvas?.width).toBe(0)

    HTMLCanvasElement.prototype.getContext = vi.fn(() => mockCtx2d) as never
    card.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 70, clientY: 30 }))
    expect(canvas?.width).toBe(302)
    // Browsers can target Document when the pointer leaves the viewport.
    document.dispatchEvent(new MouseEvent('pointerleave'))
    expect(canvas?.width).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    card.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 70, clientY: 30 }))
    expect(canvas?.width).toBe(302)
    document.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
    const text = document.createTextNode('non-element target')
    card.appendChild(text)
    text.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
    text.dispatchEvent(new MouseEvent('pointerleave'))

    card.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 90, clientY: 30 }))
    expect(vi.getTimerCount()).toBe(1)
    // Navigation can detach a composer before the controller is destroyed.
    card.remove()
    ctrl.destroy()
    expect(vi.getTimerCount()).toBe(0)
    expect(canvas?.width).toBe(0)
    expect(card.querySelector('.ag-cs-prism-rim-cv')).toBeNull()
    if (origGetContext !== undefined) Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', origGetContext)
  })

  it.each([false, true])('reclaims a detached composer on suspension and rejects hidden pointer work (fallback=%s)', (fallback) => {
    let hidden = false
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    card.getBoundingClientRect = () => new DOMRect(0, 0, 300, 80)
    document.body.append(card)
    const strokeRect = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fallback ? null : {
      setTransform: vi.fn(), clearRect: vi.fn(), createRadialGradient: () => ({ addColorStop: vi.fn() }),
      save: vi.fn(), restore: vi.fn(), strokeRect,
    } as unknown as CanvasRenderingContext2D)
    const controller = new PrismRimCanvasController(document)
    controller.attach()
    try {
      controller.renderForCard(card, 120, 40)
      const canvas = card.querySelector('canvas')!
      expect(vi.getTimerCount()).toBe(1)
      expect(canvas.width).toBeGreaterThan(0)
      card.remove()
      hidden = true
      document.dispatchEvent(new Event('visibilitychange'))
      expect([canvas.width, canvas.height]).toEqual([0, 0])
      expect(vi.getTimerCount()).toBe(0)
      document.body.append(card)
      controller.renderForCard(card, 120, 40)
      card.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 160, clientY: 40 }))
      expect([canvas.width, canvas.height]).toEqual([0, 0])
      expect(vi.getTimerCount()).toBe(0)
      expect(strokeRect).toHaveBeenCalledTimes(fallback ? 0 : 1)
      hidden = false
      document.dispatchEvent(new Event('visibilitychange'))
      expect(canvas.width).toBe(0)
      controller.renderForCard(card, 120, 40)
      expect(canvas.width).toBe(fallback ? 0 : 302)
      expect(card.hasAttribute('data-ag-cs-prism-fallback')).toBe(fallback)
      expect(strokeRect).toHaveBeenCalledTimes(fallback ? 0 : 2)
      controller.destroy()
      hidden = true
      document.dispatchEvent(new Event('visibilitychange'))
      controller.renderForCard(card, 160, 40)
      expect(vi.getTimerCount()).toBe(0)
      expect(card.querySelector('canvas')).toBeNull()
    } finally {
      controller.destroy()
    }
  })

  it('guards against missing DOM, zero-rect cards, non-card pointer events, and DPR fallbacks', () => {
    const headless = new PrismRimCanvasController(undefined)
    headless.attach()
    headless.reclaimAll()
    headless.destroy()

    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    card.getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) })
    const outside = document.createElement('div')
    document.body.append(card, outside)

    const ctrl = new PrismRimCanvasController(document)
    ctrl.attach()
    ctrl.renderForCard(card, 10, 10)
    outside.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 10, clientY: 10 }))
    outside.dispatchEvent(new MouseEvent('pointerleave', { bubbles: false }))

    ctrl.configure({
      enabled: true,
      palette: 'obsidian',
      accent: 'follow',
      colorScheme: 'dark',
      ambientMul: 0,
    })
    outside.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 10, clientY: 10 }))
    ctrl.renderForCard(card, 10, 10)

    const origDpr = window.devicePixelRatio
    Object.defineProperty(window, 'devicePixelRatio', { value: 0, configurable: true })
    card.getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 50, width: 200, height: 50, x: 0, y: 0, toJSON: () => ({}) })
    ctrl.configure({
      enabled: true,
      palette: 'obsidian',
      accent: 'follow',
      colorScheme: 'dark',
      ambientMul: 1,
    })
    const origGetContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'getContext')
    HTMLCanvasElement.prototype.getContext = vi.fn(() => {
      return {
        setTransform: vi.fn(),
        clearRect: vi.fn(),
        createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
        save: vi.fn(),
        restore: vi.fn(),
        strokeRect: vi.fn(),
      }
    }) as never
    ctrl.renderForCard(card, 20, 20)
    ctrl.reclaimAll()
    ctrl.destroy()
    if (origGetContext !== undefined) Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', origGetContext)
    Object.defineProperty(window, 'devicePixelRatio', { value: origDpr, configurable: true })
  })
})
