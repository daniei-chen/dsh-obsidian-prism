// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createStageBridgeController } from '../src/theme/client/runtime/wallpaper-upstream/stage-bridge.cjs'
import { wrapStageBridgeForZeroBlur } from '../src/theme/client/runtime/wallpaper-upstream/living-stage.cjs'

describe('native static foreground depth', () => {
  let bridge: ReturnType<typeof createStageBridgeController>
  let enabled: boolean, hole: boolean, foreground: boolean
  let mode: string, plaque: DOMRect
  beforeEach(() => {
    enabled = true; hole = false; foreground = true; mode = 'auto'
    plaque = DOMRect.fromRect({ x: 200, y: 400, width: 200, height: 100 })
    document.body.innerHTML = '<div id="stage"></div>'
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
      clearRect() {}, drawImage() {}, save() {}, restore() {}, putImageData() {},
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      getImageData: (_x: number, _y: number, w: number, h: number) => {
        const data = new Uint8ClampedArray(w * h * 4)
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const subject = foreground && x / w >= 0.348 && x / w < 0.7 && y / h >= 0.25 && y / h < 0.84
          data.set(subject ? [242, 188, 73, 255] : [24, 52, 82, 255], (y * w + x) * 4)
        }
        return { data }
      },
    }) as unknown as CanvasRenderingContext2D)
    bridge = wrapStageBridgeForZeroBlur(createStageBridgeController({
      doc: document, win: window, markNoTrOwned: (element: HTMLElement) => element,
      isDestroyed: () => false, isEnabled: () => enabled, isBrowserHoleActive: () => hole,
      shouldPauseDynamic: () => false, getStateRef: () => ({}),
      getActiveSlot: () => ({ fit: 'cover', advanced: { depthSandwich: mode } }),
      getDnaData: () => ({}), getLayoutMetrics: () => ({ scene: 'home' }),
      getBackdropRect: () => ({ left: 0, top: 0, width: 1000, height: 600 }),
      getStageEl: () => document.getElementById('stage'),
      getForegroundClipRect: () => plaque,
      getHomePlaque: () => ({ hasPlaque: () => true, getPlaqueRectRatio: () => ({
        x: plaque.x / innerWidth, y: plaque.y / innerHeight,
        w: plaque.width / innerWidth, h: plaque.height / innerHeight,
      }) }),
    }), { getBlurPx: () => 0 })
    bridge.syncVisualState({ blurPx: 0, fit: 'cover', focalOut: { objectPositionX: 50, objectPositionY: 50 } })
    bridge.setTheaterAct('home-editorial')
    const image = document.createElement('img')
    image.src = 'blob:synthetic-depth'
    Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } })
    bridge.attachStaticImage(image)
  })
  afterEach(() => {
    bridge.teardownAll(); vi.restoreAllMocks(); document.body.replaceChildren()
    document.documentElement.removeAttribute('data-ag-wp-depth-sandwich')
  })

  it('retains the four original gates, clips the painted tier to the native plaque and prevents pointer drift over native controls', () => {
    expect(bridge.getDepthSandwichState()).toMatchObject({ active: true, tier: 'tier2-auto', reason: '4gate-passed' })
    const canvas = document.getElementById('ag-prism-wp-fg-canvas') as HTMLCanvasElement
    expect(canvas.width).toBeGreaterThan(0)
    expect(canvas.style.clipPath).toBe('inset(400px 600px 100px 200px)')
    bridge.setPointer(1, -1)
    expect(canvas.style.transform).toBe('')
    plaque = DOMRect.fromRect({ x: 210, y: 400, width: 200, height: 100 })
    bridge.syncDepthSandwich(false)
    expect(canvas.style.clipPath).toBe('inset(400px 590px 100px 210px)')
    mode = 'off'; bridge.syncDepthSandwich(false)
    expect(canvas.isConnected).toBe(false)
    expect(canvas.width).toBe(0)
    expect(bridge.getDepthSandwichState()).toMatchObject({ active: false, reason: 'user-disabled' })
  })

  it('releases the foreground on chat, browser-hole, rejected replacement and disable', () => {
    bridge.setTheaterAct('focus-coding')
    expect(document.getElementById('ag-prism-wp-fg-canvas')).toBeNull()
    bridge.setTheaterAct('home-editorial')
    expect(document.getElementById('ag-prism-wp-fg-canvas')).not.toBeNull()
    hole = true; bridge.syncDepthSandwich(false)
    expect(document.getElementById('ag-prism-wp-fg-canvas')).toBeNull()
    hole = false; bridge.syncDepthSandwich(false)
    foreground = false; bridge.syncDepthSandwich(true)
    expect(bridge.getDepthSandwichState()).toMatchObject({ active: false, reason: 'gate2-area-out-of-range' })
    expect(document.getElementById('ag-prism-wp-fg-canvas')).toBeNull()
    foreground = true; bridge.syncDepthSandwich(true)
    enabled = false; bridge.syncDepthSandwich(false)
    expect(document.getElementById('ag-prism-wp-fg-canvas')).toBeNull()
    expect(document.documentElement.hasAttribute('data-ag-wp-depth-sandwich')).toBe(false)
  })
})
