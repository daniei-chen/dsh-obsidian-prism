// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountDualMascotStage, type UpstreamDualMascotStage } from '../src/theme/client/runtime/upstream-dual-mascot-rig.js'
import { MOTION_OCCLUDED_ATTRIBUTE, MOTION_VISIBILITY_EVENT } from '../src/theme/shared/window-visibility.ts'

interface SnapshotActor {
  id: string
  pose: string
  pokeCount: number
  footY: number
  worldCx: number
  rot: number
}

interface Snapshot {
  actors?: SnapshotActor[]
  minis?: Array<{ id: string; worldCx: number; x: number; y: number; [key: string]: unknown }>
  perf: { timerIntervalMs: number; timerPaused: boolean; [key: string]: unknown }
}

interface TrackedListener {
  type: string
  listener: EventListenerOrEventListenerObject
  capture: boolean
}

const cleanups: Array<() => void> = []
let hidden = false

function captureOf(options?: boolean | AddEventListenerOptions | EventListenerOptions): boolean {
  return typeof options === 'boolean' ? options : options?.capture === true
}

function trackListeners(target: Window | Document) {
  const active: TrackedListener[] = []
  const added: Array<{ type: string; listener: EventListenerOrEventListenerObject; options?: boolean | AddEventListenerOptions }> = []
  const removed: Array<{ type: string; listener: EventListenerOrEventListenerObject; options?: boolean | EventListenerOptions }> = []
  const originalAdd = target.addEventListener.bind(target) as (type: string, listener: unknown, options?: unknown) => void
  const originalRemove = target.removeEventListener.bind(target) as (type: string, listener: unknown, options?: unknown) => void

  vi.spyOn(target, 'addEventListener').mockImplementation(((type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) => {
    originalAdd(type, listener, options)
    if (!listener) return
    active.push({ type, listener, capture: captureOf(options) })
    added.push({ type, listener, options })
  }) as typeof target.addEventListener)

  vi.spyOn(target, 'removeEventListener').mockImplementation(((type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) => {
    originalRemove(type, listener, options)
    if (!listener) return
    const capture = captureOf(options)
    const index = active.findIndex(entry => entry.type === type && entry.listener === listener && entry.capture === capture)
    if (index >= 0) active.splice(index, 1)
    removed.push({ type, listener, options })
  }) as typeof target.removeEventListener)

  return {
    active,
    added,
    removed,
    captureCount(type: string) {
      return active.filter(entry => entry.type === type && entry.capture).length
    },
    removedWith(type: string, listener: EventListenerOrEventListenerObject, capture: boolean) {
      return removed.some(entry => entry.type === type && entry.listener === listener && captureOf(entry.options) === capture)
    },
  }
}

function fakeCanvasContext() {
  const gradient = { addColorStop() {} }
  return {
    fillStyle: '',
    setTransform() {}, clearRect() {}, fillRect() {}, drawImage() {},
    save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {},
    translate() {}, rotate() {}, scale() {}, arc() {}, ellipse() {}, clip() {}, rect() {},
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
  } as unknown as CanvasRenderingContext2D
}

function snapshotOf(api: UpstreamDualMascotStage) {
  return api.getLayoutSnapshot() as unknown as Snapshot
}

function actorOf(api: UpstreamDualMascotStage, id = 'cat') {
  const actor = snapshotOf(api).actors?.find(entry => entry.id === id)
  if (!actor) throw new Error(`Missing snapshot actor ${id}`)
  return actor
}

function setRawState(api: UpstreamDualMascotStage, next: Record<string, unknown>) {
  ;(api.setState as unknown as (value: Record<string, unknown>) => void)(next)
}

