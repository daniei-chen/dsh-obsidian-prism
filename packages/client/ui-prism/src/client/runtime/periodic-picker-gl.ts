/** Perspective keycap renderer adapted from Obsidian Prism, with event-driven GPU ownership. */
import type { PrismTargetFps } from '../../shared/schema.ts'
import { PrismFrameClock, subscribePrismFrames, type PrismFrameSubscription } from './frame-clock.ts'
import { buildPeriodicKeycapGeometry, buildPeriodicChassisGeometry, buildPeriodicSwitchGeometry, createPeriodicKeyboardProjection, type PeriodicSwitchDrawRange } from './periodic-keycap-geometry.ts'

/** Keycap metadata and independent native interaction states. */
export interface PeriodicKeycapSpec {
  readonly id: string
  readonly symbol: string
  readonly label: string
  readonly active: boolean
  readonly depressed: boolean
  readonly hovered?: boolean
  readonly effort?: number
}

/** Dynamic theme and complete model catalog read on every draw. */
export interface PeriodicKeyboardState {
  readonly isDark: boolean
  readonly material?: 'obsidian' | 'warm' | 'crystal' | 'alabaster' | 'host'
  readonly accentTone: string
  readonly tiltX: number
  readonly tiltY: number
  readonly keycaps: readonly PeriodicKeycapSpec[]
}

/** Render preferences and a live state reader; mounting starts no perpetual loop. */
export interface PeriodicKeyboardOptions {
  readonly reduceMotion?: boolean | undefined
  readonly targetFps?: PrismTargetFps | undefined
  readonly force2D?: boolean | undefined
  /** Owner-bundle scheduler; deferred renderers must share it with the resident effects. */
  readonly subscribeFrames?: typeof subscribePrismFrames | undefined
  readonly getState: () => PeriodicKeyboardState
}

/** Explicit drawing, picking and resource lifetime operations. */
export interface PeriodicKeyboardHandle {
  render: (dtSec?: number) => void
  /** Resolve a rendered key from coordinates relative to the drawing surface. */
  pickKey: (x: number, y: number) => string | null
  reclaim: () => void
  wake: () => void
  getDebugState: () => {
    readonly rendererMode: 'webgl2' | '2d'
    readonly reclaimed: boolean
    readonly drawCount: number
  }
  dispose: () => void
}

const VERTEX_SOURCE = `#version 300 es
precision highp float;
in vec3 a_position;
in vec3 a_normal;
in vec2 a_uv;
uniform mat4 u_camera;
uniform vec3 u_offset;
uniform vec3 u_scale;
out vec3 v_world;
out vec3 v_normal;
out vec2 v_uv;
out float v_height;
out float v_surface;
out vec3 v_local;
void main() {
  v_world = a_position * u_scale + u_offset;
  v_normal = normalize(a_normal / u_scale);
  v_uv = a_uv;
  v_height = a_position.y;
  v_surface = a_uv.x < 0.0 ? a_uv.y + 1.0 : 1.0;
  v_local = a_position;
  gl_Position = u_camera * vec4(v_world, 1.0);
}`

