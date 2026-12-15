// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import aura from '../src/theme/client/runtime/upstream-conv-aura.cjs'

interface MountOptions {
  getCanvas(): HTMLCanvasElement
  allowWorker?: boolean
  prefer2D?: boolean
  onUpgradeReady?: (probe: { ok: true }) => void
  onFirstFrame?: () => void
  onFallbackDone?: (reason: string) => void
  onContextLost?: (event: Event) => void
}

interface Frame {
  now: number
  dark: boolean
  still: boolean
  semantic: string
}

const occlusion = 'data-prism-motion-occluded'
const covered = () => document.documentElement.getAttribute(occlusion) === '1'

function controlledMount(options: MountOptions, probePassed: boolean) {
  const canvas = options.getCanvas()
  const worker = probePassed && options.allowWorker !== false && !options.prefer2D
  let ready = false
  let firstFrame = false
  let paused = false
  let queued: Frame | undefined
  let size = { width: 0, height: 0 }
  const posted = vi.fn<(frame: Frame) => void>()
  const paint = vi.fn((frame: Frame) => {
    if (!size.width || !size.height || covered()) return false
    if (worker) {
      paused = false
      if (ready) posted(frame)
      else queued = frame
    }
    return true
  })
  const draw = (snapshot: boolean) => (now: number, dark: boolean, _strength: number, extra: Pick<Frame, 'still' | 'semantic'>) =>
    paint({ now, dark, still: snapshot || extra.still, semantic: extra.semantic })
  const glow = {
    mode: worker ? 'worker-webgl2' : 'webgl2',
    resize(width: number, height: number) { size = { width, height } },
    getBufferSize: () => size,
    releaseBackingStore: vi.fn(() => {
      queued = undefined
      size = { width: 0, height: 0 }
    }),
    getStats: worker ? () => ({ ready, firstFrame, paused }) : undefined,
    setPaused: worker ? (value: boolean) => {
      paused = value
      // The bridge drops animation on sleep but keeps a queued static snapshot.
      if (paused && !queued?.still) queued = undefined
    } : undefined,
    draw: draw(false), drawStaticSnapshot: draw(true), clear: vi.fn(), dispose: vi.fn(),
  }
  function markReady() {
    ready = true
    if (!covered() && queued && (!paused || queued.still)) posted(queued)
    queued = undefined
  }
  function acknowledgeFrame() {
    if (!ready || !posted.mock.calls.length) throw new Error('No Worker draw to acknowledge')
    firstFrame = true
    options.onFirstFrame?.()
  }
  return { canvas, glow, options, paint, posted, markReady, acknowledgeFrame }
}

function visible(canvas: HTMLCanvasElement) {
  const style = getComputedStyle(canvas)
  return canvas.isConnected && !canvas.hidden && style.display !== 'none'
    && style.visibility !== 'hidden' && style.opacity !== '0'
}

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
  document.body.replaceChildren()
  document.documentElement.removeAttribute(occlusion)
  document.documentElement.removeAttribute('data-ag-cs-perf-mode')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function mountConversation(probePassed = false, motion = true, rejectReplacementFrames = false) {
  vi.useFakeTimers()
  vi.advanceTimersByTime(100)
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const settings = { motion, dark: true, enabled: true }
  const seat = document.createElement('main')
  Object.defineProperties(seat, { clientWidth: { value: 800 }, clientHeight: { value: 600 } })
  const view = document.createElement('div')
  view.setAttribute('data-content-phase', 'active')
  seat.append(view)
  document.body.append(seat)

  const mounts: ReturnType<typeof controlledMount>[] = []
  const mountManagedGlow = (options: MountOptions) => {
    const mount = controlledMount(options, probePassed)
    if (rejectReplacementFrames && mounts.length) mount.paint.mockReturnValue(false)
    mounts.push(mount)
    return mount.glow
  }
  const controller = aura.createConvAuraController({
    isDestroyed: () => false, isHomeRippleEnabled: () => settings.enabled,
    isMotionStandardOrUltra: () => settings.motion, isWindowFocused: () => true,
    isDarkTheme: () => settings.dark, getAmbientIntensity: () => 1,
    conversationViewSelector: '[data-content-phase="active"]', getSeatParent: () => seat,
    rippleCore: { mountBrandHorizonGlow: vi.fn() }, rippleWorker: { mountManagedGlow },
    setAttrIfChanged: (el: Element, name: string, value: string) => el.setAttribute(name, value),
    runGuardedMut: (run: () => void) => run(),
  })
  unmount = () => controller.unmount()
  controller.sync()
  expect(mounts).toHaveLength(1)
  function passProbe() {
    probePassed = true
    mounts[0].options.onUpgradeReady!({ ok: true })
  }
  return { controller, seat, view, mounts, passProbe, hidden, settings }
}

