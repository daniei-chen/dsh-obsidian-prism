// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HomeRippleController, type HomeRippleConfig } from '../src/theme/client/runtime/home-ripple-controller.ts'
import { createGlyphMatrixRenderer, createWaveField, RIPPLE_CONFIG } from '../src/theme/client/runtime/ripple-engine.ts'

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Home background continuity', () => {
  it('switches the horizon glow and matrix independently and releases the retired backing stores', () => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const hero = document.createElement('main')
    hero.setAttribute('data-phase', 'hero')
    document.body.append(hero)
    const controller = new HomeRippleController(document)
    const config: HomeRippleConfig = { enabled: true, homeRipple: false, homeGlow: true,
      motionLevel: 'ultra', osReducedMotion: false, colorScheme: 'dark', palette: 'obsidian', accentTone: 'follow', ambientMul: 1 }
    try {
      controller.configure(config)
      controller.attach()
      expect(controller.isMounted()).toBe(true)
      const glow = hero.querySelector<HTMLCanvasElement>('.ag-cs-brand-glow')!
      expect(glow).not.toBeNull()
      expect(hero.querySelector('.ag-cs-ripple-canvas')).toBeNull()
      controller.configure({ ...config, homeRipple: true, homeGlow: false })
      expect(hero.querySelector('.ag-cs-brand-glow')).toBeNull()
      expect(glow.isConnected).toBe(false)
      expect([glow.width, glow.height]).toEqual([0, 0])
      expect(hero.querySelector('.ag-cs-ripple-canvas')).not.toBeNull()
      controller.configure({ ...config, homeGlow: false })
      expect(controller.isMounted()).toBe(false)
      controller.configure(config)
      hero.setAttribute('data-has-drawer-browser-hole', 'true')
      controller.syncMount()
      expect(controller.isMounted()).toBe(false)
    } finally {
      controller.destroy()
    }
  })

  it.each(['dark', 'light'] as const)('keeps the %s glyph field continuous behind the headline and workspace row', (colorScheme) => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const draws = new Map<HTMLCanvasElement, Map<string, string>>()
    // Browsers clear the bitmap even when a backing dimension is set to its current value.
    for (const dimension of ['width', 'height'] as const) {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, dimension)!
      vi.spyOn(HTMLCanvasElement.prototype, dimension, 'set').mockImplementation(function (this: HTMLCanvasElement, value: number) {
        descriptor.set!.call(this, value)
        draws.get(this)?.clear()
      })
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
      if (kind !== '2d') return null
      const pixels = new Map<string, string>()
      draws.set(this, pixels)
      const context = {
        fillStyle: '',
        setTransform() {},
        clearRect() { pixels.clear() },
        fillRect() {},
        createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
        putImageData() {},
        createLinearGradient: () => ({ addColorStop() {} }),
        fillText(_glyph: string, x: number, y: number) { pixels.set(`${x},${y}`, context.fillStyle) },
      }
      return context as unknown as CanvasRenderingContext2D
    } as typeof HTMLCanvasElement.prototype.getContext)
    const root = document.createElement('main')
    root.setAttribute('data-phase', 'hero')
    const rect = (left: number, top: number, width: number, height: number) => ({
      left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {},
    })
    root.getBoundingClientRect = () => rect(0, 0, 800, 600)
    for (const [attribute, bounds] of [
      ['data-hero-shell', [200, 100, 400, 100]],
      ['data-composer-stack', [200, 200, 400, 180]],
      ['data-composer-card', [200, 260, 400, 120]],
    ] as const) {
      const element = document.createElement('div')
      element.setAttribute(attribute, '')
      element.getBoundingClientRect = () => rect(bounds[0], bounds[1], bounds[2], bounds[3])
      root.append(element)
    }
    document.body.append(root)
    const controller = new HomeRippleController(document)
    controller.configure({ enabled: true, homeRipple: true, homeGlow: true, motionLevel: 'ultra', osReducedMotion: false,
      colorScheme, palette: 'obsidian', accentTone: 'follow', ambientMul: 1 })
    controller.attach()
    try {
      const canvas = root.querySelector<HTMLCanvasElement>('.ag-cs-ripple-canvas')!
      const referenceCanvas = document.createElement('canvas')
      const reference = createGlyphMatrixRenderer(referenceCanvas)
      reference.resize(800, 600, 1)
      const wave = createWaveField(Math.ceil(800 / RIPPLE_CONFIG.cellWidth), Math.ceil(600 / RIPPLE_CONFIG.cellHeight))
      reference.draw(wave, Date.now() / 1000, {
        dark: colorScheme === 'dark', spectrumCode: 0, ambientIntensity: 1, still: false,
      })
      const actual = draws.get(canvas)!
      const unmasked = draws.get(referenceCanvas)!
      // Headline, workspace row, and the grid cell immediately above the card.
      for (const point of ['280,120', '280,225', '280,240', '189,300', '609,300']) {
        expect(actual.get(point), `background at ${point}`).toBe(unmasked.get(point))
      }
      // Only the input card retains its calm treatment.
      expect(actual.get('280,300')).not.toBe(unmasked.get('280,300'))
      controller.syncMount()
      expect(actual.size, 'a same-size DOM reconciliation retains the painted field').toBeGreaterThan(0)

      const options = { dark: colorScheme === 'dark', spectrumCode: 0 as const, ambientIntensity: 1, still: true }
      reference.draw(wave, 2.4, options)
      const center = '378,300'
      const outside = '700,300'
      const restingInk = unmasked.get(center)!
      const distantInk = unmasked.get(outside)
      reference.draw(wave, 2.4, { ...options, pointer: { x: 382, y: 307, strength: 1, phase: 0.25 } })
      const activeInk = unmasked.get(center)!
      const opacity = (value: string) => Number(value.slice(value.lastIndexOf(',') + 1, -1))
      expect(opacity(activeInk)).toBeGreaterThan(opacity(restingInk) * 1.5)
      expect(unmasked.get(outside)).toBe(distantInk)
      reference.draw(wave, 2.4, options)
      expect(unmasked.get(center)).toBe(restingInk)
      reference.dispose()
    } finally {
      controller.destroy()
    }
  })
})
