// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ContextBottle } from '../src/theme/client/ui/ContextBottle.tsx'
import type { ContextBottleState } from '../src/theme/client/runtime/context-bottle.ts'

function drawingContext() {
  const ctx: Record<string, any> = {}
  for (const name of ['save', 'restore', 'setTransform', 'clearRect', 'beginPath', 'moveTo', 'lineTo', 'arcTo', 'bezierCurveTo', 'quadraticCurveTo', 'closePath', 'fill', 'stroke', 'translate', 'rotate', 'ellipse', 'fillRect', 'strokeRect', 'fillText', 'drawImage', 'clip']) ctx[name] = vi.fn()
  ctx.createLinearGradient = () => ({ addColorStop() {} })
  return ctx
}

// Only the browser drawing boundary is simulated. React, the adapter, the water
// solver and GPU resource setup/teardown all run their production implementations.
// A lost WebGL context stays lost on the same canvas, as it does in Chromium.
function webglContext() {
  let lost = false
  const resources = new Set<object>()
  const uniforms = new Map<string, number | number[]>()
  const gl: Record<string, any> = {}
  for (const name of ['VERTEX_SHADER', 'FRAGMENT_SHADER', 'COMPILE_STATUS', 'LINK_STATUS', 'ARRAY_BUFFER', 'STATIC_DRAW', 'FLOAT', 'COLOR_BUFFER_BIT', 'TRIANGLE_STRIP', 'TEXTURE_2D', 'TEXTURE0', 'RGBA', 'UNSIGNED_BYTE']) gl[name] = name
  for (const kind of ['Shader', 'Program', 'Buffer', 'Texture']) {
    gl[`create${kind}`] = vi.fn(() => {
      if (lost) return null
      const resource = {}; resources.add(resource); return resource
    })
    gl[`delete${kind}`] = vi.fn((resource: object) => { resources.delete(resource) })
  }
  for (const name of ['shaderSource', 'compileShader', 'attachShader', 'linkProgram', 'bindBuffer', 'bufferData', 'activeTexture', 'bindTexture', 'texParameteri', 'pixelStorei', 'texImage2D', 'texSubImage2D', 'enableVertexAttribArray', 'vertexAttribPointer', 'viewport', 'clearColor', 'clear', 'useProgram', 'uniform1i', 'uniform2f', 'uniform3fv', 'uniform2fv', 'uniform4fv', 'drawArrays']) gl[name] = vi.fn()
  gl.getShaderParameter = gl.getProgramParameter = () => !lost
  gl.getShaderInfoLog = gl.getProgramInfoLog = () => 'context lost'
  gl.getAttribLocation = () => 0
  gl.getUniformLocation = (_program: unknown, name: string) => name
  gl.uniform1f = vi.fn((name: string, value: number) => { uniforms.set(name, value) })
  gl.uniform3f = vi.fn((name: string, ...values: number[]) => { uniforms.set(name, values) })
  gl.isContextLost = () => lost
  const loseContext = vi.fn(() => { lost = true })
  gl.getExtension = (name: string) => !lost && name === 'WEBGL_lose_context' ? { loseContext } : null
  return { gl, resources, uniforms, loseContext }
}

let devices: Map<HTMLCanvasElement, ReturnType<typeof webglContext>>
let frames: Map<number, FrameRequestCallback>
let nextFrame: number
let now: number
let media: EventTarget & { matches: boolean }
let observers: { elements: Set<Element>; disconnect: ReturnType<typeof vi.fn> }[]

beforeEach(() => {
  devices = new Map(); frames = new Map(); nextFrame = 0; now = 0; observers = []
  media = Object.assign(new EventTarget(), { matches: false })
  vi.stubGlobal('matchMedia', vi.fn(() => media))
  vi.stubGlobal('ResizeObserver', class {
    elements = new Set<Element>()
    disconnect = vi.fn(() => this.elements.clear())
    constructor() { observers.push(this) }
    observe(element: Element) { this.elements.add(element) }
    unobserve(element: Element) { this.elements.delete(element) }
  })
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { frames.set(++nextFrame, callback); return nextFrame })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
  const contexts2d = new Map<HTMLCanvasElement, ReturnType<typeof drawingContext>>()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function(this: HTMLCanvasElement, kind: string) {
    if (kind === 'webgl2') {
      if (contexts2d.has(this)) return null
      if (!devices.has(this)) devices.set(this, webglContext())
      return devices.get(this)!.gl
    }
    if (kind !== '2d' || devices.has(this)) return null
    if (!contexts2d.has(this)) contexts2d.set(this, drawingContext())
    return contexts2d.get(this)
  } as any)
  document.documentElement.removeAttribute('data-ag-cs-ignore-rm')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks(); vi.unstubAllGlobals()
})

function frame() {
  act(() => {
    now += 20
    const pending = [...frames.values()]; frames.clear()
    for (const callback of pending) callback(now)
  })
}

const defaults: ContextBottleState = {
  fraction: .4, maxTokens: 200000, motion: 'full', isDark: true,
  accentTone: 'cobalt', palette: 'host', lightPreset: 'crystal',
  targetFps: '60', running: true, ratios: [.1, .2, .1],
}

