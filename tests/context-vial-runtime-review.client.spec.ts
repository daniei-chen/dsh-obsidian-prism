// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi / Obsidian Prism behavior; native regressions added 2026-12-12.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import vial from '../src/theme/client/runtime/upstream-context-vial.cjs'
import { mountContextBottle, type ContextBottleState } from '../src/theme/client/runtime/context-bottle.ts'

const PIN = '6a8919dd41ee5db907692d79cbf7094f18787456'
const SHA = '6d6fe8ad350a207986fee5d675fedc8474b07c993bbe1b467ea5bc05618b71c4'
const fixture = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const fixturePresent = existsSync(resolve(fixture, 'vial-core.js'))
const requireFixture = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const cleanups: (() => void)[] = []

function context2d() {
  const ctx: Record<string, any> = {}
  for (const name of ['save', 'restore', 'setTransform', 'clearRect', 'beginPath', 'moveTo', 'lineTo', 'arcTo', 'bezierCurveTo', 'quadraticCurveTo', 'closePath', 'fill', 'stroke', 'translate', 'rotate', 'ellipse', 'fillRect', 'strokeRect', 'fillText', 'drawImage', 'clip']) ctx[name] = vi.fn()
  ctx.createLinearGradient = vi.fn(() => ({ addColorStop: vi.fn() }))
  return ctx
}
function glContext() {
  const gl: Record<string, any> = {}
  for (const name of ['VERTEX_SHADER', 'FRAGMENT_SHADER', 'COMPILE_STATUS', 'LINK_STATUS', 'ARRAY_BUFFER', 'STATIC_DRAW', 'FLOAT', 'COLOR_BUFFER_BIT', 'TRIANGLE_STRIP', 'TEXTURE_2D', 'TEXTURE0', 'RGBA', 'UNSIGNED_BYTE']) gl[name] = name
  for (const name of ['shaderSource', 'compileShader', 'deleteShader', 'attachShader', 'linkProgram', 'deleteProgram', 'bindBuffer', 'bufferData', 'deleteBuffer', 'activeTexture', 'bindTexture', 'texParameteri', 'pixelStorei', 'texImage2D', 'texSubImage2D', 'deleteTexture', 'enableVertexAttribArray', 'vertexAttribPointer', 'viewport', 'clearColor', 'clear', 'useProgram', 'uniform1i', 'uniform1f', 'uniform2f', 'uniform3f', 'uniform3fv', 'uniform2fv', 'uniform4fv', 'drawArrays']) gl[name] = vi.fn()
  for (const name of ['createShader', 'createProgram', 'createBuffer', 'createTexture']) gl[name] = vi.fn(() => ({}))
  gl.getShaderParameter = vi.fn(() => true); gl.getProgramParameter = vi.fn(() => true)
  gl.getShaderInfoLog = () => 'compile failure'; gl.getProgramInfoLog = () => 'link failure'
  gl.getAttribLocation = () => 0; gl.getUniformLocation = (_p: unknown, name: string) => name
  gl.isContextLost = () => false; gl.getExtension = vi.fn(() => ({ loseContext: vi.fn() }))
  return gl
}
let contexts: Map<HTMLCanvasElement, ReturnType<typeof context2d>>
let glCanvas: HTMLCanvasElement | undefined
let gl: ReturnType<typeof glContext> | undefined
let observed: Set<Element>
let resizeCallback: () => void
let disconnected: ReturnType<typeof vi.fn>
let media: EventTarget & { matches: boolean }
beforeEach(() => {
  contexts = new Map(); glCanvas = undefined; gl = undefined; observed = new Set()
  disconnected = vi.fn(() => observed.clear())
  vi.stubGlobal('ResizeObserver', class {
    constructor(cb: () => void) { resizeCallback = cb }
    observe(el: Element) { observed.add(el) }
    unobserve(el: Element) { observed.delete(el) }
    disconnect() { disconnected() }
  })
  media = Object.assign(new EventTarget(), { matches: false })
  vi.stubGlobal('matchMedia', vi.fn(() => media))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
    if (this === glCanvas) return kind === 'webgl2' ? gl : null
    if (kind !== '2d') return null
    if (!contexts.has(this)) contexts.set(this, context2d())
    return contexts.get(this)
  } as any)
  document.body.replaceChildren()
  document.documentElement.removeAttribute('data-ag-cs-ignore-rm')
})
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.restoreAllMocks(); vi.unstubAllGlobals()
  document.body.replaceChildren()
})
function setup(raw: Record<string, any> = {}, webgl = false) {
  const canvas = document.createElement('canvas'); canvas.dataset.prismUpstreamWater = ''
  canvas.setAttribute('aria-hidden', 'true'); document.body.append(canvas)
  if (webgl) { glCanvas = canvas; gl = glContext() }
  const state = { fill: .48, streaming: false, available: true, critical: false, maxTokens: 0, ...raw }
  const ctrl = vial.mountPhysicalWaterVial(canvas, { fill: state.fill, getState: () => state })
  cleanups.push(() => ctrl.dispose())
  return { canvas, state, ctrl, ctx: contexts.get(canvas)!, gl }
}
function settle(ctrl: ReturnType<typeof vial.mountPhysicalWaterVial>) {
  for (let i = 0; i < 200; i++) ctrl.step(.05)
}
function pointer(canvas: HTMLCanvasElement, type: string, x = 34, y = 110) {
  canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }))
}
function pinned() {
  const bytes = execFileSync('git', ['-C', fixture, 'show', `${PIN}:vial-core.js`], { encoding: null })
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(SHA)
  expect(bytes.equals(readFileSync(resolve(fixture, 'vial-core.js')))).toBe(true)
  const module = { exports: {} as typeof vial }
  runInNewContext(bytes.toString('utf8'), { module, require: () => null, Math, Float32Array, Uint8Array })
  return { bytes, core: module.exports }
}