const FRAGMENT_SOURCE = `#version 300 es
precision highp float;
in vec3 v_world;
in vec3 v_normal;
in vec2 v_uv;
in float v_height;
in float v_surface;
in vec3 v_local;
out vec4 outColor;
uniform vec3 u_eye;
uniform vec3 u_base;
uniform vec3 u_heroBase;
uniform vec3 u_heroSkirt;
uniform vec3 u_accent;
uniform vec3 u_stemTop;
uniform vec3 u_lensEdge;
uniform vec3 u_lensCore;
uniform vec3 u_lensProfile;
uniform vec3 u_chassisRoughness;
uniform vec3 u_chassisMetallic;
uniform float u_active;
uniform float u_hover;
uniform float u_keyLift;
uniform float u_plate;
uniform float u_roughness;
uniform vec2 u_grid;
uniform float u_keyCount;
uniform sampler2D u_legends;
uniform vec2 u_atlasCell;
uniform vec2 u_atlasGrid;
uniform float u_hasAtlas;
uniform float u_light;
uniform float u_lift;
uniform vec2 u_selected;
const float PI = 3.14159265;
vec3 srgbToLinear(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }
vec3 displaySrgb(vec3 c) {
  c = max(c, vec3(0.0));
  c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  return clamp(pow(c, vec3(1.0 / 2.2)) + dither / 255.0, 0.0, 1.0);
}
float distributionGgx(float nh, float a) {
  float a2 = a * a;
  float d = nh * nh * (a2 - 1.0) + 1.0;
  return a2 / max(PI * d * d, 0.000001);
}
float visibilityGgx(float nv, float nl, float a) {
  float a2 = a * a;
  return 0.5 / max(nl * sqrt(nv * (nv - nv * a2) + a2) + nv * sqrt(nl * (nl - nl * a2) + a2), 0.00001);
}
vec3 fresnelSchlick(float vh, vec3 f0) { return f0 + (1.0 - f0) * pow(1.0 - vh, 5.0); }
float metalHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float metalNoise(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(metalHash(cell), metalHash(cell + vec2(1.0, 0.0)), f.x),
    mix(metalHash(cell + vec2(0.0, 1.0)), metalHash(cell + vec2(1.0)), f.x), f.y);
}
// Procedural rectangular studio, rim and fill from the reference; no image environment assets.
vec3 studio(vec3 d, float rough) {
  float blur = mix(0.016, 0.54, rough * rough);
  vec3 e = mix(mix(vec3(0.009, 0.010, 0.013), vec3(0.12, 0.13, 0.15), u_light),
    mix(vec3(0.036, 0.038, 0.044), vec3(0.34, 0.36, 0.41), u_light), smoothstep(-0.32, 0.78, d.y));
  if (d.y > 0.04) {
    vec2 o = d.xz / max(d.y, 0.1) - vec2(-0.42, 0.44);
    vec2 q = abs(o) - vec2(1.18, 0.44);
    float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    float mask = 1.0 - smoothstep(-blur * 0.42, blur * 1.3 + 0.04, sd);
    e += vec3(2.55, 2.52, 2.48) * mix(1.06, 0.9, u_light) * mask
      * (1.0 - 0.24 * clamp(length(o) * 0.48, 0.0, 1.0)) * smoothstep(0.04, 0.28, d.y);
  } else if (d.y < -0.12) {
    e += mix(vec3(0.42, 0.45, 0.52), vec3(0.56, 0.58, 0.64), u_light)
      * (1.0 - smoothstep(-0.72, -0.12, d.y)) * smoothstep(-0.45, 0.65, d.z) * (1.0 - rough * 0.55);
  }
  e += vec3(1.18, 1.32, 1.62) * smoothstep(0.83 - blur * 0.48, 0.968, max(dot(d, vec3(0.62133, 0.46099, -0.63136)), 0.0));
  return e + vec3(0.84, 0.78, 0.70) * smoothstep(0.78 - blur * 0.5, 0.945, max(dot(d, vec3(0.52198, 0.38145, 0.76290)), 0.0));
}
void main() {
  bool cap = u_plate < 0.5;
  bool plate = u_plate > 0.5 && u_plate < 1.5;
  bool pc = u_plate > 2.5 && u_plate < 3.5;
  bool lens = u_plate > 3.5 && u_plate < 4.5;
  bool crystal = u_plate > 4.5;
  float top = cap ? smoothstep(0.68, 0.92, v_surface) : 0.0;
  float shoulder = cap ? smoothstep(0.08, 0.46, v_surface) * (1.0 - smoothstep(0.80, 0.98, v_surface)) : 0.0;
  float bed = plate ? 1.0 - step(0.25, v_surface) : 0.0;
  float chamfer = plate ? step(0.75, v_surface) : 0.0;
  float hero = u_active * smoothstep(0.02, 0.40, u_keyLift);
  float switchPower = u_active * smoothstep(0.02, 0.45, u_keyLift);
  float ink = 0.0;
  if (cap && v_uv.x >= 0.0 && u_hasAtlas > 0.5) ink = texture(u_legends, (u_atlasCell + v_uv) / u_atlasGrid).a;
  vec3 heroBase = mix(u_heroSkirt, u_heroBase, top);
  vec3 base = srgbToLinear(cap ? mix(u_base, heroBase, hero) : u_base);
  vec3 accent = srgbToLinear(u_accent);
  vec3 stemTop = srgbToLinear(u_stemTop);
  vec3 legend = srgbToLinear(mix(vec3(0.973, 0.980, 0.992), vec3(0.075, 0.094, 0.133), u_light));
  if (cap) base = mix(base, legend, ink);
  if (pc) base = mix(base, accent, switchPower * 0.22);
  if (crystal) base = mix(accent, stemTop, smoothstep(0.215, 0.514, v_height));
  float lensFocus = pow(clamp((v_height - u_lensProfile.x) / u_lensProfile.y, 0.0, 1.0), u_lensProfile.z);
  if (lens) base = mix(base, mix(srgbToLinear(u_lensEdge), srgbToLinear(u_lensCore), lensFocus), switchPower);
  float rough = cap ? mix(u_roughness, 0.145, hero) : u_roughness;
  float metallic = plate ? mix(mix(u_chassisMetallic.y, u_chassisMetallic.x, bed), u_chassisMetallic.z, chamfer) : 0.0;
  if (plate) rough = mix(mix(u_chassisRoughness.y, u_chassisRoughness.x, bed), u_chassisRoughness.z, chamfer);
  vec3 n = normalize(v_normal);
  if (plate && bed < 0.5 && chamfer < 0.5) {
    vec2 grainUv = v_world.xz * 64.0;
    float aa = 1.0 - smoothstep(0.5, 1.5, length(fwidth(grainUv)));
    float grain = metalNoise(grainUv);
    vec2 gradient = vec2(metalNoise(grainUv + vec2(0.02, 0.0)), metalNoise(grainUv + vec2(0.0, 0.02))) - grain;
    vec3 tangent = abs(n.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), n));
    vec3 bitangent = normalize(cross(n, tangent));
    n = normalize(n + (tangent * gradient.x + bitangent * gradient.y) * 0.017 * aa);
    rough = clamp(rough + (grain - 0.5) * 0.018 * aa, 0.19, 0.32);
  }
  vec3 v = normalize(u_eye - v_world);
  vec3 l = normalize(vec3(-0.46, 0.74, 0.49));
  vec3 h = normalize(v + l);
  float nv = max(dot(n, v), 0.001);
  float nl = max(dot(n, l), 0.0);
  float nh = max(dot(n, h), 0.0);
  float vh = max(dot(v, h), 0.0);
  float clearcoat = cap ? mix(0.68, 0.90, hero) : pc ? 0.6 : crystal || lens ? 0.9 : 0.0;
  float coatRough = cap ? mix(0.125, 0.098, hero) : pc ? 0.13 : 0.055;
  float coatF = (0.042 + 0.958 * pow(1.0 - vh, 5.0)) * clearcoat * (1.0 - ink * 0.56);
  float coatSpec = distributionGgx(nh, max(0.0036, coatRough * coatRough))
    * visibilityGgx(nv, nl, max(0.0036, coatRough * coatRough)) * coatF;
  float cavity = cap ? mix(mix(1.0, 0.16 + 0.84 * smoothstep(0.0, 0.36, v_height), 1.0 - max(n.y, 0.0)), 0.98, clamp(u_keyLift / 0.4, 0.0, 1.0)) : 1.0;
  float shadow = 1.0;
  if (plate) {
    float rim = smoothstep(0.065, 0.106, v_height);
    base = mix(base * 0.19, base, rim);
    vec2 gridPosition = v_world.xz + (u_grid - 1.0) * 0.5 + 0.5;
    vec2 cell = mod(gridPosition, 1.0) - 0.5;
    vec2 key = floor(gridPosition);
    float contact = 1.0 - smoothstep(0.34, 0.58, length(cell * vec2(1.0, 0.9)));
    if (any(lessThan(key, vec2(0.0))) || any(greaterThanEqual(key, u_grid)) || key.y * u_grid.x + key.x >= u_keyCount) contact = 0.0;
    shadow = 1.0 - contact * (1.0 - rim) * 0.58;
    float pool = exp(-dot(v_world.xz - u_selected, v_world.xz - u_selected) * 8.0);
    base += accent * pool * u_lift * 0.24 * (1.0 - rim);
  }
  float a = max(0.004, rough * rough);
  float maxChannel = max(base.r, max(base.g, base.b));
  vec3 oxideTint = base.r > base.b ? vec3(0.044, 0.032, 0.020) : vec3(0.024, 0.028, 0.036);
  vec3 darkMetalF0 = clamp(base * 2.15 + oxideTint, 0.038, 0.97);
  vec3 metalF0 = mix(darkMetalF0, clamp(base * 1.04, 0.08, 0.99), smoothstep(0.10, 0.40, maxChannel));
  vec3 f0 = mix(vec3(cap ? mix(0.048, 0.058, hero) : 0.044), metalF0, metallic);
  vec3 fresnel = fresnelSchlick(vh, f0);
  vec3 specular = distributionGgx(nh, a) * visibilityGgx(nv, nl, a) * fresnel;
  float oxideDiffuse = plate ? mix(0.22, 0.47, u_light) * (1.0 - chamfer) : 0.0;
  float diffuseWeight = max(1.0 - metallic, oxideDiffuse);
  vec3 reflected = reflect(-v, n);
  vec3 mainRad = vec3(2.48, 2.43, 2.36) * mix(1.0, 0.88, u_light) * shadow;
  float wrap = cap ? clamp((dot(n, l) + mix(0.22, 0.36, hero)) / mix(1.22, 1.36, hero), 0.0, 1.0) : nl;
  vec3 directBody = (base / PI * diffuseWeight * (1.0 - coatF * 0.52) * wrap + specular * nl) * mainRad * cavity;
  vec3 direct = directBody + vec3(coatSpec * nl) * mainRad * cavity;
  vec3 envF = fresnelSchlick(nv, f0);
  vec3 envCoat = studio(reflected, coatRough) * (0.055 + 0.945 * pow(1.0 - nv, 4.6)) * clearcoat * (1.0 - ink * 0.56);
  vec3 ambientBody = ((1.0 - envF) * max(1.0 - metallic, oxideDiffuse * 0.65) * base * studio(n, 0.94) * 0.96
    + studio(reflected, rough) * envF * (1.0 - coatF * 0.5)) * cavity * shadow;
  vec3 ambient = ambientBody + envCoat * cavity * shadow;
  vec3 optical = vec3(0.0);
  vec3 opticalCoat = vec3(0.0);
  if (cap) {
    float inkGuard = 1.0 - ink * 0.90;
    vec3 glassTint = mix(vec3(0.024, 0.032, 0.050), mix(base, accent, 0.22), u_light);
    float bodyAtten = mix(mix(0.44, 0.36, top), mix(0.72, 0.80, top), u_light);
    direct = mix(direct, direct * bodyAtten + glassTint * mix(0.15, 0.12, u_light), hero * inkGuard);
    ambient *= 1.0 - hero * (1.0 - u_light) * top * inkGuard * 0.70;
    float lowerSkirt = (1.0 - smoothstep(0.04, 0.46, v_height)) * (1.0 - top * 0.82);
    float sideTrans = (1.0 - clamp(n.y, 0.0, 1.0)) * 0.62 + pow(1.0 - nv, 2.45) * (0.50 - top * 0.28);
    float topGuard = mix(1.0, mix(0.20, 0.26, u_light), top) * inkGuard;
    optical = accent * (lowerSkirt * 0.64 + sideTrans * 0.34 + 0.08 * top) * topGuard * hero * mix(1.02, 0.68, u_light);
    optical += vec3(0.92, 0.96, 1.0) * shoulder * pow(1.0 - nv, 2.35) * hero * 0.10 * inkGuard;
    float dishCatch = top * pow(max(dot(n, normalize(v + vec3(-0.38, 0.86, 0.34))), 0.0), 26.0) * (1.0 - ink * 0.88);
    optical += vec3(0.95, 0.98, 1.0) * (pow(1.0 - nv, 3.10) * 0.24 * (1.0 - top * 0.58) + dishCatch * 0.28) * hero;
    vec3 toSwitch = vec3(u_selected.x, 0.22, u_selected.y + 0.22) - v_world;
    float distanceToSwitch = length(toSwitch);
    float underside = max(dot(n, toSwitch / max(distanceToSwitch, 0.0001)), 0.0) * mix(0.26, 0.05, top)
      + (1.0 - smoothstep(0.0, 0.28, v_height)) * 0.36;
    optical += accent * u_lift / (1.0 + distanceToSwitch * distanceToSwitch * 4.2) * underside * 0.46 * inkGuard;
    optical += vec3(0.016, 0.020, 0.030) * u_hover * (1.0 - hero);
  } else if (pc) {
    optical = accent * switchPower * (0.05 + pow(1.0 - nv, 3.4) * 0.10);
  } else if (crystal || lens) {
    float emission = lens ? 0.16 + 0.66 * lensFocus : 0.36 + 0.42 * switchPower;
    vec3 core = base * emission * switchPower;
    core /= 1.0 + max(core.r, max(core.g, core.b)) * 0.40;
    direct = directBody * mix(0.28, 0.22, u_light);
    ambient = ambientBody * 0.35;
    float fresLens = 0.08 + 0.92 * pow(1.0 - nv, 3.8);
    opticalCoat = studio(reflected, 0.055) * fresLens * mix(0.46, 0.34, u_light);
    optical = core;
  }
  outColor = vec4(displaySrgb(direct + ambient + optical + opticalCoat), 1.0);
}`

