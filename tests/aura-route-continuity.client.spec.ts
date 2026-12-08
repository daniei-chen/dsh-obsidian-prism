// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import upstream from '../src/theme/client/runtime/upstream-conv-aura.cjs'

interface AuraState {
  host: HTMLElement
  canvas: HTMLCanvasElement
  phase: string
  phaseAt: number
  sleeping: boolean
}
interface AuraController {
  sync(): void
  unmount(): void
  getInstance(): AuraState
  triggerStart(): void
}
const factory = upstream['createConvAuraController'] as (options: Record<string, unknown>) => AuraController

afterEach(() => {
  document.body.replaceChildren()
  document.documentElement.removeAttribute('data-ag-cs-perf-mode')
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('retains the exact settled horizon and clock through existing session switches and loading gaps', () => {
  vi.useFakeTimers()
  document.documentElement.setAttribute('data-ag-cs-perf-mode', 'performance')
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  const seat = document.createElement('main')
  Object.defineProperties(seat, { clientWidth: { value: 800 }, clientHeight: { value: 900 } })
  document.body.append(seat)
  const view = (id: string) => {
    const element = document.createElement('div')
    element.setAttribute('data-content-phase', 'active')
    element.setAttribute('data-conversation-session', id)
    if (id === 'b') {
      const stop = document.createElement('button')
      stop.setAttribute('data-composer-submit', '')
      stop.setAttribute('data-composer-stop', '')
      element.append(stop)
    }
    seat.append(element)
    return element
  }
  let selected = 'a'
  let current = view(selected)
  const paint = vi.fn()
  const resting = vi.fn()
  const renderer = {
    mode: '2d', resize: vi.fn(), draw: paint, drawStaticSnapshot: paint,
    dispose: vi.fn(), invalidate: vi.fn(), setPaused: vi.fn(),
  }
  const controller = factory({
    isDestroyed: () => false, isHomeRippleEnabled: () => true,
    isMotionStandardOrUltra: () => true, isDarkTheme: () => false,
    isWindowFocused: () => true, getAmbientIntensity: () => 0.7,
    conversationViewSelector: '[data-content-phase="active"]',
    getActiveSessionId: () => selected, getSeatParent: () => seat,
    rippleCore: { mountBrandHorizonGlow: () => renderer }, onRestingFrame: resting,
    setAttrIfChanged: (el: Element, key: string, value: string) => {
      if (el.getAttribute(key) !== value) el.setAttribute(key, value)
    },
    runGuardedMut: (fn: () => void) =>{  fn() },
  })
  try {
    controller.sync()
    vi.advanceTimersByTime(1800)
    const original = controller.getInstance()
    const { host, canvas, phaseAt } = original
    expect(original.sleeping).toBe(true)
    paint.mockClear(); resting.mockClear(); renderer.resize.mockClear()
    for (const id of ['b', 'c', 'a', 'c']) {
      current.remove()
      selected = id
      controller.sync()
      expect(host.isConnected).toBe(true)
      current = view(id)
      controller.sync()
      expect(controller.getInstance()).toBe(original)
      expect(original.canvas).toBe(canvas)
      expect(original.phaseAt).toBe(phaseAt)
      expect(original.sleeping).toBe(true)
    }
    expect(paint).not.toHaveBeenCalled()
    expect(resting).not.toHaveBeenCalled()
    expect(renderer.resize).not.toHaveBeenCalled()
    controller.triggerStart()
    expect(original.phase).toBe('start')
    expect(paint).toHaveBeenCalled()
  } finally {
    controller.unmount()
    delete (document as unknown as { hidden?: boolean }).hidden
  }
})
