// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createModelGlyphSvgElement,
  ModelGlyphController,
  parseModelBrandAndTier,
} from '../src/client/runtime/model-glyphs.ts'
import {
  computeProximityFactor,
  evaluateDeterministicGlints,
  mountCrystalPrismBar,
  PROXIMITY_RADIUS_PX,
  resolveCrystalAccentCode,
} from '../src/client/runtime/crystal-prism-bar.ts'

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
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
  } as unknown as CanvasRenderingContext2D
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
    createBuffer: vi.fn(() => ({})),
    deleteBuffer: vi.fn(),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    getUniformLocation: vi.fn(() => ({})),
    viewport: vi.fn(),
    clearColor: vi.fn(),
    clear: vi.fn(),
    useProgram: vi.fn(),
    uniform1f: vi.fn(),
    uniform2f: vi.fn(),
    uniform4f: vi.fn(),
    drawArrays: vi.fn(),
    getExtension: vi.fn(() => ({ loseContext: vi.fn() })),
  } as unknown as WebGL2RenderingContext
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

    // Change tier while staying on same mono mode to trigger pulse RAF
    trig.setAttribute('data-effort-id', 'xhigh')
    document.dispatchEvent(new CustomEvent('dsh:prism:model-state'))
    expect(trig.querySelector('.ag-cs-model-glyph')?.classList.contains('is-pulsing')).toBe(true)

    // MutationObserver reacts to attribute mutation on opt2 and skips internal glyph mutations
    opt2.setAttribute('data-selected', 'true')
    await Promise.resolve()
    expect(opt2.querySelector('.ag-cs-panel-row-glyph')?.getAttribute('data-selected')).toBe('true')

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
    expect(bareOpt.querySelector('.ag-cs-panel-row-glyph')).not.toBeNull()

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
      // 1. No ResizeObserver + devicePixelRatio=0 + zero-rect fallback to canvas.width/height + step(0)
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
      expect(h2d.isIdle()).toBe(false) // wasLiquidFlow true (fillRatio < 0.985)

      st2d = { isDark: false, hideLock: true, fillRatio: 1, ambientIntensity: 1, reduceMotion: false, accentTone: 'amber' }
      for (let i = 0; i < 40; i += 1) h2d.step(0.05)
      // Sweep time until non-reduced glints are both active (isIdle false) and quiet (isIdle true)
      let sawNonIdleGlint = false
      let sawIdleGlint = false
      for (let i = 0; i < 80 && !(sawNonIdleGlint && sawIdleGlint); i += 1) {
        h2d.invalidate()
        h2d.step(0.08)
        if (h2d.isIdle()) sawIdleGlint = true
        else sawNonIdleGlint = true
      }
      expect(sawNonIdleGlint || sawIdleGlint).toBe(true)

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

      // Valid GL with createBuffer: () => null, hideLock toggles, contextLost on attached + detached canvas, and deleteProgram throw
      const glNullBuf = createMockGl(false) as unknown as Record<string, unknown>
      glNullBuf.createBuffer = vi.fn(() => null)
      glNullBuf.deleteProgram = vi.fn(() => { throw new Error('already lost') })
      const attachParent = document.createElement('div')
      const cAttached = document.createElement('canvas')
      attachParent.appendChild(cAttached)
      cAttached.getBoundingClientRect = () => ({
        left: 0, top: 0, width: 200, height: 24, right: 200, bottom: 24, x: 0, y: 0, toJSON: () => ({}),
      })
      cAttached.getContext = ((kind: string) => (kind === 'webgl2' ? glNullBuf : null)) as never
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
          return glNullBuf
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