describe('React context bottle lifetime with the actual water runtime', () => {
  it.each(['full', 'off'])('keeps healthy GL and resumes frames across motion changes from %s', initialMotion => {
    let state = { ...defaults, motion: initialMotion }
    const view = render(<ContextBottle {...state} />)
    const canvas = view.container.querySelector('canvas')!
    const device = devices.get(canvas)!
    frame()
    expect(canvas.dataset.renderer).toBe('webgl2')
    expect(device.resources.size).toBeGreaterThan(0)
    const resourceCount = device.resources.size

    const transitions = initialMotion === 'full' ? ['off', 'subtle', 'full', 'off', 'full'] : ['full', 'off', 'subtle', 'full']
    for (const motion of transitions) {
      const time = device.uniforms.get('u_time') as number
      const draws = device.gl.drawArrays.mock.calls.length
      state = { ...state, motion }
      view.rerender(<ContextBottle {...state} />)
      frame()
      expect(view.container.querySelectorAll('canvas')).toHaveLength(1)
      expect(view.container.querySelector('canvas')).toBe(canvas)
      expect(canvas.dataset.renderer).toBe('webgl2')
      expect(device.gl.isContextLost()).toBe(false)
      expect(device.loseContext).not.toHaveBeenCalled()
      expect(device.gl.createProgram).toHaveBeenCalledTimes(1)
      expect(device.resources.size).toBe(resourceCount)
      expect(device.gl.drawArrays.mock.calls.length).toBeGreaterThan(draws)
      expect(canvas.dataset.prismVialMotion).toBe(motion)
      expect(canvas.dataset.prismVialFill).toBe('0.4')
      expect(canvas.dataset.prismVialStreaming).toBe(motion === 'off' ? '0' : '1')
      expect(frames.size).toBe(motion === 'off' ? 0 : 1)
      if (motion === 'off') expect(device.uniforms.get('u_time')).toBe(time)
      else expect(device.uniforms.get('u_time')).toBeGreaterThan(time)
    }
  })

  it('reads fresh native props while asleep and releases GL, frames and observers only on unmount', () => {
    let state: ContextBottleState = { ...defaults, motion: 'off', fraction: null, ratios: null }
    const view = render(<ContextBottle {...state} />)
    const canvas = view.container.querySelector('canvas')!
    const device = devices.get(canvas)!
    const removeMotion = vi.spyOn(media, 'removeEventListener')
    frame()
    expect(canvas.dataset.prismVialAvailable).toBe('0')
    expect(canvas.dataset.prismVialFill).toBe('0')
    expect(frames.size).toBe(0)

    state = { ...state, fraction: 0, isDark: false }
    view.rerender(<ContextBottle {...state} />); frame()
    expect(canvas.dataset.prismVialAvailable).toBe('1')
    expect(canvas.dataset.prismVialFill).toBe('0')
    expect(device.uniforms.get('u_dark')).toBe(0)
    expect(frames.size).toBe(0)

    state = { ...state, fraction: .6, ratios: [.1, .3, .2], hoveredSlice: 2 }
    view.rerender(<ContextBottle {...state} />); frame()
    expect(canvas.dataset.prismVialFill).toBe('0.6')
    expect(device.uniforms.get('u_fill')).toBe(.6)
    expect(device.uniforms.get('u_ratios')).toEqual([.1, .3, .2])
    expect(device.uniforms.get('u_hoverSlice')).toBe(2)
    expect(frames.size).toBe(0)

    state = { ...state, motion: 'full' }
    view.rerender(<ContextBottle {...state} />); frame()
    expect(canvas.dataset.renderer).toBe('webgl2')
    expect(canvas.dataset.prismVialStreaming).toBe('1')
    expect(device.gl.createProgram).toHaveBeenCalledTimes(1)
    expect(device.loseContext).not.toHaveBeenCalled()
    expect(frames.size).toBe(1)
    expect(observers).toHaveLength(1)
    expect(observers[0]!.elements.has(canvas)).toBe(true)

    view.unmount()
    expect(frames.size).toBe(0)
    expect(device.resources.size).toBe(0)
    expect(device.loseContext).toHaveBeenCalledTimes(1)
    expect(device.gl.isContextLost()).toBe(true)
    expect(canvas.width).toBe(0); expect(canvas.height).toBe(0)
    expect(observers[0]!.disconnect).toHaveBeenCalledTimes(1)
    expect(observers[0]!.elements.size).toBe(0)
    expect(removeMotion).toHaveBeenCalledWith('change', expect.any(Function))
    const draws = device.gl.drawArrays.mock.calls.length
    act(() => {
      media.matches = true; media.dispatchEvent(new Event('change'))
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('resize'))
      canvas.dispatchEvent(new MouseEvent('pointerdown', { clientX: 34, clientY: 110 }))
    })
    frame()
    expect(frames.size).toBe(0)
    expect(device.gl.drawArrays).toHaveBeenCalledTimes(draws)
    expect(device.loseContext).toHaveBeenCalledTimes(1)
  })
})
