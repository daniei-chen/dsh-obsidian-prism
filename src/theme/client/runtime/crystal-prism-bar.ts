/**
 * Cut-Crystal Voronoi bar & effort track optics (Feature #18, ported from
 * Obsidian Prism `crystal-prism-core.js` with R2 zero-crab compliance and
 * sibling-2D fallback canvas when WebGL2 fails or `webglcontextlost` fires).
 */

/** Pointer proximity radius around the crystal bar in CSS pixels. */
export const PROXIMITY_RADIUS_PX = 105

const PROXIMITY_ATTACK_SEC = 0.045
const PROXIMITY_RELEASE_SEC = 0.28
const WAKE_DURATION_SEC = 0.7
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
  getState?: (() => CrystalPrismStateInput) | undefined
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
  if (k === 'warm' || k === 'alabaster') return 1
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
  const t = Math.max(0, timeSec)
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
  const t = Math.max(0, timeSec)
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

void facetVoronoi(vec2 p, out vec2 cellId, out vec2 nbId, out vec2 edgeN, out float edgeD) {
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
  cellId = n + mg;
  nbId = cellId;
  edgeN = vec2(1.0, 0.0);
  edgeD = 8.0;
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      vec2 g = mg + vec2(float(i), float(j));
      vec2 o = 0.12 + 0.76 * hash22(n + g);
      vec2 r = g + o - f;
      vec2 dr = r - mr;
      if (dot(dr, dr) > 0.00001) {
        vec2 nn = normalize(dr);
        float d = dot(0.5 * (mr + r), nn);
        if (d < edgeD) { edgeD = d; edgeN = nn; nbId = n + g; }
      }
    }
  }
}

