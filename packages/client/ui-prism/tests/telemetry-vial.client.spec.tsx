// @vitest-environment jsdom
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import type { ConversationNode } from '@deepseek-ai/dsh-client-runtime/client'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createPrismStore } from '../src/client/store.ts'
import { PrismFrameClock, subscribePrismFrames } from '../src/client/runtime/frame-clock.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/shared/schema.ts'
import {
  createWaterVialPhysics,
  DEFAULT_VIAL_MAX_TOKENS,
  formatTickTokens,
  mountPhysicalWaterVial,
  WAVE_NODES,
} from '../src/client/runtime/vial-core.ts'
import {
  calcLayerRatios,
  computeTelemetryTier,
  deriveSessionTelemetry,
  formatResetEta,
  formatTelemetryTokens,
  formatTpsRate,
  formatTtftSeconds,
} from '../src/client/runtime/telemetry-core.ts'
import { deriveUsageSubagentSplit, UsageCollector } from '../src/client/runtime/usage-collector.ts'
import { PrismTelemetryBar, VIAL_MODE_STORAGE_KEY } from '../src/client/ui/PrismTelemetryBar.tsx'

afterEach(() => {
  cleanup()
  localStorage.clear()
  document.documentElement.removeAttribute('data-ag-cs-win-blur')
  delete (window as unknown as Record<string, unknown>).__agPulseExternalBridge
  delete (window as unknown as Record<string, unknown>).__agPulseRuntimeBridge
  delete (window as unknown as Record<string, unknown>).__agPulseInlineInstalled
})

function createMock2DContext(): CanvasRenderingContext2D {
  const grad = { addColorStop: vi.fn() }
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arcTo: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    fillText: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    setTransform: vi.fn(),
    drawImage: vi.fn(),
    createLinearGradient: vi.fn(() => grad),
    font: '',
    textBaseline: 'alphabetic',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
  } as unknown as CanvasRenderingContext2D
}

function createMockWebGL2(opts: { failProgram?: boolean; failShader?: boolean; failLink?: boolean } = {}) {
  const ctx = {
    VERTEX_SHADER: 0x8B31,
    FRAGMENT_SHADER: 0x8B30,
    COMPILE_STATUS: 0x8B81,
    LINK_STATUS: 0x8B82,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88E4,
    FLOAT: 0x1406,
    COLOR_BUFFER_BIT: 0x4000,
    TRIANGLE_STRIP: 0x0005,
    lost: false,
    createShader: vi.fn(() => (opts.failShader ? null : {})),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => !opts.failShader),
    deleteShader: vi.fn(),
    createProgram: vi.fn(() => (opts.failProgram ? null : {})),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => !opts.failLink),
    deleteProgram: vi.fn(),
    createBuffer: vi.fn(() => ({})),
    deleteBuffer: vi.fn(),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    getAttribLocation: vi.fn(() => 0),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    getUniformLocation: vi.fn(() => ({})),
    viewport: vi.fn(),
    clearColor: vi.fn(),
    clear: vi.fn(),
    useProgram: vi.fn(),
    uniform1f: vi.fn(),
    uniform2f: vi.fn(),
    uniform3f: vi.fn(),
    uniform3fv: vi.fn(),
    uniform1fv: vi.fn(),
    uniform4fv: vi.fn(),
    uniform2fv: vi.fn(),
    drawArrays: vi.fn(),
    isContextLost: vi.fn(() => ctx.lost),
    getExtension: vi.fn(() => ({ loseContext: vi.fn() })),
  }
  return ctx
}

