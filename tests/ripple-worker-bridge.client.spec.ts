// @vitest-environment jsdom
import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const createWorker = require('../src/theme/client/runtime/upstream-ripple-worker.cjs')
const rippleCore = require('../src/theme/client/runtime/upstream-ripple-core.cjs')
const { createHomeRippleController } = require('../src/theme/client/runtime/upstream-home-ripple-host.cjs')
const { createConvAuraController } = require('../src/theme/client/runtime/upstream-conv-aura.cjs')
const cleanup: (() => void)[] = []

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const ctx = {
    setTransform: vi.fn(), clearRect: vi.fn(), fillText: vi.fn(), fillRect: vi.fn(), drawImage: vi.fn(),
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: vi.fn(),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((type: string) => type === '2d' ? ctx : null) as never)
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  document.documentElement.setAttribute('data-ag-cs-perf-mode', 'balanced')
})
afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose()
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers()
  document.body.replaceChildren()
  for (const name of ['data-ag-cs-perf-mode', 'data-ag-cs-win-blur', 'data-prism-motion-occluded']) document.documentElement.removeAttribute(name)
})

async function setup(kind: 'home' | 'conversation', failInit = false, performance = false) {
  const workers: FakeWorker[] = []
  class FakeWorker {
    onmessage: ((e: any) => void) | null = null
    onerror: ((e: any) => void) | null = null
    messages: any[] = []
    terminate = vi.fn()
    postMessage(message: any) {
      if (failInit && message.type === 'init') throw new Error('init transfer blocked')
      this.messages.push(message)
    }
    constructor() { workers.push(this) }
    emit(data: any) { this.onmessage?.({ data }) }
  }
  const revoke = vi.fn()
  const owner = createWorker({ Worker: FakeWorker, OffscreenCanvas: class {}, Blob, URL: { createObjectURL: () => 'blob:bridge', revokeObjectURL: revoke } })
  cleanup.push(() => owner.disposeAll())
  const probe = owner.probeWorkerWebGL2()
  workers[0].emit({ type: 'probe', ok: true }); await probe
  const transferred = new WeakSet<HTMLCanvasElement>()
  Object.defineProperty(HTMLCanvasElement.prototype, 'transferControlToOffscreen', {
    configurable: true, value: function (this: HTMLCanvasElement) {
      if (transferred.has(this)) throw new Error('canvas already transferred')
      transferred.add(this); return {}
    },
  })
  cleanup.push(() => { delete (HTMLCanvasElement.prototype as any).transferControlToOffscreen })
  const seat = document.createElement('main'), view = document.createElement('div')
  if (kind === 'home') seat.setAttribute('data-phase', 'hero')
  else { view.setAttribute('data-conversation-content', ''); seat.appendChild(view) }
  Object.defineProperties(seat, { clientWidth: { value: 280 }, clientHeight: { value: 150 } })
  document.body.appendChild(seat)
  const setAttrIfChanged = (el: Element, key: string, val: string) => { if (el.getAttribute(key) !== val) el.setAttribute(key, val) }
  const common = { rippleCore, rippleWorker: owner, isDestroyed: () => false, isDarkTheme: () => true, getAmbientIntensity: () => 1, getMinFrameGapMs: () => 16, setAttrIfChanged }
  if (performance) document.documentElement.setAttribute('data-ag-cs-perf-mode', 'performance')
  const bridge = kind === 'home'
    ? createHomeRippleController({ ...common, isAllowed: () => true, isGlowAllowed: () => true, isConvAllowed: () => false, motionReduced: () => false, homeRootSelector: '[data-phase="hero"]' })
    : createConvAuraController({ ...common, isHomeRippleEnabled: () => true, isMotionStandardOrUltra: () => true, isWindowFocused: () => true, conversationViewSelector: '[data-conversation-content]', getSeatParent: () => seat })
  cleanup.push(() => bridge.unmount())
  bridge.sync()
  const state = () => kind === 'home' ? bridge.getMount() : bridge.getInstance()
  const canvas = () => kind === 'home' ? state().glowCanvas : state().canvas
  return { owner, bridge, state, canvas, seat, workers, revoke, transferred }
}

