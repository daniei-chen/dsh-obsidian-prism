// @vitest-environment jsdom
// Picker/adapter integration only: the renderer factory is replaced, never GL.
// Real WebGL cost, browser layout and presentation deadlines need native evidence.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNativePeriodicPicker, type PeriodicDirectory } from '../src/theme/client/runtime/native-periodic.ts'
import { createNativePeriodicBridge } from '../src/theme/client/runtime/native-periodic-bridge.ts'
import upstream from '../src/theme/client/runtime/periodic-upstream/periodic-picker.cjs'
import keyboard from '../src/theme/client/runtime/periodic-upstream/keyboard-3d-gl.cjs'

const ROOT = '#ag-prism-periodic-picker-root'
const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  document.documentElement.setAttribute('data-ag-cs-motion', 'ultra')
  document.documentElement.removeAttribute('data-ag-cs-win-blur')
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query,
    onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true }))
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
    // Stable nonzero measurements exercise the actual picker layout/sync path.
    const stage = this.classList.contains('ag-pp-stage')
    return { x: 0, y: 0, left: 0, top: 0, width: stage ? 780 : 1120, height: stage ? 340 : 760,
      right: stage ? 780 : 1120, bottom: stage ? 340 : 760, toJSON() {} } as DOMRect
  })
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  document.body.replaceChildren()
  document.getElementById('ag-prism-periodic-picker-css')?.remove()
  for (const attr of ['data-ag-cs-motion', 'data-ag-cs-win-blur', 'data-ag-pp-open', 'data-ag-pp-holding']) document.documentElement.removeAttribute(attr)
})

function setup() {
  const frames = new Map<number, FrameRequestCallback>()
  const executed: number[] = [], trace: string[] = []
  let nextId = 0, now = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
    const id = ++nextId; frames.set(id, callback); return id
  })
  const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
  const flush = () => {
    now += 16
    // Match browser ordering: callbacks requested during this batch run later;
    // cancellation of a callback still pending in the batch remains effective.
    for (const id of [...frames.keys()]) {
      const callback = frames.get(id)
      if (!callback) continue
      frames.delete(id); executed.push(id); callback(now)
    }
  }
  const observers: Array<{ notify(): void; disconnect: ReturnType<typeof vi.fn> }> = []
  class ResizeObserverStub {
    readonly disconnect = vi.fn()
    constructor(callback: ResizeObserverCallback) {
      observers.push({ notify: () => callback([], this as unknown as ResizeObserver), disconnect: this.disconnect })
    }
    observe() {}
    unobserve() {}
  }
  vi.stubGlobal('ResizeObserver', ResizeObserverStub)

  // This scheduling stand-in gives the picker an independent pending renderer
  // callback. Renderer coalescing itself belongs to periodic-render-scheduling.
  let rendererFrame = 0, paused = false, disposed = false, draws = 0
  let latestState: Record<string, unknown> = {}, drawnState: Record<string, unknown> = {}
  const scheduleRenderer = () => {
    if (disposed || paused || rendererFrame) return
    rendererFrame = window.requestAnimationFrame(() => {
      rendererFrame = 0
      if (!disposed && !paused) { draws++; drawnState = { ...latestState }; trace.push('renderer-frame') }
    })
  }
  const cancelRenderer = () => {
    if (rendererFrame) window.cancelAnimationFrame(rendererFrame)
    rendererFrame = 0
  }
  const renderer = {
    resize: vi.fn(() => { trace.push('resize'); scheduleRenderer() }),
    setState: vi.fn((state: Record<string, unknown>) => { latestState = { ...state }; trace.push('state'); scheduleRenderer() }),
    setHardwareState: vi.fn(),
    triggerIntroWake: vi.fn(() => { trace.push('intro'); scheduleRenderer() }),
    triggerWaveRipple: vi.fn(scheduleRenderer),
    setPaused: vi.fn((value: boolean) => { paused = value; if (paused) cancelRenderer(); else scheduleRenderer() }),
    cancelAnimLoop: vi.fn(cancelRenderer),
    dispose: vi.fn(() => { disposed = true; cancelRenderer() }),
    releaseCaches: vi.fn(),
    pick: vi.fn(() => null),
    setPointerClient: vi.fn(),
    getInteractiveProjectedRects: vi.fn(() => ({ keys: [], auxKeys: [], efforts: [] })),
    getChassisOrbit: vi.fn(() => ({ pitch: 0, yaw: 0, isRotated: false })),
    isIdle: vi.fn(() => rendererFrame === 0),
    isContextLost: vi.fn(() => disposed),
    getRendererMode: vi.fn(() => 'mock-renderer'),
  }
  const factory = vi.spyOn(keyboard, 'createKeyboard3DRenderer').mockImplementation(() => { trace.push('factory'); return renderer })
  const mount = vi.spyOn(upstream, 'mountPeriodicPicker') // Call the real mount/open implementation.
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
  const trigger = document.createElement('button'), card = document.createElement('div')
  trigger.setAttribute('aria-haspopup', 'menu'); trigger.setAttribute('aria-label', 'Select model')
  card.setAttribute('data-composer-card', ''); card.append(trigger); document.body.append(card)
  const state: PeriodicDirectory = { current: { provider: 'native/provider', model: 'model-a' }, pending: null,
    groups: [{ id: 'native/provider', name: 'Native', models: [{ id: 'model-a', name: 'Native A' }, { id: 'model-b', name: 'Native B' }] }] }
  const select = vi.fn(async () => ({ ok: true })), onError = vi.fn()
  const options = { doc: document, win: window, getState: () => state, getLocale: () => 'en' as const, select, onError }
  return { frames, executed, request, cancel, flush, observers, trace, renderer, factory, mount, context, trigger, state, select, onError, options,
    root: () => document.querySelector<HTMLElement>(ROOT)!,
    get rendererFrame() { return rendererFrame }, get draws() { return draws }, get drawnState() { return drawnState } }
}

