// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DeepyMascotController, type DeepyMascotConfig } from '../src/theme/client/runtime/deepy-mascot.ts'
import { mountDualMascotStage, type UpstreamDualMascotStage } from '../src/theme/client/runtime/upstream-dual-mascot-rig.js'
import winter from '../src/theme/client/runtime/upstream-mascot-winter-decor.cjs'
import createHop from '../src/theme/client/runtime/upstream-mascot-hop-transition.cjs'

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
function liveController(options: Partial<DeepyMascotConfig> = {}) {
  const first = card('a'), second = card('b', 400), third = card('c', 800)
  let route = 'a'
  const config: DeepyMascotConfig = { enabled: true, mascot: 'quad-minis', habitat: 'off', motionLevel: 'ultra', osReducedMotion: false, ...options }
  const controller = new DeepyMascotController(document, undefined, undefined, () => route)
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
  it('uses the real two-phase transition while retaining canvas identities, towers, actor positions and Bond cooldowns through a chat switch', () => {
    const { controller, rig, first, second, route } = liveController()
    const bridge = rig.getHopBridge()
    expect(bridge.runMascotHopTransition).toBeTypeOf('function')
    rig.stackOnto('whale', 'cat'); rig.poke('cat')
    const stage = first.querySelector<HTMLElement>('[data-mascot-stage]')!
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
    document.body.replaceChildren(); controller.syncStageState()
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