describe('Feature #17 vial-core physics & WebGL2/2D renderer', () => {
  it('simulates shallow-water waves, pendulum tilt, droplets, bubbles, pokes, and settles cleanly', () => {
    const phys = createWaterVialPhysics({ fill: 0.45, streaming: true })
    expect(phys.waveH.length).toBe(WAVE_NODES)
    phys.injectSlosh(2.2)
    phys.injectTilt(0.4)
    phys.injectFingerPoke(-0.6, 0.55, 8, -3)
    phys.injectFingerPoke(0.6, 0.1, -6, 2)
    phys.spawnDropletNow()
    expect(phys.fallingDrops.length).toBe(1)

    for (let i = 0; i < 180; i += 1) {
      phys.step(0.016)
    }
    expect(phys.isSettled()).toBe(false)

    // Switch off streaming and run until settled
    phys.setStreaming(false)
    phys.setTargetFill(0.5)
    for (let i = 0; i < 600; i += 1) {
      phys.step(0.016)
    }
    const snap = phys.getSnapshot()
    expect(snap.fill).toBeCloseTo(0.5, 2)
    expect(snap.streaming).toBe(false)
    expect(phys.isSettled()).toBe(true)

    phys.snapFillNow(0.75)
    expect(phys.getSnapshot().targetFill).toBe(0.75)

    // Exercise individual isSettled() guards, clampFillVal NaN/default, pool eviction, left/right wall bounce, gentle bubbles
    const pDefault = createWaterVialPhysics()
    pDefault.setTargetFill()
    pDefault.snapFillNow()
    pDefault.injectSlosh(0.4) // Math.abs(s) <= 0.85
    pDefault.injectSlosh(-2.0) // s < 0 splash side
    pDefault.injectSlosh(Number.NaN)
    pDefault.injectTilt(Number.NaN)
    const p2 = createWaterVialPhysics({ fill: Number.NaN, streaming: false })
    p2.step(0.08)
    // Spawn 5 drops to exercise fallingDrops.length >= 4 guard, let them land, then reuse dropPool
    for (let i = 0; i < 5; i += 1) p2.spawnDropletNow()
    expect(p2.fallingDrops.length).toBe(4)
    expect(p2.isSettled()).toBe(false)
    for (let i = 0; i < 200; i += 1) p2.step(0.03)
    p2.spawnDropletNow() // dropPool.pop() reuse!
    for (let i = 0; i < 200; i += 1) p2.step(0.03)
    p2.step(0)
    // Bubbles only (fallingDrops empty, bubbles > 0) -> isSettled() false
    p2.injectSlosh(2.0)
    expect(p2.bubbles.length).toBeGreaterThan(0)
    expect(p2.fallingDrops.length).toBe(0)
    expect(p2.isSettled()).toBe(false)
    for (let i = 0; i < 200; i += 1) p2.step(0.03)
    p2.setTargetFill(0.8)
    expect(p2.isSettled()).toBe(false)
    p2.snapFillNow(0.8)
    p2.injectTilt(0.5)
    expect(p2.isSettled()).toBe(false)
    for (let i = 0; i < 250; i += 1) p2.step(0.03)
    p2.injectSlosh(3.5)
    expect(p2.isSettled()).toBe(false)
    // Left wall bounce + bottom hemispherical bore (fill = 0.06) + high fill (0.95) bore top
    const pWallLeft = createWaterVialPhysics({ fill: 0.06, streaming: false })
    pWallLeft.injectTilt(-1.2)
    pWallLeft.spawnDropletNow()
    for (let i = 0; i < 40; i += 1) pWallLeft.step(0.02)
    // High fill + sustained slosh -> triggers wetLeft/wetRight >= 0.06 & wave energy >= 0.24 & bubbles.length >= 10 eviction
    const pWet = createWaterVialPhysics({ fill: 0.95, streaming: false })
    pWet.injectFingerPoke(-0.9, 0.05, -20, 0)
    expect(pWet.isSettled()).toBe(false)
    pWet.step(0.005)
    for (let i = 0; i < 6; i += 1) pWet.injectSlosh(3.8)
    expect(pWet.bubbles.length).toBe(10)
    for (let i = 0; i < 250; i += 1) pWet.step(0.03)
    // Gentle bubble pop at surface (streaming: true)
    const pGentle = createWaterVialPhysics({ fill: 0.5, streaming: true })
    for (let i = 0; i < 300; i += 1) pGentle.step(0.03)
    // wave energy >= 0.24 while tilt === 0 & bubbles === 0
    const pWaveOnly = createWaterVialPhysics({ fill: 0.5, streaming: false })
    pWaveOnly.injectFingerPoke(0, 0.1, 0, 0) // pushX === 0, !nearSurface, no bubbles, no tilt
    expect(pWaveOnly.bubbles.length).toBe(0)
    expect(pWaveOnly.isSettled()).toBe(false)
    // wetLeft >= 0.06 after tilt/wave energy settle (at fill=0.06 surfNorm=0.94, 3 pokes saturate wetLeft=0.42 while bubbles pop in <0.25s)
    const pWetOnly = createWaterVialPhysics({ fill: 0.06, streaming: false })
    pWetOnly.injectFingerPoke(-0.9, 0.94, 0, 17.14)
    pWetOnly.injectFingerPoke(-0.9, 0.94, 0, 17.14)
    pWetOnly.injectFingerPoke(-0.9, 0.94, 0, 17.14)
    for (let i = 0; i < 200; i += 1) {
      pWetOnly.step(0.02)
      const s = pWetOnly.getSnapshot()
      if (s.bubbleCount === 0 && Math.abs(s.tiltAngle) < 0.005 && Math.abs(s.tiltVel) < 0.015 && s.waveEnergy < 0.24 && s.wetLeft >= 0.06) {
        expect(pWetOnly.isSettled()).toBe(false)
        break
      }
    }
  })

  it('retires vial handles without drawing, waking, reading host state or changing physics after disposal', () => {
    const mock2d = createMock2DContext()
    const gl = createMockWebGL2()
    const onWake = vi.fn()
    const getState = vi.fn(() => ({ fill: 0.5, streaming: false }))
    const offscreen: { current?: HTMLCanvasElement } = {}
    const contextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      kind: string,
    ) {
      if (kind === 'webgl2') { offscreen.current = this; return gl }
      return mock2d
    } as never)
    try {
      const canvas = document.createElement('canvas')
      const vial = mountPhysicalWaterVial(canvas, { onWake, getState })
      const liveOffscreen = offscreen.current
      expect(liveOffscreen).toBeDefined()
      vial.dispose()
      const retired = vial.getDebugState()
      expect(retired.settled).toBe(true)
      vi.clearAllMocks()
      vial.step(0.1)
      vial.wake()
      vial.setLevel(0.8)
      vial.setTheme(false)
      vial.agitate(2)
      vial.impulse(2)
      vial.tilt(1)
      vial.spawnDroplet()
      fireEvent.pointerDown(canvas, { clientX: 30, clientY: 110 })
      liveOffscreen?.dispatchEvent(new Event('webglcontextrestored'))
      vial.dispose()
      expect(vial.getDebugState()).toEqual(retired)
      expect(onWake).not.toHaveBeenCalled()
      expect(getState).not.toHaveBeenCalled()
      expect(contextSpy).not.toHaveBeenCalled()
      expect((mock2d.clearRect as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0)
      expect(gl.drawArrays).not.toHaveBeenCalled()
      expect(gl.deleteProgram).not.toHaveBeenCalled()
      expect([canvas.width, canvas.height, liveOffscreen?.width, liveOffscreen?.height]).toEqual([0, 0, 0, 0])
    } finally {
      contextSpy.mockRestore()
    }
  })

  it('releases the remaining GPU resources when program deletion fails', () => {
    const mock2d = createMock2DContext()
    const gl = createMockWebGL2()
    const loseContext = vi.fn()
    gl.getExtension.mockReturnValue({ loseContext })
    gl.deleteProgram.mockImplementation(() => { throw new Error('context already lost') })
    const contextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(((kind: string) => kind === 'webgl2' ? gl : mock2d) as never)
    try {
      const canvas = document.createElement('canvas')
      const vial = mountPhysicalWaterVial(canvas)
      expect(() => { vial.dispose() }).not.toThrow()
      expect(gl.deleteProgram).toHaveBeenCalledOnce()
      expect(gl.deleteBuffer).toHaveBeenCalledOnce()
      expect(loseContext).toHaveBeenCalledOnce()
      expect([canvas.width, canvas.height]).toEqual([0, 0])
    } finally {
      contextSpy.mockRestore()
    }
  })

  it('uses the 2D fallback if the vertex buffer cannot be allocated', () => {
    const mock2d = createMock2DContext()
    const gl = createMockWebGL2()
    gl.createBuffer.mockReturnValue(null as never)
    const contextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(((kind: string) => kind === 'webgl2' ? gl : mock2d) as never)
    try {
      const vial = mountPhysicalWaterVial(document.createElement('canvas'))
      expect(vial.getDebugState().rendererMode).toBe('2d')
      expect(gl.deleteProgram).toHaveBeenCalledOnce()
      expect(gl.bufferData).not.toHaveBeenCalled()
      expect(gl.drawArrays).not.toHaveBeenCalled()
      expect((mock2d.fillRect as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(0)
      vial.dispose()
    } finally {
      contextSpy.mockRestore()
    }
  })

  it('retains a drawable 2D fallback when acquiring a restored context throws', () => {
    const mock2d = createMock2DContext()
    const gl = createMockWebGL2()
    let failRestore = false
    const offscreen: { current?: HTMLCanvasElement } = {}
    const contextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      kind: string,
    ) {
      if (kind === 'webgl2') {
        offscreen.current = this
        if (failRestore) throw new Error('restoration unavailable')
        return gl
      }
      return mock2d
    } as never)
    try {
      const onWake = vi.fn()
      const vial = mountPhysicalWaterVial(document.createElement('canvas'), { onWake })
      offscreen.current?.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
      failRestore = true
      expect(() => offscreen.current?.dispatchEvent(new Event('webglcontextrestored'))).not.toThrow()
      expect(vial.getDebugState().rendererMode).toBe('2d')
      vi.clearAllMocks()
      vial.step(0.016)
      expect((mock2d.fillRect as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(0)
      expect(gl.drawArrays).not.toHaveBeenCalled()
      vial.dispose()
    } finally {
      contextSpy.mockRestore()
    }
  })

  it('mounts offscreen WebGL2 vial, handles context lost/restored and 2D fallback, and formats ticks', () => {
    expect(formatTickTokens(512_000 * 0.25)).toBe('128k')
    expect(formatTickTokens(1_500)).toBe('1.5k')
    expect(formatTickTokens(1_000_000)).toBe('1M')
    expect(formatTickTokens(1_500_000)).toBe('1.5M')
    expect(formatTickTokens(512)).toBe('512')

    const mock2d = createMock2DContext()
    let glMode: 'ok' | 'failProg' | 'throw' = 'ok'
    const glMock = createMockWebGL2()
    const glCanvasRef: { current: HTMLCanvasElement | null } = { current: null }

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      kind: string,
    ) {
      glCanvasRef.current = this
      if (kind === 'webgl2') {
        if (glMode === 'throw') throw new Error('no webgl2')
        if (glMode === 'failProg') return createMockWebGL2({ failProgram: true }) as unknown as WebGL2RenderingContext
        return glMock as unknown as WebGL2RenderingContext
      }
      return mock2d
    } as never)

    const canvas = document.createElement('canvas')
    canvas.width = 96
    canvas.height = 220
    canvas.getContext = (() => mock2d) as never
    canvas.getBoundingClientRect = () => ({
      left: 0, top: 0, width: 96, height: 220, right: 96, bottom: 220, x: 0, y: 0, toJSON: () => ({}),
    })

    let hovered = 1
    let dark = true
    let accent = 'cobalt'
    let fill = 0.52
    let streaming = true
    let camp: 'deepseek' | 'default' = 'deepseek'
    const onWake = vi.fn()

    const handle = mountPhysicalWaterVial(canvas, {
      fill,
      isDark: dark,
      streaming: true,
      maxTokens: 1_000_000,
      onWake,
      getState: () => ({
        isDark: dark,
        accentTone: accent,
        palette: 'obsidian',
        camp,
        critical: fill >= 0.85,
        fill,
        maxTokens: 1_000_000,
        hoveredSlice: hovered,
        streaming,
        ratios: [0.1, 0.3, 0.12],
      }),
    })

    expect(handle.getDebugState().rendererMode).toBe('webgl2')
    handle.spawnDroplet()
    for (let i = 0; i < 6; i += 1) handle.step(0.033)
    expect(glMock.drawArrays).toHaveBeenCalled()
    expect(handle.isSettled()).toBe(false)

    // Pointer interaction
    fireEvent.pointerDown(canvas, { clientX: 40, clientY: 110 })
    fireEvent.pointerMove(canvas, { clientX: 42, clientY: 112 })
    fireEvent.pointerMove(canvas, { clientX: 48, clientY: 114 })
    fireEvent.pointerLeave(canvas)

    // Context lost triggers 2D fallback seamlessly across all accents, light/dark, hoveredSlice 0/1/2/-1, and camp default
    glCanvasRef.current?.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    expect(handle.getDebugState().rendererMode).toBe('2d')

    for (const [idx, nextAccent] of (['mono', 'amber', 'iris', 'cobalt'] as const).entries()) {
      accent = nextAccent
      camp = idx === 0 ? 'default' : 'deepseek'
      hovered = idx === 3 ? -1 : idx
      for (const isD of [false, true]) {
        dark = isD
        for (const testFill of nextAccent === 'amber' ? [0.55, 0.9] : nextAccent === 'cobalt' && !isD ? [0.45, 0.78] : [0.74]) {
          fill = testFill
          handle.setLevel(testFill)
          handle.spawnDroplet()
          handle.agitate(1.1)
          handle.tilt(0.2)
          for (let s = 0; s < 12; s += 1) handle.step(0.04)
        }
      }
    }

    // Context restored returns to WebGL2; settling for >2.2s makes isSettled() true
    glCanvasRef.current?.dispatchEvent(new Event('webglcontextrestored'))
    expect(handle.getDebugState().rendererMode).toBe('webgl2')
    streaming = false
    for (let i = 0; i < 250; i += 1) handle.step(0.04)
    expect(handle.isSettled()).toBe(true)
    handle.setLevel(0.6)
    handle.setTheme(false)
    handle.wake()
    handle.dispose()

    // Fallback when createProgram=null, compileProgram errors, getContext throws, null ctx2d, contextLost
    glMode = 'failProg'
    const fallbackHandle = mountPhysicalWaterVial(canvas, { reduceMotion: true })
    expect(fallbackHandle.getDebugState().rendererMode).toBe('2d')
    expect(fallbackHandle.isSettled()).toBe(true)
    fallbackHandle.dispose()

    const nullCanvas = document.createElement('canvas')
    nullCanvas.getContext = (() => null) as never
    const nullHandle = mountPhysicalWaterVial(nullCanvas, { maxTokens: 0 })
    nullHandle.step(0.016)
    nullHandle.dispose()
    mountPhysicalWaterVial(nullCanvas, { maxTokens: 1_000_000 }).dispose()

    // Empty getState({}) -> tests all VialStateInput optional field fallbacks & empty ratios[]
    const emptyStateHandle = mountPhysicalWaterVial(canvas, { getState: () => ({ ratios: [] }) })
    emptyStateHandle.step(0.016)
    emptyStateHandle.dispose()

    // 2D light-mode amber with fresh bubbles & critical:false (covers amber bubble stroke)
    glMode = 'failProg'
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => (
      kind === 'webgl2' ? createMockWebGL2({ failProgram: true }) : mock2d
    )) as never)
    const hAmber2d = mountPhysicalWaterVial(canvas, {
      getState: () => ({ isDark: false, accentTone: 'amber', critical: false, fill: 0.5, streaming: false }),
    })
    hAmber2d.agitate(2.0)
    hAmber2d.step(0.016)
    hAmber2d.dispose()

    // Test compileProgram shader/link failures + WebGL2 contextLost mid-step + DPR=0 + camp:default + deleteProgram throw
    const origDpr = window.devicePixelRatio
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 0 })
    const glFailConfigs: Array<{ failShader?: boolean; failCompile?: boolean; failLink?: boolean; splitShaderNull?: 'vs' | 'fs' }> = [
      { failShader: true },
      { failCompile: true },
      { failLink: true },
      { splitShaderNull: 'vs' },
      { splitShaderNull: 'fs' },
    ]
    for (const cfg of glFailConfigs) {
      let sc = 0
      const failGl = createMockWebGL2(cfg) as unknown as Record<string, unknown>
      if (cfg.failCompile) {
        failGl.createShader = vi.fn(() => ({}))
        failGl.getShaderParameter = vi.fn(() => false)
      }
      if (cfg.splitShaderNull) {
        failGl.createShader = vi.fn(() => {
          sc += 1
          return (cfg.splitShaderNull === 'vs' ? sc === 2 : sc === 1) ? {} : null
        })
      }
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => (
        kind === 'webgl2' ? failGl : mock2d
      )) as never)
      const hFail = mountPhysicalWaterVial(canvas, { maxTokens: 0 })
      expect(hFail.getDebugState().rendererMode).toBe('2d')
      hFail.dispose()
    }

    // getContext('webgl2') throwing -> 2D fallback
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => {
      if (kind === 'webgl2') throw new Error('no webgl2')
      return mock2d
    }) as never)
    const hThrow = mountPhysicalWaterVial(canvas)
    expect(hThrow.getDebugState().rendererMode).toBe('2d')
    hThrow.dispose()

    // onGlRestored when gl is null, plus dispose() with buf === null (without deleteProgram throwing)
    let restoreNullGl = false
    const glNullBuf = createMockWebGL2()
    ;(glNullBuf.createBuffer as ReturnType<typeof vi.fn>).mockImplementation(() => null)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      kind: string,
    ) {
      glCanvasRef.current = this
      if (kind === 'webgl2') return restoreNullGl ? null : (glNullBuf as unknown as WebGL2RenderingContext)
      return mock2d
    } as never)
    const hNullBuf = mountPhysicalWaterVial(canvas)
    restoreNullGl = true
    glCanvasRef.current?.dispatchEvent(new Event('webglcontextrestored'))
    hNullBuf.dispose()

    // WebGL2 context: DPR=2 resize, >8 bubbles, mono/amber/iris accents, camp:'default', zero-rect, isContextLost, deleteProgram throw
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 })
    const glRich = createMockWebGL2()
    ;(glRich.deleteProgram as ReturnType<typeof vi.fn>).mockImplementation(() => { throw new Error('lost') })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => (
      kind === 'webgl2' ? glRich : mock2d
    )) as never)
    let richRectZero = true
    canvas.getBoundingClientRect = () => richRectZero
      ? ({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) })
      : ({ left: 0, top: 0, width: 96, height: 220, right: 96, bottom: 220, x: 0, y: 0, toJSON: () => ({}) })
    let richDark = false
    let richFill = 0.45
    let richAccent: string | undefined = undefined
    let richPalette: string | undefined = 'obsidian'
    const hRich = mountPhysicalWaterVial(canvas, {
      getState: () => ({
        isDark: richDark,
        accentTone: richAccent,
        palette: richPalette,
        camp: 'default',
        fill: richFill,
        maxTokens: 0,
        hoveredSlice: 'bad' as never,
        ratios: 'not-array' as never,
      }),
    })
    // Also test default document attributes absent vs present
    document.documentElement.setAttribute('data-ag-cs-accent', 'iris')
    document.documentElement.setAttribute('data-ag-cs-palette', 'warm')
    hRich.step(0.02)
    // Zero-rect pointer ignored cleanly
    fireEvent.pointerDown(canvas, { clientX: 10, clientY: 50 })
    fireEvent.pointerMove(canvas, { clientX: 10, clientY: 50 })
    richRectZero = false
    // Left-side pointerDown (normX < 0) + cached rect pointerMove
    fireEvent.pointerDown(canvas, { clientX: 10, clientY: 50 })
    fireEvent.pointerMove(canvas, { clientX: 12, clientY: 52 })
    // Settle age < SETTLE_MIN_AGE_SEC
    expect(hRich.isSettled()).toBe(false)
    for (let i = 0; i < 60; i += 1) hRich.step(0.02) // settleClock >= 1.2s
    // Residual fill error >= 0.001 after settleClock >= SETTLE_MIN_AGE_SEC
    hRich.setLevel(0.85)
    hRich.step(0.02)
    expect(hRich.isSettled()).toBe(false)
    // Drops & >8 bubbles in WebGL2 step across mono/amber/iris
    hRich.spawnDroplet()
    for (let i = 0; i < 6; i += 1) hRich.agitate(3.5)
    richAccent = 'mono'
    hRich.step(0)
    richAccent = 'amber'
    richDark = true
    hRich.step(0.02)
    // Simulate gl.isContextLost() === true mid-step -> falls back to 2D across camp:'default' cobalt light/dark
    glRich.lost = true
    richAccent = 'cobalt'
    richPalette = 'obsidian'
    richDark = false
    richFill = 0.06
    hRich.step(0.02)
    richDark = true
    hRich.step(0.02)
    hRich.dispose()
    document.documentElement.removeAttribute('data-ag-cs-accent')
    document.documentElement.removeAttribute('data-ag-cs-palette')
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: origDpr })

    vi.restoreAllMocks()
  })
})

