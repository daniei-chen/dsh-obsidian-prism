// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMascotCastingStage } from '../src/theme/client/runtime/upstream-dual-mascot-rig.js'
import { MOTION_OCCLUDED_ATTRIBUTE, MOTION_VISIBILITY_EVENT } from '../src/theme/shared/window-visibility.ts'

type GlState = {
  lost: boolean
  loseCalls: number
  drawCalls: number
  programsCreated: number
  imageUploads: number
}

type CanvasRecord = {
  gl?: Record<string, unknown>
  claimed?: boolean
  ctx2d?: { __draws: number }
  webglRequests?: number
}

const cleanups: Array<() => void> = []
let records = new WeakMap<HTMLCanvasElement, CanvasRecord>()
let makeGl: (() => Record<string, unknown> | null) | null = null

class FakeImage {
  static instances: FakeImage[] = []
  decoding = ''
  naturalWidth = 0
  naturalHeight = 0
  width = 0
  height = 0
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  src = ''
  constructor() { FakeImage.instances.push(this) }
}

function newGlState(): GlState {
  return { lost: false, loseCalls: 0, drawCalls: 0, programsCreated: 0, imageUploads: 0 }
}

function createFakeGl(state: GlState, options: { failCompile?: boolean } = {}) {
  const methods: Record<string, unknown> = {
    isContextLost: () => state.lost,
    getExtension: (name: string) => {
      if (name !== 'WEBGL_lose_context') return null
      return { loseContext: () => { state.loseCalls += 1; state.lost = true } }
    },
    createShader: () => ({}),
    createProgram: () => { state.programsCreated += 1; return {} },
    createVertexArray: () => ({}),
    createBuffer: () => ({}),
    createTexture: () => ({}),
    createFramebuffer: () => ({}),
    createRenderbuffer: () => ({}),
    getShaderParameter: () => !options.failCompile,
    getProgramParameter: () => !options.failCompile,
    getUniformLocation: (_program: unknown, name: string) => ({ name }),
    checkFramebufferStatus: () => 0x8cd5,
    drawArrays: () => { state.drawCalls += 1 },
    texImage2D: (...args: unknown[]) => {
      if (args.length === 6 && args[5] && typeof args[5] === 'object') state.imageUploads += 1
    },
  }
  return new Proxy(methods, {
    get(target, prop) {
      if (typeof prop === 'symbol') return undefined
      if (prop in target) return target[prop as string]
      if (/^[A-Z][A-Z0-9_]*$/.test(prop)) return prop === 'FRAMEBUFFER_COMPLETE' ? 0x8cd5 : 1
      return () => undefined
    },
  }) as Record<string, unknown>
}

function create2dMock() {
  const gradient = { addColorStop() {} }
  const target: Record<string, any> = {
    __draws: 0,
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    fillRect: () => { target.__draws += 1 },
    fill: () => { target.__draws += 1 },
    stroke: () => { target.__draws += 1 },
    drawImage: () => { target.__draws += 1 },
  }
  return new Proxy(target, {
    get(t, prop) {
      if (prop in t) return t[prop]
      if (typeof prop === 'symbol') return undefined
      return () => undefined
    },
    set(t, prop, value) {
      t[prop as string] = value
      return true
    },
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  records = new WeakMap()
  makeGl = null
  FakeImage.instances = []
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return new DOMRect(0, 0, 760, 428)
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, type: string) {
    const rec = records.get(this) || {}
    if (type === 'webgl2') {
      rec.webglRequests = (rec.webglRequests || 0) + 1
      if (rec.gl) { records.set(this, rec); return rec.gl }
      if (!makeGl) { records.set(this, rec); return null }
      const gl = makeGl()
      if (gl) {
        rec.gl = gl
        rec.claimed = true
      }
      records.set(this, rec)
      return gl as unknown as CanvasRenderingContext2D | null
    }
    if (type === '2d') {
      if (rec.claimed) { records.set(this, rec); return null }
      if (!rec.ctx2d) rec.ctx2d = create2dMock()
      records.set(this, rec)
      return rec.ctx2d
    }
    return null
  })
})