const UNIFORM_NAMES = [
  'camera', 'offset', 'scale', 'eye', 'base', 'accent', 'active', 'plate', 'roughness',
  'grid', 'keyCount', 'legends', 'atlasCell', 'atlasGrid', 'hasAtlas',
  'light', 'lift', 'selected', 'heroBase', 'stemTop', 'hover', 'keyLift',
  'heroSkirt', 'lensEdge', 'lensCore', 'lensProfile', 'chassisRoughness', 'chassisMetallic',
] as const

interface GlResources {
  gl: WebGL2RenderingContext
  program: WebGLProgram
  buffer: WebGLBuffer
  texture: WebGLTexture
  vertexCount: number
  capOuterCount: number
  chassisCount: number
  switchRanges: readonly (PeriodicSwitchDrawRange & { kind: number; roughness: number })[]
  lensProfile: readonly [number, number, number]
  uniforms: Record<typeof UNIFORM_NAMES[number], WebGLUniformLocation | null>
  atlasKey: string
  atlasColumns: number
  atlasRows: number
  hasAtlas: boolean
}

interface HitRegion { id: string; left: number; top: number; right: number; bottom: number }

type Rgb = readonly [number, number, number]

function blendRgb(a: Rgb, b: Rgb, amount: number): Rgb {
  return [a[0] + (b[0] - a[0]) * amount, a[1] + (b[1] - a[1]) * amount, a[2] + (b[2] - a[2]) * amount]
}