describe('context vial native data and motion', () => {
  it('keeps unknown/zero/full levels and scale capacity honest', () => {
    const { ctrl, canvas, state, ctx } = setup({ available: false, fill: .8, maxTokens: 512000, ratios: [.2, .4, .2], hoveredSlice: 1, streaming: true })
    expect(ctrl.getDebugState().fill).toBe(0)
    expect(ctrl.getDebugState().streaming).toBe(false)
    expect(ctx.fillText).not.toHaveBeenCalled()
    expect(canvas.dataset.prismVialAvailable).toBe('0')
    state.available = true; state.fill = 0; state.maxTokens = 0; ctrl.step(.016)
    expect(canvas.dataset.prismVialAvailable).toBe('1')
    expect(canvas.dataset.prismVialFill).toBe('0')
    state.available = true; state.fill = 1; state.maxTokens = 4000; state.motion = 'off'
    ctrl.step(.016)
    expect(ctrl.getDebugState().fill).toBe(1)
    expect(ctx.fillText.mock.calls.map((c: any[]) => c[0])).toEqual(['1k', '2k', '3k'])
    state.fill = 0; ctrl.step(.016); expect(ctrl.getDebugState().fill).toBe(0)
  })
  it.each([0, Infinity, NaN, -1])('does not manufacture a capacity for %s', maxTokens => {
    const { ctx } = setup({ maxTokens })
    expect(ctx.fillText).not.toHaveBeenCalled()
  })
  it('does not draw a slice ring without a native breakdown or for an empty slice', () => {
    const { ctrl, ctx, state } = setup({ hoveredSlice: 1 })
    const rings = () => ctx.ellipse.mock.calls.filter((c: any[]) => c[3] === 2.8).length
    expect(rings()).toBe(0)
    state.ratios = [.1, 0, .2]; ctrl.step(.016); expect(rings()).toBe(0)
    state.ratios = [.1, .2, .2]; ctrl.step(.016); expect(rings()).toBe(1)
  })
  it('wakes a settled ring when native ratios change without a hover change', () => {
    const { ctrl, state } = setup({ ratios: [.1, .2, .2], hoveredSlice: 1 })
    settle(ctrl); expect(ctrl.isSettled()).toBe(true)
    state.ratios[0] = .3; expect(ctrl.isSettled()).toBe(false)
    ctrl.step(.016); expect(ctrl.isSettled()).toBe(true)
  })
  it.each([[.1, Infinity, .2], [.1, -.2, .2], [.1, NaN, .2], [.1, '0.2', .2], [.1, .2]])('suppresses an invalid native breakdown %j', (...ratios) => {
    const { ctrl, ctx } = setup({ ratios, hoveredSlice: 1 })
    expect(ctrl.getDebugState().fill).toBe(.48)
    expect(ctx.ellipse.mock.calls.filter((c: any[]) => c[3] === 2.8)).toHaveLength(0)
  })
  it('honors live motion off and reduced-motion media; ignores pointer agitation while reduced', () => {
    const { ctrl, canvas, state } = setup()
    state.motion = 'off'; state.fill = .8; state.streaming = true
    ctrl.step(.016); expect(ctrl.getDebugState().fill).toBe(.8)
    expect(canvas.dataset.prismVialMotion).toBe('off')
    expect(ctrl.getDebugState().streaming).toBe(false)
    pointer(canvas, 'pointerdown'); ctrl.step(.016)
    expect(ctrl.getDebugState().waveEnergy).toBe(0)
    state.motion = 'full'; media.matches = true; state.fill = .2
    ctrl.step(.016); expect(ctrl.getDebugState().fill).toBe(.2)
    expect(ctrl.isSettled()).toBe(true)
    media.matches = false; ctrl.step(.016)
    expect(ctrl.getDebugState().streaming).toBe(true)
    expect(canvas.dataset.prismVialMotion).toBe('full')
  })
  it('maps native critical state to the retained boost, gated by availability and motion', () => {
    const { ctrl, state } = setup({ critical: true })
    ctrl.step(.05); expect(ctrl.getDebugState().critBoost).toBe(true)
    expect(ctrl.isSettled()).toBe(false)
    state.motion = 'subtle'; ctrl.step(.05); expect(ctrl.getDebugState().critBoost).toBe(false)
    state.motion = 'full'; state.available = false; ctrl.step(.05)
    expect(ctrl.getDebugState().critBoost).toBe(false)
  })
  it('lets a new external level retire an upstream manual override', () => {
    const { ctrl, state } = setup({ motion: 'off' })
    ctrl.setLevel(.7); ctrl.step(.016); expect(ctrl.getDebugState().fill).toBe(.7)
    state.fill = .2; ctrl.step(.016); expect(ctrl.getDebugState().fill).toBe(.2)
  })
  it('uses bounded boost bubbles without changing native fill and settles after boost stops', () => {
    const physics = vial.createWaterVialPhysics({ fill: .7, streaming: false, critBoost: true })
    for (let i = 0; i < 200; i++) {
      physics.step(.016)
      expect(physics.bubbles.length).toBeLessThanOrEqual(10)
      for (const b of physics.bubbles) expect(Math.abs(b.x)).toBeLessThan(23.6)
    }
    expect(physics.getSnapshot().fill).toBe(.7)
    expect(physics.isSettled()).toBe(false)
    physics.setCriticalBoost(false)
    for (let i = 0; i < 400; i++) physics.step(.025)
    expect(physics.isSettled()).toBe(true)
  })
})

