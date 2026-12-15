// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  computeNebulaLobes,
  createGlyphMatrixRenderer,
  createHorizonGlowRenderer,
  createWaveField,
  glyphAt,
  hash2d,
  spectrumRgb,
  type NebulaLobe,
} from '../src/theme/client/runtime/ripple-engine.ts'
import { HOME_RIPPLE_IDLE_SLEEP_MS, HomeRippleController } from '../src/theme/client/runtime/home-ripple-controller.ts'
import {
  computeConvAuraOptics,
  CONV_AURA_IDLE_SLEEP_MS,
  CONV_AURA_LONG_TASK_MS,
  ConvAuraController,
} from '../src/theme/client/runtime/conv-aura-controller.ts'

function create2DCtx(putImageDataSpy = vi.fn()) {
  return {
    font: '',
    textBaseline: '',
    fillStyle: '',
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    fillText: vi.fn(),
    fillRect: vi.fn(),
    createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: putImageDataSpy,
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  } as unknown as CanvasRenderingContext2D
}

function createWebGL2Ctx(linkOk = true) {
  return {
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    LINK_STATUS: 3,
    TRIANGLES: 4,
    createShader: vi.fn(() => ({})),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    createProgram: vi.fn(() => ({})),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    deleteShader: vi.fn(),
    getProgramParameter: vi.fn(() => linkOk),
    deleteProgram: vi.fn(),
    getUniformLocation: vi.fn(() => ({})),
    viewport: vi.fn(),
    useProgram: vi.fn(),
    uniform2f: vi.fn(),
    uniform1f: vi.fn(),
    uniform3f: vi.fn(),
    uniform4f: vi.fn(),
    drawArrays: vi.fn(),
  }
}

