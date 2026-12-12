import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const createWorker = require('../src/theme/client/runtime/upstream-ripple-worker.cjs')
const retainedCore = require('../src/theme/client/runtime/upstream-ripple-core.cjs')
const owners: any[] = []

function environment() {
  const workers: ControlledWorker[] = []
  let constructionError = false
  class ControlledWorker extends EventTarget {
    onmessage: ((e: any) => void) | null = null
    onerror: ((e: any) => void) | null = null
    failPost = ''
    messages: any[] = []
    terminate = vi.fn()
    postMessage = vi.fn((message: any, transfer?: Transferable[]) => {
      if (message.type === this.failPost) throw new Error('post blocked')
      // Detach actual cell snapshots as a Worker would; the fake canvas is not transferable.
      this.messages.push(message.cellsBuf
        ? structuredClone(message, { transfer }) : message)
    })
    constructor(_url: string) {
      super()
      if (constructionError) throw new Error('construction blocked')
      workers.push(this)
    }
    emit(data: any) { this.onmessage?.({ data }) }
  }
  const APIs = {
    Worker: ControlledWorker, Blob, OffscreenCanvas: class {},
    URL: { createObjectURL: vi.fn(() => `blob:ripple-${workers.length}`), revokeObjectURL: vi.fn() },
  }
  const owner = createWorker(APIs)
  owners.push(owner)
  const attrs = new Map<string, string>()
  const doc = { hidden: false, documentElement: { dataset: {}, getAttribute: (k: string) => attrs.get(k) ?? null } }
  const canvas = (conv = false) => ({
    className: conv ? 'ag-cs-conv-glow' : 'ag-cs-brand-glow', width: 300, height: 150,
    ownerDocument: doc, transferControlToOffscreen: vi.fn(() => ({})),
  })
  const core = {
    WORKER_SHADERS: { glowVs: 'gv', glowFs: 'gf', fieldVs: 'fv', fieldFs: 'ff' },
    RIPPLE: { cellWidth: 7, cellHeight: 15 }, GLYPHS: ' .:*',
    mountBrandHorizonGlow: vi.fn((_cv, o) => o.externalRenderer || { mode: 'webgl2', dispose: vi.fn() }),
    createGlyphField: vi.fn((_cv, _cols, _rows, _waves, o) => o.externalRenderer || { mode: 'webgl2', dispose: vi.fn() }),
    computeHorizonUniforms: vi.fn(() => ({ pre0: [1, 2, 3, 4] })),
    packFieldDrawParams: vi.fn((pal, dpr) => ({ ...pal, dpr })),
  }
  async function probe() {
    const pending = owner.probeWorkerWebGL2()
    workers.at(-1)!.emit({ type: 'probe', ok: true })
    await pending
  }
  return { owner, workers, APIs, attrs, doc, canvas, core, probe, blockConstruction: () => { constructionError = true } }
}

function glowDraw(glow: any, still = false, timeSec = 12) {
  glow.draw(0, 0, 1, timeSec, true, 0.6, 0.7, 0.47, 0.5, -0.2, 1.3, 2, 3, { still, continuous: true })
}

