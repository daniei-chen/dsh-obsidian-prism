// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// Retained Obsidian Prism renderer; Harness scheduling regressions, 2026-12-12.
import { afterEach, describe, expect, it, vi } from 'vitest'
import rendererModule from '../src/theme/client/runtime/periodic-upstream/keyboard-3d-gl.cjs'

const dispose: (() => void)[] = []
afterEach(() => { dispose.splice(0).forEach(fn => fn()); vi.restoreAllMocks(); document.body.replaceChildren() })

function renderer(deferInputRendering = true, reducedMotion = false, elapsedAnimationTime = true) {
  const frames = new Map<number, FrameRequestCallback>()
  let id = 0
  const gradient = { addColorStop() {} }
  const context = new Proxy({ measureText: () => ({ width: 20 }), createLinearGradient: () => gradient,
    createRadialGradient: () => gradient, getImageData: () => ({ data: new Uint8ClampedArray(4) }) } as Record<string, unknown>, {
    get(target, key: string) { return target[key] ?? (() => {}) },
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => kind === '2d' ? context : null) as never)
  const canvas = document.createElement('canvas'); document.body.append(canvas)
  const root = { document, devicePixelRatio: 1, performance, Date,
    requestAnimationFrame(callback: FrameRequestCallback) { const key = ++id; frames.set(key, callback); return key },
    cancelAnimationFrame(key: number) { frames.delete(key) },
    matchMedia: () => ({ matches: false }),
  }
  const result = rendererModule.createKeyboard3DRenderer({ canvas, doc: document, root, deferInputRendering, reducedMotion, elapsedAnimationTime,
    slots: [{ z: 6, row: 2, col: 4, symbol: 'C' }], enableAuxPad: false })
  dispose.push(() => result.dispose())
  const flush = (now = 16) => { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback(now)) }
  return { result, frames, flush }
}

describe('native periodic renderer input scheduling', () => {
  it('settles short effects in elapsed time when rendering only two frames per second', () => {
    const { result, frames, flush } = renderer()
    result.triggerIntroWake()
    result.triggerWaveRipple(6, 1)
    result.triggerEnergyPulse(0.8)
    flush(1000)
    for (let now = 1500; now <= 6000 && frames.size; now += 500) flush(now)
    expect(result.isIdle()).toBe(true)
    expect(frames.size).toBe(0)
    expect(result.getPerfStats().frameDraws).toBeLessThan(13)
  })

  it('excludes paused wall time from an effect that resumes on the next frame', () => {
    const { result, frames, flush } = renderer()
    result.triggerIntroWake()
    flush(1000)
    result.setPaused(true)
    flush(100000)
    result.setPaused(false)
    flush(100500)
    expect(result.isIdle()).toBe(false)
    expect(frames.size).toBe(1)
    for (let now = 101000; now <= 106000 && frames.size; now += 500) flush(now)
    expect(result.isIdle()).toBe(true)
  })

  it('retains upstream frame-clamped timing without the elapsed-time opt-in', () => {
    const { result, flush } = renderer(true, false, false)
    result.triggerIntroWake()
    for (let now = 1000; now <= 6000; now += 500) flush(now)
    expect(result.isIdle()).toBe(false)
  })

  it('skips obsolete effects after a long active stall without scheduling catch-up draws', () => {
    const { result, frames, flush } = renderer()
    result.triggerIntroWake()
    result.triggerWaveRipple(6, 1)
    flush(1000)
    const before = result.getPerfStats().frameDraws
    flush(3601000)
    expect(result.getPerfStats().frameDraws).toBe(before + 1)
    // The bounded spring tail may need a few more frames; it must never
    // replay an hour's obsolete intro/ripple frames or produce NaN geometry.
    for (let now = 3601500; now <= 3606000 && frames.size; now += 500) flush(now)
    expect(result.isIdle()).toBe(true)
    expect(frames.size).toBe(0)
    expect(result.getChassisOrbit()).toMatchObject({ pitch: expect.any(Number), yaw: expect.any(Number) })
    expect(Number.isFinite(result.getChassisOrbit().pitch)).toBe(true)
  })

  it('coalesces selection, hardware and pulse updates into one next-frame draw', () => {
    const { result, frames, flush } = renderer()
    const before = result.getPerfStats().frameDraws
    result.setState({ selectedZ: 6 })
    result.setHardwareState({ muted: true })
    result.triggerWaveRipple(6, 1)
    result.triggerEnergyPulse(0.82)
    expect(result.getPerfStats().frameDraws).toBe(before)
    expect(frames.size).toBe(1)
    flush()
    expect(result.getPerfStats().frameDraws).toBe(before + 1)
  })

  it('cancels a queued draw while paused and renders the latest state on resume', () => {
    const { result, frames, flush } = renderer()
    const before = result.getPerfStats().frameDraws
    result.setState({ selectedZ: 6 })
    result.setPaused(true)
    result.triggerEnergyPulse(0.5)
    expect(frames.size).toBe(0)
    flush()
    expect(result.getPerfStats().frameDraws).toBe(before)
    result.setPaused(false)
    expect(frames.size).toBe(1)
    flush()
    expect(result.getPerfStats().frameDraws).toBe(before + 1)
  })

  it('retires a pending input frame on disposal', () => {
    const { result, frames, flush } = renderer()
    const before = result.getPerfStats().frameDraws
    result.setState({ selectedZ: 6 })
    result.dispose()
    expect(frames.size).toBe(0)
    flush()
    result.triggerEnergyPulse(0.5)
    expect(result.getPerfStats().frameDraws).toBe(before)
    expect(frames.size).toBe(0)
  })

  it('preserves immediate static updates with reduced motion', () => {
    const { result, frames } = renderer(true, true)
    const before = result.getPerfStats().frameDraws
    result.setState({ selectedZ: 6 })
    expect(result.getPerfStats().frameDraws).toBe(before + 1)
    expect(frames.size).toBe(0)
  })

  it('keeps upstream synchronous input rendering when the native opt-in is absent', () => {
    const { result } = renderer(false)
    const before = result.getPerfStats().frameDraws
    result.setState({ selectedZ: 6 })
    result.setHardwareState({ muted: true })
    expect(result.getPerfStats().frameDraws).toBe(before + 2)
  })
})
