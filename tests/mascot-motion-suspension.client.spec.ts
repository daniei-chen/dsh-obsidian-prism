// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import createHop from '../src/theme/client/runtime/upstream-mascot-hop-transition.cjs'
import { createMascotCastingStage, mountDualMascotStage } from '../src/theme/client/runtime/upstream-dual-mascot-rig.js'
import { MOTION_OCCLUDED_ATTRIBUTE as occluded, MOTION_VISIBILITY_EVENT } from '../src/theme/shared/window-visibility.ts'

const cleanups: Array<() => void> = []
let hidden = false, draws = 0
beforeEach(() => {
  vi.useFakeTimers()
  hidden = false; draws = 0
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return new DOMRect(Number(this.dataset.x || 0), 500, 760, 100)
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
    fillStyle: '', setTransform() {}, clearRect() {}, fillRect() { draws++ }, drawImage() { draws++ },
    save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {},
    translate() {}, rotate() {}, scale() {}, arc() {}, ellipse() {}, clip() {},
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
  }) as unknown as CanvasRenderingContext2D)
  localStorage.clear(); vi.advanceTimersByTime(0)
})
afterEach(() => {
  for (const dispose of cleanups.splice(0).reverse()) dispose()
  document.body.replaceChildren()
  for (const attr of [occluded, 'data-ag-cs-win-blur']) document.documentElement.removeAttribute(attr)
  vi.restoreAllMocks(); vi.useRealTimers()
})
function cover(on: boolean, event = true) {
  if (on) document.documentElement.setAttribute(occluded, '1')
  else document.documentElement.removeAttribute(occluded)
  if (event) window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
}
function hide(on: boolean) { hidden = on; document.dispatchEvent(new Event('visibilitychange')) }
function blur() {
  document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
  window.dispatchEvent(new Event('blur'))
  window.dispatchEvent(new Event('pointerleave'))
}
function hop() {
  const api = createHop(); cleanups.push(() => api.dispose(document))
  const from = document.createElement('div'), to = document.createElement('div'), stage = document.createElement('div')
  stage.className = 'ag-cs-dual-stage'; to.dataset.x = '400'
  stage.innerHTML = '<div class="ag-v2-mascot-actor"><canvas class="ag-v2-mascot-canvas"></canvas></div>'
  from.append(stage); document.body.append(from, to)
  const commit = vi.fn(() => { to.append(stage) }), complete = vi.fn()
  const start = () => api.runMascotHopTransition({ stageEl: stage, fromAnchor: from, toAnchor: to, reducedMotion: false,
    onCommitAnchor: commit, onComplete: complete })
  return { api, stage, from, to, commit, complete, start }
}
function rig(pauseOnBlur?: boolean) {
  const host = document.createElement('div'); host.className = 'ag-cs-dual-stage'; document.body.append(host)
  const api = mountDualMascotStage(host, { mascot: 'quad-minis', reducedMotion: false, pauseOnBlur })!
  const live = api as typeof api & { triggerDemo(kind: string): void }
  cleanups.push(() => live.destroy())
  return { host, api: live }
}