describe('Feature #17 telemetry-core & UsageCollector subagent split', () => {
  it('computes collapse tiers, layer ratios, formatters, and live session telemetry', () => {
    expect(computeTelemetryTier(0)).toBe('0')
    expect(computeTelemetryTier(700)).toBe('0')
    expect(computeTelemetryTier(600)).toBe('1')
    expect(computeTelemetryTier(500)).toBe('1 2')
    expect(computeTelemetryTier(430)).toBe('1 2 3')
    expect(computeTelemetryTier(380)).toBe('1 2 3 4')
    expect(computeTelemetryTier(320)).toBe('1 2 3 4 5')

    expect(formatTelemetryTokens(null)).toBe('—')
    expect(formatTelemetryTokens(420)).toBe('420')
    expect(formatTelemetryTokens(12_800)).toBe('12.8k')
    expect(formatTelemetryTokens(1_500_000)).toBe('1.5M')
    expect(formatTtftSeconds(undefined)).toBe('—')
    expect(formatTtftSeconds(0.42)).toBe('0.42s')
    expect(formatTtftSeconds(12.34)).toBe('12.3s')
    expect(formatTpsRate(0)).toBe('—')
    expect(formatTpsRate(48.24)).toBe('48.2 tok/s')
    expect(formatResetEta(-1, 'Refreshing')).toBe('Refreshing')
    expect(formatResetEta(600_000, 'Refreshing')).toBe('10m')
    expect(formatResetEta(7_500_000, 'Refreshing')).toBe('2h5m')
    expect(formatResetEta(90_000_000, 'Refreshing')).toBe('1d1h')

    expect(calcLayerRatios(0, DEFAULT_VIAL_MAX_TOKENS)).toEqual([0, 0, 0])
    expect(calcLayerRatios(Number.NaN, 0)).toEqual([0, 0, 0])
    const zeroBreakdownFallback = calcLayerRatios(0.5, 0, {
      systemTokens: 0,
      messageTokens: 0,
      toolsTokens: 0,
    })
    expect(zeroBreakdownFallback[0] + zeroBreakdownFallback[1] + zeroBreakdownFallback[2]).toBeCloseTo(0.5, 4)
    const realRatios = calcLayerRatios(0.5, 1_000_000, {
      systemTokens: 100,
      messageTokens: 300,
      toolsTokens: 100,
    })
    expect(realRatios[0]).toBeCloseTo(0.1, 4)
    expect(realRatios[1]).toBeCloseTo(0.3, 4)
    expect(realRatios[2]).toBeCloseTo(0.1, 4)

    const fallbackRatios = calcLayerRatios(0.5, 512_000, undefined, { modelSeconds: 2, toolSeconds: 1 })
    expect(fallbackRatios[0] + fallbackRatios[1] + fallbackRatios[2]).toBeCloseTo(0.5, 4)

    const nodes = [
      { kind: 'user', id: 'u1' },
      {
        kind: 'assistant',
        id: 'a0',
        turn: 0,
        step: 0,
        requestConfig: { model: 'deepseek-v4-flash' },
      },
      {
        kind: 'assistant',
        id: 'a0b',
        turn: 0,
        step: 1,
        timing: { stepStartTime: null, firstTokenTime: 200, completedTime: 200 },
      },
      {
        kind: 'assistant',
        id: 'a1',
        turn: 1,
        step: 1,
        provenance: { model: 'deepseek-v4-pro' },
        timing: { stepStartTime: 1000, firstTokenTime: 1500, completedTime: 3500 },
        usage: { outputTokens: 100 },
      },
      {
        kind: 'tool-result',
        id: 't0',
        callTime: null,
        time: 4000,
      },
      {
        kind: 'tool-result',
        id: 't1',
        callTime: 4000,
        time: 5000,
      },
    ] as unknown as ConversationNode[]

    const derived = deriveSessionTelemetry({
      nodes,
      running: true,
      contextPressure: { projectedTokens: 860_000, contextWindow: 1_000_000 },
      contextBreakdown: { systemTokens: 100_000, messageTokens: 560_000, toolsTokens: 200_000 },
      tokenUsage: {
        uncachedInputTokens: 20_000,
        cacheReadTokens: 80_000,
        cacheWriteTokens: 0,
        outputTokens: 5_000,
      },
      subagentSplit: { subagents: 2, ownTokens: 50_000, delegatedTokens: 12_000 },
      previousWarning: false,
    })

    expect(derived.usedFraction).toBeCloseTo(0.86, 4)
    expect(derived.critical).toBe(true)
    expect(derived.warning).toBe(true)
    expect(derived.ttftSeconds).toBeCloseTo(0.5, 3)
    expect(derived.tps).toBeCloseTo(50, 1)
    expect(derived.cacheHitRate).toBeCloseTo(0.8, 3)
    expect(derived.model).toBe('deepseek-v4-pro')
    expect(derived.subagents).toBe(2)

    const statsFallback = deriveSessionTelemetry({
      nodes: [
        {
          kind: 'assistant',
          id: 'a-nodecode',
          turn: 1,
          step: 1,
          timing: { stepStartTime: 100, firstTokenTime: 300, completedTime: 300 },
          usage: { outputTokens: 10 },
        } as unknown as ConversationNode,
      ],
      running: false,
      activeModelLabel: '  Custom Model  ',
      contextPressure: { projectedTokens: 790_000, contextWindow: 1_000_000 },
      sessionStats: { turns: 4, steps: 5, llmMs: 2000, toolMs: 500, ttftMs: 800, ttftSteps: 2, decodeMs: 1000, decodeTokens: 40 },
      previousWarning: true,
    })
    expect(statsFallback.model).toBe('Custom Model')
    expect(statsFallback.warning).toBe(true)
    expect(statsFallback.ttftSeconds).toBeCloseTo(0.2, 3)
    expect(statsFallback.tps).toBeCloseTo(40, 1)

    const nodeTtftOnly = deriveSessionTelemetry({
      nodes: [
        {
          kind: 'assistant',
          id: 'a-ttft-only',
          turn: 1,
          step: 1,
          timing: { stepStartTime: 100, firstTokenTime: 250, completedTime: 400 },
        } as unknown as ConversationNode,
      ],
      running: false,
    })
    expect(nodeTtftOnly.ttftSeconds).toBeCloseTo(0.15, 3)

    // Absent projections return honest null / defaults
    const emptyDerived = deriveSessionTelemetry({ nodes: [], running: false })
    expect(emptyDerived.usedTokens).toBeNull()
    expect(emptyDerived.ttftSeconds).toBeNull()
    expect(emptyDerived.tps).toBeNull()
    expect(emptyDerived.totalTokens).toBeNull()
    expect(emptyDerived.cacheHitRate).toBeNull()
  })

  it('derives own and direct-subagent tokens only from the supplied snapshot records', () => {
    const cache = {
      'sess-main': {
        sessionId: 'sess-main',
        updatedAt: 1000,
        cwd: '/repo',
        subagent: false,
        parentSessionId: '',
        calls: 1,
        hasModelDetail: true,
        days: { '2026-11-27': { calls: 1, input: 1000, output: 500, cacheRead: 0, cacheWrite: 0, total: 1500, hours: [], models: {} } },
      },
      'sess-sub-1': {
        sessionId: 'sess-sub-1',
        updatedAt: 1001,
        cwd: '/repo',
        subagent: true,
        parentSessionId: 'sess-main',
        calls: 1,
        hasModelDetail: true,
        days: { '2026-11-27': { calls: 1, input: 400, output: 200, cacheRead: 0, cacheWrite: 0, total: 600, hours: [], models: {} } },
      },
    }
    const storage = {
      getItem: () => JSON.stringify(cache),
      setItem: vi.fn(),
    }
    const collector = new UsageCollector({
      getConnection: () => undefined,
      getSessions: () => undefined,
      getWorkspaces: () => undefined,
      storage,
    })

    expect(deriveUsageSubagentSplit(collector.getSnapshot().records, '')).toEqual({ subagents: 0, ownTokens: 0, delegatedTokens: 0 })
    expect(deriveUsageSubagentSplit(collector.getSnapshot().records, 'sess-main')).toEqual({
      subagents: 1,
      ownTokens: 1500,
      delegatedTokens: 600,
    })
    const records = collector.getSnapshot().records
    expect(deriveUsageSubagentSplit(records, 'missing')).toEqual({ subagents: 0, ownTokens: 0, delegatedTokens: 0 })
    expect(deriveUsageSubagentSplit(records, 'sess-sub-1')).toEqual({ subagents: 0, ownTokens: 600, delegatedTokens: 0 })
    const serialized = JSON.stringify(records)
    const child = records.find(record => record.sessionId === 'sess-sub-1')!
    const extended = [
      ...records,
      { ...child, sessionId: 'grandchild', parentSessionId: 'sess-sub-1' },
      { ...child, sessionId: 'different-parent', parentSessionId: 'other' },
      { ...child, sessionId: 'not-subagent', subagent: false },
      { ...child, sessionId: 'second-child' },
    ]
    expect(deriveUsageSubagentSplit(extended, 'sess-main')).toEqual({ subagents: 2, ownTokens: 1500, delegatedTokens: 1200 })
    expect(deriveUsageSubagentSplit(records, 'sess-main')).toEqual({ subagents: 1, ownTokens: 1500, delegatedTokens: 600 })
    expect(JSON.stringify(records)).toBe(serialized)
    collector.destroy()
  })
})

