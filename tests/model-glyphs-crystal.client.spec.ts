// @vitest-environment jsdom
import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createModelGlyphSvgElement,
  ModelGlyphController,
  parseModelBrandAndTier,
} from '../src/theme/client/runtime/model-glyphs.ts'
import {
  computeProximityFactor,
  evaluateDeterministicGlints,
  mountCrystalPrismBar,
  PROXIMITY_RADIUS_PX,
  resolveCrystalAccentCode,
} from '../src/theme/client/runtime/crystal-prism-bar.ts'

afterEach(() => {
  document.documentElement.removeAttribute('data-ag-cs-perf-mode')
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('crystal renderer lifetime', () => {
  function fixture() {
    const parent = document.createElement('div')
    const canvas = document.createElement('canvas')
    canvas.style.display = 'inline-block'
    parent.appendChild(canvas)
    document.body.appendChild(parent)
    const rect = vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 220, bottom: 28, width: 220, height: 28, toJSON: () => ({}),
    })
    let receive: ResizeObserverCallback | undefined
    const observer = { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() }
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { receive = callback }
      observe = observer.observe
      unobserve = observer.unobserve
      disconnect = observer.disconnect
    })
    const gl = createMockGl()
    const context = createMock2D()
    const getContext = vi.spyOn(canvas, 'getContext').mockImplementation(((kind: string) => kind === 'webgl2' ? gl : null) as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => context) as never)
    const listeners = vi.spyOn(canvas, 'addEventListener')
    const removeListener = vi.spyOn(canvas, 'removeEventListener')
    const getState = vi.fn(() => ({ isDark: true, hideLock: true, fillRatio: 1, reduceMotion: false }))
    return {
      parent, canvas, gl, context, rect, observer, getContext, getState, removeListener,
      resize: (target: Element = canvas, width = 1000, height = 1000) => {
        receive?.([{ target, contentRect: { width, height } } as ResizeObserverEntry], observer)
      },
      restore: () => {
        const callback = listeners.mock.calls.find(([name]) => name === 'webglcontextrestored')?.[1] as EventListener
        callback(new Event('webglcontextrestored'))
      },
    }
  }

  it('submits the pinned beta.10 shaders and updates all four spectrum stops independently of the lock and fill', () => {
    const f = fixture()
    const state = { accentTone: 'follow', hideLock: false, fillRatio: 0.5, reduceMotion: false }
    const handle = mountCrystalPrismBar(f.canvas, { getState: () => state })!
    // Hash the actual shaderSource inputs from blob 801e1fed, without JS delimiters.
    expect(f.gl.shaderSource.mock.calls.map(([, src]) => createHash('sha256').update(src).digest('hex'))).toEqual([
      'fec682532edc172f1d7401d7f86bfcf251ab7a4e0d80a4cc4c013192233aa4a7',
      '393e3bd892a701b16ee5f614fdb08b7b07386805cf3a37a29428c75c5b8e7247',
    ])
    for (const [code, tone] of ['follow', 'warm', 'cobalt', 'iris', 'amber', 'mono'].entries()) {
      state.accentTone = tone
      expect(handle.step()).toBe(true)
      expect(f.gl.uniform1f).toHaveBeenCalledWith('u_accent', code)
      expect(f.gl.uniform3f.mock.calls.slice(-4).map(([name]) => name)).toEqual(['u_sp0', 'u_sp1', 'u_sp2', 'u_sp3'])
    }
    expect(f.gl.uniform3f.mock.calls.slice(-4)).toEqual([
      ['u_sp0', 0.76, 0.8, 0.865], ['u_sp1', 0.8317, 0.8617, 0.9133],
      ['u_sp2', 0.9033, 0.9233, 0.9617], ['u_sp3', 0.975, 0.985, 1.01],
    ])
    expect(f.gl.uniform1f).toHaveBeenCalledWith('u_reduce', 0)
    state.hideLock = true
    handle.step()
    expect(f.gl.uniform1f).toHaveBeenCalledWith('u_reduce', 2.5)
    state.reduceMotion = true
    handle.step()
    expect(f.gl.uniform1f).toHaveBeenCalledWith('u_reduce', 4.5)
    handle.dispose()
  })

  it.each([
    ['performance', false, 'low-power', 220, 28],
    ['balanced', false, 'default', 330, 42],
    ['quality', true, 'default', 330, 42],
  ] as const)('uses the %s context and crystal density limit on both surfaces', (mode, antialias, powerPreference, w, h) => {
    document.documentElement.dataset.agCsPerfMode = mode
    vi.stubGlobal('devicePixelRatio', 3)
    const f = fixture()
    const handle = mountCrystalPrismBar(f.canvas)!
    expect(f.getContext).toHaveBeenCalledWith('webgl2', expect.objectContaining({ antialias, powerPreference, preserveDrawingBuffer: false }))
    handle.step()
    expect(f.gl.viewport).toHaveBeenCalledWith(0, 0, w, h)
    f.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    handle.step()
    const sibling = f.parent.querySelector<HTMLCanvasElement>('canvas[data-orch-crystal-fallback]')!
    expect([sibling.width, sibling.height]).toEqual([w, h])
    document.documentElement.dataset.agCsPerfMode = 'performance'
    f.restore()
    handle.step()
    expect(f.getContext).toHaveBeenLastCalledWith('webgl2', expect.objectContaining({ antialias: false, powerPreference: 'low-power' }))
    expect(f.gl.viewport).toHaveBeenLastCalledWith(0, 0, 220, 28)
    handle.dispose()
  })

  it('keeps the actual WebGL liquid split moving even at the inset maximum, but sleeps when motion is off', () => {
    const f = fixture()
    const state = { hideLock: true, reduceMotion: false, ambientIntensity: 1 }
    const handle = mountCrystalPrismBar(f.canvas, { getState: width => ({ ...state, fillRatio: (width - 14) / width }) })!
    for (let i = 0; i < 30; i++) handle.step(0.05)
    expect(f.gl.uniform1f).toHaveBeenCalledWith('u_reduce', 2 + 206 / 220)
    expect(handle.isIdle()).toBe(false)
    expect(handle.isMotionHot()).toBe(true)
    expect(handle.getDebugState().drawCount).toBeGreaterThanOrEqual(29)
    state.reduceMotion = true
    handle.step(0.05)
    expect(handle.isIdle()).toBe(true)
    state.reduceMotion = false
    state.ambientIntensity = 0
    handle.step(0.05)
    expect(handle.isIdle()).toBe(true)
    handle.dispose()
  })

  it('reuses the translated spot and sweep, rebuilding only the vertical gradients on theme or height changes', () => {
    const f = fixture()
    const translate = vi.fn()
    Object.assign(f.context, { translate })
    f.getContext.mockImplementation(((kind: string) => kind === '2d' ? f.context : null) as never)
    const state = { hideLock: true, fillRatio: 0.5, isDark: true }
    const handle = mountCrystalPrismBar(f.canvas, { getState: () => state, force2D: true })!
    handle.setPointerClient(60, 14)
    handle.wake()
    handle.step(0.05)
    expect(f.context.createLinearGradient).toHaveBeenCalledWith(-16, 0, 16, 0)
    expect(f.context.createRadialGradient).toHaveBeenCalledWith(0, 0, 0, 0, 0, 70)
    expect(f.context.roundRect).toHaveBeenLastCalledWith(1.25, 1.25, 217.5, 25.5, 12.75)
    expect(f.context.strokeStyle).toBe('rgba(225, 235, 250, 0.20)')
    expect(f.context.createLinearGradient.mock.results.at(-1)?.value.addColorStop).toHaveBeenCalledWith(0.22, 'rgba(255,255,255,.28)')
    handle.setPointerClient(90, 10)
    handle.step(0.05)
    expect(translate).toHaveBeenCalledWith(90, 10)
    expect(f.context.fillRect).toHaveBeenCalledWith(-90, -10, 220, 28)
    f.resize(f.canvas, 240, 28)
    expect(f.context.fillRect).toHaveBeenCalledWith(120, 0, 120, 28)
    expect(f.context.createLinearGradient).toHaveBeenCalledTimes(4)
    state.isDark = false
    handle.step(0.05)
    expect(f.context.createLinearGradient).toHaveBeenCalledTimes(7)
    expect(f.context.createLinearGradient.mock.results.at(-1)?.value.addColorStop).toHaveBeenCalledWith(0.22, 'rgba(255,255,255,.24)')
    expect(f.context.strokeStyle).toBe('rgba(112, 122, 138, 0.65)')
    f.resize(f.canvas, 240, 32)
    expect(f.context.createLinearGradient).toHaveBeenCalledTimes(10)
    expect(f.context.createRadialGradient).toHaveBeenCalledTimes(1)
    handle.dispose()
  })

  it('reuses the pointer origin across bursts, then remeasures on geometry invalidation and after 350ms', () => {
    const f = fixture()
    const handle = mountCrystalPrismBar(f.canvas)!
    for (let x = 0; x <= 110; x++) handle.setPointerClient(x, 14)
    handle.step(0.05)
    expect(f.rect).toHaveBeenCalledTimes(1)
    expect(f.gl.uniform2f).toHaveBeenCalledWith('u_pointer', 0, 0)
    f.rect.mockReturnValue(new DOMRect(20, 4, 220, 28))
    window.dispatchEvent(new Event('ag-prism-composer-geom-dirty'))
    for (let i = 0; i < 6; i++) handle.step(0.05)
    expect(f.rect).toHaveBeenCalledTimes(2)
    expect(f.gl.uniform2f).toHaveBeenCalledWith('u_pointer', -20, 4)
    handle.step(0.06)
    expect(f.rect).toHaveBeenCalledTimes(3)
    f.rect.mockReturnValue(new DOMRect(30, 4, 220, 28))
    f.resize(f.parent, 600, 400)
    handle.step()
    expect(f.gl.uniform2f).toHaveBeenCalledWith('u_pointer', -30, 4)
    expect(handle.getDebugState().width).toBe(220)
    handle.dispose()
  })

  it('distinguishes glint-only frames, clearing, hot motion and a quiet full track at fixed times', () => {
    const f = fixture()
    const handle = mountCrystalPrismBar(f.canvas, { getState: f.getState })!
    for (let i = 0; i < 14; i++) handle.step(0.05) // 0.25 + 0.70 = 0.95 s
    expect(handle.isIdle()).toBe(false)
    expect(handle.isMotionHot()).toBe(false)
    expect(handle.step(0.05)).toBe(true) // 1.00 s: last visible glint is cleared
    expect(handle.isIdle()).toBe(true)
    expect(handle.step(0.05)).toBe(false)
    for (let i = 0; i < 4; i++) handle.step(0.05) // 1.25 s: another peak begins
    expect(handle.isIdle()).toBe(false)
    expect(handle.isMotionHot()).toBe(false)
    handle.wake()
    expect(handle.isMotionHot()).toBe(true)
    handle.dispose()
    expect(handle.isMotionHot()).toBe(false)
  })

  it('caches a resize without drawing until the owner allows painting again', () => {
    const f = fixture()
    let open = true
    const handle = mountCrystalPrismBar(f.canvas, { getState: f.getState, canPaintOnResize: () => open })!
    handle.step()
    open = false
    f.resize(f.canvas, 310, 28)
    expect(f.getState).toHaveBeenCalledTimes(1)
    expect(f.gl.drawArrays).toHaveBeenCalledTimes(1)
    open = true
    expect(handle.step()).toBe(true)
    expect(handle.getDebugState().width).toBe(310)
    f.resize(f.canvas, 340, 28)
    expect(handle.getDebugState().width).toBe(340)
    handle.dispose()
  })

  it('sizes and tracks the visible sibling after context loss instead of the hidden primary', () => {
    const f = fixture()
    const handle = mountCrystalPrismBar(f.canvas, { getState: f.getState })!
    handle.step()
    f.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    const sibling = f.parent.querySelector<HTMLCanvasElement>('canvas[data-orch-crystal-fallback]')!
    vi.spyOn(sibling, 'getBoundingClientRect').mockReturnValue({
      x: 40, y: 10, left: 40, top: 10, right: 360, bottom: 40, width: 320, height: 30, toJSON: () => ({}),
    })
    f.resize(sibling, 320, 30)
    expect([sibling.width, sibling.height]).toEqual([320, 30])
    const draws = handle.getDebugState().drawCount
    f.resize(f.canvas, 0, 0)
    expect(handle.getDebugState().drawCount).toBe(draws)
    handle.setPointerClient(200, 25)
    expect(handle.step()).toBe(true)
    expect([sibling.width, sibling.height]).toEqual([320, 30])
    expect(handle.getDebugState().proximityFactor).toBeGreaterThan(0)
    expect(f.context.clearRect).toHaveBeenCalled()
    expect(f.observer.unobserve).toHaveBeenCalledWith(f.canvas)
    expect(f.observer.observe).toHaveBeenCalledWith(sibling)
    f.restore()
    f.resize(sibling, 0, 0)
    f.resize(f.canvas, 220, 28)
    expect(handle.step()).toBe(true)
    expect(handle.getDebugState()).toMatchObject({ rendererMode: 'webgl2', width: 220, height: 28 })
    expect(f.observer.unobserve).toHaveBeenCalledWith(sibling)
    expect(f.observer.observe).toHaveBeenLastCalledWith(f.canvas)
    handle.dispose()
  })

  it('measures the visible fallback without ResizeObserver', () => {
    const f = fixture()
    vi.stubGlobal('ResizeObserver', undefined)
    const handle = mountCrystalPrismBar(f.canvas, { getState: f.getState })!
    handle.step()
    f.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    const sibling = f.parent.querySelector<HTMLCanvasElement>('canvas[data-orch-crystal-fallback]')!
    vi.spyOn(sibling, 'getBoundingClientRect').mockReturnValue({
      x: 40, y: 10, left: 40, top: 10, right: 360, bottom: 40, width: 320, height: 30, toJSON: () => ({}),
    })
    f.rect.mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) })
    handle.setPointerClient(200, 25)
    expect(handle.step()).toBe(true)
    expect([sibling.width, sibling.height]).toEqual([320, 30])
    expect(handle.getDebugState().proximityFactor).toBeGreaterThan(0)
    handle.dispose()
  })

  it('makes disposal terminal before any later owner reads, draws, pointer reads or wakes', () => {
    const f = fixture()
    const handle = mountCrystalPrismBar(f.canvas, { getState: f.getState })!
    handle.step()
    handle.dispose()
    const counts = { state: f.getState.mock.calls.length, rect: f.rect.mock.calls.length, context: f.getContext.mock.calls.length }
    const stopped = handle.getDebugState()
    f.resize()
    handle.wake()
    handle.invalidate()
    handle.setReduceMotion(true)
    handle.setPointerClient(100, 14)
    f.restore()
    expect(handle.step()).toBe(false)
    expect(f.getState).toHaveBeenCalledTimes(counts.state)
    expect(f.rect).toHaveBeenCalledTimes(counts.rect)
    expect(f.getContext).toHaveBeenCalledTimes(counts.context)
    expect(handle.getDebugState()).toEqual(stopped)
    expect(stopped).toMatchObject({ idle: true, waking: false, activeGlints: 0, zeroCopy: false })
    expect(f.observer.disconnect).toHaveBeenCalledTimes(1)
    expect(f.removeListener.mock.calls.map(([name]) => name)).toEqual(['webglcontextlost', 'webglcontextrestored'])
  })

  it.each(['webgl2', '2d', 'sibling'])('releases %s backing storage and restores the borrowed canvas display', (mode) => {
    const f = fixture()
    f.canvas.style.setProperty('display', 'inline-block', 'important')
    if (mode === '2d') f.getContext.mockImplementation(((kind: string) => kind === '2d' ? f.context : null) as never)
    const handle = mountCrystalPrismBar(f.canvas)!
    handle.step()
    let sibling: HTMLCanvasElement | null = null
    if (mode === 'sibling') {
      f.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
      handle.step()
      sibling = f.parent.querySelector('canvas[data-orch-crystal-fallback]')!
      expect(sibling.width).toBeGreaterThan(0)
    }
    expect(f.canvas.width).toBeGreaterThan(0)
    handle.dispose()
    expect([f.canvas.width, f.canvas.height]).toEqual([0, 0])
    expect(f.canvas.style.display).toBe('inline-block')
    expect(f.canvas.style.getPropertyPriority('display')).toBe('important')
    if (sibling !== null) {
      expect([sibling.width, sibling.height]).toEqual([0, 0])
      expect(sibling.isConnected).toBe(false)
    }
    handle.dispose()
    expect(f.observer.disconnect).toHaveBeenCalledTimes(1)
  })

  it.each(['program', 'buffer', 'observer'])('finishes independent cleanup when %s cleanup throws', (failure) => {
    const f = fixture()
    const loseContext = vi.fn()
    vi.mocked(f.gl.getExtension).mockReturnValue({ loseContext })
    if (failure === 'program') vi.mocked(f.gl.deleteProgram).mockImplementation(() => { throw new Error('lost program') })
    if (failure === 'buffer') vi.mocked(f.gl.deleteBuffer).mockImplementation(() => { throw new Error('lost buffer') })
    if (failure === 'observer') f.observer.disconnect.mockImplementation(() => { throw new Error('observer detached') })
    const handle = mountCrystalPrismBar(f.canvas)!
    handle.step()
    expect(() => { handle.dispose() }).not.toThrow()
    expect(f.gl.deleteProgram).toHaveBeenCalledTimes(1)
    expect(f.gl.deleteBuffer).toHaveBeenCalledTimes(1)
    expect(loseContext).toHaveBeenCalledTimes(1)
    expect(f.removeListener).toHaveBeenCalledTimes(2)
    expect([f.canvas.width, f.canvas.height]).toEqual([0, 0])
    handle.dispose()
    expect(loseContext).toHaveBeenCalledTimes(1)
  })

  it('rejects a null GL buffer, deletes its incomplete program and uses the existing sibling 2D renderer', () => {
    const f = fixture()
    vi.mocked(f.gl.createBuffer).mockReturnValue(null)
    const handle = mountCrystalPrismBar(f.canvas)!
    expect(handle.getDebugState().rendererMode).toBe('2d')
    expect(f.gl.bindBuffer).not.toHaveBeenCalled()
    expect(f.gl.deleteProgram).toHaveBeenCalledTimes(1)
    expect(handle.step()).toBe(true)
    expect(f.context.clearRect).toHaveBeenCalled()
    expect(f.gl.drawArrays).not.toHaveBeenCalled()
    handle.dispose()
  })

  it.each(['getContext', 'createBuffer', 'nullBuffer', 'uniforms'])('keeps the working 2D fallback through failed %s restoration and later recovers GL', (failure) => {
    const f = fixture()
    const handle = mountCrystalPrismBar(f.canvas)!
    handle.step()
    f.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    const sibling = f.parent.querySelector<HTMLCanvasElement>('canvas[data-orch-crystal-fallback]')!
    handle.step()
    const nextGl = createMockGl()
    if (failure === 'createBuffer') vi.mocked(nextGl.createBuffer).mockImplementation(() => { throw new Error('restore buffer failed') })
    if (failure === 'nullBuffer') vi.mocked(nextGl.createBuffer).mockReturnValue(null)
    if (failure === 'uniforms') vi.mocked(nextGl.getUniformLocation).mockImplementation(() => { throw new Error('restore uniform failed') })
    f.getContext.mockImplementation(((kind: string) => {
      if (kind !== 'webgl2') return null
      if (failure === 'getContext') throw new Error('restore unavailable')
      return nextGl
    }) as never)
    expect(() => { f.restore() }).not.toThrow()
    expect(handle.getDebugState().rendererMode).toBe('2d')
    handle.invalidate()
    expect(handle.step()).toBe(true)
    expect(sibling.isConnected).toBe(true)
    if (failure !== 'getContext') expect(nextGl.deleteProgram).toHaveBeenCalledTimes(1)
    if (failure === 'uniforms') expect(nextGl.deleteBuffer).toHaveBeenCalledTimes(1)
    const good = createMockGl()
    f.getContext.mockImplementation(((kind: string) => kind === 'webgl2' ? good : null) as never)
    f.restore()
    expect(handle.getDebugState().rendererMode).toBe('webgl2')
    expect(handle.step()).toBe(true)
    expect(good.drawArrays).toHaveBeenCalledTimes(1)
    expect([sibling.width, sibling.height]).toEqual([0, 0])
    expect(sibling.isConnected).toBe(false)
    expect(f.canvas.style.display).toBe('inline-block')
    handle.dispose()
  })

  it('removes a failed sibling and observer instead of leaving a hidden canvas when no context can mount', () => {
    const f = fixture()
    f.getContext.mockReturnValue(null)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    expect(mountCrystalPrismBar(f.canvas)).toBeNull()
    expect(f.parent.querySelectorAll('canvas')).toHaveLength(1)
    expect(f.canvas.style.display).toBe('inline-block')
    expect([f.canvas.width, f.canvas.height]).toEqual([0, 0])
    expect(f.observer.disconnect).toHaveBeenCalledTimes(1)
  })

  it('cannot draw if its owner disposes it while supplying the frame state', () => {
    const f = fixture()
    let handle: ReturnType<typeof mountCrystalPrismBar> = null
    const getState = vi.fn(() => {
      handle?.dispose()
      return { isDark: true }
    })
    handle = mountCrystalPrismBar(f.canvas, { getState })!
    expect(handle.step()).toBe(false)
    expect(handle.step()).toBe(false)
    expect(getState).toHaveBeenCalledTimes(1)
    expect(f.gl.drawArrays).not.toHaveBeenCalled()
    expect(handle.getDebugState().drawCount).toBe(0)
  })

  it('retains force2D and tolerates a throwing primary 2D getter with an available sibling', () => {
    const f = fixture()
    f.getContext.mockImplementation((() => { throw new Error('primary context unavailable') }) as never)
    const handle = mountCrystalPrismBar(f.canvas, { force2D: true })!
    expect(handle.getDebugState().rendererMode).toBe('2d')
    expect(handle.step()).toBe(true)
    const reads = f.getContext.mock.calls.length
    f.restore()
    expect(f.getContext).toHaveBeenCalledTimes(reads)
    expect(handle.getDebugState().rendererMode).toBe('2d')
    handle.dispose()
  })

  it.each(['shaderSource', 'linkProgram'] as const)('releases partial GL objects when %s throws during initialization', (failure) => {
    const f = fixture()
    vi.mocked(f.gl[failure]).mockImplementation(() => { throw new Error('context setup failed') })
    const handle = mountCrystalPrismBar(f.canvas)!
    expect(handle.getDebugState().rendererMode).toBe('2d')
    expect(f.gl.deleteShader).toHaveBeenCalledTimes(failure === 'shaderSource' ? 1 : 2)
    expect(f.gl.deleteProgram).toHaveBeenCalledTimes(failure === 'shaderSource' ? 0 : 1)
    expect(handle.step()).toBe(true)
    handle.dispose()
  })
})

