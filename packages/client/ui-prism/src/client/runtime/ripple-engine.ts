/**
 * Pure wavefield physics, 3-lobe nebula solver, ASCII Matrix glyph renderer
 * (`10px` / `7x15` cells, `WAVE_STEP = 1/600`), and Horizon Glow WebGL2 + 2D
 * Canvas fallback renderer ported from `obsidian-prism` `ripple-core.js`.
 */

export const RIPPLE_CONFIG = {
  fontSize: 10,
  cellWidth: 7,
  cellHeight: 15,
  digitRatio: 0.3,
  idleAlphaLight: 0.172,
  idleAlphaDark: 0.13,
  waveAlpha: 0.85,
  sourceRadius: 36,
  sourceAmplitude: 1.4,
  damping: 1,
  nebulaPeriods: [8.4, 10.8, 12.8] as const,
} as const

/** Fixed integration timestep (`1/600` s) for the damped shallow-wave solver. */
export const WAVE_STEP = 1 / 600
/** Maximum elapsed frame duration (seconds) advanced per wavefield tick. */
export const MAX_WAVE_ADVANCE = 0.05
/** Wave amplitude threshold below which the field settles to `0fps` rest. */
export const REST_WAVE_HEIGHT = 0.003

const DIGITS = '0123456789'
const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
const GLYPHS = DIGITS + LETTERS
const TAU = Math.PI * 2
const NEBULA_PHASES = [0.35, 2.45, 4.55] as const
const NEBULA_ANGLES = [2.85, 0.52, 4.62] as const
const NEBULA_HUES = [0.04, 0.54, 0.8] as const

/** Palette spectrum bank identifier (`0..5`). */
export type SpectrumCode = 0 | 1 | 2 | 3 | 4 | 5
/** Red-green-blue color tuple with integer channels in `[0, 255]`. */
export type RGBTuple = readonly [number, number, number]

const SPECTRUM_DARK: Readonly<Record<SpectrumCode, readonly RGBTuple[]>> = {
  0: [[66, 133, 244], [155, 114, 203], [234, 67, 53], [251, 188, 4]],
  1: [[148, 74, 52], [217, 119, 87], [238, 155, 122], [246, 189, 96]],
  2: [[27, 73, 178], [49, 134, 255], [92, 198, 252], [140, 224, 255]],
  3: [[91, 33, 182], [139, 92, 246], [165, 138, 248], [221, 214, 254]],
  4: [[146, 64, 14], [217, 119, 6], [242, 184, 75], [253, 230, 138]],
  5: [[100, 116, 139], [148, 163, 184], [203, 213, 225], [241, 245, 249]],
}

const SPECTRUM_LIGHT: Readonly<Record<SpectrumCode, readonly RGBTuple[]>> = {
  0: [[37, 99, 235], [124, 58, 237], [234, 67, 53], [217, 119, 6]],
  1: [[154, 52, 18], [194, 89, 52], [217, 119, 87], [217, 119, 6]],
  2: [[29, 78, 216], [37, 99, 235], [2, 132, 199], [56, 189, 248]],
  3: [[76, 29, 149], [109, 40, 217], [124, 58, 237], [147, 51, 234]],
  4: [[120, 53, 15], [180, 83, 9], [217, 119, 6], [234, 88, 12]],
  5: [[30, 41, 59], [51, 65, 85], [71, 85, 105], [100, 116, 139]],
}

/** Nebula lobe descriptor computed per animation frame. */
export interface NebulaLobe {
  x: number
  y: number
  radius: number
  strength: number
  hue: number
}

/**
 * Deterministic integer hash mapped into `[0, 1)`.
 * @param a - First integer coordinate.
 * @param b - Second integer coordinate.
 * @returns Pseudo-random scalar in `[0, 1)`.
 */
