// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountDualMascotStage, type UpstreamDualMascotStage } from '../src/theme/client/runtime/upstream-dual-mascot-rig.js'
import { MOTION_OCCLUDED_ATTRIBUTE, MOTION_VISIBILITY_EVENT } from '../src/theme/shared/window-visibility.ts'

interface SnapshotActor {
  id: string
  tick: number
  footY: number
  rot: number
}

interface Snapshot {
  actors?: SnapshotActor[]
  perf: { timerIntervalMs: number; timerPaused: boolean; vramReclaimed: boolean; [key: string]: unknown }
}

interface TrackedListener {
  type: string
  listener: EventListenerOrEventListenerObject
  capture: boolean
}

const cleanups: Array<() => void> = []
let hidden = false

const BTN = { left: 310, top: 546, right: 346, bottom: 582, width: 36, height: 36 }
const HIT_X = 328
const HIT_Y = 564
const FAR_X = 600
const FAR_Y = 560

function captureOf(options?: boolean | AddEventListenerOptions | EventListenerOptions): boolean {
  return typeof options === 'boolean' ? options : options?.capture === true
}

function trackListeners(target: Document | Window) {
  const active: TrackedListener[] = []
  const added: Array<{ type: string; listener: EventListenerOrEventListenerObject; options?: boolean | AddEventListenerOptions }> = []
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
  }) as typeof target.removeEventListener)

  return { active, added }
}

function fakeCanvasContext() {
  const gradient = { addColorStop() {} }
  return {
    fillStyle: '', setTransform() {}, clearRect() {}, fillRect() {}, drawImage() {},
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

function pointer(type: string, init: PointerEventInit = {}) {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    button: type === 'pointerdown' ? 0 : -1,
    buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
    clientX: HIT_X,
    clientY: HIT_Y,
    ...init,
  })
}

function mount(options: { reducedMotion?: boolean } = {}) {
  document.body.innerHTML = `
    <section data-conversation-content data-content-phase="active" data-conversation-session="active">
      <div data-conversation-scroll>
        <div data-chat-flow></div>
        <div data-prism-tail-slot>
          <button type="button" data-scroll-to-bottom data-prism-scroll-native data-rect="scroll-bottom">Bottom</button>
        </div>
        <div data-composer-seat>
          <div data-composer-card>
            <div class="ag-cs-mascot-stage ag-cs-dual-stage" data-prism-upstream-mascot data-mascot-stage data-rect="stage"></div>
          </div>
        </div>
      </div>
    </section>
    <section data-conversation-content data-content-phase="active" data-conversation-session="other">
      <div data-conversation-scroll>
        <button type="button" data-scroll-to-bottom data-prism-scroll-native data-rect="outside-scroll-bottom">Other Bottom</button>
      </div>
    </section>`
  const host = document.querySelector<HTMLElement>('[data-mascot-stage]')!
  const button = document.querySelector<HTMLButtonElement>('[data-conversation-session="active"] [data-scroll-to-bottom]')!
  const outsideButton = document.querySelector<HTMLButtonElement>('[data-conversation-session="other"] [data-scroll-to-bottom]')!
  const conversation = document.querySelector<HTMLElement>('[data-conversation-session="active"]')!
  const api = mountDualMascotStage(host, {
    mascot: 'quad-minis',
    reducedMotion: options.reducedMotion ?? true,
    keyboardAccess: false,
    pauseOnBlur: false,
  })!
  cleanups.push(() => api.destroy())
  return { host, button, outsideButton, conversation, api }
}

function movePointer(x = HIT_X, y = HIT_Y) {
  document.body.dispatchEvent(pointer('pointermove', { clientX: x, clientY: y, buttons: 1 }))
}

function yieldOf(host: HTMLElement) {
  return host.getAttribute('data-ag-mascot-sb-yield')
}

