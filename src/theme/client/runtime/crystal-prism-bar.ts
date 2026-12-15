/**
 * Cut-Crystal Voronoi bar & effort track optics. Adapted from RMvdesi's
 * Obsidian Prism beta.10 `crystal-prism-core.js` (GPL-3.0-only), blob
 * 801e1fed351d16bbd55ebe063859e4258e9313dd. Keep the native sibling fallback.
 */
import { readPrismPerformanceCaps } from './performance-caps.ts'
import { isPrismMotionSuspended } from './window-visibility.ts'

/** Pointer proximity radius around the crystal bar in CSS pixels. */
export const PROXIMITY_RADIUS_PX = 105

const PROXIMITY_ATTACK_SEC = 0.045
const PROXIMITY_RELEASE_SEC = 0.28
const WAKE_DURATION_SEC = 0.7
const POINTER_RECT_TTL_SEC = 0.35
const TWO_PI = Math.PI * 2

/** Accent code enum passed into the Voronoi shader (`0..5`). */
export type CrystalAccentCode = 0 | 1 | 2 | 3 | 4 | 5

/** Deterministic anchor spec for one crystal star glint. */
export interface CrystalGlintAnchor {
  readonly u: number
  readonly v: number
  readonly freq: number
  readonly phase: number
  readonly wobFreq: number
  readonly wobAmp: number
  readonly wobPhase: number
  readonly scale: number
}

/** Evaluated glint sample at a given timestamp. */
export interface CrystalGlintSample {
  readonly u: number
  readonly v: number
  readonly scale: number
  readonly intensity: number
}

/** Dynamic state read on each frame by {@link mountCrystalPrismBar}. */
export interface CrystalPrismStateInput {
  isDark?: boolean | undefined
  prismStrength?: number | undefined
  ambientIntensity?: number | undefined
  accentTone?: string | undefined
  spectrum?: string | undefined
  reduceMotion?: boolean | undefined
  hideLock?: boolean | undefined
  fillRatio?: number | undefined
}

/** Mount options for {@link mountCrystalPrismBar}. */
export interface CrystalPrismOptions {
  reduceMotion?: boolean | undefined
  force2D?: boolean | undefined
  /** CSS width from the active drawing surface, independent of the backing DPR. */
  getState?: ((width: number) => CrystalPrismStateInput) | undefined
  /** Keep the latest surface size even when the owner defers a resize paint. */
  canPaintOnResize?: () => boolean
  onKnobPointer?: (x: number, y: number) => void
}

/** Diagnostic snapshot returned by {@link CrystalPrismHandle.getDebugState}. */
export interface CrystalPrismDebugState {
  readonly rendererMode: 'webgl2' | '2d'
  readonly zeroCopy: boolean
  readonly width: number
  readonly height: number
  readonly proximityFactor: number
  readonly dispersionActive: boolean
  readonly accentCode: CrystalAccentCode
  readonly ambientIntensity: number
  readonly reduceMotion: boolean
  readonly activeGlints: number
  readonly waking: boolean
  readonly idle: boolean
  readonly drawCount: number
  readonly skippedCount: number
}

/** Controller handle; disposal is terminal and leaves only cached diagnostics readable. */
export interface CrystalPrismHandle {
  step: (dtSec?: number) => boolean
  isIdle: () => boolean
  /** Direct motion or liquid flow; a glint alone can be non-idle but cool. */
  isMotionHot: () => boolean
  setReduceMotion: (flag: boolean) => void
  invalidate: () => void
  invalidateGeometry: () => void
  setPointerClient: (clientX: number, clientY: number) => void
  wake: () => void
  getDebugState: () => CrystalPrismDebugState
  dispose: () => void
}

/** 4 asynchronous incommensurate-frequency glint anchors shared by WebGL2 and 2D fallback. */
export const GLINT_ANCHORS: readonly [
  CrystalGlintAnchor,
  CrystalGlintAnchor,
  CrystalGlintAnchor,
  CrystalGlintAnchor,
] = [
  { u: 0.17, v: 0.30, freq: 0.2718282, phase: 0.15, wobFreq: 0.0713, wobAmp: 0.55, wobPhase: 0.4, scale: 1.0 },
  { u: 0.41, v: 0.64, freq: 0.3819660, phase: 1.72, wobFreq: 0.0527, wobAmp: 0.62, wobPhase: 2.1, scale: 0.92 },
  { u: 0.63, v: 0.32, freq: 0.2236068, phase: 3.29, wobFreq: 0.0891, wobAmp: 0.48, wobPhase: 4.3, scale: 1.05 },
  { u: 0.83, v: 0.62, freq: 0.3141593, phase: 4.86, wobFreq: 0.0618, wobAmp: 0.58, wobPhase: 5.6, scale: 0.88 },
]

const REDUCED_GLINT_INTENSITY: readonly [number, number, number, number] = [0, 0.42, 0.24, 0]

const FALLBACK_SPECTRA: Readonly<Record<CrystalAccentCode, readonly [string, string, string, string]>> = {
  0: ['#4c8df6', '#9b72cb', '#d96570', '#f2b84b'],
  1: ['#c25934', '#d97757', '#e59377', '#f6bd60'],
  2: ['#1d4ed8', '#3186ff', '#5cc6fc', '#8ce0ff'],
  3: ['#6d28d9', '#8b5cf6', '#a58af8', '#ddd6fe'],
  4: ['#b45309', '#d97706', '#f2b84b', '#fde68a'],
  5: ['#94a3b8', '#cbd5e1', '#e2e8f0', '#f8fafc'],
}

const GL_SPECTRA = [
  [[0.298, 0.553, 0.965], [0.608, 0.447, 0.796], [0.851, 0.396, 0.439], [0.949, 0.722, 0.294]],
  [[0.761, 0.349, 0.204], [0.851, 0.467, 0.341], [0.898, 0.576, 0.467], [0.965, 0.741, 0.376]],
  [[0.114, 0.306, 0.847], [0.192, 0.525, 1.0], [0.361, 0.776, 0.988], [0.549, 0.878, 1.0]],
  [[0.427, 0.157, 0.851], [0.545, 0.361, 0.965], [0.647, 0.541, 0.973], [0.867, 0.839, 0.996]],
  [[0.706, 0.325, 0.035], [0.851, 0.467, 0.024], [0.949, 0.722, 0.294], [0.992, 0.902, 0.541]],
  [[0.76, 0.8, 0.865], [0.8317, 0.8617, 0.9133], [0.9033, 0.9233, 0.9617], [0.975, 0.985, 1.01]],
] as const

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/* v8 ignore next -- index bounded by caller array length */
const atNum = (arr: ArrayLike<number>, i: number): number => arr[i] ?? 0

/**
 * Map a Prism accent tone or palette keyword into the numeric shader accent code (`0..5`).
 * @param raw - Accent tone or preset name.
 * @returns Numeric shader accent code.
 */
export function resolveCrystalAccentCode(raw?: string): CrystalAccentCode {
  const k = (raw ?? 'default').trim().toLowerCase()
  if (k === 'mono' || k === 'monochrome') return 5
  if (k === 'amber') return 4
  if (k === 'iris') return 3
  if (k === 'cobalt') return 2
  if (k === 'warm' || k === 'claude' || k === 'alabaster') return 1
  return 0
}

/**
 * Compute smoothstep optical proximity weight `[0, 1]` from local cursor coordinates
 * to a rounded capsule bar of `[width, height]` within `radius` CSS pixels.
 * @param localX - Pointer X relative to bar left edge.
 * @param localY - Pointer Y relative to bar top edge.
 * @param width - Bar CSS width.
 * @param height - Bar CSS height.
 * @param radius - Proximity activation radius (default `105`).
 * @returns Smooth proximity intensity in `[0, 1]`.
 */
export function computeProximityFactor(
  localX: number,
  localY: number,
  width: number,
  height: number,
  radius = PROXIMITY_RADIUS_PX,
): number {
  if (!Number.isFinite(localX) || !Number.isFinite(localY) || localX < -2000 || localY < -2000) {
    return 0
  }
  const w = Math.max(2, width || 0)
  const h = Math.max(2, height || 0)
  const r = Math.max(1, radius || PROXIMITY_RADIUS_PX)
  const capR = Math.min(w, h) * 0.5
  const cx = localX - w * 0.5
  const cy = localY - h * 0.5
  const halfInnerW = Math.max(0, w * 0.5 - capR)
  const dx = Math.max(0, Math.abs(cx) - halfInnerW)
  const dy = Math.abs(cy)
  const dist = Math.hypot(dx, dy) - capR

  if (dist <= 0) return 1
  if (dist >= r) return 0
  const u = 1 - dist / r
  return u * u * (3 - 2 * u)
}