export function hash2d(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function atF32(arr: Float32Array, index: number): number {
  /* v8 ignore next -- index bounded by wave field dimensions */
  return arr[index] ?? 0
}

/**
 * Select ASCII glyph character for grid cell `(col, row)` at `tick`.
 * @param col - Grid column index.
 * @param row - Grid row index.
 * @param tick - Quantized animation tick counter.
 * @returns Single ASCII digit or letter character.
 */
export function glyphAt(col: number, row: number, tick: number): string {
  const isDigit = hash2d(col * 7 + tick * 13, row * 11 + tick * 3) < RIPPLE_CONFIG.digitRatio
  const pick = hash2d(col * 131 + tick, row * 197 + tick * 7)
  const idx = isDigit
    ? Math.floor(pick * DIGITS.length)
    : DIGITS.length + Math.floor(pick * LETTERS.length)
  /* v8 ignore next -- idx bounded by GLYPHS.length */
  return GLYPHS[idx] ?? '0'
}

/**
 * Interpolate RGB spectrum color at phase `t in [0, 1)`.
 * @param t - Cyclic spectrum phase value.
 * @param dark - Whether dark mode palette stops should be sampled.
 * @param spectrumCode - Spectrum bank index (`0..5`).
 * @returns Interpolated RGB channel tuple.
 */
export function spectrumRgb(
  t: number,
  dark: boolean,
  spectrumCode: SpectrumCode = 0,
): [number, number, number] {
  const bank = dark ? SPECTRUM_DARK : SPECTRUM_LIGHT
  const stops = bank[spectrumCode]
  let f = (t - Math.floor(t)) * 4
  const i = Math.min(3, Math.floor(f))
  f -= i
  /* v8 ignore next -- stops has 5 entries and i <= 3 */
  const a = stops[i] ?? ([0, 0, 0] as const)
  /* v8 ignore next -- (i + 1) & 3 is in 0..3 */
  const b = stops[(i + 1) & 3] ?? a
  return [
    Math.round(a[0] + (b[0] - a[0]) * f),
    Math.round(a[1] + (b[1] - a[1]) * f),
    Math.round(a[2] + (b[2] - a[2]) * f),
  ]
}

/**
 * Compute the 3 rotating ambient nebula lobes across `(width, height)`.
 * @param seconds - Elapsed animation time in seconds.
 * @param width - Viewport width in CSS pixels.
 * @param height - Viewport height in CSS pixels.
 * @param still - Whether reduced/still motion freezes nebula phase.
 * @param out - Reusable 3-element lobe output tuple.
 * @returns Updated 3-element nebula lobe tuple.
 */
export function computeNebulaLobes(
  seconds: number,
  width: number,
  height: number,
  still: boolean,
  out: [NebulaLobe, NebulaLobe, NebulaLobe],
): [NebulaLobe, NebulaLobe, NebulaLobe] {
  const t = still ? 2.4 : seconds
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const diag = Math.sqrt(w * w + h * h)
  for (let i = 0; i < 3; i += 1) {
    /* v8 ignore next -- fixed 3-element nebula parameter tables */
    const period = RIPPLE_CONFIG.nebulaPeriods[i] ?? 24
    /* v8 ignore next -- fixed 3-element nebula parameter tables */
    const phase = NEBULA_PHASES[i] ?? 0
    const rawSin = 0.5 + 0.5 * Math.sin((TAU * t) / period + phase)
    const env = rawSin * rawSin * (3 - 2 * rawSin)
    const strength = still ? 0.28 : 0.04 + 0.96 * Math.pow(env, 1.3)
    const dir = i === 1 ? -1 : 1
    /* v8 ignore next -- fixed 3-element nebula parameter tables */
    const ang = (NEBULA_ANGLES[i] ?? 0) + 0.52 * Math.sin(t * (0.13 + i * 0.023) + i * 1.7) + dir * t * (0.045 + i * 0.006)
    const ringR = 0.34 + 0.045 * Math.cos(t * (0.11 + i * 0.019) + i * 1.1)
    const lobe = out[i]
    /* v8 ignore next -- fixed 3-element tuple out */
    if (lobe === undefined) continue
    lobe.x = (0.5 + ringR * 1.06 * Math.cos(ang)) * w
    lobe.y = (0.5 + ringR * 0.92 * Math.sin(ang)) * h
    lobe.radius = diag * (0.29 + 0.06 * strength)
    lobe.strength = strength
    /* v8 ignore next -- fixed 3-element nebula parameter tables */
    const hue = (NEBULA_HUES[i] ?? 0.5) + 0.14 * Math.sin(t * 0.09 + i * 2.1)
    lobe.hue = hue - Math.floor(hue)
  }
  return out
}

/** 2D damped wave simulation grid aligned to `7x15` ASCII cells. */
export interface WaveField {
  readonly columns: number
  readonly rows: number
  readonly height: Float32Array
  disturb: (px: number, py: number, amplitude?: number) => void
  skimmer: (px: number, py: number, vx: number, vy: number) => void
  advance: (dtSec: number) => void
  active: () => boolean
  clear: () => void
}

/**
 * Create a 2D shallow-wave simulation grid using `WAVE_STEP = 1/600`.
 * @param columns - Number of horizontal grid cells.
 * @param rows - Number of vertical grid cells.
 * @returns Stateful wavefield simulation handle.
 */
export function createWaveField(columns: number, rows: number): WaveField {
  const cols = Math.max(1, columns)
  const rws = Math.max(1, rows)
  const size = cols * rws
  const height = new Float32Array(size)
  const velocity = new Float32Array(size)
  let moving = false
  let behind = 0

  const disturb = (px: number, py: number, amplitude: number = RIPPLE_CONFIG.sourceAmplitude): void => {
    const cx = Math.floor(px / RIPPLE_CONFIG.cellWidth)
    const cy = Math.floor(py / RIPPLE_CONFIG.cellHeight)
    const radCells = Math.max(2, Math.round(RIPPLE_CONFIG.sourceRadius / RIPPLE_CONFIG.cellWidth))
    for (let dy = -radCells; dy <= radCells; dy += 1) {
      const r = cy + dy
      if (r < 1 || r >= rws - 1) continue
      for (let dx = -radCells; dx <= radCells; dx += 1) {
        const c = cx + dx
        if (c < 1 || c >= cols - 1) continue
        const dist = Math.hypot(dx * RIPPLE_CONFIG.cellWidth, dy * RIPPLE_CONFIG.cellHeight)
        if (dist > RIPPLE_CONFIG.sourceRadius) continue
        const falloff = Math.cos((dist / RIPPLE_CONFIG.sourceRadius) * (Math.PI / 2))
        const idx = r * cols + c
        height[idx] = Math.max(-1.6, Math.min(1.6, atF32(height, idx) + amplitude * falloff))
      }
    }
    moving = true
  }

  const skimmer = (px: number, py: number, vx: number, vy: number): void => {
    const speed = Math.hypot(vx, vy)
    if (speed < 0.5) return
    disturb(px, py, Math.min(0.85, 0.24 + speed * 0.015))
  }

  const advance = (dtSec: number): void => {
    if (!moving) return
    const clampedDt = Math.min(MAX_WAVE_ADVANCE, Math.max(0, dtSec))
    behind += clampedDt
    const steps = Math.min(24, Math.floor(behind / WAVE_STEP))
    if (steps <= 0) return
    behind -= steps * WAVE_STEP

    const c2 = 140
    const damp = Math.exp(-RIPPLE_CONFIG.damping * WAVE_STEP * 3.2)
    let peak = 0

    for (let s = 0; s < steps; s += 1) {
      for (let r = 1; r < rws - 1; r += 1) {
        const rowOff = r * cols
        for (let c = 1; c < cols - 1; c += 1) {
          const i = rowOff + c
          const hC = atF32(height, i)
          const lap = (atF32(height, i - 1) + atF32(height, i + 1) + atF32(height, i - cols) + atF32(height, i + cols)) - 4 * hC
          velocity[i] = (atF32(velocity, i) + c2 * lap * WAVE_STEP) * damp
        }
      }
      for (let r = 1; r < rws - 1; r += 1) {
        const rowOff = r * cols
        for (let c = 1; c < cols - 1; c += 1) {
          const i = rowOff + c
          const nh = atF32(height, i) + atF32(velocity, i) * WAVE_STEP * 18
          height[i] = nh
          const ah = Math.abs(nh)
          if (ah > peak) peak = ah
        }
      }
    }

    if (peak < REST_WAVE_HEIGHT) {
      moving = false
      height.fill(0)
      velocity.fill(0)
    }
  }

  const clear = (): void => {
    moving = false
    behind = 0
    height.fill(0)
    velocity.fill(0)
  }

  return {
    columns: cols,
    rows: rws,
    height,
    disturb,
    skimmer,
    advance,
    active: () => moving,
    clear,
  }
}

/** Calm exclusion rectangle in container-local CSS coordinates. */
export interface CalmRect {
  left: number
  top: number
  right: number
  bottom: number
}

/** Palette options passed into glyph matrix rendering. */
export interface MatrixDrawOptions {
  dark: boolean
  spectrumCode: SpectrumCode
  ambientIntensity: number
  still: boolean
}

/** ASCII Matrix glyph field renderer (2D Canvas with calm-zone masking). */
export interface GlyphMatrixRenderer {
  readonly mode: '2d' | 'none'
  resize: (width: number, height: number, dpr: number) => void
  setCalmZones: (zones: readonly CalmRect[]) => void
  draw: (waves: WaveField, timeSec: number, opts: MatrixDrawOptions) => void
  reclaim: () => void
  dispose: () => void
}

/**
 * Mount a 2D ASCII glyph matrix renderer onto `canvas`.
 * @param canvas - Target HTML canvas element.
 * @returns Glyph matrix renderer controller.
 */
export function createGlyphMatrixRenderer(canvas: HTMLCanvasElement): GlyphMatrixRenderer {
  const ctx2d = canvas.getContext('2d')
  if (ctx2d === null) {
    return {
      mode: 'none',
      resize: () => {},
      setCalmZones: () => {},
      draw: () => {},
      reclaim: () => {},
      dispose: () => {},
    }
  }

  let cssW = 0
  let cssH = 0
  let curDpr = 1
  let calmZones: readonly CalmRect[] = []
  const lobes: [NebulaLobe, NebulaLobe, NebulaLobe] = [
    { x: 0, y: 0, radius: 1, strength: 0, hue: 0 },
    { x: 0, y: 0, radius: 1, strength: 0, hue: 0 },
    { x: 0, y: 0, radius: 1, strength: 0, hue: 0 },
  ]

  const isCalm = (cx: number, cy: number): boolean => {
    for (const z of calmZones) {
      if (cx >= z.left && cx <= z.right && cy >= z.top && cy <= z.bottom) {
        return true
      }
    }
    return false
  }

  return {
    mode: '2d',
    resize: (width, height, dpr) => {
      cssW = Math.max(0, width)
      cssH = Math.max(0, height)
      curDpr = Math.max(1, dpr)
      canvas.width = Math.max(1, Math.round(cssW * curDpr))
      canvas.height = Math.max(1, Math.round(cssH * curDpr))
    },
    setCalmZones: (zones) => {
      calmZones = zones
    },
    draw: (waves, timeSec, opts) => {
      /* v8 ignore next -- defensive guard when draw invoked after reclaim or zero sizing */
      if (cssW <= 0 || cssH <= 0 || canvas.width === 0 || canvas.height === 0) return
      ctx2d.setTransform(curDpr, 0, 0, curDpr, 0, 0)
      ctx2d.clearRect(0, 0, cssW, cssH)
      ctx2d.font = `${RIPPLE_CONFIG.fontSize}px ui-monospace, Consolas, monospace`
      ctx2d.textBaseline = 'top'

      computeNebulaLobes(timeSec, cssW, cssH, opts.still, lobes)
      const tick = Math.floor(timeSec * 2)
      const amb = Math.max(0, Math.min(1, opts.ambientIntensity))
      const baseAlpha = opts.dark ? RIPPLE_CONFIG.idleAlphaDark : RIPPLE_CONFIG.idleAlphaLight

      for (let r = 0; r < waves.rows; r += 1) {
        const py = r * RIPPLE_CONFIG.cellHeight
        if (py > cssH) break
        for (let c = 0; c < waves.columns; c += 1) {
          const px = c * RIPPLE_CONFIG.cellWidth
          if (px > cssW) break
          const calmMul = isCalm(px + 3, py + 7) ? 0.35 : 1
          const hVal = Math.abs(atF32(waves.height, r * waves.columns + c))

          let nebBoost = 0
          let nebHue = 0.55
          for (const lobe of lobes) {
            const d = Math.hypot(px - lobe.x, py - lobe.y)
            if (d < lobe.radius) {
              const contrib = (1 - d / lobe.radius) * lobe.strength * amb * 0.25
              if (contrib > nebBoost) {
                nebBoost = contrib
                nebHue = lobe.hue
              }
            }
          }

          const alpha = Math.min(0.88, (baseAlpha + hVal * RIPPLE_CONFIG.waveAlpha + nebBoost) * calmMul)
          /* v8 ignore next -- defensive low-alpha cull for custom low-alpha configs */
          if (alpha <= 0.015) continue
          const [cr, cg, cb] = spectrumRgb(nebHue + hVal * 0.35, opts.dark, opts.spectrumCode)
          ctx2d.fillStyle = `rgba(${cr},${cg},${cb},${alpha.toFixed(3)})`
          ctx2d.fillText(glyphAt(c, r, tick), px, py)
        }
      }
    },
    reclaim: () => {
      canvas.width = 0
      canvas.height = 0
    },
    dispose: () => {
      canvas.width = 0
      canvas.height = 0
    },
  }
}

/** WebGL2 `#version 300 es` full-screen triangle vertex shader for the Horizon Glow pass. */
export const GLOW_VERT_SHADER = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`

/** WebGL2 `#version 300 es` fragment shader driving Horizon Glow palettes and semantic afterglows. */
export const HORIZON_FRAGMENT_SHADER = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uDark;
uniform float uReach;
uniform float uIntensity;
uniform float uPrism;
uniform float uSurge;
uniform float uSpectrum;
uniform float uSemantic;
out vec4 outColor;

vec3 paletteColor(float spec, float dark, float ph) {
  float w = 0.5 + 0.5 * sin(ph * 6.2831853);
  if (spec > 4.5) {
    return dark > 0.5 ? mix(vec3(0.62,0.66,0.73), vec3(0.85,0.88,0.93), w)
                      : mix(vec3(0.27,0.32,0.40), vec3(0.42,0.48,0.57), w);
  }
  if (spec > 3.5) return mix(vec3(0.82,0.54,0.20), vec3(0.95,0.72,0.29), w);
  if (spec > 2.5) return mix(vec3(0.44,0.36,0.82), vec3(0.65,0.54,0.97), w);
  if (spec > 0.5 && spec < 1.5) return mix(vec3(0.58,0.29,0.20), vec3(0.85,0.47,0.34), w);
  return mix(vec3(0.19,0.52,1.00), vec3(0.36,0.78,0.99), w);
}

void main() {
  vec2 uv = gl_FragCoord.xy / max(uRes, vec2(1.0));
  float y = uv.y / max(uReach, 0.05);
  float wave = 0.5 + 0.3 * sin(uv.x * 5.2 - uTime * 0.68) + 0.2 * sin(uv.x * 8.6 + uTime * 0.46);
  float glow = exp(-y * y * 4.0) * (0.76 + 0.42 * wave);
  vec3 col = paletteColor(uSpectrum, uDark, uv.x + uTime * 0.12);
  if (uSemantic > 0.5 && uSemantic < 1.5) col = mix(col, vec3(0.95, 0.72, 0.29), 0.75);
  else if (uSemantic >= 1.5 && uSemantic < 2.5) col = mix(col, vec3(0.85, 0.35, 0.36), 0.75);
  else if (uSemantic >= 2.5) col = mix(col, vec3(0.31, 0.75, 0.58), 0.75);
  float alpha = clamp(glow * uIntensity * (0.45 + 0.2 * uPrism + 0.15 * abs(uSurge)), 0.0, 0.85);
  outColor = vec4(col * alpha, alpha);
}`

/** Uniform inputs for drawing one Horizon Glow frame. */
export interface HorizonDrawParams {
  timeSec: number
  dark: boolean
  reach: number
  strength: number
  prism: number
  surge: number
  spectrumCode: SpectrumCode
  semanticCode: 0 | 1 | 2 | 3
}

/** WebGL2 / 2D Canvas horizon glow renderer interface. */
export interface HorizonGlowRenderer {
  readonly mode: 'webgl2' | '2d' | 'none'
  resize: (width: number, height: number, dpr: number) => void
  draw: (params: HorizonDrawParams) => void
  reclaim: () => void
  dispose: () => void
}

function tryCompileHorizonProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const vs = gl.createShader(gl.VERTEX_SHADER)
  const fs = gl.createShader(gl.FRAGMENT_SHADER)
  const prog = gl.createProgram() as WebGLProgram | null
  if (vs === null || fs === null || prog === null) {
    if (vs !== null) gl.deleteShader(vs)
    if (fs !== null) gl.deleteShader(fs)
    if (prog !== null) gl.deleteProgram(prog)
    return null
  }
  gl.shaderSource(vs, GLOW_VERT_SHADER)
  gl.compileShader(vs)
  gl.shaderSource(fs, HORIZON_FRAGMENT_SHADER)
  gl.compileShader(fs)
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

interface HorizonUniforms {
  uRes: WebGLUniformLocation | null
  uTime: WebGLUniformLocation | null
  uDark: WebGLUniformLocation | null
  uReach: WebGLUniformLocation | null
  uIntensity: WebGLUniformLocation | null
  uPrism: WebGLUniformLocation | null
  uSurge: WebGLUniformLocation | null
  uSpectrum: WebGLUniformLocation | null
  uSemantic: WebGLUniformLocation | null
}

function readHorizonUniforms(gl: WebGL2RenderingContext, program: WebGLProgram): HorizonUniforms {
  return {
    uRes: gl.getUniformLocation(program, 'uRes'),
    uTime: gl.getUniformLocation(program, 'uTime'),
    uDark: gl.getUniformLocation(program, 'uDark'),
    uReach: gl.getUniformLocation(program, 'uReach'),
    uIntensity: gl.getUniformLocation(program, 'uIntensity'),
    uPrism: gl.getUniformLocation(program, 'uPrism'),
    uSurge: gl.getUniformLocation(program, 'uSurge'),
    uSpectrum: gl.getUniformLocation(program, 'uSpectrum'),
    uSemantic: gl.getUniformLocation(program, 'uSemantic'),
  }
}

function paintHorizon2D(
  ctx2d: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  curDpr: number,
  p: HorizonDrawParams,
): void {
  ctx2d.setTransform(curDpr, 0, 0, curDpr, 0, 0)
  ctx2d.clearRect(0, 0, cssW, cssH)

  const [r, g, b] = p.semanticCode === 1
    ? [242, 184, 75]
    : p.semanticCode === 2
      ? [229, 83, 75]
      : p.semanticCode === 3
        ? [80, 163, 123]
        : spectrumRgb(0.35, p.dark, p.spectrumCode)

  const grad = ctx2d.createLinearGradient(0, cssH, 0, Math.max(0, cssH * (1 - Math.min(1, p.reach))))
  const alpha = Math.max(0, Math.min(0.85, p.strength * (0.65 + p.prism * 0.25)))
  grad.addColorStop(0, `rgba(${r},${g},${b},${alpha.toFixed(3)})`)
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`)
  ctx2d.fillStyle = grad
  ctx2d.fillRect(0, 0, cssW, cssH)
}