afterEach(() => {
  for (const dispose of cleanups.splice(0).reverse()) dispose()
  document.body.replaceChildren()
  document.documentElement.removeAttribute(MOTION_OCCLUDED_ATTRIBUTE)
  document.documentElement.removeAttribute('data-ag-cs-win-blur')
  delete (globalThis as { __agStarTavernAtlas?: unknown }).__agStarTavernAtlas
  delete (globalThis as { __agOctopathTavernAtlas?: unknown }).__agOctopathTavernAtlas
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function createStage(options: { reducedMotion?: boolean } = {}) {
  const host = document.createElement('div')
  document.body.append(host)
  const stage = createMascotCastingStage({
    doc: document,
    sec: host,
    foldBody: host,
    getMainBlocks: () => [],
    getLang: () => 'en',
    uiText: () => ({}),
    getCurMascot: () => 'quad-minis',
    setMascotValue: () => undefined,
    isLightThemeNow: () => true,
    isReducedMotion: () => options.reducedMotion ?? true,
    syncRoot: () => undefined,
    BTN: '',
  })
  cleanups.push(() => { stage.dispose(); host.remove() })
  return { stage, host }
}

describe('casting stage WebGL lifecycle', () => {
  it('hot-swaps the upstream __agStarTavernAtlas, drops late images from a released atlas and never writes the legacy global', () => {
    const states: GlState[] = []
    makeGl = () => {
      const state = newGlState()
      states.push(state)
      return createFakeGl(state)
    }
    vi.stubGlobal('Image', FakeImage)
    const atlasA = {
      wallDataUrl: 'atlas-a-wall',
      floorDataUrl: 'atlas-a-floor',
      propsDataUrl: 'atlas-a-props',
      rects: { rug: { x: 0, y: 0, w: 16, h: 8 } },
    }
    const atlasB = {
      wallDataUrl: 'atlas-b-wall',
      floorDataUrl: 'atlas-b-floor',
      propsDataUrl: 'atlas-b-props',
      rects: { rug: { x: 0, y: 0, w: 32, h: 16 }, hearth: { x: 4, y: 4, w: 24, h: 24 } },
    }
    ;(globalThis as { __agStarTavernAtlas?: unknown }).__agStarTavernAtlas = atlasA

    const { stage } = createStage()
    stage.open()
    expect(stage.getBackend()).toBe('webgl2')
    expect(FakeImage.instances).toHaveLength(3)
    expect(FakeImage.instances.map(image => image.src)).toEqual(['atlas-a-wall', 'atlas-a-floor', 'atlas-a-props'])
    const staleOnloads = FakeImage.instances.map(image => image.onload)

    ;(globalThis as { __agStarTavernAtlas?: unknown }).__agStarTavernAtlas = atlasB
    stage.renderNow()
    expect(FakeImage.instances).toHaveLength(6)
    expect(FakeImage.instances.slice(0, 3).every(image => image.onload === null)).toBe(true)
    expect(FakeImage.instances.slice(3).map(image => image.src)).toEqual(['atlas-b-wall', 'atlas-b-floor', 'atlas-b-props'])

    const uploadsBeforeStale = states[0]!.imageUploads
    for (const onload of staleOnloads) onload?.()
    expect(states[0]!.imageUploads).toBe(uploadsBeforeStale)
    expect(stage.getWebGLStats().atlasLoaded).toEqual({ wall: false, floor: false, props: false })

    for (const image of FakeImage.instances.slice(3)) {
      image.naturalWidth = 512
      image.naturalHeight = 288
      image.onload?.()
    }
    expect(stage.getWebGLStats().atlasLoaded).toEqual({ wall: true, floor: true, props: true })
    expect(states[0]!.imageUploads).toBe(uploadsBeforeStale + 3)
    expect((globalThis as { __agOctopathTavernAtlas?: unknown }).__agOctopathTavernAtlas).toBeUndefined()
    expect((globalThis as { __agStarTavernAtlas?: unknown }).__agStarTavernAtlas).toBe(atlasB)
  })

  it('keeps the WebGL context during loss, rebuilds resources on restore and releases them on close', () => {
    const states: GlState[] = []
    makeGl = () => {
      const state = newGlState()
      states.push(state)
      return createFakeGl(state)
    }
    const { stage } = createStage()
    const firstCanvas = stage.canvas as HTMLCanvasElement
    stage.open()
    expect(stage.getBackend()).toBe('webgl2')
    const firstState = states[0]!
    const firstGl = records.get(firstCanvas)!.gl!
    expect(firstState.programsCreated).toBe(4)
    const drawsBefore = firstState.drawCalls
    stage.renderNow()
    expect(firstState.drawCalls).toBeGreaterThan(drawsBefore)

    firstState.lost = true
    const lostEvent = new Event('webglcontextlost', { cancelable: true })
    firstCanvas.dispatchEvent(lostEvent)
    expect(lostEvent.defaultPrevented).toBe(true)
    expect(stage.getBackend()).toBe('canvas2d')
    expect(stage.canvas).not.toBe(firstCanvas)
    expect(firstCanvas.hidden).toBe(true)
    expect(firstCanvas.style.display).toBe('none')
    const fallbackCanvas = stage.canvas as HTMLCanvasElement
    const stageFrame = fallbackCanvas.parentElement!
    expect(stageFrame.querySelectorAll('canvas')).toHaveLength(2)
    expect(records.get(fallbackCanvas)!.ctx2d!.__draws).toBeGreaterThan(0)
    expect(firstState.loseCalls).toBe(0)
    expect(firstState.programsCreated).toBe(4)

    const fallbackDraws = records.get(fallbackCanvas)!.ctx2d!.__draws
    stage.renderNow()
    expect(records.get(fallbackCanvas)!.ctx2d!.__draws).toBeGreaterThan(fallbackDraws)
    expect(stage.canvas).toBe(fallbackCanvas)

    firstState.lost = false
    firstCanvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(stage.getBackend()).toBe('webgl2')
    expect(stage.getWebGLStats()).not.toBeNull()
    expect(stage.canvas).toBe(firstCanvas)
    expect(firstCanvas.hidden).toBe(false)
    expect(firstCanvas.style.display).toBe('block')
    expect(stageFrame.querySelectorAll('canvas')).toHaveLength(1)
    expect(records.get(firstCanvas)!.gl).toBe(firstGl)
    expect(firstState.programsCreated).toBe(8)
    expect(firstState.loseCalls).toBe(0)
    const restoredDraws = firstState.drawCalls
    stage.renderNow()
    expect(firstState.drawCalls).toBeGreaterThan(restoredDraws)

    stage.close()
    expect(firstState.loseCalls).toBe(1)
    expect(firstState.lost).toBe(true)
    expect(firstCanvas.isConnected).toBe(false)
    expect(stage.getWebGLStats()).toBeNull()
    expect(stage.canvas).not.toBe(firstCanvas)
    expect([stage.canvas.width, stage.canvas.height]).toEqual([0, 0])
    expect(stageFrame.querySelectorAll('canvas')).toHaveLength(1)

    const freshCanvas = stage.canvas as HTMLCanvasElement
    stage.open()
    expect(stage.getBackend()).toBe('webgl2')
    expect(stage.canvas).toBe(freshCanvas)
    expect(states).toHaveLength(2)
    expect(states[1]!.programsCreated).toBe(4)
    expect(firstState.loseCalls).toBe(1)
  })

  it('reclaims both canvases when VRAM is reclaimed during the 2D context-loss fallback', () => {
    const states: GlState[] = []
    makeGl = () => {
      const state = newGlState()
      states.push(state)
      return createFakeGl(state)
    }
    const { stage } = createStage()
    const primary = stage.canvas as HTMLCanvasElement
    stage.open()
    const firstState = states[0]!
    firstState.lost = true
    primary.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    const fallback = stage.canvas as HTMLCanvasElement
    expect(fallback).not.toBe(primary)
    expect(stage.getBackend()).toBe('canvas2d')
    const stageFrame = fallback.parentElement!
    expect(stageFrame.querySelectorAll('canvas')).toHaveLength(2)

    stage.close()
    expect(primary.isConnected).toBe(false)
    expect(fallback.isConnected).toBe(false)
    expect(stage.getWebGLStats()).toBeNull()
    expect(stage.canvas).not.toBe(primary)
    expect(stage.canvas).not.toBe(fallback)
    expect([stage.canvas.width, stage.canvas.height]).toEqual([0, 0])
    expect(stageFrame.querySelectorAll('canvas')).toHaveLength(1)
    expect(firstState.loseCalls).toBe(0)

    stage.open()
    expect(stage.getBackend()).toBe('webgl2')
    expect(states).toHaveLength(2)
    expect(stage.canvas).not.toBe(primary)
    expect(stage.canvas).not.toBe(fallback)
  })

  it('latches 2D and rotates off a WebGL-claimed canvas when stage initialization fails', () => {
    const states: GlState[] = []
    makeGl = () => {
      const state = newGlState()
      states.push(state)
      return createFakeGl(state, { failCompile: true })
    }
    const { stage } = createStage()
    const claimedCanvas = stage.canvas as HTMLCanvasElement
    stage.open()
    expect(stage.getBackend()).toBe('canvas2d')
    expect(stage.canvas).not.toBe(claimedCanvas)
    expect(claimedCanvas.isConnected).toBe(false)
    expect(stage.canvas.width).toBeGreaterThan(0)
    expect(records.get(stage.canvas as HTMLCanvasElement)!.webglRequests ?? 0).toBe(0)

    stage.renderNow()
    stage.renderNow()
    stage.renderNow()
    expect(records.get(stage.canvas as HTMLCanvasElement)!.webglRequests ?? 0).toBe(0)
    expect(stage.getBackend()).toBe('canvas2d')
    expect(states).toHaveLength(1)
  })

  it('keeps WebGL across ordinary blur and 80% coverage pauses, then resumes on the same canvas', () => {
    const states: GlState[] = []
    makeGl = () => {
      const state = newGlState()
      states.push(state)
      return createFakeGl(state)
    }
    const { stage } = createStage({ reducedMotion: true })
    stage.open()
    expect(stage.getBackend()).toBe('webgl2')
    const canvas = stage.canvas as HTMLCanvasElement
    const state = states[0]!

    document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('pointerleave'))
    const drawsBeforeBlur = state.drawCalls
    stage.renderNow()
    expect(state.drawCalls).toBeGreaterThan(drawsBeforeBlur)
    expect(stage.canvas).toBe(canvas)
    expect(stage.getBackend()).toBe('webgl2')

    document.documentElement.setAttribute(MOTION_OCCLUDED_ATTRIBUTE, '1')
    window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
    expect(state.loseCalls).toBe(0)
    expect(stage.getWebGLStats()).not.toBeNull()
    expect(stage.canvas).toBe(canvas)
    const drawsWhileCovered = state.drawCalls
    stage.renderNow()
    expect(state.drawCalls).toBe(drawsWhileCovered)

    document.documentElement.removeAttribute(MOTION_OCCLUDED_ATTRIBUTE)
    window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
    expect(state.drawCalls).toBeGreaterThan(drawsWhileCovered)
    expect(stage.getBackend()).toBe('webgl2')
    expect(stage.canvas).toBe(canvas)
    expect(stage.getActiveRafId()).toBe(0)
  })
})
