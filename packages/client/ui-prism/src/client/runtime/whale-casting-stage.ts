/**
 * Interactive Whale Casting Stage (Feature #14, R2 zero-crab mandate):
 * WebGL2 ocean caustic spotlight shader with automatic 2D Canvas fallback,
 * featuring Deepy the DeepSeek pixel whale center-stage with click-to-spout
 * (`whaleSpout0/1/2`) and pose cycling (`stand`, `happy`, `loaf`, `stretch`,
 * `whaleSpout`). Zero legacy mascot slots.
 */

import {
  DEEPY_SPRITES,
  renderDeepyFrame,
  WHALE_SPOUT_FRAMES,
  type DeepyPose,
  type PixelLayerFrame,
} from './deepy-mascot.ts'

/** Poses cycled by the Whale Casting Stage showcase. */
export const CASTING_POSES: readonly DeepyPose[] = [
  'stand',
  'whaleSpout',
  'happy',
  'loaf',
  'stretch',
]

const CASTING_VERT_SHADER = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`

const CASTING_FRAG_SHADER = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uDark;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / max(uRes, vec2(1.0));
  float wave = 0.5 + 0.5 * sin(uv.x * 12.0 + uTime * 1.4) * cos(uv.y * 8.0 - uTime * 0.9);
  float spot = exp(-dot(uv - vec2(0.5, 0.45), uv - vec2(0.5, 0.45)) * 5.0);
  vec3 deep = uDark > 0.5 ? vec3(0.05, 0.09, 0.22) : vec3(0.84, 0.91, 0.99);
  vec3 glow = uDark > 0.5 ? vec3(0.22, 0.56, 0.98) : vec3(0.15, 0.39, 0.92);
  vec3 col = mix(deep, glow, spot * (0.42 + 0.24 * wave));
  outColor = vec4(col, uDark > 0.5 ? 0.92 : 0.85);
}`

/** Options for {@link WhaleCastingStageController}. */
export interface WhaleCastingStageOptions {
  /** Initial backdrop color scheme (`'dark'` or `'light'`). */
  colorScheme?: 'dark' | 'light' | undefined
  /** Initial external pause state (`true` halts RAF at `0fps`). */
  paused?: boolean | undefined
  /** Callback invoked whenever the showcased pose advances. */
  onPoseChange?: ((pose: DeepyPose) => void) | undefined
}

/** Controller driving the interactive Deepy Whale Casting Stage canvas pair. */
export class WhaleCastingStageController {
  private readonly doc: Document
  private readonly bgCanvas: HTMLCanvasElement
  private readonly fgCanvas: HTMLCanvasElement
  private fallbackBgCanvas: HTMLCanvasElement | null = null
  private observer: MutationObserver | null = null
  private gl: WebGL2RenderingContext | null = null
  private program: WebGLProgram | null = null
  private uResLoc: WebGLUniformLocation | null = null
  private uTimeLoc: WebGLUniformLocation | null = null
  private uDarkLoc: WebGLUniformLocation | null = null
  private rendererMode: 'webgl2' | '2d' = '2d'
  private colorScheme: 'dark' | 'light'
  private poseIdx = 0
  private spoutFrame = -1
  private rafId = 0
  private spoutTimer: ReturnType<typeof setTimeout> | null = null
  private destroyed = false
  private externalPaused = false
  private paused = false
  private contextLost = false
  private readonly startMs = Date.now()

  private readonly onClick = (): void => {
    /* v8 ignore next -- detached on destroy */
    if (this.destroyed) return
    this.cycleAndSpout()
  }

  private readonly onVisibilityOrBlur = (): void => {
    /* v8 ignore next -- detached on destroy */
    if (this.destroyed) return
    this.syncPauseState()
  }

  private readonly onContextLost = (e: Event): void => {
    /* v8 ignore next -- detached on destroy */
    if (this.destroyed) return
    e.preventDefault()
    this.contextLost = true
    this.gl = null
    this.program = null
    this.uResLoc = null
    this.uTimeLoc = null
    this.uDarkLoc = null
    this.rendererMode = '2d'
    this.renderBackground()
  }