function glintIntensityAt(a: CrystalGlintAnchor, t: number): number {
  const wob = a.wobAmp * Math.sin(t * TWO_PI * a.wobFreq + a.wobPhase)
  const wave = Math.sin(t * TWO_PI * a.freq + a.phase + wob)
  return wave > 0 ? Math.pow(wave, 16) : 0
}

function fillGlintIntensities(timeSec: number, reduceMotion: boolean, out: Float32Array): void {
  if (reduceMotion) {
    for (let i = 0; i < 4; i += 1) {
      out[i] = atNum(REDUCED_GLINT_INTENSITY, i)
    }
    return
  }
  const t = Math.max(0, timeSec || 0)
  for (const [i, a] of GLINT_ANCHORS.entries()) {
    out[i] = glintIntensityAt(a, t)
  }
}

/**
 * Evaluate the 4 deterministic asynchronous glint anchors at `timeSec`.
 * @param timeSec - Elapsed seconds.
 * @param reduceMotion - When `true`, returns static reduced-motion intensities.
 * @returns Array of 4 glint samples.
 */
export function evaluateDeterministicGlints(
  timeSec: number,
  reduceMotion = false,
): CrystalGlintSample[] {
  const t = Math.max(0, timeSec || 0)
  return GLINT_ANCHORS.map((a, idx) => ({
    u: a.u,
    v: a.v,
    scale: a.scale,
    intensity: reduceMotion ? atNum(REDUCED_GLINT_INTENSITY, idx) : glintIntensityAt(a, t),
  }))
}

