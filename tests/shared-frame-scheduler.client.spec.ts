// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PrismTargetFps } from '../src/theme/shared/schema.ts'
import {
  PrismFrameClock,
  subscribePrismFrames,
  type PrismFrameSubscription,
  type PrismFrameTask,
} from '../src/theme/client/runtime/frame-clock.ts'
import {
  HOME_RIPPLE_IDLE_SLEEP_MS,
  HomeRippleController,
  type HomeRippleConfig,
} from '../src/theme/client/runtime/home-ripple-controller.ts'
import {
  CONV_AURA_IDLE_SLEEP_MS,
  ConvAuraController,
  type ConvAuraConfig,
} from '../src/theme/client/runtime/conv-aura-controller.ts'

const disposers: Array<() => void> = []

function installRaf(view: Window) {
  let nextId = 0
  let now = 0
  const pending = new Map<number, FrameRequestCallback>()
  const callbacks = new Map<number, FrameRequestCallback>()
  vi.spyOn(view.performance, 'now').mockImplementation(() => now)
  const request = vi.spyOn(view, 'requestAnimationFrame').mockImplementation(function (this: Window, callback) {
    expect(this).toBe(view)
    const id = nextId++
    pending.set(id, callback)
    callbacks.set(id, callback)
    return id
  })
  const cancel = vi.spyOn(view, 'cancelAnimationFrame').mockImplementation(function (this: Window, id) {
    expect(this).toBe(view)
    pending.delete(id)
  })
  const step = (timestamp: number): void => {
    now = timestamp
    const frame = [...pending]
    pending.clear()
    for (const [, callback] of frame) callback(timestamp)
  }
  return { pending, callbacks, request, cancel, step, setTime: (timestamp: number) => { now = timestamp } }
}

function subscribe(view: Window, task: Partial<PrismFrameTask> = {}): PrismFrameSubscription {
  const subscription = subscribePrismFrames(view, {
    clock: new PrismFrameClock(), targetFps: () => 'native', onFrame: () => true, ...task,
  })
  disposers.push(subscription.stop)
  return subscription
}

function createContext() {
  return {
    font: '', textBaseline: '', fillStyle: '',
    setTransform: vi.fn(), clearRect: vi.fn(), fillText: vi.fn(), fillRect: vi.fn(),
    createImageData: vi.fn((width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) })),
    putImageData: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  }
}

function installCanvas(doc: Document) {
  const contexts = new Map<HTMLCanvasElement, ReturnType<typeof createContext>>()
  const prototype = Object.getPrototypeOf(doc.createElement('canvas')) as HTMLCanvasElement
  vi.spyOn(prototype, 'toDataURL').mockReturnValue('data:image/png;base64,c3RhdGlj')
  vi.spyOn(prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
    if (kind !== '2d') return null
    let context = contexts.get(this)
    if (context === undefined) {
      context = createContext()
      contexts.set(this, context)
    }
    return context as unknown as CanvasRenderingContext2D
  } as typeof HTMLCanvasElement.prototype.getContext)
  return (selector: string) => {
    const canvas = doc.querySelector<HTMLCanvasElement>(selector)!
    return { canvas, context: contexts.get(canvas)! }
  }
}

const homeConfig: HomeRippleConfig = {
  enabled: true, homeRipple: true, homeGlow: true, motionLevel: 'standard', osReducedMotion: false,
  colorScheme: 'dark', palette: 'obsidian', accentTone: 'follow', ambientMul: 1, targetFps: '60',
}
const auraConfig: ConvAuraConfig = {
  enabled: true, convRipple: 'medium', darkAuraStyle: 'prism', darkAura: 'balanced',
  motionLevel: 'standard', osReducedMotion: false, colorScheme: 'dark', palette: 'obsidian',
  accentTone: 'follow', ambientMul: 1, targetFps: '120',
}