  private readonly onContextRestored = (): void => {
    /* v8 ignore next -- detached on destroy */
    if (this.destroyed) return
    this.contextLost = false
    this.removeFallbackBgCanvas()
    this.bgCanvas.style.display = ''
    this.initWebGL2()
    this.renderOnce()
    this.scheduleFrame()
  }

  /**
   * @param container - Host DOM container for the stage canvases.
   * @param options - Optional theme, pause state, and pose-change callback.
   */
  constructor(
    private readonly container: HTMLElement,
    private readonly options: WhaleCastingStageOptions = {},
  ) {
    this.colorScheme = options.colorScheme ?? 'dark'
    this.externalPaused = options.paused ?? false
    this.doc = container.ownerDocument
    this.paused = this.externalPaused || this.isDomBlurred()

    this.bgCanvas = this.doc.createElement('canvas')
    this.bgCanvas.className = 'ag-cs-whale-casting-bg'
    this.bgCanvas.width = 280
    this.bgCanvas.height = 112
    this.bgCanvas.setAttribute('aria-hidden', 'true')

    this.fgCanvas = this.doc.createElement('canvas')
    this.fgCanvas.className = 'ag-cs-whale-casting-fg'
    this.fgCanvas.width = 280
    this.fgCanvas.height = 112
    this.fgCanvas.setAttribute('aria-hidden', 'true')

    container.setAttribute('data-ag-cs-casting-species', 'whale')
    container.append(this.bgCanvas, this.fgCanvas)
    container.addEventListener('click', this.onClick)
    this.bgCanvas.addEventListener('webglcontextlost', this.onContextLost)
    this.bgCanvas.addEventListener('webglcontextrestored', this.onContextRestored)
    this.doc.addEventListener('visibilitychange', this.onVisibilityOrBlur)

    if (typeof MutationObserver !== 'undefined') {
      this.observer = new MutationObserver(() => {
        /* v8 ignore next -- detached on destroy */
        if (!this.destroyed) this.syncPauseState()
      })
      this.observer.observe(this.doc.documentElement, {
        attributes: true,
        attributeFilter: ['data-ag-cs-win-blur'],
      })
    }

    this.initWebGL2()
    this.renderOnce()
    this.scheduleFrame()
  }

  /** Trigger water spout animation and advance Deepy to the next pose. */
  cycleAndSpout(): void {
    this.poseIdx = (this.poseIdx + 1) % CASTING_POSES.length
    this.options.onPoseChange?.(this.getPose())
    this.triggerSpout()
  }

  /**
   * Jump directly to a specific casting pose and trigger the water spout animation.
   * @param pose - Target Deepy pose from {@link CASTING_POSES}.
   */
  setPose(pose: DeepyPose): void {
    const idx = CASTING_POSES.indexOf(pose)
    if (idx < 0) return
    this.poseIdx = idx
    this.options.onPoseChange?.(this.getPose())
    this.triggerSpout()
  }

  /** Play the 3-frame `whaleSpout0/1/2` water fountain animation. */
  triggerSpout(): void {
    if (this.spoutTimer !== null) clearTimeout(this.spoutTimer)
    this.spoutFrame = 0
    this.renderForeground()
    let step = 0
    const next = (): void => {
      /* v8 ignore next -- cleared on destroy */
      if (this.destroyed) return
      step += 1
      if (step >= WHALE_SPOUT_FRAMES.length * 2) {
        this.spoutFrame = -1
        this.spoutTimer = null
        this.renderForeground()
        return
      }
      this.spoutFrame = step % WHALE_SPOUT_FRAMES.length
      this.renderForeground()
      this.spoutTimer = setTimeout(next, 110)
    }
    this.spoutTimer = setTimeout(next, 110)
  }

  /**
   * Update active color scheme (`'dark' | 'light'`).
   * @param colorScheme - Active color scheme.
   */
  setColorScheme(colorScheme: 'dark' | 'light'): void {
    this.colorScheme = colorScheme
    this.renderOnce()
  }

  /**
   * Pause or resume stage animation (`0fps` when paused).
   * @param paused - Whether external governance pauses stage animation.
   */
  setPaused(paused: boolean): void {
    this.externalPaused = paused
    this.syncPauseState()
  }

  /**
   * Read whether stage animation is currently paused at `0fps`.
   * @returns `true` when paused externally or due to hidden/blurred window.
   */
  isPaused(): boolean {
    return this.paused
  }