describe('context vial geometry and renderer lifetime', () => {
  it('caches scaled pointer geometry and lazily invalidates on resize, capture scroll, observer and leave', () => {
    const { canvas, ctrl } = setup()
    const rect = vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 48, height: 110 } as DOMRect)
    for (let i = 0; i < 20; i++) pointer(canvas, 'pointermove', 15 + i / 10, 55)
    pointer(canvas, 'pointerdown', 17, 55); expect(rect).toHaveBeenCalledTimes(1)
    expect(observed.has(canvas)).toBe(true)
    const triggers = [() => window.dispatchEvent(new Event('resize')), () => document.body.dispatchEvent(new Event('scroll')), () => resizeCallback(), () => pointer(canvas, 'pointerleave')]
    for (const trigger of triggers) {
      const count = rect.mock.calls.length; trigger(); expect(rect).toHaveBeenCalledTimes(count)
      pointer(canvas, 'pointermove'); pointer(canvas, 'pointermove'); expect(rect).toHaveBeenCalledTimes(count + 1)
    }
    ctrl.dispose(); expect(disconnected).toHaveBeenCalledTimes(1)
    const count = rect.mock.calls.length; pointer(canvas, 'pointerdown'); expect(rect).toHaveBeenCalledTimes(count)
  })
  it('retries zero-sized rects and retains normalized coordinates for CSS-scaled bottles', () => {
    const a = setup(), b = setup()
    vi.spyOn(a.canvas, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 96, height: 220 } as DOMRect)
    const rect = vi.spyOn(b.canvas, 'getBoundingClientRect').mockReturnValueOnce({ width: 0, height: 0 } as DOMRect).mockReturnValue({ left: 10, top: 20, width: 48, height: 110 } as DOMRect)
    pointer(b.canvas, 'pointermove', 10, 20)
    pointer(a.canvas, 'pointermove', 20, 90); pointer(b.canvas, 'pointermove', 20, 65)
    pointer(a.canvas, 'pointermove', 20, 90); pointer(b.canvas, 'pointermove', 20, 65)
    a.ctrl.step(.016); b.ctrl.step(.016)
    expect(rect).toHaveBeenCalledTimes(2)
    expect(b.ctrl.getDebugState().tiltAngle).toBeCloseTo(a.ctrl.getDebugState().tiltAngle, 8)
    expect(b.ctrl.getDebugState().wetLeft).toBeCloseTo(a.ctrl.getDebugState().wetLeft, 8)
  })
  it('moves pointer/observer ownership during WebGL loss and returns the React canvas on dispose', () => {
    const { canvas, ctrl } = setup({}, true)
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    const fallback = document.querySelector('canvas')!
    expect(fallback).not.toBe(canvas); expect(fallback.dataset.prismUpstreamWater).toBe('')
    expect(observed.has(fallback)).toBe(true); expect(observed.has(canvas)).toBe(false)
    expect(ctrl.getDebugState().rendererMode).toBe('2d')
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(document.querySelector('canvas')).toBe(canvas)
    expect(observed.has(canvas)).toBe(true); expect(observed.has(fallback)).toBe(false)
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    ctrl.dispose(); expect(document.querySelector('canvas')).toBe(canvas)
    expect(observed.size).toBe(0)
    const snapshot = ctrl.getDebugState(); ctrl.agitate(); ctrl.wake(); ctrl.step(.05)
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(ctrl.getDebugState()).toEqual(snapshot)
  })
  it.each(['fragment', 'link', 'buffer', 'texture'])('cleans partially acquired GPU resources after %s failure and uses 2D', failure => {
    const canvas = document.createElement('canvas'); document.body.append(canvas)
    glCanvas = canvas; gl = glContext()
    if (failure === 'fragment') gl.getShaderParameter.mockReturnValueOnce(true).mockReturnValue(false)
    if (failure === 'link') gl.getProgramParameter.mockReturnValue(false)
    if (failure === 'buffer') gl.bufferData.mockImplementation(() => { throw new Error('buffer failure') })
    if (failure === 'texture') gl.texParameteri.mockImplementation(() => { throw new Error('texture failure') })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ctrl = vial.mountPhysicalWaterVial(canvas, { fill: .5 }); cleanups.push(() => ctrl.dispose())
    expect(ctrl.getDebugState().rendererMode).toBe('2d')
    expect(document.querySelector('canvas')).not.toBe(canvas)
    expect(gl.deleteShader.mock.calls.length).toBe(gl.createShader.mock.calls.length)
    expect(gl.deleteProgram.mock.calls.length).toBe(gl.createProgram.mock.calls.length)
    expect(gl.deleteBuffer.mock.calls.length).toBe(gl.createBuffer.mock.calls.length)
    expect(gl.deleteTexture.mock.calls.length).toBe(gl.createTexture.mock.calls.length)
    gl.getShaderParameter.mockReturnValue(true); gl.getProgramParameter.mockReturnValue(true)
    gl.bufferData.mockImplementation(() => {}); gl.texParameteri.mockImplementation(() => {})
    canvas.dispatchEvent(new Event('webglcontextrestored')); ctrl.step(.016)
    expect(document.querySelector('canvas')).toBe(canvas)
    expect(ctrl.getDebugState().rendererMode).toBe('webgl2')
    expect(gl.drawArrays).toHaveBeenCalled()
  })
  it('updates scale textures when availability changes without a capacity change', () => {
    const { ctrl, state, gl } = setup({ maxTokens: 4000 }, true)
    const uploads = gl!.texImage2D.mock.calls.length
    state.available = false; ctrl.step(.016)
    expect(gl!.texImage2D.mock.calls.length).toBeGreaterThan(uploads)
    expect(gl!.uniform1f).toHaveBeenCalledWith('u_fill', 0)
    expect(gl!.uniform1f).toHaveBeenCalledWith('u_hoverSlice', -1)
  })
  it('reads the canvas owning window for DPR rather than the ambient window', () => {
    const iframe = document.createElement('iframe'); document.body.append(iframe)
    const child = iframe.contentDocument!.createElement('canvas'); iframe.contentDocument!.body.append(child)
    Object.defineProperty(iframe.contentWindow, 'devicePixelRatio', { value: 2 })
    iframe.contentDocument!.documentElement.setAttribute('data-ag-cs-perf-mode', 'quality')
    const ctx = context2d(); child.getContext = ((kind: string) => kind === '2d' ? ctx : null) as any
    const ctrl = vial.mountPhysicalWaterVial(child, { fill: .4 }); cleanups.push(() => ctrl.dispose())
    expect(child.width).toBe(192); expect(child.height).toBe(440)
  })
})