async function mountEffects(doc = document) {
  const canvas = installCanvas(doc)
  vi.spyOn(doc, 'hidden', 'get').mockReturnValue(false)
  doc.body.innerHTML = '<main data-phase="hero"></main><section data-phase="active"><button data-composer-submit data-composer-stop></button></section>'
  for (const root of doc.querySelectorAll<HTMLElement>('[data-phase]')) {
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, width: 200, height: 120, right: 200, bottom: 120, toJSON: () => ({}),
    })
  }
  const home = new HomeRippleController(doc)
  const aura = new ConvAuraController(doc)
  disposers.push(() => { home.destroy(); aura.destroy() })
  home.configure(homeConfig)
  aura.configure(auraConfig)
  home.attach()
  aura.attach()
  await Promise.resolve()
  return {
    home, aura, canvas,
    homeGlow: canvas('.ag-cs-brand-glow'), homeMatrix: canvas('.ag-cs-ripple-canvas'),
    auraGlow: canvas('.ag-cs-conv-glow'),
    stopButton: doc.querySelector<HTMLButtonElement>('[data-composer-submit]')!,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  document.body.replaceChildren()
  for (const name of ['data-has-browser-hole', 'data-ag-cs-wallpaper', 'data-prism-motion-occluded']) {
    document.documentElement.removeAttribute(name)
    document.body.removeAttribute(name)
  }
})

afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('per-Window Prism frame dispatcher', () => {
  it('shares one native RAF while independently admitting 60, 120, and native FPS on a 144 Hz display', () => {
    const raf = installRaf(window)
    const sixty = vi.fn(() => true)
    const oneTwenty = vi.fn(() => true)
    const native = vi.fn(() => true)
    subscribe(window, { targetFps: () => '60', onFrame: sixty })
    subscribe(window, { targetFps: () => '120', onFrame: oneTwenty })
    subscribe(window, { onFrame: native })
    for (let frame = 0; frame <= 144; frame++) {
      expect(raf.pending.size).toBe(1)
      raf.step(frame * 1000 / 144)
    }
    expect(sixty).toHaveBeenCalledTimes(61)
    expect(oneTwenty).toHaveBeenCalledTimes(121)
    expect(native).toHaveBeenCalledTimes(145)
    expect(sixty.mock.calls[0]).toEqual([0])
  })

  it('applies cap changes without replacing the subscription or disturbing a peer clock', () => {
    const raf = installRaf(window)
    let cap: PrismTargetFps = '60'
    const draw = vi.fn(() => true)
    const peer = vi.fn(() => true)
    const subscription = subscribe(window, { targetFps: () => cap, onFrame: draw })
    subscribe(window, { onFrame: peer })
    raf.step(0)
    raf.step(5)
    expect(draw).toHaveBeenCalledTimes(1)
    cap = '120'
    raf.step(6)
    raf.step(14)
    raf.step(15)
    cap = 'native'
    raf.step(16)
    raf.step(17)
    expect(draw.mock.calls).toEqual([[0], [0], [0.009], [0], [0.001]])
    expect(peer).toHaveBeenCalledTimes(7)
    expect(subscription.active).toBe(true)
    expect(raf.pending.size).toBe(1)
  })

  it('isolates actual owner Windows and cancels RAF id zero when their last tasks leave', () => {
    const iframe = document.createElement('iframe')
    document.body.appendChild(iframe)
    disposers.push(() => { iframe.remove() })
    const other = iframe.contentWindow!
    const firstRaf = installRaf(window)
    const otherRaf = installRaf(other)
    const firstDraw = vi.fn(() => true)
    const otherDraw = vi.fn(() => true)
    const first = subscribe(window, { onFrame: firstDraw })
    const second = subscribe(other, { onFrame: otherDraw })
    expect(firstRaf.pending.size).toBe(1)
    expect(otherRaf.pending.size).toBe(1)
    first.stop()
    expect(firstRaf.cancel).toHaveBeenCalledExactlyOnceWith(0)
    expect(firstRaf.pending.size).toBe(0)
    otherRaf.step(40)
    expect(firstDraw).not.toHaveBeenCalled()
    expect(otherDraw).toHaveBeenCalledExactlyOnceWith(0)
    second.stop()
    expect(otherRaf.pending.size).toBe(0)
  })

  it('keeps peers alive after removal and ignores a canceled callback delivered after resubscription', () => {
    const raf = installRaf(window)
    const clock = new PrismFrameClock()
    const first = subscribe(window, { clock })
    const peerDraw = vi.fn(() => true)
    const peer = subscribe(window, { onFrame: peerDraw })
    raf.step(10)
    first.stop()
    expect(first.active).toBe(false)
    expect(clock.take(5000, 'native')).toBe(0)
    expect(raf.pending.size).toBe(1)
    raf.step(20)
    expect(peerDraw).toHaveBeenCalledTimes(2)
    const canceledId = [...raf.pending.keys()][0]!
    peer.stop()
    const replacementDraw = vi.fn(() => true)
    subscribe(window, { onFrame: replacementDraw })
    raf.callbacks.get(canceledId)!(30)
    expect(peerDraw).toHaveBeenCalledTimes(2)
    expect(replacementDraw).not.toHaveBeenCalled()
    expect(raf.pending.size).toBe(1)
    raf.step(40)
    expect(replacementDraw).toHaveBeenCalledExactlyOnceWith(0)
  })

  it('skips removed peers and defers new work when subscriptions change during dispatch', () => {
    const raf = installRaf(window)
    const removedDraw = vi.fn(() => true)
    const addedDraw = vi.fn(() => true)
    const first = subscribe(window, { onFrame: () => {
      peer.stop()
      subscribe(window, { onFrame: addedDraw })
      return false
    } })
    const peer = subscribe(window, { onFrame: removedDraw })
    raf.step(0)
    expect(first.active).toBe(false)
    expect(peer.active).toBe(false)
    expect(removedDraw).not.toHaveBeenCalled()
    expect(addedDraw).not.toHaveBeenCalled()
    expect(raf.pending.size).toBe(1)
    raf.step(20)
    expect(addedDraw).toHaveBeenCalledExactlyOnceWith(0)
  })

  it('does not duplicate a RAF when the last callback stops itself and subscribes again', () => {
    const raf = installRaf(window)
    const replacementDraw = vi.fn(() => true)
    const first: PrismFrameSubscription = subscribe(window, { onFrame: () => {
      first.stop()
      subscribe(window, { onFrame: replacementDraw })
      return true
    } })
    raf.step(0)
    expect(first.active).toBe(false)
    expect(raf.pending.size).toBe(1)
    raf.step(20)
    expect(replacementDraw).toHaveBeenCalledExactlyOnceWith(0)
  })

  it('retires and logs failed cap getters and draw callbacks while dispatching healthy peers', () => {
    const raf = installRaf(window)
    const error = new Error('canvas unavailable')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failedCap = subscribe(window, { targetFps: () => { throw error } })
    const failedDraw = subscribe(window, { onFrame: () => { throw error } })
    const healthyDraw = vi.fn(() => true)
    const healthy = subscribe(window, { onFrame: healthyDraw })
    raf.step(0)
    expect(failedCap.active).toBe(false)
    expect(failedDraw.active).toBe(false)
    expect(log).toHaveBeenCalledTimes(2)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('subscription stopped'), error)
    expect(healthyDraw).toHaveBeenCalledTimes(1)
    raf.step(20)
    expect(healthyDraw).toHaveBeenCalledTimes(2)
    healthy.stop()
    expect(raf.pending.size).toBe(0)
  })

  it('returns inactive work without scheduling when RAF is unavailable', () => {
    const raf = installRaf(window)
    vi.stubGlobal('cancelAnimationFrame', undefined)
    const subscription = subscribe(window)
    expect(subscription.active).toBe(false)
    subscription.stop()
    expect(raf.request).not.toHaveBeenCalled()
  })
})