float sdCapsuleBox(vec2 p, vec2 halfSize, float radius) {
  vec2 q = abs(p) - (halfSize - vec2(radius));
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

float etchedLockMask(vec2 q, float halfStroke, float aa) {
  float dBody = abs(sdCapsuleBox(q - vec2(0.0, -2.65), vec2(3.6, 2.45), 1.2)) - halfStroke;
  vec2 qs = q - vec2(0.0, 1.5);
  float dShackle = (qs.y >= 0.0 ? abs(length(qs) - 2.25) : length(vec2(abs(qs.x) - 2.25, max(0.0, -0.2 - q.y)))) - halfStroke;
  float dKey = length(q - vec2(0.0, -2.55)) - 0.75;
  return 1.0 - smoothstep(-aa, aa, min(min(dBody, dShackle), dKey));
}

vec3 cauchySpectrum(float t, float accent) {
  float u = clamp(t, 0.0, 1.0);
  if (accent > 4.5) {
    return mix(vec3(0.760, 0.800, 0.865), vec3(0.975, 0.985, 1.010), u);
  }
  vec3 c0 = vec3(0.298, 0.553, 0.965);
  vec3 c1 = vec3(0.608, 0.447, 0.796);
  vec3 c2 = vec3(0.851, 0.396, 0.439);
  vec3 c3 = vec3(0.949, 0.722, 0.294);
  if (accent > 3.5) {
    c0 = vec3(0.706, 0.325, 0.035);
    c1 = vec3(0.851, 0.467, 0.024);
    c2 = vec3(0.949, 0.722, 0.294);
    c3 = vec3(0.992, 0.902, 0.541);
  } else if (accent > 2.5) {
    c0 = vec3(0.427, 0.157, 0.851);
    c1 = vec3(0.545, 0.361, 0.965);
    c2 = vec3(0.647, 0.541, 0.973);
    c3 = vec3(0.867, 0.839, 0.996);
  } else if (accent > 1.5) {
    c0 = vec3(0.114, 0.306, 0.847);
    c1 = vec3(0.192, 0.525, 1.000);
    c2 = vec3(0.361, 0.776, 0.988);
    c3 = vec3(0.549, 0.878, 1.000);
  } else if (accent > 0.5) {
    c0 = vec3(0.761, 0.349, 0.204);
    c1 = vec3(0.851, 0.467, 0.341);
    c2 = vec3(0.898, 0.576, 0.467);
    c3 = vec3(0.965, 0.741, 0.376);
  }
  float s = u * 3.0;
  if (s < 1.0) return mix(c0, c1, s);
  if (s < 2.0) return mix(c1, c2, s - 1.0);
  return mix(c2, c3, s - 2.0);
}

vec3 iceRamp(float l, float isDark) {
  vec3 abyss = isDark > 0.5 ? vec3(0.036, 0.036, 0.044) : vec3(0.25, 0.28, 0.34);
  vec3 steel = isDark > 0.5 ? vec3(0.38, 0.43, 0.53) : vec3(0.63, 0.69, 0.78);
  vec3 ice   = isDark > 0.5 ? vec3(0.84, 0.88, 0.95) : vec3(0.90, 0.93, 0.975);
  vec3 white = vec3(1.02, 1.03, 1.05);
  l = clamp(l, 0.0, 1.2);
  if (l < 0.42) return mix(abyss, steel, smoothstep(0.0, 0.42, l));
  if (l < 0.85) return mix(steel, ice, smoothstep(0.42, 0.85, l));
  return mix(ice, white, clamp((l - 0.85) / 0.35, 0.0, 1.0));
}

void main() {
  vec2 cssRes = max(u_res, vec2(4.0));
  vec2 px = (vUv - 0.5) * cssRes;
  vec2 halfSize = cssRes * 0.5;
  float capR = min(halfSize.x, halfSize.y);
  float dpr = max(1.0, u_dpr);
  float isDark = u_dark;

  float sdf = sdCapsuleBox(px, halfSize, capR);
  float alphaMask = clamp(0.5 - sdf * dpr, 0.0, 1.0);
  if (alphaMask < 0.002) {
    fragColor = vec4(0.0);
    return;
  }
  float rimD = max(0.0, -sdf);

  float ch = cssRes.y * 0.66;
  float cw = ch * 2.2;
  float sh = 0.38;
  vec2 gp = vec2(px.x / cw + (px.y / ch) * sh, px.y / ch) + vec2(3.17, 1.41);
  vec2 cellId; vec2 nbId; vec2 edgeNg; float edgeDg;
  facetVoronoi(gp, cellId, nbId, edgeNg, edgeDg);
  vec2 edgeNpx = vec2(edgeNg.x / cw, edgeNg.x * sh / ch + edgeNg.y / ch);
  float edgeScale = max(length(edgeNpx), 1e-5);
  float pxD = edgeDg / edgeScale;
  vec2 nE = edgeNpx / edgeScale;

  float h1 = hash21(cellId);
  float h2 = hash21(cellId + vec2(17.3, 9.1));
  float h3 = hash21(cellId + vec2(5.7, 31.4));

  float yN = clamp(px.y / max(1.0, halfSize.y), -1.0, 1.0);
  float cylEnd = clamp((abs(px.x) - (halfSize.x - capR)) / max(1.0, capR), 0.0, 1.0);
  vec3 Nrod = vec3(sign(px.x) * cylEnd * 0.55, yN * 0.62, 1.0);
  vec2 tilt = vec2((h1 - 0.5) * 1.10, (h2 - 0.5) * 0.70);
  vec3 N = normalize(Nrod + vec3(tilt, 0.0));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 Lk = normalize(vec3(-0.38, 0.62, 0.68));
  vec3 Hk = normalize(Lk + V);
  vec3 refrDir = refract(-V, N, 1.0 / 1.54);

  float crown = smoothstep(-0.20, 0.80, yN);
  float pav = smoothstep(-0.15, -0.95, yN);
  float facing = dot(N, Lk);
  float lit = clamp((facing - 0.62) * 2.6, -1.0, 1.0);

  float interior = sin((px.x + refrDir.x * 42.0) * 0.040 + (px.y + refrDir.y * 30.0) * 0.11 + 1.3);
  float lum = 0.48 + 0.34 * crown + 0.30 * lit + 0.09 * interior - 0.10 * pav;
  float crownBand = exp(-pow((yN - 0.58) / 0.20, 2.0));
  lum += crownBand * (0.20 + 0.12 * lit);

  float tirSel = smoothstep(0.50, 0.85, h3) * smoothstep(0.15, -0.35, lit + 0.2 * crown);
  float tir = clamp(pav * (0.30 + 0.75 * tirSel), 0.0, 1.0);
  lum = mix(lum, lum * 0.10, tir * (isDark > 0.5 ? 0.92 : 0.70));

  vec3 col = iceRamp(lum, isDark);
  float clearZone = (1.0 - crown) * (1.0 - pav) * smoothstep(0.30, 0.70, lum);
  vec3 clearTint = u_accent > 4.5
    ? vec3(0.84, 0.87, 0.92)
    : (u_accent > 0.5 ? mix(vec3(0.82, 0.85, 0.90), cauchySpectrum(0.55, u_accent), 0.55) : vec3(0.72, 0.82, 0.97));
  col = mix(col, clearTint * (0.55 + 0.5 * lum), clearZone * (isDark > 0.5 ? 0.22 : 0.16) * (0.35 + 0.65 * u_ambient));

  float facetSpec = pow(max(dot(N, Hk), 0.0), 38.0);
  col += vec3(0.92, 0.95, 1.0) * facetSpec * (isDark > 0.5 ? 0.55 : 0.35);

  if (u_ambient > 0.01) {
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      float cx = (k == 0 ? 0.27 : (k == 1 ? 0.555 : 0.775)) - 0.5;
      float strength = (k == 0 ? 1.0 : (k == 1 ? 0.78 : 0.56)) * u_ambient;
      float d = (px.x + refrDir.x * 16.0) - cx * cssRes.x - px.y * (0.80 + 0.12 * fk);
      float band = exp(-d * d / 4.5);
      float vfade = 1.0 - smoothstep(0.55, 0.95, abs(yN));
      vec3 tint = u_accent > 4.5
        ? vec3(0.86, 0.89, 0.94)
        : (u_accent > 0.5
          ? cauchySpectrum(d < 0.0 ? 0.28 : 0.72, u_accent)
          : (d < 0.0 ? vec3(0.50, 0.68, 1.00) : vec3(0.68, 0.58, 0.98)));
      col = mix(col, tint * (0.62 + 0.40 * clamp(lum, 0.0, 1.0)), 0.15 * band * vfade * strength);
      col += vec3(0.86, 0.90, 0.98) * exp(-d * d / 0.45) * vfade * strength * 0.10;
    }
  }

  vec3 Nb = normalize(vec3(nE * 0.45, 0.89) + vec3(Nrod.xy * 0.12, 0.0));
  float ridgeSpec = pow(max(dot(Nb, Hk), 0.0), 12.0);
  float fresMacro = 0.55 + 0.45 * pow(abs(yN), 2.0);
  float edgeHash = hash21(cellId + nbId);
  float edgeGain = mix(0.18, 1.0, step(0.32, edgeHash));
  float aaPx = 0.6 / dpr;
  float blade = 1.0 - smoothstep(0.9 - aaPx, 0.9 + aaPx, pxD);
  float hair = 1.0 - smoothstep(0.0, 0.55 + aaPx, pxD);
  col += vec3(0.96, 0.98, 1.0) * blade * ridgeSpec * edgeGain * fresMacro * (isDark > 0.5 ? 1.55 : 1.10);
  col *= 1.0 - hair * (1.0 - ridgeSpec) * edgeGain * (isDark > 0.5 ? 0.20 : 0.12);

  if (u_proximity > 0.004) {
    vec2 dp = px - u_pointer;
    float spotR = max(cssRes.y * 3.0, 84.0);
    float spot = pow(1.0 - smoothstep(0.0, spotR, length(dp * vec2(0.85, 1.2))), 1.5);
    float react = u_proximity * (0.22 + 0.78 * spot);
    vec3 Lp = normalize(vec3(-dp, capR * 2.6));
    vec3 Hp = normalize(Lp + V);

    float pSpec = pow(max(dot(N, Hp), 0.0), 26.0);
    col += vec3(0.94, 0.97, 1.0) * (pSpec * 0.42 + spot * 0.10) * react;

    float fireT = fract(h1 * 1.7 + dot(N.xy, Lp.xy) * 1.4 + 0.2);
    float fireMask = smoothstep(0.60, 0.95, dot(N, Lp)) * (0.30 + 0.70 * h2);
    vec3 fire = cauchySpectrum(fireT, u_accent);
    float fireAmt = u_accent > 4.5 ? 0.18 : 0.38;
    col = mix(col, col * mix(vec3(1.0), fire * 1.55, 0.40), fireMask * react * fireAmt);

    float eLit = pow(max(dot(Nb, Hp), 0.0), 9.0) * edgeGain;
    float fringeT = (pxD - 0.55) / 2.2;
    float fringeMask = smoothstep(0.0, 0.12, fringeT) * (1.0 - smoothstep(0.82, 1.0, fringeT));
    float dispScale = u_accent > 4.5 ? 0.25 : 1.0;
    col += cauchySpectrum(fringeT, u_accent) * fringeMask * eLit * react * dispScale * (0.6 + 0.8 * spot) * (isDark > 0.5 ? 1.70 : 1.25);
    col += vec3(1.0) * blade * eLit * react * 0.55;
  }

  for (int i = 0; i < 4; i++) {
    float gi = u_glints[i] * u_ambient;
    if (gi > 0.01) {
      vec2 anchor = vec2((u_glintU[i] - 0.5) * cssRes.x, (0.5 - u_glintV[i]) * cssRes.y);
      vec2 g = px - anchor;
      float cs = 0.956, sn = 0.292;
      vec2 rg = vec2(g.x * cs - g.y * sn, g.x * sn + g.y * cs);
      float sx = abs(rg.x);
      float sy = abs(rg.y);
      float spikeX = exp(-rg.y * rg.y * 2.4) * exp(-sx * 0.24);
      float spikeY = exp(-rg.x * rg.x * 2.4) * exp(-sy * 0.40);
      float core = exp(-dot(g, g) * 0.42) + exp(-length(g) * 0.55) * 0.30;
      float tipMix = u_accent > 4.5 ? 0.0 : 0.70;
      vec3 tipX = mix(vec3(1.0), cauchySpectrum(fract(sx * 0.085 + float(i) * 0.23), u_accent) * 1.25, smoothstep(2.5, 7.0, sx) * tipMix);
      vec3 tipY = mix(vec3(1.0), cauchySpectrum(fract(sy * 0.120 + float(i) * 0.31), u_accent) * 1.25, smoothstep(2.0, 5.0, sy) * tipMix);
      vec3 star = vec3(0.96, 0.98, 1.0) * core * 1.20 + tipX * spikeX * 0.78 + tipY * spikeY * 0.62;
      col += star * gi * (isDark > 0.5 ? 1.15 : 0.80);
    }
  }

  if (u_wake.y > 0.001) {
    float sxPos = (u_wake.x - 0.5) * cssRes.x;
    float d = px.x - sxPos - px.y * 0.55;
    float sweep = exp(-d * d / 60.0) * 0.55 + exp(-d * d / 1.6) * 0.80;
    col += vec3(0.90, 0.95, 1.0) * sweep * u_wake.y;
  }

  vec2 rimN = normalize(vec2(sign(px.x) * max(0.0, abs(px.x) - (halfSize.x - capR)), px.y) + vec2(0.0001));
  float rimLit = 0.20 + 0.80 * smoothstep(-0.3, 0.85, dot(rimN, normalize(Lk.xy)));
  float wallShade = 1.0 - smoothstep(0.0, 3.2, rimD);
  float rimLine = 1.0 - smoothstep(0.9, 1.9, rimD);
  if (isDark > 0.5) {
    col *= 1.0 - wallShade * 0.38;
    col += vec3(0.90, 0.94, 1.0) * rimLine * rimLit * 0.55;
  } else {
    col *= 1.0 - wallShade * 0.20;
    col += vec3(1.0) * (1.0 - smoothstep(1.0, 2.2, rimD)) * smoothstep(0.6, 1.1, rimD) * rimLit * 0.40;
    float tiLine = 1.0 - smoothstep(0.8 - aaPx, 0.8 + aaPx, rimD);
    col = mix(col, vec3(0.47, 0.52, 0.59), tiLine * 0.88);
  }

  if (u_reduce > 1.5) {
    float fillU = clamp(u_reduce > 3.5 ? (u_reduce - 4.0) : (u_reduce - 2.0), 0.0, 1.0);
    float actMask = 1.0 - smoothstep(fillU - 0.012, fillU + 0.012, vUv.x);
    vec3 specTint = u_accent > 4.5
      ? vec3(0.90, 0.95, 1.0)
      : cauchySpectrum(clamp(vUv.x * 0.82 + 0.08, 0.0, 1.0), u_accent);

    float topShadow = smoothstep(0.14, 0.96, yN);
    float wallShadow = 1.0 - smoothstep(0.0, 5.2, rimD);
    float botBevel = exp(-pow((yN + 0.86) / 0.14, 2.0));
    float knobCast = exp(-pow(max(0.0, vUv.x - fillU) / 0.065, 2.0));
    float bedWire = (1.0 - smoothstep(0.0, 1.15 + aaPx, pxD)) * (0.30 + 0.50 * edgeGain);
    float tLiq = u_reduce > 3.5 ? 0.0 : u_time * 0.65;
    float w1 = sin(px.x * 0.056 - tLiq * 1.15 + sin(px.y * 0.16 + tLiq * 0.72) * 1.35);
    float w2 = sin(px.x * 0.094 + px.y * 0.13 + tLiq * 0.84 + h1 * 1.5);
    float liqFlow = 0.5 + 0.5 * (w1 * 0.58 + w2 * 0.42);
    float liqCaustic = pow(clamp(liqFlow, 0.0, 1.0), 2.8);
    float liqBand = exp(-pow((yN + 0.10 - 0.16 * sin(px.x * 0.044 - tLiq)) / 0.48, 2.0));
    float liqAmp = (0.32 + 0.68 * u_ambient);
    vec3 liqTint = mix(vec3(0.36, 0.52, 0.82), specTint, u_accent > 4.5 ? 0.15 : 0.42);
    vec3 grooveCol;
    if (isDark > 0.5) {
      grooveCol = mix(vec3(0.092, 0.108, 0.152), vec3(0.040, 0.048, 0.072), topShadow * 0.86);
      grooveCol += vec3(0.030, 0.036, 0.054) * (h1 - 0.5);
      grooveCol += vec3(0.28, 0.36, 0.52) * bedWire * (0.20 + 0.24 * liqFlow) * (1.0 - topShadow * 0.45);
      grooveCol += liqTint * (liqCaustic * 0.22 + liqFlow * 0.07) * liqBand * liqAmp;
      grooveCol *= 1.0 - wallShadow * 0.48;
      grooveCol *= 1.0 - knobCast * 0.52;
      grooveCol += vec3(0.28, 0.35, 0.48) * botBevel * 0.24 * (1.0 - knobCast * 0.68);
    } else {
      grooveCol = mix(vec3(0.75, 0.79, 0.87), vec3(0.58, 0.64, 0.74), topShadow * 0.78);
      grooveCol += vec3(0.035) * (h1 - 0.5);
      grooveCol -= vec3(0.10, 0.12, 0.16) * bedWire * 0.24;
      grooveCol += mix(vec3(0.88, 0.94, 1.0), liqTint, 0.35) * liqCaustic * liqBand * 0.18 * liqAmp;
      grooveCol *= 1.0 - wallShadow * 0.20;
      grooveCol *= 1.0 - knobCast * 0.24;
      grooveCol += vec3(1.0) * botBevel * 0.28;
    }

    float eBoost = 0.25 + 0.75 * fillU;
    float glossMul = isDark > 0.5 ? 1.0 : 0.72;
    vec3 actCol = pow(max(col, vec3(0.0)), vec3(1.06)) * (isDark > 0.5 ? 1.08 : 1.02);
    float topBroad = exp(-pow((yN - 0.52 - N.x * 0.14) / 0.14, 2.0));
    float topKnife = exp(-pow((yN - 0.65 - N.x * 0.07) / 0.036, 2.0));
    float botBounce = exp(-pow((yN + 0.72 - N.x * 0.06) / 0.085, 2.0));
    actCol += vec3(0.96, 0.985, 1.0) * (topBroad * 0.14 + topKnife * 0.38) * glossMul;
    actCol += mix(vec3(0.72, 0.86, 1.0), specTint, 0.50) * botBounce * 0.26 * eBoost * glossMul;
    actCol += vec3(0.98, 0.99, 1.0) * blade * ridgeSpec * edgeGain * (isDark > 0.5 ? 0.68 : 0.44);
    actCol += specTint * (0.10 + 0.16 * eBoost) * (0.40 + 0.60 * crown) * (0.35 + 0.65 * u_ambient) * glossMul;
    float seam = exp(-pow(max(0.0, fillU - vUv.x) / 0.07, 2.0)) * actMask;
    actCol += mix(vec3(0.90, 0.96, 1.0), specTint, 0.42) * seam * (isDark > 0.5 ? 0.26 : 0.16);

    col = mix(grooveCol, actCol, actMask);
  }

  col = max(col, vec3(0.0));
  col = col / (1.0 + col * 0.12);

  vec2 lockCenter = vec2(halfSize.x - 15.5, 0.0);
  if (u_reduce < 1.5 && abs(px.x - lockCenter.x) < 6.5 && abs(px.y) < 7.2) {
    float lockAa = max(0.35, 0.68 / dpr);
    float shMask = etchedLockMask(px - (lockCenter + vec2(0.6, -0.8)), 0.625, lockAa);
    vec3 shCol = isDark > 0.5 ? vec3(0.024, 0.031, 0.063) : vec3(0.094, 0.133, 0.227);
    col = mix(col, shCol, shMask * (isDark > 0.5 ? 0.56 : 0.20));
    float etMask = etchedLockMask(px - lockCenter, 0.525, lockAa);
    vec3 etCol = isDark > 0.5 ? vec3(0.933, 0.961, 1.0) : vec3(0.149, 0.188, 0.282);
    float etAlpha = isDark > 0.5 ? (0.54 + u_proximity * 0.28) : (0.50 + u_proximity * 0.224);
    col = mix(col, etCol, clamp(etMask * etAlpha, 0.0, 1.0));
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
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(0, 0, cssW, cssH, r)
  ctx.clip()

  const baseGrad = ctx.createLinearGradient(0, 0, 0, cssH)
  if (isDark) {
    baseGrad.addColorStop(0, '#c4ccd8')
    baseGrad.addColorStop(0.22, '#dfe5ee')
    baseGrad.addColorStop(0.55, '#8d97a8')
    baseGrad.addColorStop(0.85, '#2a2e37')
    baseGrad.addColorStop(1, '#0b0b0e')
  } else {
    baseGrad.addColorStop(0, '#e9eef5')
    baseGrad.addColorStop(0.22, '#f7f9fc')
    baseGrad.addColorStop(0.55, '#c9d1dd')
    baseGrad.addColorStop(1, '#5d6778')
  }
  ctx.fillStyle = baseGrad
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
      ctx.lineWidth = 0.9
      ctx.strokeStyle = `rgba(250, 252, 255, ${(0.35 + 0.5 * facingLight * sel).toFixed(3)})`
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
    const g = ctx.createRadialGradient(pointerLocal.x, pointerLocal.y, 0, pointerLocal.x, pointerLocal.y, 70)
    g.addColorStop(0, `rgba(240, 246, 255, ${(0.28 * proximityFactor).toFixed(3)})`)
    g.addColorStop(1, 'rgba(240, 246, 255, 0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, cssW, cssH)
  }

  if (wakeAmp > 0.001) {
    const sx = wakeU * cssW
    const g = ctx.createLinearGradient(sx - 16, 0, sx + 16, 0)
    g.addColorStop(0, 'rgba(235, 244, 255, 0)')
    g.addColorStop(0.5, `rgba(235, 244, 255, ${(0.55 * wakeAmp).toFixed(3)})`)
    g.addColorStop(1, 'rgba(235, 244, 255, 0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, cssW, cssH)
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
      const gr = ctx.createLinearGradient(0, 0, 0, cssH)
      if (isDark) {
        gr.addColorStop(0, '#07090f')
        gr.addColorStop(0.45, '#10141f')
        gr.addColorStop(0.92, '#141a28')
        gr.addColorStop(1, '#263046')
      } else {
        gr.addColorStop(0, '#96a2b6')
        gr.addColorStop(0.55, '#bcc6d6')
        gr.addColorStop(1, '#e4eaf4')
      }
      ctx.fillStyle = gr
      ctx.fillRect(splitX, 0, cssW - splitX, cssH)
    }
    if (splitX > 1) {
      const gloss = ctx.createLinearGradient(0, 0, 0, cssH)
      gloss.addColorStop(0, 'rgba(255, 255, 255, 0.10)')
      gloss.addColorStop(0.22, isDark ? 'rgba(255, 255, 255, 0.42)' : 'rgba(255, 255, 255, 0.34)')
      gloss.addColorStop(0.42, 'rgba(255, 255, 255, 0.03)')
      gloss.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.fillStyle = gloss
      ctx.fillRect(0, 0, splitX, cssH)
    }
  }

  ctx.beginPath()
  ctx.roundRect(0.4, 0.4, cssW - 0.8, cssH - 0.8, r - 0.4)
  ctx.lineWidth = 0.8
  ctx.strokeStyle = isDark ? 'rgba(225, 235, 250, 0.32)' : 'rgba(112, 122, 138, 0.88)'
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
  let fallbackCanvas: HTMLCanvasElement | null = null
  let resizeObserver: ResizeObserver | null = null
  const seedSizeFromRect = (): void => {
    const target = fallbackCanvas ?? canvas
    const rect = target.getBoundingClientRect()
    cachedW = rect.width || target.width || 0
    cachedH = rect.height || target.height || 0
  }
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver((entries) => {
      if (disposed) return
      for (const entry of entries) {
        if (entry.target !== (fallbackCanvas ?? canvas)) continue
        cachedW = entry.contentRect.width
        cachedH = entry.contentRect.height
      }
      rectAge = 999
    })
    try {
      resizeObserver.observe(canvas)
    } catch {
      // Ignore unattached canvas observation failures.
    }
  }
  seedSizeFromRect()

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
      ctx2d = null
      canvas.style.setProperty('display', initialDisplay, initialDisplayPriority)
      if (!disposed) resizeObserver?.observe(canvas)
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
      const gl = canvas.getContext('webgl2', {
        alpha: true,
        antialias: true,
        premultipliedAlpha: true,
        powerPreference: 'high-performance',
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
    rectAge = 0
    if (pointerClientX < -2000 || pointerClientY < -2000) {
      pointerLocalX = -9999
      pointerLocalY = -9999
      return
    }
    const rect = (fallbackCanvas ?? canvas).getBoundingClientRect()
    if (rect.width < 10) {
      pointerLocalX = -9999
      pointerLocalY = -9999
      return
    }
    if (resizeObserver === null) {
      cachedW = rect.width
      cachedH = rect.height
    }
    pointerLocalX = pointerClientX - rect.left
    pointerLocalY = pointerClientY - rect.top
  }

  function invalidateGeometry(): void {
    if (disposed) return
    rectAge = 999
    syncPointerFromRect()
    hasDrawnFrame = false
  }
  canvas.ownerDocument.defaultView?.addEventListener('ag-prism-composer-geom-dirty', invalidateGeometry)

  const step = (dtSec = 0.016): boolean => {
    if (isDisposed() || !hasRenderer()) return false
    const dt = clamp(dtSec || 0.016, 0.001, 0.08)
    if (!reduceMotion) {
      elapsedTime += dt
    }

    if (resizeObserver === null) seedSizeFromRect()
    if (cachedW < 12 || cachedH < 10) {
      return false
    }

    if (pointerClientX > -2000) {
      rectAge += dt
      if (rectAge > 0.5) syncPointerFromRect()
    }

    const st = getState()
    if (disposed) return false
    if (st.reduceMotion !== undefined) {
      reduceMotion = st.reduceMotion
    }
    const isDark = st.isDark !== false
    const hideLock = Boolean(st.hideLock)
    const fillRatio = hideLock ? clamp(st.fillRatio ?? 1, 0, 1) : -1
    const fillChanged = Math.abs(fillRatio - lastDrawFillRatio) > 0.0008
    if (fillChanged && hasDrawnFrame) {
      fillSettleSec = 0.24
    } else if (fillSettleSec > 0) {
      fillSettleSec = Math.max(0, fillSettleSec - dt)
    }
    const ambientVal = clamp(st.ambientIntensity ?? 1, 0, 1)
    const strengthRaw = clamp(st.prismStrength ?? 1, 0, 1)
    const prismStrengthVal = clamp(strengthRaw * ambientVal, 0, 1)
    const accentCode = resolveCrystalAccentCode(st.accentTone ?? st.spectrum ?? 'default')
    const cssW = Math.round(cachedW * 10) / 10
    const cssH = Math.round(cachedH * 10) / 10
    lastCssW = cssW
    lastCssH = cssH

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

    const dpr = Math.min(2.5, window.devicePixelRatio || 1)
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
    const liquidFlowActive = hideLock && !reduceMotion && ambientVal > 0.001 && fillRatio >= 0 && fillRatio < 0.985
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
    if (disposed || (glState === null && ctx2d === null)) return true
    if (!hasDrawnFrame || wakeT >= 0 || fillSettleSec > 0 || currentProximity > 0.001 || targetProximity > 0.001) {
      return false
    }
    if (reduceMotion || lastDrawAmbient === 0) return true
    if (wasLiquidFlow) return false
    fillGlintIntensities(elapsedTime, false, glintBuf)
    return Math.max(atNum(glintBuf, 0), atNum(glintBuf, 1), atNum(glintBuf, 2), atNum(glintBuf, 3)) <= 0.015
  }

  return {
    step,
    isIdle,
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