describe('model glyph observer hot path', () => {
  it('does not run a full model scan for incremental conversation-body updates', async () => {
    document.body.innerHTML = '<main data-conversation-content><div data-assistant-markdown><p>Existing response</p></div></main><div data-model-selector-root><button data-testid="model-selector-trigger" data-model-id="deepseek-v4-flash"></button></div>'
    const controller = new ModelGlyphController(document)
    controller.attach()
    const sync = vi.spyOn(controller, 'syncAll')
    const transcript = document.querySelector('[data-assistant-markdown]')!
    for (let index = 0; index < 40; index += 1) {
      const chunk = document.createElement('span')
      chunk.textContent = ` streamed ${index}`
      transcript.append(chunk)
    }
    await Promise.resolve()
    expect(sync).not.toHaveBeenCalled()

    const composer = document.createElement('div')
    composer.setAttribute('data-composer-card', '')
    const model = document.createElement('button')
    model.setAttribute('data-slot', 'conversation.input.model')
    model.setAttribute('data-model-id', 'deepseek-v4-flash')
    composer.append(model)
    document.body.append(composer)
    await Promise.resolve()
    expect(sync).toHaveBeenCalledOnce()
    controller.destroy()
  })
})

function createMock2D() {
  const grad = { addColorStop: vi.fn() }
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    roundRect: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    setTransform: vi.fn(),
    createLinearGradient: vi.fn(() => grad),
    createRadialGradient: vi.fn(() => grad),
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
  }
}