describe('Home Ripple and Conversation Aura shared scheduling', () => {
  it('renders both real controllers through one RAF with independent caps and unchanged canvas geometry', async () => {
    const raf = installRaf(window)
    const { home, aura, homeGlow, homeMatrix, auraGlow } = await mountEffects()
    expect(homeGlow.canvas.width).toBe(140)
    expect(homeMatrix.canvas.height).toBe(120)
    expect(auraGlow.canvas.height).toBe(19)
    const homeBefore = homeGlow.context.putImageData.mock.calls.length
    const auraBefore = auraGlow.context.putImageData.mock.calls.length
    home.attach()
    aura.attach()
    for (let frame = 1; frame <= 144; frame++) {
      expect(raf.pending.size).toBe(1)
      raf.step(frame * 1000 / 144)
    }
    expect(homeGlow.context.putImageData.mock.calls.length - homeBefore).toBe(60)
    expect(auraGlow.context.putImageData.mock.calls.length - auraBefore).toBe(120)
    expect(homeMatrix.context.clearRect.mock.calls.length).toBe(homeGlow.context.putImageData.mock.calls.length)
    expect(homeMatrix.context.fillText).toHaveBeenCalled()
    home.configure({ ...homeConfig, targetFps: '180' })
    const changedBefore = homeGlow.context.putImageData.mock.calls.length
    for (let frame = 1; frame <= 144; frame++) raf.step(1000 + frame * 1000 / 144)
    expect(homeGlow.context.putImageData.mock.calls.length - changedBefore).toBe(144)
    expect(raf.pending.size).toBe(1)
    home.destroy()
    expect(raf.pending.size).toBe(1)
    aura.destroy()
    expect(raf.pending.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    await Promise.resolve()
    for (const callback of raf.callbacks.values()) callback(3000)
    expect(raf.pending.size).toBe(0)
  })

  it.each(['hidden', 'blurred', 'reduced', 'off', 'disabled', 'transparent'] as const)(
    'releases all frame work and canvas backing while %s, then resumes once', async (reason) => {
      const raf = installRaf(window)
      const { home, aura, homeGlow, homeMatrix, auraGlow } = await mountEffects()
      const setSuppressed = (suppressed: boolean): void => {
        switch (reason) {
          case 'hidden':
            vi.spyOn(document, 'hidden', 'get').mockReturnValue(suppressed)
            document.dispatchEvent(new Event('visibilitychange'))
            break
          case 'blurred':
            document.documentElement.setAttribute('data-prism-motion-occluded', suppressed ? '1' : '0')
            home.syncMount()
            aura.syncState()
            break
          case 'reduced':
            home.configure({ ...homeConfig, osReducedMotion: suppressed })
            aura.configure({ ...auraConfig, osReducedMotion: suppressed })
            break
          case 'off':
            home.configure({ ...homeConfig, motionLevel: suppressed ? 'off' : 'standard' })
            aura.configure({ ...auraConfig, motionLevel: suppressed ? 'off' : 'standard' })
            break
          case 'disabled':
            home.configure({ ...homeConfig, enabled: !suppressed })
            aura.configure({ ...auraConfig, enabled: !suppressed })
            break
          case 'transparent':
            home.configure({ ...homeConfig, ambientMul: suppressed ? 0 : 1 })
            aura.configure({ ...auraConfig, ambientMul: suppressed ? 0 : 1 })
            break
        }
      }
      setSuppressed(true)
      expect(home.isSleeping()).toBe(true)
      expect(aura.isSleeping()).toBe(true)
      expect(homeGlow.canvas.width).toBe(0)
      expect(homeMatrix.canvas.width).toBe(0)
      expect(auraGlow.canvas.width).toBe(0)
      expect(raf.pending.size).toBe(0)
      expect(vi.getTimerCount()).toBe(0)
      const drawCount = homeGlow.context.putImageData.mock.calls.length + auraGlow.context.putImageData.mock.calls.length
      document.querySelector('[data-phase="hero"]')!.dispatchEvent(new MouseEvent('pointerdown', { clientX: 30, clientY: 30 }))
      for (const callback of [...raf.callbacks.values()]) callback(100_000)
      await Promise.resolve()
      expect(raf.pending.size).toBe(0)
      expect(homeGlow.context.putImageData.mock.calls.length + auraGlow.context.putImageData.mock.calls.length).toBe(drawCount)
      if (reason === 'reduced') {
        expect(home.isMounted()).toBe(true)
        expect(aura.isMounted()).toBe(true)
      }
      raf.setTime(100_000)
      setSuppressed(false)
      await Promise.resolve()
      expect(home.isSleeping()).toBe(false)
      expect(aura.isSleeping()).toBe(false)
      expect(raf.pending.size).toBe(1)
      expect(document.querySelector<HTMLCanvasElement>('.ag-cs-ripple-canvas')!.width).toBe(200)
      expect(document.querySelector<HTMLCanvasElement>('.ag-cs-conv-glow')!.height).toBe(19)
    },
  )

  it('sleeps on a hidden frame even before a visibility notification is dispatched', async () => {
    const raf = installRaf(window)
    const { home, aura } = await mountEffects()
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    raf.step(40)
    expect(home.isSleeping()).toBe(true)
    expect(aura.isSleeping()).toBe(true)
    expect(raf.pending.size).toBe(0)
  })

  it('stops Aura immediately for static semantic phases and lets Home idle independently', async () => {
    const raf = installRaf(window)
    const { home, aura, homeMatrix, auraGlow, stopButton } = await mountEffects()
    vi.advanceTimersByTime(HOME_RIPPLE_IDLE_SLEEP_MS)
    expect(home.isSleeping()).toBe(true)
    expect(homeMatrix.canvas.width).toBe(0)
    expect(raf.pending.size).toBe(1)
    stopButton.removeAttribute('data-composer-stop')
    aura.syncState()
    expect(aura.getPhase()).toBe('idle')
    expect(raf.pending.size).toBe(0)
    vi.advanceTimersByTime(CONV_AURA_IDLE_SLEEP_MS)
    expect(aura.isSleeping()).toBe(true)
    expect(auraGlow.canvas.width).toBe(0)
    stopButton.setAttribute('data-composer-stop', '')
    aura.syncState()
    expect(raf.pending.size).toBe(1)
    stopButton.setAttribute('data-approval-key', 'pending')
    aura.syncState()
    expect(aura.getPhase()).toBe('awaiting-decision')
    expect(raf.pending.size).toBe(0)
    stopButton.removeAttribute('data-approval-key')
    stopButton.removeAttribute('data-composer-stop')
    stopButton.setAttribute('data-state', 'error')
    aura.syncState()
    expect(aura.getPhase()).toBe('error-halted')
    expect(raf.pending.size).toBe(0)
  })

  it('resets both real controller clocks across sleep instead of advancing by hidden duration', async () => {
    const raf = installRaf(window)
    const take = vi.spyOn(PrismFrameClock.prototype, 'take')
    const { home, aura } = await mountEffects()
    raf.step(40)
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    raf.setTime(300_000)
    take.mockClear()
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(take).toHaveBeenCalledTimes(2)
    expect(take).toHaveNthReturnedWith(1, 0)
    expect(take).toHaveNthReturnedWith(2, 0)
    expect(take.mock.calls.map(call => call[0])).toEqual([300_000, 300_000])
    expect(home.isSleeping()).toBe(false)
    expect(aura.isSleeping()).toBe(false)
    expect(raf.pending.size).toBe(1)
  })

  it('contains a real renderer failure without starving the other controller or reviving the failed loop', async () => {
    const raf = installRaf(window)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { home, aura, homeGlow, homeMatrix, auraGlow } = await mountEffects()
    const failure = new Error('lost canvas draw target')
    homeGlow.context.putImageData.mockImplementationOnce(() => { throw failure })
    const matrixBefore = homeMatrix.context.clearRect.mock.calls.length
    const auraBefore = auraGlow.context.putImageData.mock.calls.length
    raf.step(40)
    expect(log).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('subscription stopped'), failure)
    expect(auraGlow.context.putImageData.mock.calls.length).toBe(auraBefore + 1)
    raf.step(80)
    expect(homeMatrix.context.clearRect.mock.calls.length).toBe(matrixBefore)
    expect(auraGlow.context.putImageData.mock.calls.length).toBe(auraBefore + 2)
    expect(raf.pending.size).toBe(1)
    home.syncMount()
    expect(homeMatrix.context.clearRect.mock.calls.length).toBe(matrixBefore + 1)
    expect(raf.pending.size).toBe(1)
    home.destroy()
    aura.destroy()
    expect(raf.pending.size).toBe(0)
  })

  it('uses the canvas document Window and DPR rather than the ambient global Window', async () => {
    const ambient = installRaf(window)
    const iframe = document.createElement('iframe')
    document.body.appendChild(iframe)
    disposers.push(() => { iframe.remove() })
    const view = iframe.contentWindow!
    const owned = installRaf(view)
    vi.spyOn(view, 'devicePixelRatio', 'get').mockReturnValue(1.5)
    const { home, aura, homeGlow, auraGlow } = await mountEffects(view.document)
    expect(ambient.request).not.toHaveBeenCalled()
    expect(owned.pending.size).toBe(1)
    expect(homeGlow.canvas.width).toBe(210)
    expect(auraGlow.canvas.width).toBe(150)
    const before = auraGlow.context.putImageData.mock.calls.length
    owned.step(40)
    expect(auraGlow.context.putImageData.mock.calls.length).toBe(before + 1)
    home.destroy()
    aura.destroy()
    expect(owned.pending.size).toBe(0)
  })

  it('keeps synchronous renderer fallback usable without RAF support', async () => {
    const raf = installRaf(window)
    vi.stubGlobal('requestAnimationFrame', undefined)
    const { home, aura, homeGlow, auraGlow } = await mountEffects()
    expect(home.isMounted()).toBe(true)
    expect(aura.isMounted()).toBe(true)
    expect(homeGlow.context.putImageData).toHaveBeenCalled()
    expect(auraGlow.context.putImageData).toHaveBeenCalled()
    expect(raf.request).not.toHaveBeenCalled()
  })
})
