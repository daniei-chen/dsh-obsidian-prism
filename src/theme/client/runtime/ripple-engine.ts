/**
 * Pure wavefield physics, 3-lobe nebula solver, ASCII Matrix glyph renderer
 * (`10px` / `7x15` cells, `WAVE_STEP = 1/600`), and Horizon Glow WebGL2 + 2D
 * Canvas fallback renderer ported from `obsidian-prism` `ripple-core.js`.
 * Horizon rasterization follows 98eea61664169d719918ceed71491f00a58cdece,
 * copyright (C) 2026 RMvdesi, GPL-3.0-only; frame-buffer lifetime is adapted.
 * Home pointer optics follow bf64fdc9ced2e485b60816e334601a565e1e144b.
 */

import { HORIZON_FRAGMENT_SHADER, computeHorizonUniforms, type HorizonSpectrumCode, type HorizonUniformValues } from './horizon-shader.ts'

/** Upstream glyph dimensions and wave/nebula constants shared by the ripple controllers. */
export const RIPPLE_CONFIG = {
  fontSize: 10,
  cellWidth: 7,
  cellHeight: 15,
  digitRatio: 0.3,
  /** Fractal-noise cell size of the cloud mask that shapes where idle glyphs appear. */
  cloudScale: 100,
  /** Cloud coverage in `[0, 1]`; `1` keeps the mask threshold at `0.5`. */
  cloudCoverage: 1,
  /** Softness of the cloud mask edge as a fraction of one noise cell. */
  cloudSoftness: 0.1,
  /** Horizontal cloud drift in px per second. */
  cloudDrift: 8,
  /** Breathing period in seconds; each cell's phase comes from fractal noise. */
  breathPeriod: 10.5,
  /** Peak-to-trough breathing depth as a fraction of the cell alpha. */
  breathDepth: 0.24,
  /** Spatial scale of the per-cell breathing phase in px. */
  breathScale: 280,
  /** Alpha multiplier inside a calm zone. */
  calmAlpha: 0.45,
  idleAlphaLight: 0.172,
  idleAlphaDark: 0.13,
  waveAlpha: 0.85,
  sourceRadius: 36,
  sourceAmplitude: 1.4,
  pointerRadius: 230,
  pointerTint: 0.48,
  pointerLift: 0.78,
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

/** Map the cloud coverage setting onto the noise threshold upstream uses. */
const COVERAGE_TO_THRESHOLD = 0.39

/**
 * Smoothstep over `[0, 1]`; values outside clamp instead of extrapolating.
 * @param value - Raw interpolation weight.
 * @returns Eased weight in `[0, 1]`.
 */
function smoothStep01(value: number): number {
  const clamped = Math.max(0, Math.min(1, value))
  return clamped * clamped * (3 - 2 * clamped)
}

/**
 * Bilinear value noise over the integer lattice.
 * @param x - Sample position on the first axis.
 * @param y - Sample position on the second axis.
 * @returns Noise value in `[0, 1)`.
 */
function valueNoise(x: number, y: number): number {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const h00 = hash2d(x0, y0)
  const h10 = hash2d(x0 + 1, y0)
  const h01 = hash2d(x0, y0 + 1)
  const h11 = hash2d(x0 + 1, y0 + 1)
  const top = h00 + (h10 - h00) * sx
  const bottom = h01 + (h11 - h01) * sx
  return top + (bottom - top) * sy
}

/**
 * Three-octave fractal noise; the 4:2:1 weighting matches upstream `fractalNoise`.
 * @param x - Sample position on the first axis.
 * @param y - Sample position on the second axis.
 * @returns Noise value in `[0, 1)`.
 */
function fractalNoise(x: number, y: number): number {
  return (
    valueNoise(x, y) * 4
    + valueNoise(x * 2.1 + 7, y * 2.1 + 3) * 2
    + valueNoise(x * 4.3 + 13, y * 4.3 + 11)
  ) / 7
}

/**
 * Cloud mask deciding how strongly a cell at `(x, y)` shows an idle glyph.
 * Upstream multiplies every idle alpha by this value, so the idle field reads as
 * drifting cloud rather than a uniform wall of characters.
 * @param x - Cell center in css px.
 * @param y - Cell center in css px.
 * @returns Multiplier in `[0.22, 1]`.
 */
export function cloudClearAt(x: number, y: number): number {
  const noise = fractalNoise(x / RIPPLE_CONFIG.cloudScale, y / RIPPLE_CONFIG.cloudScale)
  const threshold = 0.5 + (RIPPLE_CONFIG.cloudCoverage - 0.5) * COVERAGE_TO_THRESHOLD
  const cloud = smoothStep01((noise - threshold + RIPPLE_CONFIG.cloudSoftness) / (2 * RIPPLE_CONFIG.cloudSoftness))
  return 0.22 + 0.78 * cloud
}

/**
 * Per-cell breathing multiplier with the cell phase taken from fractal noise.
 * @param x - Cell center in css px.
 * @param y - Cell center in css px.
 * @param seconds - Elapsed draw time in seconds.
 * @param still - Whether reduced motion froze the field.
 * @returns Multiplier in `[1 - breathDepth, 1]`.
 */
export function breathAt(x: number, y: number, seconds: number, still: boolean): number {
  const phase = fractalNoise(x / RIPPLE_CONFIG.breathScale + 53, y / RIPPLE_CONFIG.breathScale + 71) * TAU * 1.7
  const omega = still ? 0 : (TAU / RIPPLE_CONFIG.breathPeriod) * seconds
  return 1 - (RIPPLE_CONFIG.breathDepth * 0.5) * (1 + Math.sin(omega) * Math.cos(phase) + Math.cos(omega) * Math.sin(phase))
}

function atF32(arr: Float32Array, index: number): number {
  /* v8 ignore next -- index bounded by wave field dimensions */
  return arr[index] ?? 0
}

/** Keep the current bitmap when a geometry reconciliation leaves its dimensions unchanged. */
function resizeCanvasBacking(canvas: HTMLCanvasElement, pixelWidth: number, pixelHeight: number): void {
  const width = Math.max(1, Math.round(pixelWidth))
  const height = Math.max(1, Math.round(pixelHeight))
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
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
  pointer?: { readonly x: number; readonly y: number; readonly strength: number; readonly phase: number } | undefined
}

/** ASCII Matrix glyph field renderer (2D Canvas with calm-zone masking). */
export interface GlyphMatrixRenderer {
  readonly mode: '2d' | 'none'
  resize: (width: number, height: number, dpr: number) => void
  setCalmZones: (zones: readonly CalmRect[]) => void
  draw: (waves: WaveField, timeSec: number, opts: MatrixDrawOptions) => void
  snapshot: () => string | null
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
      snapshot: () => null,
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

  /** Per-cell cloud mask; rebuilt only when the drift phase or the grid moves. */
  let cloudMask: Float32Array | undefined
  /** Per-cell breathing phase; rebuilt only when the grid dimensions change. */
  let breathPhase: Float32Array | undefined
  let maskColumns = 0
  let maskRows = 0
  let maskDrift = Number.NaN

  const ensureMasks = (columns: number, rows: number, driftPx: number): void => {
    const count = columns * rows
    if (maskColumns !== columns || maskRows !== rows || cloudMask === undefined || breathPhase === undefined) {
      maskColumns = columns
      maskRows = rows
      cloudMask = new Float32Array(count)
      breathPhase = new Float32Array(count)
      for (let r = 0; r < rows; r += 1) {
        const cy = r * RIPPLE_CONFIG.cellHeight + RIPPLE_CONFIG.cellHeight / 2
        for (let c = 0; c < columns; c += 1) {
          const cx = c * RIPPLE_CONFIG.cellWidth + RIPPLE_CONFIG.cellWidth / 2
          breathPhase[r * columns + c] = fractalNoise(cx / RIPPLE_CONFIG.breathScale + 53, cy / RIPPLE_CONFIG.breathScale + 71) * TAU * 1.7
        }
      }
      maskDrift = Number.NaN
    }
    if (!(Math.abs(maskDrift - driftPx) < 0.5)) {
      maskDrift = driftPx
      for (let r = 0; r < rows; r += 1) {
        const cy = r * RIPPLE_CONFIG.cellHeight + RIPPLE_CONFIG.cellHeight / 2
        for (let c = 0; c < columns; c += 1) {
          cloudMask[r * columns + c] = cloudClearAt(c * RIPPLE_CONFIG.cellWidth + RIPPLE_CONFIG.cellWidth / 2 + driftPx, cy)
        }
      }
    }
  }

  return {
    mode: '2d',
    resize: (width, height, dpr) => {
      cssW = Math.max(0, width)
      cssH = Math.max(0, height)
      curDpr = Math.max(1, dpr)
      resizeCanvasBacking(canvas, cssW * curDpr, cssH * curDpr)
      maskColumns = 0
      maskRows = 0
      cloudMask = undefined
      breathPhase = undefined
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
      ensureMasks(waves.columns, waves.rows, timeSec * RIPPLE_CONFIG.cloudDrift)
      const breathHalf = RIPPLE_CONFIG.breathDepth * 0.5
      const omega = opts.still ? 0 : (TAU / RIPPLE_CONFIG.breathPeriod) * timeSec
      const sinOmega = Math.sin(omega)
      const cosOmega = Math.cos(omega)
      const tick = Math.floor(timeSec * 2)
      const amb = Math.max(0, Math.min(1, opts.ambientIntensity))
      const baseAlpha = opts.dark ? RIPPLE_CONFIG.idleAlphaDark : RIPPLE_CONFIG.idleAlphaLight
      const pointer = opts.pointer
      const pointerStrength = (pointer?.strength ?? 0) * amb * amb
      const pointerRadius = RIPPLE_CONFIG.pointerRadius
      const pointerTint = RIPPLE_CONFIG.pointerTint * (opts.spectrumCode === 5 ? 0.55 : 1)
      const pointerLift = RIPPLE_CONFIG.pointerLift + (opts.dark ? 0 : 0.72)

      for (let r = 0; r < waves.rows; r += 1) {
        const py = r * RIPPLE_CONFIG.cellHeight
        if (py > cssH) break
        const pointerDy = pointer === undefined ? 0 : py + RIPPLE_CONFIG.cellHeight / 2 - pointer.y
        const pointerDySquared = pointerDy * pointerDy
        const pointerInRow = pointerStrength > 0.001 && Math.abs(pointerDy) < pointerRadius ? pointer : undefined
        for (let c = 0; c < waves.columns; c += 1) {
          const px = c * RIPPLE_CONFIG.cellWidth
          if (px > cssW) break
          const calmMul = isCalm(px + 3, py + 7) ? RIPPLE_CONFIG.calmAlpha : 1
          const cellIndex = r * waves.columns + c
          const cloudMul = cloudMask?.[cellIndex] ?? 1
          const cellPhase = breathPhase?.[cellIndex] ?? 0
          const breathMul = 1 - breathHalf * (1 + sinOmega * Math.cos(cellPhase) + cosOmega * Math.sin(cellPhase))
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

          let [red, green, blue] = spectrumRgb(nebHue + hVal * 0.35, opts.dark, opts.spectrumCode)
          let lift = 1
          if (pointerInRow !== undefined) {
            const dx = px + RIPPLE_CONFIG.cellWidth / 2 - pointerInRow.x
            const distanceSquared = dx * dx + pointerDySquared
            if (distanceSquared < pointerRadius * pointerRadius) {
              const radiusFraction = Math.sqrt(distanceSquared) / pointerRadius
              const t = 1 - radiusFraction
              const falloff = t * t * (3 - 2 * t)
              const lit = falloff * (0.35 + 0.65 * falloff) * pointerStrength
              const angle = Math.atan2(pointerDy, dx + 1e-5) / TAU + 0.5
              const tint = spectrumRgb(angle - radiusFraction * 0.45 + pointerInRow.phase, opts.dark, opts.spectrumCode)
              const mix = lit * pointerTint * (opts.dark ? 1 : 1.36)
              red = Math.round(red + (tint[0] - red) * mix)
              green = Math.round(green + (tint[1] - green) * mix)
              blue = Math.round(blue + (tint[2] - blue) * mix)
              lift += pointerLift * lit
            }
          }
          /*
           * Nebula light tints the glyph and lifts its local contrast; it must not add
           * idle opacity. Upstream keeps alpha on the cloud/breath product and moves
           * colour separately, which is why its idle field stays pale.
           */
          const alpha = Math.min(0.88, (baseAlpha + hVal * RIPPLE_CONFIG.waveAlpha) * cloudMul * breathMul * calmMul * lift)
          /* v8 ignore next -- defensive low-alpha cull for custom low-alpha configs */
          if (alpha <= 0.015) continue
          ctx2d.fillStyle = `rgba(${red},${green},${blue},${alpha.toFixed(3)})`
          ctx2d.fillText(glyphAt(c, r, tick), px, py)
        }
      }
    },
    snapshot: () => serializeCanvasSnapshot(canvas),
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

/** Uniform inputs for drawing one Horizon Glow frame. */
export interface HorizonDrawParams {
  timeSec: number
  dark: boolean
  reach: number
  strength: number
  prism: number
  surge: number
  spectrumCode: HorizonSpectrumCode
  /** Static frame uses the same upstream spectral brightness without animation. */
  still?: boolean
  /** Relative movement speed used for the upstream wave geometry. */
  speed?: number
  semanticCode: 0 | 1 | 2 | 3
}

/** WebGL2 / 2D Canvas horizon glow renderer interface. */
export interface HorizonGlowRenderer {
  readonly mode: 'webgl2' | '2d' | 'none'
  resize: (width: number, height: number, dpr: number) => void
  draw: (params: HorizonDrawParams) => void
  /** Render and serialize the active canvas before reclaim; null without drawable backing. */
  snapshot: (params: HorizonDrawParams) => string | null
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

interface HorizonUniforms extends Record<keyof HorizonUniformValues, WebGLUniformLocation | null> {
  uDpr: WebGLUniformLocation | null
  uPresence: WebGLUniformLocation | null
  uSpeed: WebGLUniformLocation | null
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
  const paletteUniforms = Object.fromEntries(
    Object.keys(computeHorizonUniforms(true, 1, 0, 0, 1, 0, 0)).map(key => [key, gl.getUniformLocation(program, key)]),
  ) as Record<keyof HorizonUniformValues, WebGLUniformLocation | null>
  return {
    ...paletteUniforms,
    uDpr: gl.getUniformLocation(program, 'uDpr'),
    uPresence: gl.getUniformLocation(program, 'uPresence'),
    uSpeed: gl.getUniformLocation(program, 'uSpeed'),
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

const HORIZON_PRISM_STOPS = [[66, 133, 244], [155, 114, 203], [234, 67, 53], [251, 188, 4], [92, 198, 252]] as const
const HORIZON_NEON_STOPS = [[86, 196, 248], [142, 108, 235], [220, 92, 224], [67, 130, 246]] as const
const HORIZON_DAYLIGHT_STOPS = [[37, 99, 235], [124, 58, 237], [234, 67, 53], [217, 119, 6], [2, 132, 199]] as const
const HORIZON_PRISM_INDICES = [0, 1, 2, 3, 2, 1, 4] as const
// Each channel is the upstream base value and sinusoidal amplitude, in RGB order.
const HORIZON_DARK_TONES = [
  [168, 64, 86, 72, 58, 35], [49, 43, 134, 64, 255, -3], [112, 69, 92, 51, 209, 36],
  [209, 33, 139, 45, 51, 24], [158, 58, 168, 56, 185, 52],
] as const
const HORIZON_LIGHT_TONES = [
  [194, -28, 89, 16, 52, -22], [37, -35, 99, 33, 235, -36], [124, -45, 58, 12, 237, -8],
  [217, -37, 119, -36, 6, 3], [68, 38, 81, 40, 102, 43],
] as const
const HORIZON_DARK_SEMANTICS = [[242, 8, 184, 28, 75, 47], [217, -41, 88, -28, 93, -25], [80, 12, 190, 8, 147, 105]] as const
const HORIZON_LIGHT_SEMANTICS = [[217, -37, 119, -36, 6, 3], [220, -62, 38, -10, 38, -8], [5, -3, 150, -18, 105, 94]] as const

function smoothHorizon(value: number): number {
  const clamped = Math.max(0, Math.min(1, value))
  return clamped * clamped * (3 - 2 * clamped)
}

function horizonNoise(x: number, y: number): number {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const sx = smoothHorizon(x - x0)
  const sy = smoothHorizon(y - y0)
  const top = hash2d(x0, y0) + (hash2d(x0 + 1, y0) - hash2d(x0, y0)) * sx
  const bottom = hash2d(x0, y0 + 1) + (hash2d(x0 + 1, y0 + 1) - hash2d(x0, y0 + 1)) * sx
  return top + (bottom - top) * sy
}

function sampleHorizonTone2D(p: HorizonDrawParams, dark: boolean, phase: number, out: [number, number, number]): void {
  const tones = p.semanticCode > 0
    ? (dark ? HORIZON_DARK_SEMANTICS : HORIZON_LIGHT_SEMANTICS)[p.semanticCode - 1]
    : (dark ? HORIZON_DARK_TONES : HORIZON_LIGHT_TONES)[p.spectrumCode - 1]
  if (tones !== undefined) {
    const wave = 0.5 + 0.5 * Math.sin(phase * TAU)
    out[0] = tones[0] + tones[1] * wave
    out[1] = tones[2] + tones[3] * wave
    out[2] = tones[4] + tones[5] * wave
    return
  }
  const neon = p.spectrumCode === 6
  const stops: readonly RGBTuple[] = neon ? HORIZON_NEON_STOPS : dark ? HORIZON_PRISM_STOPS : HORIZON_DAYLIGHT_STOPS
  const indices = dark && !neon ? HORIZON_PRISM_INDICES : null
  const count = indices?.length ?? stops.length
  const position = (phase - Math.floor(phase)) * count
  const index = Math.min(count - 1, Math.floor(position))
  const mix = smoothHorizon(position - index)
  const a = stops[indices?.[index] ?? index] as RGBTuple
  const b = stops[indices?.[(index + 1) % count] ?? (index + 1) % count] as RGBTuple
  out[0] = a[0] + (b[0] - a[0]) * mix
  out[1] = a[1] + (b[1] - a[1]) * mix
  out[2] = a[2] + (b[2] - a[2]) * mix
}

/** Rasterize the pinned upstream fallback, reusing only this owner's live frame buffer. */
function paintHorizon2D(
  ctx2d: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  curDpr: number,
  p: HorizonDrawParams,
  previousImage: ImageData | null,
): ImageData {
  const width = Math.max(1, Math.round(cssW * curDpr))
  const height = Math.max(1, Math.round(cssH * curDpr))
  const image = previousImage?.width === width && previousImage.height === height
    ? previousImage : ctx2d.createImageData(width, height)
  const pixels = image.data
  pixels.fill(0)
  const { max, min, sin, exp, pow, round, abs, floor, sqrt, log } = Math
  const clamp = (value: number) => max(0, min(1, value))
  const channel = (value: number) => round(min(255, max(0, value))) & 255
  const prismRgb: [number, number, number] = [0, 0, 0]
  const surgeRgb: [number, number, number] = [0, 0, 0]
  const toneRgb: [number, number, number] = [0, 0, 0]
  const time = p.timeSec
  const dark = p.dark
  const flow = time - 12
  const breath = p.still ? 0.64 : 0.46 + 0.24 * sin(flow * 1.15) + 0.06 * sin(flow * 2.05 + 0.9)
  const intensity = breath * (0.55 + 0.45 * p.strength)
  const presence = pow(clamp(p.strength), 0.78)
  const reach = max(0.01, p.reach)
  const stretchScale = 1 + 0.08 * ((p.speed ?? 1) - 1)
  const effectivePrism = p.spectrumCode === 5 ? p.prism * 0.28 : p.prism
  const hasPrism = effectivePrism > 0.0001
  const hasSurge = abs(p.surge) > 0.0001
  const customMode = p.spectrumCode > 0 || p.semanticCode > 0
  const step = max(1, round(curDpr))
  // Upstream derives CSS sampling from the rounded backing dimensions.
  const sampleWidth = width / curDpr
  const sampleHeight = height / curDpr
  const lightPresence = dark ? presence : pow(clamp(presence), 0.68)
  const washGain = dark ? 1 : 1.02 + 0.6 * clamp(intensity)
  const darkBreath = dark ? 0.68 + 0.56 * clamp(intensity) : 1
  const startProgress = p.surge > 0.0001 ? min(1, p.surge) : 0
  const chimeProgress = p.surge < -0.0001 ? min(1, -p.surge) : 0
  const startEnvelope = startProgress ? sin(startProgress * Math.PI) * (1 - 0.32 * startProgress) : 0
  const startY = startProgress ? 1.15 * (1 - pow(1 - startProgress, 1.45)) : 0
  const chimeEnvelope = chimeProgress ? sin(chimeProgress * Math.PI) * (1 - 0.28 * chimeProgress) : 0
  const chimeRemaining = chimeProgress ? pow(1 - chimeProgress, 1.35) : 1
  const chimeRadius = 0.04 + 0.43 * (1 - chimeRemaining)
  const chimeY = 0.7 * chimeRemaining + 0.04
  for (let py = 0; py < height; py += step) {
    const uvY = 1 - py / height
    const yNorm = uvY / reach
    if (yNorm > 1.48 + 0.25 * max(0, p.surge)) continue
    const perspective = 1 / (0.55 + uvY)
    const gridYBase = sampleHeight * log(0.55 + uvY)
    for (let px = 0; px < width; px += step) {
      const uvX = px / width
      const cssX = px / curDpr
      const waveA = sin(uvX * 5.2 - time * 0.68)
      const waveB = sin(uvX * 8.6 + time * 0.46 + 1.4)
      const curtain = 0.5 + 0.32 * waveA + 0.18 * waveB
      const jut = (horizonNoise(cssX / 220 + time * 0.18, time * 0.11) - 0.5) * 0.68
        + (waveA * 0.65 + waveB * 0.35) * 0.24
      const heightJut = max(0, yNorm + 0.25 * stretchScale * jut)
      const edgeFade = uvX < 0.3 ? 0.35 + 0.65 * smoothHorizon(uvX / 0.3)
        : uvX > 0.7 ? 0.35 + 0.65 * smoothHorizon((1 - uvX) / 0.3) : 1
      const glow = exp(-heightJut * heightJut * 4) * (0.76 + 0.42 * curtain) * edgeFade
      let field = dark ? min(1, glow * 1.12 * darkBreath * presence) : min(1, glow * 1.12)
      if (!hasSurge && (dark ? field < 0.008 : field * lightPresence < 0.008)) continue
      const mixSky = 0.5 + 0.5 * sin(uvX * 3.2 + time * 0.48)
      const phase = uvX * 1.18 - time * 0.18
        + 0.28 * horizonNoise(uvX * 3.1 + 1.7, yNorm * 1.6 - time * 0.12) + 0.14 * yNorm
      let baseR: number
      let baseG: number
      let baseB: number
      let dotR = 0
      let dotG = 0
      let dotB = 0
      if (dark) {
        if (customMode) {
          sampleHorizonTone2D(p, true, uvX * 0.8 + time * 0.12, toneRgb)
          baseR = toneRgb[0]
          baseG = toneRgb[1]
          baseB = toneRgb[2]
        } else {
          baseR = 49 + 43 * mixSky
          baseG = 134 + 64 * mixSky
          baseB = 255 - 3 * mixSky
        }
      } else {
        sampleHorizonTone2D(p, false, phase, prismRgb)
        if (customMode) sampleHorizonTone2D(p, false, uvX * 0.5 + time * 0.08, toneRgb)
        else {
          toneRgb[0] = 37 - 35 * mixSky
          toneRgb[1] = 99 + 33 * mixSky
          toneRgb[2] = 235 - 36 * mixSky
        }
        const caustics = 0.48 + 0.52 * smoothHorizon((jut + 0.24) / 0.5)
        const prismMix = customMode ? effectivePrism : p.prism
        const dichroism = min(0.94, (0.48 + 0.46 * prismMix) * (0.58 + 0.42 * caustics))
        baseR = toneRgb[0] + (prismRgb[0] - toneRgb[0]) * dichroism
        baseG = toneRgb[1] + (prismRgb[1] - toneRgb[1]) * dichroism
        baseB = toneRgb[2] + (prismRgb[2] - toneRgb[2]) * dichroism
        const dotMix = min(0.9, 0.26 + prismMix * 0.64)
        dotR = (customMode ? toneRgb[0] * 0.86 : 32) * (1 - dotMix) + prismRgb[0] * 0.92 * dotMix
        dotG = (customMode ? toneRgb[1] * 0.86 : 85) * (1 - dotMix) + prismRgb[1] * 0.92 * dotMix
        dotB = (customMode ? toneRgb[2] * 0.86 : 202) * (1 - dotMix) + prismRgb[2] * 0.92 * dotMix
      }
      let dotBoost = 0
      if (hasPrism || hasSurge) {
        if (dark && hasPrism) {
          sampleHorizonTone2D(p, true, phase + 0.18, prismRgb)
          const weight = min(0.92, (0.35 + 0.65 * effectivePrism) * smoothHorizon((field - 0.04) / 0.32)
            * (1 - 0.18 * smoothHorizon((field - 0.72) / 0.27)) * (0.62 + 0.38 * smoothHorizon((jut + 0.24) / 0.5)))
          baseR += (prismRgb[0] - baseR) * weight
          baseG += (prismRgb[1] - baseG) * weight
          baseB += (prismRgb[2] - baseB) * weight
        }
        if (startProgress) {
          const xRel = (uvX - 0.5) * 2
          const xSpan = smoothHorizon(uvX / 0.22) * (1 - smoothHorizon((uvX - 0.78) / 0.22))
          const dy = yNorm - (startY - 0.15 * xRel * xRel + 0.06 * jut)
          const arc = (dy >= 0 ? exp(-dy * dy * 24) : exp(-dy * dy * 5.2)) * startEnvelope * xSpan
          field = min(1, field + arc * 0.52 * (dark ? presence : 1))
          sampleHorizonTone2D(p, dark, phase + dy * 1.3 - startProgress * 0.35, surgeRgb)
          const weight = min(0.88, arc * 0.82)
          baseR += ((customMode ? surgeRgb[0] : dark ? 92 : 37) * 0.34 + surgeRgb[0] * 0.66 - baseR) * weight
          baseG += ((customMode ? surgeRgb[1] : dark ? 198 : 99) * 0.34 + surgeRgb[1] * 0.66 - baseG) * weight
          baseB += ((customMode ? surgeRgb[2] : dark ? 252 : 235) * 0.34 + surgeRgb[2] * 0.66 - baseB) * weight
          dotBoost += arc * 0.58 * (dark ? presence : 1)
        } else if (chimeProgress) {
          const radius = abs(uvX - 0.5)
          const dr = (radius - chimeRadius) / 0.135
          const dy = yNorm - chimeY
          const exponent = radius * radius * 18
          const chime = (exp(-dr * dr) + 0.32 * (1 - chimeProgress) * (exponent > 40 ? 0 : exp(-exponent)))
            * exp(-dy * dy * 13.5) * (1 - smoothHorizon((yNorm - 1.05) / 0.3)) * chimeEnvelope
          field = min(1, field + chime * 0.46 * (dark ? presence : 1))
          sampleHorizonTone2D(p, dark, uvX * 1.5 + radius * 2 - chimeProgress * 0.35, surgeRgb)
          const weight = min(0.88, chime * 0.84)
          baseR += ((customMode ? surgeRgb[0] : dark ? 214 * 0.78 + surgeRgb[0] * 0.22 : 2 * 0.55 + surgeRgb[0] * 0.45) - baseR) * weight
          baseG += ((customMode ? surgeRgb[1] : dark ? 238 * 0.78 + surgeRgb[1] * 0.22 : 132 * 0.55 + surgeRgb[1] * 0.45) - baseG) * weight
          baseB += ((customMode ? surgeRgb[2] : dark ? 255 * 0.78 + surgeRgb[2] * 0.22 : 199 * 0.55 + surgeRgb[2] * 0.45) - baseB) * weight
          dotBoost += chime * 0.42 * (dark ? presence : 1)
        }
      }
      if (dark ? field < 0.008 : field * lightPresence < 0.008) continue
      const gridX = (cssX - sampleWidth * 0.5) * perspective
      const gridY = gridYBase + 10 * sin(gridX * 0.007 + time * 0.42) - time * 1.4
      const cellX = gridX / 7 - floor(gridX / 7) - 0.5
      const cellY = gridY / 7 - floor(gridY / 7) - 0.5
      const distance = sqrt(cellX * cellX + cellY * cellY)
      const band = min(1, smoothHorizon((field - 0.25) / 0.25) * (1 - smoothHorizon((field - 0.72) / 0.26)) + dotBoost)
      let fillAlpha: number
      let dotAlpha: number
      let r: number
      let g: number
      let b: number
      if (dark) {
        dotAlpha = distance < 0.26 ? (1 - smoothHorizon((distance - 0.12) / 0.14)) * band * 0.65 : 0
        fillAlpha = field * 0.48
        r = channel(baseR + dotAlpha * (p.spectrumCode === 5 ? 36 : 72))
        g = channel(baseG + dotAlpha * (p.spectrumCode === 5 ? 36 : 56))
        b = channel(baseB + dotAlpha * (p.spectrumCode === 5 ? 38 : 24))
      } else {
        fillAlpha = min(0.84, field * 0.66 * washGain * lightPresence)
        dotAlpha = distance < 0.24
          ? min(0.88, (1 - smoothHorizon((distance - 0.14) / 0.1)) * band * (0.52 + 0.44 * sqrt(fillAlpha)) * lightPresence) : 0
        const highlight = 0.24 * smoothHorizon((field - 0.65) / 0.35)
        const combinedAlpha = fillAlpha + dotAlpha * (1 - fillAlpha)
        if (combinedAlpha <= 0.002) continue
        const fillWeight = (fillAlpha * (1 - dotAlpha)) / combinedAlpha
        const dotWeight = dotAlpha / combinedAlpha
        r = channel((baseR * (1 - highlight) + (customMode ? baseR * 0.85 : 46) * highlight) * fillWeight + dotR * dotWeight)
        g = channel((baseG * (1 - highlight) + (customMode ? baseG * 0.85 : 92) * highlight) * fillWeight + dotG * dotWeight)
        b = channel((baseB * (1 - highlight) + (customMode ? baseB * 0.85 : 235) * highlight) * fillWeight + dotB * dotWeight)
      }
      const alpha = round(clamp(fillAlpha + dotAlpha * (1 - fillAlpha)) * 255) & 255
      if (alpha === 0) continue
      for (let sy = 0; sy < step && py + sy < height; sy += 1) {
        for (let sx = 0; sx < step && px + sx < width; sx += 1) {
          const offset = ((py + sy) * width + px + sx) * 4
          pixels[offset] = r
          pixels[offset + 1] = g
          pixels[offset + 2] = b
          pixels[offset + 3] = alpha
        }
      }
    }
  }
  ctx2d.putImageData(image, 0, 0)
  return image
}

function serializeCanvasSnapshot(canvas: HTMLCanvasElement): string | null {
  if (canvas.width === 0 || canvas.height === 0) return null
  let image: string
  try {
    image = canvas.toDataURL('image/png')
  } catch {
    // Serialization can fail after context loss or an exhausted browser image allocation.
    return null
  }
  return image.startsWith('data:image/png') ? image : null
}

/**
 * Mount a WebGL2 `HORIZON_FRAGMENT_SHADER` renderer with automatic 2D fallback.
 * Reclaimed restoration waits for a positive resize. Waking during loss uses the sibling fallback.
 * @param canvas - Target HTML canvas element.
 * @returns Horizon glow renderer handle.
 */
export function createHorizonGlowRenderer(canvas: HTMLCanvasElement): HorizonGlowRenderer {
  let disposed = false
  let reclaimed = false
  let gl: WebGL2RenderingContext | null = null
  let activeProgram: WebGLProgram | null = null
  try {
    gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false })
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
  let fallbackImage: ImageData | null = null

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
    if (!reclaimed && fallbackCanvas !== null && cssW > 0 && cssH > 0) {
      resizeCanvasBacking(fallbackCanvas, cssW * curDpr, cssH * curDpr)
    }
    return fallbackCanvas !== null ? { canvas: fallbackCanvas, ctx2d: fallbackCtx } : null
  }

  const removeSiblingFallback = (): void => {
    fallbackImage = null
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
    let contextState: 'ready' | 'fallback' | 'restore-pending' = 'ready'
    let lastParams: HorizonDrawParams | null = null

    const drawGl = (p: HorizonDrawParams): void => {
      if (disposed || activeProgram === null || canvas.width === 0 || canvas.height === 0) return
      glCtx.viewport(0, 0, canvas.width, canvas.height)
      glCtx.useProgram(activeProgram)
      /* v8 ignore start -- optional GL uniform location guards */
      if (uniforms.uRes !== null) glCtx.uniform2f(uniforms.uRes, canvas.width, canvas.height)
      if (uniforms.uTime !== null) glCtx.uniform1f(uniforms.uTime, p.timeSec)
      if (uniforms.uDark !== null) glCtx.uniform1f(uniforms.uDark, p.dark ? 1 : 0)
      if (uniforms.uReach !== null) glCtx.uniform1f(uniforms.uReach, p.reach)
      const flow = p.timeSec - 12
      const breath = p.still ? 0.64 : 0.46 + 0.24 * Math.sin(flow * 1.15) + 0.06 * Math.sin(flow * 2.05 + 0.9)
      const presence = Math.pow(Math.max(0, Math.min(1, p.strength)), 0.78)
      if (uniforms.uIntensity !== null) glCtx.uniform1f(uniforms.uIntensity, breath * (0.55 + 0.45 * p.strength))
      if (uniforms.uDpr !== null) glCtx.uniform1f(uniforms.uDpr, curDpr)
      if (uniforms.uPresence !== null) glCtx.uniform1f(uniforms.uPresence, presence)
      if (uniforms.uSpeed !== null) glCtx.uniform1f(uniforms.uSpeed, p.speed ?? 1)
      const palette = computeHorizonUniforms(p.dark, presence, p.prism, p.surge, p.speed ?? 1, p.spectrumCode, p.semanticCode)
      for (const key of Object.keys(palette) as (keyof HorizonUniformValues)[]) {
        const location = uniforms[key]
        if (location === null) continue
        const value = palette[key]
        if (value.length === 4) glCtx.uniform4f(location, ...value)
        else glCtx.uniform3f(location, ...value)
      }
      if (uniforms.uPrism !== null) glCtx.uniform1f(uniforms.uPrism, p.prism)
      if (uniforms.uSurge !== null) glCtx.uniform1f(uniforms.uSurge, p.surge)
      if (uniforms.uSpectrum !== null) glCtx.uniform1f(uniforms.uSpectrum, p.spectrumCode)
      if (uniforms.uSemantic !== null) glCtx.uniform1f(uniforms.uSemantic, p.semanticCode)
      /* v8 ignore stop */
      glCtx.drawArrays(glCtx.TRIANGLES, 0, 3)
    }

    const restoreProgram = (): void => {
      activeProgram = tryCompileHorizonProgram(glCtx)
      if (activeProgram === null) {
        contextState = 'fallback'
        return
      }
      uniforms = readHorizonUniforms(glCtx, activeProgram)
      contextState = 'ready'
    }

    const onContextLost = (e: Event): void => {
      e.preventDefault()
      contextState = 'fallback'
      activeProgram = null
      if (reclaimed) return
      ensureSiblingFallback()
      if (lastParams !== null && fallbackCtx !== null && cssW > 0 && cssH > 0) {
        fallbackImage = paintHorizon2D(fallbackCtx, cssW, cssH, curDpr, lastParams, fallbackImage)
      }
    }

    const onContextRestored = (): void => {
      if (disposed) return
      removeSiblingFallback()
      contextState = 'restore-pending'
      if (reclaimed || cssW <= 0 || cssH <= 0) return
      restoreProgram()
      if (activeProgram === null) {
        ensureSiblingFallback()
        if (lastParams !== null && fallbackCtx !== null) {
          fallbackImage = paintHorizon2D(fallbackCtx, cssW, cssH, curDpr, lastParams, fallbackImage)
        }
        return
      }
      resizeCanvasBacking(canvas, cssW * curDpr, cssH * curDpr)
      if (lastParams !== null) drawGl(lastParams)
    }

    canvas.addEventListener('webglcontextlost', onContextLost)
    canvas.addEventListener('webglcontextrestored', onContextRestored)

    return {
      mode: 'webgl2',
      resize: (w, h, dpr) => {
        if (disposed) return
        reclaimed = false
        cssW = Math.max(0, w)
        cssH = Math.max(0, h)
        curDpr = Math.max(0.5, dpr)
        if (contextState === 'restore-pending' && cssW > 0 && cssH > 0) restoreProgram()
        if (contextState === 'fallback') {
          ensureSiblingFallback()
          if (fallbackCanvas !== null) resizeCanvasBacking(fallbackCanvas, cssW * curDpr, cssH * curDpr)
          return
        }
        resizeCanvasBacking(canvas, cssW * curDpr, cssH * curDpr)
      },
      draw: (p) => {
        if (disposed) return
        lastParams = p
        if (contextState === 'fallback') {
          if (
            fallbackCanvas !== null
            && fallbackCtx !== null
            && cssW > 0
            && cssH > 0
            && fallbackCanvas.width > 0
            && fallbackCanvas.height > 0
          ) {
            fallbackImage = paintHorizon2D(fallbackCtx, cssW, cssH, curDpr, p, fallbackImage)
          }
          return
        }
        drawGl(p)
      },
      snapshot: (p) => {
        if (disposed || reclaimed) return null
        lastParams = p
        if (contextState === 'fallback') {
          if (fallbackCtx === null || fallbackCanvas === null || fallbackCanvas.width === 0) return null
          fallbackImage = paintHorizon2D(fallbackCtx, cssW, cssH, curDpr, p, fallbackImage)
          return serializeCanvasSnapshot(fallbackCanvas)
        }
        drawGl(p)
        return serializeCanvasSnapshot(canvas)
      },
      reclaim: () => {
        reclaimed = true
        fallbackImage = null
        canvas.width = 0
        canvas.height = 0
        if (fallbackCanvas !== null) {
          fallbackCanvas.width = 0
          fallbackCanvas.height = 0
        }
      },
      dispose: () => {
        if (disposed) return
        disposed = true
        canvas.removeEventListener('webglcontextlost', onContextLost)
        canvas.removeEventListener('webglcontextrestored', onContextRestored)
        removeSiblingFallback()
        if (activeProgram !== null) {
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
      snapshot: () => null,
      reclaim: () => {},
      dispose: () => {},
    }
  }

  const resolvedCtx2d = ctx2d
  let image2d: ImageData | null = null

  return {
    mode: '2d',
    resize: (w, h, dpr) => {
      if (disposed) return
      reclaimed = false
      cssW = Math.max(0, w)
      cssH = Math.max(0, h)
      curDpr = Math.max(0.5, dpr)
      resizeCanvasBacking(targetCanvas, cssW * curDpr, cssH * curDpr)
    },
    draw: (p) => {
      /* v8 ignore next -- defensive guard when draw invoked after reclaim or zero sizing */
      if (disposed || cssW <= 0 || cssH <= 0 || targetCanvas.width === 0 || targetCanvas.height === 0) return
      image2d = paintHorizon2D(resolvedCtx2d, cssW, cssH, curDpr, p, image2d)
    },
    snapshot: (p) => {
      if (disposed || reclaimed || targetCanvas.width === 0 || targetCanvas.height === 0) return null
      image2d = paintHorizon2D(resolvedCtx2d, cssW, cssH, curDpr, p, image2d)
      return serializeCanvasSnapshot(targetCanvas)
    },
    reclaim: () => {
      reclaimed = true
      image2d = null
      canvas.width = 0
      canvas.height = 0
      if (fallbackCanvas !== null) {
        fallbackCanvas.width = 0
        fallbackCanvas.height = 0
      }
    },
    dispose: () => {
      if (disposed) return
      disposed = true
      image2d = null
      removeSiblingFallback()
      canvas.width = 0
      canvas.height = 0
    },
  }
}