describe('Feature #17 PrismTelemetryBar component', () => {
  it('keeps usage attached to the sampled model and its capacity during a route change', () => {
    const telemetry = deriveSessionTelemetry({
      nodes: [], running: true, activeModelLabel: 'Next model',
      contextPressure: { pressureTokens: 50_000, projectedTokens: 55_000, contextWindow: 256_000,
        sampledContext: { provider: 'original-provider', model: 'sampled-model', contextWindow: 64_000 } },
    })
    expect(telemetry.model).toBe('sampled-model')
    expect(telemetry.maxTokens).toBe(64_000)
    expect(telemetry.usedFraction).toBe(55_000 / 64_000)
  })

  function makeBarProps(overrides: {
    composerPhase?: 'blank' | 'draft' | 'active'
    pressure?: { projectedTokens: number; contextWindow: number }
    breakdown?: { systemTokens: number; messageTokens: number; toolsTokens: number }
  } = {}) {
    const handle = createPrismStore()
    const instance = handle.create()
    instance.actions.syncSettings(DEFAULT_PRISM_SETTINGS, 'memory', 1)
    instance.actions.syncEnvironment('en', 'dark')
    const useStore = (<T,>(selector: (s: ReturnType<typeof instance.store.getSnapshot>) => T) =>
      selector(instance.store.getSnapshot())) as never

    const setDraft = vi.fn()
    const projData: Record<string, unknown> = {
      contextPressure: overrides.pressure ?? { projectedTokens: 860_000, contextWindow: 1_000_000 },
      contextBreakdown: overrides.breakdown ?? { systemTokens: 100_000, messageTokens: 560_000, toolsTokens: 200_000 },
      tokenUsage: { uncachedInputTokens: 20_000, cacheReadTokens: 80_000, cacheWriteTokens: 0, outputTokens: 5_000 },
      sessionStats: { turns: 3, steps: 4, llmMs: 4000, toolMs: 1000, ttftMs: 1200, ttftSteps: 3, decodeMs: 2000, decodeTokens: 100 },
    }

    const collector = new UsageCollector({
      getConnection: () => undefined,
      getSessions: () => undefined,
      getWorkspaces: () => undefined,
      storage: { getItem: () => null, setItem: vi.fn() },
    })

    return {
      instance,
      projData,
      setDraft,
      collector,
      props: {
        sessionId: 's1',
        useSession: (fn: (s: unknown) => unknown) => fn({ composerPhase: overrides.composerPhase ?? 'active', running: false, chat: { legacy: { nodes: [] } } }),
        useProjection: (k: string) => projData[k],
        useInput: () => ({}),
        inputActions: { setDraft },
        useSessions: () => undefined,
        useWorkspaces: () => undefined,
        useStore,
        actions: instance.actions,
        useUsage: bindSnapshotSelector(collector),
      } as unknown as ComponentProps<typeof PrismTelemetryBar>,
    }
  }

  it.each([false, true])('resizes the visible vial after density changes with reduced motion %s', (reduceMotion) => {
    vi.stubGlobal('devicePixelRatio', 1)
    let hidden = false
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => kind === '2d' ? createMock2DContext() : null) as never)
    const pending = new Map<number, FrameRequestCallback>()
    let nextFrame = 0
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      pending.set(++nextFrame, callback)
      return nextFrame
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => { pending.delete(id) })
    const bar = makeBarProps({ pressure: { projectedTokens: 200_000, contextWindow: 1_000_000 } })
    bar.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, motionLevel: reduceMotion ? 'off' : 'standard' }, 'memory', 2)
    const view = render(<PrismTelemetryBar {...bar.props} />)
    try {
      fireEvent.click(view.container.querySelector('[data-card="context"]')!)
      const canvas = view.baseElement.querySelector('canvas')!
      act(() => {
        for (let time = 0; pending.size > 0 && time < 20_000; time += 17) {
          const callbacks = [...pending.values()]
          pending.clear()
          for (const callback of callbacks) callback(time)
        }
      })
      expect(pending.size).toBe(0)
      const dimensions = [canvas.width, canvas.height]
      vi.stubGlobal('devicePixelRatio', 2)
      act(() => { window.dispatchEvent(new Event('resize')) })
      expect([canvas.width, canvas.height]).toEqual(dimensions.map(value => value * 2))
      expect(pending.size).toBe(0)

      hidden = true
      act(() => { document.dispatchEvent(new Event('visibilitychange')) })
      expect(pending.size).toBe(0)
      vi.stubGlobal('devicePixelRatio', 1)
      act(() => { window.dispatchEvent(new Event('resize')) })
      expect([canvas.width, canvas.height]).toEqual(dimensions.map(value => value * 2))
      hidden = false
      act(() => { document.dispatchEvent(new Event('visibilitychange')) })
      expect([canvas.width, canvas.height]).toEqual(dimensions)
      if (reduceMotion) expect(pending.size).toBe(0)

      view.unmount()
      vi.stubGlobal('devicePixelRatio', 2)
      act(() => { window.dispatchEvent(new Event('resize')) })
      expect([canvas.width, canvas.height]).toEqual([0, 0])
      expect(pending.size).toBe(0)
    } finally {
      view.unmount()
      bar.collector.destroy()
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    }
  })

  it('portals both cards above a clipped 390px composer and preserves inside-pointer interactions and Escape focus', () => {
    localStorage.setItem(VIAL_MODE_STORAGE_KEY, 'bar')
    const measure = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const width = this.id === 'context-card' ? 366 : this.id === 'speed-card' ? 224 : 28
      const height = this.id === 'context-card' ? 300 : this.id === 'speed-card' ? 130 : 28
      if (this.id === 'context-card' || this.id === 'speed-card') return { left: 0, top: 0, x: 0, y: 0, right: width, bottom: height, width, height, toJSON: () => ({}) }
      if (this.matches('[data-card="context"]')) return { left: 283, top: 620, x: 283, y: 620, right: 311, bottom: 648, width, height, toJSON: () => ({}) }
      return new DOMRect()
    })
    vi.stubGlobal('innerWidth', 390)
    vi.stubGlobal('innerHeight', 700)
    const bar = makeBarProps()
    const view = render(<PrismTelemetryBar {...bar.props} />)
    view.container.style.overflow = 'hidden'
    const trigger = view.container.querySelector('[data-card="context"]') as HTMLButtonElement
    try {
      fireEvent.click(trigger)
      const context = view.baseElement.querySelector('#context-card') as HTMLElement
      expect(context.parentElement).toBe(document.body)
      expect(view.container.contains(context)).toBe(false)
      expect(context.style.position).toBe('fixed')
      expect(context.style.left).toBe('12px')
      expect(context.style.top).toBe('310px')
      expect(context.style.maxWidth).toBe('366px')
      expect(view.container.querySelectorAll('button')).toHaveLength(2)
      const speedButton = context.querySelector('[data-card="speed"]')!
      fireEvent.pointerDown(speedButton)
      expect(context.isConnected).toBe(true)
      fireEvent.click(speedButton)
      const speed = view.baseElement.querySelector('#speed-card') as HTMLElement
      expect(speed.parentElement).toBe(document.body)
      expect(context.isConnected).toBe(false)
      expect(speed.style.left).toBe('87px')
      expect(speed.style.top).toBe('480px')
      fireEvent.pointerDown(speed.querySelector('button')!)
      expect(speed.isConnected).toBe(true)
      expect(trigger.getAttribute('aria-expanded')).toBe('false')
      expect(speed.textContent).toContain('80%')
      fireEvent.click(trigger)
      expect(trigger.getAttribute('aria-expanded')).toBe('true')
      expect(view.baseElement.querySelector('#context-card')).not.toBeNull()
      fireEvent.pointerDown(trigger)
      expect(view.baseElement.querySelector('#context-card')).not.toBeNull()
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(view.baseElement.querySelector('[role="dialog"]')).toBeNull()
      expect(document.activeElement).toBe(trigger)
      fireEvent.click(trigger)
      fireEvent.pointerDown(document.body)
      expect(view.baseElement.querySelector('[role="dialog"]')).toBeNull()
    } finally {
      view.unmount()
      bar.collector.destroy()
      measure.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  it.each([
    ['context', 'enabled'], ['context', 'telemetryModule'], ['context', 'unmount'],
    ['speed', 'enabled'], ['speed', 'telemetryModule'], ['speed', 'unmount'],
  ] as const)('removes the %s body portal on %s and leaves no reopened card', (card, reason) => {
    localStorage.setItem(VIAL_MODE_STORAGE_KEY, 'bar')
    const bar = makeBarProps()
    const view = render(<PrismTelemetryBar {...bar.props} />)
    fireEvent.click(view.container.querySelector('[data-card="context"]')!)
    if (card === 'speed') fireEvent.click(view.baseElement.querySelector('[data-card="speed"]')!)
    const panel = view.baseElement.querySelector(`#${card}-card`)!
    expect(panel.parentElement).toBe(document.body)
    if (reason === 'unmount') view.unmount()
    else {
      bar.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, ...(reason === 'enabled' ? { enabled: false } : { telemetryModule: 'off' }) }, 'memory', 2)
      view.rerender(<PrismTelemetryBar {...bar.props} />)
      expect(view.container.querySelector('#ag-prism-pulse-bar')).toBeNull()
      bar.instance.actions.syncSettings(DEFAULT_PRISM_SETTINGS, 'memory', 3)
      view.rerender(<PrismTelemetryBar {...bar.props} />)
      expect(view.container.querySelector('[data-card="context"]')?.getAttribute('aria-expanded')).toBe('false')
    }
    expect(panel.isConnected).toBe(false)
    expect(document.body.querySelector('#context-card, #speed-card')).toBeNull()
    view.unmount()
    bar.collector.destroy()
  })

  it('keeps cache misses visible when a cache hit rate rounds to a whole hundred', () => {
    localStorage.setItem(VIAL_MODE_STORAGE_KEY, 'bar')
    const bar = makeBarProps()
    bar.projData['tokenUsage'] = { uncachedInputTokens: 1, cacheReadTokens: 9999, cacheWriteTokens: 0, outputTokens: 0 }
    const view = render(<PrismTelemetryBar {...bar.props} />)
    fireEvent.click(view.container.querySelector('[data-card="context"]')!)
    expect(view.baseElement.querySelector('[data-card="cache"]')?.lastElementChild?.textContent).toBe('<100%')
    view.unmount()
    bar.collector.destroy()
  })

  it.each([
    [0, '0%', '100%'],
    [1, '<0.1%', '>99.9%'],
    [2700, '0.3%', '99.7%'],
    [470_000, '47%', '53%'],
    [470_500, '47.1%', '52.9%'],
    [999_999, '>99.9%', '<0.1%'],
    [1_000_000, '100%', '0%'],
  ])('reports nonzero and incomplete context occupancy without rounding to empty or full: %i', (tokens, used, free) => {
    localStorage.setItem(VIAL_MODE_STORAGE_KEY, 'bar')
    const bar = makeBarProps({ pressure: { projectedTokens: tokens, contextWindow: 1_000_000 } })
    const view = render(<PrismTelemetryBar {...bar.props} />)
    const trigger = view.getByRole('button', { name: `Context Window ${used}` })
    fireEvent.click(trigger)
    expect(view.getByRole('dialog').textContent).toContain(`${used} used · ${free} free`)
    expect(view.getByRole('dialog').textContent).toContain(`${formatTelemetryTokens(tokens)} / 1M`)
    view.unmount()
    bar.collector.destroy()
  })

  it('uses one native context trigger, shares RAF, and returns focus on Escape', () => {
    const pending = new Map<number, FrameRequestCallback>()
    let nextId = 0
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      const id = nextId++
      pending.set(id, callback)
      return id
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => { pending.delete(id) })
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((kind: string) =>
      kind === '2d' ? createMock2DContext() : null,
    )
    const peer = subscribePrismFrames(window, {
      clock: new PrismFrameClock(), targetFps: () => '60', onFrame: () => true,
    })
    const { props, collector } = makeBarProps()
    const view = render(<PrismTelemetryBar {...props} />)
    const trigger = view.getByRole('button', { name: /Context Window/ })
    expect(view.getAllByRole('button')).toEqual([view.container.querySelector('[data-ag-prism-inline-telemetry]'), trigger])
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog')
    fireEvent.click(trigger)
    expect(view.getByRole('dialog').contains(document.activeElement)).toBe(true)
    expect(pending.size).toBe(1)
    peer.stop()
    expect(pending.size).toBe(1)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(view.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    expect(pending.size).toBe(0)
    const unavailable = { ...props, useProjection: (() => undefined) as never }
    view.rerender(<PrismTelemetryBar {...unavailable} />)
    expect(view.queryByRole('button')).toBeNull()
    view.rerender(<PrismTelemetryBar {...props} />)
    expect(view.queryByRole('dialog')).toBeNull()
    view.unmount()
    collector.destroy()
    vi.restoreAllMocks()
  })

  it('reacts to published usage records and derives the selected session split without a collector prop', async () => {
    localStorage.setItem(VIAL_MODE_STORAGE_KEY, 'bar')
    const nowMs = Date.now()
    const collector = new UsageCollector({
      getConnection: () => ({ api: { sessions: {
        list: async () => ({ result: { ok: true, value: { items: [
          { sessionId: 's1', updatedAt: nowMs, projections: { values: { tokenUsage: { outputTokens: 1500 } } } },
          { sessionId: 'child', origin: 'subagent', parentSessionId: 's1', updatedAt: nowMs,
            projections: { values: { tokenUsage: { outputTokens: 600 } } } },
        ] } } }),
        history: async () => ({ result: { ok: false, error: { code: 'internal', message: 'history unavailable' } } }),
      } } }) as never,
      getSessions: () => undefined, getWorkspaces: () => undefined,
      storage: { getItem: () => null, setItem: vi.fn() },
    })
    const bar = makeBarProps()
    bar.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, motionLevel: 'off' }, 'memory', 1)
    const props = { ...bar.props, useUsage: bindSnapshotSelector(collector), useStore: bindSnapshotSelector(bar.instance.store) }
    const view = render(<PrismTelemetryBar {...props} />)
    fireEvent.click(view.container.querySelector('[data-card="context"]')!)
    expect(view.baseElement.querySelector('[data-ag-pulse-quotas]')).toBeNull()

    await act(async () => { await collector.refresh() })
    expect(view.baseElement.querySelector('[data-ag-pulse-quotas]')?.textContent).toBe('Main 1.5k · Sub(1) 600')
    expect(collector.getSnapshot().quotaSnapshot).toBeNull()

    view.rerender(<PrismTelemetryBar {...props} sessionId={'child' as never} />)
    expect(view.baseElement.querySelector('[data-ag-pulse-quotas]')).toBeNull()
    act(() => { bar.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'memory', 2) })
    expect(view.container.querySelector('#ag-prism-pulse-bar')).toBeNull()
    view.unmount()
    collector.destroy()
    bar.collector.destroy()
  })

  it('hides on blank hero or off mode; keeps its native seat despite Antigravity markers and renders details', async () => {
    const { instance, props } = makeBarProps({ composerPhase: 'blank' })
    const { container, baseElement, rerender } = render(<PrismTelemetryBar {...props} />)
    expect(container.querySelector('#ag-prism-pulse-bar')).toBeNull()

    // Active conversation renders bar
    const active = makeBarProps({ composerPhase: 'active' })
    rerender(<PrismTelemetryBar {...active.props} />)
    const bar = container.querySelector('#ag-prism-pulse-bar')
    expect(bar).not.toBeNull()
    expect(bar?.getAttribute('data-ag-prism-pulse-bar')).toBe('true')

    // Details use the existing context seat; throughput remains inside its popover.
    fireEvent.click(container.querySelector('[data-card="context"]')!)
    const speedBtn = baseElement.querySelector('[data-card="speed"]')!
    fireEvent.click(speedBtn)
    expect(baseElement.querySelector('#speed-card')).not.toBeNull()

    // Return to context details without changing the native trigger footprint.
    fireEvent.click(baseElement.querySelector('#speed-card button')!)
    const card = baseElement.querySelector('#context-card')!
    expect(card.getAttribute('data-ag-pulse-vial-mode')).toBe('vial')
    expect(card.getAttribute('data-ag-pulse-card-width')).toBe('396')
    expect(card.querySelector('canvas[data-vial-canvas="true"]')).not.toBeNull()

    // Hover + Focus/Blur layer slice updates readout
    const slice0 = card.querySelector('[data-layer-slice="0"]')!
    fireEvent.pointerEnter(slice0)
    expect(card.querySelector('[data-ag-pulse-telemetry-left]')?.textContent).toContain('System & Rules')
    fireEvent.pointerLeave(slice0)
    expect(card.querySelector('[data-ag-pulse-telemetry-left]')?.textContent).toContain('TTFT')
    fireEvent.focus(slice0)
    expect(card.querySelector('[data-ag-pulse-telemetry-left]')?.textContent).toContain('System & Rules')
    fireEvent.blur(slice0)
    expect(card.querySelector('[data-ag-pulse-telemetry-left]')?.textContent).toContain('TTFT')

    // /compact button visible at >=80% and inserts '/compact' via inputActions.setDraft
    const ta = document.createElement('textarea')
    const cardWrap = document.createElement('div')
    cardWrap.setAttribute('data-composer-card', '')
    cardWrap.appendChild(ta)
    document.body.appendChild(cardWrap)

    const compactBtn = card.querySelector('[data-ag-pulse-compact="1"]') as HTMLButtonElement
    expect(compactBtn.hidden).toBe(false)
    fireEvent.click(compactBtn)
    expect(active.setDraft).toHaveBeenCalledWith('/compact')
    expect(compactBtn.textContent).toBe('Inserted')
    cardWrap.remove()

    // Toggle Vial -> Bar (304px) and persist in localStorage
    const modeBtn = card.querySelector('[data-mode]')!
    fireEvent.click(modeBtn)
    expect(localStorage.getItem(VIAL_MODE_STORAGE_KEY)).toBe('bar')
    expect(card.getAttribute('data-ag-pulse-vial-mode')).toBe('bar')
    expect(card.getAttribute('data-ag-pulse-card-width')).toBe('304')
    expect(card.querySelector('canvas[data-vial-canvas="true"]')).toBeNull()

    // Toggle back to Vial and drag/cancel header + visibilitychange pause/resume
    fireEvent.click(modeBtn)
    const hd = card.querySelector('[data-ag-pulse-vial-rail] > div > div')!
    fireEvent.pointerMove(hd, { clientX: 15 })
    fireEvent.pointerDown(hd, { clientX: 10 })
    fireEvent.pointerMove(hd, { clientX: 25 })
    fireEvent.pointerUp(hd)
    fireEvent.pointerDown(hd, { clientX: 10 })
    fireEvent.pointerCancel(hd)

    let docHidden = true
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => docHidden })
    document.dispatchEvent(new Event('visibilitychange'))
    docHidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    delete (document as unknown as { hidden?: boolean }).hidden

    // Quota groups render when QuotaSnapshotProvider returns live groups; test quota tabs + pace tiers + both mode
    vi.useFakeTimers()
    active.collector.setQuotaProvider({
      fetchSnapshot: async () => ({
        updatedAt: Date.now(),
        groups: [
          {
            id: 'deepseek',
            name: 'DeepSeek',
            fiveHour: { remaining: 0.10, resetAt: new Date(Date.now() + 3600_000).toISOString(), available: true },
            weekly: { remaining: 0.75, resetAt: new Date(Date.now() + 86400_000).toISOString(), available: true },
          },
          {
            id: 'extra',
            name: 'Extra',
            windows: {
              '5h': { remaining: 0.30, resetTime: Date.now() + 1800_000, available: true },
              weekly: { remaining: 0.85, resetTime: Date.now() + 86400_000, available: true },
            },
          },
          {
            id: 'okgroup',
            name: 'Healthy',
            fiveHour: { remaining: 0.90, expired: true, available: true },
            weekly: { remaining: 0.5, available: false },
          },
          {
            id: 'bad-rem',
            name: 'InvalidRem',
            fiveHour: { remaining: Number.NaN, available: true },
            weekly: { remaining: 0.6, available: true },
          },
          {
            id: 'unnamed-id',
            name: '',
            fiveHour: { remaining: 0.6, resetTime: Date.now() + 300_000, available: true },
          },
          {
            id: '',
            name: '',
            fiveHour: { remaining: 0.7, available: true },
          },
        ],
      }),
    })
    await act(async () => {
      await active.collector.refreshQuotas()
    })
    active.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, telemetryQuotaMode: 'both' }, 'memory', 2)
    rerender(<PrismTelemetryBar {...active.props} />)
    expect(baseElement.querySelector('[data-ag-pulse-quotas]')).not.toBeNull()

    // Switch quota tabs: DeepSeek (low pace / warnTier 2) -> Extra (tight) -> Healthy (ok) -> unnamed-id -> '' (fallback title)
    const tabs = Array.from(baseElement.querySelectorAll('[data-ag-pulse-quotas] button'))
    fireEvent.click(tabs[0]!)
    expect(baseElement.querySelector('[data-pace="low"]')).not.toBeNull()
    fireEvent.click(tabs[1]!)
    expect(baseElement.querySelector('[data-pace="tight"]')).not.toBeNull()
    fireEvent.click(tabs[2]!)
    expect(baseElement.querySelector('[data-pace="ok"]')).not.toBeNull()
    fireEvent.click(tabs[4]!)
    expect(baseElement.querySelector('[data-ag-pulse-quotas]')?.textContent).toContain('unnamed-id')
    fireEvent.click(tabs[5]!)
    expect(baseElement.querySelector('[data-ag-pulse-quotas]')?.textContent).toContain('Model Quota')

    // Click cache chip -> opens speed card; pointerdown outside closes it
    fireEvent.click(baseElement.querySelector('[data-card="cache"]')!)
    expect(baseElement.querySelector('#speed-card')).not.toBeNull()
    fireEvent.pointerDown(document.body)
    expect(baseElement.querySelector('#speed-card')).toBeNull()

    // Reopen context card and test visibility pause/resume + compact timer expiry + DOM textarea fallback
    fireEvent.click(container.querySelector('[data-card="context"]')!)
    const compactBtn2 = baseElement.querySelector('[data-ag-pulse-compact="1"]') as HTMLButtonElement
    const noActionProps = {
      ...active.props,
      inputActions: {} as never,
    }
    rerender(<PrismTelemetryBar {...noActionProps} />)
    const ta2 = document.createElement('textarea')
    const cardWrap2 = document.createElement('div')
    cardWrap2.setAttribute('data-composer-card', '')
    cardWrap2.appendChild(ta2)
    document.body.appendChild(cardWrap2)
    fireEvent.click(compactBtn2)
    expect(ta2.value).toBe('/compact')
    act(() => { vi.advanceTimersByTime(1500) })
    cardWrap2.remove()

    // Escape closes popover
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(baseElement.querySelector('#context-card')).toBeNull()

    // Light mode + mono/iris/amber + sub-80% critical=false + absent projections
    const nonCrit = makeBarProps({
      composerPhase: 'active',
      pressure: undefined as never,
    })
    nonCrit.instance.actions.syncEnvironment('en', 'light')
    nonCrit.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, accentTone: 'iris', telemetryModule: 'on', targetFps: 'native' }, 'memory', 3)
    const emptyProjProps = {
      ...nonCrit.props,
      useProjection: (() => undefined) as never,
    }
    rerender(<PrismTelemetryBar {...emptyProjProps} />)
    expect(container.querySelector('#ag-prism-pulse-bar')).toBeNull()
    nonCrit.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, accentTone: 'mono', targetFps: '120' }, 'memory', 4)
    rerender(<PrismTelemetryBar {...emptyProjProps} />)
    nonCrit.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, palette: 'warm', accentTone: 'cobalt', targetFps: '120' }, 'memory', 5)
    rerender(<PrismTelemetryBar {...emptyProjProps} />)
    nonCrit.instance.actions.syncEnvironment('en', 'dark')
    nonCrit.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, accentTone: 'mono', targetFps: '120' }, 'memory', 6)
    rerender(<PrismTelemetryBar {...emptyProjProps} />)
    nonCrit.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, accentTone: 'amber', targetFps: '180' }, 'memory', 7)
    rerender(<PrismTelemetryBar {...emptyProjProps} />)

    // Antigravity plugins have no ownership of the Harness context seat.
    ;(window as unknown as Record<string, unknown>).__agPulseRuntimeBridge = {}
    rerender(<PrismTelemetryBar {...active.props} />)
    expect(container.querySelector('[data-card="context"]')).not.toBeNull()
    delete (window as unknown as Record<string, unknown>).__agPulseRuntimeBridge

    const ext = document.createElement('div')
    ext.id = 'ag-pulse-status-bar'
    document.body.appendChild(ext)
    rerender(<PrismTelemetryBar {...active.props} />)
    expect(container.querySelector('[data-card="context"]')).not.toBeNull()
    ext.remove()

    // telemetryModule === 'off' hides bar
    active.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, telemetryModule: 'off' }, 'memory', 6)
    rerender(<PrismTelemetryBar {...active.props} />)
    expect(container.querySelector('#ag-prism-pulse-bar')).toBeNull()

    vi.useRealTimers()
    void instance
  })

  it('covers ResizeObserver tiers, RAF targetFps pacing, light/accent palettes, and unmount cleanup', () => {
    vi.useFakeTimers()
    const origRo = globalThis.ResizeObserver
    const origRaf = globalThis.requestAnimationFrame
    const origCancelRaf = globalThis.cancelAnimationFrame
    const roRef: { current: ResizeObserverCallback | null } = { current: null }
    globalThis.ResizeObserver = class MockRO {
      constructor(cb: ResizeObserverCallback) { roRef.current = cb }
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }

    const rafQueue: FrameRequestCallback[] = []
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafQueue.push(cb)
      return rafQueue.length
    })
    globalThis.cancelAnimationFrame = vi.fn()

    try {
      const modelRoot = document.createElement('div')
      modelRoot.setAttribute('data-model-selector-root', '')
      const modelLbl = document.createElement('span')
      modelLbl.setAttribute('data-model-label', '')
      modelLbl.textContent = 'DeepSeek-V4-Live'
      modelRoot.appendChild(modelLbl)
      document.body.appendChild(modelRoot)

      const toolbar = document.createElement('div')
      toolbar.setAttribute('data-composer-toolbar', '')
      Object.defineProperty(toolbar, 'clientWidth', { configurable: true, value: 360 })
      document.body.appendChild(toolbar)

      const lowLoad = makeBarProps({
        composerPhase: 'active',
        pressure: { projectedTokens: 200_000, contextWindow: 1_000_000 },
        breakdown: { systemTokens: 40_000, messageTokens: 120_000, toolsTokens: 40_000 },
      })
      lowLoad.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, targetFps: '60', accentTone: 'iris' }, 'memory', 2)
      const { container, baseElement, rerender, unmount } = render(<PrismTelemetryBar {...lowLoad.props} />,
        { container: toolbar, baseElement: document.body })

      document.dispatchEvent(new CustomEvent('dsh:prism:model-state'))
      roRef.current?.([], {} as ResizeObserver)

      // Open context card in Vial mode and pump RAF frames to exercise getTargetFrameIntervalMs('60','120','native')
      fireEvent.click(container.querySelector('[data-card="context"]')!)
      for (const t of [100, 102, 130]) {
        const cb = rafQueue.shift()
        cb?.(t)
      }

      // Pause via visibilitychange while RAF pending -> exercises cancelAnimationFrame branch
      let hiddenFlag = true
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hiddenFlag })
      document.dispatchEvent(new Event('visibilitychange'))
      hiddenFlag = false
      document.dispatchEvent(new Event('visibilitychange'))
      delete (document as unknown as { hidden?: boolean }).hidden

      // Switch through dark/light + mono/amber/iris/cobalt + targetFps 120/native and pump RAF each time
      lowLoad.instance.actions.syncEnvironment('en', 'light')
      lowLoad.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, targetFps: '120', accentTone: 'mono' }, 'memory', 3)
      rerender(<PrismTelemetryBar {...lowLoad.props} />)
      rafQueue.shift()?.(200)
      lowLoad.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, targetFps: 'native', accentTone: 'amber' }, 'memory', 4)
      rerender(<PrismTelemetryBar {...lowLoad.props} />)
      rafQueue.shift()?.(250)
      lowLoad.instance.actions.syncEnvironment('en', 'dark')
      lowLoad.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, targetFps: '180', accentTone: 'cobalt' }, 'memory', 5)
      rerender(<PrismTelemetryBar {...lowLoad.props} />)
      rafQueue.shift()?.(300)

      // Slice 0 hover -> leave on slice 1 exercises prev===idx ? -1 : prev mismatch
      const slice0 = baseElement.querySelector('[data-layer-slice="0"]')!
      const slice1 = baseElement.querySelector('[data-layer-slice="1"]')!
      fireEvent.pointerEnter(slice1)
      fireEvent.pointerLeave(slice0)
      fireEvent.focus(slice1)
      fireEvent.blur(slice0)

      // Toggle card twice -> close path & unmount while compact timer pending
      const highLoad = makeBarProps({ composerPhase: 'active' })
      rerender(<PrismTelemetryBar {...highLoad.props} />)
      fireEvent.click(baseElement.querySelector('[data-ag-pulse-compact="1"]')!)
      fireEvent.click(container.querySelector('[data-card="context"]')!)
      expect(baseElement.querySelector('#context-card')).toBeNull()

      // Test empty usage, inline plugin flag, warm follow-amber light, bad resetAt,
      // available:false, subagents-only idle, and clipboard-only compact
      const noCol = makeBarProps({
        composerPhase: 'active',
        pressure: { projectedTokens: 900_000, contextWindow: 1_000_000 },
      })
      noCol.instance.actions.syncEnvironment('en', 'light')
      noCol.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, palette: 'warm', accentTone: 'follow' }, 'memory', 6)
      const noColProps = {
        ...noCol.props,
        inputActions: {} as never,
      }
      rerender(<PrismTelemetryBar {...noColProps} />)
      fireEvent.click(container.querySelector('[data-card="context"]')!)
      fireEvent.pointerDown(baseElement.querySelector('[data-ag-pulse-vial-rail] > div > div')!, { clientX: 10 })
      fireEvent.pointerMove(baseElement.querySelector('[data-ag-pulse-vial-rail] > div > div')!, { clientX: 10.2 })
      const origClipboardDesc = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
      const writeTextSpy = vi.fn().mockResolvedValue(undefined)
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: writeTextSpy },
      })
      fireEvent.click(baseElement.querySelector('[data-ag-pulse-compact="1"]')!)
      expect(writeTextSpy).toHaveBeenCalledWith('/compact')
      expect(baseElement.querySelector('[data-ag-pulse-compact="1"]')?.textContent).toBe('Copied')
      if (origClipboardDesc !== undefined) {
        Object.defineProperty(navigator, 'clipboard', origClipboardDesc)
      } else {
        delete (navigator as unknown as { clipboard?: unknown }).clipboard
      }

      // A stale Antigravity marker cannot remove the Harness context control.
      ;(window as unknown as Record<string, unknown>).__agPulseInlineInstalled = true
      rerender(<PrismTelemetryBar {...noColProps} />)
      expect(container.querySelector('[data-card="context"]')).not.toBeNull()
      delete (window as unknown as Record<string, unknown>).__agPulseInlineInstalled

      unmount()
      toolbar.remove()
      modelRoot.remove()
    } finally {
      globalThis.ResizeObserver = origRo
      globalThis.requestAnimationFrame = origRaf
      globalThis.cancelAnimationFrame = origCancelRaf
      vi.useRealTimers()
    }
  })

  it('repaints static Vial canvas on hoveredSlice and fill changes under motionLevel off, and sanitizes NaN/Infinity physics & telemetry', () => {
    // Bug 4: vial-core injectFingerPoke(NaN/Infinity) + isSettled()
    const phys = createWaterVialPhysics({ fill: 0.5, streaming: false })
    phys.injectFingerPoke(Number.NaN, Number.NaN, Number.NaN, Number.NaN)
    phys.injectFingerPoke(Infinity, Infinity, -Infinity, Infinity)
    phys.step(0.016)
    const snap = phys.getSnapshot()
    expect(Number.isFinite(snap.tiltAngle)).toBe(true)
    expect(Number.isFinite(snap.tiltVel)).toBe(true)
    expect(Number.isFinite(snap.waveEnergy)).toBe(true)

    // Bug 5: telemetry-core Infinity/NaN guards
    const badWin = deriveSessionTelemetry({
      nodes: [{ kind: 'assistant', id: 'a1', turn: 1 } as unknown as ConversationNode],
      running: false,
      contextPressure: { projectedTokens: 128_000, contextWindow: Infinity },
      contextBreakdown: { systemTokens: Infinity, messageTokens: Number.NaN, toolsTokens: 10_000 },
      sessionStats: {
        turns: Number.NaN,
        steps: 1,
        llmMs: 1000,
        toolMs: 500,
        ttftMs: 100,
        ttftSteps: 1,
        decodeMs: 500,
        decodeTokens: 20,
      },
    })
    expect(badWin.maxTokens).toBe(DEFAULT_VIAL_MAX_TOKENS)
    expect(Number.isFinite(badWin.usedFraction)).toBe(true)
    expect(badWin.ratios.every(Number.isFinite)).toBe(true)
    expect(badWin.rounds).toBe(1)

    const allInfRatios = calcLayerRatios(0.5, Infinity, {
      systemTokens: Infinity,
      messageTokens: Infinity,
      toolsTokens: Infinity,
    })
    expect(allInfRatios.every(Number.isFinite)).toBe(true)
    expect(allInfRatios[0] + allInfRatios[1] + allInfRatios[2]).toBeCloseTo(0.5, 4)

    // Minor: PrismTelemetryBar static Vial repaint under motionLevel: 'off'
    const mock2d = createMock2DContext()
    const getCtxSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(((kind: string) => (kind === '2d' ? mock2d : null)) as never)

    try {
      const bar = makeBarProps({
        composerPhase: 'active',
        pressure: { projectedTokens: 256_000, contextWindow: 1_000_000 },
        breakdown: { systemTokens: 50_000, messageTokens: 156_000, toolsTokens: 50_000 },
      })
      bar.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, motionLevel: 'off' }, 'memory', 2)
      const { container, baseElement, rerender } = render(<PrismTelemetryBar {...bar.props} />)

      fireEvent.click(container.querySelector('[data-card="context"]')!)
      const clearCallsAfterMount = (mock2d.clearRect as ReturnType<typeof vi.fn>).mock.calls.length

      fireEvent.pointerEnter(baseElement.querySelector('[data-layer-slice="0"]')!)
      const clearCallsAfterHover = (mock2d.clearRect as ReturnType<typeof vi.fn>).mock.calls.length
      expect(clearCallsAfterHover).toBeGreaterThan(clearCallsAfterMount)

      const updated = makeBarProps({
        composerPhase: 'active',
        pressure: { projectedTokens: 600_000, contextWindow: 1_000_000 },
        breakdown: { systemTokens: 100_000, messageTokens: 400_000, toolsTokens: 100_000 },
      })
      updated.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, motionLevel: 'off' }, 'memory', 3)
      rerender(<PrismTelemetryBar {...updated.props} />)
      const clearCallsAfterFill = (mock2d.clearRect as ReturnType<typeof vi.fn>).mock.calls.length
      expect(clearCallsAfterFill).toBeGreaterThan(clearCallsAfterHover)

      // Hidden under reduceMotion defers wake until visible
      let docHidden = true
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => docHidden })
      fireEvent.pointerLeave(baseElement.querySelector('[data-layer-slice="0"]')!)
      docHidden = false
      document.dispatchEvent(new Event('visibilitychange'))
      delete (document as unknown as { hidden?: boolean }).hidden

      // M3B polish #3: PrismTelemetryBar re-steps vial when telemetry.ratios changes at constant usedFraction
      const ratioChanged = makeBarProps({
        composerPhase: 'active',
        pressure: { projectedTokens: 600_000, contextWindow: 1_000_000 },
        breakdown: { systemTokens: 300_000, messageTokens: 200_000, toolsTokens: 100_000 },
      })
      ratioChanged.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, motionLevel: 'off' }, 'memory', 4)
      const clearBeforeRatio = (mock2d.clearRect as ReturnType<typeof vi.fn>).mock.calls.length
      rerender(<PrismTelemetryBar {...ratioChanged.props} />)
      expect((mock2d.clearRect as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(clearBeforeRatio)

      // M3B polish #5: simultaneous Infinity in llmMs/toolMs & splitTiming produces finite ratios
      const infTimingTelemetry = deriveSessionTelemetry({
        nodes: [],
        running: false,
        contextPressure: { projectedTokens: 500_000, contextWindow: 1_000_000 },
        sessionStats: {
          turns: 1,
          steps: 1,
          llmMs: Infinity,
          toolMs: Infinity,
          ttftMs: 100,
          ttftSteps: 1,
          decodeMs: 100,
          decodeTokens: 10,
        },
      })
      expect(infTimingTelemetry.ratios.every(Number.isFinite)).toBe(true)
      const infSplitRatios = calcLayerRatios(0.5, 1_000_000, undefined, {
        modelSeconds: Infinity,
        toolSeconds: Infinity,
      })
      expect(infSplitRatios.every(Number.isFinite)).toBe(true)
    } finally {
      getCtxSpy.mockRestore()
    }
  })

  it('covers subagent badges, critLight, latestTps===null, ResizeObserver parentElement fallback, localStorage throw, and non-Escape keydown', () => {
    const origRo = globalThis.ResizeObserver
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage disabled')
    })
    try {
      const roCallbacks: ResizeObserverCallback[] = []
      globalThis.ResizeObserver = class MockRO2 {
        constructor(cb: ResizeObserverCallback) { roCallbacks.push(cb) }
        observe = vi.fn()
        unobserve = vi.fn()
        disconnect = vi.fn()
      }

      // Detached container -> toolbar === null early return inside ResizeObserver effect
      const detached = document.createElement('div')
      const detachedBar = makeBarProps({ composerPhase: 'active' })
      const detachedRender = render(<PrismTelemetryBar {...detachedBar.props} />, { container: detached })
      detachedRender.unmount()

      // Mount with stored 'bar' mode -> covers readStoredVialMode() === 'bar'
      getItemSpy.mockRestore()
      localStorage.setItem(VIAL_MODE_STORAGE_KEY, 'bar')

      // Parent div without [data-composer-toolbar], clientWidth===0, getBoundingClientRect().width 0 then 500
      const plainHostParent = document.createElement('div')
      let rectW = 0
      Object.defineProperty(plainHostParent, 'clientWidth', { configurable: true, value: 0 })
      plainHostParent.getBoundingClientRect = () => ({
        left: 0, top: 0, width: rectW, height: 40, right: rectW, bottom: 40, x: 0, y: 0, toJSON: () => ({}),
      })
      document.body.appendChild(plainHostParent)

      const bar = makeBarProps({
        composerPhase: 'active',
        pressure: { projectedTokens: 900_000, contextWindow: 1_000_000 },
        breakdown: { systemTokens: 100_000, messageTokens: 800_000, toolsTokens: 0 },
      })
      bar.instance.actions.syncEnvironment('en', 'light') // critLight!

      // Collector with child subagent session -> telemetry.subagents > 0 without quotaGroups
      const subCollector = new UsageCollector({
        getConnection: () => undefined,
        getSessions: () => undefined,
        getWorkspaces: () => undefined,
        storage: {
          getItem: () => JSON.stringify({
            s1: {
              sessionId: 's1',
              updatedAt: 1000,
              cwd: '/repo',
              subagent: false,
              parentSessionId: '',
              calls: 1,
              hasModelDetail: false,
              days: { '2026-11-27': { calls: 1, input: 800, output: 200, cacheRead: 0, cacheWrite: 0, total: 1000, hours: [], models: {} } },
            },
            's-sub': {
              sessionId: 's-sub',
              updatedAt: 1001,
              cwd: '/repo',
              subagent: true,
              parentSessionId: 's1',
              calls: 1,
              hasModelDetail: false,
              days: { '2026-11-27': { calls: 1, input: 3000, output: 1000, cacheRead: 0, cacheWrite: 0, total: 4000, hours: [], models: {} } },
            },
          }),
          setItem: vi.fn(),
        },
      })
      subCollector.attach()

      // Override sessionStats so latestTps === null while tps > 0 (decodeMs: 0, decodeTokens: 0, totalTokens > 0, llmMs > 0)
      const propsWithSub = {
        ...bar.props,
        useUsage: bindSnapshotSelector(subCollector),
        useProjection: (k: string) => {
          if (k === 'contextPressure') return { projectedTokens: 900_000, contextWindow: 1_000_000 }
          if (k === 'contextBreakdown') return { systemTokens: 100_000, messageTokens: 800_000, toolsTokens: 0 }
          if (k === 'tokenUsage') return { uncachedInputTokens: 20_000, cacheReadTokens: 80_000, cacheWriteTokens: 0, outputTokens: 5_000 }
          if (k === 'sessionStats') return { turns: 2, steps: 2, llmMs: 2000, toolMs: 500, ttftMs: 500, ttftSteps: 1, decodeMs: 0, decodeTokens: 0 }
          return undefined
        },
      } as unknown as ComponentProps<typeof PrismTelemetryBar>

      const { container, baseElement, unmount } = render(<PrismTelemetryBar {...propsWithSub} />,
        { container: plainHostParent, baseElement: document.body })
      rectW = 500
      act(() => {
        roCallbacks[roCallbacks.length - 1]?.([], {} as ResizeObserver)
      })

      // Open context card (initially 'bar'), then toggle to 'vial' so pvFt renders with latestTps === null
      fireEvent.click(container.querySelector('[data-card="context"]')!)
      expect(baseElement.querySelector('[data-ag-pulse-quotas]')?.textContent).toBe('Main 1k · Sub(1) 4k')
      fireEvent.click(baseElement.querySelector('[data-mode]')!)
      expect(baseElement.querySelector('canvas[data-vial-canvas="true"]')).not.toBeNull()
      expect(baseElement.querySelector('[data-layer-slice="2"]')?.getAttribute('data-active')).toBe('0')
      expect(baseElement.querySelector('[data-ag-pulse-quotas]')?.textContent).toContain('Sub(1)')

      // Non-Escape keydown leaves card open
      fireEvent.keyDown(document, { key: 'Enter' })
      expect(baseElement.querySelector('#context-card')).not.toBeNull()

      subCollector.destroy()
      unmount()
      plainHostParent.remove()
    } finally {
      getItemSpy.mockRestore()
      globalThis.ResizeObserver = origRo
    }
  })
})