function accentRgb(tone: string, warm: boolean): readonly [number, number, number] {
  if (tone === 'iris') return [0.60, 0.43, 0.94]
  if (tone === 'amber' || (tone === 'follow' && warm)) return [0.85, 0.61, 0.32]
  if (tone === 'mono') return [0.68, 0.71, 0.76]
  return [0.30, 0.46, 0.92]
}

function materialColors(state: PeriodicKeyboardState) {
  const warm = state.material === 'warm'
  const alabaster = state.material === 'alabaster'
  const key: readonly [number, number, number] = state.isDark ? warm ? [0.19, 0.17, 0.145] : [0.13, 0.145, 0.17]
    : alabaster ? [0.92, 0.90, 0.85] : [0.980, 0.984, 0.992]
  const plate: readonly [number, number, number] = state.isDark ? warm ? [0.31, 0.265, 0.20] : [0.235, 0.275, 0.34]
    : alabaster ? [0.65, 0.63, 0.59] : [0.60, 0.65, 0.71]
  const hero: readonly [number, number, number] = state.isDark ? warm ? [0.18, 0.14, 0.11] : [0.110, 0.141, 0.204] : [0.945, 0.957, 0.976]
  const accent = accentRgb(state.accentTone, warm)
  const stemTop: readonly [number, number, number] = state.accentTone === 'iris' ? [0.75, 0.52, 0.99]
    : state.accentTone === 'amber' || (state.accentTone === 'follow' && warm) ? [1.0, 0.76, 0.28] : state.accentTone === 'mono' ? [0.89, 0.91, 0.94] : [0.404, 0.910, 0.976]
  const housing: readonly [number, number, number] = state.isDark ? [0.10, 0.12, 0.15] : [0.16, 0.18, 0.22]
  const pc: readonly [number, number, number] = state.isDark ? [0.26, 0.31, 0.39] : [0.40, 0.45, 0.54]
  const heroSkirt = blendRgb(hero, accent, state.isDark ? 0.08 : 0.22)
  const lensEdge: Rgb = [accent[0] * 0.92 + 0.04, accent[1] * 0.92 + 0.04, accent[2] * 0.92 + 0.04]
  const lensCore = blendRgb(accent, [1.0, 0.99, 0.97], 0.34)
  const chassisRoughness = [0.42, state.isDark ? 0.26 : 0.24, state.isDark ? 0.10 : 0.15] as const
  const chassisMetallic = [0.66, state.isDark ? 0.87 : 0.89, state.isDark ? 0.96 : 0.94] as const
  return { key, hero, heroSkirt, plate, accent, stemTop, housing, pc, lensEdge, lensCore, chassisRoughness, chassisMetallic,
    roughness: alabaster || warm ? 0.23 : 0.195 }
}