function nativeFixture() {
  const env = setup(), picker = createNativePeriodicPicker(env.options)
  cleanups.push(() => picker.destroy())
  const controller = env.mount.mock.results[0].value
  return { env, picker, controller }
}

describe('native periodic picker integration scheduling with a mocked renderer factory', () => {
  it('defers renderer creation until open and forwards the native opt-in through the actual picker factory', () => {
    const { env, picker } = nativeFixture()
    expect(env.mount).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ root: window, doc: document,
      mode: 'on', initialStageMode: 'fullscreen', deferInputRendering: true, elapsedAnimationTime: true }))
    expect(env.factory).not.toHaveBeenCalled()
    expect(env.root()).toBeNull()
    expect(picker.open()).toBe(true)
    expect(env.factory).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ root: window, doc: document,
      canvas: env.root().querySelector('canvas'), deferInputRendering: true, elapsedAnimationTime: true }))
    expect(env.factory.mock.calls[0][0].slots).toHaveLength(90)
    expect(env.context).not.toHaveBeenCalled()
    expect(env.select).not.toHaveBeenCalled()
    expect(env.onError).not.toHaveBeenCalled()
  })

  it.each([true, false])('forwards the direct picker deferInputRendering=%s option without changing its value', deferInputRendering => {
    const env = setup(), { bridge } = createNativePeriodicBridge(env.options)
    const controller = upstream.mountPeriodicPicker({ root: window, doc: document, hostBridge: bridge, mode: 'on', initialStageMode: 'fullscreen', deferInputRendering })
    cleanups.push(() => controller.destroy())
    expect(controller.open(env.trigger)).toBe(true)
    expect(env.factory).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ deferInputRendering }))
  })

  it.each([true, false])('forwards the direct picker elapsedAnimationTime=%s option', elapsedAnimationTime => {
    const env = setup(), { bridge } = createNativePeriodicBridge(env.options)
    const controller = upstream.mountPeriodicPicker({ root: window, doc: document, hostBridge: bridge, mode: 'on', initialStageMode: 'fullscreen', elapsedAnimationTime })
    cleanups.push(() => controller.destroy())
    controller.open(env.trigger)
    expect(env.factory).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ elapsedAnimationTime }))
  })

  it('reaches the opening rAF after resize, state and intro requests without requiring a completed renderer frame', () => {
    const { env, picker } = nativeFixture()
    expect(picker.open()).toBe(true)
    expect(env.trace.slice(0, 4)).toEqual(['factory', 'resize', 'state', 'intro'])
    expect(env.root().getAttribute('data-open')).toBe('0')
    expect(env.draws).toBe(0)
    const openingCallbacks = [...env.frames.keys()].filter(id => id !== env.rendererFrame)
    expect(openingCallbacks).toHaveLength(1)
    // Execute the actual shell-opening callback while the mock render remains
    // queued: data-open must not depend on a renderer completion notification.
    const id = openingCallbacks[0], openFrame = env.frames.get(id)!
    env.frames.delete(id); openFrame(1016)
    expect(env.root().getAttribute('data-open')).toBe('1')
    expect(env.root().getAttribute('data-stage-mode')).toBe('fullscreen')
    expect(document.documentElement.getAttribute('data-ag-pp-open')).toBe('1')
    expect(env.draws).toBe(0)
    env.flush()
    expect(env.draws).toBe(1)
    expect(picker.getStatus()).toMatchObject({ open: true, stageMode: 'fullscreen' })
  })

  it('keeps the original opening callback reachable across rapid native-state refreshes and resize notifications', () => {
    const { env, picker, controller } = nativeFixture()
    picker.open()
    const openId = [...env.frames.keys()].find(id => id !== env.rendererFrame)!
    expect(openId).toBeDefined()
    const cancelCount = env.cancel.mock.calls.length, stateCalls = env.renderer.setState.mock.calls.length
    // Run real controller state syncs while withholding all animation frames.
    // Same-signature native refreshes still deliver full renderer state.
    for (let n = 0; n < 12; n++) {
      controller.onHostTriggerChanged()
      vi.advanceTimersByTime(80)
      for (const observer of env.observers) observer.notify()
      window.dispatchEvent(new Event('resize'))
      expect(env.frames.has(openId)).toBe(true)
    }
    expect(env.renderer.setState.mock.calls.length - stateCalls).toBeGreaterThanOrEqual(12)
    expect(env.cancel.mock.calls.slice(cancelCount).some(([id]) => id === openId)).toBe(false)
    expect(env.root().getAttribute('data-open')).toBe('0')
    env.flush()
    expect(env.executed).toContain(openId)
    expect(env.root().getAttribute('data-open')).toBe('1')
    expect(env.drawnState.selectedAuxIndex).toBe(0)
    // A host selection change is delivered through the actual debounce as well.
    env.state.current = { provider: 'native/provider', model: 'model-b' }
    controller.onHostTriggerChanged(); vi.advanceTimersByTime(80); env.flush()
    expect(env.drawnState.selectedAuxIndex).toBe(1)
    expect(env.select).not.toHaveBeenCalled()
  })

  it('pauses a pending renderer on hidden visibility while allowing the shell rAF, then resumes with current state', () => {
    const { env, picker } = nativeFixture()
    picker.open()
    const rendererId = env.rendererFrame, openId = [...env.frames.keys()].find(id => id !== rendererId)!
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(env.renderer.setPaused).toHaveBeenLastCalledWith(true)
    expect(env.frames.has(rendererId)).toBe(false)
    expect(env.frames.has(openId)).toBe(true)
    expect(picker.getStatus()).toMatchObject({ paused: true })
    env.flush()
    expect(env.root().getAttribute('data-open')).toBe('1')
    expect(env.draws).toBe(0)
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(env.renderer.setPaused).toHaveBeenLastCalledWith(false)
    env.flush()
    expect(env.draws).toBe(1)
    expect(picker.getStatus()).toMatchObject({ paused: false, open: true })
  })

  it('cancels pending open, resize and renderer callbacks on destroy and cannot revive after late notifications', () => {
    const { env, picker, controller } = nativeFixture()
    picker.open()
    for (const observer of env.observers) observer.notify()
    controller.onHostTriggerChanged()
    const pending = [...env.frames.keys()]
    expect(pending.length).toBeGreaterThanOrEqual(3)
    const oldRoot = env.root(), oldCalls = env.renderer.setState.mock.calls.length
    picker.destroy()
    expect(env.renderer.dispose).toHaveBeenCalledOnce()
    expect(env.frames.size).toBe(0)
    expect(env.cancel.mock.calls.map(([id]) => id)).toEqual(expect.arrayContaining(pending))
    expect(vi.getTimerCount()).toBe(0)
    expect(oldRoot.isConnected).toBe(false)
    expect(document.documentElement.hasAttribute('data-ag-pp-open')).toBe(false)
    expect(env.observers.length).toBeGreaterThan(0)
    for (const observer of env.observers) expect(observer.disconnect).toHaveBeenCalledOnce()
    controller.onHostTriggerChanged()
    for (const observer of env.observers) observer.notify()
    window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('resize'))
    document.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(30_000); env.flush()
    expect(env.renderer.setState).toHaveBeenCalledTimes(oldCalls)
    expect(env.frames.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    expect(picker.open()).toBe(false)
    picker.destroy(); expect(env.renderer.dispose).toHaveBeenCalledOnce()
  })

  it('closes into paused standby, reuses the renderer on reopen and releases all resources on final destroy', () => {
    const { env, picker, controller } = nativeFixture()
    picker.open()
    controller.close()
    expect(env.root()).toBeNull()
    expect(env.frames.size).toBe(0)
    expect(env.renderer.setPaused).toHaveBeenLastCalledWith(true)
    expect(env.renderer.cancelAnimLoop).toHaveBeenCalled()
    expect(env.renderer.dispose).not.toHaveBeenCalled()
    expect(picker.getStatus()).toMatchObject({ open: false, standbyActive: true })
    expect(picker.open()).toBe(true)
    expect(env.factory).toHaveBeenCalledOnce()
    expect(env.renderer.setPaused).toHaveBeenCalledWith(false)
    env.flush()
    expect(env.root().getAttribute('data-open')).toBe('1')
    picker.destroy()
    expect(env.renderer.dispose).toHaveBeenCalledOnce()
    expect(env.frames.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })
})