describe('hop visible phase time', () => {
  it('keeps ordinary blur moving, then freezes both dive and pop with their remaining time', () => {
    const h = hop(), profile = h.api.resolveHopMotionProfile({ doc: document, reducedMotion: false })
    h.start(); blur(); vi.advanceTimersByTime(80)
    cover(true); vi.advanceTimersByTime(10_000)
    expect(h.commit).not.toHaveBeenCalled(); expect(h.stage.parentElement).toBe(h.from)
    expect(h.api.getTransitionState().phase).toBe('dive-flip-out')
    expect(h.stage.style.getPropertyValue('--ag-prism-hop-play')).toBe('paused')
    cover(false); vi.advanceTimersByTime(profile.diveMs - 81)
    expect(h.commit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1); expect(h.commit).toHaveBeenCalledOnce()
    expect(h.stage.parentElement).toBe(h.to)
    vi.advanceTimersByTime(60); cover(true); vi.advanceTimersByTime(5_000)
    expect(h.complete).not.toHaveBeenCalled(); expect(h.api.getTransitionState().phase).toBe('hop-pop-in')
    cover(false); vi.advanceTimersByTime(profile.popMs - 61)
    expect(h.complete).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1); expect(h.complete).toHaveBeenCalledOnce()
    expect(h.api.getTransitionState().active).toBe(false)
    expect(h.stage.style.getPropertyValue('--ag-prism-hop-play')).toBe('')
  })

  it.each(['covered', 'hidden'] as const)('creates a paused hop when initially %s and handles overlapping pause reasons', reason => {
    if (reason === 'covered') cover(true); else hide(true)
    const h = hop(), result = h.start()
    expect(h.stage.style.getPropertyValue('--ag-prism-hop-play')).toBe('paused')
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(5_000); expect(h.commit).not.toHaveBeenCalled()
    cover(true); hide(true); cover(false)
    vi.advanceTimersByTime(5_000); expect(h.commit).not.toHaveBeenCalled()
    hide(false); vi.advanceTimersByTime(result.diveMs! - 1)
    expect(h.commit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1); expect(h.commit).toHaveBeenCalledOnce()
  })

  it.each(['hop-up', 'gravity-land'] as const)('preserves remaining %s time through repeated suspensions', direction => {
    const h = hop()
    const result = h.api.runVerticalRoofTransition({ stageEl: h.stage, direction, reducedMotion: false, onComplete: h.complete })
    vi.advanceTimersByTime(70); hide(true); vi.advanceTimersByTime(2_000); cover(true); hide(false)
    vi.advanceTimersByTime(2_000); expect(h.complete).not.toHaveBeenCalled()
    cover(false); vi.advanceTimersByTime(30); cover(true); vi.advanceTimersByTime(2_000)
    cover(false); vi.advanceTimersByTime(result.durationMs! - 101)
    expect(h.complete).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1); expect(h.complete).toHaveBeenCalledOnce()
  })

  it('observes attribute-only changes and removes only its own listeners, timers and styles', async () => {
    const first = hop(), peer = hop()
    first.start(); peer.start(); vi.advanceTimersByTime(50)
    cover(true, false); await Promise.resolve()
    vi.advanceTimersByTime(1_000)
    expect(first.commit).not.toHaveBeenCalled(); expect(peer.commit).not.toHaveBeenCalled()
    const remove = vi.spyOn(window, 'removeEventListener')
    first.api.dispose(document)
    expect(remove).toHaveBeenCalledWith(MOTION_VISIBILITY_EVENT, expect.any(Function))
    expect(first.stage.style.getPropertyValue('--ag-prism-hop-play')).toBe('')
    expect(document.getElementById(peer.api.STYLE_ID)).not.toBeNull()
    cover(false, false); await Promise.resolve(); vi.advanceTimersByTime(1_000)
    expect(first.commit).not.toHaveBeenCalled(); expect(peer.commit).toHaveBeenCalledOnce()
    expect(peer.complete).toHaveBeenCalledOnce()
    first.start(); cover(true); first.api.cancelActiveTransition(); cover(false); vi.advanceTimersByTime(1_000)
    expect(first.commit).not.toHaveBeenCalled()
    first.api.dispose(document); peer.api.dispose(document)
    expect(vi.getTimerCount()).toBe(0); expect(document.getElementById(peer.api.STYLE_ID)).toBeNull()
  })

  it('replaces a suspended hop without committing the stale anchor', () => {
    const h = hop()
    const to2 = document.createElement('div')
    to2.dataset.x = '900'
    document.body.append(to2)
    const commit2 = vi.fn(() => { to2.append(h.stage) }), complete2 = vi.fn()

    h.start()
    vi.advanceTimersByTime(60)
    cover(true)
    const second = h.api.runMascotHopTransition({
      stageEl: h.stage, fromAnchor: h.from, toAnchor: to2, reducedMotion: false,
      onCommitAnchor: commit2, onComplete: complete2,
    })
    vi.advanceTimersByTime(5_000)
    expect(h.commit).not.toHaveBeenCalled()
    expect(commit2).not.toHaveBeenCalled()
    expect(h.api.getTransitionState().phase).toBe('dive-flip-out')

    cover(false)
    vi.advanceTimersByTime(second.diveMs! - 1)
    expect(commit2).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(h.commit).not.toHaveBeenCalled()
    expect(commit2).toHaveBeenCalledOnce()
    expect(h.stage.parentElement).toBe(to2)
    vi.advanceTimersByTime(second.popMs!)
    expect(complete2).toHaveBeenCalledOnce()
    expect(h.complete).not.toHaveBeenCalled()
  })

  it('cancels a suspended hop and its callbacks when disposed', () => {
    const h = hop()
    h.start()
    cover(true)
    h.api.dispose(document)
    cover(false)
    vi.advanceTimersByTime(10_000)
    expect(h.commit).not.toHaveBeenCalled()
    expect(h.complete).not.toHaveBeenCalled()
    expect(h.api.getTransitionState().active).toBe(false)
    expect(h.api.getTransitionState().timersCount).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('rig heartbeat, physics and draw suspension', () => {
  it('keeps the default heartbeat on blur and resumes the unfinished tick only after both reasons clear', () => {
    const { api } = rig()
    const tick = () => (api.getLayoutSnapshot().actors![0] as { tick?: number }).tick
    blur(); vi.advanceTimersByTime(175)
    expect(tick()).toBe(1)
    cover(true); hide(true); cover(false); vi.advanceTimersByTime(10_000)
    expect(vi.getTimerCount()).toBe(0)
    expect(tick()).toBe(1)
    hide(false); vi.advanceTimersByTime(24)
    expect(tick()).toBe(1)
    vi.advanceTimersByTime(1)
    expect(tick()).toBe(2)
    vi.advanceTimersByTime(100)
    expect(tick()).toBe(3)
  })

  it('does not advance a heartbeat before the visibility event catches up with a hidden page', () => {
    const { api } = rig()
    const tick = () => (api.getLayoutSnapshot().actors![0] as { tick?: number }).tick
    const initial = tick()
    hidden = true
    vi.advanceTimersByTime(100)
    expect(tick()).toBe(initial)
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(100)
    // A visibility resume can schedule the next heartbeat and then run its
    // immediate catch-up within the same 100 ms test window.
    expect(tick()).toBeGreaterThan(initial!)
    expect(tick()).toBeLessThanOrEqual(initial! + 2)
  })

  it('does not turn an occlusion notification into user activity during a nap', async () => {
    const { api } = rig()
    vi.advanceTimersByTime(100)
    api.triggerDemo('doze')
    const before = api.getLayoutSnapshot()
    expect(before.dozing).toBe(true)
    cover(true); vi.advanceTimersByTime(20_000); cover(false); await Promise.resolve()
    const after = api.getLayoutSnapshot()
    expect(after.dozing).toBe(true)
    expect(after.actors).toEqual(before.actors)
    expect(after.perf.timerIntervalMs).toBe(before.perf.timerIntervalMs)
  })

  it('continues blur/leave animation, freezes an active toss at coverage, then resumes the same canvases and trajectory', () => {
    const { api, host } = rig(false), canvases = [...host.querySelectorAll('canvas')]
    api.triggerDemo('toss'); vi.advanceTimersByTime(32)
    const before = api.getLayoutSnapshot()
    blur(); vi.advanceTimersByTime(80)
    expect(api.getLayoutSnapshot().actors).not.toEqual(before.actors)
    cover(true)
    const frozen = api.getLayoutSnapshot(), frozenDraws = draws
    expect(frozen.perf.timerIntervalMs).toBe(0)
    vi.advanceTimersByTime(5_000)
    expect(api.getLayoutSnapshot().actors).toEqual(frozen.actors)
    api.refresh(); api.setState({ winter: true })
    expect(api.getLayoutSnapshot().perf.domTransformWrites).toBe(frozen.perf.domTransformWrites)
    expect(draws).toBe(frozenDraws)
    expect(api.getLayoutSnapshot().perf.vramReclaimed).toBe(false)
    cover(false); vi.advanceTimersByTime(16)
    expect(api.getLayoutSnapshot().actors).not.toEqual(frozen.actors)
    expect([...host.querySelectorAll('canvas')]).toEqual(canvases)
    expect(draws).toBeGreaterThan(frozenDraws)
    api.destroy(); vi.advanceTimersByTime(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('freezes hidden physics without settling it, reclaims its backing store, and restores on visibility', () => {
    const { api, host } = rig()
    api.triggerDemo('toss'); vi.advanceTimersByTime(32); hide(true)
    const frozen = api.getLayoutSnapshot(), frozenDraws = draws
    expect(frozen.perf.vramReclaimed).toBe(true)
    vi.advanceTimersByTime(5_000)
    expect(api.getLayoutSnapshot().actors).toEqual(frozen.actors); expect(draws).toBe(frozenDraws)
    hide(false); vi.advanceTimersByTime(16)
    expect(api.getLayoutSnapshot().perf.vramReclaimed).toBe(false)
    expect(api.getLayoutSnapshot().actors).not.toEqual(frozen.actors)
    expect([...host.querySelectorAll('canvas')].some(cv => cv.width > 0)).toBe(true)
  })

  it('does not age a clip while covered, even when a peer mounts or is disposed during the pause', async () => {
    const { api } = rig()
    api.triggerDemo('cheer'); vi.advanceTimersByTime(100)
    cover(true, false); await Promise.resolve()
    const frozen = api.getLayoutSnapshot()
    const peer = rig(); vi.advanceTimersByTime(5_000); peer.api.destroy()
    expect(api.getLayoutSnapshot().actors).toEqual(frozen.actors)
    cover(false, false); await Promise.resolve(); vi.advanceTimersByTime(100)
    expect(api.getLayoutSnapshot().actors?.[0].pose).toBe(frozen.actors?.[0].pose)
    vi.advanceTimersByTime(3_800)
    expect(api.getLayoutSnapshot().actors?.[0].pose).not.toBe(frozen.actors?.[0].pose)
  })
})

it('holds the casting stage loop, manual draws and cheer time until visible, with no restart after close', async () => {
  const host = document.createElement('div'); document.body.append(host)
  let mascot = 'off'
  const stage = createMascotCastingStage({
    doc: document, sec: host, foldBody: host, getMainBlocks: () => [], getLang: () => 'en',
    uiText: () => ({}), getCurMascot: () => mascot, setMascotValue: value => { mascot = value },
    isLightThemeNow: () => true, isReducedMotion: () => false, syncRoot() {}, BTN: '',
  })
  cleanups.push(() => stage.dispose())
  const cheering = () => (stage as typeof stage & { getSlotStates(): { cheering: boolean }[] }).getSlotStates()[0].cheering
  cover(true); stage.open(); stage.renderNow()
  expect(stage.getFrameCount()).toBe(0)
  expect(stage.getActiveRafId()).toBe(0)
  cover(false); stage.clickSlot(0); blur(); vi.advanceTimersByTime(200)
  expect(cheering()).toBe(true)
  const frames = stage.getFrameCount()
  expect(frames).toBeGreaterThan(2)
  cover(true, false); await Promise.resolve()
  expect(stage.getActiveRafId()).toBe(0)
  stage.refresh(); stage.renderNow(); hide(true); cover(false); vi.advanceTimersByTime(5_000)
  expect(stage.getFrameCount()).toBe(frames)
  expect(cheering()).toBe(true)
  hide(false); vi.advanceTimersByTime(949)
  expect(stage.getFrameCount()).toBeGreaterThan(frames)
  expect(cheering()).toBe(true)
  vi.advanceTimersByTime(1); expect(cheering()).toBe(false)
  cover(true); stage.close(); cover(false)
  expect(stage.getActiveRafId()).toBe(0)
})