function cover(on: boolean) {
  if (on) document.documentElement.setAttribute(MOTION_OCCLUDED_ATTRIBUTE, '1')
  else document.documentElement.removeAttribute(MOTION_OCCLUDED_ATTRIBUTE)
  window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
}

function hide(on: boolean) {
  hidden = on
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  vi.useFakeTimers()
  hidden = false
  localStorage.clear()
  vi.advanceTimersByTime(0)
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => fakeCanvasContext())
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.dataset.rect === 'scroll-bottom' || this.dataset.rect === 'outside-scroll-bottom') {
      return new DOMRect(BTN.left, BTN.top, BTN.width, BTN.height)
    }
    if (this.dataset.rect === 'stage') return new DOMRect(0, 500, 760, 100)
    return new DOMRect(Number(this.dataset.x || 0), 500, 760, 100)
  })
})

afterEach(() => {
  for (const dispose of cleanups.splice(0).reverse()) dispose()
  document.body.replaceChildren()
  for (const attr of [MOTION_OCCLUDED_ATTRIBUTE, 'data-ag-cs-mascot-drag', 'data-ag-cs-win-blur']) {
    document.documentElement.removeAttribute(attr)
  }
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('native scroll-to-bottom mascot yield', () => {
  it('yields over visible native controls with an inclusive 4px padded hit test and lets pointerdown through', () => {
    const { host } = mount()
    const actor = host.querySelector<HTMLElement>('[data-mascot-id="cat"]')!

    expect(yieldOf(host)).toBeNull()
    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBe('1')

    movePointer(BTN.left - 4, BTN.top - 4)
    expect(yieldOf(host)).toBe('1')
    movePointer(BTN.right + 4, BTN.bottom + 4)
    expect(yieldOf(host)).toBe('1')

    movePointer(BTN.left - 4.25, HIT_Y)
    expect(yieldOf(host)).toBeNull()
    movePointer(HIT_X, BTN.top - 4.25)
    expect(yieldOf(host)).toBeNull()
    movePointer(BTN.right + 4.25, HIT_Y)
    expect(yieldOf(host)).toBeNull()
    movePointer(HIT_X, BTN.bottom + 4.25)
    expect(yieldOf(host)).toBeNull()

    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBe('1')
    const bubble = vi.fn()
    document.addEventListener('pointerdown', bubble)
    try {
      const event = pointer('pointerdown', { clientX: HIT_X, clientY: HIT_Y, button: 0, buttons: 1 })
      actor.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(false)
      expect(bubble).toHaveBeenCalledOnce()
      expect(actor.getAttribute('data-dragging')).toBeNull()
      expect(yieldOf(host)).toBe('1')
    } finally {
      document.removeEventListener('pointerdown', bubble)
    }
  })

  it('requires both native control attributes, scopes the hit test to the stage conversation, and ignores hidden controls', () => {
    const { host, button, outsideButton, conversation } = mount()

    button.removeAttribute('data-prism-scroll-native')
    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBeNull()
    button.setAttribute('data-prism-scroll-native', '')

    button.hidden = true
    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBeNull()
    expect(outsideButton.isConnected).toBe(true)
    button.hidden = false

    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBe('1')

    for (const makeHidden of [
      () => { button.style.opacity = '0' },
      () => { button.style.pointerEvents = 'none' },
      () => { button.disabled = true },
      () => { button.setAttribute('aria-hidden', 'true') },
      () => { conversation.setAttribute('data-content-phase', 'inactive') },
    ]) {
      makeHidden()
      movePointer(HIT_X, HIT_Y)
      expect(yieldOf(host)).toBeNull()
      button.style.opacity = ''
      button.style.pointerEvents = ''
      button.disabled = false
      button.removeAttribute('aria-hidden')
      conversation.setAttribute('data-content-phase', 'active')
      movePointer(HIT_X, HIT_Y)
      expect(yieldOf(host)).toBe('1')
    }
  })

  it('clears on pointer exit, non-bubbling descendant pointerleave, and null-target pointerout', () => {
    const { host, button } = mount()

    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBe('1')
    movePointer(FAR_X, FAR_Y)
    expect(yieldOf(host)).toBeNull()

    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBe('1')
    button.dispatchEvent(pointer('pointerleave', { bubbles: false, clientX: HIT_X, clientY: HIT_Y }))
    expect(yieldOf(host)).toBeNull()

    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBe('1')
    button.dispatchEvent(pointer('pointerout', { bubbles: true, relatedTarget: null, clientX: HIT_X, clientY: HIT_Y }))
    expect(yieldOf(host)).toBeNull()

    button.dispatchEvent(pointer('pointerdown', { clientX: HIT_X, clientY: HIT_Y, button: 0, buttons: 1 }))
    expect(yieldOf(host)).toBe('1')
  })

  it('clears yield on ordinary blur and peek while ordinary blur keeps animation running', () => {
    const { host, api } = mount({ reducedMotion: false })
    const tick = () => actorOf(api).tick

    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBe('1')
    const tickBeforeBlur = tick()
    document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
    window.dispatchEvent(new Event('blur'))
    expect(yieldOf(host)).toBeNull()
    vi.advanceTimersByTime(175)
    expect(tick()).toBeGreaterThan(tickBeforeBlur)
    expect(snapshotOf(api).perf.timerPaused).toBe(false)
    expect(snapshotOf(api).perf.timerIntervalMs).toBeGreaterThan(0)
    document.documentElement.removeAttribute('data-ag-cs-win-blur')

    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBe('1')
    api.setState({ yieldMode: 'peek' })
    expect(yieldOf(host)).toBeNull()
    expect(host.getAttribute('data-ag-mascot-peek')).toBe('1')
    api.setState({ yieldMode: 'none' })
    expect(host.getAttribute('data-ag-mascot-peek')).toBeNull()
    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBe('1')
  })

  it('clears yield and pauses at occlusion or hidden visibility without reclaiming on ordinary occlusion', () => {
    const { host, api } = mount({ reducedMotion: false })

    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBe('1')
    cover(true)
    expect(yieldOf(host)).toBeNull()
    expect(snapshotOf(api).perf.timerPaused).toBe(true)
    expect(snapshotOf(api).perf.timerIntervalMs).toBe(0)
    expect(snapshotOf(api).perf.vramReclaimed).toBe(false)
    const frozen = snapshotOf(api).actors
    vi.advanceTimersByTime(5_000)
    expect(snapshotOf(api).actors).toEqual(frozen)
    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBeNull()

    cover(false)
    vi.advanceTimersByTime(16)
    expect(snapshotOf(api).perf.timerPaused).toBe(false)
    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBe('1')

    hide(true)
    expect(yieldOf(host)).toBeNull()
    expect(snapshotOf(api).perf.timerPaused).toBe(true)
    expect(snapshotOf(api).perf.vramReclaimed).toBe(true)
    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBeNull()

    hide(false)
    vi.advanceTimersByTime(16)
    expect(snapshotOf(api).perf.timerPaused).toBe(false)
    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBe('1')
  })

  it('removes the yield attribute and all document/window listeners on dispose', () => {
    const docTrack = trackListeners(document)
    const winTrack = trackListeners(window)
    const { host, api } = mount()

    for (const type of ['pointermove', 'pointerdown', 'pointerleave', 'pointerout']) {
      expect(docTrack.added.some(entry => entry.type === type && captureOf(entry.options))).toBe(true)
    }
    for (const type of ['blur', MOTION_VISIBILITY_EVENT]) {
      expect(winTrack.added.some(entry => entry.type === type)).toBe(true)
    }

    movePointer(HIT_X, HIT_Y)
    expect(yieldOf(host)).toBe('1')
    api.destroy()
    expect(yieldOf(host)).toBeNull()
    expect(docTrack.active).toHaveLength(0)
    expect(winTrack.active).toHaveLength(0)
  })
})