const VS_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`

const FS_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 u_res;
uniform float u_dpr;
uniform float u_time;
uniform float u_dark;
uniform vec2 u_pointer;
uniform float u_proximity;
uniform float u_reduce;
uniform vec4 u_glints;
uniform vec4 u_glintU;
uniform vec4 u_glintV;
uniform vec2 u_wake;
uniform float u_accent;
uniform float u_ambient;
uniform vec3 u_sp0;
uniform vec3 u_sp1;
uniform vec3 u_sp2;
uniform vec3 u_sp3;

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// 网格空间 Voronoi：3x3 邻域 + inversesqrt 无分支提速
void fVor(vec2 p, out vec2 cId, out vec2 nbId, out vec2 eN, out float eD) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  vec2 mg = vec2(0.0);
  vec2 mr = vec2(0.0);
  float md = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = 0.12 + 0.76 * hash22(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md) { md = d; mr = r; mg = g; }
    }
  }
  cId = n + mg;
  nbId = cId;
  eN = vec2(1.0, 0.0);
  eD = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      if (i == 0 && j == 0) continue;
      vec2 g = mg + vec2(float(i), float(j));
      vec2 o = 0.12 + 0.76 * hash22(n + g);
      vec2 r = g + o - f;
      vec2 dr = r - mr;
      float d2 = dot(dr, dr);
      if (d2 > 0.00001) {
        vec2 nn = dr * inversesqrt(d2);
        float d = dot(0.5 * (mr + r), nn);
        if (d < eD) { eD = d; eN = nn; nbId = n + g; }
      }
    }
  }
}

float sdCap(vec2 p, vec2 hs, float r) {
  vec2 q = abs(p) - (hs - vec2(r));
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float etchedLockMask(vec2 q, float halfStroke, float aa) {
  float dBody = abs(sdCap(q - vec2(0.0, -2.65), vec2(3.6, 2.45), 1.2)) - halfStroke;
  vec2 qs = q - vec2(0.0, 1.5);
  float dSh = (qs.y >= 0.0 ? abs(length(qs) - 2.25) : length(vec2(abs(qs.x) - 2.25, max(0.0, -0.2 - q.y)))) - halfStroke;
  float dKey = length(q - vec2(0.0, -2.55)) - 0.75;
  return 1.0 - smoothstep(-aa, aa, min(min(dBody, dSh), dKey));
}

// CPU 预传四色停点无分支插值
vec3 cSp(float t) {
  float s = clamp(t, 0.0, 1.0) * 3.0;
  vec3 a = mix(u_sp0, u_sp1, clamp(s, 0.0, 1.0));
  vec3 b = mix(a, u_sp2, clamp(s - 1.0, 0.0, 1.0));
  return mix(b, u_sp3, clamp(s - 2.0, 0.0, 1.0));
}

// 冰透明度梯度色带：TIR 暗渊 -> 冷钢灰 -> 冰透银白 -> 刀锋纯白
vec3 iRmp(float l, float dk) {
  vec3 a = dk > 0.5 ? vec3(0.036, 0.036, 0.044) : vec3(0.25, 0.28, 0.34);
  vec3 st = dk > 0.5 ? vec3(0.38, 0.43, 0.53) : vec3(0.63, 0.69, 0.78);
  vec3 ic = dk > 0.5 ? vec3(0.84, 0.88, 0.95) : vec3(0.90, 0.93, 0.975);
  vec3 wh = vec3(1.02, 1.03, 1.05);
  l = clamp(l, 0.0, 1.2);
  if (l < 0.42) return mix(a, st, smoothstep(0.0, 0.42, l));
  if (l < 0.85) return mix(st, ic, smoothstep(0.42, 0.85, l));
  return mix(ic, wh, clamp((l - 0.85) / 0.35, 0.0, 1.0));
}

void main() {
  vec2 cr = max(u_res, vec2(4.0));
  vec2 px = (vUv - 0.5) * cr;
  vec2 hs = cr * 0.5;
  float capR = min(hs.x, hs.y);
  float dpr = max(1.0, u_dpr);
  float dk = u_dark;

  float sdf = sdCap(px, hs, capR);
  float edgeAa = max(0.65, 0.95 / dpr);
  float alphaMask = 1.0 - smoothstep(-edgeAa, edgeAa, sdf + 0.35 / dpr);
  if (alphaMask < 0.002) {
    fragColor = vec4(0.0);
    return;
  }
  float rimD = max(0.0, -sdf);

  // ── 1. 各向异性 Voronoi 大切面 ──
  float ch = cr.y * 0.66;
  float cw = ch * 2.2;
  float sh = 0.38;
  vec2 gp = vec2(px.x / cw + (px.y / ch) * sh, px.y / ch) + vec2(3.17, 1.41);
  vec2 cId; vec2 nbId; vec2 eNg; float eDg;
  fVor(gp, cId, nbId, eNg, eDg);
  vec2 eNp = vec2(eNg.x / cw, eNg.x * sh / ch + eNg.y / ch);
  float eSc = max(length(eNp), 1e-5);
  float pxD = eDg / eSc;
  vec2 nE = eNp / eSc;

  float h1 = hash21(cId);
  float h2 = hash21(cId + vec2(17.3, 9.1));
  float h3 = hash21(cId + vec2(5.7, 31.4));

  // ── 2. 宏观主光 ──
  float yN = clamp(px.y / max(1.0, hs.y), -1.0, 1.0);
  float cEn = clamp((abs(px.x) - (hs.x - capR)) / max(1.0, capR), 0.0, 1.0);
  vec3 Nr = vec3(sign(px.x) * cEn * 0.55, yN * 0.62, 1.0);
  vec3 N = normalize(Nr + vec3((h1 - 0.5) * 1.10, (h2 - 0.5) * 0.70, 0.0));
  const vec3 V = vec3(0.0, 0.0, 1.0);
  const vec3 Lk = vec3(-0.382012, 0.623283, 0.683601);
  const vec3 Hk = vec3(-0.207807, 0.339053, 0.915843);
  const vec2 LkXY = vec2(-0.522670, 0.852535);
  vec3 rD = refract(-V, N, 1.0 / 1.54);

  float crn = smoothstep(-0.20, 0.80, yN);
  float pav = smoothstep(-0.15, -0.95, yN);
  float lit = clamp((dot(N, Lk) - 0.62) * 2.6, -1.0, 1.0);
  float inr = sin((px.x + rD.x * 42.0) * 0.040 + (px.y + rD.y * 30.0) * 0.11 + 1.3);
  float lum = 0.48 + 0.34 * crn + 0.30 * lit + 0.09 * inr - 0.10 * pav;
  float dyC = (yN - 0.58) * 5.0;
  lum += exp(-dyC * dyC) * (0.20 + 0.12 * lit);

  float tSl = smoothstep(0.50, 0.85, h3) * smoothstep(0.15, -0.35, lit + 0.2 * crn);
  float tir = clamp(pav * (0.30 + 0.75 * tSl), 0.0, 1.0);
  lum = mix(lum, lum * 0.10, tir * (dk > 0.5 ? 0.92 : 0.70));

  vec3 col = iRmp(lum, dk);
  float cZ = (1.0 - crn) * (1.0 - pav) * smoothstep(0.30, 0.70, lum);
  vec3 cT = u_accent > 4.5
    ? vec3(0.84, 0.87, 0.92)
    : (u_accent > 0.5 ? mix(vec3(0.82, 0.85, 0.90), cSp(0.55), 0.55) : vec3(0.72, 0.82, 0.97));
  col = mix(col, cT * (0.55 + 0.5 * lum), cZ * (dk > 0.5 ? 0.22 : 0.16) * (0.35 + 0.65 * u_ambient));
  float hk1 = max(dot(N, Hk), 0.0), hk2 = hk1 * hk1, hk4 = hk2 * hk2, hk8 = hk4 * hk4, hk16 = hk8 * hk8;
  col += vec3(0.92, 0.95, 1.0) * (hk16 * hk16 * hk4 * hk2) * (dk > 0.5 ? 0.42 : 0.28);

  // ── 3. 内部斜棱带 ──
  if (u_ambient > 0.01) {
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      float cx = (k == 0 ? 0.27 : (k == 1 ? 0.555 : 0.775)) - 0.5;
      float st = (k == 0 ? 1.0 : (k == 1 ? 0.78 : 0.56)) * u_ambient;
      float d = (px.x + rD.x * 16.0) - cx * cr.x - px.y * (0.80 + 0.12 * fk);
      float vf = 1.0 - smoothstep(0.55, 0.95, abs(yN));
      vec3 tn = u_accent > 4.5
        ? vec3(0.86, 0.89, 0.94)
        : (u_accent > 0.5
          ? cSp(d < 0.0 ? 0.28 : 0.72)
          : (d < 0.0 ? vec3(0.50, 0.68, 1.00) : vec3(0.68, 0.58, 0.98)));
      col = mix(col, tn * (0.62 + 0.40 * clamp(lum, 0.0, 1.0)), 0.15 * exp(-d * d / 4.5) * vf * st);
      col += vec3(0.86, 0.90, 0.98) * exp(-d * d / 1.2) * vf * st * 0.08;
    }
  }

  // ── 4. 刀锋菲涅尔棱线 ──
  vec3 Nb = normalize(vec3(nE * 0.45, 0.89) + vec3(Nr.xy * 0.12, 0.0));
  float rs1 = max(dot(Nb, Hk), 0.0), rs2 = rs1 * rs1, rs4 = rs2 * rs2;
  float rSp = rs4 * rs4 * rs4;
  float fM = 0.55 + 0.45 * yN * yN;
  float eG = mix(0.18, 1.0, step(0.32, hash21(cId + nbId)));
  float aaPx = max(0.75, 1.15 / dpr);
  float bld = 1.0 - smoothstep(max(0.0, 0.85 - aaPx), 0.85 + aaPx, pxD);
  float hr = 1.0 - smoothstep(0.0, 0.55 + aaPx, pxD);
  col += vec3(0.96, 0.98, 1.0) * bld * rSp * eG * fM * (dk > 0.5 ? 0.92 : 0.68);
  col *= 1.0 - hr * (1.0 - rSp) * eG * (dk > 0.5 ? 0.20 : 0.12);

  // ── 5. 近场追光 + 柯西色散 ──
  if (u_proximity > 0.004) {
    vec2 dp = px - u_pointer;
    float sp0 = 1.0 - smoothstep(0.0, max(cr.y * 3.0, 84.0), length(dp * vec2(0.85, 1.2)));
    float sp = sp0 * sqrt(sp0);
    float rc = u_proximity * (0.22 + 0.78 * sp);
    vec3 Lp = normalize(vec3(-dp, capR * 2.6));
    vec3 Hp = normalize(Lp + V);
    float hp1 = max(dot(N, Hp), 0.0), hp2 = hp1 * hp1, hp4 = hp2 * hp2, hp8 = hp4 * hp4;
    col += vec3(0.94, 0.97, 1.0) * ((hp8 * hp8 * hp8 * hp2) * 0.42 + sp * 0.10) * rc;
    float fiM = smoothstep(0.60, 0.95, dot(N, Lp)) * (0.30 + 0.70 * h2);
    vec3 fi = cSp(fract(h1 * 1.7 + dot(N.xy, Lp.xy) * 1.4 + 0.2));
    col = mix(col, col * mix(vec3(1.0), fi * 1.55, 0.40), fiM * rc * (u_accent > 4.5 ? 0.18 : 0.38));
    float el1 = max(dot(Nb, Hp), 0.0), el2 = el1 * el1, el4 = el2 * el2;
    float eL = el4 * el4 * el1 * eG;
    float fT = (pxD - 0.55) / 2.2;
    float fMk = smoothstep(0.0, 0.12, fT) * (1.0 - smoothstep(0.82, 1.0, fT));
    col += cSp(fT) * fMk * eL * rc * (u_accent > 4.5 ? 0.25 : 1.0) * (0.6 + 0.8 * sp) * (dk > 0.5 ? 1.70 : 1.25);
    col += vec3(1.0) * bld * eL * rc * 0.55;
  }

  // ── 6. 4 路异步冷白十字星芒 ──
  for (int i = 0; i < 4; i++) {
    float gi = u_glints[i] * u_ambient;
    if (gi > 0.01) {
      vec2 g = px - vec2((u_glintU[i] - 0.5) * cr.x, (0.5 - u_glintV[i]) * cr.y);
      vec2 rg = vec2(g.x * 0.956 - g.y * 0.292, g.x * 0.292 + g.y * 0.956);
      float sx = abs(rg.x);
      float sy = abs(rg.y);
      float spX = exp(-rg.y * rg.y * 2.4) * exp(-sx * 0.24);
      float spY = exp(-rg.x * rg.x * 2.4) * exp(-sy * 0.40);
      float co = exp(-dot(g, g) * 0.42) + exp(-length(g) * 0.55) * 0.30;
      float tM = u_accent > 4.5 ? 0.0 : 0.70;
      vec3 tX = mix(vec3(1.0), cSp(fract(sx * 0.085 + float(i) * 0.23)) * 1.25, smoothstep(2.5, 7.0, sx) * tM);
      vec3 tY = mix(vec3(1.0), cSp(fract(sy * 0.120 + float(i) * 0.31)) * 1.25, smoothstep(2.0, 5.0, sy) * tM);
      col += (vec3(0.96, 0.98, 1.0) * co * 1.20 + tX * spX * 0.78 + tY * spY * 0.62) * gi * (dk > 0.5 ? 1.15 : 0.80);
    }
  }

  // ── 7. 光学唤醒 ──
  if (u_wake.y > 0.001) {
    float d = px.x - (u_wake.x - 0.5) * cr.x - px.y * 0.55;
    col += vec3(0.90, 0.95, 1.0) * (exp(-d * d / 60.0) * 0.55 + exp(-d * d / 1.6) * 0.80) * u_wake.y;
  }

  // ── 8. 胶囊外缘：厚玻璃侧壁暗化 + 内移菲涅尔亮缘（避开 rimD<1px 半透明抗锯齿带防白毛边） ──
  vec2 rN = normalize(vec2(sign(px.x) * max(0.0, abs(px.x) - (hs.x - capR)), px.y) + vec2(0.0001));
  float rL = 0.20 + 0.80 * smoothstep(-0.3, 0.85, dot(rN, LkXY));
  float wS = 1.0 - smoothstep(0.0, 3.2, rimD);
  float rimLine = smoothstep(1.0, 1.8, rimD) * (1.0 - smoothstep(1.8, 3.0, rimD));
  if (dk > 0.5) {
    col *= 1.0 - wS * 0.42;
    col += vec3(0.88, 0.93, 1.0) * rimLine * rL * 0.34;
  } else {
    col *= 1.0 - wS * 0.20;
    col += vec3(1.0) * rimLine * rL * 0.28;
    float tL = smoothstep(0.3, 0.9, rimD) * (1.0 - smoothstep(1.1, 1.1 + aaPx, rimD));
    col = mix(col, vec3(0.47, 0.52, 0.59), tL * 0.72);
  }

  // ── 9. 可调滑块模式 ──
  if (u_reduce > 1.5) {
    float fU = clamp(u_reduce > 3.5 ? (u_reduce - 4.0) : (u_reduce - 2.0), 0.0, 1.0);
    float aM = 1.0 - smoothstep(fU - 0.012, fU + 0.012, vUv.x);
    vec3 sT = u_accent > 4.5 ? vec3(0.90, 0.95, 1.0) : cSp(clamp(vUv.x * 0.82 + 0.08, 0.0, 1.0));

    float tSh = smoothstep(0.14, 0.96, yN);
    float wSh = 1.0 - smoothstep(0.0, 5.2, rimD);
    float dBv = (yN + 0.86) / 0.14;
    float bBv = exp(-dBv * dBv);
    float dCs = max(0.0, vUv.x - fU) / 0.065;
    float kCs = exp(-dCs * dCs);
    float bW = (1.0 - smoothstep(0.0, 1.15 + aaPx, pxD)) * (0.30 + 0.50 * eG);
    float tLq = u_reduce > 3.5 ? 0.0 : u_time * 0.65;
    float w1 = sin(px.x * 0.056 - tLq * 1.15 + sin(px.y * 0.16 + tLq * 0.72) * 1.35);
    float w2 = sin(px.x * 0.094 + px.y * 0.13 + tLq * 0.84 + h1 * 1.5);
    float lFl = 0.5 + 0.5 * (w1 * 0.58 + w2 * 0.42);
    float lCs = pow(clamp(lFl, 0.0, 1.0), 2.8);
    float dBd = (yN + 0.10 - 0.16 * sin(px.x * 0.044 - tLq)) / 0.48;
    float lBd = exp(-dBd * dBd);
    float lAm = 0.32 + 0.68 * u_ambient;
    vec3 lTn = mix(vec3(0.36, 0.52, 0.82), sT, u_accent > 4.5 ? 0.15 : 0.42);
    vec3 gC;
    if (dk > 0.5) {
      gC = mix(vec3(0.092, 0.108, 0.152), vec3(0.040, 0.048, 0.072), tSh * 0.86);
      gC += vec3(0.030, 0.036, 0.054) * (h1 - 0.5);
      gC += vec3(0.28, 0.36, 0.52) * bW * (0.20 + 0.24 * lFl) * (1.0 - tSh * 0.45);
      gC += lTn * (lCs * 0.22 + lFl * 0.07) * lBd * lAm;
      gC *= 1.0 - wSh * 0.48;
      gC *= 1.0 - kCs * 0.52;
      gC += vec3(0.28, 0.35, 0.48) * bBv * 0.24 * (1.0 - kCs * 0.68);
    } else {
      gC = mix(vec3(0.75, 0.79, 0.87), vec3(0.58, 0.64, 0.74), tSh * 0.78);
      gC += vec3(0.035) * (h1 - 0.5);
      gC -= vec3(0.10, 0.12, 0.16) * bW * 0.24;
      gC += mix(vec3(0.88, 0.94, 1.0), lTn, 0.35) * lCs * lBd * 0.18 * lAm;
      gC *= 1.0 - wSh * 0.20;
      gC *= 1.0 - kCs * 0.24;
      gC += vec3(1.0) * bBv * 0.28;
    }

    float eB = 0.25 + 0.75 * fU;
    float gM = dk > 0.5 ? 1.0 : 0.72;
    vec3 aC = pow(max(col, vec3(0.0)), vec3(1.06)) * (dk > 0.5 ? 1.08 : 1.02);
    float dTr = (yN - 0.52 - N.x * 0.14) / 0.16, tBr = exp(-dTr * dTr);
    float dKn = (yN - 0.62 - N.x * 0.07) / 0.085, tKn = exp(-dKn * dKn);
    float dBn = (yN + 0.72 - N.x * 0.06) / 0.10, bBn = exp(-dBn * dBn);
    aC += vec3(0.95, 0.98, 1.0) * (tBr * 0.12 + tKn * 0.22) * gM;
    aC += mix(vec3(0.72, 0.86, 1.0), sT, 0.50) * bBn * 0.22 * eB * gM;
    aC += vec3(0.96, 0.98, 1.0) * bld * rSp * eG * (dk > 0.5 ? 0.36 : 0.24);
    aC += sT * (0.10 + 0.16 * eB) * (0.40 + 0.60 * crn) * (0.35 + 0.65 * u_ambient) * gM;
    float dEg = max(0.0, fU - vUv.x) / 0.07;
    aC += mix(vec3(0.90, 0.96, 1.0), sT, 0.42) * exp(-dEg * dEg) * aM * (dk > 0.5 ? 0.26 : 0.16);
    col = mix(gC, aC, aM);
  }

  col = max(col, vec3(0.0));
  col = col / (1.0 + col * 0.12);

  vec2 lC = vec2(hs.x - 15.5, 0.0);
  if (u_reduce < 1.5 && abs(px.x - lC.x) < 6.5 && abs(px.y) < 7.2) {
    float lAa = max(0.35, 0.68 / dpr);
    float sM = etchedLockMask(px - (lC + vec2(0.6, -0.8)), 0.625, lAa);
    col = mix(col, dk > 0.5 ? vec3(0.024, 0.031, 0.063) : vec3(0.094, 0.133, 0.227), sM * (dk > 0.5 ? 0.56 : 0.20));
    float eM = etchedLockMask(px - lC, 0.525, lAa);
    col = mix(col, dk > 0.5 ? vec3(0.933, 0.961, 1.0) : vec3(0.149, 0.188, 0.282), clamp(eM * (dk > 0.5 ? (0.54 + u_proximity * 0.28) : (0.50 + u_proximity * 0.224)), 0.0, 1.0));
  }

  col += (hash21(gl_FragCoord.xy + vec2(17.0, 59.0)) - 0.5) * (2.0 / 255.0);
  fragColor = vec4(clamp(col, 0.0, 1.0) * alphaMask, alphaMask);
}`

