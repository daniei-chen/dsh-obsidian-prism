// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CASTING_POSES, WhaleCastingStageController } from '../src/client/runtime/whale-casting-stage.ts'

describe('Feature #14: Whale Casting Stage (WebGL2 + 2D Fallback, Zero Crab)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('falls back cleanly to 2D Canvas, cycles Deepy poses + whaleSpout0/1/2, and reclaims 0x0 on destroy', () => {
    const grad = { addColorStop: vi.fn() }
    const ctx2d = {
      imageSmoothingEnabled: true,
      fillStyle: '',
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      createRadialGradient: vi.fn(() => grad),
    } as unknown as CanvasRenderingContext2D

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
      kind === '2d' ? ctx2d : null) as never)

    const container = document.createElement('div')
    const onPoseChange = vi.fn()
    const stage = new WhaleCastingStageController(container, { colorScheme: 'dark', onPoseChange })

    expect(container.getAttribute('data-ag-cs-casting-species')).toBe('whale')
    expect(stage.getRendererMode()).toBe('2d')
    expect(stage.getPose()).toBe('stand')

    container.click()
    expect(stage.getPose()).toBe(CASTING_POSES[1])
    expect(onPoseChange).toHaveBeenCalledWith('whaleSpout')
    // Triggering spout again while active clears prior spout timer cleanly
    stage.triggerSpout()
    vi.advanceTimersByTime(800)

    stage.setColorScheme('light')
    // Cycle across all poses including back to stand
    for (let i = 0; i < CASTING_POSES.length; i += 1) {
      container.click()
    }
    expect(CASTING_POSES).toContain(stage.getPose())

    stage.setPaused(true)
    stage.setPaused(true)
    stage.setPaused(false)

    // Non-RAF environment branch on unpause and re-pause with rafId === 0
    vi.stubGlobal('requestAnimationFrame', undefined)
    stage.setPaused(true)
    stage.setPaused(false)
    stage.setPaused(true)

    stage.destroy()
    expect(container.querySelectorAll('canvas').length).toBe(0)
  })

  it('uses WebGL2 shader path when available and falls back on program link failure', async () => {
    const mockGl = {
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
      getProgramParameter: vi.fn(() => true),
      deleteProgram: vi.fn(),
      getUniformLocation: vi.fn(() => ({})),
      viewport: vi.fn(),
      useProgram: vi.fn(),
      uniform2f: vi.fn(),
      uniform1f: vi.fn(),
      drawArrays: vi.fn(),
    }
    const ctx2d = {
      imageSmoothingEnabled: true,
      fillStyle: '',
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    } as unknown as CanvasRenderingContext2D

    const rafCbs: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafCbs.push(cb)
      return rafCbs.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
      kind === 'webgl2' ? mockGl : ctx2d) as never)

    const c1 = document.createElement('div')
    const s1 = new WhaleCastingStageController(c1, { colorScheme: 'dark' })
    expect(s1.getRendererMode()).toBe('webgl2')
    expect(mockGl.drawArrays).toHaveBeenCalled()
    rafCbs.shift()?.(16)
    s1.setColorScheme('light')
    s1.destroy()
    expect(mockGl.deleteProgram).toHaveBeenCalled()

    // Program link failure -> falls back to 2D
    mockGl.getProgramParameter.mockReturnValueOnce(false)
    const c2 = document.createElement('div')
    const s2 = new WhaleCastingStageController(c2)
    expect(s2.getRendererMode()).toBe('2d')
    s2.destroy()

    // Shader/program creation returning null (vs/fs/prog) deletes non-null handles and falls back to 2D
    const strictAttach = vi.fn((prog: unknown) => {
      if (prog === null) throw new TypeError('attachShader called with null program')
    })
    mockGl.attachShader = strictAttach
    mockGl.createShader.mockReturnValueOnce(null as never)
    const c3 = document.createElement('div')
    const s3 = new WhaleCastingStageController(c3)
    expect(s3.getRendererMode()).toBe('2d')
    expect(mockGl.deleteShader).toHaveBeenCalled()
    expect(mockGl.deleteProgram).toHaveBeenCalled()
    s3.destroy()

    mockGl.createShader.mockReturnValueOnce({}).mockReturnValueOnce(null as never)
    const c3b = document.createElement('div')
    const s3b = new WhaleCastingStageController(c3b)
    expect(s3b.getRendererMode()).toBe('2d')
    s3b.destroy()

    mockGl.createProgram.mockReturnValueOnce(null as never)
    const c3c = document.createElement('div')
    const s3c = new WhaleCastingStageController(c3c)
    expect(s3c.getRendererMode()).toBe('2d')
    s3c.destroy()

    // webglcontextlost + sibling 2D fallback canvas (when bgCanvas.getContext('2d') returns null) + webglcontextrestored
    const bgCtx2d = {
      imageSmoothingEnabled: true,
      fillStyle: '',
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    } as unknown as CanvasRenderingContext2D
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      kind: string,
    ) {
      if (kind === 'webgl2') return mockGl as never
      if (kind === '2d' && this.className === 'ag-cs-whale-casting-bg' && this === c5.querySelector('.ag-cs-whale-casting-bg')) {
        return null
      }
      return kind === '2d' ? bgCtx2d : null
    } as never)
    const c5 = document.createElement('div')
    const s5 = new WhaleCastingStageController(c5, { colorScheme: 'dark' })
    expect(s5.getRendererMode()).toBe('webgl2')
    const bgCanvas5 = c5.querySelector<HTMLCanvasElement>('.ag-cs-whale-casting-bg')!
    const lostEv = new Event('webglcontextlost', { cancelable: true })
    bgCanvas5.dispatchEvent(lostEv)
    expect(lostEv.defaultPrevented).toBe(true)
    expect(s5.isContextLost()).toBe(true)
    expect(s5.getRendererMode()).toBe('2d')
    expect(bgCanvas5.style.display).toBe('none')
    expect(c5.querySelectorAll('.ag-cs-whale-casting-bg').length).toBe(2)

    bgCanvas5.dispatchEvent(new Event('webglcontextrestored'))
    expect(s5.isContextLost()).toBe(false)
    expect(s5.getRendererMode()).toBe('webgl2')
    expect(bgCanvas5.style.display).toBe('')
    expect(c5.querySelectorAll('.ag-cs-whale-casting-bg').length).toBe(1)

    // Paused via options.paused + win-blur MutationObserver + visibilitychange
    const callsBeforePause = mockGl.drawArrays.mock.calls.length
    const rafCountBeforePause = rafCbs.length
    const c6 = document.createElement('div')
    const s6 = new WhaleCastingStageController(c6, { paused: true })
    expect(s6.isPaused()).toBe(true)
    expect(rafCbs).toHaveLength(rafCountBeforePause)
    s6.setPaused(false)
    expect(s6.isPaused()).toBe(false)
    expect(rafCbs.length).toBeGreaterThan(rafCountBeforePause)
    expect(mockGl.drawArrays.mock.calls.length).toBeGreaterThan(callsBeforePause)

    document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
    await Promise.resolve()
    expect(s6.isPaused()).toBe(true)
    document.documentElement.removeAttribute('data-ag-cs-win-blur')
    await Promise.resolve()
    expect(s6.isPaused()).toBe(false)

    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(s6.isPaused()).toBe(true)
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(s6.isPaused()).toBe(false)

    // Destroy while contextLost is active (does not call deleteProgram on lost context)
    const delCallsBeforeLostDestroy = mockGl.deleteProgram.mock.calls.length
    const bgCanvas5b = c5.querySelector<HTMLCanvasElement>('.ag-cs-whale-casting-bg')!
    bgCanvas5b.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    s5.destroy()
    expect(mockGl.deleteProgram.mock.calls.length).toBe(delCallsBeforeLostDestroy)
    expect(c5.querySelectorAll('canvas').length).toBe(0)
    s6.destroy()

    // Throwing getContext('webgl2') + missing MutationObserver fallback -> falls back to 2D
    vi.stubGlobal('MutationObserver', undefined)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => {
      if (kind === 'webgl2') throw new Error('no webgl2')
      return null
    }) as never)
    const c4 = document.createElement('div')
    const s4 = new WhaleCastingStageController(c4)
    expect(s4.getRendererMode()).toBe('2d')
    s4.setPose('happy')
    expect(s4.getPose()).toBe('happy')
    s4.setPose('invalid-pose' as never)
    expect(s4.getPose()).toBe('happy')
    s4.destroy()
    vi.unstubAllGlobals()
  })
})