describe('Feature #16: ASCII Matrix Ripple & 32% Conversation Horizon Aura', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.replaceChildren()
    document.documentElement.removeAttribute('data-has-browser-hole')
    document.documentElement.removeAttribute('data-ag-cs-wallpaper')
    document.documentElement.removeAttribute('data-prism-motion-occluded')
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('suppresses the retained native home renderer while wallpaper is active and restores it on disable', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    document.documentElement.setAttribute('data-ag-cs-style', '1')
    document.documentElement.setAttribute('data-ag-cs-motion', 'standard')
    const hero = document.createElement('div'); hero.setAttribute('data-phase', 'hero'); document.body.append(hero)
    const controller = new HomeRippleController(document, undefined, undefined, true)
    try {
      controller.attach()
      expect(hero.querySelector('.ag-cs-ripple-host')).not.toBeNull()
      document.documentElement.setAttribute('data-ag-cs-wallpaper', 'true')
      controller.syncMount()
      expect(document.querySelector('.ag-cs-ripple-host')).toBeNull()
      document.documentElement.removeAttribute('data-ag-cs-wallpaper')
      controller.syncMount()
      expect(hero.querySelector('.ag-cs-ripple-host')).not.toBeNull()
    } finally {
      controller.destroy()
      for (const name of ['data-ag-cs-style', 'data-ag-cs-motion', 'data-ag-cs-wallpaper']) document.documentElement.removeAttribute(name)
    }
  })

  it('unmounts the native conversation renderer when wallpaper hides the aura and restores it independently of ripple intensity', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const root = document.documentElement
    root.setAttribute('data-ag-cs-style', '1')
    root.setAttribute('data-ag-cs-motion', 'standard')
    document.body.innerHTML = '<main><div data-conversation-content data-content-phase="active"></div></main>'
    const controller = new ConvAuraController(document, undefined, undefined, true, () => 'active')
    const canvas = () => document.querySelector('.ag-cs-conv-glow')
    try {
      controller.attach()
      for (const attr of ['data-has-browser-hole', 'data-has-drawer-browser-hole']) {
        const region = document.querySelector('main')!
        region.setAttribute(attr, 'true')
        await vi.advanceTimersByTimeAsync(50)
        expect(canvas()).toBeNull()
        region.removeAttribute(attr)
        await vi.advanceTimersByTimeAsync(50)
        expect(canvas()).not.toBeNull()
      }
      const nativeBrowser = document.createElement('section')
      nativeBrowser.setAttribute('data-sidebar-right-panel', 'fullscreen')
      nativeBrowser.setAttribute('data-sidebar-right-open', '')
      nativeBrowser.setAttribute('data-sidebar-right-session', 'active')
      const browserTab = document.createElement('div')
      browserTab.setAttribute('data-sidebar-right-tab', '')
      const browserFrame = document.createElement('iframe')
      browserTab.append(browserFrame)
      nativeBrowser.append(browserTab)
      document.body.append(nativeBrowser)
      await vi.advanceTimersByTimeAsync(50)
      expect(canvas()).not.toBeNull() // An unrelated preview iframe is not a browser tab.
      browserFrame.setAttribute('data-sidebar-browser-frame', 'iframe')
      await vi.advanceTimersByTimeAsync(50)
      expect(canvas()).toBeNull()
      browserTab.setAttribute('aria-hidden', 'true')
      await vi.advanceTimersByTimeAsync(50)
      expect(canvas()).not.toBeNull()
      browserTab.removeAttribute('aria-hidden')
      await vi.advanceTimersByTimeAsync(50)
      expect(canvas()).toBeNull()
      nativeBrowser.setAttribute('data-sidebar-right-session', 'other-session')
      await vi.advanceTimersByTimeAsync(50)
      expect(canvas()).not.toBeNull()
      nativeBrowser.remove()
      await vi.advanceTimersByTimeAsync(50)

      const first = canvas()
      expect(first).not.toBeNull()
      root.setAttribute('data-ag-cs-wallpaper', 'true')
      root.setAttribute('data-prism-wallpaper-bottom-aura', 'true')
      await vi.advanceTimersByTimeAsync(50)
      expect(canvas()).toBe(first)
      root.setAttribute('data-prism-wallpaper-bottom-aura', 'false')
      await vi.advanceTimersByTimeAsync(50)
      expect(canvas()).toBeNull()
      expect(controller.isMounted()).toBe(false)
      root.setAttribute('data-prism-wallpaper-bottom-aura', 'true')
      await vi.advanceTimersByTimeAsync(50)
      expect(canvas()).not.toBeNull()
      expect(canvas()).not.toBe(first)
      root.setAttribute('data-prism-wallpaper-bottom-aura', 'false')
      root.removeAttribute('data-ag-cs-wallpaper')
      await vi.advanceTimersByTimeAsync(50)
      expect(document.querySelectorAll('.ag-cs-conv-glow')).toHaveLength(1)
    } finally {
      controller.destroy()
      for (const key of ['data-ag-cs-style', 'data-ag-cs-motion', 'data-ag-cs-wallpaper', 'data-prism-wallpaper-bottom-aura']) root.removeAttribute(key)
    }
  })

  it.each([true, false])('tracks CSS visibility only along fullscreen browser paths (native=%s)', async native => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const observe = vi.spyOn(MutationObserver.prototype, 'observe')
    const root = document.documentElement
    root.setAttribute('data-ag-cs-style', '1')
    document.body.innerHTML = '<style>.hidden-tab { display: none }</style>' +
      '<main data-phase="active" data-conversation-content data-content-phase="active" data-conversation-session="a"></main>' +
      '<section data-sidebar-right-panel="fullscreen" data-sidebar-right-open data-sidebar-right-session="a">' +
      '<div><iframe data-sidebar-browser-frame></iframe></div><aside></aside></section>'
    const panel = document.querySelector('section')!
    const frame = document.querySelector('iframe')!
    const tab = frame.parentElement!
    const controller = new ConvAuraController(document, undefined, undefined, native, () => 'a')
    const check = async (mounted: boolean) => {
      await vi.advanceTimersByTimeAsync(50)
      expect(document.querySelectorAll('.ag-cs-conv-glow')).toHaveLength(mounted ? 1 : 0)
    }
    try {
      controller.attach()
      await check(false)
      const sync = vi.spyOn(controller, 'syncState')
      tab.classList.add('unrelated')
      await check(false)
      expect(sync).not.toHaveBeenCalled()
      tab.classList.add('hidden-tab')
      await check(true)
      tab.classList.remove('hidden-tab')
      await check(false)
      frame.style.visibility = 'hidden'
      await check(true)
      frame.style.visibility = ''
      await check(false)
      panel.style.opacity = '0'
      await check(true)
      for (const [target, options] of observe.mock.calls) {
        if (!options?.attributeFilter?.some(key => key === 'class' || key === 'style')) continue
        expect([frame, tab, panel]).toContain(target)
        expect(options.subtree).toBeFalsy()
      }
      panel.removeAttribute('data-sidebar-right-open')
      await check(true)
      sync.mockClear()
      panel.style.opacity = '1'
      await check(true)
      expect(sync).not.toHaveBeenCalled()
      panel.setAttribute('data-sidebar-right-open', '')
      await check(false)
      tab.classList.add('hidden-tab')
      await check(true)
    } finally {
      controller.destroy()
      root.removeAttribute('data-ag-cs-style')
    }
  })

  it('reconciles native aura when the active session changes during its loading gap', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const root = document.documentElement
    root.setAttribute('data-ag-cs-style', '1')
    root.setAttribute('data-ag-cs-motion', 'standard')
    document.body.innerHTML = '<main data-prism-conversation-surface><div data-conversation-content data-content-phase="active" data-conversation-session="a"></div></main>' +
      '<section data-sidebar-right-panel="fullscreen" data-sidebar-right-open data-sidebar-right-session="a">' +
      '<iframe data-sidebar-browser-frame></iframe></section>'
    let activeSession = 'a'
    const controller = new ConvAuraController(document, undefined, undefined, true, () => activeSession)
    try {
      controller.attach()
      await vi.advanceTimersByTimeAsync(50)
      expect(controller.isMounted()).toBe(false)

      const sync = vi.spyOn(controller, 'syncState')
      controller.syncActiveSession() // Same-session model/effort notification.
      expect(sync).not.toHaveBeenCalled()
      activeSession = 'b'
      controller.syncActiveSession() // The B view has not mounted yet.
      expect(controller.isMounted()).toBe(true)
      const canvas = document.querySelector('main .ag-cs-conv-glow')
      expect(canvas).not.toBeNull()
      const bSeat = document.createElement('main')
      bSeat.setAttribute('data-prism-conversation-surface', '')
      bSeat.innerHTML = '<div data-conversation-content data-content-phase="active" data-conversation-session="b"></div>'
      document.body.append(bSeat)
      await vi.advanceTimersByTimeAsync(50)
      expect(bSeat.querySelector('.ag-cs-conv-glow')).toBe(canvas)
      expect(document.querySelectorAll('.ag-cs-conv-glow')).toHaveLength(1)

      activeSession = 'a'
      controller.syncActiveSession()
      expect(controller.isMounted()).toBe(false)
      document.querySelector('iframe')!.style.display = 'none'
      await vi.advanceTimersByTimeAsync(50)
      expect(controller.isMounted()).toBe(true)
    } finally {
      controller.destroy()
      root.removeAttribute('data-ag-cs-style')
      root.removeAttribute('data-ag-cs-motion')
    }
  })

  it('exercises ripple-engine wavefield, 3-lobe nebula, 2D glyph matrix, and WebGL2/2D horizon renderers', () => {
    expect(hash2d(3, 7)).toBeGreaterThanOrEqual(0)
    expect(glyphAt(1, 2, 5).length).toBe(1)
    for (const code of [0, 1, 2, 3, 4, 5] as const) {
      expect(spectrumRgb(0.4, true, code)).toHaveLength(3)
      expect(spectrumRgb(0.7, false, code)).toHaveLength(3)
    }

    const lobes: [NebulaLobe, NebulaLobe, NebulaLobe] = [
      { x: 0, y: 0, radius: 1, strength: 0, hue: 0 },
      { x: 0, y: 0, radius: 1, strength: 0, hue: 0 },
      { x: 0, y: 0, radius: 1, strength: 0, hue: 0 },
    ]
    computeNebulaLobes(1.5, 800, 600, false, lobes)
    expect(lobes[0].radius).toBeGreaterThan(0)
    computeNebulaLobes(1.5, 800, 600, true, lobes)
    expect(lobes[0].strength).toBeCloseTo(0.28)

    const wf = createWaveField(20, 12)
    expect(wf.active()).toBe(false)
    wf.advance(0.016)
    wf.skimmer(40, 40, 0, 0)
    expect(wf.active()).toBe(false)
    wf.skimmer(40, 40, 10, 5)
    expect(wf.active()).toBe(true)
    wf.advance(0.03)
    wf.clear()
    expect(wf.active()).toBe(false)
    wf.disturb(50, 50, 0.001)
    wf.advance(0.016)
    expect(wf.active()).toBe(false)

    // Null context fallbacks
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const nullCanvas = document.createElement('canvas')
    const nullMatrix = createGlyphMatrixRenderer(nullCanvas)
    expect(nullMatrix.mode).toBe('none')
    nullMatrix.resize(100, 100, 1)
    nullMatrix.setCalmZones([])
    nullMatrix.draw(wf, 1, { dark: true, spectrumCode: 0, ambientIntensity: 1, still: false })
    nullMatrix.reclaim()
    nullMatrix.dispose()

    const nullHorizon = createHorizonGlowRenderer(nullCanvas)
    expect(nullHorizon.mode).toBe('none')
    nullHorizon.resize(100, 100, 1)
    nullHorizon.draw({ timeSec: 1, dark: true, reach: 0.5, strength: 0.3, prism: 0.5, surge: 0, spectrumCode: 0, semanticCode: 0 })
    nullHorizon.reclaim()
    nullHorizon.dispose()

    // 2D matrix + 2D horizon
    const ctx2d = create2DCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
      kind === '2d' ? ctx2d : null) as never)
    const c2d = document.createElement('canvas')
    const mat2d = createGlyphMatrixRenderer(c2d)
    expect(mat2d.mode).toBe('2d')
    mat2d.resize(20, 90, 1)
    mat2d.draw(wf, 1.2, { dark: false, spectrumCode: 2, ambientIntensity: 1, still: false })
    mat2d.resize(140, 20, 1)
    mat2d.draw(wf, 1.2, { dark: false, spectrumCode: 2, ambientIntensity: 1, still: false })
    expect((ctx2d.fillText as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(0)
    mat2d.reclaim()
    expect(c2d.width).toBe(0)
    mat2d.dispose()

    const hor2d = createHorizonGlowRenderer(c2d)
    expect(hor2d.mode).toBe('2d')
    hor2d.resize(300, 100, 1)
    for (const sem of [0, 1, 2, 3] as const) {
      hor2d.draw({ timeSec: 1, dark: true, reach: 0.5, strength: 0.4, prism: 0.5, surge: 0, spectrumCode: 0, semanticCode: sem })
    }
    hor2d.reclaim()
    hor2d.dispose()

    // WebGL2 horizon + link fail fallback + createProgram/createShader null guards + contextlost/restored
    const glOk = createWebGL2Ctx(true)
    const strictAttach = vi.fn((prog: unknown) => {
      if (prog === null) throw new TypeError('attachShader called with null program')
    })
    glOk.attachShader = strictAttach
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      kind: string,
    ) {
      if (kind === 'webgl2' && this === cgl) return glOk as never
      return kind === '2d' ? ctx2d : null
    } as never)
    const wrapGl = document.createElement('div')
    const cgl = document.createElement('canvas')
    wrapGl.appendChild(cgl)
    const horGl = createHorizonGlowRenderer(cgl)
    expect(horGl.mode).toBe('webgl2')
    horGl.resize(400, 120, 1)
    horGl.draw({ timeSec: 1, dark: true, reach: 0.5, strength: 0.4, prism: 0.5, surge: 0.1, spectrumCode: 1, semanticCode: 0 })
    expect(glOk.drawArrays).toHaveBeenCalled()

    // Context lost creates sibling 2D fallback canvas, prevents default, routes draw/resize/reclaim, and restores cleanly
    const lostEv = new Event('webglcontextlost', { cancelable: true })
    cgl.dispatchEvent(lostEv)
    expect(lostEv.defaultPrevented).toBe(true)
    expect(cgl.style.display).toBe('none')
    expect(wrapGl.querySelectorAll('canvas')).toHaveLength(2)
    horGl.resize(420, 140, 1)
    horGl.draw({ timeSec: 2, dark: false, reach: 0.5, strength: 0.4, prism: 0.5, surge: 0, spectrumCode: 0, semanticCode: 1 })
    horGl.reclaim()
    horGl.draw({ timeSec: 2, dark: false, reach: 0.5, strength: 0.4, prism: 0.5, surge: 0, spectrumCode: 0, semanticCode: 1 })

    cgl.dispatchEvent(new Event('webglcontextrestored'))
    expect(cgl.style.display).toBe('')
    expect(wrapGl.querySelectorAll('canvas')).toHaveLength(1)

    // Repeated contextlost (fallbackCanvas !== null) and restore on detached canvas
    cgl.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    cgl.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    glOk.getProgramParameter.mockReturnValueOnce(false)
    cgl.dispatchEvent(new Event('webglcontextrestored'))
    expect(cgl.width).toBe(0)
    horGl.resize(420, 140, 1)
    expect(cgl.style.display).toBe('none')
    horGl.dispose()
    expect(wrapGl.querySelectorAll('canvas')).toHaveLength(1)

    // Detached WebGL2 canvas contextlost/restored before resize/draw + dispose calls deleteProgram
    const cgl2 = document.createElement('canvas')
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
      kind === 'webgl2' ? glOk : ctx2d) as never)
    const horGl2 = createHorizonGlowRenderer(cgl2)
    cgl2.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    cgl2.dispatchEvent(new Event('webglcontextrestored'))
    cgl2.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    horGl2.resize(300, 100, 1)
    cgl2.dispatchEvent(new Event('webglcontextrestored'))
    horGl2.resize(300, 100, 1)
    horGl2.reclaim()
    horGl2.draw({ timeSec: 1, dark: true, reach: 0.5, strength: 0.4, prism: 0.5, surge: 0, spectrumCode: 0, semanticCode: 0 })
    horGl2.dispose()
    expect(glOk.deleteProgram).toHaveBeenCalled()

    // createShader/createProgram returning null & throwing getContext('webgl2') & link failure
    glOk.createShader.mockReturnValueOnce(null as never)
    expect(createHorizonGlowRenderer(document.createElement('canvas')).mode).toBe('2d')
    glOk.createShader.mockReturnValueOnce({}).mockReturnValueOnce(null as never)
    expect(createHorizonGlowRenderer(document.createElement('canvas')).mode).toBe('2d')
    glOk.createProgram.mockReturnValueOnce(null as never)
    expect(createHorizonGlowRenderer(document.createElement('canvas')).mode).toBe('2d')

    const glFail = createWebGL2Ctx(false)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
      kind === 'webgl2' ? glFail : ctx2d) as never)
    expect(createHorizonGlowRenderer(document.createElement('canvas')).mode).toBe('2d')

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => {
      if (kind === 'webgl2') throw new Error('no webgl2')
      return ctx2d
    }) as never)
    expect(createHorizonGlowRenderer(document.createElement('canvas')).mode).toBe('2d')

    // Chromium single-context-per-canvas rule: initial createProgram() === null + canvas.getContext('2d') === null
    // mounts sibling 2D fallback canvas when parentElement exists, draws to it, reclaims, and removes on dispose()
    const chromiumWrap = document.createElement('div')
    const chromiumCanvas = document.createElement('canvas')
    chromiumCanvas.className = 'ag-cs-conv-glow'
    chromiumWrap.appendChild(chromiumCanvas)
    const siblingPaint = vi.fn()
    const siblingCtx2d = create2DCtx(siblingPaint)
    const glNullProg = createWebGL2Ctx(true)
    glNullProg.createProgram.mockReturnValue(null as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      kind: string,
    ) {
      if (this === chromiumCanvas) {
        return kind === 'webgl2' ? (glNullProg as never) : null
      }
      return kind === '2d' ? siblingCtx2d : null
    } as never)

    const chromiumHor = createHorizonGlowRenderer(chromiumCanvas)
    expect(chromiumHor.mode).toBe('2d')
    expect(chromiumCanvas.style.display).toBe('none')
    const canvasesAfterFallback = chromiumWrap.querySelectorAll('canvas')
    expect(canvasesAfterFallback).toHaveLength(2)
    const siblingEl = canvasesAfterFallback[1]!
    expect(siblingEl.className).toBe('ag-cs-conv-glow')
    expect(siblingEl.getAttribute('aria-hidden')).toBe('true')

    chromiumHor.resize(320, 120, 2)
    expect(siblingEl.width).toBe(640)
    expect(siblingEl.height).toBe(240)
    chromiumHor.draw({ timeSec: 1, dark: true, reach: 0.5, strength: 0.4, prism: 0.5, surge: 0, spectrumCode: 0, semanticCode: 0 })
    expect(siblingPaint).toHaveBeenCalledWith(expect.objectContaining({ width: 640, height: 240 }), 0, 0)

    chromiumHor.reclaim()
    expect(chromiumCanvas.width).toBe(0)
    expect(siblingEl.width).toBe(0)

    chromiumHor.dispose()
    expect(chromiumWrap.querySelectorAll('canvas')).toHaveLength(1)
    expect(chromiumCanvas.style.display).toBe('')

    // Detached canvas and attached canvas where sibling 2d also fails both roll back cleanly to 'none'
    const detachedChromiumCanvas = document.createElement('canvas')
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
      kind === 'webgl2' ? glNullProg : null) as never)
    const detachedNoneHor = createHorizonGlowRenderer(detachedChromiumCanvas)
    expect(detachedNoneHor.mode).toBe('none')
    expect(detachedChromiumCanvas.style.display).toBe('')

    const attachedNo2dHor = createHorizonGlowRenderer(chromiumCanvas)
    expect(attachedNo2dHor.mode).toBe('none')
    expect(chromiumWrap.querySelectorAll('canvas')).toHaveLength(1)
    expect(chromiumCanvas.style.display).toBe('')
  })

  it('mounts HomeRippleController on [data-phase="hero"], handles pointer skimmer/pulse, sleeps at 0fps, and respects browser-hole/wallpaper', async () => {
    const toDataURL = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,c3RhdGlj')
    const ctx2d = create2DCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
      kind === '2d' ? ctx2d : null) as never)

    const rafQueue: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb)
      return rafQueue.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())

    // Test osReducedMotion, ambientMul=0, body/descendant browser hole, ResizeObserver, hidden tab, win-blur
    let roCb: ResizeObserverCallback | undefined
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: ResizeObserverCallback) { roCb = cb }
      observe() {}
      disconnect() {}
    })

    const hero = document.createElement('div')
    hero.setAttribute('data-phase', 'hero')
    hero.getBoundingClientRect = () => ({ width: 800, height: 600, left: 0, top: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => {} })
    const shell = document.createElement('div')
    shell.setAttribute('data-hero-shell', '')
    shell.getBoundingClientRect = () => ({
      width: 200,
      height: 60,
      left: 300,
      top: 100,
      right: 500,
      bottom: 160,
      x: 300,
      y: 100,
      toJSON: () => {},
    })
    hero.appendChild(shell)
    document.body.appendChild(hero)

    const ctrl = new HomeRippleController(document)
    ctrl.attach()
    expect(ctrl.isMounted()).toBe(true)
    expect(ctrl.isSleeping()).toBe(false)
    roCb?.([] as never, {} as never)

    hero.dispatchEvent(new MouseEvent('pointermove', { clientX: 50, clientY: 50 }))
    hero.dispatchEvent(new MouseEvent('pointermove', { clientX: 90, clientY: 70 }))
    hero.dispatchEvent(new MouseEvent('pointerdown', { clientX: 120, clientY: 80 }))
    rafQueue.shift()?.(16)

    // Idle sleep after 1200ms -> 0fps & 0x0 backing reclaim
    vi.advanceTimersByTime(HOME_RIPPLE_IDLE_SLEEP_MS + 50)
    expect(ctrl.isSleeping()).toBe(true)
    const matrixCanvas = hero.querySelector<HTMLCanvasElement>('.ag-cs-ripple-canvas')!
    expect(matrixCanvas.width).toBe(0)
    const backdrop = hero.querySelector<HTMLElement>('.ag-cs-ripple-host')!
    expect(backdrop.style.backgroundImage.match(/data:image\/png/g)).toHaveLength(2)
    expect(toDataURL).toHaveBeenCalledTimes(2)
    ctrl.syncMount()
    expect(toDataURL).toHaveBeenCalledTimes(2)

    // Trigger MutationObserver synchronously via DOM change
    document.documentElement.setAttribute('data-prism-motion-occluded', '1')
    await Promise.resolve()
    expect(ctrl.isSleeping()).toBe(true)
    expect(backdrop.style.backgroundImage).toBe('')
    document.documentElement.removeAttribute('data-prism-motion-occluded')
    await Promise.resolve()
    expect(ctrl.isSleeping()).toBe(false)

    // Let wave decay completely so RAF step hits !this.waves.active()
    vi.advanceTimersByTime(5000)
    rafQueue.shift()?.(6000)

    // Visibility hidden -> sleep, visible -> wake
    // Trigger MutationObserver via DOM mutation + window blur
    document.documentElement.setAttribute('data-prism-motion-occluded', '1')
    await Promise.resolve()
    expect(ctrl.isSleeping()).toBe(true)
    document.documentElement.removeAttribute('data-prism-motion-occluded')
    await Promise.resolve()
    expect(ctrl.isSleeping()).toBe(false)

    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(ctrl.isSleeping()).toBe(true)
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(ctrl.isSleeping()).toBe(false)

    // Browser hole on root, body, descendant, and wallpaper suppress completely
    document.documentElement.setAttribute('data-has-browser-hole', 'true')
    ctrl.syncMount()
    expect(ctrl.isMounted()).toBe(false)
    document.documentElement.removeAttribute('data-has-browser-hole')

    document.body.setAttribute('data-has-browser-hole', 'true')
    ctrl.syncMount()
    expect(ctrl.isMounted()).toBe(false)
    document.body.removeAttribute('data-has-browser-hole')

    const holeDesc = document.createElement('div')
    holeDesc.setAttribute('data-has-browser-hole', 'true')
    document.body.appendChild(holeDesc)
    ctrl.syncMount()
    expect(ctrl.isMounted()).toBe(false)
    holeDesc.remove()

    ctrl.syncMount()
    expect(ctrl.isMounted()).toBe(true)
    hero.getBoundingClientRect = () => ({ width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => {} })
    shell.getBoundingClientRect = () => ({ width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => {} })
    roCb?.([] as never, {} as never)

    document.documentElement.setAttribute('data-ag-cs-wallpaper', 'true')
    ctrl.syncMount()
    expect(ctrl.isMounted()).toBe(false)
    document.documentElement.removeAttribute('data-ag-cs-wallpaper')

    // All accent tones & osReducedMotion
    for (const accentTone of ['follow', 'cobalt', 'iris', 'amber', 'mono'] as const) {
      ctrl.configure({
        enabled: true,
        homeRipple: true, homeGlow: true,
        motionLevel: 'standard',
        osReducedMotion: false,
        colorScheme: 'light',
        palette: 'warm',
        accentTone,
        ambientMul: 0.7,
      })
      expect(ctrl.isMounted()).toBe(true)
    }

    ctrl.configure({
      enabled: true,
      homeRipple: true, homeGlow: true,
      motionLevel: 'subtle',
      osReducedMotion: true,
      colorScheme: 'light',
      palette: 'warm',
      accentTone: 'iris',
      ambientMul: 0.7,
    })
    expect(ctrl.isMounted()).toBe(true)
    expect(ctrl.isSleeping()).toBe(true)
    expect(hero.querySelector<HTMLElement>('.ag-cs-ripple-host')?.style.backgroundImage.match(/data:image\/png/g)).toHaveLength(2)

    ctrl.configure({
      enabled: true,
      homeRipple: true, homeGlow: true,
      motionLevel: 'off',
      osReducedMotion: true,
      colorScheme: 'light',
      palette: 'warm',
      accentTone: 'iris',
      ambientMul: 0.7,
    })
    expect(ctrl.isMounted()).toBe(false)

    ctrl.configure({
      enabled: true,
      homeRipple: false, homeGlow: false,
      motionLevel: 'ultra',
      osReducedMotion: false,
      colorScheme: 'dark',
      palette: 'obsidian',
      accentTone: 'follow',
      ambientMul: 1,
    })
    expect(ctrl.isMounted()).toBe(false)
    hero.remove()
    ctrl.configure({
      enabled: true,
      homeRipple: true, homeGlow: true,
      motionLevel: 'ultra',
      osReducedMotion: false,
      colorScheme: 'dark',
      palette: 'obsidian',
      accentTone: 'follow',
      ambientMul: 1,
    })
    expect(ctrl.isMounted()).toBe(false)

    ctrl.destroy()
    // SSR undefined document & missing Observer fallback guards
    const ssrRipple = new HomeRippleController(undefined)
    ssrRipple.attach()
    expect(ssrRipple.isMounted()).toBe(false)
    ssrRipple.destroy()

    vi.stubGlobal('MutationObserver', undefined)
    vi.stubGlobal('ResizeObserver', undefined)
    const noObsHero = document.createElement('div')
    noObsHero.setAttribute('data-phase', 'hero')
    document.body.appendChild(noObsHero)
    const noObsCtrl = new HomeRippleController(document)
    noObsCtrl.attach()
    noObsCtrl.destroy()
    noObsHero.remove()
    vi.unstubAllGlobals()
  })

  it('mounts 32% ConvAuraController on [data-phase="active"] with semantic states (>=15s long-task-complete) and 0fps sleep', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,c3RhdGlj')
    const ctx2d = create2DCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
      kind === '2d' ? ctx2d : null) as never)

    const rafQueue: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb)
      return rafQueue.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())

    for (const ph of ['idle', 'running', 'awaiting-decision', 'error-halted', 'long-task-complete'] as const) {
      const optDark = computeConvAuraOptics(ph, 100, true, 'neon', 'vivid', 'full', 1)
      const optLight = computeConvAuraOptics(ph, 100, false, 'prism', 'subtle', 'subtle', 0.5)
      expect(optDark.strength).toBeGreaterThan(0)
      expect(optLight.strength).toBeGreaterThan(0)
    }

    let roCb: ResizeObserverCallback | undefined
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: ResizeObserverCallback) { roCb = cb }
      observe() {}
      disconnect() {}
    })

    const active = document.createElement('div')
    active.setAttribute('data-phase', 'active')
    active.getBoundingClientRect = () => ({
      width: 800,
      height: 600,
      left: 0,
      top: 0,
      right: 800,
      bottom: 600,
      x: 0,
      y: 0,
      toJSON: () => {},
    })
    document.body.appendChild(active)

    let provideInfoSnap: { sessionId?: string } | undefined = { sessionId: 's-1' }
    let sessionSnap = { running: false, pending: [] as unknown[], promptError: null as unknown, openError: null as unknown }
    let provideCb: (() => void) | undefined
    const sessionsMock = {
      currentProvideInfo: {
        getSnapshot: () => provideInfoSnap,
        subscribe: (cb: () => void) => { provideCb = cb; return () => {} },
      },
      scope: () => ({ id: 'sc-1' }),
      sessionOf: () => ({ getSnapshot: () => sessionSnap }),
    }

    const ctrl = new ConvAuraController(document, () => sessionsMock as never)
    ctrl.attach()
    for (const accentTone of ['follow', 'cobalt', 'iris', 'amber', 'mono'] as const) {
      ctrl.configure({
        enabled: true,
        convRipple: 'subtle',
        darkAuraStyle: 'prism',
        darkAura: 'subtle',
        motionLevel: 'ultra',
        osReducedMotion: false,
        colorScheme: 'light',
        palette: 'warm',
        accentTone,
        ambientMul: 0.7,
      })
    }
    ctrl.configure({
      enabled: true,
      convRipple: 'medium',
      darkAuraStyle: 'neon',
      darkAura: 'vivid',
      motionLevel: 'ultra',
      osReducedMotion: false,
      colorScheme: 'dark',
      palette: 'obsidian',
      accentTone: 'cobalt',
      ambientMul: 1,
    })
    expect(ctrl.isMounted()).toBe(true)
    roCb?.([] as never, {} as never)

    // Short run (<15s) -> idle, Long run (>=15s) -> long-task-complete
    sessionSnap = { running: true, pending: [], promptError: null, openError: null }
    ctrl.syncState(1000)
    expect(ctrl.getPhase()).toBe('running')
    sessionSnap = { running: false, pending: [], promptError: null, openError: null }
    ctrl.syncState(2000)
    expect(ctrl.getPhase()).toBe('idle')

    sessionSnap = { running: true, pending: [], promptError: null, openError: null }
    ctrl.syncState(10_000)
    ctrl.syncState(11_000)
    expect(ctrl.getPhase()).toBe('running')
    rafQueue.shift()?.(16)

    sessionSnap = { running: false, pending: [], promptError: null, openError: null }
    ctrl.syncState(10_000 + CONV_AURA_LONG_TASK_MS + 500)
    expect(ctrl.getPhase()).toBe('long-task-complete')

    provideInfoSnap = undefined
    ctrl.syncState(10_000 + CONV_AURA_LONG_TASK_MS + 600)
    provideInfoSnap = { sessionId: 's-1' }

    // Awaiting decision -> clear -> idle, DOM fallback signals, Error halted
    sessionSnap = { running: false, pending: [{ kind: 'approval' }], promptError: null, openError: null }
    provideCb?.()
    expect(ctrl.getPhase()).toBe('awaiting-decision')
    sessionSnap = { running: false, pending: [], promptError: null, openError: null }
    provideCb?.()
    expect(ctrl.getPhase()).toBe('idle')

    const stopBtn = document.createElement('button')
    stopBtn.setAttribute('data-composer-submit', '')
    stopBtn.setAttribute('data-composer-stop', '')
    const approvalEl = document.createElement('div')
    approvalEl.setAttribute('data-approval-key', '1')
    const errEl = document.createElement('div')
    errEl.setAttribute('data-state', 'error')
    document.body.append(stopBtn, approvalEl, errEl)
    ctrl.syncState(20000)
    expect(ctrl.getPhase()).toBe('awaiting-decision')
    approvalEl.remove()
    stopBtn.remove()
    ctrl.syncState(21000)
    expect(ctrl.getPhase()).toBe('error-halted')
    errEl.remove()

    sessionSnap = { running: false, pending: [], promptError: new Error('halted'), openError: null }
    provideCb?.()
    expect(ctrl.getPhase()).toBe('error-halted')

    // Idle sleep -> 0fps & 0x0 reclaim + hidden/blur/browser-hole/wallpaper/motion-off/missing-active
    vi.advanceTimersByTime(CONV_AURA_IDLE_SLEEP_MS + 50)
    expect(ctrl.isSleeping()).toBe(true)
    const glowCanvas = active.querySelector<HTMLCanvasElement>('.ag-cs-conv-glow')!
    expect(glowCanvas.width).toBe(0)
    const restingHorizon = active.querySelector<HTMLElement>('.ag-cs-conv-aura-host')!
    expect(restingHorizon.style.backgroundImage).toContain('data:image/png')
    expect(active.style.getPropertyValue('--ag-cs-conv-resting-image')).toBe(restingHorizon.style.backgroundImage)
    expect(active.style.getPropertyValue('--ag-cs-conv-resting-size')).toBe('800px 192px')
    roCb?.([] as never, {} as never)
    expect(glowCanvas.width).toBe(0)

    // Trigger MutationObserver via DOM mutation + window blur
    document.documentElement.setAttribute('data-prism-motion-occluded', '1')
    await Promise.resolve()
    expect(ctrl.isSleeping()).toBe(true)
    expect(restingHorizon.style.backgroundImage).toBe('')
    expect(active.style.getPropertyValue('--ag-cs-conv-resting-image')).toBe('')
    document.documentElement.removeAttribute('data-prism-motion-occluded')
    await Promise.resolve()
    expect(ctrl.isSleeping()).toBe(false)
    expect(active.style.getPropertyValue('--ag-cs-conv-resting-size')).toBe('')

    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(ctrl.isSleeping()).toBe(true)
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(ctrl.isSleeping()).toBe(false)

    document.documentElement.setAttribute('data-has-browser-hole', 'true')
    ctrl.syncState()
    expect(ctrl.isMounted()).toBe(false)
    document.documentElement.removeAttribute('data-has-browser-hole')

    document.body.setAttribute('data-has-browser-hole', 'true')
    ctrl.syncState()
    expect(ctrl.isMounted()).toBe(false)
    document.body.removeAttribute('data-has-browser-hole')

    const holeChild = document.createElement('div')
    holeChild.setAttribute('data-has-browser-hole', 'true')
    document.body.appendChild(holeChild)
    ctrl.syncState()
    expect(ctrl.isMounted()).toBe(false)
    holeChild.remove()

    // Harness rc.2 uses the same fullscreen side pane for non-browser panels. Only an actual
    // visible browser surface in the active session should pause the conversation aura.
    const browserPane = document.createElement('section')
    browserPane.setAttribute('data-sidebar-right-panel', 'fullscreen')
    browserPane.setAttribute('data-sidebar-right-open', '')
    browserPane.setAttribute('data-sidebar-right-session', 'active')
    document.body.appendChild(browserPane)
    ctrl.configure({ enabled: true, ambientMul: 1, motionLevel: 'standard', osReducedMotion: false })
    ctrl.syncState()
    expect(ctrl.isMounted()).toBe(true)
    const frame = document.createElement('iframe')
    frame.setAttribute('data-sidebar-browser-frame', 'iframe')
    browserPane.append(frame)
    ctrl.syncState()
    expect(ctrl.isMounted()).toBe(false)
    browserPane.setAttribute('aria-hidden', 'true')
    ctrl.syncState()
    expect(ctrl.isMounted()).toBe(true)
    browserPane.removeAttribute('aria-hidden')
    ctrl.syncState()
    expect(ctrl.isMounted()).toBe(false)
    browserPane.setAttribute('data-sidebar-right-session', 'inactive')
    ctrl.syncState()
    // With no active-session resolver, a visible browser panel remains conservatively active.
    expect(ctrl.isMounted()).toBe(false)
    browserPane.setAttribute('data-sidebar-right-session', 'active')
    frame.setAttribute('hidden', '')
    ctrl.syncState()
    expect(ctrl.isMounted()).toBe(true)
    browserPane.remove()

    document.documentElement.setAttribute('data-ag-cs-wallpaper', 'true')
    ctrl.syncState()
    expect(ctrl.isMounted()).toBe(false)
    document.documentElement.removeAttribute('data-ag-cs-wallpaper')

    // Test palette obsidian + accentTone follow (spectrumCode 0), zero-sized active rect, undefined scope, and hidden wake while disallowed
    active.getBoundingClientRect = () => ({ width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => {} })
    ctrl.configure({
      enabled: true,
      convRipple: 'medium',
      darkAuraStyle: 'neon',
      darkAura: 'vivid',
      motionLevel: 'ultra',
      osReducedMotion: false,
      colorScheme: 'dark',
      palette: 'obsidian',
      accentTone: 'follow',
      ambientMul: 1,
    })

    const origScope = sessionsMock.scope
    sessionsMock.scope = (() => undefined) as never
    provideCb?.()
    sessionsMock.scope = origScope

    ctrl.configure({
      enabled: true,
      convRipple: 'medium',
      darkAuraStyle: 'neon',
      darkAura: 'vivid',
      motionLevel: 'off',
      osReducedMotion: false,
      colorScheme: 'dark',
      palette: 'obsidian',
      accentTone: 'cobalt',
      ambientMul: 1,
    })
    expect(ctrl.isMounted()).toBe(false)
    document.dispatchEvent(new Event('visibilitychange'))

    active.remove()
    ctrl.configure({
      enabled: true,
      convRipple: 'medium',
      darkAuraStyle: 'neon',
      darkAura: 'vivid',
      motionLevel: 'ultra',
      osReducedMotion: false,
      colorScheme: 'dark',
      palette: 'obsidian',
      accentTone: 'cobalt',
      ambientMul: 1,
    })
    expect(ctrl.isMounted()).toBe(false)

    ctrl.destroy()
    // SSR undefined document & missing Observer fallback guards
    const ssrAura = new ConvAuraController(undefined)
    ssrAura.attach()
    expect(ssrAura.isMounted()).toBe(false)
    ssrAura.destroy()

    vi.stubGlobal('MutationObserver', undefined)
    vi.stubGlobal('ResizeObserver', undefined)
    const noObsActive = document.createElement('div')
    noObsActive.setAttribute('data-phase', 'active')
    document.body.appendChild(noObsActive)
    const noObsAura = new ConvAuraController(document)
    noObsAura.configure({
      enabled: true,
      convRipple: 'medium',
      darkAuraStyle: 'neon',
      darkAura: 'vivid',
      motionLevel: 'ultra',
      osReducedMotion: false,
      colorScheme: 'dark',
      palette: 'obsidian',
      accentTone: 'cobalt',
      ambientMul: 1,
    })
    noObsAura.attach()
    noObsAura.destroy()
    noObsActive.remove()
    vi.unstubAllGlobals()
  })
})