function createGlResources(gl: WebGL2RenderingContext): GlResources | null {
  const shaders: WebGLShader[] = []
  let program: WebGLProgram | null = null
  let buffer: WebGLBuffer | null = null
  let texture: WebGLTexture | null = null
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX_SOURCE], [gl.FRAGMENT_SHADER, FRAGMENT_SOURCE]] as const) {
      const rawShader: unknown = gl.createShader(type)
      if (rawShader === null) return null
      const shader = rawShader as WebGLShader
      shaders.push(shader)
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null
    }
    const rawProgram: unknown = gl.createProgram()
    if (rawProgram === null) return null
    program = rawProgram as WebGLProgram
    for (const shader of shaders) gl.attachShader(program, shader)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
    const rawBuffer: unknown = gl.createBuffer()
    const rawTexture: unknown = gl.createTexture()
    buffer = rawBuffer as WebGLBuffer | null
    texture = rawTexture as WebGLTexture | null
    if (buffer === null || texture === null) return null
    const geometry = buildPeriodicKeycapGeometry()
    const chassis = buildPeriodicChassisGeometry()
    const keySwitch = buildPeriodicSwitchGeometry()
    const mesh = new Float32Array(geometry.vertices.length + chassis.vertices.length + keySwitch.vertices.length)
    mesh.set(geometry.vertices)
    mesh.set(chassis.vertices, geometry.vertices.length)
    mesh.set(keySwitch.vertices, geometry.vertices.length + chassis.vertices.length)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW)
    for (const [name, size, offset] of [['a_position', 3, 0], ['a_normal', 3, 12], ['a_uv', 2, 24]] as const) {
      const location = gl.getAttribLocation(program, name)
      if (location < 0) throw new Error('Missing keyboard vertex attribute')
      gl.enableVertexAttribArray(location)
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, 32, offset)
    }
    const linkedProgram = program
    const uniforms = Object.fromEntries(
      UNIFORM_NAMES.map(name => [name, gl.getUniformLocation(linkedProgram, `u_${name}`)]),
    ) as GlResources['uniforms']
    const switchMaterials = { housing: [2, 0.50], pc: [3, 0.18], lens: [4, 0.06], collar: [5, 0.06], cross: [6, 0.04] } as const
    const resources: GlResources = {
      gl, program, buffer, texture,
      vertexCount: geometry.vertexCount, capOuterCount: geometry.outerVertexCount, chassisCount: chassis.vertexCount,
      lensProfile: keySwitch.lensProfile,
      switchRanges: keySwitch.ranges.map(range => ({ ...range, first: geometry.vertexCount + chassis.vertexCount + range.first,
        kind: switchMaterials[range.material][0], roughness: switchMaterials[range.material][1] })),
      uniforms, atlasKey: '', atlasColumns: 1, atlasRows: 1, hasAtlas: false,
    }
    program = null
    buffer = null
    texture = null
    return resources
  } finally {
    for (const shader of shaders) gl.deleteShader(shader)
    if (program !== null) gl.deleteProgram(program)
    if (buffer !== null) gl.deleteBuffer(buffer)
    if (texture !== null) gl.deleteTexture(texture)
  }
}