describe('native wave/aurora worker bridge', () => {
  it.each([['quality', 1, 2], ['balanced', 0.75, 1.25], ['performance', 0.5, 0.5]] as const)(
    'sizes the conversation worker for %s and repaints a held frame on a density-only change', async (mode, initial, scaled) => {
      document.documentElement.setAttribute('data-ag-cs-perf-mode', mode)
      vi.stubGlobal('devicePixelRatio', 1)
      const e = await setup('conversation')
      const worker = e.workers.find(w => w.messages[0]?.mode === 'glow')!
      worker.emit({ type: 'ready' })
      worker.emit({ type: 'first-frame' })
      const view = e.seat.querySelector('[data-conversation-content]')!
      view.replaceWith(view.cloneNode())
      e.bridge.sync()
      expect(e.state().routeHeld).toBe(true)
      expect(e.state().dpr).toBe(initial)
      worker.messages.length = 0
      vi.stubGlobal('devicePixelRatio', 2)
      window.dispatchEvent(new Event('resize'))
      expect(e.state().dpr).toBe(scaled)
      if (initial !== scaled) {
        expect(worker.messages).toContainEqual(expect.objectContaining({ type: 'resize', pw: 280 * scaled, ph: 48 * scaled }))
        expect(worker.messages).toContainEqual(expect.objectContaining({ type: 'draw', still: true }))
      } else expect(worker.messages).toHaveLength(0)
      e.bridge.unmount()
      worker.messages.length = 0
      vi.stubGlobal('devicePixelRatio', 1)
      window.dispatchEvent(new Event('resize'))
      expect(worker.messages).toHaveLength(0)
    })

  it('reattaches the transferred conversation canvas without freezing a running view or duplicating its worker', async () => {
    const e = await setup('conversation')
    const worker = e.workers.find(w => w.messages[0]?.mode === 'glow')!
    worker.emit({ type: 'ready' })
    worker.emit({ type: 'first-frame' })
    const { host, canvas, phaseAt } = e.state()
    expect(e.transferred.has(canvas)).toBe(true)
    canvas.remove()
    e.bridge.sync()
    expect(canvas.parentElement).toBe(host)
    expect(e.state().routeHeld).toBe(false)
    const other = e.seat.appendChild(document.createElement('div'))
    other.appendChild(host)
    other.appendChild(canvas)
    e.bridge.sync()
    expect(host.parentElement).toBe(e.seat)
    expect(host.querySelectorAll('.ag-cs-conv-glow')).toHaveLength(1)
    expect(host.firstElementChild).toBe(canvas)
    expect(e.state().phaseAt).toBe(phaseAt)
    expect(e.owner.getActiveWorkerCount()).toBe(1)
    expect(worker.terminate).not.toHaveBeenCalled()
    canvas.remove()
    worker.emit({ type: 'contextlost' })
    expect(e.canvas()).not.toBe(canvas)
    expect(e.canvas().parentElement).toBe(host)
    expect(e.state().glow.mode).toBe('2d')
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it.each(['home', 'conversation'] as const)('replaces the %s canvas once on context loss and keeps its successor visible', async kind => {
    const e = await setup(kind)
    const before = e.canvas()
    expect(e.state().glow.mode).toBe('worker-webgl2')
    const worker = e.workers.find(w => w.messages[0]?.mode === 'glow')!
    worker.emit({ type: 'ready' })
    const late = worker.onmessage!
    worker.emit({ type: 'contextlost' })
    const next = e.canvas()
    expect(next).not.toBe(before)
    expect(next.isConnected).toBe(true)
    expect(e.transferred.has(before)).toBe(true)
    expect(e.transferred.has(next)).toBe(false)
    expect(e.state().glow.mode).toBe('2d')
    expect(next.style.display).toBe('')
    expect(e.state().recTimer || 0).toBe(0)
    vi.advanceTimersByTime(40)
    late({ data: { type: 'ready' } }); late({ data: { type: 'contextlost' } })
    expect(e.canvas()).toBe(next)
    expect(next.style.display).toBe('')
    expect(worker.terminate).toHaveBeenCalledOnce()
    const nativeView = kind === 'home' ? e.seat : e.seat.querySelector('[data-conversation-content]')
    e.bridge.unmount()
    expect(nativeView?.isConnected).toBe(true)
    expect(e.owner.getActiveWorkerCount()).toBe(0)
  })

  it.each(['home', 'conversation'] as const)('survives synchronous %s init-post rejection during the first native mount', async kind => {
    const e = await setup(kind, true)
    expect(e.state().glow.mode).toBe('2d')
    expect(e.canvas().isConnected).toBe(true)
    expect(e.transferred.has(e.canvas())).toBe(false)
    expect(e.canvas().style.display).toBe('')
    expect(e.state().glow.getBufferSize().width).toBeGreaterThan(0)
    expect(e.owner.getActiveWorkerCount()).toBe(0)
    if (kind === 'home') expect(e.state().field.mode).toBe('2d')
    for (const worker of e.workers) expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it.each(['home', 'conversation'] as const)('retains the %s performance-mode ban on CPU 2D fallback', async kind => {
    const e = await setup(kind, true, true)
    expect(e.state().glow.mode).toBe('none')
    expect(e.canvas().style.display).toBe('none')
    if (kind === 'home') expect(e.state().field.mode).toBe('none')
    expect(e.owner.getActiveWorkerCount()).toBe(0)
  })

  it('keeps blur below the native occlusion threshold running, sleeps on the owner flag, then resumes', async () => {
    const e = await setup('home')
    for (const w of e.workers.slice(1)) w.emit({ type: 'ready' })
    const glow = e.workers.find(w => w.messages[0]?.mode === 'glow')!
    document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
    e.state().wake(true)
    expect(glow.messages.at(-1).type).toBe('draw')
    expect(glow.messages.at(-1).anim).toBe(false)
    document.documentElement.setAttribute('data-prism-motion-occluded', '1')
    e.state().wake(true)
    expect(glow.messages.at(-1).type).toBe('sleep')
    document.documentElement.removeAttribute('data-prism-motion-occluded')
    e.state().wake(true)
    expect(glow.messages.at(-1).type).toBe('draw')
  })
})