describe('Deepy context bottle scheduling', () => {
  function bottle() {
    const canvas = document.createElement('canvas'); document.body.append(canvas)
    const state: ContextBottleState = { fraction: .4, maxTokens: 0, motion: 'full', critical: false, isDark: true, accentTone: 'cobalt', palette: 'host', lightPreset: 'crystal', targetFps: '60', running: false }
    const frames = new Map<number, FrameRequestCallback>(); let next = 0; let now = 0
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { frames.set(++next, cb); return next })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
    const ctrl = mountContextBottle(canvas, () => state); cleanups.push(() => ctrl.dispose())
    function run() { now += 20; const batch = [...frames.values()]; frames.clear(); for (const cb of batch) cb(now) }
    return { canvas, state, frames, run, ctrl, ctx: contexts.get(canvas)! }
  }
  it('continues zero-fill convergence, then sleeps, and wakes for a new native level', () => {
    const { state, frames, run, ctrl } = bottle()
    run(); state.fraction = 0; ctrl.wake(); run()
    expect(frames.size).toBe(1)
    for (let i = 0; i < 700 && frames.size; i++) run()
    expect(frames.size).toBe(0)
    state.fraction = .3; ctrl.wake(); run(); expect(frames.size).toBe(1)
  })
  it('retains the Deepy drift and spout animation across occupied idle cycles', () => {
    const { frames, run } = bottle()
    for (let i = 0; i < 800; i++) run()
    expect(frames.size).toBe(1)
  })
  it('sleeps on unknown and distinguishes unknown -> zero -> known without retained liquid', () => {
    const { canvas, state, frames, run, ctrl } = bottle()
    state.fraction = null; ctrl.wake(); run(); expect(frames.size).toBe(0)
    expect(canvas.dataset.prismVialAvailable).toBe('0'); expect(canvas.dataset.prismVialFill).toBe('0')
    state.fraction = 0; ctrl.wake(); run()
    expect(canvas.dataset.prismVialAvailable).toBe('1'); expect(canvas.dataset.prismVialFill).toBe('0')
    for (let i = 0; i < 100 && frames.size; i++) run()
    expect(frames.size).toBe(0)
    state.fraction = .5; ctrl.wake(); run(); expect(frames.size).toBe(1)
  })
  it('uses live reduced motion and cancels scheduling on hide and dispose', () => {
    const { canvas, frames, run, state, ctrl } = bottle()
    run(); state.motion = 'off'; state.fraction = .8; ctrl.wake(); run()
    expect(frames.size).toBe(0)
    state.motion = 'full'; ctrl.wake(); run(); expect(frames.size).toBe(1)
    media.matches = true; media.dispatchEvent(new Event('change')); run(); expect(frames.size).toBe(0)
    media.matches = false; media.dispatchEvent(new Event('change')); expect(frames.size).toBe(1)
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange')); expect(frames.size).toBe(0)
    visibility.mockReturnValue('visible'); document.dispatchEvent(new Event('visibilitychange')); expect(frames.size).toBe(1)
    ctrl.dispose(); ctrl.wake(); expect(frames.size).toBe(0)
    expect(canvas.width).toBe(0)
  })
  it('does not spin frames when neither renderer can be acquired', () => {
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null)
    const { frames, run } = bottle(); run(); expect(frames.size).toBe(0)
  })
})