function stageUpgrade({ controller, seat, view, mounts, passProbe } = mountConversation()) {
  const [direct] = mounts
  expect(direct.glow.mode).toBe('webgl2')
  expect(direct.paint).toHaveReturnedWith(true)
  expect(visible(direct.canvas)).toBe(true)

  passProbe()
  expect(mounts).toHaveLength(2)
  const worker = mounts[1]
  expect(worker.glow.mode).toBe('worker-webgl2')
  expect(worker.canvas).not.toBe(direct.canvas)
  const expectStaged = () => {
    expect(visible(direct.canvas)).toBe(true)
    expect(direct.glow.dispose).not.toHaveBeenCalled()
    expect(seat.contains(worker.canvas)).toBe(true)
    expect(visible(worker.canvas)).toBe(false)
    expect(worker.glow.dispose).not.toHaveBeenCalled()
  }
  expectStaged()
  expect(worker.paint).toHaveReturnedWith(true)
  expect(worker.glow.getBufferSize()).toEqual(direct.glow.getBufferSize())
  // Worker readiness flushes queued draws. Only the separate frame acknowledgement proves paint.
  worker.markReady()
  vi.advanceTimersByTime(48)
  expectStaged()
  expect(worker.glow.getStats?.().firstFrame).toBe(false)
  const firstFrame = worker.acknowledgeFrame
  const fail = () => worker.options.onFallbackDone!('worker-onerror')
  return { controller, seat, view, mounts, direct, worker, firstFrame, fail }
}