function createMockGl(failProgram = false) {
  return {
    VERTEX_SHADER: 0x8B31,
    FRAGMENT_SHADER: 0x8B30,
    COMPILE_STATUS: 0x8B81,
    LINK_STATUS: 0x8B82,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88E4,
    FLOAT: 0x1406,
    COLOR_BUFFER_BIT: 0x4000,
    TRIANGLE_STRIP: 0x0005,
    createShader: vi.fn(() => ({})),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => true),
    deleteShader: vi.fn(),
    createProgram: vi.fn(() => (failProgram ? null : {})),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => true),
    deleteProgram: vi.fn(),
    createBuffer: vi.fn<() => WebGLBuffer | null>(() => ({})),
    deleteBuffer: vi.fn(),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    getUniformLocation: vi.fn((_program: unknown, name: string) => name),
    viewport: vi.fn(),
    clearColor: vi.fn(),
    clear: vi.fn(),
    useProgram: vi.fn(),
    uniform1f: vi.fn(),
    uniform2f: vi.fn(),
    uniform3f: vi.fn(),
    uniform4f: vi.fn(),
    drawArrays: vi.fn(),
    getExtension: vi.fn(() => ({ loseContext: vi.fn() })),
  }
}

describe('Feature #18 model-glyphs (R2 zero-crab, pure createElementNS)', () => {
  it('classifies DeepSeek, OpenAI, Gemini, Antigravity, and Zcode without any claude brand', () => {
    expect(parseModelBrandAndTier('DeepSeek-V4-Flash', 'high')).toEqual({
      brand: 'deepseek',
      tier: 'high',
      isOrchestrator: false,
    })
    expect(parseModelBrandAndTier('DeepSeek-V4-Pro', 'max')).toEqual({
      brand: 'deepseek',
      tier: 'xhigh',
      isOrchestrator: false,
    })
    expect(parseModelBrandAndTier('GPT-4o', 'low')).toEqual({
      brand: 'openai',
      tier: 'low',
      isOrchestrator: false,
    })
    expect(parseModelBrandAndTier('Gemini 2.5 Pro', 'medium')).toEqual({
      brand: 'gemini',
      tier: 'medium',
      isOrchestrator: false,
    })
    expect(parseModelBrandAndTier('Orchestrator')).toEqual({
      brand: 'antigravity',
      tier: 'auto',
      isOrchestrator: true,
    })
    expect(parseModelBrandAndTier('ZCode GLM', 'fixed')).toEqual({
      brand: 'zcode',
      tier: 'fixed',
      isOrchestrator: false,
    })
    expect(parseModelBrandAndTier('DeepSeek (超高)')).toEqual({
      brand: 'deepseek',
      tier: 'xhigh',
      isOrchestrator: false,
    })
    expect(parseModelBrandAndTier('DeepSeek (中等)')).toEqual({
      brand: 'deepseek',
      tier: 'medium',
      isOrchestrator: false,
    })
    expect(parseModelBrandAndTier('DeepSeek (低思考)')).toEqual({
      brand: 'deepseek',
      tier: 'low',
      isOrchestrator: false,
    })
    expect(parseModelBrandAndTier('Orchestrator (自动)')).toEqual({
      brand: 'antigravity',
      tier: 'auto',
      isOrchestrator: true,
    })
    expect(parseModelBrandAndTier('DeepSeek (高)')).toEqual({
      brand: 'deepseek',
      tier: 'high',
      isOrchestrator: false,
    })
    expect(parseModelBrandAndTier('Model', 'off')).toEqual({
      brand: 'deepseek',
      tier: 'low',
      isOrchestrator: false,
    })
  })

  it('builds pure createElementNS SVGs and syncs glyphs onto ModelSelect trigger & rows', async () => {
    const svg = createModelGlyphSvgElement(document, 'deepseek', 'fixed', { isMono: false })
    expect(svg.tagName.toLowerCase()).toBe('svg')
    expect(svg.querySelector('.ag-cs-glyph-lock')).not.toBeNull()

    const xhighSvg = createModelGlyphSvgElement(document, 'deepseek', 'xhigh', { isMono: true })
    expect(xhighSvg.querySelector('.ag-cs-glyph-orbit')).not.toBeNull()

    const geminiSvg = createModelGlyphSvgElement(document, 'gemini', 'high')
    expect(geminiSvg.querySelector('.ag-cs-glyph-core')?.getAttribute('r')).toBe('2.7')

    const rowSvg = createModelGlyphSvgElement(document, 'antigravity', 'auto', { isRow: true, isSelected: true })
    expect(rowSvg.getAttribute('width')).toBe('15')

    const origRaf = globalThis.requestAnimationFrame
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      cb(16)
      return 1
    })

    const root = document.createElement('div')
    root.setAttribute('data-model-selector-root', '')
    const trig = document.createElement('button')
    trig.setAttribute('data-testid', 'model-selector-trigger')
    trig.setAttribute('data-model-id', 'deepseek-v4-flash')
    trig.setAttribute('data-effort-id', 'high')
    const lbl = document.createElement('span')
    lbl.setAttribute('data-model-label', '')
    lbl.textContent = 'DeepSeek-V4-Flash'
    trig.appendChild(lbl)

    const panel = document.createElement('div')
    panel.setAttribute('data-model-selector-panel', '')
    const opt1 = document.createElement('button')
    opt1.setAttribute('data-model-option', '')
    opt1.setAttribute('data-model-id', 'deepseek-v4-flash')
    opt1.setAttribute('data-selected', 'true')
    opt1.textContent = 'DeepSeek-V4-Flash'
    const opt2 = document.createElement('button')
    opt2.setAttribute('data-model-option', '')
    opt2.setAttribute('data-model-id', 'openai-o3')
    opt2.setAttribute('data-selected', 'false')
    opt2.textContent = 'o3'
    for (const option of [opt1, opt2]) {
      const indicator = document.createElement('span')
      indicator.setAttribute('data-model-indicator', '')
      option.appendChild(indicator)
    }
    panel.append(opt1, opt2)
    root.append(trig, panel)
    document.body.appendChild(root)

    const ctrl = new ModelGlyphController(document)
    ctrl.attach()
    const triggerGlyph = trig.querySelector('.ag-cs-model-glyph')
    expect(triggerGlyph?.getAttribute('data-brand')).toBe('deepseek')
    expect(triggerGlyph?.getAttribute('data-tier')).toBe('high')
    expect(opt1.querySelector('.ag-cs-panel-row-glyph')?.getAttribute('data-selected')).toBe('true')
    expect(opt2.querySelector('.ag-cs-panel-row-glyph')?.getAttribute('data-brand')).toBe('openai')
    expect(opt1.querySelector<HTMLSpanElement>('.ag-cs-panel-row-glyph')?.hidden).toBe(true)
    expect(opt2.querySelector<HTMLSpanElement>('.ag-cs-panel-row-glyph')?.hidden).toBe(false)

    // Change tier while staying on same mono mode to trigger pulse RAF
    trig.setAttribute('data-effort-id', 'xhigh')
    document.dispatchEvent(new CustomEvent('dsh:prism:model-state'))
    expect(trig.querySelector('.ag-cs-model-glyph')?.classList.contains('is-pulsing')).toBe(true)

    // MutationObserver reacts to attribute mutation on opt2 and skips internal glyph mutations
    opt2.setAttribute('data-selected', 'true')
    await Promise.resolve()
    expect(opt2.querySelector('.ag-cs-panel-row-glyph')?.getAttribute('data-selected')).toBe('true')
    expect(opt2.querySelector<HTMLSpanElement>('.ag-cs-panel-row-glyph')?.hidden).toBe(true)

    // Trigger without [data-model-label] and empty attrs
    const bareTrig = document.createElement('button')
    bareTrig.setAttribute('data-testid', 'model-selector-trigger')
    root.appendChild(bareTrig)
    ctrl.syncAll()
    expect(bareTrig.querySelector('.ag-cs-model-glyph')).not.toBeNull()

    const bareOpt = document.createElement('button')
    bareOpt.setAttribute('data-model-option', '')
    bareOpt.textContent = 'DeepSeek'
    panel.appendChild(bareOpt)
    ctrl.syncAll()
    expect(bareOpt.querySelector('.ag-cs-panel-row-glyph')).toBeNull()

    // Switch to mono mode and update effort
    trig.setAttribute('data-effort-id', 'max')
    ctrl.configure({ enabled: true, composerRestyle: true, accentTone: 'mono', reduceMotion: false })
    expect(trig.querySelector('.ag-cs-model-glyph')?.getAttribute('data-mono')).toBe('1')
    expect(trig.querySelector('.ag-cs-model-glyph')?.getAttribute('data-tier')).toBe('xhigh')

    // Disable removes all glyphs
    ctrl.configure({ enabled: false, composerRestyle: true, accentTone: 'follow', reduceMotion: false })
    expect(document.querySelectorAll('.ag-cs-model-glyph').length).toBe(0)
    ctrl.destroy()
    globalThis.requestAnimationFrame = origRaf
  })

  it('uses the native indicator seat and leaves command and completion listboxes untouched', () => {
    document.body.innerHTML = `
      <div data-model-selector-panel><button data-model-option data-model-id="openai-o3">
        <span>o3</span><span data-model-indicator></span>
      </button></div>
      <div role="listbox"><button role="option">/model</button><button role="option">@file.ts</button></div>`
    const row = document.querySelector('[data-model-option]')!
    const copy = row.firstElementChild
    const indicator = row.lastElementChild!
    const listbox = document.querySelector('[role="listbox"]')!
    const before = listbox.outerHTML
    const ctrl = new ModelGlyphController(document)
    try {
      ctrl.attach()
      expect(row.children).toHaveLength(2)
      expect(row.firstElementChild).toBe(copy)
      expect(indicator.querySelector('.ag-cs-panel-row-glyph')).not.toBeNull()
      expect(listbox.outerHTML).toBe(before)
      ctrl.syncAll()
      expect(indicator.children).toHaveLength(1)
    } finally {
      ctrl.destroy()
    }
    expect(indicator.children).toHaveLength(0)
    expect(listbox.outerHTML).toBe(before)
  })
})

