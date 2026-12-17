// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DeepyMascotController, type DeepyMascotConfig } from '../src/theme/client/runtime/deepy-mascot.ts'
import { mountDualMascotStage, type UpstreamDualMascotStage } from '../src/theme/client/runtime/upstream-dual-mascot-rig.js'
import winter from '../src/theme/client/runtime/upstream-mascot-winter-decor.cjs'
import createHop from '../src/theme/client/runtime/upstream-mascot-hop-transition.cjs'
import type { PrismObserveSize } from '../src/theme/client/runtime/dom-observation.ts'

const cleanup: Array<() => void> = []
let hidden = false
type Recorder = { colors: string[]; context: CanvasRenderingContext2D }
let contexts: WeakMap<HTMLCanvasElement, Recorder>
beforeEach(() => {
  vi.useFakeTimers()
  hidden = false
  contexts = new WeakMap()
  vi.setSystemTime(new Date(2026, 11, 8, 12))
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
    if (kind !== '2d') return null
    let recorder = contexts.get(this)
    if (!recorder) {
      recorder = { colors: [], context: null as unknown as CanvasRenderingContext2D }
      const value = recorder
      const context = {
        fillStyle: '', setTransform() {}, clearRect() { value.colors.length = 0 },
        fillRect() { value.colors.push(String(this.fillStyle)) }, drawImage() {}, save() {}, restore() {}, beginPath() {}, moveTo() {},
        lineTo() {}, closePath() {}, fill() {}, stroke() {}, translate() {}, rotate() {}, scale() {}, arc() {}, ellipse() {}, clip() {},
        createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
      }
      value.context = context as unknown as CanvasRenderingContext2D
      contexts.set(this, value)
    }
    return recorder.context
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const view = this.closest('[data-conversation-content]')
    const index = Number(view?.getAttribute('data-x') ?? 0)
    return { width: 760, height: 100, left: index, right: index + 760, top: 500, bottom: 600, x: index, y: 500, toJSON() {} } as DOMRect
  })
  localStorage.clear(); vi.advanceTimersByTime(0)
})
afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks(); vi.useRealTimers()
})

function card(id: string, x = 0) {
  const view = document.createElement('main')
  view.setAttribute('data-conversation-content', '')
  view.setAttribute('data-conversation-session', id)
  view.setAttribute('data-x', String(x))
  const element = document.createElement('div'); element.setAttribute('data-composer-card', '')
  view.append(element); document.body.append(view)
  return element
}
function liveController(options: Partial<DeepyMascotConfig> = {}, observeSize?: PrismObserveSize) {
  const first = card('a'), second = card('b', 400), third = card('c', 800)
  let route = 'a'
  const config: DeepyMascotConfig = { enabled: true, mascot: 'quad-minis', habitat: 'off', motionLevel: 'ultra', osReducedMotion: false, ...options }
  const controller = new DeepyMascotController(document, undefined, undefined, () => route, observeSize)
  controller.configure(config); controller.attach()
  cleanup.push(() => controller.destroy())
  const rig = (controller as unknown as { upstreamRig: UpstreamDualMascotStage }).upstreamRig
  return { controller, rig, config, first, second, third,
    route(id: string) { route = id; controller.syncStageState() },
  }
}
function clawdColors(root: Element) {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-mascot-id="clawd"] canvas')!
  return contexts.get(canvas)?.colors ?? []
}

function queueAt(composer: HTMLElement, offset: number) {
  const seat = document.createElement('div')
  seat.setAttribute('data-composer-seat', '')
  const dock = document.createElement('div')
  dock.setAttribute('data-queue-dock', '')
  dock.append(document.createElement('button'))
  composer.before(seat)
  seat.append(dock, composer)
  Object.defineProperty(dock, 'getBoundingClientRect', {
    value: () => {
      const { left, width, top } = composer.getBoundingClientRect()
      return new DOMRect(left, top - offset, width, offset)
    },
  })
  return { dock, resize: (next: number) => { offset = next } }
}