function drawLaserEtchedLock(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  isDark: boolean,
  proximityFactor: number,
): void {
  const cx = cssW - 15.5
  const cy = cssH * 0.5
  const boost = proximityFactor * 0.28

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const drawLockPath = (ox: number, oy: number): void => {
    ctx.beginPath()
    ctx.arc(cx + ox, cy - 1.5 + oy, 2.25, Math.PI, 0, false)
    ctx.lineTo(cx + 2.25 + ox, cy + 0.2 + oy)
    ctx.moveTo(cx - 2.25 + ox, cy - 1.5 + oy)
    ctx.lineTo(cx - 2.25 + ox, cy + 0.2 + oy)
    ctx.roundRect(cx - 3.6 + ox, cy + 0.2 + oy, 7.2, 4.9, 1.2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(cx + ox, cy + 2.55 + oy, 0.75, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.strokeStyle = isDark ? 'rgba(6, 8, 16, 0.56)' : 'rgba(24, 34, 58, 0.20)'
  ctx.fillStyle = ctx.strokeStyle
  ctx.lineWidth = 1.25
  drawLockPath(0.6, 0.8)

  ctx.strokeStyle = isDark
    ? `rgba(238, 245, 255, ${(0.54 + boost).toFixed(3)})`
    : `rgba(38, 48, 72, ${(0.50 + boost * 0.8).toFixed(3)})`
  ctx.fillStyle = ctx.strokeStyle
  ctx.lineWidth = 1.05
  drawLockPath(0, 0)

  ctx.restore()
}

// One entry per role and context, even during a continuous resize. The two
// moving lights are drawn in translated space, independent of height and theme.
type GradientSlot = 'base' | 'groove' | 'gloss' | 'spot' | 'sweep'
type GradientCache = Partial<Record<GradientSlot, { key: string; gradient: CanvasGradient }>>
const gradientCaches = new WeakMap<CanvasRenderingContext2D, GradientCache>()

function cachedGradient(ctx: CanvasRenderingContext2D, slot: GradientSlot, key: string, create: () => CanvasGradient): CanvasGradient {
  let cache = gradientCaches.get(ctx)
  if (!cache) {
    cache = {}
    gradientCaches.set(ctx, cache)
  }
  const entry = cache[slot]
  if (entry?.key === key) return entry.gradient
  const gradient = create()
  cache[slot] = { key, gradient }
  return gradient
}

function verticalGradient(ctx: CanvasRenderingContext2D, height: number, stops: [number, string][]): CanvasGradient {
  const gradient = ctx.createLinearGradient(0, 0, 0, height)
  for (const [offset, color] of stops) gradient.addColorStop(offset, color)
  return gradient
}

function drawLight(ctx: CanvasRenderingContext2D, slot: 'spot' | 'sweep', x: number, y: number,
  alpha: number, width: number, height: number): void {
  const translated = typeof ctx.translate === 'function'
  const create = (): CanvasGradient => {
    const cx = translated ? 0 : x
    const cy = translated ? 0 : y
    const peak = translated ? '1' : alpha.toFixed(3)
    if (slot === 'spot') {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 70)
      g.addColorStop(0, `rgba(240,246,255,${peak})`)
      g.addColorStop(1, 'rgba(240,246,255,0)')
      return g
    }
    const g = ctx.createLinearGradient(cx - 16, 0, cx + 16, 0)
    g.addColorStop(0, 'rgba(235,244,255,0)')
    g.addColorStop(0.5, `rgba(235,244,255,${peak})`)
    g.addColorStop(1, 'rgba(235,244,255,0)')
    return g
  }
  if (!translated) {
    ctx.fillStyle = create()
    ctx.fillRect(0, 0, width, height)
    return
  }
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(x, y)
  ctx.fillStyle = cachedGradient(ctx, slot, slot, create)
  ctx.fillRect(-x, -y, width, height)
  ctx.restore()
}

function drawFallback2D(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  isDark: boolean,
  pointerLocal: { x: number; y: number },
  proximityFactor: number,
  glintIntensities: Float32Array,
  wakeU: number,
  wakeAmp: number,
  accentCode: CrystalAccentCode,
  ambientScale: number,
  sliderFillRatio: number,
): void {
  const r = cssH * 0.5
  const gradientKey = `${cssH}|${isDark}`
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(0, 0, cssW, cssH, r)
  ctx.clip()

  ctx.fillStyle = cachedGradient(ctx, 'base', gradientKey, () => verticalGradient(ctx, cssH, isDark
    ? [[0, '#c4ccd8'], [0.22, '#dfe5ee'], [0.55, '#8d97a8'], [0.85, '#2a2e37'], [1, '#0b0b0e']]
    : [[0, '#e9eef5'], [0.22, '#f7f9fc'], [0.55, '#c9d1dd'], [1, '#5d6778']]))
  ctx.fillRect(0, 0, cssW, cssH)

  const cols = Math.max(4, Math.round(cssW / 52))
  const xs: number[] = []
  for (let i = 0; i <= cols; i += 1) {
    const jitter = i === 0 || i === cols ? 0 : Math.sin(i * 4.7) * 0.18
    xs.push(((i + jitter) / cols) * cssW)
  }
  const spectrum = FALLBACK_SPECTRA[accentCode]
  const lightDirX = -0.53
  const lightDirY = -0.85
  const edges: Array<[number, number, number, number]> = []

  const facetPoly = (
    pts: readonly [
      readonly [number, number],
      readonly [number, number],
      readonly [number, number],
      readonly [number, number],
    ],
    idx: number,
    lowerHalf: boolean,
  ): void => {
    const shade = 0.5 + 0.5 * Math.sin(idx * 2.37 + 0.8)
    ctx.beginPath()
    ctx.moveTo(pts[0][0], pts[0][1])
    ctx.lineTo(pts[1][0], pts[1][1])
    ctx.lineTo(pts[2][0], pts[2][1])
    ctx.lineTo(pts[3][0], pts[3][1])
    ctx.closePath()
    if (shade > 0.55) {
      ctx.fillStyle = `rgba(255, 255, 255, ${((shade - 0.55) * (isDark ? 0.42 : 0.5)).toFixed(3)})`
    } else {
      const a = (0.55 - shade) * (lowerHalf ? (isDark ? 0.9 : 0.42) : isDark ? 0.32 : 0.16)
      ctx.fillStyle = isDark ? `rgba(9, 9, 11, ${a.toFixed(3)})` : `rgba(40, 50, 70, ${a.toFixed(3)})`
    }
    ctx.fill()

    if (pointerLocal.x > -2000 && proximityFactor > 0.02) {
      let cx = 0
      let cy = 0
      for (const p of pts) {
        cx += p[0]
        cy += p[1]
      }
      cx /= pts.length
      cy /= pts.length
      const spot = proximityFactor * Math.max(0, 1 - Math.hypot(cx - pointerLocal.x, cy - pointerLocal.y) / 95)
      if (spot > 0.05) {
        ctx.save()
        ctx.globalAlpha = spot * 0.22
        ctx.fillStyle = spectrum[(idx & 3) as 0 | 1 | 2 | 3]
        ctx.fill()
        ctx.restore()
      }
    }
  }

  let fIdx = 0
  for (let i = 0; i < cols; i += 1) {
    const x0 = atNum(xs, i)
    const x1 = atNum(xs, i + 1)
    const midA = cssH * (0.38 + 0.24 * (0.5 + 0.5 * Math.sin(i * 3.1 + 1.2)))
    const midB = cssH * (0.38 + 0.24 * (0.5 + 0.5 * Math.sin((i + 1) * 3.1 + 1.2)))
    const slant = cssH * 0.35
    facetPoly([[x0 + slant, 0], [x1 + slant, 0], [x1, midB], [x0, midA]], fIdx, false)
    fIdx += 1
    facetPoly([[x0, midA], [x1, midB], [x1 - slant, cssH], [x0 - slant, cssH]], fIdx, true)
    fIdx += 1
    edges.push([x0, midA, x1, midB])
    edges.push([x0 + slant, 0, x0, midA])
    edges.push([x0, midA, x0 - slant, cssH])
  }

  for (const [e, edge] of edges.entries()) {
    const [ax, ay, bx, by] = edge
    const len = Math.max(1e-6, Math.hypot(bx - ax, by - ay))
    const nx = -(by - ay) / len
    const ny = (bx - ax) / len
    const facingLight = Math.abs(nx * lightDirX + ny * lightDirY)
    const sel = 0.5 + 0.5 * Math.sin(e * 5.13 + 0.7)
    ctx.beginPath()
    ctx.moveTo(ax, ay)
    ctx.lineTo(bx, by)
    if (facingLight * sel > 0.42) {
      ctx.lineWidth = 1
      ctx.strokeStyle = `rgba(250, 252, 255, ${(0.22 + 0.34 * facingLight * sel).toFixed(3)})`
    } else {
      ctx.lineWidth = 0.6
      ctx.strokeStyle = isDark ? 'rgba(9, 9, 11, 0.16)' : 'rgba(60, 70, 90, 0.10)'
    }
    ctx.stroke()
  }

  if (ambientScale > 0.01) {
    ctx.lineWidth = 1.6
    const prevAlpha = ctx.globalAlpha
    ctx.globalAlpha = 0.14 * ambientScale
    for (const [k, u] of [0.27, 0.555].entries()) {
      const x = u * cssW
      ctx.strokeStyle = accentCode === 5 ? '#e2e8f0' : spectrum[k === 0 ? 0 : 1]
      ctx.beginPath()
      ctx.moveTo(x + cssH * 0.4, 2)
      ctx.lineTo(x - cssH * 0.4, cssH - 2)
      ctx.stroke()
    }
    ctx.globalAlpha = prevAlpha
  }

  if (pointerLocal.x > -2000 && proximityFactor > 0.02) {
    drawLight(ctx, 'spot', pointerLocal.x, pointerLocal.y, 0.28 * proximityFactor, cssW, cssH)
  }

  if (wakeAmp > 0.001) {
    drawLight(ctx, 'sweep', wakeU * cssW, 0, 0.55 * wakeAmp, cssW, cssH)
  }

  for (const [i, a] of GLINT_ANCHORS.entries()) {
    const inten = atNum(glintIntensities, i) * ambientScale
    if (inten <= 0.05) continue
    const gx = a.u * cssW
    const gy = a.v * cssH
    ctx.save()
    ctx.globalAlpha = inten * (isDark ? 0.9 : 0.75)
    ctx.lineWidth = 1.0
    ctx.strokeStyle = '#ffffff'
    ctx.beginPath()
    ctx.moveTo(gx - 4.5, gy - 1.2)
    ctx.lineTo(gx + 4.5, gy + 1.2)
    ctx.moveTo(gx - 1.2, gy + 4.5)
    ctx.lineTo(gx + 1.2, gy - 4.5)
    ctx.stroke()
    if (accentCode !== 5) {
      ctx.globalAlpha = inten * 0.5
      ctx.fillStyle = spectrum[0]
      ctx.fillRect(gx - 7, gy - 2.1, 1, 1)
      ctx.fillStyle = spectrum[3]
      ctx.fillRect(gx + 6, gy + 1.1, 1, 1)
    }
    ctx.restore()
  }

  if (sliderFillRatio >= 0) {
    const splitX = clamp(sliderFillRatio, 0, 1) * cssW
    if (splitX < cssW) {
      ctx.fillStyle = cachedGradient(ctx, 'groove', gradientKey, () => verticalGradient(ctx, cssH, isDark
        ? [[0, '#07090f'], [0.45, '#10141f'], [0.92, '#141a28'], [1, '#263046']]
        : [[0, '#96a2b6'], [0.55, '#bcc6d6'], [1, '#e4eaf4']]))
      ctx.fillRect(splitX, 0, cssW - splitX, cssH)
    }
    if (splitX > 1) {
      ctx.fillStyle = cachedGradient(ctx, 'gloss', gradientKey, () => verticalGradient(ctx, cssH, [
        [0, 'rgba(255,255,255,.08)'], [0.22, isDark ? 'rgba(255,255,255,.28)' : 'rgba(255,255,255,.24)'],
        [0.42, 'rgba(255,255,255,.02)'], [1, 'rgba(255,255,255,0)'],
      ]))
      ctx.fillRect(0, 0, splitX, cssH)
    }
  }

  ctx.beginPath()
  ctx.roundRect(1.25, 1.25, cssW - 2.5, cssH - 2.5, Math.max(1, r - 1.25))
  ctx.lineWidth = 0.8
  ctx.strokeStyle = isDark ? 'rgba(225, 235, 250, 0.20)' : 'rgba(112, 122, 138, 0.65)'
  ctx.stroke()

  ctx.restore()
}

interface CrystalGlState {
  gl: WebGL2RenderingContext
  prog: WebGLProgram
  buf: WebGLBuffer
  u: {
    res: WebGLUniformLocation | null
    dpr: WebGLUniformLocation | null
    time: WebGLUniformLocation | null
    dark: WebGLUniformLocation | null
    pointer: WebGLUniformLocation | null
    proximity: WebGLUniformLocation | null
    reduce: WebGLUniformLocation | null
    glints: WebGLUniformLocation | null
    glintU: WebGLUniformLocation | null
    glintV: WebGLUniformLocation | null
    wake: WebGLUniformLocation | null
    accent: WebGLUniformLocation | null
    ambient: WebGLUniformLocation | null
    sp: (WebGLUniformLocation | null)[]
  }
}

function releaseCrystalGlObjects(gl: WebGL2RenderingContext, prog: WebGLProgram, buf: WebGLBuffer | null): void {
  try {
    gl.deleteProgram(prog)
  } catch {
    // Program deletion can fail independently after browser context loss.
  }
  if (buf !== null) {
    try {
      gl.deleteBuffer(buf)
    } catch {
      // Buffer deletion must not prevent the remaining context cleanup.
    }
  }
}

function compileCrystalProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const shaders: WebGLShader[] = []
  let prog: WebGLProgram | null = null
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, VS_SRC], [gl.FRAGMENT_SHADER, FS_SRC]] as const) {
      const shader = gl.createShader(type)
      if (shader === null) return null
      shaders.push(shader)
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null
    }
    const rawProgram: unknown = gl.createProgram()
    prog = rawProgram as WebGLProgram | null
    if (prog === null) return null
    for (const shader of shaders) gl.attachShader(prog, shader)
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null
    const ready = prog
    prog = null
    return ready
  } catch {
    // Unavailable or lost contexts retain the existing 2D rendering path.
    return null
  } finally {
    for (const shader of shaders) {
      try {
        gl.deleteShader(shader)
      } catch {
        // A failed shader deletion must not skip other owned GL objects.
      }
    }
    if (prog !== null) releaseCrystalGlObjects(gl, prog, null)
  }
}