describe('Feature #18 crystal-prism-bar (WebGL2 + Sibling-2D fallback)', () => {
  it('computes accent codes, 105px proximity curve, and deterministic glints', () => {
    expect(PROXIMITY_RADIUS_PX).toBe(105)
    expect(resolveCrystalAccentCode()).toBe(0)
    expect(resolveCrystalAccentCode('monochrome')).toBe(5)
    expect(resolveCrystalAccentCode('mono')).toBe(5)
    expect(resolveCrystalAccentCode('amber')).toBe(4)
    expect(resolveCrystalAccentCode('iris')).toBe(3)
    expect(resolveCrystalAccentCode('cobalt')).toBe(2)
    expect(resolveCrystalAccentCode('alabaster')).toBe(1)
    expect(resolveCrystalAccentCode('warm')).toBe(1)
    expect(resolveCrystalAccentCode(' Claude ')).toBe(1)
    expect(resolveCrystalAccentCode('follow')).toBe(0)

    expect(computeProximityFactor(-9999, 0, 200, 28)).toBe(0)
    expect(computeProximityFactor(Number.NaN, 0, 200, 28)).toBe(0)
    expect(computeProximityFactor(0, 0, 0, 0, 0)).toBeGreaterThan(0.99)
    expect(computeProximityFactor(100, 14, 200, 28)).toBe(1)
    expect(computeProximityFactor(100, 200, 200, 28)).toBe(0)
    const mid = computeProximityFactor(100, 14 + 52, 200, 28)
    expect(mid).toBeGreaterThan(0)
    expect(mid).toBeLessThan(1)

    const reducedGlints = evaluateDeterministicGlints(1.5, true)
    expect(reducedGlints).toHaveLength(4)
    expect(reducedGlints[1]!.intensity).toBe(0.42)
    const zeroGlints = evaluateDeterministicGlints(0, false)
    expect(zeroGlints).toHaveLength(4)
    expect(evaluateDeterministicGlints(Number.NaN)).toEqual(zeroGlints)
    const liveGlints = evaluateDeterministicGlints(1.5, false)
    expect(liveGlints).toHaveLength(4)
  })

  it('mounts WebGL2, handles sibling-2D fallback on createProgram===null and context lost/restored', () => {
    const origRo = globalThis.ResizeObserver
    const roCbRef: { current: ResizeObserverCallback | null } = { current: null }
    globalThis.ResizeObserver = class MockRO {
      constructor(cb: ResizeObserverCallback) { roCbRef.current = cb }
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }

    const parent = document.createElement('div')
    const canvas = document.createElement('canvas')
    canvas.getBoundingClientRect = () => ({
      left: 0, top: 0, width: 220, height: 28, right: 220, bottom: 28, x: 0, y: 0, toJSON: () => ({}),
    })
    parent.appendChild(canvas)
    document.body.appendChild(parent)

    const mockGl = createMockGl(false)
    const mock2d = createMock2D()
    let failNextGl = false
    canvas.getContext = ((kind: string) => {
      if (kind === 'webgl2') return failNextGl ? createMockGl(true) : mockGl
      // Simulate Chromium returning null for 2d on a webgl2-bound canvas
      return null
    }) as never

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => mock2d) as never)

    let cIsDark = true
    let cAccent: 'cobalt' | 'mono' | 'iris' | 'amber' | 'warm' | 'follow' = 'cobalt'
    let cHideLock = true
    let cFill = 0.65
    let cAmbient = 1

    const handle = mountCrystalPrismBar(canvas, {
      getState: () => ({
        isDark: cIsDark,
        prismStrength: 1,
        ambientIntensity: cAmbient,
        accentTone: cAccent,
        hideLock: cHideLock,
        fillRatio: cFill,
      }),
    })!
    expect(handle).not.toBeNull()
    expect(handle.getDebugState().rendererMode).toBe('webgl2')
    handle.wake()
    handle.setPointerClient(60, 14)
    for (let i = 0; i < 40; i += 1) {
      expect(handle.step(0.04)).toBeTypeOf('boolean')
    }

    // Context lost triggers sibling 2D canvas and exercises glints, fillRatio split, lock icon, and mono mode
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    expect(handle.getDebugState().rendererMode).toBe('2d')
    expect(parent.querySelector('canvas[data-orch-crystal-fallback="1"]')).not.toBeNull()
    handle.wake()
    for (let i = 0; i < 15; i += 1) {
      handle.step(0.05)
    }
    cIsDark = false
    cAccent = 'mono'
    cHideLock = false
    cFill = 0.5
    handle.step(0.05)
    cAmbient = 0
    handle.step(0.05)
    cAmbient = 1
    cAccent = 'amber'
    cHideLock = true
    handle.setPointerClient(-9999, -9999)
    handle.step(0.05)

    // Context restored restores WebGL2 and removes sibling canvas
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(handle.getDebugState().rendererMode).toBe('webgl2')
    expect(parent.querySelector('canvas[data-orch-crystal-fallback="1"]')).toBeNull()

    cHideLock = false
    cFill = -1
    roCbRef.current?.([{ contentRect: { width: 220, height: 28 } } as ResizeObserverEntry], {} as ResizeObserver)
    handle.setPointerClient(Number.NaN, Number.NaN)
    handle.setReduceMotion(true)
    handle.setReduceMotion(true)
    handle.invalidate()
    for (let i = 0; i < 20; i += 1) handle.step(0.05)
    expect(handle.step(0.016)).toBe(false)
    expect(handle.isIdle()).toBe(true)
    handle.dispose()

    // Direct 2D fallback when createProgram returns null + tiny rect skip
    failNextGl = true
    let tinyRect = false
    canvas.getBoundingClientRect = () => tinyRect
      ? ({ left: 0, top: 0, width: 4, height: 4, right: 4, bottom: 4, x: 0, y: 0, toJSON: () => ({}) })
      : ({ left: 0, top: 0, width: 220, height: 28, right: 220, bottom: 28, x: 0, y: 0, toJSON: () => ({}) })
    const fallbackHandle = mountCrystalPrismBar(canvas, {
      getState: () => ({ isDark: false, accentTone: 'iris', hideLock: false, fillRatio: -1, reduceMotion: true }),
    })!
    expect(fallbackHandle.getDebugState().rendererMode).toBe('2d')
    expect(fallbackHandle.step(0.016)).toBe(true)
    tinyRect = true
    roCbRef.current?.([{ contentRect: { width: 4, height: 4 } } as ResizeObserverEntry], {} as ResizeObserver)
    fallbackHandle.setPointerClient(10, 10)
    expect(fallbackHandle.step(0.016)).toBe(false)
    fallbackHandle.dispose()

    // Default options fallback on a 2D-capable canvas
    const optCanvas = document.createElement('canvas')
    optCanvas.getBoundingClientRect = () => ({
      left: 0, top: 0, width: 220, height: 28, right: 220, bottom: 28, x: 0, y: 0, toJSON: () => ({}),
    })
    optCanvas.getContext = ((kind: string) => (kind === '2d' ? mock2d : null)) as never
    const defaultOptHandle = mountCrystalPrismBar(optCanvas)!
    expect(defaultOptHandle.step(0.016)).toBe(true)
    defaultOptHandle.dispose()

    // Also test null when neither GL nor 2D canvas works anywhere
    canvas.getContext = (() => null) as never
    vi.restoreAllMocks()
    globalThis.ResizeObserver = origRo
    const deadCanvas = document.createElement('canvas')
    deadCanvas.width = 0
    deadCanvas.height = 0
    deadCanvas.getContext = (() => null) as never
    expect(mountCrystalPrismBar(deadCanvas)).toBeNull()
  })

  it('covers 2D splitX edges, WebGL2 compile failures, no-ResizeObserver, wake cancel, and non-reduced isIdle', () => {
    const origRo = globalThis.ResizeObserver
    const origDpr = window.devicePixelRatio
    try {
      // 1. No ResizeObserver: ignore stale backing pixels until the CSS box is visible.
      Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, value: undefined })
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 0 })

      const mock2d = createMock2D()
      const c2d = document.createElement('canvas')
      c2d.width = 200
      c2d.height = 24
      c2d.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) })
      c2d.getContext = ((kind: string) => (kind === '2d' ? mock2d : null)) as never

      let st2d = { isDark: true, hideLock: true, fillRatio: undefined as number | undefined, ambientIntensity: 1, reduceMotion: false, accentTone: 'cobalt' }
      const h2d = mountCrystalPrismBar(c2d, { force2D: true, getState: () => st2d })!
      expect(h2d.getDebugState().rendererMode).toBe('2d')
      expect(h2d.isIdle()).toBe(false) // !hasDrawnFrame
      expect(h2d.step()).toBe(false)
      expect(mock2d.clearRect).not.toHaveBeenCalled()

      // Sync pointer while ResizeObserver is undefined and rect has width >= 10, then 0
      h2d.setPointerClient(40, 12)
      c2d.getBoundingClientRect = () => ({
        left: 0, top: 0, width: 200, height: 24, right: 200, bottom: 24, x: 0, y: 0, toJSON: () => ({}),
      })
      h2d.setPointerClient(40, 12)
      expect(h2d.step(0)).toBe(true) // fillRatio defaults to 1 (splitX === cssW -> splitX < cssW false, splitX > 1 true)
      expect(h2d.step()).toBeTypeOf('boolean')

      // splitX = 0 (splitX < cssW true, splitX > 1 false) + non-reduced isIdle checks
      st2d = { isDark: false, hideLock: true, fillRatio: 0, ambientIntensity: 1, reduceMotion: false, accentTone: 'amber' }
      h2d.setPointerClient(-9999, -9999)
      for (let i = 0; i < 40; i += 1) h2d.step(0.05)
      expect(h2d.isMotionHot()).toBe(false) // the 2D split has no liquid shader
      for (let i = 0; i < 200 && !h2d.isIdle(); i++) h2d.step(0.05)
      expect(h2d.isIdle()).toBe(true)

      st2d = { isDark: false, hideLock: true, fillRatio: 1, ambientIntensity: 1, reduceMotion: false, accentTone: 'amber' }
      for (let i = 0; i < 40; i += 1) h2d.step(0.05)
      expect(h2d.isMotionHot()).toBe(false)

      // Wake cancelled by reduceMotion mid-wake, plus setReduceMotion(false)
      h2d.wake()
      st2d = { ...st2d, reduceMotion: true }
      h2d.step(0.02)
      h2d.wake() // ignored when reduceMotion === true
      h2d.setReduceMotion(false)
      h2d.dispose()

      // 2. WebGL2 compileCrystalProgram failure branches + getContext throw + null buffer + deleteProgram throw
      const throwCanvas = document.createElement('canvas')
      throwCanvas.getBoundingClientRect = () => ({
        left: 0, top: 0, width: 200, height: 24, right: 200, bottom: 24, x: 0, y: 0, toJSON: () => ({}),
      })
      throwCanvas.getContext = ((kind: string) => {
        if (kind === 'webgl2') throw new Error('gl disabled')
        return mock2d
      }) as never
      const hThrow = mountCrystalPrismBar(throwCanvas)!
      expect(hThrow.getDebugState().rendererMode).toBe('2d')
      hThrow.dispose()

      const mountFailGl = (mutateGl: (gl: Record<string, unknown>) => void) => {
        const gl = createMockGl(false) as unknown as Record<string, unknown>
        mutateGl(gl)
        const c = document.createElement('canvas')
        c.getBoundingClientRect = () => ({
          left: 0, top: 0, width: 200, height: 24, right: 200, bottom: 24, x: 0, y: 0, toJSON: () => ({}),
        })
        c.getContext = ((kind: string) => (kind === 'webgl2' ? gl : mock2d)) as never
        const h = mountCrystalPrismBar(c)!
        expect(h.getDebugState().rendererMode).toBe('2d')
        h.dispose()
      }
      mountFailGl((gl) => { gl.createShader = vi.fn(() => null) })
      mountFailGl((gl) => {
        let count = 0
        gl.createShader = vi.fn(() => { count += 1; return count === 1 ? {} : null })
      })
      mountFailGl((gl) => {
        let count = 0
        gl.createShader = vi.fn(() => { count += 1; return count === 1 ? null : {} })
      })
      mountFailGl((gl) => { gl.getShaderParameter = vi.fn(() => false) })
      mountFailGl((gl) => { gl.getProgramParameter = vi.fn(() => false) })

      // Valid GL, hideLock toggles, contextLost on attached + detached canvas, and deleteProgram throw
      const glWithCleanupFailure = createMockGl(false) as unknown as Record<string, unknown>
      glWithCleanupFailure.deleteProgram = vi.fn(() => { throw new Error('already lost') })
      const attachParent = document.createElement('div')
      const cAttached = document.createElement('canvas')
      attachParent.appendChild(cAttached)
      cAttached.getBoundingClientRect = () => ({
        left: 0, top: 0, width: 200, height: 24, right: 200, bottom: 24, x: 0, y: 0, toJSON: () => ({}),
      })
      cAttached.getContext = ((kind: string) => (kind === 'webgl2' ? glWithCleanupFailure : null)) as never
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => mock2d) as never)
      const hAttached = mountCrystalPrismBar(cAttached, {
        getState: () => ({ isDark: true, hideLock: false, fillRatio: 0.5, reduceMotion: false }),
      })!
      expect(hAttached.step(0.016)).toBe(true) // WebGL2 with hideLock:false, reduceMotion:false
      cAttached.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
      cAttached.dispatchEvent(new Event('webglcontextlost', { cancelable: true })) // hits ensureSibling2DContext ctx2d !== null
      hAttached.dispose()

      const cGl = document.createElement('canvas')
      cGl.getBoundingClientRect = () => ({
        left: 0, top: 0, width: 200, height: 24, right: 200, bottom: 24, x: 0, y: 0, toJSON: () => ({}),
      })
      let restoreMode: 'null' | 'bad' | 'ok' = 'ok'
      cGl.getContext = ((kind: string) => {
        if (kind === 'webgl2') {
          if (restoreMode === 'null') return null
          if (restoreMode === 'bad') return createMockGl(true)
          return glWithCleanupFailure
        }
        return null
      }) as never
      const hGl = mountCrystalPrismBar(cGl, {
        reduceMotion: true,
        getState: () => ({ isDark: true, hideLock: true, fillRatio: 0.5, reduceMotion: true }),
      })!
      expect(hGl.step(0.016)).toBe(true)
      // contextlost on detached canvas (parentElement === null -> ctx2d === null -> step skips 2D draw)
      cGl.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
      hGl.invalidate()
      hGl.step(0.016)
      // contextrestored when gl is null or fails init, then succeeds
      restoreMode = 'null'
      cGl.dispatchEvent(new Event('webglcontextrestored'))
      restoreMode = 'bad'
      cGl.dispatchEvent(new Event('webglcontextrestored'))
      restoreMode = 'ok'
      cGl.dispatchEvent(new Event('webglcontextrestored'))
      expect(hGl.getDebugState().rendererMode).toBe('webgl2')
      hGl.dispose()
    } finally {
      Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, value: origRo })
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: origDpr })
    }
  })
})