function workerRuntime(source: string, { field = false, rafAvailable = true, compileOk = true } = {}) {
  const events: any[] = [], frames = new Map<number, (n: number) => void>()
  let now = 100, nextFrame = 0, contextLost = false
  const gl: any = {}
  for (const name of ['VERTEX_SHADER', 'FRAGMENT_SHADER', 'COMPILE_STATUS', 'LINK_STATUS', 'TEXTURE0', 'TEXTURE1', 'TEXTURE_2D', 'RGBA8', 'RGBA', 'UNSIGNED_BYTE', 'NEAREST', 'LINEAR', 'TRIANGLES', 'COLOR_BUFFER_BIT']) gl[name] = name
  for (const name of ['shaderSource', 'compileShader', 'attachShader', 'linkProgram', 'deleteShader', 'deleteProgram', 'deleteTexture', 'useProgram', 'activeTexture', 'bindTexture', 'texParameteri', 'texStorage2D', 'texImage2D', 'texSubImage2D', 'uniform1i', 'uniform1f', 'uniform2f', 'uniform3f', 'uniform4f', 'viewport', 'clearColor', 'clear', 'drawArrays']) gl[name] = vi.fn()
  for (const name of ['createShader', 'createProgram', 'createTexture']) gl[name] = vi.fn(() => ({}))
  gl.getShaderParameter = vi.fn(() => compileOk)
  gl.getShaderInfoLog = () => 'shader compile failed'
  gl.getProgramParameter = () => true
  gl.getUniformLocation = (_p: any, name: string) => name
  gl.isContextLost = () => contextLost
  const loseContext = vi.fn()
  gl.getExtension = vi.fn(() => ({ loseContext }))
  const listeners = new Map<string, (event: any) => void>()
  const canvas = {
    width: 300, height: 150,
    getContext: vi.fn(() => gl),
    addEventListener: (name: string, callback: (event: any) => void) => listeners.set(name, callback),
  }
  const atlas2d = { setTransform: vi.fn(), clearRect: vi.fn(), fillText: vi.fn() }
  const self: any = { postMessage: (e: any) => events.push(e), close: vi.fn() }
  const context = createContext({
    self, performance: { now: () => now },
    OffscreenCanvas: class { getContext() { return atlas2d } },
    ...(rafAvailable ? {
      requestAnimationFrame: (cb: (n: number) => void) => { frames.set(++nextFrame, cb); return nextFrame },
      cancelAnimationFrame: (id: number) => frames.delete(id),
    } : {}),
  })
  runInContext(source, context)
  const send = (m: any) => self.onmessage({ data: m })
  const init = () => send({ type: 'init', mode: field ? 'field' : 'glow', canvas, vs: 'vs', fs: 'fs', pw: 140, ph: 90, dpr: 1.25, cols: 2, rows: 3, cellW: 7, cellH: 15, fontSize: 10, glyphs: ' .*', maxFps: 60, idleTimeoutMs: 1200 })
  const tick = (ts: number) => {
    now = ts
    const queued = [...frames.values()]; frames.clear()
    for (const cb of queued) cb(ts)
  }
  return { events, frames, gl, canvas, atlas2d, self, loseContext, send, init, tick,
    lose() { contextLost = true; const preventDefault = vi.fn(); listeners.get('webglcontextlost')?.({ preventDefault }); return preventDefault },
  }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { for (const owner of owners.splice(0)) owner.disposeAll(); vi.useRealTimers(); vi.restoreAllMocks() })