/**
 * Mount the Cut-Crystal Voronoi bar onto a `<canvas>`.
 * Supports WebGL2 real-time shader optics and creates a sibling 2D fallback canvas
 * automatically when WebGL2 is unavailable, `createProgram()` returns `null`, or
 * `webglcontextlost` fires (restoring on `webglcontextrestored`).
 * @param canvas - Primary target `<canvas>`.
 * @param options - Optional motion/2D flags and dynamic `getState` getter.
 * @returns Mounted handle or `null` if neither WebGL2 nor 2D canvas context is available.
 */
export function mountCrystalPrismBar(
  canvas: HTMLCanvasElement,
  options: CrystalPrismOptions = {},
): CrystalPrismHandle | null {
  const getState = typeof options.getState === 'function'
    ? options.getState
    : (): CrystalPrismStateInput => ({ isDark: true, prismStrength: 1 })
  let reduceMotion = Boolean(options.reduceMotion)
  const force2D = Boolean(options.force2D)
  let disposed = false
  const isDisposed = (): boolean => disposed
  const initialDisplay = canvas.style.getPropertyValue('display')
  const initialDisplayPriority = canvas.style.getPropertyPriority('display')

  let pointerClientX = -9999
  let pointerClientY = -9999
  let pointerLocalX = -9999
  let pointerLocalY = -9999
  let rectAge = 0
  let currentProximity = 0
  let targetProximity = 0
  let elapsedTime = 0.25
  let lastCssW = 0
  let lastCssH = 0
  let wakeT = -1
  let hasDrawnFrame = false
  let lastDrawW = -1
  let lastDrawH = -1
  let lastDrawDpr = -1
  let lastDrawDark: boolean | null = null
  let lastDrawStrength = -1
  let lastDrawAccent: CrystalAccentCode = 0
  let lastDrawAmbient = -1
  let lastDrawReduce: boolean | null = null
  let lastDrawHideLock: boolean | null = null
  let lastDrawFillRatio = -1
  let fillSettleSec = 0
  let liquidAccumSec = 0
  let wasLiquidFlow = false
  let wasProximityActive = false
  let wasGlintActive = false
  let wasWaking = false
  let glintAccumSec = 0
  let drawCount = 0
  let skippedCount = 0
  const glintBuf = new Float32Array(4)
  const lastDrawnGlint = new Float32Array(4)

  let cachedW = 0
  let cachedH = 0
  let cachedLeft = 0
  let cachedTop = 0
  let hasOrigin = false
  let fallbackCanvas: HTMLCanvasElement | null = null
  let resizeObserver: ResizeObserver | null = null
  const hasSize = (): boolean => cachedW >= 12 && cachedH >= 10
  const measureSurface = (includeSize: boolean): void => {
    const rect = (fallbackCanvas ?? canvas).getBoundingClientRect()
    if (includeSize) {
      // A hidden canvas's backing pixels are not a CSS size, especially at high DPR.
      cachedW = rect.width
      cachedH = rect.height
    }
    cachedLeft = rect.left
    cachedTop = rect.top
    hasOrigin = rect.width >= 10
    rectAge = 0
  }
  measureSurface(true)
  if (typeof ResizeObserver === 'function') {
    const layout = new Set<Element>()
    if (canvas.parentElement) layout.add(canvas.parentElement)
    for (const selector of ['[data-model-selector-panel]', '[data-tiling-pane]', '[data-testid="conversation-view"]', '[data-conversation-scroll]']) {
      const ancestor = canvas.closest(selector)
      if (ancestor) layout.add(ancestor)
    }
    canvas.ownerDocument.querySelectorAll('[data-testid="sidebar-split"] > div:first-child, [data-testid="aux-pane-split"], .agy-sheet')
      .forEach(element => layout.add(element))
    resizeObserver = new ResizeObserver((entries) => {
      if (disposed) return
      const surface = fallbackCanvas ?? canvas
      const box = entries.find(entry => entry.target === surface)?.contentRect
      if (!box && !entries.some(entry => layout.has(entry.target))) return
      const prevW = cachedW
      const prevH = cachedH
      hasOrigin = false
      if (box) {
        cachedW = box.width
        cachedH = box.height
      } else if (surface.isConnected && !isPrismMotionSuspended(canvas.ownerDocument)) {
        // A parent box can move the track, but its dimensions never size the canvas.
        measureSurface(true)
      }
      if (cachedW === prevW && cachedH === prevH) return
      if (!hasSize()) {
        hasDrawnFrame = false
        return
      }
      // The owner may already have retired its frame subscription. Paint this
      // surface once without advancing the glints, wake or fill-settle clock.
      if (surface.isConnected && !isPrismMotionSuspended(canvas.ownerDocument) && options.canPaintOnResize?.() !== false) {
        renderFrame(0)
      }
    })
    try {
      resizeObserver.observe(canvas)
    } catch {
      resizeObserver.disconnect()
      resizeObserver = null
    }
    for (const element of layout) {
      try { resizeObserver?.observe(element) } catch { /* Optional layout hint. */ }
    }
  }

  let rendererMode: 'webgl2' | '2d' = '2d'
  let glState: CrystalGlState | null = null
  let ctx2d: CanvasRenderingContext2D | null = null
  let contextLost = false
  const hasRenderer = (): boolean => glState !== null || ctx2d !== null

  const initWebGL2 = (gl: WebGL2RenderingContext): CrystalGlState | null => {
    const prog = compileCrystalProgram(gl)
    if (prog === null) return null
    let buf: WebGLBuffer | null = null
    try {
      const rawBuffer: unknown = gl.createBuffer()
      buf = rawBuffer as WebGLBuffer | null
      if (buf === null) {
        releaseCrystalGlObjects(gl, prog, null)
        return null
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buf)
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
      gl.enableVertexAttribArray(0)
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
      const uloc = (name: string): WebGLUniformLocation | null => gl.getUniformLocation(prog, name)
      return {
        gl,
        prog,
        buf,
        u: {
          res: uloc('u_res'),
          dpr: uloc('u_dpr'),
          time: uloc('u_time'),
          dark: uloc('u_dark'),
          pointer: uloc('u_pointer'),
          proximity: uloc('u_proximity'),
          reduce: uloc('u_reduce'),
          glints: uloc('u_glints'),
          glintU: uloc('u_glintU'),
          glintV: uloc('u_glintV'),
          wake: uloc('u_wake'),
          accent: uloc('u_accent'),
          ambient: uloc('u_ambient'),
          sp: [uloc('u_sp0'), uloc('u_sp1'), uloc('u_sp2'), uloc('u_sp3')],
        },
      }
    } catch {
      // Failed context setup owns its partial program and buffer until released.
      releaseCrystalGlObjects(gl, prog, buf)
      return null
    }
  }

  const read2DContext = (target: HTMLCanvasElement): CanvasRenderingContext2D | null => {
    try {
      return target.getContext('2d')
    } catch {
      // A context-bound or unavailable canvas may reject 2D acquisition.
      return null
    }
  }

  const ensureSibling2DContext = (): CanvasRenderingContext2D | null => {
    if (ctx2d !== null) return ctx2d
    const direct = read2DContext(canvas)
    if (direct !== null) {
      ctx2d = direct
      return direct
    }
    const parent = canvas.parentElement
    if (parent !== null) {
      const sibling = canvas.ownerDocument.createElement('canvas')
      sibling.className = canvas.className
      sibling.setAttribute('aria-hidden', 'true')
      sibling.setAttribute('data-orch-crystal-fallback', '1')
      const next = read2DContext(sibling)
      if (next === null) {
        sibling.width = 0
        sibling.height = 0
        return null
      }
      parent.insertBefore(sibling, canvas.nextSibling)
      canvas.style.display = 'none'
      fallbackCanvas = sibling
      hasOrigin = false
      ctx2d = next
      resizeObserver?.unobserve(canvas)
      resizeObserver?.observe(sibling)
      return ctx2d
    }
    return null
  }

  const removeSibling2D = (): void => {
    if (fallbackCanvas !== null) {
      resizeObserver?.unobserve(fallbackCanvas)
      fallbackCanvas.width = 0
      fallbackCanvas.height = 0
      fallbackCanvas.remove()
      fallbackCanvas = null
      hasOrigin = false
      ctx2d = null
      canvas.style.setProperty('display', initialDisplay, initialDisplayPriority)
      if (!disposed) {
        measureSurface(true)
        resizeObserver?.observe(canvas)
      }
    }
  }

  const onContextLost = (e: Event): void => {
    if (disposed || force2D) return
    e.preventDefault()
    contextLost = true
    glState = null
    rendererMode = '2d'
    ensureSibling2DContext()
    hasDrawnFrame = false
  }

  const onContextRestored = (): void => {
    if (disposed || force2D || glState !== null) return
    try {
      const { mode } = readPrismPerformanceCaps(canvas.ownerDocument)
      const gl = canvas.getContext('webgl2', {
        alpha: true,
        antialias: mode === 'quality',
        premultipliedAlpha: true,
        preserveDrawingBuffer: false,
        powerPreference: mode === 'performance' ? 'low-power' : 'default',
      })
      glState = gl === null ? null : initWebGL2(gl)
    } catch {
      // A failed browser restoration retains the working 2D fallback.
      glState = null
    }
    contextLost = glState === null
    rendererMode = glState === null ? '2d' : 'webgl2'
    if (glState === null) {
      ensureSibling2DContext()
    } else {
      removeSibling2D()
    }
    hasDrawnFrame = false
  }

  const dispose = (): void => {
    if (disposed) return
    disposed = true
    const observer = resizeObserver
    resizeObserver = null
    try {
      observer?.disconnect()
    } catch {
      // Observer teardown must not skip canvas or GL cleanup.
    }
    canvas.removeEventListener('webglcontextlost', onContextLost)
    canvas.removeEventListener('webglcontextrestored', onContextRestored)
    canvas.ownerDocument.defaultView?.removeEventListener('ag-prism-composer-geom-dirty', invalidateGeometry)
    removeSibling2D()
    const previous = glState
    glState = null
    ctx2d = null
    if (previous !== null) {
      releaseCrystalGlObjects(previous.gl, previous.prog, previous.buf)
      try {
        previous.gl.getExtension('WEBGL_lose_context')?.loseContext()
      } catch {
        // Explicit context loss can be unavailable during browser teardown.
      }
    }
    canvas.width = 0
    canvas.height = 0
    cachedW = cachedH = lastCssW = lastCssH = 0
    currentProximity = targetProximity = 0
    wakeT = -1
  }

  if (force2D) ensureSibling2DContext()
  else onContextRestored()
  if (!hasRenderer()) {
    dispose()
    return null
  }

  canvas.addEventListener('webglcontextlost', onContextLost)
  canvas.addEventListener('webglcontextrestored', onContextRestored)

  const syncPointerFromRect = (): void => {
    if (pointerClientX < -2000 || pointerClientY < -2000) {
      pointerLocalX = -9999
      pointerLocalY = -9999
      return
    }
    if (!hasOrigin || rectAge >= POINTER_RECT_TTL_SEC) measureSurface(resizeObserver === null)
    pointerLocalX = hasOrigin ? pointerClientX - cachedLeft : -9999
    pointerLocalY = hasOrigin ? pointerClientY - cachedTop : -9999
  }

  function invalidateGeometry(): void {
    if (disposed) return
    hasOrigin = false
    syncPointerFromRect()
    hasDrawnFrame = false
  }
  canvas.ownerDocument.defaultView?.addEventListener('ag-prism-composer-geom-dirty', invalidateGeometry)

  const step = (dtSec = 0.016): boolean => renderFrame(clamp(dtSec || 0.016, 0.001, 0.08))

  function renderFrame(dt: number): boolean {
    if (isDisposed() || !hasRenderer()) return false
    if (!reduceMotion) {
      elapsedTime += dt
    }

    if (resizeObserver === null) measureSurface(true)
    if (!hasSize()) return false

    if (pointerClientX > -2000 && pointerClientY > -2000) {
      rectAge += dt
      syncPointerFromRect()
    }

    const cssW = Math.round(cachedW * 10) / 10
    const cssH = Math.round(cachedH * 10) / 10
    const st = getState(cssW)
    if (disposed) return false
    if (st.reduceMotion !== undefined) {
      reduceMotion = st.reduceMotion
    }
    const isDark = st.isDark !== false
    const hideLock = Boolean(st.hideLock)
    const fillRatio = hideLock ? clamp(st.fillRatio ?? 1, 0, 1) : -1
    const fillChanged = Math.abs(fillRatio - lastDrawFillRatio) > 0.0008
    // Resizing changes the normalized 14px inset even for a stationary knob.
    // Only a moving split on the same surface needs a settling interval.
    if (reduceMotion || cssW !== lastDrawW) {
      fillSettleSec = 0
    } else if (fillChanged && hasDrawnFrame) {
      fillSettleSec = 0.24
    } else if (fillSettleSec > 0) {
      fillSettleSec = Math.max(0, fillSettleSec - dt)
    }
    const ambientVal = clamp(st.ambientIntensity ?? 1, 0, 1)
    const strengthRaw = clamp(st.prismStrength ?? 1, 0, 1)
    const prismStrengthVal = clamp(strengthRaw * ambientVal, 0, 1)
    const accentCode = resolveCrystalAccentCode(st.accentTone ?? st.spectrum ?? 'default')
    lastCssW = cssW
    lastCssH = cssH

    // Reuse the surface origin and current moving split. No per-frame knob layout reads.
    if (options.onKnobPointer && hideLock) {
      const x = pointerLocalX - fillRatio * cssW
      const y = pointerLocalY - cssH / 2
      if (!reduceMotion && ambientVal > 0.001 && x * x + y * y <= 56 * 56) options.onKnobPointer(x, y)
      else options.onKnobPointer(-9999, -9999)
    }

    targetProximity =
      !reduceMotion && ambientVal > 0.001 && pointerLocalX > -2000
        ? computeProximityFactor(pointerLocalX, pointerLocalY, cssW, cssH, PROXIMITY_RADIUS_PX) * prismStrengthVal
        : 0
    if (reduceMotion || ambientVal <= 0.001) {
      currentProximity = 0
    } else {
      const tau = targetProximity > currentProximity ? PROXIMITY_ATTACK_SEC : PROXIMITY_RELEASE_SEC
      currentProximity += (targetProximity - currentProximity) * (1 - Math.exp(-dt / tau))
      if (Math.abs(targetProximity - currentProximity) < 0.001) {
        currentProximity = targetProximity
      }
    }

    // Crystal caps even quality mode at 1.5, independently of the owner's frame rate.
    const { maxDpr } = readPrismPerformanceCaps(canvas.ownerDocument)
    const dpr = Math.min(1.5, maxDpr, canvas.ownerDocument.defaultView?.devicePixelRatio || 1)
    const targetW = Math.max(4, Math.round(cssW * dpr))
    const targetH = Math.max(4, Math.round(cssH * dpr))

    const glintMotionOff = reduceMotion || ambientVal <= 0.001
    fillGlintIntensities(elapsedTime, glintMotionOff, glintBuf)
    if (ambientVal <= 0.001) {
      glintBuf.fill(0)
    }

    let wakeU = 0
    let wakeAmp = 0
    if (wakeT >= 0) {
      if (glintMotionOff) {
        wakeT = -1
      } else {
        wakeT += dt
        const p = wakeT / WAKE_DURATION_SEC
        if (p >= 1) {
          wakeT = -1
        } else {
          const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2
          wakeU = -0.1 + 1.2 * eased
          wakeAmp = Math.pow(Math.sin(Math.PI * p), 0.6) * ambientVal
          for (const [i, anchor] of GLINT_ANCHORS.entries()) {
            const d = wakeU - anchor.u
            const boost = Math.exp(-(d * d) / 0.006) * 0.95
            if (boost > atNum(glintBuf, i)) glintBuf[i] = boost
          }
        }
      }
    }

    const maxGlint = Math.max(atNum(glintBuf, 0), atNum(glintBuf, 1), atNum(glintBuf, 2), atNum(glintBuf, 3))
    let maxGlintDelta = 0
    for (let i = 0; i < 4; i += 1) {
      const gd = Math.abs(atNum(glintBuf, i) - atNum(lastDrawnGlint, i))
      if (gd > maxGlintDelta) maxGlintDelta = gd
    }
    glintAccumSec += dt
    liquidAccumSec += dt
    const proximityActive = currentProximity > 0.001
    // Only the shader animates its liquid boundary with u_time. The 2D
    // fallback paints a static split and can sleep once the glints settle.
    const liquidFlowActive = glState !== null && !contextLost && hideLock && !glintMotionOff && fillRatio >= 0 && fillRatio < 0.985
    const liquidDirty = liquidFlowActive && liquidAccumSec >= 0.036
    const glintVisible = !glintMotionOff && maxGlint > 0.015
    const glintDirty =
      !glintMotionOff
      && ((glintVisible && maxGlintDelta > 0.012 && glintAccumSec >= 0.030) || (!glintVisible && wasGlintActive))
    const wakingNow = wakeT >= 0 && wakeAmp > 0.001
    const drawTargetCanvas = fallbackCanvas ?? canvas
    const paramsChanged =
      !hasDrawnFrame
      || drawTargetCanvas.width !== targetW
      || drawTargetCanvas.height !== targetH
      || cssW !== lastDrawW
      || cssH !== lastDrawH
      || dpr !== lastDrawDpr
      || isDark !== lastDrawDark
      || accentCode !== lastDrawAccent
      || reduceMotion !== lastDrawReduce
      || hideLock !== lastDrawHideLock
      || fillChanged
      || Math.abs(ambientVal - lastDrawAmbient) > 0.002
      || Math.abs(prismStrengthVal - lastDrawStrength) > 0.002

    const needsRender =
      paramsChanged
      || proximityActive
      || wasProximityActive
      || glintDirty
      || liquidDirty
      || wakingNow
      || wasWaking

    if (!needsRender) {
      skippedCount += 1
      return false
    }

    if (drawTargetCanvas.width !== targetW || drawTargetCanvas.height !== targetH) {
      drawTargetCanvas.width = targetW
      drawTargetCanvas.height = targetH
    }

    if (glState !== null && !contextLost) {
      const { gl, prog, u } = glState
      gl.viewport(0, 0, targetW, targetH)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.useProgram(prog)

      gl.uniform2f(u.res, cssW, cssH)
      gl.uniform1f(u.dpr, dpr)
      gl.uniform1f(u.time, elapsedTime)
      gl.uniform1f(u.dark, isDark ? 1.0 : 0.0)
      if (pointerLocalX > -2000) {
        gl.uniform2f(u.pointer, pointerLocalX - cssW * 0.5, cssH * 0.5 - pointerLocalY)
      } else {
        gl.uniform2f(u.pointer, -9999, -9999)
      }
      gl.uniform1f(u.proximity, currentProximity)
      gl.uniform1f(u.reduce, hideLock ? (reduceMotion ? 4.0 : 2.0) + fillRatio : (reduceMotion ? 1.0 : 0.0))
      gl.uniform4f(u.glints, atNum(glintBuf, 0), atNum(glintBuf, 1), atNum(glintBuf, 2), atNum(glintBuf, 3))
      gl.uniform4f(
        u.glintU,
        GLINT_ANCHORS[0].u,
        GLINT_ANCHORS[1].u,
        GLINT_ANCHORS[2].u,
        GLINT_ANCHORS[3].u,
      )
      gl.uniform4f(
        u.glintV,
        GLINT_ANCHORS[0].v,
        GLINT_ANCHORS[1].v,
        GLINT_ANCHORS[2].v,
        GLINT_ANCHORS[3].v,
      )
      gl.uniform2f(u.wake, wakeU, wakeAmp)
      gl.uniform1f(u.accent, accentCode)
      gl.uniform1f(u.ambient, ambientVal)
      const spectrum = GL_SPECTRA[accentCode]
      if (typeof gl.uniform3f === 'function') {
        for (let i = 0; i < spectrum.length; i++) {
          const [r, g, b] = spectrum[i]
          gl.uniform3f(u.sp[i], r, g, b)
        }
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    } else if (ctx2d !== null) {
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx2d.clearRect(0, 0, cssW, cssH)
      const localCorner =
        pointerLocalX > -2000 ? { x: pointerLocalX, y: pointerLocalY } : { x: -9999, y: -9999 }
      drawFallback2D(
        ctx2d,
        cssW,
        cssH,
        isDark,
        localCorner,
        currentProximity,
        glintBuf,
        wakeU,
        wakeAmp,
        accentCode,
        ambientVal,
        fillRatio,
      )
      if (!hideLock) drawLaserEtchedLock(ctx2d, cssW, cssH, isDark, currentProximity)
    }

    hasDrawnFrame = true
    lastDrawW = cssW
    lastDrawH = cssH
    lastDrawDpr = dpr
    lastDrawDark = isDark
    lastDrawStrength = prismStrengthVal
    lastDrawAccent = accentCode
    lastDrawAmbient = ambientVal
    lastDrawReduce = reduceMotion
    lastDrawHideLock = hideLock
    lastDrawFillRatio = fillRatio
    wasProximityActive = proximityActive
    wasGlintActive = glintVisible
    wasLiquidFlow = liquidFlowActive
    wasWaking = wakingNow
    glintAccumSec = 0
    liquidAccumSec = 0
    for (let i = 0; i < 4; i += 1) {
      lastDrawnGlint[i] = atNum(glintBuf, i)
    }
    drawCount += 1
    return true
  }

  const isIdle = (): boolean => {
    if (disposed || !hasRenderer() || (resizeObserver !== null && !hasSize())) return true
    if (!hasDrawnFrame || wakeT >= 0 || fillSettleSec > 0 || currentProximity > 0.001 || targetProximity > 0.001) {
      return false
    }
    if (reduceMotion || lastDrawAmbient <= 0.001) return true
    if (wasLiquidFlow) return false
    fillGlintIntensities(elapsedTime, false, glintBuf)
    return Math.max(atNum(glintBuf, 0), atNum(glintBuf, 1), atNum(glintBuf, 2), atNum(glintBuf, 3)) <= 0.015
  }

  return {
    step,
    isIdle,
    isMotionHot: () => !disposed && hasRenderer() && (wakeT >= 0 || fillSettleSec > 0
      || currentProximity > 0.001 || targetProximity > 0.001 || wasProximityActive || wasWaking || wasLiquidFlow),
    setReduceMotion(flag: boolean) {
      if (disposed) return
      const next = flag
      if (reduceMotion !== next) {
        reduceMotion = next
        if (next) {
          wakeT = -1
          currentProximity = 0
          targetProximity = 0
        }
        hasDrawnFrame = false
      }
    },
    invalidate() {
      if (disposed) return
      hasDrawnFrame = false
    },
    invalidateGeometry,
    setPointerClient(clientX: number, clientY: number) {
      if (disposed) return
      pointerClientX = Number.isFinite(clientX) ? clientX : -9999
      pointerClientY = Number.isFinite(clientY) ? clientY : -9999
      syncPointerFromRect()
      // Suspension cancels the next frame, so clear the CSS highlight now.
      if (pointerLocalX < -2000 || pointerLocalY < -2000) options.onKnobPointer?.(-9999, -9999)
    },
    wake() {
      if (disposed || reduceMotion) return
      wakeT = 0
    },
    getDebugState(): CrystalPrismDebugState {
      if (!disposed) fillGlintIntensities(elapsedTime, reduceMotion, glintBuf)
      let active = 0
      for (let i = 0; i < 4; i += 1) {
        if (!disposed && atNum(glintBuf, i) > 0.05) active += 1
      }
      return {
        rendererMode,
        zeroCopy: !disposed && rendererMode === 'webgl2',
        width: lastCssW,
        height: lastCssH,
        proximityFactor: Math.round(currentProximity * 1000) / 1000,
        dispersionActive: currentProximity > 0.05 && lastDrawAccent !== 5,
        accentCode: lastDrawAccent,
        ambientIntensity: lastDrawAmbient >= 0 ? lastDrawAmbient : 1,
        reduceMotion,
        activeGlints: active,
        waking: wakeT >= 0,
        idle: isIdle(),
        drawCount,
        skippedCount,
      }
    },
    dispose,
  }
}
