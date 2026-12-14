// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
import { afterEach, expect, it, vi } from 'vitest'
import panel from '../src/theme/client/runtime/upstream-mascot-stage-panel.cjs'
import { MOTION_OCCLUDED_ATTRIBUTE, MOTION_VISIBILITY_EVENT } from '../src/theme/shared/window-visibility.ts'

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
  document.documentElement.removeAttribute(MOTION_OCCLUDED_ATTRIBUTE)
  document.documentElement.removeAttribute('data-ag-cs-win-blur')
})

it('restores the confirmed roster and replays a cancelled atlas paint once with reduced motion', () => {
  const frames = new Map<number, FrameRequestCallback>()
  let ticket = 0
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(fn => { frames.set(++ticket, fn); return ticket })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
  const config = { mascot: 'off', motionLevel: 'off' }
  const render = vi.fn(() => true)
  let atlasReady: () => void = () => { throw new Error('Missing atlas callback') }
  const stage = panel.openStage({ doc: document, win: window, state: { config }, engine: {
    createStage: options => { atlasReady = options.onAtlasReady as () => void; return { render } },
  } }, {
    inlineFallbackHost: document.body,
    parseRosterSpec: value => ({ c: value === 'on' ? 1 : 0, k: 0, d: 0, w: 0, minis: false }),
    encodeRosterSpec: value => (value as { c: number }).c ? 'on' : 'off',
    applyMascotConfig: (_, next) => { config.mascot = next },
  })
  try {
    const button = stage.wrap.querySelector<HTMLButtonElement>('[data-testid="prism-tavern-slot-c"]')!
    button.click()
    expect(button.getAttribute('aria-pressed')).toBe('true')
    config.mascot = 'off'
    stage.refresh?.()
    expect(button.getAttribute('aria-pressed')).toBe('false')
    const flush = () => {
      const work = [...frames.values()]
      frames.clear()
      work.forEach(fn => fn(performance.now()))
    }
    flush()
    render.mockClear()
    atlasReady()
    expect(frames.size).toBe(1)
    document.documentElement.setAttribute(MOTION_OCCLUDED_ATTRIBUTE, '1')
    window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
    expect(frames.size).toBe(0)
    expect(render).not.toHaveBeenCalled()
    document.documentElement.removeAttribute(MOTION_OCCLUDED_ATTRIBUTE)
    window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
    flush()
    expect(render).toHaveBeenCalledOnce()
    expect(frames.size).toBe(0)
  } finally { stage.dispose() }
})

it('keeps the tavern cheer alive across overlapping hidden and coverage pauses without requiring focus', () => {
  let now = 500, ticket = 0, hidden = false
  const callbacks = new Map<number, FrameRequestCallback>()
  vi.spyOn(window.performance, 'now').mockImplementation(() => now)
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(fn => { callbacks.set(++ticket, fn); return ticket })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { callbacks.delete(id) })
  function step(ms: number) {
    now += ms
    const pending = [...callbacks.values()]
    callbacks.clear()
    for (const fn of pending) fn(now)
  }
  const config = { mascot: 'off', ignoreReducedMotion: true }
  const frames: { time: number; cheering: boolean; cheerProg: number }[] = []
  const dispose = vi.fn()
  const stage = panel.openStage({ doc: document, win: window, state: { config }, engine: {
    createStage: () => ({ dispose, render(time: number, frame: {slotInfos: {cheering: boolean; cheerProg: number}[]}) {
      const { cheering, cheerProg } = frame.slotInfos[0]!
      frames.push({ time, cheering, cheerProg })
      return true
    } }),
  } }, {
    inlineFallbackHost: document.body,
    parseRosterSpec: value => ({ c: value === 'on' ? 1 : 0, k: 0, d: 0, w: 0, minis: false }),
    encodeRosterSpec: value => (value as { c: number }).c ? 'on' : 'off',
    applyMascotConfig: (_, next) => { config.mascot = next },
  })
  try {
    stage.wrap.querySelector<HTMLButtonElement>('[data-testid="prism-tavern-slot-c"]')!.click()
    window.dispatchEvent(new Event('blur'))
    document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
    step(200)
    expect(frames.at(-1)).toMatchObject({ time: 700, cheering: true })
    document.documentElement.setAttribute(MOTION_OCCLUDED_ATTRIBUTE, '1')
    window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
    expect(callbacks.size).toBe(0)
    step(2000)
    hidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    document.documentElement.removeAttribute(MOTION_OCCLUDED_ATTRIBUTE)
    window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
    step(3000)
    expect(frames.at(-1)?.time).toBe(700)
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    step(100)
    expect(frames.at(-1)).toMatchObject({ time: 800, cheering: true })
    expect(frames.at(-1)?.cheerProg).toBeCloseTo(300 / 1150)
    step(900)
    expect(frames.at(-1)?.cheering).toBe(false)
  } finally { stage.dispose() }
  window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
  expect(callbacks.size).toBe(0)
  expect(dispose).toHaveBeenCalledOnce()
})
