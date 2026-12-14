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
}

interface Frame {
  now: number
  still: boolean
  semantic: string
}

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
    if (!size.width || !size.height) return false
    if (worker) {
      paused = false
      if (ready) posted(frame)
      else queued = frame
    }
    return true
  })
  const draw = (snapshot: boolean) => (now: number, _dark: boolean, _strength: number, extra: Omit<Frame, 'now'>) =>
    paint({ now, still: snapshot || extra.still, semantic: extra.semantic })
  const glow = {
    mode: worker ? 'worker-webgl2' : 'webgl2',
    resize(width: number, height: number) { size = { width, height } },
    getBufferSize: () => size,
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
    if (queued && (!paused || queued.still)) posted(queued)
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
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function mountConversation(probePassed = false) {
  vi.useFakeTimers()
  vi.advanceTimersByTime(100)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const seat = document.createElement('main')
  Object.defineProperties(seat, { clientWidth: { value: 800 }, clientHeight: { value: 600 } })
  const view = document.createElement('div')
  view.setAttribute('data-content-phase', 'active')
  seat.append(view)
  document.body.append(seat)

  const mounts: ReturnType<typeof controlledMount>[] = []
  const mountManagedGlow = (options: MountOptions) => {
    const mount = controlledMount(options, probePassed)
    mounts.push(mount)
    return mount.glow
  }
  const controller = aura.createConvAuraController({
    isDestroyed: () => false, isHomeRippleEnabled: () => true,
    isMotionStandardOrUltra: () => true, isWindowFocused: () => true,
    isDarkTheme: () => true, getAmbientIntensity: () => 1,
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
  return { controller, seat, view, mounts, passProbe }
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