describe('native conversation Worker frame retention', () => {
  it.each(['quality', 'eco'])('bounds unpainted retries across forced wakes and respects the %s fallback policy', mode => {
    document.documentElement.setAttribute('data-ag-cs-perf-mode', mode)
    const { mounts, controller } = mountConversation(false, false, true)
    for (let loss = 0; loss < 5; loss++) {
      mounts.at(-1)!.options.onContextLost!(new Event('webglcontextlost', { cancelable: true }))
      controller.getInstance().wake(true)
      vi.advanceTimersByTime(100)
    }
    expect(mounts.map(m => m.options.prefer2D)).toEqual([false, false, mode === 'quality', mode === 'quality'])
    expect(visible(mounts.at(-1)!.canvas)).toBe(false)
  })

  it.each(['performance', 'eco'])('recovers repeated independent WebGL losses without requesting unavailable 2D in %s', mode => {
    document.documentElement.setAttribute('data-ag-cs-perf-mode', mode)
    const { mounts } = mountConversation(false, false)
    for (let loss = 1; loss <= 4; loss++) {
      const old = mounts[loss - 1]!
      old.options.onContextLost!(new Event('webglcontextlost', { cancelable: true }))
      vi.advanceTimersByTime(100)
      expect(mounts).toHaveLength(loss + 1)
      const next = mounts[loss]!
      expect(next.options.prefer2D).toBe(false)
      expect(next.paint).toHaveReturnedWith(true)
      expect(visible(next.canvas)).toBe(true)
      expect(old.canvas.isConnected).toBe(false)
    }
  })

  it.each(['same-size', 'loading-gap', 'occluded'])('repairs a lost direct renderer across a %s route change before the retry fires', transition => {
    const { controller, view, seat, mounts } = mountConversation(false, false)
    const first = mounts[0]!
    const { phaseAt } = controller.getInstance()
    first.options.onContextLost!(new Event('webglcontextlost', { cancelable: true }))
    expect(visible(first.canvas)).toBe(false)
    if (transition === 'occluded') document.documentElement.setAttribute(occlusion, '1')
    view.remove()
    if (transition === 'loading-gap') controller.sync()
    seat.append(view.cloneNode())
    controller.sync()
    vi.advanceTimersByTime(80)
    if (transition === 'occluded') {
      expect(mounts).toHaveLength(1)
      document.documentElement.removeAttribute(occlusion)
      controller.sync()
    }
    expect(mounts).toHaveLength(2)
    expect(visible(mounts[1]!.canvas)).toBe(true)
    expect(mounts[1]!.paint).toHaveReturnedWith(true)
    expect(first.glow.dispose).toHaveBeenCalledOnce()
    expect(controller.getInstance().phaseAt).toBe(phaseAt)
    expect(seat.querySelectorAll('.ag-cs-conv-glow')).toHaveLength(1)
    vi.advanceTimersByTime(80)
    expect(mounts).toHaveLength(2)
  })

  it.each([true, false])('recovers a pre-ready frame after an occluded route change (motion %s)', motion => {
    const { controller, view, mounts } = mountConversation(true, motion)
    const [worker] = mounts
    const initial = worker.paint.mock.lastCall![0]
    const { phaseAt } = controller.getInstance()
    document.documentElement.setAttribute(occlusion, '1')
    controller.sync()
    view.replaceWith(view.cloneNode())
    controller.sync()
    worker.markReady()
    vi.advanceTimersByTime(300)
    expect(worker.paint).toHaveBeenCalledOnce()
    expect(worker.posted).not.toHaveBeenCalled()

    document.documentElement.removeAttribute(occlusion)
    controller.sync()
    controller.sync()
    expect(worker.posted).toHaveBeenCalledExactlyOnceWith({ ...initial, still: true })
    worker.acknowledgeFrame()
    expect(controller.getInstance().canvas).toBe(worker.canvas)
    expect(controller.getInstance().phaseAt).toBe(phaseAt)
    expect(worker.glow.getStats?.().paused).toBe(true)
  })

  it('restores a resized held frame once, only after the occlusion flag clears', async () => {
    let resize!: (entries: { contentRect: { width: number; height: number } }[]) => void
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: typeof resize) { resize = callback }
      observe() {}
      disconnect() {}
    })
    const { controller, view, mounts } = mountConversation(true)
    const [worker] = mounts
    worker.markReady()
    worker.acknowledgeFrame()
    const initial = worker.posted.mock.lastCall![0]
    view.replaceWith(view.cloneNode())
    controller.sync()
    document.documentElement.setAttribute(occlusion, '1')
    await Promise.resolve()
    resize([{ contentRect: { width: 960, height: 700 } }])
    vi.advanceTimersByTime(300)
    expect(worker.paint).toHaveBeenCalledOnce()
    document.documentElement.removeAttribute(occlusion)
    await Promise.resolve()
    expect(worker.glow.getBufferSize()).toEqual({ width: 960, height: 224 })
    expect(worker.posted.mock.lastCall![0]).toEqual({ ...initial, still: true })
    controller.sync()
    vi.advanceTimersByTime(300)
    expect(worker.posted).toHaveBeenCalledTimes(2)
  })

  it.each([true, false])('retains a static snapshot through ready and sync (initial motion %s)', motion => {
    const { controller, mounts, hidden, settings } = mountConversation(true, motion)
    const [worker] = mounts
    if (motion) {
      settings.motion = false
      controller.refreshTheme()
    }
    expect(worker.glow.getBufferSize()).toEqual({ width: 800, height: 192 })
    controller.refreshTheme()
    controller.sync()
    worker.markReady()
    expect(worker.posted.mock.lastCall?.[0].still).toBe(true)
    worker.acknowledgeFrame()
    window.dispatchEvent(new Event('blur'))
    document.documentElement.setAttribute(occlusion, '1')
    controller.sync()
    document.documentElement.removeAttribute(occlusion)
    controller.sync()
    vi.advanceTimersByTime(1500)
    expect(worker.paint).toHaveBeenCalledTimes(motion ? 2 : 1)
    expect(worker.posted).toHaveBeenCalledOnce()
    expect(worker.glow.getStats?.().paused).toBe(true)
    hidden.mockReturnValue(true)
    controller.sync()
    expect(worker.glow.getBufferSize()).toEqual({ width: 0, height: 0 })
    hidden.mockReturnValue(false)
    controller.sync()
    expect(worker.posted).toHaveBeenCalledTimes(2)
    settings.enabled = false
    controller.sync()
    expect(worker.glow.dispose).toHaveBeenCalledOnce()
  })

  it('recolors a held frame at its original timestamp only when appearance changes', () => {
    const { controller, view, mounts, settings } = mountConversation(true)
    const [worker] = mounts
    worker.markReady()
    worker.acknowledgeFrame()
    const initial = worker.posted.mock.lastCall![0]
    view.replaceWith(view.cloneNode())
    controller.sync()
    controller.refreshTheme()
    document.documentElement.setAttribute(occlusion, '1')
    controller.sync()
    document.documentElement.removeAttribute(occlusion)
    controller.sync()
    vi.advanceTimersByTime(300)
    expect(worker.paint).toHaveBeenCalledOnce()
    settings.dark = false
    controller.refreshTheme()
    controller.refreshTheme()
    controller.sync()
    expect(worker.posted.mock.lastCall![0]).toEqual({ ...initial, dark: false, still: true })
    expect(worker.posted).toHaveBeenCalledTimes(2)
    expect(worker.glow.getStats?.().paused).toBe(true)
  })
})

