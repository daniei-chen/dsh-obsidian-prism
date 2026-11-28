/**
 * WebGL2 3D Mechanical Keyboard + Sibling-2D fallback renderer for the
 * 3D Periodic Table Model Picker (Feature #18), with strict GPU reclamation
 * (`reclaim()` / `wake()` / `dispose()`).
 */

/** Keycap metadata projected onto the 3D mechanical keyboard matrix. */
export interface PeriodicKeycapSpec {
  readonly id: string
  readonly symbol: string
  readonly label: string
  readonly active: boolean
  readonly depressed: boolean
}

/** Dynamic state read by {@link mountPeriodicKeyboard3D}. */
export interface PeriodicKeyboardState {
  readonly isDark: boolean
  readonly accentTone: string
  readonly tiltX: number
  readonly tiltY: number
  readonly keycaps: readonly PeriodicKeycapSpec[]
}

/** Options for {@link mountPeriodicKeyboard3D}. */
export interface PeriodicKeyboardOptions {
  readonly reduceMotion?: boolean | undefined
  readonly force2D?: boolean | undefined
  readonly getState: () => PeriodicKeyboardState
}

/** Handle returned by {@link mountPeriodicKeyboard3D}. */
export interface PeriodicKeyboardHandle {
  render: (dtSec?: number) => void
  reclaim: () => void
  wake: () => void
  getDebugState: () => {
    readonly rendererMode: 'webgl2' | '2d'
    readonly reclaimed: boolean
    readonly drawCount: number
  }
  dispose: () => void
}

const KB_VERT_SRC = `#version 300 es
precision highp float;
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`

const KB_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;