  /**
   * Read whether the WebGL2 backdrop context is currently lost.
   * @returns `true` while `webglcontextlost` is active prior to restore.
   */
  isContextLost(): boolean {
    return this.contextLost
  }

  /**
   * Active stage pose identifier.
   * @returns Current Deepy pose on the casting stage.
   */
  getPose(): DeepyPose {
    /* v8 ignore next -- poseIdx is modulo CASTING_POSES.length */
    return CASTING_POSES[this.poseIdx] ?? 'stand'
  }

  /**
   * Active backdrop renderer mode (`'webgl2'` or `'2d'` fallback).
   * @returns Active backdrop renderer mode.
   */
  getRendererMode(): 'webgl2' | '2d' {
    return this.rendererMode
  }

  /** Draw one background + foreground frame synchronously. */
  renderOnce(): void {
    this.renderBackground()
    this.renderForeground()
  }

  /** Tear down listeners, RAF/timers, WebGL program, and shrink canvases to `0x0`. */
  destroy(): void {
    this.destroyed = true
    this.container.removeEventListener('click', this.onClick)
    this.bgCanvas.removeEventListener('webglcontextlost', this.onContextLost)
    this.bgCanvas.removeEventListener('webglcontextrestored', this.onContextRestored)
    this.doc.removeEventListener('visibilitychange', this.onVisibilityOrBlur)
    this.observer?.disconnect()
    this.observer = null
    if (this.rafId !== 0 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId)
    }
    this.rafId = 0
    if (this.spoutTimer !== null) {
      clearTimeout(this.spoutTimer)
      this.spoutTimer = null
    }
    if (!this.contextLost && this.gl !== null && this.program !== null) {
      this.gl.deleteProgram(this.program)
    }
    this.gl = null
    this.program = null
    this.uResLoc = null
    this.uTimeLoc = null
    this.uDarkLoc = null
    this.removeFallbackBgCanvas()
    this.bgCanvas.width = 0
    this.bgCanvas.height = 0
    this.fgCanvas.width = 0
    this.fgCanvas.height = 0
    this.bgCanvas.remove()
    this.fgCanvas.remove()
  }

  private isDomBlurred(): boolean {
    return this.doc.hidden || this.doc.documentElement.getAttribute('data-ag-cs-win-blur') === '1'
  }

  private syncPauseState(): void {
    const nextPaused = this.externalPaused || this.isDomBlurred()
    if (nextPaused === this.paused) return
    this.paused = nextPaused
    if (this.paused) {
      if (this.rafId !== 0 && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this.rafId)
      }
      this.rafId = 0
      return
    }
    this.renderOnce()
    this.scheduleFrame()
  }

  private removeFallbackBgCanvas(): void {
    if (this.fallbackBgCanvas === null) return
    this.fallbackBgCanvas.width = 0
    this.fallbackBgCanvas.height = 0
    this.fallbackBgCanvas.remove()
    this.fallbackBgCanvas = null
  }

  private initWebGL2(): void {
    let gl: WebGL2RenderingContext | null = null
    try {
      gl = this.bgCanvas.getContext('webgl2')
    } catch {
      gl = null
    }
    if (gl === null) {
      this.rendererMode = '2d'
      return
    }
    const vs = gl.createShader(gl.VERTEX_SHADER)
    const fs = gl.createShader(gl.FRAGMENT_SHADER)
    const prog = gl.createProgram() as WebGLProgram | null
    if (vs === null || fs === null || prog === null) {
      if (vs !== null) gl.deleteShader(vs)
      if (fs !== null) gl.deleteShader(fs)
      if (prog !== null) gl.deleteProgram(prog)
      this.rendererMode = '2d'
      return
    }
    gl.shaderSource(vs, CASTING_VERT_SHADER)
    gl.compileShader(vs)
    gl.shaderSource(fs, CASTING_FRAG_SHADER)
    gl.compileShader(fs)
    gl.attachShader(prog, vs)
    gl.attachShader(prog, fs)
    gl.linkProgram(prog)
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog)
      this.rendererMode = '2d'
      return
    }
    this.gl = gl
    this.program = prog
    this.uResLoc = gl.getUniformLocation(prog, 'uRes')
    this.uTimeLoc = gl.getUniformLocation(prog, 'uTime')
    this.uDarkLoc = gl.getUniformLocation(prog, 'uDark')
    this.rendererMode = 'webgl2'
  }

  private resolve2dBgTarget(): { canvas: HTMLCanvasElement; ctx2d: CanvasRenderingContext2D } | null {
    if (!this.contextLost) {
      const direct = this.bgCanvas.getContext('2d')
      if (direct !== null) {
        return { canvas: this.bgCanvas, ctx2d: direct }
      }
    }
    if (this.fallbackBgCanvas === null) {
      const fb = this.doc.createElement('canvas')
      fb.className = 'ag-cs-whale-casting-bg'
      fb.width = 280
      fb.height = 112
      fb.setAttribute('aria-hidden', 'true')
      this.container.insertBefore(fb, this.fgCanvas)
      this.fallbackBgCanvas = fb
    }
    this.bgCanvas.style.display = 'none'
    const fbCtx = this.fallbackBgCanvas.getContext('2d')
    if (fbCtx === null) return null
    return { canvas: this.fallbackBgCanvas, ctx2d: fbCtx }
  }

  private renderBackground(): void {
    const elapsedSec = (Date.now() - this.startMs) / 1000
    if (this.rendererMode === 'webgl2' && !this.contextLost && this.gl !== null && this.program !== null) {
      const gl = this.gl
      gl.viewport(0, 0, this.bgCanvas.width, this.bgCanvas.height)
      gl.useProgram(this.program)
      /* v8 ignore start -- optional GL uniform location guards */
      if (this.uResLoc !== null) gl.uniform2f(this.uResLoc, this.bgCanvas.width, this.bgCanvas.height)
      if (this.uTimeLoc !== null) gl.uniform1f(this.uTimeLoc, elapsedSec)
      if (this.uDarkLoc !== null) gl.uniform1f(this.uDarkLoc, this.colorScheme === 'dark' ? 1 : 0)
      /* v8 ignore stop */
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      return
    }

    const target = this.resolve2dBgTarget()
    if (target === null) return
    const { canvas, ctx2d } = target
    const w = canvas.width
    const h = canvas.height
    ctx2d.clearRect(0, 0, w, h)
    const grad = ctx2d.createRadialGradient(w * 0.5, h * 0.45, 8, w * 0.5, h * 0.5, w * 0.65)
    if (this.colorScheme === 'dark') {
      grad.addColorStop(0, 'rgba(77, 107, 254, 0.36)')
      grad.addColorStop(0.6, 'rgba(56, 189, 248, 0.14)')
      grad.addColorStop(1, 'rgba(11, 15, 28, 0.92)')
    } else {
      grad.addColorStop(0, 'rgba(37, 99, 235, 0.24)')
      grad.addColorStop(0.6, 'rgba(56, 189, 248, 0.12)')
      grad.addColorStop(1, 'rgba(232, 238, 246, 0.94)')
    }
    ctx2d.fillStyle = grad
    ctx2d.fillRect(0, 0, w, h)
  }

  private renderForeground(): void {
    const ctx2d = this.fgCanvas.getContext('2d')
    if (ctx2d === null) return
    ctx2d.clearRect(0, 0, this.fgCanvas.width, this.fgCanvas.height)
    const pose = this.getPose()
    const bodyKey = pose === 'whaleSpout' ? 'happy' : pose
    const layers: PixelLayerFrame[] = []
    for (const candidate of [DEEPY_SPRITES.shadow, DEEPY_SPRITES[bodyKey], WHALE_SPOUT_FRAMES[this.spoutFrame]]) {
      if (candidate !== undefined) layers.push(candidate)
    }
    renderDeepyFrame(ctx2d, layers, 4, 27, 14)
  }

  private scheduleFrame(): void {
    if (this.destroyed || this.paused || typeof requestAnimationFrame !== 'function') return
    this.rafId = requestAnimationFrame(() => {
      this.rafId = 0
      /* v8 ignore next -- cancelled on destroy/pause */
      if (this.destroyed || this.paused) return
      this.renderBackground()
      this.scheduleFrame()
    })
  }
}