describe('native conversation WebGL2 to Worker handoff', () => {
  it('keeps the painted canvas visible through ready and switches once on first frame', () => {
    const { controller, seat, mounts, direct, worker, firstFrame } = stageUpgrade()
    firstFrame()
    expect(visible(worker.canvas)).toBe(true)
    expect(direct.canvas.isConnected).toBe(false)
    firstFrame()
    vi.advanceTimersByTime(6001)
    expect(mounts).toHaveLength(2)
    expect(direct.glow.dispose).toHaveBeenCalledOnce()
    expect(worker.glow.dispose).not.toHaveBeenCalled()
    expect(seat.querySelector('canvas')).toBe(worker.canvas)
    worker.paint.mockClear()
    controller.triggerStart()
    expect(worker.paint).toHaveReturnedWith(true)
  })

  it('repaints the held timestamp on direct WebGL2 when the committed Worker fails', () => {
    const { controller, seat, view, mounts, worker, firstFrame, fail } = stageUpgrade()
    firstFrame()
    expect(visible(worker.canvas)).toBe(true)
    expect(worker.glow.getStats?.().firstFrame).toBe(true)
    controller.wake(true)
    const held = worker.posted.mock.lastCall![0]
    expect(held.still).toBe(false)
    vi.advanceTimersByTime(10)
    view.replaceWith(view.cloneNode())
    controller.sync()
    expect(worker.glow.getStats?.().paused).toBe(true)

    vi.advanceTimersByTime(300)
    fail()
    expect(mounts).toHaveLength(3)
    const replacement = mounts[2]
    expect(replacement.glow.mode).toBe('webgl2')
    expect(worker.canvas.isConnected).toBe(false)
    expect(seat.querySelector('canvas')).toBe(replacement.canvas)
    expect(visible(replacement.canvas)).toBe(true)
    expect(replacement.paint).toHaveReturnedWith(true)
    expect(replacement.paint.mock.lastCall![0].now).toBe(held.now)
    vi.advanceTimersByTime(300)
    expect(replacement.paint).toHaveBeenCalledOnce()
  })

  it('preserves a static snapshot through route hold before the initial Worker is ready', () => {
    const { controller, view, mounts } = mountConversation(true)
    const [worker] = mounts
    expect(worker.glow.mode).toBe('worker-webgl2')
    expect(worker.glow.getStats?.()).toMatchObject({ ready: false, firstFrame: false })
    const initial = worker.paint.mock.lastCall![0]
    expect(initial.still).toBe(false)
    view.replaceWith(view.cloneNode())
    controller.sync()
    expect(worker.glow.getStats?.().paused).toBe(true)
    expect(worker.posted).not.toHaveBeenCalled()

    worker.markReady()
    expect(worker.posted).toHaveBeenCalledExactlyOnceWith({ ...initial, still: true })
    expect(worker.glow.getStats?.()).toMatchObject({ ready: true, firstFrame: false, paused: true })
    worker.acknowledgeFrame()
    vi.advanceTimersByTime(300)
    expect(worker.glow.getStats?.()).toMatchObject({ firstFrame: true, paused: true })
    expect(worker.posted).toHaveBeenCalledOnce()
    expect(mounts).toHaveLength(1)
    expect(visible(worker.canvas)).toBe(true)
  })

  it('discards the staged error frame when the incumbent clears and ignores its late acknowledgement', () => {
    const conversation = mountConversation()
    conversation.controller.triggerErrorHalted()
    const { direct, worker, mounts, firstFrame } = stageUpgrade(conversation)
    expect(worker.posted.mock.lastCall![0]).toMatchObject({ semantic: 'error-halted', still: true })
    vi.advanceTimersByTime(800)
    expect(direct.glow.clear).not.toHaveBeenCalled()
    expect(worker.canvas.isConnected).toBe(true)

    // Cross the 900 ms error boundary while still inside the stage timeout.
    vi.advanceTimersByTime(150)
    expect(direct.glow.clear).toHaveBeenCalledOnce()
    expect(worker.glow.dispose).toHaveBeenCalledOnce()
    expect(worker.canvas.isConnected).toBe(false)
    direct.paint.mockClear()
    firstFrame()
    vi.advanceTimersByTime(300)
    expect(direct.paint).not.toHaveBeenCalled()
    expect(direct.glow.dispose).not.toHaveBeenCalled()
    expect(visible(direct.canvas)).toBe(true)
    expect(mounts).toHaveLength(2)
  })

  it.each(['failure', 'timeout', 'route hold', 'route gap'])('retains the original on %s and ignores stale callbacks', reason => {
    const { controller, seat, view, mounts, direct, worker, firstFrame, fail } = stageUpgrade()
    if (reason === 'failure') fail()
    else if (reason === 'timeout') vi.advanceTimersByTime(6001)
    else {
      if (reason === 'route gap') view.remove()
      else view.replaceWith(view.cloneNode())
      controller.sync()
    }
    expect(worker.canvas.isConnected).toBe(false)
    expect(worker.glow.dispose).toHaveBeenCalledOnce()
    expect(visible(direct.canvas)).toBe(true)
    firstFrame()
    fail()
    vi.advanceTimersByTime(6001)
    expect(mounts).toHaveLength(2)
    expect(direct.glow.dispose).not.toHaveBeenCalled()
    expect(seat.querySelectorAll('canvas')).toHaveLength(1)
    expect(visible(direct.canvas)).toBe(true)
    if (reason === 'route gap') {
      seat.append(view)
      controller.sync()
    }
    direct.paint.mockClear()
    controller.triggerStart()
    expect(direct.paint).toHaveReturnedWith(true)
  })

  it('removes a moved canvas when suppression wins the race with repair and a Worker upgrade', () => {
    const conversation = mountConversation()
    const { controller, seat, direct, worker, firstFrame, fail } = stageUpgrade(conversation)
    const other = document.body.appendChild(document.createElement('aside'))
    const unrelated = other.appendChild(document.createElement('canvas'))
    other.append(direct.canvas)
    conversation.settings.enabled = false
    controller.sync()
    expect(direct.glow.dispose).toHaveBeenCalledOnce()
    expect(worker.glow.dispose).toHaveBeenCalledOnce()
    expect(document.querySelectorAll('.ag-cs-conv-glow')).toHaveLength(0)
    expect(unrelated.isConnected).toBe(true)

    conversation.settings.enabled = true
    controller.sync()
    firstFrame()
    fail()
    expect(document.querySelectorAll('.ag-cs-conv-glow')).toHaveLength(1)
    expect(seat.querySelector('canvas')).toBe(controller.getInstance().canvas)
    other.append(controller.getInstance().canvas)
    controller.unmount()
    expect([...other.children]).toEqual([unrelated])
  })

  it('disposes both canvases on unmount and ignores late frame and failure callbacks', () => {
    const { controller, seat, mounts, direct, worker, firstFrame, fail } = stageUpgrade()
    controller.unmount()
    expect(direct.glow.dispose).toHaveBeenCalledOnce()
    expect(worker.glow.dispose).toHaveBeenCalledOnce()
    firstFrame()
    fail()
    vi.advanceTimersByTime(6001)
    expect(mounts).toHaveLength(2)
    expect(seat.querySelector('canvas')).toBeNull()
    expect(direct.canvas.isConnected).toBe(false)
    expect(worker.canvas.isConnected).toBe(false)
  })
})