uniform vec2 u_res;
uniform float u_time;
uniform float u_dark;
uniform vec2 u_tilt;
uniform float u_activeIdx;
uniform float u_depressedIdx;
uniform float u_count;
uniform vec3 u_accentRgb;

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  vec2 uv = v_uv * 2.0 - 1.0;
  uv.x *= u_res.x / max(1.0, u_res.y);
  vec2 tilted = uv + u_tilt * 0.08 * (1.0 - abs(uv.y) * 0.35);

  vec3 bg = u_dark > 0.5 ? vec3(0.055, 0.068, 0.110) : vec3(0.910, 0.940, 0.985);
  float plateD = sdRoundBox(tilted, vec2(1.48, 0.44), 0.08);
  vec3 col = bg;
  if (plateD < 0.0) {
    vec3 plate = u_dark > 0.5 ? vec3(0.095, 0.115, 0.175) : vec3(0.835, 0.875, 0.940);
    col = mix(col, plate, smoothstep(0.0, -0.02, plateD));
  }

  float cols = max(3.0, min(6.0, u_count));
  float cellW = 2.4 / cols;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    if (fi >= cols) break;
    float cx = -1.2 + (fi + 0.5) * cellW;
    float isActive = 1.0 - step(0.5, abs(fi - u_activeIdx));
    float isDep = 1.0 - step(0.5, abs(fi - u_depressedIdx));
    float yShift = (isDep > 0.5 ? -0.035 : 0.0) + sin(u_time * 1.4 + fi) * 0.004;
    vec2 kp = tilted - vec2(cx, yShift);
    float kd = sdRoundBox(kp, vec2(cellW * 0.41, 0.25), 0.045);
    if (kd < 0.02) {
      vec3 baseKey = u_dark > 0.5 ? vec3(0.145, 0.172, 0.245) : vec3(0.96, 0.98, 1.0);
      vec3 keyCol = mix(baseKey, u_accentRgb, isActive * 0.58 + isDep * 0.25);
      float topFace = smoothstep(-0.02, -0.08, kd);
      keyCol += vec3(0.10) * topFace * (1.0 - isDep * 0.4);
      col = mix(col, keyCol, smoothstep(0.015, -0.01, kd));
    }
  }
  outColor = vec4(col, 1.0);
}`

function compileKeyboardProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const compile = (type: number, src: string): WebGLShader | null => {
    const sh = gl.createShader(type)
    if (sh === null) return null
    gl.shaderSource(sh, src)
    gl.compileShader(sh)
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh)
      return null
    }
    return sh
  }
  const vs = compile(gl.VERTEX_SHADER, KB_VERT_SRC)
  const fs = compile(gl.FRAGMENT_SHADER, KB_FRAG_SRC)
  if (vs === null || fs === null) {
    if (vs !== null) gl.deleteShader(vs)
    if (fs !== null) gl.deleteShader(fs)
    return null
  }
  const rawProg: unknown = gl.createProgram()
  if (rawProg === null) {
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    return null
  }
  const prog = rawProg as WebGLProgram
  gl.attachShader(prog, vs)
  gl.attachShader(prog, fs)
  gl.linkProgram(prog)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog)
    return null
  }
  return prog
}

function accentToRgb(tone: string): readonly [number, number, number] {
  if (tone === 'iris') return [0.545, 0.361, 0.965]
  if (tone === 'amber') return [0.949, 0.722, 0.294]
  if (tone === 'mono') return [0.78, 0.81, 0.86]
  return [0.302, 0.420, 0.996]
}

function drawKeyboard2D(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: PeriodicKeyboardState,
): void {
  const isDark = state.isDark
  ctx.save()
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = isDark ? '#0e121c' : '#e8effa'
  ctx.fillRect(0, 0, w, h)

  const padX = 18
  const padY = 14
  ctx.fillStyle = isDark ? '#181e2e' : '#d5e0f2'
  ctx.beginPath()
  ctx.roundRect(padX, padY, w - padX * 2, h - padY * 2, 10)
  ctx.fill()

  const caps = state.keycaps.slice(0, 6)
  const count = Math.max(1, caps.length)
  const gap = 8
  const innerW = w - padX * 2 - 20
  const capW = Math.max(30, (innerW - gap * (count - 1)) / count)
  const capH = Math.max(36, h - padY * 2 - 22)
  const startX = padX + 10 + (innerW - (capW * count + gap * (count - 1))) * 0.5

  caps.forEach((cap, idx) => {
    const x = startX + idx * (capW + gap) + state.tiltX * 3
    const y = padY + 11 + (cap.depressed ? 4 : 0) + state.tiltY * 2
    ctx.fillStyle = cap.active
      ? (state.accentTone === 'mono' ? '#94a3b8' : '#4d6bfe')
      : (isDark ? '#242c42' : '#f8fafc')
    ctx.beginPath()
    ctx.roundRect(x, y, capW, capH, 7)
    ctx.fill()
    ctx.strokeStyle = cap.active
      ? '#93c5fd'
      : (isDark ? 'rgba(218, 228, 255, 0.2)' : 'rgba(30, 41, 59, 0.2)')
    ctx.lineWidth = 1
    ctx.stroke()

    ctx.fillStyle = cap.active ? '#ffffff' : (isDark ? '#e2e8f0' : '#0f172a')
    ctx.font = '600 12px ui-monospace, SFMono-Regular, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(cap.symbol, x + capW * 0.5, y + capH * 0.45)
  })
  ctx.restore()
}

interface KeyboardGlState {
  gl: WebGL2RenderingContext
  prog: WebGLProgram
  buf: WebGLBuffer | null
  uRes: WebGLUniformLocation | null
  uTime: WebGLUniformLocation | null
  uDark: WebGLUniformLocation | null
  uTilt: WebGLUniformLocation | null
  uActiveIdx: WebGLUniformLocation | null
  uDepressedIdx: WebGLUniformLocation | null
  uCount: WebGLUniformLocation | null
  uAccentRgb: WebGLUniformLocation | null
}

/**
 * Mount the 3D mechanical keyboard WebGL2 + sibling-2D renderer for the Periodic Picker.
 * @param canvas - Primary `<canvas>` element inside the picker header.
 * @param options - Render options and dynamic state callback.
 * @returns Keyboard renderer handle with `render`, `reclaim`, `wake`, and `dispose`.
 */
export function mountPeriodicKeyboard3D(
  canvas: HTMLCanvasElement,
  options: PeriodicKeyboardOptions,
): PeriodicKeyboardHandle {
  const force2D = Boolean(options.force2D)
  let glState: KeyboardGlState | null = null
  let ctx2d: CanvasRenderingContext2D | null = null
  let fallbackCanvas: HTMLCanvasElement | null = null
  let rendererMode: 'webgl2' | '2d' = '2d'
  let reclaimed = false
  let drawCount = 0
  let elapsed = 0

  const initGl = (gl: WebGL2RenderingContext): KeyboardGlState | null => {
    const prog = compileKeyboardProgram(gl)
    if (prog === null) return null
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'a_pos')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    return {
      gl,
      prog,
      buf,
      uRes: gl.getUniformLocation(prog, 'u_res'),
      uTime: gl.getUniformLocation(prog, 'u_time'),
      uDark: gl.getUniformLocation(prog, 'u_dark'),
      uTilt: gl.getUniformLocation(prog, 'u_tilt'),
      uActiveIdx: gl.getUniformLocation(prog, 'u_activeIdx'),
      uDepressedIdx: gl.getUniformLocation(prog, 'u_depressedIdx'),
      uCount: gl.getUniformLocation(prog, 'u_count'),
      uAccentRgb: gl.getUniformLocation(prog, 'u_accentRgb'),
    }
  }

  const ensureSibling2D = (): CanvasRenderingContext2D | null => {
    /* v8 ignore next -- cached 2d context fast path */
    if (ctx2d !== null) return ctx2d
    const direct = canvas.getContext('2d')
    if (direct !== null) {
      ctx2d = direct
      return direct
    }
    const parent = canvas.parentElement
    if (parent !== null) {
      const sib = canvas.ownerDocument.createElement('canvas')
      sib.className = canvas.className
      sib.width = canvas.width || 560
      sib.height = canvas.height || 108
      sib.setAttribute('aria-hidden', 'true')
      sib.setAttribute('data-periodic-gl-fallback', '1')
      parent.insertBefore(sib, canvas.nextSibling)
      canvas.style.display = 'none'
      fallbackCanvas = sib
      ctx2d = sib.getContext('2d')
      return ctx2d
    }
    return null
  }

  const removeSibling2D = (): void => {
    if (fallbackCanvas !== null) {
      fallbackCanvas.remove()
      fallbackCanvas = null
      ctx2d = null
    }
    canvas.style.display = ''
  }

  const setupRenderer = (): void => {
    glState = null
    if (!force2D) {
      try {
        const gl = canvas.getContext('webgl2', { alpha: true, antialias: true })
        if (gl !== null) {
          glState = initGl(gl)
          if (glState !== null) {
            rendererMode = 'webgl2'
            removeSibling2D()
            return
          }
        }
      } catch {
        glState = null
      }
    }
    ensureSibling2D()
    rendererMode = '2d'
  }

  const releaseGl = (): void => {
    if (glState !== null) {
      const { gl, prog, buf } = glState
      try {
        gl.deleteProgram(prog)
        /* v8 ignore next -- GL buffer null guard */
        if (buf !== null) gl.deleteBuffer(buf)
        gl.getExtension('WEBGL_lose_context')?.loseContext()
      } catch {
        /* v8 ignore next -- already-lost context guard */
      }
      glState = null
    }
  }

  const onContextLost = (e: Event): void => {
    e.preventDefault()
    glState = null
    rendererMode = '2d'
    ensureSibling2D()
  }

  const onContextRestored = (): void => {
    if (reclaimed) return
    setupRenderer()
    render(0.016)
  }

  canvas.addEventListener('webglcontextlost', onContextLost)
  canvas.addEventListener('webglcontextrestored', onContextRestored)
  setupRenderer()

  const render = (dtSec = 0.016): void => {
    if (reclaimed) return
    if (!options.reduceMotion) elapsed += Math.max(0.001, Math.min(0.05, dtSec))
    const st = options.getState()
    const target = fallbackCanvas ?? canvas
    const w = target.clientWidth || 560
    const h = target.clientHeight || 108
    if (target.width !== w || target.height !== h) {
      target.width = w
      target.height = h
    }

    if (glState !== null) {
      const { gl, prog } = glState
      gl.viewport(0, 0, w, h)
      gl.useProgram(prog)
      const activeIdx = st.keycaps.findIndex(k => k.active)
      const depIdx = st.keycaps.findIndex(k => k.depressed)
      const rgb = accentToRgb(st.accentTone)
      gl.uniform2f(glState.uRes, w, h)
      gl.uniform1f(glState.uTime, elapsed)
      gl.uniform1f(glState.uDark, st.isDark ? 1 : 0)
      gl.uniform2f(glState.uTilt, st.tiltX, st.tiltY)
      gl.uniform1f(glState.uActiveIdx, activeIdx >= 0 ? activeIdx : 0)
      gl.uniform1f(glState.uDepressedIdx, depIdx)
      gl.uniform1f(glState.uCount, Math.max(1, st.keycaps.length))
      gl.uniform3f(glState.uAccentRgb, rgb[0], rgb[1], rgb[2])
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      drawCount += 1
      return
    }

    if (ctx2d !== null) {
      drawKeyboard2D(ctx2d, w, h, st)
      drawCount += 1
    }
  }

  return {
    render,
    reclaim() {
      if (reclaimed) return
      reclaimed = true
      releaseGl()
      removeSibling2D()
      canvas.width = 0
      canvas.height = 0
    },
    wake() {
      if (!reclaimed) return
      reclaimed = false
      canvas.width = 560
      canvas.height = 108
      setupRenderer()
      render(0.016)
    },
    getDebugState() {
      return { rendererMode, reclaimed, drawCount }
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)
      releaseGl()
      removeSibling2D()
    },
  }
}
