// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import snowShed from '../src/theme/client/runtime/upstream-snow-shed.cjs'

const frames = new Map<number, FrameRequestCallback>()
let sequence = 0
let suspended = false
const owners: ReturnType<typeof snowShed.createSnowShed>[] = []

function surface() {
  return {
    clearRect: vi.fn(), setTransform: vi.fn(), drawImage: vi.fn(), fillRect: vi.fn(), arc: vi.fn(),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    getImageData: vi.fn((_x: number, y: number, width: number, height: number) => ({
      data: pixels(width, height, y),
    })),
  }
}

let segments: readonly (readonly [number, number, number])[] = []
function pixels(width: number, height: number, y0: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (segments.some(([from, to, thickness]) => x / width >= from && x / width <= to
        && y0 + y >= 79 && y0 + y < 79 + Math.ceil(21 * thickness))) {
        data.set([240, 245, 255, 255], (y * width + x) * 4)
      }
    }
  }
  return data
}

beforeEach(() => {
  vi.useFakeTimers()
  sequence = 0; frames.clear(); segments = []; suspended = false
  document.body.innerHTML = '<div id="shell"><div id="overlay"><canvas width="640" height="124"></canvas></div></div>'
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { frames.set(++sequence, callback); return sequence })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => surface() as never)
})

afterEach(() => {
  owners.splice(0).forEach(owner => owner.destroy())
  vi.restoreAllMocks(); vi.useRealTimers(); document.body.replaceChildren()
})

const overlay = () => document.getElementById('overlay')!
const shell = () => document.getElementById('shell')!
function mount() {
  const owner = snowShed.createSnowShed({ doc: document, win: window, isSuspended: () => suspended, isLight: () => true })
  owners.push(owner)
  return owner
}

describe('beta.10 coverage-based native snow shedding', () => {
  it('matches the pinned upstream pixel sampler for empty, thin, thick and distant-caret snow', () => {
    const file = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit', 'src/runtime/holiday-snow-enhancer.js')
    if (!existsSync(file)) {
      if (process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1') throw new Error('Pinned snow source fixture required')
      return
    }
    const exports = { exports: {} as typeof snowShed }
    runInNewContext(readFileSync(file, 'utf8'), { module: exports })
    for (const snow of [[], [[.42, .58, .28]], [[.02, .98, 1]]] as const) {
      segments = snow
      for (const caret of [undefined, .1, .5, .94]) {
        const expected = exports.exports.measureSnowCoverage(overlay(), caret)
        const actual = snowShed.measureSnowCoverage(overlay(), caret)
        expect(JSON.parse(JSON.stringify(actual))).toEqual(JSON.parse(JSON.stringify(expected)))
      }
    }
  })

  it('leaves no shed DOM and schedules no frames on empty snow, a missing canvas or denied pixel reads', () => {
    const owner = mount()
    expect(owner.trigger(overlay(), shell(), 640, { mode: 'type', caretRatio: .5 })).toBe(false)
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(() => ({ getImageData: () => { throw new Error('tainted') } }) as never)
    expect(owner.trigger(overlay(), shell(), 640)).toBe(false)
    overlay().replaceChildren()
    expect(owner.trigger(overlay(), shell(), 640)).toBe(false)
    expect(document.querySelector('.ag-cs-snow-shed-cv')).toBeNull()
    expect(frames.size).toBe(0)
  })

  it('scales particle counts to coverage, honors caret locality and caps a rapid burst at 128 particles', () => {
    const owner = mount()
    segments = [[.42, .58, .28]]
    const near = snowShed.measureSnowCoverage(overlay(), .5)
    const far = snowShed.measureSnowCoverage(overlay(), .1)
    expect(near.effectiveLoad).toBeGreaterThan(far.effectiveLoad)
    expect(owner.trigger(overlay(), shell(), 640, { mode: 'type', caretRatio: .5 })).toBe(true)
    const thin = owner.getStatus().particleCount
    expect(thin).toBeGreaterThanOrEqual(5)
    expect(thin).toBeLessThanOrEqual(12)
    expect(owner.trigger(overlay(), shell(), 640, { mode: 'type', caretRatio: .5 })).toBe(false)
    owner.clear()
    segments = [[.02, .98, 1]]
    vi.advanceTimersByTime(85)
    expect(owner.trigger(overlay(), shell(), 640, { mode: 'type', caretRatio: .5 })).toBe(true)
    expect(owner.getStatus().particleCount).toBeGreaterThanOrEqual(thin * 2)
    for (let index = 0; index < 6; index += 1) {
      vi.advanceTimersByTime(260)
      owner.trigger(overlay(), shell(), 640)
    }
    expect(owner.getStatus().particleCount).toBe(128)
    expect(document.querySelectorAll('.ag-cs-snow-shed-cv')).toHaveLength(1)
    expect(frames.size).toBe(1)
  })

  it('keeps geometry bounded on resize and clears transient resources on suspension or destroy', () => {
    const owner = mount()
    segments = [[.02, .98, 1]]
    owner.trigger(overlay(), shell(), 640)
    const canvas = document.querySelector<HTMLCanvasElement>('.ag-cs-snow-shed-cv')!
    owner.resize(320)
    expect(document.querySelector('.ag-cs-snow-shed-cv')).toBe(canvas)
    expect(canvas.width).toBe(320 * Math.min(2, Math.max(1, window.devicePixelRatio)))
    suspended = true
    const [id, frame] = [...frames][0]!
    frames.delete(id); frame(16)
    expect(document.querySelector('.ag-cs-snow-shed-cv')).toBeNull()
    expect(owner.getStatus().particleCount).toBe(0)
    expect(frames.size).toBe(0)
    owner.destroy()
    suspended = false
    expect(owner.trigger(overlay(), shell(), 640)).toBe(false)
    expect(frames.size).toBe(0)
  })
})