describe('pinned ripple worker runtime lifecycle', () => {
  it('flushes only the latest resize/draw, transfers the canvas once, and resumes with a fresh draw', async () => {
    const e = environment(); await e.probe()
    const cv = e.canvas(), onFirstFrame = vi.fn()
    const glow = e.owner.mountGlowWorker(cv, { rippleCore: e.core, onFirstFrame, width: 30, height: 20 })
    const worker = e.workers[1]
    glow.resize(40, 30, 1); glowDraw(glow, false, 13)
    glow.resize(50, 40, 1.5); glowDraw(glow, false, 14)
    expect(worker.messages.map(m => m.type)).toEqual(['init'])
    worker.emit({ type: 'ready' }); worker.emit({ type: 'ready' })
    expect(worker.messages.map(m => m.type)).toEqual(['init', 'resize', 'draw'])
    expect(worker.messages[1]).toMatchObject({ pw: 75, ph: 60, dpr: 1.5 })
    expect(worker.messages[2]).toMatchObject({ timeSec: 14, anim: false, continuous: true, hu: { pre0: [1, 2, 3, 4] } })
    worker.emit({ type: 'first-frame' }); worker.emit({ type: 'first-frame' })
    expect(onFirstFrame).toHaveBeenCalledOnce()
    glow.setPaused(true); glow.resize(70, 40, 1)
    expect(worker.messages.at(-1)).toMatchObject({ type: 'resize', syncDraw: false })
    glow.setPaused(false)
    expect(worker.messages.at(-1).type).toBe('resize')
    glowDraw(glow)
    expect(worker.messages.at(-1).type).toBe('draw')
    expect(cv.transferControlToOffscreen).toHaveBeenCalledOnce()
    const late = worker.onmessage!
    glow.dispose(); glow.dispose()
    const sent = worker.messages.length
    late({ data: { type: 'error', reason: 'late' } }); glowDraw(glow); glow.resize(90, 90, 2)
    expect(worker.messages).toHaveLength(sent)
    expect(glow.getStats()).toMatchObject({ disposed: true, ready: false })
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(e.owner.getActiveWorkerCount()).toBe(0)
  })

  it.each(['clear', 'releaseBackingStore', 'setPaused'])('preserves %s before ready and discards stale queued draws', async method => {
    const e = environment(); await e.probe()
    const glow = e.owner.mountGlowWorker(e.canvas(), { rippleCore: e.core, width: 30, height: 20 })
    glowDraw(glow); glow[method](true)
    const worker = e.workers[1]; worker.emit({ type: 'ready' })
    expect(worker.messages.some(m => m.type === 'draw')).toBe(false)
    expect(worker.messages.map(m => m.type)).toContain(method === 'releaseBackingStore' ? 'release' : method === 'clear' ? 'clear' : 'sleep')
    if (method === 'releaseBackingStore') {
      expect(glow.getBufferSize()).toMatchObject({ width: 0, height: 0 })
      glow.resize(30, 20, 1)
    }
    glowDraw(glow, true)
    expect(worker.messages.at(-1)).toMatchObject({ type: 'draw', still: true, anim: false })
  })

  it('orders release → resize → static snapshot across init without reviving old animation', async () => {
    const e = environment(); await e.probe()
    const glow = e.owner.mountGlowWorker(e.canvas(), { rippleCore: e.core, width: 30, height: 20, workerAutoLoop: true })
    glowDraw(glow); glow.releaseBackingStore(); glow.resize(60, 30, 1); glowDraw(glow, true)
    e.workers[1].emit({ type: 'ready' })
    expect(e.workers[1].messages.map(m => m.type)).toEqual(['init', 'release', 'resize', 'draw'])
    expect(e.workers[1].messages.at(-1)).toMatchObject({ still: true, anim: false })
  })

  it('paints the settled static snapshot once when native sleep arrives before ready', async () => {
    const e = environment(); await e.probe()
    const glow = e.owner.mountGlowWorker(e.canvas(), { rippleCore: e.core, width: 30, height: 20 })
    glow.resize(40, 20, 1); glowDraw(glow, true); glow.setPaused(true)
    e.workers[1].emit({ type: 'ready' })
    expect(e.workers[1].messages.filter(m => m.type === 'draw')).toEqual([expect.objectContaining({ still: true, anim: false })])
    expect(e.workers[1].messages.find(m => m.type === 'resize').syncDraw).toBe(false)
    expect(e.workers[1].messages.at(-1).type).toBe('sleep')
  })

  it('keeps cells across coalesced no-upload draws, DPR-only resize and actual ArrayBuffer transfer', async () => {
    const e = environment(); await e.probe()
    const field = e.owner.mountFieldWorker(e.canvas(), 2, 3, {}, { rippleCore: e.core, onFirstFrame: vi.fn() })
    field.data.fill(7); field.draw({ font: 'mono' }, 1, true)
    field.draw({ font: 'serif' }, 1, false)
    const data = field.data
    field.resize(2, 3, 1.5)
    expect(field.data).toBe(data)
    const worker = e.workers[1]; worker.emit({ type: 'ready' })
    expect(worker.messages.map(m => m.type)).toEqual(['init', 'resize', 'draw'])
    const sent = worker.messages.at(-1)
    expect(sent.params).toMatchObject({ font: 'serif', dpr: 1.5 })
    expect([...new Uint8Array(sent.cellsBuf)]).toEqual(Array(24).fill(7))
    expect(field.data.byteLength).toBe(24)
    field.draw({}, 1.5, false)
    expect(worker.messages.at(-1).cellsBuf).toBeNull()
  })

  it('drops old-grid cells, forces the first new-grid upload and preserves a pre-ready field release', async () => {
    const e = environment(); await e.probe()
    const field = e.owner.mountFieldWorker(e.canvas(), 2, 3, {}, { rippleCore: e.core })
    field.data.fill(9); field.draw({}, 1, true)
    field.resize(3, 4, 1); field.data.fill(4); field.draw({}, 1, false)
    field.releaseBackingStore()
    e.workers[1].emit({ type: 'ready' })
    expect(e.workers[1].messages.map(m => m.type)).toEqual(['init', 'release'])
    field.resize(3, 4, 1); field.draw({}, 1, false)
    expect(new Uint8Array(e.workers[1].messages.at(-1).cellsBuf)).toEqual(new Uint8Array(48).fill(4))
  })

  it('does not flush an old-grid draw after resize or a field draw covered before ready', async () => {
    const e = environment(); await e.probe()
    const field = e.owner.mountFieldWorker(e.canvas(), 2, 3, {}, { rippleCore: e.core })
    field.draw({}, 1, true); field.resize(3, 4, 1)
    e.workers[1].emit({ type: 'ready' })
    expect(e.workers[1].messages.map(m => m.type)).toEqual(['init', 'resize'])
    const covered = e.owner.mountFieldWorker(e.canvas(), 2, 3, {}, { rippleCore: e.core })
    covered.draw({}, 1, true); e.attrs.set('data-prism-motion-occluded', '1')
    e.workers[2].emit({ type: 'ready' })
    expect(e.workers[2].messages.map(m => m.type)).toEqual(['init'])
    e.attrs.delete('data-prism-motion-occluded'); covered.draw({}, 1, false)
    expect(e.workers[2].messages.at(-1).cellsBuf.byteLength).toBe(24)
  })

  it('uses native occlusion rather than blur and applies perf and conversation DPR limits', async () => {
    const e = environment(); await e.probe()
    e.attrs.set('data-ag-cs-win-blur', '1')
    expect(e.owner.isHostPaused(e.doc)).toBe(false)
    const glow = e.owner.mountGlowWorker(e.canvas(true), { rippleCore: e.core, width: 1000, height: 600, dpr: 2 })
    expect(glow.getBufferSize()).toEqual({ width: 876, height: 526, dpr: 0.876 })
    const home = e.owner.mountGlowWorker(e.canvas(), { rippleCore: e.core, width: 1000, height: 600, dpr: 2 })
    expect(home.getBufferSize()).toEqual({ width: 2000, height: 1200, dpr: 2 })
    e.attrs.set('data-ag-cs-perf-mode', 'performance')
    expect(e.owner.getPerfMinGapMs(e.doc)).toBe(16.67)
    expect(e.owner.resolveRippleDpr(3, e.doc)).toBe(1)
    expect(e.owner.resolveGlowDpr(3, e.doc)).toBe(0.95)
    e.attrs.set('data-ag-pp-open', '1'); expect(e.owner.isHostPaused(e.doc)).toBe(true)
    e.attrs.set('data-ag-cs-perf-mode', 'quality'); expect(e.owner.isHostPaused(e.doc)).toBe(false)
    expect(e.owner.resolveRippleDpr(3, e.doc)).toBe(2)
    expect(e.owner.resolveGlowDpr(3, e.doc)).toBe(1.5)
    glowDraw(glow); e.attrs.set('data-prism-motion-occluded', '1')
    e.workers[1].emit({ type: 'ready' })
    expect(e.workers[1].messages.some(m => m.type === 'draw')).toBe(false)
    expect(glow.canDraw()).toBe(false)
    e.attrs.delete('data-prism-motion-occluded'); expect(glow.canDraw()).toBe(true)
    glowDraw(glow)
    expect(e.workers[1].messages.at(-1)).toMatchObject({ type: 'draw', maxFps: 0 })
    e.doc.hidden = true; expect(e.owner.isHostPaused(e.doc)).toBe(true)
  })

  it.each(['post', 'construct', 'transfer', 'core'])('returns null on synchronous %s failure and cleans exactly once', async failure => {
    const e = environment(); await e.probe()
    const cv = e.canvas(), fallback = vi.fn()
    if (failure === 'construct') e.blockConstruction()
    if (failure === 'transfer') cv.transferControlToOffscreen.mockImplementation(() => { throw new Error('transfer blocked') })
    if (failure === 'core') e.core.mountBrandHorizonGlow.mockImplementation(() => { throw new Error('core blocked') })
    if (failure === 'post') {
      const Native = e.APIs.Worker
      e.APIs.Worker = class extends Native { constructor(url: string) { super(url); this.failPost = 'init' } }
    }
    expect(e.owner.mountGlowWorker(cv, { rippleCore: e.core, onFallback: fallback })).toBeNull()
    expect(fallback).toHaveBeenCalledOnce()
    expect(e.owner.getActiveWorkerCount()).toBe(0)
    if (failure === 'construct') expect(cv.transferControlToOffscreen).not.toHaveBeenCalled()
    else expect(e.workers[1].terminate).toHaveBeenCalledOnce()
    expect(e.APIs.URL.revokeObjectURL).toHaveBeenCalledTimes(2)
  })

  it.each(['init-timeout', 'error', 'contextlost', 'onerror', 'messageerror', 'post-error'])('falls back once on %s and ignores late callbacks', async failure => {
    const e = environment(); await e.probe()
    const onFallback = vi.fn(), onContextLost = vi.fn()
    const glow = e.owner.mountGlowWorker(e.canvas(), { rippleCore: e.core, width: 20, height: 20, initTimeoutMs: 20, onFallback, onContextLost })
    const worker = e.workers[1], late = worker.onmessage!, lateError = worker.onerror!
    if (failure === 'init-timeout') vi.advanceTimersByTime(20)
    else if (failure === 'onerror') worker.onerror!({ message: 'bad worker' })
    else if (failure === 'messageerror') worker.dispatchEvent(new Event('messageerror'))
    else if (failure === 'post-error') { worker.emit({ type: 'ready' }); worker.failPost = 'draw'; glowDraw(glow) }
    else worker.emit({ type: failure, reason: 'shader failed' })
    late({ data: { type: 'ready' } }); late({ data: { type: 'contextlost' } }); lateError({})
    expect(onFallback).toHaveBeenCalledOnce()
    expect(onContextLost).toHaveBeenCalledTimes(failure === 'contextlost' ? 1 : 0)
    expect(e.owner.getActiveWorkerCount()).toBe(0)
    expect(glow.isContextLost()).toBe(true)
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it.each(['glow', 'field'])('fences a disposed managed %s fallback from a late successful probe', async kind => {
    const e = environment(), onUpgradeReady = vi.fn()
    const cfg = { getCanvas: () => e.canvas(), rippleCore: e.core, cols: 2, rows: 3, onUpgradeReady }
    const session = kind === 'glow' ? e.owner.mountManagedGlow(cfg) : e.owner.mountManagedField(cfg)
    session.dispose()
    e.workers[0].emit({ type: 'probe', ok: true }); await Promise.resolve()
    expect(onUpgradeReady).not.toHaveBeenCalled()
  })

  it.each(['dispose', 'reset'])('fences already settled probe callbacks on %s, including an awaited mount', async action => {
    const e = environment(), onProbeReady = vi.fn(), onFallback = vi.fn()
    e.owner.mountGlowWorker(e.canvas(), { rippleCore: e.core, onProbeReady })
    const mount = e.owner.mountGlowWorkerWithProbe(e.canvas(), { rippleCore: e.core, onFallback })
    e.workers[0].emit({ type: 'probe', ok: true })
    action === 'dispose' ? e.owner.disposeAll() : e.owner.resetProbeCache()
    expect(await mount).toBeNull()
    expect(onProbeReady).not.toHaveBeenCalled(); expect(onFallback).not.toHaveBeenCalled()
    expect(e.workers).toHaveLength(1)
  })

  it.each(['no-ready', 'no-ack', 'gpu-hang'])('diagnoses %s, retries only once, and settles cancellation on reset', async detail => {
    const e = environment()
    const pending = e.owner.probeWorkerWebGL2({ timeoutMs: 10, retryDelayMs: 20 })
    if (detail !== 'no-ready') e.workers[0].emit({ type: 'probe-ready' })
    if (detail === 'gpu-hang') e.workers[0].emit({ type: 'probe-ack' })
    vi.advanceTimersByTime(10)
    expect(await pending).toMatchObject({ reason: 'timeout', detail, retryable: true })
    vi.advanceTimersByTime(20)
    const retry = e.owner.probeWorkerWebGL2({ timeoutMs: 10 })
    vi.advanceTimersByTime(10)
    expect(await retry).toMatchObject({ reason: 'timeout', retryable: false })
    expect(e.owner.getStats().totalFallbacks).toBe(1)
    const reset = e.owner.probeWorkerWebGL2({ force: true })
    e.owner.resetProbeCache()
    expect(await reset).toMatchObject({ reason: 'cancelled' })
    expect(e.owner.getProbeStatus().reason).toBe('unprobed')
  })

  it('deduplicates automatic retry subscribers and suppresses a disposed owner after retry success', async () => {
    const e = environment(), onProbeReady = vi.fn()
    const opts = { rippleCore: e.core, probeTimeoutMs: 10, probeRetryDelayMs: 20, onProbeReady }
    e.owner.mountGlowWorker(e.canvas(), opts)
    vi.advanceTimersByTime(10); await Promise.resolve()
    e.owner.mountGlowWorker(e.canvas(), opts)
    vi.advanceTimersByTime(20)
    expect(e.workers).toHaveLength(2)
    e.workers[1].emit({ type: 'probe', ok: true }); await Promise.resolve()
    expect(onProbeReady).toHaveBeenCalledOnce()

    const late = environment(), cb = vi.fn()
    late.owner.mountGlowWorker(late.canvas(), { ...opts, rippleCore: late.core, onProbeReady: cb })
    vi.advanceTimersByTime(10); await Promise.resolve(); vi.advanceTimersByTime(20)
    late.workers[1].emit({ type: 'probe', ok: true }); late.owner.disposeAll(); await Promise.resolve()
    expect(cb).not.toHaveBeenCalled()
    expect(late.owner.getActiveWorkerCount()).toBe(0)
  })

  it('handles unsupported APIs and probe message decoding failure without retrying', async () => {
    const e = environment()
    const pending = e.owner.probeWorkerWebGL2()
    e.workers[0].dispatchEvent(new Event('messageerror'))
    expect(await pending).toMatchObject({ reason: 'worker-messageerror', retryable: false })
    const unsupported = createWorker({})
    expect(await unsupported.probeWorkerWebGL2()).toMatchObject({ reason: 'unsupported', retryable: false })
    unsupported.disposeAll()
  })

  it('integrates real retained glow/field sessions without giving the worker native simulation ownership', async () => {
    const e = environment(); await e.probe()
    const glow = e.owner.mountGlowWorker(e.canvas(), { rippleCore: retainedCore, width: 30, height: 20 })
    const field = e.owner.mountFieldWorker(e.canvas(), 3, 4, retainedCore.createWaveField(3, 4), { rippleCore: retainedCore })
    glow.draw(100, { dark: true, strength: 0.7, semantic: 'working' })
    field.draw(100, { dark: true, ink: [1, 2, 3], wave: [3, 2, 1], fontFamily: 'monospace' })
    e.workers[1].emit({ type: 'ready' }); e.workers[2].emit({ type: 'ready' })
    expect(e.workers[1].messages.at(-1)).toMatchObject({ type: 'draw', anim: false })
    expect(e.workers[2].messages.at(-1).cellsBuf.byteLength).toBe(48)
    glow.releaseBackingStore(); field.releaseBackingStore()
    expect(glow.getBufferSize().width).toBe(0); expect(field.getBufferSize().width).toBe(0)
    glow.resize(30, 20, 1); field.resize(3, 4, retainedCore.createWaveField(3, 4), 1)
    glow.drawStaticSnapshot(200, { dark: false, strength: 0.4 })
    expect(e.workers[1].messages.at(-1)).toMatchObject({ still: true, anim: false })
  })
})

describe('actual embedded Worker programs executed in an isolated VM', () => {
  it('runs probe ready/ack/result and releases its 1×1 GL context', () => {
    const e = environment(), r = workerRuntime(e.owner.PROBE_WORKER_SRC)
    r.send({ type: 'probe', canvas: r.canvas })
    expect(r.events).toEqual([{ type: 'probe-ready' }, { type: 'probe-ack' }, { type: 'probe', ok: true, reason: 'ok' }])
    expect(r.loseContext).toHaveBeenCalledOnce()
  })

  it('renders glow uniforms, throttles at 60fps, sleeps at idle, resumes, releases and disposes', () => {
    const e = environment(), r = workerRuntime(e.owner.RENDER_WORKER_SRC)
    r.init()
    expect(r.events).toEqual([{ type: 'ready' }])
    expect(r.canvas.getContext).toHaveBeenCalledWith('webgl2', expect.objectContaining({ antialias: false, preserveDrawingBuffer: false }))
    r.send({ type: 'draw', timeSec: 13, dark: true, intensity: 0.4, presence: 0.7, reach: 0.3, prism: 0.6, surge: -0.2, speed: 2, spec: 1, sem: 3, anim: true, maxFps: 60, hu: { pre0: [1, 2, 3, 4], baseA: [0.1, 0.2, 0.3] } })
    expect(r.gl.uniform4f).toHaveBeenCalledWith('uPre0', 1, 2, 3, 4)
    expect(r.gl.uniform3f).toHaveBeenCalledWith('uBaseA', 0.1, 0.2, 0.3)
    expect(r.gl.uniform1f).toHaveBeenCalledWith('uDpr', 1.25)
    r.tick(105); expect(r.gl.drawArrays).toHaveBeenCalledTimes(1)
    r.tick(120); expect(r.gl.drawArrays).toHaveBeenCalledTimes(2)
    r.tick(1400); expect(r.frames.size).toBe(0)
    expect(r.events.at(-1)).toEqual({ type: 'slept' })
    r.send({ type: 'draw', timeSec: 14, speed: 1, anim: true, continuous: true })
    r.tick(5000); expect(r.frames.size).toBe(1)
    r.send({ type: 'sleep' }); expect(r.frames.size).toBe(0)
    const draws = r.gl.drawArrays.mock.calls.length
    r.send({ type: 'resize', pw: 50, ph: 40, dpr: 0.75 })
    expect(r.gl.drawArrays).toHaveBeenCalledTimes(draws)
    r.send({ type: 'draw', timeSec: 14, still: true })
    expect(r.events.filter(e => e.type === 'first-frame')).toHaveLength(1)
    r.send({ type: 'release' }); expect(r.canvas.width).toBe(0); expect(r.canvas.height).toBe(0)
    r.send({ type: 'dispose' }); r.send({ type: 'draw' })
    expect(r.self.close).toHaveBeenCalledOnce(); expect(r.gl.deleteProgram).toHaveBeenCalledOnce(); expect(r.loseContext).toHaveBeenCalledOnce()
  })

  it('renders without Worker RAF and reports context loss or init compilation failure', () => {
    const e = environment(), r = workerRuntime(e.owner.RENDER_WORKER_SRC, { rafAvailable: false })
    r.init(); r.send({ type: 'draw', anim: true, timeSec: 12 })
    expect(r.gl.drawArrays).toHaveBeenCalledOnce()
    expect(r.lose()).toHaveBeenCalledOnce()
    expect(r.events.at(-1)).toEqual({ type: 'contextlost' })
    r.send({ type: 'draw', timeSec: 13 })
    expect(r.gl.drawArrays).toHaveBeenCalledOnce()
    const bad = workerRuntime(e.owner.RENDER_WORKER_SRC, { compileOk: false })
    bad.init(); expect(bad.events).toEqual([{ type: 'error', reason: 'shader compile failed' }])
  })

  it('builds the field atlas once per font/DPR, uploads cells, recreates grid textures and reports field errors', () => {
    const e = environment(), r = workerRuntime(e.owner.RENDER_WORKER_SRC, { field: true })
    r.init()
    const params = { font: 'monospace', dpr: 1.25, ink: [1, 2, 3], wave: [3, 2, 1], aura: [1, 2, 3, 4] }
    r.send({ type: 'draw', params, cellsBuf: new Uint8Array(24).fill(4).buffer })
    r.send({ type: 'draw', params })
    expect(r.gl.texImage2D).toHaveBeenCalledOnce(); expect(r.gl.texSubImage2D).toHaveBeenCalledOnce()
    expect(r.events.filter(e => e.type === 'first-frame')).toHaveLength(1)
    expect(r.atlas2d.fillText).toHaveBeenCalledTimes(3)
    r.send({ type: 'resize', cols: 4, rows: 5, pw: 28, ph: 75, dpr: 1 })
    expect(r.gl.texStorage2D).toHaveBeenCalledTimes(2)
    r.send({ type: 'draw', params: { ...params, dpr: 1 } })
    expect(r.gl.texImage2D).toHaveBeenCalledTimes(2)
    r.send({ type: 'draw', params: null })
    expect(r.events.at(-1)).toMatchObject({ type: 'error' })
    r.send({ type: 'release' }); r.send({ type: 'dispose' })
    expect(r.gl.deleteTexture).toHaveBeenCalledTimes(3)
  })
})

const fixture = fileURLToPath(new URL('../.artifacts/upstream-prism-audit/', import.meta.url))
it.skipIf(!existsSync(new URL('../.artifacts/upstream-prism-audit/.git', import.meta.url)))('verifies the original Git blob and every continuous LF-joined review segment', () => {
  const record = JSON.parse(readFileSync(new URL('../docs/upstream-evidence/ripple-worker-runtime-review.json', import.meta.url), 'utf8'))
  const commit = '6a8919dd41ee5db907692d79cbf7094f18787456'
  expect(record.upstreamCommit).toBe(commit)
  expect(record.completeParity).toBe(false)
  expect(record.sourceFiles).toHaveLength(1)
  const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')
  const source = record.sourceFiles[0]
  const blob = execFileSync('git', ['-C', fixture, 'show', `${commit}:${source.file}`])
  expect(source.gitBlob).toBe('f983af54907a980ad94fb5926b28c7cc550a0a95')
  expect(execFileSync('git', ['-C', fixture, 'rev-parse', `${commit}:${source.file}`], { encoding: 'utf8' }).trim()).toBe(source.gitBlob)
  expect(source.bytes).toBe(blob.length)
  expect(source.sha256).toBe(hash(blob))
  const lines = blob.toString('utf8').split('\n')
  if (lines.at(-1) === '') lines.pop()
  expect(source.lines).toBe(333); expect(lines).toHaveLength(source.lines)
  let next = 1
  for (const segment of source.segments) {
    expect(segment.startLine).toBe(next)
    expect(segment.endLine).toBeGreaterThanOrEqual(next)
    expect(segment.endLine).toBeLessThanOrEqual(source.lines)
    expect(segment.sha256).toBe(hash(lines.slice(segment.startLine - 1, segment.endLine).join('\n')))
    expect(segment.status).toBeTruthy(); expect(segment.mapping).toBeTruthy()
    expect(segment.nativeFiles.length).toBeGreaterThan(0)
    for (const file of segment.nativeFiles) expect(existsSync(new URL(`../${file}`, import.meta.url))).toBe(true)
    next = segment.endLine + 1
  }
  expect(next).toBe(source.lines + 1)
})