function mount(options: { mascot?: string; reducedMotion?: boolean } = {}) {
  const host = document.createElement('div')
  host.className = 'ag-cs-mascot-stage ag-cs-dual-stage'
  host.setAttribute('data-prism-upstream-mascot', '')
  document.body.append(host)
  const api = mountDualMascotStage(host, {
    mascot: options.mascot ?? 'quad-minis',
    reducedMotion: options.reducedMotion ?? true,
    keyboardAccess: false,
  })!
  cleanups.push(() => api.destroy())
  return { host, api }
}

function pointerEvent(type: string, init: PointerEventInit = {}) {
  return new PointerEvent(type, {
    bubbles: false,
    cancelable: true,
    pointerId: 1,
    button: 0,
    buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
    clientX: 200,
    clientY: 100,
    ...init,
  })
}

function plainPointerEvent(type: string, props: Record<string, unknown>) {
  const event = new Event(type, { bubbles: false, cancelable: true })
  for (const [key, value] of Object.entries(props)) {
    Object.defineProperty(event, key, { value, configurable: true })
  }
  return event
}

function installPointerCapture(target: Element) {
  const set = vi.fn((_id: number) => {})
  const release = vi.fn((_id: number) => {})
  Object.assign(target, { setPointerCapture: set, releasePointerCapture: release })
  return { set, release }
}

function rotationOf(actor: Element) {
  const canvas = actor instanceof HTMLCanvasElement ? actor : actor.querySelector('canvas')
  const transform = canvas?.style.transform ?? ''
  const match = /rotate\((-?\d+(?:\.\d+)?)deg\)/.exec(transform)
  return match ? Number(match[1]) : 0
}

function startDrag(actor: Element, pointerId: number, x = 200, y = 100) {
  actor.dispatchEvent(pointerEvent('pointerdown', { pointerId, clientX: x, clientY: y, button: 0, buttons: 1 }))
  document.body.dispatchEvent(pointerEvent('pointermove', { pointerId, clientX: x + 30, clientY: y - 20, buttons: 1 }))
}

beforeEach(() => {
  vi.useFakeTimers()
  hidden = false
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => fakeCanvasContext())
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return new DOMRect(Number(this.dataset.x || 0), 500, 760, 100)
  })
  vi.advanceTimersByTime(0)
})