function updateLegendAtlas(resources: GlResources, state: PeriodicKeyboardState, doc: Document): void {
  const key = JSON.stringify(state.keycaps.map(cap => [cap.symbol, cap.label]))
  if (resources.atlasKey === key) return
  const { gl, texture } = resources
  const atlas = doc.createElement('canvas')
  const context = atlas.getContext('2d')
  const columns = Math.max(1, Math.min(8, state.keycaps.length))
  const rows = Math.max(1, Math.ceil(state.keycaps.length / columns))
  const maximum = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
  const cellSize = Math.max(1, Math.min(128, Math.floor(maximum / Math.max(rows, columns))))
  atlas.width = columns * cellSize
  atlas.height = rows * cellSize
  if (context !== null) {
    context.fillStyle = '#ffffff'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    state.keycaps.forEach((cap, index) => {
      const x = (index % columns + 0.5) * cellSize
      const y = (Math.floor(index / columns) + 0.5) * cellSize
      context.font = `700 ${String(cellSize * 0.36)}px system-ui, sans-serif`
      context.fillText(cap.symbol, x, y + cellSize * 0.025, cellSize * 0.78)
      context.font = `600 ${String(cellSize * 0.11)}px system-ui, sans-serif`
      context.textAlign = 'left'
      context.fillText(String(index + 1).padStart(2, '0'), x - cellSize * 0.32, y - cellSize * 0.31, cellSize * 0.3)
      context.textAlign = 'center'
    })
  }
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas)
  resources.atlasKey = key
  resources.atlasColumns = columns
  resources.atlasRows = rows
  resources.hasAtlas = context !== null
  atlas.width = 0
  atlas.height = 0
}

/**
 * Mount sculpted keycaps, fixed optical switches and linear studio materials with bounded settling frames.
 * Selected, hover and cap travel remain independent; optical surfaces use opaque shaded geometry.
 * Reclaim releases GPU objects without permanently losing the reusable context. Dispose is final.
 * @param canvas - Drawing surface in the optional picker dialog.
 * @param options - Motion, frame cap, fallback and live catalog settings.
 * @returns Explicit renderer lifecycle and pointer selection operations.
 */
