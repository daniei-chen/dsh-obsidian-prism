import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { createHorizonGlowRenderer, type HorizonDrawParams } from '../src/theme/client/runtime/ripple-engine.ts'

interface ReferenceFrame {
  dark: boolean
  spectrumCode: HorizonDrawParams['spectrumCode']
  semanticCode: HorizonDrawParams['semanticCode']
  surge: number
  dpr: number
  sha256: string
  nontransparentPixels: number
  timeSec?: number
  still?: boolean
}

const fixture = JSON.parse(readFileSync(new URL('./fixtures/horizon-2d.json', import.meta.url), 'utf8')) as {
  cssWidth: number
  cssHeight: number
  timeSec: number
  strength: number
  reach: number
  prism: number
  speed: number
  frames: ReferenceFrame[]
}

function makeCanvas() {
  let pixels = new Uint8ClampedArray()
  const context = {
    createImageData: vi.fn((width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) })),
    putImageData: vi.fn((image: ImageData) => { pixels = image.data }),
    setTransform: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(), fillStyle: '',
    createLinearGradient: () => ({ addColorStop() {} }),
  }
  const canvas = { width: 0, height: 0, style: { display: '' }, getContext: (kind: string) => kind === '2d' ? context : null }
  return { canvas: canvas as unknown as HTMLCanvasElement, context, pixels: () => pixels }
}

describe('upstream Canvas 2D horizon', () => {
  it('matches pinned source frames across palettes, phases, wave directions and densities', () => {
    const sample = makeCanvas()
    const renderer = createHorizonGlowRenderer(sample.canvas)
    expect(renderer.mode).toBe('2d')
    for (const frame of fixture.frames) {
      renderer.resize(fixture.cssWidth, fixture.cssHeight, frame.dpr)
      renderer.draw({ ...fixture, still: true, ...frame })
      expect(createHash('sha256').update(sample.pixels()).digest('hex'), JSON.stringify(frame)).toBe(frame.sha256)
    }
    renderer.dispose()
  })

  it('reuses a frame buffer while active and releases it on reclaim and disposal', () => {
    const sample = makeCanvas()
    const renderer = createHorizonGlowRenderer(sample.canvas)
    const frame = { ...fixture, ...fixture.frames[0]!, still: true }
    renderer.resize(fixture.cssWidth, fixture.cssHeight, 1)
    renderer.draw(frame)
    renderer.draw({ ...frame, timeSec: 16 })
    expect(sample.context.createImageData).toHaveBeenCalledTimes(1)
    renderer.reclaim()
    expect([sample.canvas.width, sample.canvas.height]).toEqual([0, 0])
    renderer.draw(frame)
    expect(sample.context.putImageData).toHaveBeenCalledTimes(2)
    renderer.resize(fixture.cssWidth, fixture.cssHeight, 1)
    renderer.draw(frame)
    expect(sample.context.createImageData).toHaveBeenCalledTimes(2)
    renderer.dispose()
    renderer.resize(10, 10, 2)
    renderer.draw(frame)
    expect([sample.canvas.width, sample.canvas.height]).toEqual([0, 0])
    expect(sample.context.putImageData).toHaveBeenCalledTimes(3)
  })
})
