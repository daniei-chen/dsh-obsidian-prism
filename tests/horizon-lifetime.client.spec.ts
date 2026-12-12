// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConvAuraController, type ConvAuraConfig } from '../src/theme/client/runtime/conv-aura-controller.ts'
import { createHorizonGlowRenderer } from '../src/theme/client/runtime/ripple-engine.ts'

const config: ConvAuraConfig = {
  enabled: true, convRipple: 'medium', darkAuraStyle: 'prism', darkAura: 'balanced',
  motionLevel: 'ultra', osReducedMotion: true, colorScheme: 'light',
  palette: 'obsidian', accentTone: 'follow', ambientMul: 1,
}

function mockCanvas() {
  const context = {
    setTransform: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(), fillStyle: '',
    createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => kind === '2d' ? context : null) as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,c3RhdGlj')
  return context
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.replaceChildren()
  document.documentElement.removeAttribute('data-prism-motion-occluded')
})

describe('conversation horizon lifetime', () => {
  it.each([true, false])('defers restored WebGL allocation while reclaimed, including link success=%s', (linkOk) => {
    const fallback = mockCanvas()
    const gl = {
      VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, LINK_STATUS: 3, TRIANGLES: 4,
      createShader: vi.fn(() => ({})), createProgram: vi.fn(() => ({})), getProgramParameter: vi.fn(() => true),
      shaderSource: vi.fn(), compileShader: vi.fn(), attachShader: vi.fn(), linkProgram: vi.fn(), deleteShader: vi.fn(),
      deleteProgram: vi.fn(), getUniformLocation: vi.fn(() => ({})), viewport: vi.fn(), useProgram: vi.fn(),
      drawArrays: vi.fn(), uniform1f: vi.fn(), uniform2f: vi.fn(), uniform3f: vi.fn(), uniform4f: vi.fn(),
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
      kind === 'webgl2' ? gl : kind === '2d' ? fallback : null) as never)
    const host = document.createElement('div')
    const canvas = document.createElement('canvas')
    host.append(canvas)
    document.body.append(host)
    const renderer = createHorizonGlowRenderer(canvas)
    const frame = { timeSec: 14.4, dark: true, reach: 0.5, strength: 0.5, prism: 0.26, surge: 0,
      spectrumCode: 0, semanticCode: 0 } as const
    renderer.resize(100, 60, 1)
    renderer.draw(frame)
    renderer.reclaim()
    const programs = gl.createProgram.mock.calls.length
    const draws = gl.drawArrays.mock.calls.length
    gl.getProgramParameter.mockReturnValue(linkOk)
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    renderer.draw(frame)
    expect(gl.createProgram).toHaveBeenCalledTimes(programs)
    expect(gl.drawArrays).toHaveBeenCalledTimes(draws)
    expect([...host.querySelectorAll('canvas')].map(node => [node.width, node.height])).toEqual([[0, 0]])
    renderer.resize(0, 0, 1)
    expect(gl.createProgram).toHaveBeenCalledTimes(programs)
    renderer.resize(100, 60, 1)
    renderer.draw(frame)
    expect(gl.createProgram).toHaveBeenCalledTimes(programs + 1)
    if (linkOk) expect(gl.drawArrays.mock.calls.length).toBeGreaterThan(draws)
    else expect(fallback.putImageData).toHaveBeenCalled()
    renderer.reclaim()
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    renderer.dispose()
    renderer.resize(100, 60, 1)
    renderer.draw(frame)
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(gl.createProgram).toHaveBeenCalledTimes(programs + 1)
    expect([...host.querySelectorAll('canvas')].map(node => [node.width, node.height])).toEqual([[0, 0]])
  })

  it('resumes through a visible fallback when context is lost during reclaimed sleep', () => {
    const fallback = mockCanvas()
    const gl = {
      VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, LINK_STATUS: 3, createShader: () => ({}), createProgram: () => ({}),
      getProgramParameter: () => true, shaderSource() {}, compileShader() {}, attachShader() {}, linkProgram() {},
      deleteShader() {}, deleteProgram() {}, getUniformLocation: () => null,
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
      kind === 'webgl2' ? gl : kind === '2d' ? fallback : null) as never)
    const host = document.createElement('div')
    const canvas = document.createElement('canvas')
    host.append(canvas)
    document.body.append(host)
    const renderer = createHorizonGlowRenderer(canvas)
    renderer.resize(100, 60, 1)
    renderer.reclaim()
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    renderer.resize(100, 60, 1)
    renderer.draw({ timeSec: 14.4, dark: true, reach: 0.5, strength: 0.5, prism: 0.26, surge: 0,
      spectrumCode: 0, semanticCode: 0 })
    expect(host.querySelectorAll('canvas')).toHaveLength(2)
    expect(fallback.putImageData).toHaveBeenCalled()
    renderer.dispose()
  })

  it('uses a relative shader clock and cannot revive a disposed WebGL handle', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2099-01-01T00:00:00Z'))
    const times: number[] = []
    const gl = {
      VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, LINK_STATUS: 3, TRIANGLES: 4,
      createShader: () => ({}), createProgram: () => ({}), getProgramParameter: () => true,
      shaderSource: vi.fn(), compileShader: vi.fn(), attachShader: vi.fn(), linkProgram: vi.fn(), deleteShader: vi.fn(),
      deleteProgram: vi.fn(), getUniformLocation: (_program: unknown, name: string) => ({ name }),
      viewport: vi.fn(), useProgram: vi.fn(), drawArrays: vi.fn(), uniform2f: vi.fn(), uniform3f: vi.fn(), uniform4f: vi.fn(),
      uniform1f: (location: { name: string }, value: number) => { if (location.name === 'uTime') times.push(value) },
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(gl as unknown as WebGL2RenderingContext)
    const active = document.createElement('div')
    active.dataset.phase = 'active'
    document.body.append(active)
    const controller = new ConvAuraController(document)
    controller.configure({ ...config, osReducedMotion: false })
    controller.attach()
    vi.advanceTimersByTime(32)
    controller.syncState()
    expect(Math.max(...times)).toBeLessThan(60)
    expect(times.at(-1)).toBeGreaterThan(times[0]!)
    controller.destroy()

    const canvas = document.createElement('canvas')
    const renderer = createHorizonGlowRenderer(canvas)
    renderer.resize(100, 60, 1)
    renderer.dispose()
    const draws = gl.drawArrays.mock.calls.length
    renderer.resize(100, 60, 2)
    renderer.draw({ timeSec: 14.4, dark: true, reach: 0.5, strength: 0.5, prism: 0.26, surge: 0, spectrumCode: 0, semanticCode: 0 })
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(gl.drawArrays).toHaveBeenCalledTimes(draws)
    expect(canvas.width).toBe(0)
  })

  it('retains a static horizon under reduced motion and releases it on suspension and disable', () => {
    mockCanvas()
    const active = document.createElement('div')
    active.dataset.phase = 'active'
    document.body.append(active)
    const controller = new ConvAuraController(document)
    controller.configure(config)
    controller.attach()
    const horizon = active.querySelector<HTMLElement>('.ag-cs-conv-aura-host')!
    expect(controller.isSleeping()).toBe(true)
    expect(horizon.style.backgroundImage).toContain('data:image/png')
    expect(active.style.getPropertyValue('--ag-cs-conv-resting-image')).toBe(horizon.style.backgroundImage)
    expect(horizon.querySelector('canvas')!.width).toBe(0)
    document.documentElement.setAttribute('data-prism-motion-occluded', '1')
    controller.syncState()
    expect(horizon.style.backgroundImage).toBe('')
    document.documentElement.removeAttribute('data-prism-motion-occluded')
    controller.syncState()
    expect(horizon.style.backgroundImage).toContain('data:image/png')
    controller.configure({ ...config, enabled: false })
    expect(active.style.getPropertyValue('--ag-cs-conv-resting-image')).toBe('')
    expect(controller.isMounted()).toBe(false)
    controller.destroy()
  })

  it('keeps retired 2D renderers inert after resize, draw and repeated disposal', () => {
    const context = mockCanvas()
    const canvas = document.createElement('canvas')
    const renderer = createHorizonGlowRenderer(canvas)
    const frame = { timeSec: 2.4, dark: false, reach: 0.5, strength: 0.4, prism: 0.26, surge: 0, spectrumCode: 0, semanticCode: 0 } as const
    renderer.resize(800, 192, 1)
    renderer.draw(frame)
    const draws = context.putImageData.mock.calls.length
    renderer.dispose()
    renderer.resize(800, 192, 2)
    renderer.draw(frame)
    renderer.dispose()
    expect(canvas.width).toBe(0)
    expect(canvas.height).toBe(0)
    expect(context.putImageData).toHaveBeenCalledTimes(draws)
  })
})