describe('the original winter layers follow the existing seasonal setting and official date window', () => {
  it('renders the original red hat and scarf for Clawd, invalidates its resting cache on toggle, and keeps feet, actors and Bond untouched', () => {
    const host = document.createElement('div'); document.body.append(host)
    const rig = mountDualMascotStage(host, { mascot: 'quad', reducedMotion: true, winter: false })!
    cleanup.push(() => rig.destroy())
    const originalActors = [...host.querySelectorAll('[data-mascot-id]')]
    const originalCanvases = [...host.querySelectorAll('canvas')]
    const layout = rig.getLayoutSnapshot().actors
    expect(clawdColors(host)).not.toContain('#ff3b4f')
    rig.setState({ winter: true })
    expect(rig.getLayoutSnapshot().winter).toBe(true)
    expect(clawdColors(host)).toContain('#ff3b4f')
    expect(clawdColors(host)).toContain('#e8b64a')
    for (const kind of ['cat', 'dragon', 'whale']) {
      const canvas = host.querySelector<HTMLCanvasElement>(`[data-mascot-id="${kind}"] canvas`)!
      expect(contexts.get(canvas)?.colors).not.toContain('#ff3b4f')
    }
    rig.setState({ winter: false })
    expect(clawdColors(host)).not.toContain('#ff3b4f')
    expect([...host.querySelectorAll('[data-mascot-id]')]).toEqual(originalActors)
    expect([...host.querySelectorAll('canvas')]).toEqual(originalCanvases)
    expect(rig.getLayoutSnapshot().actors).toEqual(layout)
    expect(rig.getBondState()?.codex).toEqual({})
  })

  it.each([
    [new Date(2026, 10, 30, 12), false], [new Date(2026, 11, 1, 0), true],
    [new Date(2026, 11, 31, 23), true], [new Date(2027, 0, 1, 23), true],
    [new Date(2027, 0, 2, 0), false], [new Date(2027, 11, 8, 12), false],
  ])('applies the official calendar at %s', (date, expected) => {
    vi.setSystemTime(date)
    const { controller, rig, first, config } = liveController({ seasonalTouches: true, motionLevel: 'off' })
    expect(rig.getLayoutSnapshot().winter).toBe(expected)
    expect(clawdColors(first).includes('#ff3b4f')).toBe(expected)
    controller.configure({ ...config, seasonalTouches: false })
    expect(rig.getLayoutSnapshot().winter).toBe(false)
    expect(clawdColors(first)).not.toContain('#ff3b4f')
    controller.configure({ ...config, enabled: false })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('updates at official season end without remounting and clears the calendar timer on disable', () => {
    vi.setSystemTime(new Date(2027, 0, 1, 23, 59, 59, 990))
    const { controller, rig, first, config } = liveController({ seasonalTouches: true, motionLevel: 'off' })
    const original = first.querySelector('[data-mascot-id="clawd"]')
    expect(rig.getLayoutSnapshot().winter).toBe(true)
    vi.advanceTimersByTime(31)
    expect(rig.getLayoutSnapshot().winter).toBe(false)
    expect(first.querySelector('[data-mascot-id="clawd"]')).toBe(original)
    controller.configure({ ...config, enabled: false })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('retains the upstream pose rules for eyes, flat poses, raised claws and head props', () => {
    const base = { kind: 'clawd', body: { rows: Array(8).fill('body'), ox: 2, oy: 1 }, bodyKey: 'stand', clawLKey: 'stub', clawRKey: 'stub', reduced: true }
    expect(winter.buildWinterLayers({ ...base, kind: 'cat' })).toBeNull()
    const normal = winter.buildWinterLayers(base)!
    expect(normal.some(layer => layer.oy < base.body.oy)).toBe(true)
    expect(normal.some(layer => layer.oy >= 7)).toBe(true)
    const flat = winter.buildWinterLayers({ ...base, bodyKey: 'flat' })!
    expect(flat.every(layer => layer.oy >= 1 && layer.oy < 7)).toBe(true)
    const siren = winter.buildWinterLayers({ ...base, poseKey: 'siren' })!
    expect(siren.some(layer => layer.oy < 1)).toBe(false)
    const crystalHat = winter.buildWinterLayers({ ...base, crystal: true })!.find(layer => layer.oy < 1)!
    expect(crystalHat.rows).toHaveLength(2)
    expect(winter.buildWinterLayers({ ...base, clawLKey: 'up', clawRKey: 'up' })!.length).toBe(normal.length - 2)
  })
})

describe('private upstream Hop transition ownership', () => {
  it('keeps an occluded detached overlay through navigation scroll and the orphan deadline, then finishes on the new card', () => {
    const { controller, first, second, route } = liveController()
    const stage = first.querySelector<HTMLElement>('[data-mascot-stage]')!
    const canvas = stage.querySelector('canvas')
    try {
      document.documentElement.setAttribute('data-prism-motion-occluded', '1')
      window.dispatchEvent(new Event('dsh:prism:motion-visibility'))
      first.closest('main')!.remove(); route('b')
      document.dispatchEvent(new Event('scroll'))
      window.dispatchEvent(new Event('resize'))
      vi.advanceTimersByTime(2_100)
      expect(stage.parentElement).toBe(document.body)
      expect(stage.getAttribute('data-ag-mascot-hop')).toBe('dive-out')
      document.documentElement.removeAttribute('data-prism-motion-occluded')
      window.dispatchEvent(new Event('dsh:prism:motion-visibility'))
      vi.advanceTimersByTime(400)
      expect(stage.parentElement).toBe(second)
      expect(stage.getAttribute('data-ag-mascot-hop')).toBe('pop-in')
      vi.advanceTimersByTime(1_100)
      expect(stage.hasAttribute('data-ag-mascot-hop')).toBe(false)
      expect(stage.querySelector('canvas')).toBe(canvas)
    } finally {
      document.documentElement.removeAttribute('data-prism-motion-occluded')
      controller.destroy()
    }
  })

  it('plays both phases from cached geometry after the native editor unmounts, retaining the same actors and canvases', () => {
    const { controller, rig, first, second, route } = liveController()
    const stage = first.querySelector<HTMLElement>('[data-mascot-stage]')!
    const actors = [...stage.querySelectorAll('[data-mascot-id]')], canvases = [...stage.querySelectorAll('canvas')]
    stage.style.setProperty('right', '4px', 'important')
    first.closest('main')!.remove()
    route('b')
    expect(stage.parentElement).toBe(document.body)
    expect(stage.style.position).toBe('fixed')
    expect(stage.style.left).toBe('0px')
    expect(stage.getAttribute('data-ag-mascot-hop')).toBe('dive-out')
    vi.advanceTimersByTime(400)
    expect(stage.parentElement).toBe(second)
    expect(stage.getAttribute('data-ag-mascot-hop')).toBe('pop-in')
    expect(stage.style.position).toBe('')
    expect(stage.style.getPropertyValue('right')).toBe('4px')
    expect(stage.style.getPropertyPriority('right')).toBe('important')
    expect(stage.hasAttribute('data-prism-mascot-hop-overlay')).toBe(false)
    vi.advanceTimersByTime(800)
    expect(rig.getHopBridge().getTransitionState().timersCount).toBe(0)
    expect([...stage.querySelectorAll('[data-mascot-id]')]).toEqual(actors)
    expect([...stage.querySelectorAll('canvas')]).toEqual(canvases)
    controller.destroy(); vi.advanceTimersByTime(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps a short navigation gap but expires or invalidates detached viewport geometry', () => {
    const { controller, rig, first, second, third, route } = liveController()
    const stage = first.querySelector<HTMLElement>('[data-mascot-stage]')!
    document.body.replaceChildren()
    controller.syncStageState()
    vi.advanceTimersByTime(100)
    document.body.append(second.closest('main')!)
    route('b')
    expect(stage.getAttribute('data-ag-mascot-hop')).toBe('dive-out')
    vi.advanceTimersByTime(800)
    second.closest('main')!.remove(); controller.syncStageState()
    vi.advanceTimersByTime(1_001)
    document.body.append(third.closest('main')!)
    route('c')
    expect(stage.parentElement).toBe(third)
    expect(stage.hasAttribute('data-ag-mascot-hop')).toBe(false)
    third.closest('main')!.remove(); controller.syncStageState()
    window.dispatchEvent(new Event('resize'))
    document.body.append(second.closest('main')!); route('b')
    expect(stage.parentElement).toBe(second)
    expect(rig.getHopBridge().getTransitionState().active).toBe(false)
  })

  it('gates cross-editor focus, settles the eventual card, and cancels a replaced pending target', () => {
    const { controller, rig, first, second, third } = liveController()
    const stage = first.querySelector<HTMLElement>('[data-mascot-stage]')!
    const actors = [...stage.querySelectorAll('[data-mascot-id]')]
    const secondEditor = document.createElement('textarea')
    const thirdEditor = document.createElement('textarea')
    second.append(secondEditor)
    third.append(thirdEditor)

    // A secondary split-pane body is not a focus-transfer target.
    const body = document.createElement('p')
    second.closest('main')!.append(body)
    body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    vi.advanceTimersByTime(0)
    expect(stage.parentElement).toBe(first)
    expect(rig.getHopBridge().getTransitionState().active).toBe(false)

    // Native replacement during the coalesced task drops the obsolete target.
    secondEditor.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(stage.parentElement).toBe(first)
    second.closest('main')!.remove()
    vi.advanceTimersByTime(0)
    expect(stage.parentElement).toBe(first)
    expect(rig.getHopBridge().getTransitionState().active).toBe(false)

    // Repeated pointer/focus decisions in one task run one hop to the last card.
    thirdEditor.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    thirdEditor.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    expect(stage.parentElement).toBe(first)
    expect(stage.getAttribute('data-ag-mascot-hop')).toBeNull()
    vi.advanceTimersByTime(0)
    expect(stage.parentElement).toBe(first)
    expect(stage.getAttribute('data-ag-mascot-hop')).toBe('dive-out')
    vi.advanceTimersByTime(400)
    expect(stage.parentElement).toBe(third)
    expect(stage.getAttribute('data-ag-mascot-hop')).toBe('pop-in')
    vi.advanceTimersByTime(800)
    expect([...stage.querySelectorAll('[data-mascot-id]')]).toEqual(actors)

    // A denied secondary-pane body click leaves the accepted anchor in place.
    document.body.append(second.closest('main')!)
    body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    controller.syncStageState()
    expect(stage.parentElement).toBe(third)

    controller.destroy()
    vi.advanceTimersByTime(0)
    expect(stage.hasAttribute('data-prism-mascot-hop-overlay')).toBe(false)
  })

  it('refreshes the saved source position on scroll without re-running the full stage sync', () => {
    const { controller, rig, first, second, route } = liveController()
    const stage = first.querySelector<HTMLElement>('[data-mascot-stage]')!
    const sync = vi.spyOn(controller, 'syncStageState')
    first.closest('main')!.setAttribute('data-x', '60')
    document.dispatchEvent(new Event('scroll'))
    expect(sync).not.toHaveBeenCalled()
    first.closest('main')!.remove()
    route('b')
    expect(stage.parentElement).toBe(document.body)
    expect(rig.getHopBridge().getTransitionState().fromRect?.left).toBe(60)
    expect(stage.style.left).toBe('60px')
    controller.destroy(); vi.advanceTimersByTime(0)
    expect(stage.hasAttribute('data-prism-mascot-hop-overlay')).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('redirects an overlay to the latest editor and restores its styles when motion is disabled', () => {
    const { controller, rig, first, third, route, config } = liveController()
    const stage = first.querySelector<HTMLElement>('[data-mascot-stage]')!
    first.closest('main')!.remove(); route('b')
    vi.advanceTimersByTime(100); route('c')
    expect(stage.parentElement).toBe(document.body)
    controller.configure({ ...config, osReducedMotion: true })
    expect(stage.parentElement).toBe(third)
    expect(stage.hasAttribute('data-prism-mascot-hop-overlay')).toBe(false)
    expect(stage.style.position).toBe('')
    vi.advanceTimersByTime(1_500)
    expect(stage.parentElement).toBe(third)
    expect(rig.getHopBridge().getTransitionState().timersCount).toBe(0)
  })

  it('releases an overlay and its timers if the target disappears without another observer delivery', () => {
    const { controller, rig, first, second, route } = liveController()
    const stage = first.querySelector<HTMLElement>('[data-mascot-stage]')!
    first.closest('main')!.remove(); route('b')
    second.closest('main')!.remove()
    vi.advanceTimersByTime(1_100)
    expect(stage.isConnected).toBe(false)
    expect(stage.style.position).toBe('')
    expect(stage.hasAttribute('data-prism-mascot-hop-overlay')).toBe(false)
    expect(rig.getHopBridge().getTransitionState().timersCount).toBe(0)
    controller.destroy(); vi.advanceTimersByTime(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['hidden', 'disabled', 'destroyed'] as const)('cleans a detached-anchor overlay when the owner becomes %s', reason => {
    const { controller, rig, config, first, second, route } = liveController()
    const stage = first.querySelector<HTMLElement>('[data-mascot-stage]')!
    first.closest('main')!.remove(); route('b')
    expect(stage.hasAttribute('data-prism-mascot-hop-overlay')).toBe(true)
    if (reason === 'hidden') { hidden = true; controller.syncStageState() }
    else if (reason === 'disabled') controller.configure({ ...config, enabled: false })
    else controller.destroy()
    expect(stage.hasAttribute('data-prism-mascot-hop-overlay')).toBe(false)
    expect(stage.style.position).toBe('')
    expect(rig.getHopBridge().getTransitionState().timersCount).toBe(0)
    vi.advanceTimersByTime(1_100)
    expect(stage.parentElement).toBe(reason === 'hidden' ? second : null)
    controller.destroy(); vi.advanceTimersByTime(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('uses the real two-phase transition while retaining canvas identities, towers, actor positions and Bond cooldowns through a chat switch', () => {
    const { controller, rig, first, second, route } = liveController()
    const bridge = rig.getHopBridge()
    expect(bridge.runMascotHopTransition).toBeTypeOf('function')
    rig.stackOnto('whale', 'cat'); rig.poke('cat')
    const stage = first.querySelector<HTMLElement>('[data-mascot-stage]')!
    expect(stage.classList.contains('ag-cs-dual-stage')).toBe(true)
    const actors = [...stage.querySelectorAll('[data-mascot-id]')], canvases = [...stage.querySelectorAll('canvas')]
    const towers = rig.getLayoutSnapshot().towers
    route('b')
    expect(stage.getAttribute('data-ag-mascot-hop')).toBe('dive-out')
    expect(stage.parentElement).toBe(first)
    expect(bridge.getTransitionState().timersCount).toBe(1)
    vi.advanceTimersByTime(400)
    expect(stage.parentElement).toBe(second)
    expect(stage.getAttribute('data-ag-mascot-hop')).toBe('pop-in')
    vi.advanceTimersByTime(400)
    expect(bridge.getTransitionState().active).toBe(false)
    expect(stage.hasAttribute('data-ag-mascot-hop')).toBe(false)
    expect([...stage.querySelectorAll('[data-mascot-id]')]).toEqual(actors)
    expect([...stage.querySelectorAll('canvas')]).toEqual(canvases)
    expect(rig.getLayoutSnapshot().towers).toEqual(towers)
    rig.poke('cat')
    expect(controller.getBondState()?.codex.poke?.n).toBe(2)
    expect(controller.getBondState()?.pets.cat.xp).toBe(14)
    controller.destroy()
    vi.advanceTimersByTime(0) // jsdom StorageEvent from Bond's lifecycle flush.
    expect(vi.getTimerCount()).toBe(0)
    expect(document.getElementById(bridge.STYLE_ID)).toBeNull()
  })

  it('cancels stale commits during rapid chat selection and reverses a dive when returning to its original card', () => {
    const { rig, first, third, route } = liveController()
    const stage = first.querySelector<HTMLElement>('[data-mascot-stage]')!, bridge = rig.getHopBridge()
    route('b'); vi.advanceTimersByTime(100); route('c')
    vi.advanceTimersByTime(800)
    expect(stage.parentElement).toBe(third)
    expect(bridge.getTransitionState().timersCount).toBe(0)
    route('a'); vi.advanceTimersByTime(100); route('c')
    expect(stage.parentElement).toBe(third)
    expect(stage.getAttribute('data-ag-mascot-hop')).toBe('pop-in')
    vi.advanceTimersByTime(800)
    expect(stage.parentElement).toBe(third)
    expect(bridge.getTransitionState().active).toBe(false)
  })

  it('commits the latest card immediately when hidden or motion is turned off and keeps the original actors when the card briefly disappears', () => {
    const { controller, rig, first, second, route, config } = liveController()
    const stage = first.querySelector<HTMLElement>('[data-mascot-stage]')!, bridge = rig.getHopBridge()
    const actors = [...stage.querySelectorAll('[data-mascot-id]')]
    route('b'); hidden = true; controller.syncStageState()
    expect(stage.parentElement).toBe(second)
    expect(bridge.getTransitionState().timersCount).toBe(0)
    hidden = false; controller.syncStageState()
    route('a'); controller.configure({ ...config, motionLevel: 'off' })
    expect(stage.parentElement).toBe(first)
    expect(stage.hasAttribute('data-ag-mascot-hop')).toBe(false)
    document.body.replaceChildren()
    const subagent = card('sidebar', 900)
    subagent.closest('[data-conversation-content]')!.setAttribute('data-sidebar-chat', '')
    controller.syncStageState()
    expect(subagent.querySelector('[data-mascot-stage]')).toBeNull()
    expect(stage.isConnected).toBe(false)
    const next = card('c', 700); route('c')
    expect(next.querySelector('[data-mascot-stage]')).toBe(stage)
    expect([...stage.querySelectorAll('[data-mascot-id]')]).toEqual(actors)
    expect(bridge.getTransitionState().timersCount).toBe(0)
  })

  it('keeps independent owners from cancelling a peer or dropping its shared style', () => {
    const a = createHop(), b = createHop()
    cleanup.push(() => { a.dispose(document); b.dispose(document) })
    const from = card('from'), to = card('to', 500)
    const first = document.createElement('div'), second = document.createElement('div')
    from.append(first, second)
    a.runMascotHopTransition({ stageEl: first, fromAnchor: from, toAnchor: to, reducedMotion: false })
    b.runVerticalRoofTransition({ stageEl: second, direction: 'hop-up', reducedMotion: false })
    expect(vi.getTimerCount()).toBe(2)
    a.dispose(document)
    expect(vi.getTimerCount()).toBe(1)
    expect(b.getTransitionState().active).toBe(true)
    expect(document.getElementById(b.STYLE_ID)).not.toBeNull()
    b.dispose(document)
    expect(vi.getTimerCount()).toBe(0)
    expect(document.getElementById(b.STYLE_ID)).toBeNull()
    expect(second.hasAttribute('data-ag-mascot-hop')).toBe(false)
  })

  it('preserves the upstream subtle/reduced-motion timings without reading window takeover globals', () => {
    const api = createHop(); cleanup.push(() => api.dispose(document))
    expect(api.resolveHopMotionProfile({ doc: document, motionLevel: 'subtle', reducedMotion: false })).toMatchObject({ mode: 'subtle', diveMs: 140, popMs: 170 })
    expect(api.resolveHopMotionProfile({ doc: document, motionLevel: 'ultra', reducedMotion: true }).enabled).toBe(false)
    expect(api.resolveHopMotionProfile({ doc: document, motionLevel: 'off', reducedMotion: false }).enabled).toBe(false)
    expect((window as unknown as Record<string, unknown>).__agPrismMascotHop).toBeUndefined()
    expect((window as unknown as Record<string, unknown>).__agPrismMascotWinterDecor).toBeUndefined()
  })
})

describe('the native message queue as a composer roof', () => {
  it('raises and lands the existing stage, tracks real height changes, and releases the shared observer', () => {
    const unsubscribe = vi.fn()
    let resized: (() => void) | undefined
    const observeSize = vi.fn<PrismObserveSize>((target, receive) => {
      resized = () => receive({ target } as ResizeObserverEntry)
      return unsubscribe
    })
    const { controller, rig, first } = liveController({}, observeSize)
    const notify = vi.spyOn(rig, 'notify')
    const stage = first.querySelector<HTMLElement>('[data-mascot-stage]')!
    const canvases = [...stage.querySelectorAll('canvas')]
    const queue = queueAt(first, 44)
    controller.syncStageState()
    expect(observeSize).toHaveBeenCalledWith(queue.dock, expect.any(Function))
    expect(stage.style.getPropertyValue('--ag-cs-mascot-roof-offset')).toBe('44px')
    expect(stage.getAttribute('data-ag-mascot-hop')).toBe('hop-up')
    vi.advanceTimersByTime(1000)
    queue.resize(50); resized?.()
    expect(stage.hasAttribute('data-ag-mascot-hop')).toBe(false)
    expect(stage.style.getPropertyValue('--ag-cs-mascot-roof-offset')).toBe('50px')
    queue.resize(82); resized?.()
    expect(stage.getAttribute('data-ag-mascot-hop')).toBe('hop-up')
    queue.dock.remove()
    controller.syncStageState()
    expect(unsubscribe).toHaveBeenCalledOnce()
    expect(queue.dock.hasAttribute('data-ag-cs-mascot-clearance')).toBe(false)
    expect(stage.style.getPropertyValue('--ag-cs-mascot-roof-offset')).toBe('')
    expect(stage.getAttribute('data-ag-mascot-hop')).toBe('gravity-land')
    vi.advanceTimersByTime(1000)
    expect(notify).toHaveBeenCalledExactlyOnceWith('roof-land', {})
    expect(stage.parentElement).toBe(first)
    expect([...stage.querySelectorAll('canvas')]).toEqual(canvases)
  })

  it('settles supported queues immediately for reduced motion and does not jump on a reused editor during navigation', () => {
    const { controller, first, config } = liveController()
    const stage = first.querySelector<HTMLElement>('[data-mascot-stage]')!
    const queue = queueAt(first, 52)
    controller.syncStageState()
    expect(stage.getAttribute('data-ag-mascot-hop')).toBe('hop-up')
    first.closest('[data-conversation-content]')!.setAttribute('data-conversation-session', 'reused')
    queue.dock.remove()
    controller.syncStageState()
    expect(stage.hasAttribute('data-ag-mascot-hop')).toBe(false)
    expect(stage.style.getPropertyValue('--ag-cs-mascot-roof-offset')).toBe('')
    controller.configure({ ...config, osReducedMotion: true })
    const reducedQueue = queueAt(first, 62)
    controller.syncStageState()
    expect(stage.style.getPropertyValue('--ag-cs-mascot-roof-offset')).toBe('62px')
    expect(stage.hasAttribute('data-ag-mascot-hop')).toBe(false)
    controller.destroy()
    expect(reducedQueue.dock.hasAttribute('data-ag-cs-mascot-clearance')).toBe(false)
    expect(stage.style.getPropertyValue('--ag-cs-mascot-roof-offset')).toBe('')
  })
})

describe('the native selected model as a companion cue', () => {
  it('uses model and effort from the active renderer, waits for selection to settle and preserves the rig across routes', async () => {
    const first = card('model-a')
    const trigger = document.createElement('button')
    trigger.setAttribute('aria-haspopup', 'menu')
    trigger.title = 'DeepSeek V4 · 低'
    const model = document.createElement('span')
    model.setAttribute('data-provider-id', 'synthetic')
    model.setAttribute('data-model-id', 'deepseek-v4')
    trigger.append(model)
    first.append(trigger)
    const controller = new DeepyMascotController(document)
    cleanup.push(() => controller.destroy())
    controller.configure({ enabled: true, mascot: 'quad', habitat: 'off', motionLevel: 'standard', osReducedMotion: false })
    controller.attach()
    const stage = first.querySelector('[data-mascot-stage]')!
    const canvases = [...stage.querySelectorAll('canvas')]
    const rig = (controller as unknown as { upstreamRig: UpstreamDualMascotStage }).upstreamRig
    expect(rig.getLayoutSnapshot().camp).toBe('deepseek')
    const state = vi.spyOn(rig, 'setState')
    const notify = vi.spyOn(rig, 'notify')

    trigger.title = 'DeepSeek V4 · 极高'
    await Promise.resolve()
    expect(state).toHaveBeenLastCalledWith(expect.objectContaining({ camp: 'deepseek', streamTier: 3 }))
    expect(notify.mock.calls).toEqual([['effort-tier', { tier: 'xhigh' }], ['model-shift', undefined]])

    trigger.setAttribute('aria-busy', 'true')
    model.setAttribute('data-model-id', 'claude-sonnet')
    trigger.title = 'Claude Sonnet · Low'
    await Promise.resolve()
    expect(rig.getLayoutSnapshot().camp).toBe('deepseek')
    expect(notify).toHaveBeenCalledTimes(2)

    trigger.setAttribute('aria-busy', 'false')
    await Promise.resolve()
    expect(state).toHaveBeenLastCalledWith(expect.objectContaining({ camp: 'claude', streamTier: 2 }))
    expect(notify).toHaveBeenCalledTimes(3)

    first.closest('[data-conversation-content]')!.setAttribute('data-conversation-session', 'model-b')
    model.setAttribute('data-model-id', 'gpt-5')
    trigger.title = 'GPT-5 · High'
    await Promise.resolve()
    expect(rig.getLayoutSnapshot().camp).toBe('gpt')
    expect(notify).toHaveBeenCalledTimes(3)
    expect(first.querySelector('[data-mascot-stage]')).toBe(stage)
    expect([...stage.querySelectorAll('canvas')]).toEqual(canvases)
  })
})