/**
 * Mount a WebGL2 `HORIZON_FRAGMENT_SHADER` renderer with automatic 2D fallback.
 * @param canvas - Target HTML canvas element.
 * @returns Horizon glow renderer handle.
 */
export function createHorizonGlowRenderer(canvas: HTMLCanvasElement): HorizonGlowRenderer {
  let gl: WebGL2RenderingContext | null = null
  let activeProgram: WebGLProgram | null = null
  try {
    gl = canvas.getContext('webgl2')
  } catch {
    gl = null
  }

  const hadWebglContext = gl !== null
  if (gl !== null) {
    activeProgram = tryCompileHorizonProgram(gl)
    if (activeProgram === null) {
      gl = null
    }
  }

  let cssW = 0
  let cssH = 0
  let curDpr = 1
  let fallbackCanvas: HTMLCanvasElement | null = null
  let fallbackCtx: CanvasRenderingContext2D | null = null

  const ensureSiblingFallback = (): { canvas: HTMLCanvasElement; ctx2d: CanvasRenderingContext2D | null } | null => {
    if (fallbackCanvas === null && canvas.parentElement !== null) {
      const fb = canvas.ownerDocument.createElement('canvas')
      fb.className = canvas.className
      fb.setAttribute('aria-hidden', 'true')
      canvas.parentElement.insertBefore(fb, canvas.nextSibling)
      fallbackCanvas = fb
      fallbackCtx = fb.getContext('2d')
    }
    canvas.style.display = 'none'
    if (fallbackCanvas !== null && cssW > 0 && cssH > 0) {
      fallbackCanvas.width = Math.max(1, Math.round(cssW * curDpr))
      fallbackCanvas.height = Math.max(1, Math.round(cssH * curDpr))
    }
    return fallbackCanvas !== null ? { canvas: fallbackCanvas, ctx2d: fallbackCtx } : null
  }

  const removeSiblingFallback = (): void => {
    if (fallbackCanvas !== null) {
      fallbackCanvas.width = 0
      fallbackCanvas.height = 0
      fallbackCanvas.remove()
      fallbackCanvas = null
      fallbackCtx = null
    }
    canvas.style.display = ''
  }

  if (gl !== null && activeProgram !== null) {
    const glCtx = gl
    let uniforms = readHorizonUniforms(glCtx, activeProgram)
    let contextLost = false
    let lastParams: HorizonDrawParams | null = null

    const drawGl = (p: HorizonDrawParams): void => {
      if (activeProgram === null || canvas.width === 0 || canvas.height === 0) return
      glCtx.viewport(0, 0, canvas.width, canvas.height)
      glCtx.useProgram(activeProgram)
      /* v8 ignore start -- optional GL uniform location guards */
      if (uniforms.uRes !== null) glCtx.uniform2f(uniforms.uRes, canvas.width, canvas.height)
      if (uniforms.uTime !== null) glCtx.uniform1f(uniforms.uTime, p.timeSec)
      if (uniforms.uDark !== null) glCtx.uniform1f(uniforms.uDark, p.dark ? 1 : 0)
      if (uniforms.uReach !== null) glCtx.uniform1f(uniforms.uReach, p.reach)
      if (uniforms.uIntensity !== null) glCtx.uniform1f(uniforms.uIntensity, p.strength)
      if (uniforms.uPrism !== null) glCtx.uniform1f(uniforms.uPrism, p.prism)
      if (uniforms.uSurge !== null) glCtx.uniform1f(uniforms.uSurge, p.surge)
      if (uniforms.uSpectrum !== null) glCtx.uniform1f(uniforms.uSpectrum, p.spectrumCode)
      if (uniforms.uSemantic !== null) glCtx.uniform1f(uniforms.uSemantic, p.semanticCode)
      /* v8 ignore stop */
      glCtx.drawArrays(glCtx.TRIANGLES, 0, 3)
    }

    const onContextLost = (e: Event): void => {
      e.preventDefault()
      contextLost = true
      activeProgram = null
      ensureSiblingFallback()
      if (lastParams !== null && fallbackCtx !== null && cssW > 0 && cssH > 0) {
        paintHorizon2D(fallbackCtx, cssW, cssH, curDpr, lastParams)
      }
    }

    const onContextRestored = (): void => {
      removeSiblingFallback()
      const restored = tryCompileHorizonProgram(glCtx)
      if (restored === null) {
        contextLost = true
        ensureSiblingFallback()
        return
      }
      activeProgram = restored
      uniforms = readHorizonUniforms(glCtx, restored)
      contextLost = false
      if (cssW > 0 && cssH > 0) {
        canvas.width = Math.max(1, Math.round(cssW * curDpr))
        canvas.height = Math.max(1, Math.round(cssH * curDpr))
      }
      if (lastParams !== null) {
        drawGl(lastParams)
      }
    }

    canvas.addEventListener('webglcontextlost', onContextLost)
    canvas.addEventListener('webglcontextrestored', onContextRestored)

    return {
      mode: 'webgl2',
      resize: (w, h, dpr) => {
        cssW = Math.max(0, w)
        cssH = Math.max(0, h)
        curDpr = Math.max(1, dpr)
        if (contextLost) {
          if (fallbackCanvas !== null) {
            fallbackCanvas.width = Math.max(1, Math.round(cssW * curDpr))
            fallbackCanvas.height = Math.max(1, Math.round(cssH * curDpr))
          }
          return
        }
        canvas.width = Math.max(1, Math.round(cssW * curDpr))
        canvas.height = Math.max(1, Math.round(cssH * curDpr))
      },
      draw: (p) => {
        lastParams = p
        if (contextLost) {
          if (
            fallbackCanvas !== null
            && fallbackCtx !== null
            && cssW > 0
            && cssH > 0
            && fallbackCanvas.width > 0
            && fallbackCanvas.height > 0
          ) {
            paintHorizon2D(fallbackCtx, cssW, cssH, curDpr, p)
          }
          return
        }
        drawGl(p)
      },
      reclaim: () => {
        canvas.width = 0
        canvas.height = 0
        if (fallbackCanvas !== null) {
          fallbackCanvas.width = 0
          fallbackCanvas.height = 0
        }
      },
      dispose: () => {
        canvas.removeEventListener('webglcontextlost', onContextLost)
        canvas.removeEventListener('webglcontextrestored', onContextRestored)
        removeSiblingFallback()
        if (!contextLost && activeProgram !== null) {
          glCtx.deleteProgram(activeProgram)
        }
        activeProgram = null
        canvas.width = 0
        canvas.height = 0
      },
    }
  }

  let ctx2d = canvas.getContext('2d')
  let targetCanvas: HTMLCanvasElement = canvas
  if (ctx2d === null && hadWebglContext) {
    const fb = ensureSiblingFallback()
    if (fb !== null && fb.ctx2d !== null) {
      targetCanvas = fb.canvas
      ctx2d = fb.ctx2d
    } else {
      removeSiblingFallback()
    }
  }
  if (ctx2d === null) {
    return {
      mode: 'none',
      resize: () => {},
      draw: () => {},
      reclaim: () => {},
      dispose: () => {},
    }
  }

  const resolvedCtx2d = ctx2d

  return {
    mode: '2d',
    resize: (w, h, dpr) => {
      cssW = Math.max(0, w)
      cssH = Math.max(0, h)
      curDpr = Math.max(1, dpr)
      targetCanvas.width = Math.max(1, Math.round(cssW * curDpr))
      targetCanvas.height = Math.max(1, Math.round(cssH * curDpr))
    },
    draw: (p) => {
      /* v8 ignore next -- defensive guard when draw invoked after reclaim or zero sizing */
      if (cssW <= 0 || cssH <= 0 || targetCanvas.width === 0 || targetCanvas.height === 0) return
      paintHorizon2D(resolvedCtx2d, cssW, cssH, curDpr, p)
    },
    reclaim: () => {
      canvas.width = 0
      canvas.height = 0
      if (fallbackCanvas !== null) {
        fallbackCanvas.width = 0
        fallbackCanvas.height = 0
      }
    },
    dispose: () => {
      removeSiblingFallback()
      canvas.width = 0
      canvas.height = 0
    },
  }
}