describe('pinned full vial source review', () => {
  it.skipIf(!fixturePresent && !requireFixture)('matches actual upstream slosh/boost trajectories while preserving native endpoints', () => {
    const upstream = pinned().core
    for (const boost of [false, true]) {
      const a = upstream.createWaterVialPhysics({ fill: .48, streaming: false, critBoost: boost })
      const b = vial.createWaterVialPhysics({ fill: .48, streaming: false, critBoost: boost })
      a.injectSlosh(.6); b.injectSlosh(.6)
      for (let i = 0; i < 20; i++) { a.step(.016); b.step(.016) }
      expect(b.getSnapshot().tiltAngle).toBeCloseTo(a.getSnapshot().tiltAngle, 12)
      expect([...b.waveH]).toEqual([...a.waveH])
    }
    expect(upstream.createWaterVialPhysics({ fill: 0 }).getSnapshot().fill).toBe(.06)
    expect(vial.createWaterVialPhysics({ fill: 0 }).getSnapshot().fill).toBe(0)
  })
  it.skipIf(!fixturePresent && !requireFixture)('verifies exact raw bytes and continuous nonoverlapping evidence segment hashes', () => {
    const { bytes } = pinned()
    const evidence = JSON.parse(readFileSync(resolve('docs/upstream-evidence/context-vial-runtime-review.json'), 'utf8'))
    expect(evidence.completeParity).toBe(false); expect(evidence.upstreamCommit).toBe(PIN)
    const lines = bytes.toString('utf8').split('\n'); if (lines.at(-1) === '') lines.pop()
    const source = evidence.sourceFiles[0]
    expect(source.file).toBe('vial-core.js'); expect(source.bytes).toBe(bytes.length)
    expect(source.lines).toBe(lines.length); expect(source.sha256).toBe(SHA)
    let next = 1
    for (const segment of source.segments) {
      expect(segment.startLine).toBe(next); expect(segment.endLine).toBeGreaterThanOrEqual(next)
      for (const field of ['behavior', 'status', 'mapping']) expect(segment[field].length).toBeGreaterThan(0)
      for (const path of [...segment.nativeFiles, ...segment.tests]) expect(existsSync(resolve(path))).toBe(true)
      expect(segment.sha256).toBe(createHash('sha256').update(lines.slice(next - 1, segment.endLine).join('\n')).digest('hex'))
      next = segment.endLine + 1
    }
    expect(next).toBe(lines.length + 1)
  })
})