export function mountPeriodicKeyboard3D(canvas: HTMLCanvasElement, options: PeriodicKeyboardOptions): PeriodicKeyboardHandle {
  const doc = canvas.ownerDocument
  const view = doc.defaultView
  let resources: GlResources | null = null
  let context2d: CanvasRenderingContext2D | null = null
  let sibling: HTMLCanvasElement | null = null
  let rendererMode: 'webgl2' | '2d' = '2d'
  let reclaimed = false
  let disposed = false
  let contextLost = false
  let drawCount = 0
  let frameSubscription: PrismFrameSubscription | null = null
  const heights = new Map<string, number>()
  let hits: HitRegion[] = []
  let resizeObserver: ResizeObserver | undefined

  const stopFrames = () => { frameSubscription?.stop(); frameSubscription = null }
  const removeSibling = () => {
    if (sibling !== null) { sibling.remove(); sibling = null; context2d = null }
    canvas.style.display = ''
  }
  const releaseGl = () => {
    if (resources === null) return
    const { gl, program, buffer, texture } = resources
    resources = null
    gl.deleteBuffer(buffer)
    gl.deleteTexture(texture)
    gl.deleteProgram(program)
  }
  const ensure2d = () => {
    if (context2d !== null) return
    try { context2d = canvas.getContext('2d') } catch { context2d = null }
    if (context2d !== null || canvas.parentElement === null) return
    sibling = doc.createElement('canvas')
    sibling.className = canvas.className
    sibling.setAttribute('aria-hidden', 'true')
    sibling.setAttribute('data-periodic-gl-fallback', '1')
    canvas.parentElement.insertBefore(sibling, canvas.nextSibling)
    canvas.style.display = 'none'
    context2d = sibling.getContext('2d')
  }
  const setup = () => {
    if (disposed || reclaimed) return
    if (!options.force2D && !contextLost) {
      try {
        const gl = canvas.getContext('webgl2', { alpha: true, antialias: true })
        if (gl !== null) resources = createGlResources(gl)
      } catch { releaseGl() }
    }
    rendererMode = resources === null ? '2d' : 'webgl2'
    if (resources === null) ensure2d()
    else removeSibling()
  }

  const draw = (dtSec: number): boolean => {
    if (disposed || reclaimed) return false
    const state = options.getState()
    const target = sibling ?? canvas
    const width = Math.max(1, target.clientWidth || canvas.clientWidth || 560)
    const height = Math.max(1, target.clientHeight || canvas.clientHeight || 170)
    const dpr = Math.max(1, Math.min(2, view?.devicePixelRatio ?? 1))
    const pixelWidth = Math.round(width * dpr)
    const pixelHeight = Math.round(height * dpr)
    if (target.width !== pixelWidth || target.height !== pixelHeight) { target.width = pixelWidth; target.height = pixelHeight }
    const colors = materialColors(state)
    const projection = createPeriodicKeyboardProjection(
      state.keycaps.length, width / height, options.reduceMotion ? 0 : state.tiltX, options.reduceMotion ? 0 : state.tiltY,
    )
    const project = (x: number, y: number, z: number) => {
      const m = projection.matrix
      const w = m[3] * x + m[7] * y + m[11] * z + m[15]
      return [(1 + (m[0] * x + m[4] * y + m[8] * z + m[12]) / w) * width / 2,
        (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * height / 2] as const
    }
    const ids = new Set(state.keycaps.map(cap => cap.id))
    for (const id of heights.keys()) if (!ids.has(id)) heights.delete(id)
    let settling = false
    const poses = state.keycaps.map((cap, index) => {
      const center = projection.centers[index]
      if (center === undefined) throw new Error('Missing projected key center')
      const elevation = cap.active ? 0.40 + Math.max(0, Math.min(1, cap.effort ?? 0)) * 0.66 : 0
      const desired = cap.depressed ? -0.11 : elevation + (cap.hovered ? 0.08 : 0)
      const previous = heights.get(cap.id) ?? desired
      const next = options.reduceMotion ? desired : previous + (desired - previous) * (1 - Math.exp(-Math.max(0.001, dtSec) * 22))
      const y = Math.abs(next - desired) < 0.0008 ? desired : next
      heights.set(cap.id, y)
      settling ||= y !== desired
      return { cap, center, y }
    })
    const gl = resources?.gl
    if (resources !== null && gl !== undefined) {
      updateLegendAtlas(resources, state, doc)
      gl.viewport(0, 0, pixelWidth, pixelHeight)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.enable(gl.DEPTH_TEST)
      gl.useProgram(resources.program)
      const u = resources.uniforms
      gl.uniformMatrix4fv(u.camera, false, projection.matrix)
      gl.uniform3f(u.eye, ...projection.eye)
      gl.uniform3f(u.accent, ...colors.accent)
      gl.uniform3f(u.stemTop, ...colors.stemTop)
      gl.uniform3f(u.heroBase, ...colors.hero)
      gl.uniform3f(u.heroSkirt, ...colors.heroSkirt)
      gl.uniform3f(u.lensEdge, ...colors.lensEdge)
      gl.uniform3f(u.lensCore, ...colors.lensCore)
      gl.uniform3f(u.lensProfile, ...resources.lensProfile)
      gl.uniform3f(u.chassisRoughness, ...colors.chassisRoughness)
      gl.uniform3f(u.chassisMetallic, ...colors.chassisMetallic)
      gl.uniform1f(u.roughness, 0.28)
      gl.uniform2f(u.grid, projection.columns, projection.rows)
      gl.uniform1f(u.keyCount, state.keycaps.length)
      gl.uniform1f(u.light, state.isDark ? 0 : 1)
      const selectedPose = poses.find(pose => pose.cap.active)
      const selectedCenter = selectedPose?.center
      gl.uniform2f(u.selected, selectedCenter?.[0] ?? -100, selectedCenter?.[2] ?? -100)
      gl.uniform1f(u.lift, Math.max(0, Math.min(1, selectedPose?.y ?? 0)))
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, resources.texture)
      gl.uniform1i(u.legends, 0)
      gl.uniform2f(u.atlasGrid, resources.atlasColumns, resources.atlasRows)
      gl.uniform1f(u.hasAtlas, resources.hasAtlas ? 1 : 0)
      gl.uniform1f(u.plate, 1)
      gl.uniform1f(u.active, 0)
      gl.uniform1f(u.hover, 0)
      gl.uniform1f(u.keyLift, 0)
      gl.uniform3f(u.base, colors.plate[0], colors.plate[1], colors.plate[2])
      gl.uniform3f(u.offset, 0, -0.12, 0)
      gl.uniform3f(u.scale, projection.columns + 0.48, 1, projection.rows + 0.48)
      gl.drawArrays(gl.TRIANGLES, resources.vertexCount, resources.chassisCount)
      gl.uniform1f(u.plate, 0)
      gl.uniform1f(u.roughness, colors.roughness)
      gl.uniform3f(u.base, colors.key[0], colors.key[1], colors.key[2])
      gl.uniform3f(u.scale, 1, 1, 1)
    } else if (context2d !== null) {
      context2d.setTransform(dpr, 0, 0, dpr, 0, 0)
      context2d.clearRect(0, 0, width, height)
    }
    hits = []
    poses.forEach(({ cap, center, y }, index) => {
      const offsets = [[-0.46, -0.46], [0.46, -0.46], [0.46, 0.46], [-0.46, 0.46]] as const
      const corners = offsets.map(([x, z]) => project(center[0] + x, y + 0.54, center[2] + z))
      const left = Math.min(...corners.map(point => point[0]))
      const right = Math.max(...corners.map(point => point[0]))
      const top = Math.min(...corners.map(point => point[1]))
      const bottom = Math.max(...corners.map(point => point[1]))
      hits.push({ id: cap.id, left, right, top, bottom })
      if (resources !== null && gl !== undefined) {
        const u = resources.uniforms
        gl.uniform1f(u.active, cap.active ? 1 : 0)
        gl.uniform1f(u.hover, cap.hovered ? 1 : 0)
        gl.uniform1f(u.keyLift, Math.max(0, y))
        if (y > 0.025) {
          gl.uniform3f(u.offset, center[0], -0.06, center[2])
          for (const range of resources.switchRanges) {
            gl.uniform1f(u.plate, range.kind)
            gl.uniform1f(u.roughness, range.roughness)
            const baseColor = range.material === 'housing' ? colors.housing
              : range.material === 'pc' || range.material === 'lens' ? colors.pc : colors.accent
            gl.uniform3f(u.base, ...baseColor)
            gl.drawArrays(gl.TRIANGLES, range.first, range.count)
          }
        }
        gl.uniform1f(u.plate, 0)
        gl.uniform1f(u.roughness, colors.roughness)
        gl.uniform3f(u.base, ...colors.key)
        gl.uniform3f(u.offset, center[0], y, center[2])
        gl.uniform2f(u.atlasCell, index % resources.atlasColumns, Math.floor(index / resources.atlasColumns))
        gl.drawArrays(gl.TRIANGLES, 0, y > 0.025 ? resources.vertexCount : resources.capOuterCount)
      } else if (context2d !== null) {
        const context = context2d
        const color = cap.active ? colors.accent : colors.key
        context.fillStyle = `rgb(${color.map(value => Math.round(value * 255)).join(' ')})`
        context.beginPath()
        context.roundRect(left, top, right - left, bottom - top, Math.max(2, (right - left) * 0.1))
        context.fill()
        context.strokeStyle = state.isDark ? '#ffffff38' : '#00000038'
        context.lineWidth = 1
        context.stroke()
        context.fillStyle = state.isDark || cap.active ? '#edf0f6' : '#20232b'
        context.font = `700 ${String(Math.max(8, Math.min(22, (right - left) * 0.30)))}px system-ui, sans-serif`
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.fillText(cap.symbol, (left + right) / 2, (top + bottom) / 2)
      }
    })
    drawCount += 1
    return settling
  }
  const render = (dtSec = 0.016) => {
    const settling = draw(dtSec)
    if (!settling) { stopFrames(); return }
    if (frameSubscription?.active || view === null || options.reduceMotion) return
    frameSubscription = (options.subscribeFrames ?? subscribePrismFrames)(view, {
      clock: new PrismFrameClock(), targetFps: () => options.targetFps,
      onFrame: elapsed => draw(Math.max(0.001, Math.min(0.05, elapsed))),
    })
  }
  const onLost = (event: Event) => {
    event.preventDefault()
    contextLost = true
    resources = null
    stopFrames()
    if (disposed || reclaimed) return
    rendererMode = '2d'
    ensure2d()
    render()
  }
  const onRestored = () => {
    contextLost = false
    if (disposed || reclaimed) return
    setup()
    render()
  }
  const onResize = () => { if (!doc.hidden) render() }
  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onRestored)
  view?.addEventListener('resize', onResize)
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => { render() })
    resizeObserver.observe(canvas.parentElement ?? canvas)
  }
  setup()
  return {
    render,
    pickKey(x, y) {
      if (disposed || reclaimed) return null
      return hits.toReversed().find(hit => x >= hit.left && x <= hit.right && y >= hit.top && y <= hit.bottom)?.id ?? null
    },
    reclaim() {
      if (disposed || reclaimed) return
      reclaimed = true
      stopFrames()
      releaseGl()
      removeSibling()
      context2d = null
      hits = []
      canvas.width = 0
      canvas.height = 0
    },
    wake() {
      if (disposed || !reclaimed) return
      reclaimed = false
      setup()
      render()
    },
    getDebugState() { return { rendererMode, reclaimed, drawCount } },
    dispose() {
      if (disposed) return
      disposed = true
      stopFrames()
      resizeObserver?.disconnect()
      view?.removeEventListener('resize', onResize)
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      releaseGl()
      removeSibling()
      context2d = null
      hits = []
      heights.clear()
      canvas.width = 0
      canvas.height = 0
    },
  }
}