afterEach(() => {
  for (const dispose of cleanups.splice(0).reverse()) dispose()
  document.body.replaceChildren()
  for (const attr of [MOTION_OCCLUDED_ATTRIBUTE, 'data-ag-cs-mascot-drag']) document.documentElement.removeAttribute(attr)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('upstream-compatible mascot pointer drag lifecycle', () => {
  it('tracks one active pointer with window capture listeners and ignores mismatched or duplicate events', () => {
    const windowTrack = trackListeners(window)
    const { host } = mount()
    const actor = host.querySelector<HTMLElement>('[data-mascot-id="cat"]')!
    const capture = installPointerCapture(actor)
    const base = {
      move: windowTrack.captureCount('pointermove'),
      up: windowTrack.captureCount('pointerup'),
      cancel: windowTrack.captureCount('pointercancel'),
    }
    expect(base.move).toBe(0)

    actor.dispatchEvent(pointerEvent('pointerdown', { pointerId: 7, clientX: 200, clientY: 100, buttons: 1 }))
    expect(capture.set).toHaveBeenCalledWith(7)
    expect(windowTrack.captureCount('pointermove')).toBe(base.move + 1)
    expect(windowTrack.captureCount('pointerup')).toBe(base.up + 1)
    expect(windowTrack.captureCount('pointercancel')).toBe(base.cancel + 1)
    const dragMoveListener = windowTrack.added.filter(entry => entry.type === 'pointermove').at(-1)
    expect(dragMoveListener && captureOf(dragMoveListener.options)).toBe(true)

    const transformBefore = actor.style.transform
    document.body.dispatchEvent(pointerEvent('pointermove', { pointerId: 8, clientX: 260, clientY: 100, buttons: 1 }))
    expect(actor.getAttribute('data-dragging')).toBeNull()
    expect(actor.style.transform).toBe(transformBefore)

    const move = pointerEvent('pointermove', { pointerId: 7, clientX: 208, clientY: 100, buttons: 1 })
    document.body.dispatchEvent(move)
    expect(actor.getAttribute('data-dragging')).toBe('1')
    expect(document.documentElement.getAttribute('data-ag-cs-mascot-drag')).toBe('1')
    const rotation = rotationOf(actor)
    expect(rotation).not.toBe(0)
    const transformAfterMove = actor.style.transform
    expect(transformAfterMove).not.toBe(transformBefore)

    document.body.dispatchEvent(move)
    expect(rotationOf(actor)).toBeCloseTo(rotation, 5)
    expect(actor.style.transform).toBe(transformAfterMove)

    document.body.dispatchEvent(pointerEvent('pointerup', { pointerId: 8, clientX: 208, clientY: 100 }))
    expect(actor.getAttribute('data-dragging')).toBe('1')
    expect(windowTrack.captureCount('pointermove')).toBe(base.move + 1)

    document.body.dispatchEvent(pointerEvent('pointerup', { pointerId: 7, clientX: 208, clientY: 100 }))
    expect(capture.release).toHaveBeenCalledWith(7)
    expect(actor.getAttribute('data-dragging')).toBeNull()
    expect(document.documentElement.getAttribute('data-ag-cs-mascot-drag')).toBeNull()
    expect(windowTrack.captureCount('pointermove')).toBe(base.move)
    expect(windowTrack.captureCount('pointerup')).toBe(base.up)
    expect(windowTrack.captureCount('pointercancel')).toBe(base.cancel)
    expect(dragMoveListener && windowTrack.removedWith('pointermove', dragMoveListener.listener, true)).toBe(true)
  })

  it('ignores stray events, cancels buttons=0 orphan moves quietly, and accepts synthetic events without ids or buttons', () => {
    const windowTrack = trackListeners(window)
    const { host, api } = mount()
    const actor = host.querySelector<HTMLElement>('[data-mascot-id="cat"]')!
    const capture = installPointerCapture(actor)
    const base = {
      move: windowTrack.captureCount('pointermove'),
      up: windowTrack.captureCount('pointerup'),
      cancel: windowTrack.captureCount('pointercancel'),
    }

    actor.dispatchEvent(pointerEvent('pointerup', { pointerId: 9 }))
    actor.dispatchEvent(pointerEvent('pointercancel', { pointerId: 9 }))
    actor.dispatchEvent(pointerEvent('lostpointercapture', { pointerId: 9 }))
    expect(capture.release).not.toHaveBeenCalled()
    expect(actor.getAttribute('data-dragging')).toBeNull()
    expect(windowTrack.captureCount('pointermove')).toBe(base.move)

    actor.dispatchEvent(pointerEvent('pointerdown', { pointerId: 5, clientX: 200, clientY: 100, buttons: 1 }))
    expect(windowTrack.captureCount('pointermove')).toBe(base.move + 1)
    document.body.dispatchEvent(pointerEvent('pointermove', { pointerId: 5, clientX: 240, clientY: 100, buttons: 0 }))
    expect(capture.release).toHaveBeenCalledWith(5)
    expect(actor.getAttribute('data-dragging')).toBeNull()
    expect(actorOf(api).pokeCount).toBe(0)
    expect(windowTrack.captureCount('pointermove')).toBe(base.move)

    startDrag(actor, 6, 200, 100)
    expect(actor.getAttribute('data-dragging')).toBe('1')
    expect(document.documentElement.getAttribute('data-ag-cs-mascot-drag')).toBe('1')
    document.body.dispatchEvent(pointerEvent('pointermove', { pointerId: 6, clientX: 250, clientY: 80, buttons: 0 }))
    expect(capture.release).toHaveBeenCalledWith(6)
    expect(actor.getAttribute('data-dragging')).toBeNull()
    expect(actor.getAttribute('data-direct')).toBeNull()
    expect(document.documentElement.getAttribute('data-ag-cs-mascot-drag')).toBeNull()
    expect(actorOf(api).footY).toBe(0)
    expect(actorOf(api).rot).toBe(0)
    expect(windowTrack.captureCount('pointermove')).toBe(base.move)
    const restingX = actorOf(api).worldCx
    vi.advanceTimersByTime(400)
    expect(actorOf(api).worldCx).toBeCloseTo(restingX, 1)

    capture.set.mockClear()
    capture.release.mockClear()
    actor.dispatchEvent(plainPointerEvent('pointerdown', { clientX: 200, clientY: 100, button: 0 }))
    expect(windowTrack.captureCount('pointermove')).toBe(base.move + 1)
    document.body.dispatchEvent(plainPointerEvent('pointermove', { clientX: 230, clientY: 80 }))
    expect(actor.getAttribute('data-dragging')).toBe('1')
    document.body.dispatchEvent(plainPointerEvent('pointerup', { clientX: 230, clientY: 80 }))
    expect(actor.getAttribute('data-dragging')).toBeNull()
    expect(capture.set).not.toHaveBeenCalled()
    expect(capture.release).not.toHaveBeenCalled()
    expect(windowTrack.captureCount('pointermove')).toBe(base.move)
  })

  it('cancels with zero velocity and grounding on pointercancel/lostpointercapture, including synchronous capture loss', () => {
    const windowTrack = trackListeners(window)
    const { host, api } = mount()
    const actor = host.querySelector<HTMLElement>('[data-mascot-id="cat"]')!
    const capture = installPointerCapture(actor)
    const base = {
      move: windowTrack.captureCount('pointermove'),
      up: windowTrack.captureCount('pointerup'),
      cancel: windowTrack.captureCount('pointercancel'),
    }

    startDrag(actor, 11, 200, 100)
    document.body.dispatchEvent(pointerEvent('pointercancel', { pointerId: 12 }))
    expect(actor.getAttribute('data-dragging')).toBe('1')
    expect(windowTrack.captureCount('pointermove')).toBe(base.move + 1)
    document.body.dispatchEvent(pointerEvent('pointercancel', { pointerId: 11 }))
    expect(capture.release).toHaveBeenCalledWith(11)
    expect(actor.getAttribute('data-dragging')).toBeNull()
    expect(actorOf(api).footY).toBe(0)
    expect(actorOf(api).rot).toBe(0)
    expect(windowTrack.captureCount('pointermove')).toBe(base.move)

    capture.release.mockClear()
    startDrag(actor, 13, 200, 100)
    actor.dispatchEvent(pointerEvent('lostpointercapture', { pointerId: 14 }))
    expect(actor.getAttribute('data-dragging')).toBe('1')
    actor.dispatchEvent(pointerEvent('lostpointercapture', { pointerId: 13 }))
    expect(capture.release).toHaveBeenCalledWith(13)
    expect(actor.getAttribute('data-dragging')).toBeNull()
    expect(actorOf(api).footY).toBe(0)
    expect(windowTrack.captureCount('pointermove')).toBe(base.move)

    capture.release.mockClear()
    capture.release.mockImplementation((id: number) => {
      actor.dispatchEvent(pointerEvent('lostpointercapture', { pointerId: id }))
    })
    startDrag(actor, 15, 200, 100)
    document.body.dispatchEvent(pointerEvent('pointercancel', { pointerId: 15 }))
    expect(capture.release).toHaveBeenCalledTimes(1)
    expect(actor.getAttribute('data-dragging')).toBeNull()
    expect(windowTrack.captureCount('pointermove')).toBe(base.move)

    capture.release.mockClear()
    startDrag(actor, 16, 200, 100)
    document.body.dispatchEvent(pointerEvent('pointerup', { pointerId: 16 }))
    expect(capture.release).toHaveBeenCalledTimes(1)
    expect(capture.release).toHaveBeenCalledWith(16)
    expect(actor.getAttribute('data-dragging')).toBeNull()
    expect(document.documentElement.getAttribute('data-ag-cs-mascot-drag')).toBeNull()
    expect(windowTrack.captureCount('pointermove')).toBe(base.move)
    expect(windowTrack.captureCount('pointerup')).toBe(base.up)
    expect(windowTrack.captureCount('pointercancel')).toBe(base.cancel)
  })

  it('keeps ordinary click poke behavior and removes the active drag listeners on pointerup', () => {
    const windowTrack = trackListeners(window)
    const { host, api } = mount()
    const actor = host.querySelector<HTMLElement>('[data-mascot-id="cat"]')!
    const capture = installPointerCapture(actor)
    const beforeMove = windowTrack.captureCount('pointermove')

    actor.dispatchEvent(pointerEvent('pointerdown', { pointerId: 20, clientX: 120, clientY: 100, buttons: 1 }))
    actor.dispatchEvent(pointerEvent('pointerup', { pointerId: 20, clientX: 120, clientY: 100, buttons: 0 }))
    expect(actor.getAttribute('data-dragging')).toBeNull()
    expect(document.documentElement.getAttribute('data-ag-cs-mascot-drag')).toBeNull()
    expect(actorOf(api).pokeCount).toBe(1)
    expect(capture.release).toHaveBeenCalledWith(20)
    expect(windowTrack.captureCount('pointermove')).toBe(beforeMove)
  })

  it('clamps main-actor drag velocity to actual stage-edge movement and prevents an edge launch', () => {
    let clock = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    const { host, api } = mount({ reducedMotion: false })
    const actor = host.querySelector<HTMLElement>('[data-mascot-id="cat"]')!
    installPointerCapture(actor)

    actor.dispatchEvent(pointerEvent('pointerdown', { pointerId: 31, clientX: 100, clientY: 100, buttons: 1 }))
    clock += 16
    document.body.dispatchEvent(pointerEvent('pointermove', { pointerId: 31, clientX: 108, clientY: 100, buttons: 1 }))
    expect(rotationOf(actor)).not.toBe(0)

    clock += 16
    document.body.dispatchEvent(pointerEvent('pointermove', { pointerId: 31, clientX: 900, clientY: 100, buttons: 1 }))
    expect(actorOf(api).worldCx).toBeCloseTo(684, 1)
    for (let i = 0; i < 8; i++) {
      clock += 16
      document.body.dispatchEvent(pointerEvent('pointermove', { pointerId: 31, clientX: 920 + i * 20, clientY: 100, buttons: 1 }))
    }
    expect(actorOf(api).worldCx).toBeCloseTo(684, 1)
    expect(Math.abs(rotationOf(actor))).toBeLessThan(0.5)

    document.body.dispatchEvent(pointerEvent('pointerup', { pointerId: 31, clientX: 1060, clientY: 100, buttons: 0 }))
    for (let frame = 0; frame < 12; frame++) {
      clock += 16
      vi.advanceTimersByTime(16)
    }
    expect(actorOf(api).worldCx).toBeCloseTo(684, 1)
  })

  it('clamps mini-crab drag velocity to actual stage-edge movement instead of raw pointer travel', () => {
    let clock = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    const { host, api } = mount({ reducedMotion: false })
    const crab = host.querySelector<HTMLElement>('.ag-v2-mini-crab-canvas')!
    installPointerCapture(crab)

    crab.dispatchEvent(pointerEvent('pointerdown', { pointerId: 32, clientX: 100, clientY: 100, buttons: 1 }))
    clock += 16
    document.body.dispatchEvent(pointerEvent('pointermove', { pointerId: 32, clientX: 108, clientY: 100, buttons: 1 }))
    expect(rotationOf(crab)).not.toBe(0)

    clock += 16
    document.body.dispatchEvent(pointerEvent('pointermove', { pointerId: 32, clientX: 900, clientY: 100, buttons: 1 }))
    for (let i = 0; i < 8; i++) {
      clock += 16
      document.body.dispatchEvent(pointerEvent('pointermove', { pointerId: 32, clientX: 920 + i * 20, clientY: 100, buttons: 1 }))
    }
    expect(snapshotOf(api).minis?.find(entry => entry.id === 'cowboy')?.worldCx).toBeCloseTo(693, 1)
    expect(Math.abs(rotationOf(crab))).toBeLessThan(0.5)
  })

  it.each(['blur', 'hidden', 'occlusion', 'peek', 'unbind-actor', 'unbind-mini', 'dispose'] as const)(
    'cleans pointer capture, drag state and window listeners on %s',
    trigger => {
      const windowTrack = trackListeners(window)
      const { host, api } = mount({ reducedMotion: true })
      const isMini = trigger === 'unbind-mini'
      const actor = isMini
        ? host.querySelector<HTMLElement>('.ag-v2-mini-crab-canvas')!
        : host.querySelector<HTMLElement>('[data-mascot-id="cat"]')!
      const capture = installPointerCapture(actor)
      const base = {
        move: windowTrack.captureCount('pointermove'),
        up: windowTrack.captureCount('pointerup'),
        cancel: windowTrack.captureCount('pointercancel'),
      }

      startDrag(actor, 21, 200, 100)
      expect(actor.getAttribute('data-dragging')).toBe('1')
      expect(windowTrack.captureCount('pointermove')).toBe(base.move + 1)

      if (trigger === 'blur') window.dispatchEvent(new Event('blur'))
      if (trigger === 'hidden') {
        hidden = true
        document.dispatchEvent(new Event('visibilitychange'))
      }
      if (trigger === 'occlusion') {
        document.documentElement.setAttribute(MOTION_OCCLUDED_ATTRIBUTE, '1')
        window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
      }
      if (trigger === 'peek') api.setState({ yieldMode: 'peek' })
      if (trigger === 'unbind-actor') setRawState(api, { mascot: 'r:c1' })
      if (trigger === 'unbind-mini') setRawState(api, { miniPileEnabled: false })
      if (trigger === 'dispose') api.destroy()

      expect(capture.release).toHaveBeenCalledWith(21)
      expect(document.documentElement.getAttribute('data-ag-cs-mascot-drag')).toBeNull()
      if (trigger === 'dispose') {
        expect(windowTrack.captureCount('pointermove')).toBe(0)
        expect(windowTrack.captureCount('pointerup')).toBe(0)
        expect(windowTrack.captureCount('pointercancel')).toBe(0)
        expect(windowTrack.active).toHaveLength(0)
        expect(host.children).toHaveLength(0)
      } else {
        expect(windowTrack.captureCount('pointermove')).toBe(base.move)
        expect(windowTrack.captureCount('pointerup')).toBe(base.up)
        expect(windowTrack.captureCount('pointercancel')).toBe(base.cancel)
      }

      if (trigger === 'blur' || trigger === 'hidden' || trigger === 'occlusion' || trigger === 'peek') {
        expect(actor.getAttribute('data-dragging')).toBeNull()
        expect(actorOf(api).footY).toBe(0)
      }
      if (trigger === 'unbind-actor') {
        expect(host.querySelector('[data-mascot-id="cat"]')).toBeNull()
        expect(actor.getAttribute('data-dragging')).toBeNull()
      }
      if (trigger === 'unbind-mini') {
        expect(host.querySelector('.ag-v2-mini-crab-canvas')).toBeNull()
        expect(actor.getAttribute('data-dragging')).toBeNull()
      }
      if (trigger === 'hidden') {
        hidden = false
        document.dispatchEvent(new Event('visibilitychange'))
      }
      if (trigger === 'occlusion') {
        document.documentElement.removeAttribute(MOTION_OCCLUDED_ATTRIBUTE)
        window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
      }
    },
  )
})
