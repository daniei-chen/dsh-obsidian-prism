// SPDX-License-Identifier: GPL-3.0-only
// Adapted from RMvdesi / Obsidian Prism motion-engine.js at
// 6a8919dd41ee5db907692d79cbf7094f18787456. Native event/press ownership changes, 2026-12-12.
/**
 * 4-Tier Analytical Damped Spring Motion Engine (Feature #21b-1).
 * Adapts upstream `motion-engine.js` with analytical 40-sample CSS
 * `linear(...)` spring solver, 64-entry bounded cache, `cubic-bezier(0.22, 1.25, 0.36, 1)`
 * fallback, WAAPI `spring` / `stagger` / `glideIndicator` / `drawStroke` /
 * `triggerIcon` / `bindMicroInteractions`, and `ignoreReducedMotion`-aware
 * `getMotionTier` (native effective root policy, with explicit per-call overrides).
 */

import type { PrismMotionLevel } from '../../shared/schema.ts'
import { ICON_SPECS, type IconAnimationStep, type IconMotionSpec } from './animated-icons.ts'

/** Canonical analytical spring preset parameters `(stiffness, damping, mass)`. */
export interface SpringPresetParams {
  readonly stiffness: number
  readonly damping: number
  readonly mass: number
}

/** Supported analytical spring preset identifiers. */
export type SpringPresetName = 'snappy' | 'bouncy' | 'default' | 'gentle' | 'micro' | 'indicator'

/** Exact upstream `SPRING_PRESETS` table. */
export const SPRING_PRESETS: Readonly<Record<SpringPresetName, SpringPresetParams>> = {
  snappy: { stiffness: 420, damping: 30, mass: 0.9 },
  bouncy: { stiffness: 380, damping: 20, mass: 1 },
  default: { stiffness: 380, damping: 26, mass: 1 },
  gentle: { stiffness: 260, damping: 26, mass: 1.05 },
  micro: { stiffness: 440, damping: 24, mass: 0.85 },
  indicator: { stiffness: 430, damping: 32, mass: 0.9 },
}

/** Valid 4-tier motion levels. */
export const MOTION_TIERS: ReadonlySet<PrismMotionLevel> = new Set<PrismMotionLevel>([
  'off',
  'subtle',
  'standard',
  'ultra',
])

/** Input options for {@link springLinear}. */
export interface SpringLinearOptions {
  readonly preset?: SpringPresetName | undefined
  readonly stiffness?: number | undefined
  readonly damping?: number | undefined
  readonly mass?: number | undefined
  readonly velocity?: number | undefined
  readonly restDelta?: number | undefined
  readonly restSpeed?: number | undefined
  readonly sampleCount?: number | undefined
}

/** Solved analytical damped-spring curve returned by {@link springLinear}. */
export interface SolvedSpringCurve {
  readonly easing: string
  readonly durationMs: number
  readonly samples: readonly number[]
  readonly solveAt: (tSec: number) => number
}

/** Options for WAAPI {@link spring}, {@link stagger}, and {@link glideIndicator}. */
export interface SpringAnimationOptions extends SpringLinearOptions {
  readonly slot?: string | undefined
  readonly interrupt?: 'cancel' | 'commit' | undefined
  readonly transformBox?: string | undefined
  readonly transformOrigin?: string | undefined
  readonly fill?: FillMode | undefined
  readonly commitFinal?: boolean | undefined
  readonly applyReducedFinal?: boolean | undefined
  readonly commitOnFinish?: boolean | undefined
  readonly durationMs?: number | undefined
  readonly delay?: number | undefined
  readonly reducedMotion?: boolean | undefined
  readonly motionTier?: PrismMotionLevel | undefined
  readonly scaleAxis?: boolean | undefined
}

/** Options for {@link stagger}. */
export interface StaggerOptions extends SpringAnimationOptions {
  readonly root?: ParentNode | null | undefined
  readonly delayStep?: number | undefined
  readonly stepMs?: number | undefined
  readonly maxDelay?: number | undefined
  readonly initialDelay?: number | undefined
}

/** Options for {@link drawStroke}. */
export interface DrawStrokeOptions {
  readonly selector?: string | undefined
  readonly staggerMs?: number | undefined
  readonly fadeIn?: boolean | undefined
  readonly stiffness?: number | undefined
  readonly damping?: number | undefined
  readonly delay?: number | undefined
  readonly reducedMotion?: boolean | undefined
  readonly motionTier?: PrismMotionLevel | undefined
}

/** Options for {@link triggerIcon}. */
export interface TriggerIconOptions {
  readonly iconRegistry?: Readonly<Record<string, IconMotionSpec>> | undefined
  readonly reducedMotion?: boolean | undefined
  readonly motionTier?: PrismMotionLevel | undefined
  readonly revertAfterMs?: number | undefined
}

/** Options for {@link bindMicroInteractions}. */
export interface MicroInteractionOptions extends TriggerIconOptions {
  readonly cooldownMs?: number | undefined
}

/** Handle returned by {@link spring} and {@link glideIndicator}. */
export interface SpringHandle {
  readonly animation: Animation | null
  readonly durationMs: number
  readonly easing: string
  readonly finished: Promise<void>
  readonly cancel: () => void
}

/** Handle array returned by {@link stagger} and {@link drawStroke}. */
export type SpringGroupHandle = SpringHandle[] & {
  readonly finished: Promise<void[]>
  readonly cancelAll: () => void
}

/** Handle returned by {@link triggerIcon}. */
export interface IconTriggerHandle {
  readonly iconName: string
  readonly stateName: string
  readonly handles: SpringHandle[]
  readonly finished: Promise<void[]>
  readonly cancel: () => void
}

/** Binding handle returned by {@link bindMicroInteractions}. */
export interface MicroInteractionBinding {
  readonly root: Document | HTMLElement | null
  readonly trigger: typeof triggerIcon
  readonly unbind: () => void
}

/** Bounding rectangle input accepted by {@link glideIndicator}. */
export type RectLike = {
  left: number
  top: number
  width: number
  height: number
} | Element | null | undefined

const CACHE = new Map<string, SolvedSpringCurve>()
const ANIMS = new WeakMap<Element, Map<string, Animation>>()
const ROOTS = new WeakMap<object, MicroInteractionBinding>()
const CDS = new WeakMap<Element, number>()
const TIMERS = new WeakMap<Element, ReturnType<typeof setTimeout>>()
const EXCL_CACHE = new WeakMap<object, { tag: number; p: Node | null; cls: string; ig: boolean; v: boolean }>()

const HOST_SEL = 'button, a, [role="button"], summary, [data-icon-host]'
const THOUGHT_CLS_RE = /\b(ag-prism-thought-raw-toggle|ag-prism-thought-overlay)\b/
const FALLBACK_BEZIER = 'cubic-bezier(0.22, 1.25, 0.36, 1)'
const clamp = (v: number, a: number, b: number): number => (Number.isNaN(v) ? a : Math.min(b, Math.max(a, v)))
let exclEpoch = 1

/** Bump the Thought-Translator exclusion WeakMap cache epoch. */
export function invalidateExclusionCache(): void {
  exclEpoch = (exclEpoch + 1) | 0
}

interface ExclusionNodeLike {
  readonly parentElement?: Element | null | undefined
  readonly parentNode?: Node | null | undefined
  readonly className?: unknown
  readonly getAttribute?: ((name: string) => string | null) | undefined
  readonly hasAttribute?: ((name: string) => boolean) | undefined
}

/**
 * Determine whether `el` sits inside a Thought Translator exclusion zone
 * (`[data-prism-ignore]`, `.ag-prism-thought-raw-toggle`, `.ag-prism-thought-overlay`).
 * Uses a 48ms WeakMap bucket cache for 300Hz `pointerover` performance.
 * @param el - Target DOM node or element.
 * @returns `true` if `el` or any ancestor is excluded.
 */
export function isThoughtExcluded(el: unknown): boolean {
  if (el === null || typeof el !== 'object') return false
  const node = el as ExclusionNodeLike
  /* v8 ignore next 3 -- SSR performance.now fallback */
  const nowMs = typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
  const bucket = (nowMs * (1 / 48)) | 0
  const tag = (exclEpoch << 20) ^ bucket
  const hitC = EXCL_CACHE.get(node)
  const topP = node.parentElement ?? node.parentNode ?? null
  const rawTopCls = node.getAttribute?.('class') ?? node.className ?? ''
  const topCls = typeof rawTopCls === 'string' ? rawTopCls : ''
  const topIg = Boolean(node.hasAttribute?.('data-prism-ignore'))
  if (hitC !== undefined && hitC.tag === tag && hitC.p === topP && hitC.cls === topCls && hitC.ig === topIg) {
    return hitC.v
  }

  const visited: Array<{ n: object; p: Node | null; cls: string; ig: boolean }> = []
  let cur: ExclusionNodeLike | null = node
  let res = false
  while (cur !== null && typeof cur === 'object') {
    const p: Node | null = cur.parentElement ?? cur.parentNode ?? null
    const rawCurCls = cur === node ? topCls : (cur.getAttribute?.('class') ?? cur.className ?? '')
    const cls = typeof rawCurCls === 'string' ? rawCurCls : ''
    const ig = cur === node ? topIg : Boolean(cur.hasAttribute?.('data-prism-ignore'))
    if (ig || THOUGHT_CLS_RE.test(cls)) {
      res = true
      visited.push({ n: cur, p, cls, ig })
      break
    }
    const c = EXCL_CACHE.get(cur)
    if (c !== undefined && c.tag === tag && c.p === p && c.cls === cls && c.ig === ig) {
      res = c.v
      break
    }
    visited.push({ n: cur, p, cls, ig })
    cur = p
  }
  for (const it of visited) {
    EXCL_CACHE.set(it.n, { tag, p: it.p, cls: it.cls, ig: it.ig, v: res })
  }
  return res
}

/**
 * Query OS `prefers-reduced-motion: reduce` (or accept an explicit boolean override).
 * @param override - Optional explicit boolean override.
 * @returns `true` if reduced motion is preferred.
 */
export function prefersReducedMotion(override?: boolean): boolean {
  if (typeof override === 'boolean') return override
  /* v8 ignore start -- matchMedia throw fallback */
  try {
    return typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
  /* v8 ignore stop */
}

/**
 * Resolve active motion tier, reading `html[data-ag-cs-motion]` first so
 * `ignoreReducedMotion` works seamlessly; explicit tier options override that policy.
 * @param override - Optional explicit tier (`'off'|'subtle'|'standard'|'ultra'`) or `reducedMotion` boolean.
 * @returns Effective {@link PrismMotionLevel}.
 */
export function getMotionTier(override?: boolean | PrismMotionLevel): PrismMotionLevel {
  if (typeof override === 'string' && MOTION_TIERS.has(override)) {
    return override
  }
  if (override === true) return 'off'

  /* v8 ignore next -- SSR document fallback */
  const root = typeof document !== 'undefined' ? document.documentElement : null
  const raw = root?.getAttribute('data-ag-cs-motion') ?? null
  if (raw !== null && MOTION_TIERS.has(raw as PrismMotionLevel)) {
    return raw as PrismMotionLevel
  }

  if (prefersReducedMotion(override === false ? false : undefined)) return 'off'
  return 'ultra'
}

/**
 * Resolve effective motion tier from animation options.
 * @param opts - Optional animation options with `reducedMotion` / `motionTier`.
 * @returns Effective {@link PrismMotionLevel}.
 */
export function resolveMotionTier(opts?: {
  readonly reducedMotion?: boolean | undefined
  readonly motionTier?: PrismMotionLevel | undefined
}): PrismMotionLevel {
  if (opts !== undefined && typeof opts.reducedMotion === 'boolean') {
    if (opts.reducedMotion) return 'off'
    return opts.motionTier !== undefined && MOTION_TIERS.has(opts.motionTier)
      ? opts.motionTier
      : getMotionTier(false)
  }
  return getMotionTier(opts?.motionTier)
}

/**
 * Check whether CSS `animation-timing-function: linear(0, 1)` is supported by the runtime.
 * @returns `true` when CSS `linear(...)` timing functions are supported.
 */
export function hasLinearCss(): boolean {
  /* v8 ignore start -- CSS.supports throw fallback */
  try {
    if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
      return CSS.supports('animation-timing-function', 'linear(0, 1)')
    }
  } catch {
    return true
  }
  /* v8 ignore stop */
  return true
}

/**
 * Solve an analytical damped spring into a 40-sample CSS `linear(...)` curve
 * with a bounded 64-entry cache.
 * @param opts - Spring preset name or physical parameter options.
 * @returns Solved curve with CSS `linear(...)` string, settled `durationMs`, `samples`, and `solveAt(t)`.
 */
export function springLinear(opts: SpringLinearOptions | SpringPresetName = {}): SolvedSpringCurve {
  const optObj: SpringLinearOptions = typeof opts === 'string' ? { preset: opts } : opts
  const p = optObj.preset !== undefined ? SPRING_PRESETS[optObj.preset] : null
  const k = clamp(optObj.stiffness ?? p?.stiffness ?? 380, 20, 3000)
  const c = clamp(optObj.damping ?? p?.damping ?? 26, 1, 400)
  const m = clamp(optObj.mass ?? p?.mass ?? 1, 0.05, 20)
  const v0 = clamp(optObj.velocity ?? 0, -50, 50)
  const rD = clamp(optObj.restDelta ?? 0.001, 0.0001, 0.05)
  const rS = clamp(optObj.restSpeed ?? 0.001, 0.0001, 0.05)
  const n = Math.round(clamp(optObj.sampleCount ?? 40, 12, 96))

  const key = `${k}|${c}|${m}|${v0}|${rD}|${rS}|${n}`
  const cached = CACHE.get(key)
  if (cached !== undefined) return cached

  const w0 = Math.sqrt(k / m)
  const z = c / (2 * Math.sqrt(k * m))
  let pos: (t: number) => number
  let vel: (t: number) => number

  if (z < 1 - 1e-5) {
    const wd = w0 * Math.sqrt(1 - z * z)
    const b = (v0 - z * w0) / wd
    pos = t => (t <= 0 ? 0 : 1 + Math.exp(-z * w0 * t) * (-Math.cos(wd * t) + b * Math.sin(wd * t)))
    vel = (t) => {
      const cv = Math.cos(wd * t)
      const sv = Math.sin(wd * t)
      return Math.exp(-z * w0 * t) * (-z * w0 * (-cv + b * sv) + wd * sv + b * wd * cv)
    }
  } else if (z > 1 + 1e-5) {
    const g = w0 * Math.sqrt(z * z - 1)
    const r1 = -z * w0 + g
    const r2 = -z * w0 - g
    const c1 = (v0 + r2) / (2 * g)
    const c2 = -1 - c1
    pos = t => (t <= 0 ? 0 : 1 + c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t))
    vel = t => c1 * r1 * Math.exp(r1 * t) + c2 * r2 * Math.exp(r2 * t)
  } else {
    const b = v0 - w0
    pos = t => (t <= 0 ? 0 : 1 + Math.exp(-w0 * t) * (-1 + b * t))
    vel = t => Math.exp(-w0 * t) * (-w0 * (-1 + b * t) + b)
  }

  const dt = 1 / 240
  let endT = 0.08
  for (let t = dt; t <= 3.6; t += dt) {
    if (Math.abs(1 - pos(t)) > rD || Math.abs(vel(t)) > rS) {
      endT = t
    }
  }
  const sec = clamp(endT + dt, 0.08, 3.6)
  const samples: number[] = new Array<number>(n)
  samples[0] = 0
  for (let i = 1; i < n - 1; i += 1) {
    samples[i] = Number(pos((i / (n - 1)) * sec).toFixed(4))
  }
  samples[n - 1] = 1

  const res: SolvedSpringCurve = Object.freeze({
    easing: `linear(${samples.join(', ')})`,
    durationMs: Math.round(sec * 1000),
    samples: Object.freeze(samples),
    solveAt: pos,
  })
  if (CACHE.size >= 64) {
    const first = CACHE.keys().next().value
    /* v8 ignore next -- non-empty Map always has first key */
    if (first !== undefined) CACHE.delete(first)
  }
  CACHE.set(key, res)
  return res
}

/**
 * Populate `--ag-spring-<preset>` CSS custom properties on `root`
 * (`document.documentElement` by default) for CSS transitions & keyframe consumers.
 * @param root - Target root element.
 */
export function syncSpringCssVars(root?: HTMLElement | null): void {
  /* v8 ignore next -- SSR document fallback */
  const target = root ?? (typeof document !== 'undefined' ? document.documentElement : null)
  /* v8 ignore next -- SSR document fallback */
  if (target === null) return
  const linearOk = hasLinearCss()
  for (const preset of Object.keys(SPRING_PRESETS) as SpringPresetName[]) {
    const solved = springLinear(preset)
    target.style.setProperty(`--ag-spring-${preset}`, linearOk ? solved.easing : FALLBACK_BEZIER)
  }
}

/**
 * Remove the spring properties owned by Prism when motion is disabled or the plugin unloads.
 * @param root - Root element that received Prism's spring properties.
 */
export function clearSpringCssVars(root: HTMLElement): void {
  for (const preset of Object.keys(SPRING_PRESETS)) {
    root.style.removeProperty(`--ag-spring-${preset}`)
  }
}

const noop = (durationMs = 0, easing = 'linear'): SpringHandle => ({
  animation: null,
  durationMs,
  easing,
  finished: Promise.resolve(),
  cancel() {},
})

function commitFinal(el: Element, kf: unknown): void {
  const styleTarget = el as { style?: CSSStyleDeclaration }
  /* v8 ignore next -- style always exists on HTMLElement/SVGElement */
  if (!styleTarget.style) return
  type PrimRecord = Record<string, string | number | null | undefined>
  let last: PrimRecord | null = Array.isArray(kf) ? ((kf[kf.length - 1] as PrimRecord | undefined) ?? null) : null
  if (last === null && typeof kf === 'object' && kf !== null) {
    const built: PrimRecord = {}
    for (const [p, v] of Object.entries(kf as Record<string, string | number | Array<string | number> | null | undefined>)) {
      built[p] = Array.isArray(v) ? v[v.length - 1] : v
    }
    last = built
  }
  if (last === null) return
  for (const [p, v] of Object.entries(last)) {
    if (p !== 'offset' && p !== 'easing' && p !== 'composite' && v !== null && v !== undefined) {
      try {
        (styleTarget.style as unknown as Record<string, string>)[p] = String(v)
      /* v8 ignore next -- invalid style property guard */
      } catch {}
    }
  }
}

/**
 * Animate an element using WAAPI and the 4-tier spring motion engine.
 * @param el - Target element.
 * @param kf - Keyframes array or property-indexed keyframes.
 * @param opts - Spring, slot, fill, and tier options.
 * @returns Handle with `animation`, `durationMs`, `easing`, `finished`, and `cancel()`.
 */
export function spring(
  el: Element | null | undefined,
  kf: Keyframe[] | PropertyIndexedKeyframes | null | undefined,
  opts: SpringAnimationOptions = {},
): SpringHandle {
  if (el === null || el === undefined || kf === null || kf === undefined || isThoughtExcluded(el)) {
    return noop()
  }
  const tier = resolveMotionTier(opts)
  const slot = opts.slot ?? 'default'
  let slots = ANIMS.get(el)
  if (slots === undefined) {
    slots = new Map<string, Animation>()
    ANIMS.set(el, slots)
  }
  const prev = slots.get(slot)
  if (prev !== undefined) {
    try {
      if (opts.interrupt === 'commit' && typeof prev.commitStyles === 'function') {
        prev.commitStyles()
      }
      prev.cancel()
    /* v8 ignore next -- detached animation cancel guard */
    } catch {}
    slots.delete(slot)
  }

  const styled = el as { style?: CSSStyleDeclaration }
  if (opts.transformBox !== undefined && styled.style !== undefined) {
    styled.style.transformBox = opts.transformBox
  }
  if (opts.transformOrigin !== undefined && styled.style !== undefined) {
    styled.style.transformOrigin = opts.transformOrigin
  }
  const fill: FillMode = opts.fill ?? 'none'

  if (tier === 'off') {
    if (opts.commitFinal !== false && (fill === 'forwards' || fill === 'both' || opts.applyReducedFinal === true)) {
      commitFinal(el, kf)
    }
    return noop(0, 'step-end')
  }

  const sub = tier === 'subtle'
  const solved = sub ? null : springLinear(opts)
  const durationMs = solved === null
    ? 120
    : (opts.durationMs !== undefined && Number.isFinite(opts.durationMs))
      ? Math.max(16, Math.round(opts.durationMs))
      : solved.durationMs
  const easing = solved === null ? 'ease-out' : (hasLinearCss() ? solved.easing : FALLBACK_BEZIER)
  const useKf = sub && Array.isArray(kf) && kf.length > 2
    ? [...kf.slice(0, 1), ...kf.slice(-1)]
    : kf
  const delay = Math.max(0, (opts.delay ?? 0) || 0)

  if (typeof el.animate !== 'function') {
    if (fill === 'forwards' || fill === 'both') commitFinal(el, useKf)
    return noop(durationMs, easing)
  }

  let anim: Animation | null = null
  try {
    anim = el.animate(useKf, { duration: durationMs, delay, easing, fill })
  } catch {
    try {
      anim = el.animate(useKf, {
        duration: Math.min(durationMs, 360),
        delay,
        easing: sub ? 'ease-out' : FALLBACK_BEZIER,
        fill,
      })
    } catch {
      if (fill === 'forwards' || fill === 'both') commitFinal(el, useKf)
      return noop(durationMs, easing)
    }
  }

  slots.set(slot, anim)
  const activeAnim = anim
  const clr = (): void => {
    if (slots.get(slot) === activeAnim) slots.delete(slot)
  }
  const finPromise = (activeAnim as { finished?: Promise<unknown> }).finished
  const finished: Promise<void> = finPromise !== undefined && typeof finPromise.then === 'function'
    ? finPromise.then(() => {
      clr()
      if (opts.commitOnFinish === true && typeof activeAnim.commitStyles === 'function') {
        try {
          activeAnim.commitStyles()
          activeAnim.cancel()
        /* v8 ignore next -- commitStyles detached guard */
        } catch {}
      }
    }, clr)
    : Promise.resolve()

  return {
    animation: activeAnim,
    durationMs,
    easing,
    finished,
    cancel() {
      try {
        activeAnim.cancel()
      /* v8 ignore next -- cancel guard */
      } catch {}
      clr()
    },
  }
}

function groupWrap(hs: SpringHandle[]): SpringGroupHandle {
  const out = hs as SpringGroupHandle
  Object.defineProperty(out, 'finished', {
    value: Promise.all(hs.map(h => h.finished)),
    enumerable: false,
  })
  Object.defineProperty(out, 'cancelAll', {
    value: () => { hs.forEach((h) => { h.cancel() }) },
    enumerable: false,
  })
  return out
}

/**
 * Stagger spring animations across a selector or element list with tier-aware clamping.
 * @param els - CSS selector string, element, or element array/NodeList.
 * @param kf - Keyframes or per-element callback `(el, index, count) => Keyframe[]`.
 * @param opts - Stagger and spring options.
 * @returns {@link SpringGroupHandle} with `finished` promise and `cancelAll()`.
 */
export function stagger(
  els: string | Element | ArrayLike<Element | null | undefined> | null | undefined,
  kf: Keyframe[] | PropertyIndexedKeyframes | ((el: Element, index: number, count: number) => Keyframe[]),
  opts: StaggerOptions = {},
): SpringGroupHandle {
  let list: Element[] = []
  if (typeof els === 'string') {
    /* v8 ignore next -- SSR document fallback */
    const sc = opts.root ?? (typeof document !== 'undefined' ? document : null)
    if (sc !== null && typeof (sc as { querySelectorAll?: unknown }).querySelectorAll === 'function') {
      list = Array.from(sc.querySelectorAll(els))
    }
  } else if (els !== null && els !== undefined) {
    if (typeof (els as ArrayLike<Element>).length === 'number') {
      list = Array.from(els as ArrayLike<Element | null | undefined>).filter((x): x is Element => Boolean(x))
    } else {
      list = [els as Element]
    }
  }

  const tier = resolveMotionTier(opts)
  const rawS = clamp(opts.delayStep ?? opts.stepMs ?? 28, 0, 400)
  const rawM = clamp(opts.maxDelay ?? 320, 0, 2000)
  const step = tier === 'off' ? 0 : tier === 'subtle' ? Math.min(rawS, 16) : rawS
  const init = tier === 'off' ? 0 : Math.max(0, (opts.initialDelay ?? 0) || 0)
  const maxD = tier === 'off' ? 0 : tier === 'subtle' ? Math.min(rawM, 96) : rawM

  return groupWrap(
    list.map((el, i) =>
      spring(
        el,
        typeof kf === 'function' ? kf(el, i, list.length) : kf,
        {
          stiffness: 360,
          damping: 28,
          ...opts,
          delay: Math.min(maxD, init + i * step),
          slot: opts.slot ?? 'stagger',
        },
      )),
  )
}

function toRect(r: RectLike): { left: number; top: number; width: number; height: number } | null {
  if (r === null || r === undefined) return null
  const rect = typeof (r as Element).getBoundingClientRect === 'function'
    ? (r as Element).getBoundingClientRect()
    : (r as { left: number; top: number; width?: number; height?: number })
  if (Number.isFinite(rect.left) && Number.isFinite(rect.top)) {
    return {
      left: rect.left,
      top: rect.top,
      width: Number(rect.width) || 0,
      height: Number(rect.height) || 0,
    }
  }
  return null
}

/**
 * Run a FLIP indicator glide (`translate3d` + optional `scale`) using `SPRING_PRESETS.indicator`.
 * Supports `(pillEl, prevRect, nextRect, opts)` or `(fromEl, toEl, opts)`.
 * @param el - Indicator element (or `fromEl` in 2-element overload).
 * @param prevR - Previous bounding rect or element.
 * @param nextR - Next bounding rect or options object.
 * @param opts - Spring options.
 * @returns Handle for the active glide animation.
 */
export function glideIndicator(
  el: Element | null | undefined,
  prevR?: RectLike,
  nextR?: RectLike | SpringAnimationOptions,
  opts: SpringAnimationOptions = {},
): SpringHandle {
  if (el === null || el === undefined) return noop()
  let tgt = el
  let fArg: RectLike = prevR
  let tArg: RectLike = nextR as RectLike
  let ro: SpringAnimationOptions = opts

  if (
    toRect(nextR as RectLike) === null
    && prevR !== null
    && prevR !== undefined
    && prevR !== el
    && (typeof (prevR as Element).animate === 'function' || 'tagName' in prevR)
  ) {
    tgt = prevR as Element
    fArg = el
    tArg = prevR
    if (nextR !== null && nextR !== undefined && typeof nextR === 'object') {
      ro = nextR as SpringAnimationOptions
    }
  }

  if (resolveMotionTier(ro) === 'off') return noop(0, 'step-end')
  const from = toRect(fArg)
  const to = toRect(tArg ?? tgt)
  if (to === null || to.width <= 0 || to.height <= 0) return noop()
  if (from === null || from.width <= 0 || from.height <= 0) {
    return spring(
      tgt,
      [{ opacity: 0, transform: 'scale(0.94)' }, { opacity: 1, transform: 'scale(1)' }],
      { ...SPRING_PRESETS.indicator, ...ro, slot: 'glide' },
    )
  }

  const dx = from.left - to.left
  const dy = from.top - to.top
  const sx = from.width / to.width
  const sy = from.height / to.height
  const noSc = Math.abs(sx - 1) < 0.025 && Math.abs(sy - 1) < 0.025
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && noSc) return noop()

  const scOn = ro.scaleAxis !== false && !noSc
  const tf0 = scOn
    ? `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`
    : `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0)`

  return spring(
    tgt,
    [{ transform: tf0 }, { transform: 'translate3d(0, 0, 0) scale(1, 1)' }],
    { ...SPRING_PRESETS.indicator, ...ro, transformOrigin: scOn ? '0 0' : '50% 50%', slot: 'glide' },
  )
}

/**
 * Animate SVG stroke drawing (`strokeDashoffset`) across `root` and matching descendants.
 * Falls back to `data-path-length` or `28` when `getTotalLength` is unavailable.
 * @param root - Root SVG or geometry element.
 * @param opts - Draw stroke options.
 * @returns {@link SpringGroupHandle} covering all animated stroke nodes.
 */
export function drawStroke(root: Element | null | undefined, opts: DrawStrokeOptions = {}): SpringGroupHandle {
  if (root === null || root === undefined) return groupWrap([])
  const sel = opts.selector ?? 'path, line, polyline, circle, ellipse'
  const nodes: Element[] = []
  if (typeof root.matches === 'function' && root.matches(sel)) nodes.push(root)
  if (typeof (root as { querySelectorAll?: unknown }).querySelectorAll === 'function') nodes.push(...Array.from(root.querySelectorAll(sel)))

  const tier = resolveMotionTier(opts)
  const rawS = clamp(opts.staggerMs ?? 45, 0, 300)
  const stepMs = tier === 'subtle' ? Math.min(rawS, 20) : rawS

  return groupWrap(
    nodes.map((node, i) => {
      let len = 28
      const geom = node as SVGGeometryElement
      if (typeof geom.getTotalLength === 'function') {
        try {
          const m = geom.getTotalLength()
          if (m > 0) len = m
        /* v8 ignore next -- SVG getTotalLength error fallback */
        } catch {}
      } else {
        const attrLen = node.getAttribute('data-path-length')
        if (attrLen !== null) len = Number(attrLen) || 28
      }
      const dash = `${Math.ceil(len + 1)}`
      const styled = node as { style?: CSSStyleDeclaration }
      if (styled.style !== undefined) {
        styled.style.strokeDasharray = dash
        styled.style.strokeDashoffset = tier === 'off' ? '0' : dash
        if (tier === 'off' && opts.fadeIn !== false) styled.style.opacity = '1'
      }
      if (tier === 'off') return noop(0, 'step-end')
      return spring(
        node,
        [{ strokeDashoffset: dash, opacity: opts.fadeIn === false ? 1 : 0.35 }, { strokeDashoffset: '0', opacity: 1 }],
        {
          stiffness: opts.stiffness ?? 260,
          damping: opts.damping ?? 26,
          delay: (opts.delay ?? 0) + i * stepMs,
          fill: 'forwards',
          commitOnFinish: true,
          reducedMotion: opts.reducedMotion,
          motionTier: opts.motionTier,
          slot: 'stroke',
        },
      )
    }),
  )
}

function findTarget(el: Element | null | undefined, fromEvent = false): {
  iconEl: Element
  svgEl: Element
  hostEl: Element
  iconName: string
} | null {
  if (el === null || el === undefined || typeof el.getAttribute !== 'function' || isThoughtExcluded(el)) return null
  const elem = el as Element & { closest?: Element['closest']; querySelector?: Element['querySelector'] }
  let ic: Element | null = el.getAttribute('data-anim-icon') ? el : null
  let host: Element | null = ic !== null ? (typeof elem.closest === 'function' ? (elem.closest(HOST_SEL) ?? el) : el) : null
  if (ic === null && typeof elem.closest === 'function') {
    const hit = elem.closest(`[data-anim-icon], ${HOST_SEL}`)
    if (hit?.hasAttribute('data-anim-icon')) {
      ic = hit
      host = hit.closest(HOST_SEL) ?? hit
    } else if (hit !== null) {
      ic = hit.querySelector('[data-anim-icon]')
      if (ic !== null) host = hit
    }
  }
  if (ic === null && !fromEvent && typeof (elem as { querySelector?: unknown }).querySelector === 'function') {
    ic = elem.querySelector('[data-anim-icon]')
    if (ic !== null) host = el
  }
  if (ic === null || isThoughtExcluded(ic)) return null
  const svg = ic.tagName.toLowerCase() === 'svg' ? ic : (ic.querySelector('[data-anim-icon], svg') ?? ic)
  return {
    iconEl: ic,
    svgEl: svg,
    /* v8 ignore next -- host is always set when ic is non-null */
    hostEl: host ?? ic,
    /* v8 ignore next -- [data-anim-icon] selector guarantees non-null attribute */
    iconName: ic.getAttribute('data-anim-icon') ?? '',
  }
}

/**
 * Trigger a spring animation state (`'hover'`, `'launch'`, `'check'`, `'copy'`, `'open'`, etc.)
 * on a `[data-anim-icon]` icon or its host button.
 * @param el - Icon element or enclosing host button.
 * @param state - State name (defaults to `'trigger'`).
 * @param opts - Motion tier, registry override, and `revertAfterMs` options.
 * @returns {@link IconTriggerHandle} for awaiting completion or cancelling.
 */
export function triggerIcon(
  el: Element | null | undefined,
  state = 'trigger',
  opts: TriggerIconOptions = {},
): IconTriggerHandle {
  const t = findTarget(el)
  if (t === null) {
    return { iconName: '', stateName: state, handles: [], finished: Promise.resolve([]), cancel() {} }
  }
  const { iconEl, svgEl, hostEl, iconName } = t
  const tier = resolveMotionTier(opts)
  const spec = opts.iconRegistry?.[iconName] ?? (ICON_SPECS as Record<string, IconMotionSpec | undefined>)[iconName]
  const oldT = TIMERS.get(hostEl)
  if (oldT !== undefined) {
    clearTimeout(oldT)
    TIMERS.delete(hostEl)
  }

  if (state !== '' && state !== 'hover' && state !== 'press') {
    iconEl.setAttribute('data-icon-state', state)
    if (svgEl !== iconEl) svgEl.setAttribute('data-icon-state', state)
  }
  if (iconName === 'copy-check' && (state === 'check' || state === 'copy')) {
    const cp = svgEl.querySelector<HTMLElement>('.ai-part-copy')
    const ck = svgEl.querySelector<HTMLElement>('.ai-part-check')
    if (cp !== null) cp.style.opacity = state === 'check' ? '0' : '1'
    if (ck !== null) ck.style.opacity = state === 'check' ? '1' : '0'
  }
  if (tier === 'subtle' && state === 'hover') {
    return { iconName, stateName: state, handles: [], finished: Promise.resolve([]), cancel() {} }
  }

  const steps: readonly IconAnimationStep[] =
    spec?.states?.[state]
    ?? (state === 'trigger' ? spec?.trigger : undefined)
    ?? spec?.hover
    ?? [{ keyframes: [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], origin: '12px 12px' }]

  const handles: SpringHandle[] = []
  for (const s of steps) {
    const nodes = s.part !== undefined ? Array.from(svgEl.querySelectorAll(s.part)) : [svgEl]
    nodes.forEach((node, i) => {
      if (s.drawStroke === true) {
        handles.push(...drawStroke(node, {
          stiffness: s.stiffness ?? 290,
          damping: s.damping ?? 26,
          reducedMotion: opts.reducedMotion,
          motionTier: opts.motionTier,
        }))
      }
      handles.push(spring(node, s.keyframes as Keyframe[], {
        stiffness: s.stiffness ?? 420,
        damping: s.damping ?? 22,
        mass: s.mass ?? 0.85,
        delay: (s.delay ?? 0) + i * (s.staggerMs ?? 45),
        fill: s.fill ?? 'none',
        transformBox: s.box ?? 'view-box',
        transformOrigin: s.origin || '12px 12px',
        reducedMotion: opts.reducedMotion,
        motionTier: opts.motionTier,
        applyReducedFinal: s.fill === 'forwards' || s.fill === 'both',
        slot: s.slot ?? 'micro',
      }))
    })
  }

  const revMs = (opts.revertAfterMs ?? 0) || 0
  if (revMs > 0 && state === 'check' && iconName === 'copy-check') {
    TIMERS.set(hostEl, setTimeout(() => {
      TIMERS.delete(hostEl)
      triggerIcon(hostEl, 'copy', { ...opts, revertAfterMs: 0 })
    }, revMs))
  }

  return {
    iconName,
    stateName: state,
    handles,
    finished: Promise.all(handles.map(h => h.finished)),
    cancel() { handles.forEach((h) => { h.cancel() }) },
  }
}

function isEditable(el: Element | null): boolean {
  /* v8 ignore next -- callers pass non-null loop elements */
  if (el === null) return false
  const tag = el.tagName.toUpperCase()
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable) return true
  const ce = el.getAttribute('contenteditable')
  return ce === '' || ce === 'true' || ce === 'plaintext-only' || el.getAttribute('role') === 'textbox'
}

const isDis = (el: Element | null): boolean =>
  el === null
  || (el as HTMLButtonElement).disabled || el.getAttribute('disabled') !== null || el.getAttribute('aria-disabled') === 'true'

function findPressBtn(target: Element | null): Element | null {
  /* v8 ignore next -- checked at event handler */
  if (target === null || isThoughtExcluded(target)) return null
  let cur: Element | null = target
  let hit: Element | null = null
  while (cur !== null) {
    if (isEditable(cur) || cur.getAttribute('data-no-press-spring') !== null || isThoughtExcluded(cur)) {
      return null
    }
    if (cur.matches('[data-slot="conversation.input.model"], [data-slot="conversation.input.permission"], [role="treeitem"][data-row-key^="session:"]')) {
      return null
    }
    if (hit === null) {
      const tag = cur.tagName.toUpperCase()
      if (tag === 'BUTTON' || cur.getAttribute('role') === 'button') {
        if (isDis(cur)) return null
        const tid = cur.getAttribute('data-testid') ?? ''
        const cls = cur.getAttribute('class') ?? ''
        if (
          /^(?:model-selector-trigger|permissions-selector-trigger|input-send-button|send-button|input-cancel-button|stop-button|conversation-row-sidebar)$/.test(tid)
          || /\bag-pp2d-/.test(cls)
          || cur.hasAttribute('data-composer-submit')
          || cur.hasAttribute('data-composer-stop')
          || tid === 'agent-input-box'
          || tid === 'conversation-view'
          || cur.hasAttribute('data-composer-card')
          || /\b(surface-composer-card|monaco-editor|cm-editor|ag-prism-thought-raw-toggle|ag-prism-thought-overlay)\b/.test(cls)
        ) {
          return null
        }
        const ed = Boolean(cur.querySelector('textarea, [contenteditable="true"], [role="textbox"]'))
        if (ed) return null
        if (typeof cur.getBoundingClientRect === 'function') {
          const b = cur.getBoundingClientRect()
          if (b.width > 420 || b.height > 96) return null
        }
        hit = cur
      }
    }
    cur = cur.parentElement
  }
  return hit
}

/**
 * Bind delegated `pointerover`, `focusin` (`:focus-visible`), and `pointerdown`
 * spring micro-interactions across `root` (active at `standard` and `ultra` tiers).
 * @param root - Target document or container element.
 * @param opts - Cooldown and motion tier options.
 * @returns {@link MicroInteractionBinding} with `unbind()` disposer.
 */
export function bindMicroInteractions(
  root?: Document | HTMLElement | null,
  opts: MicroInteractionOptions = {},
): MicroInteractionBinding {
  /* v8 ignore next -- SSR document fallback */
  const r = root ?? (typeof document !== 'undefined' ? document : null)
  if (r === null || typeof r.addEventListener !== 'function') {
    return { root: r, unbind() {}, trigger: triggerIcon }
  }
  const existing = ROOTS.get(r)
  if (existing !== undefined) return existing

  const cd = clamp(opts.cooldownMs ?? 150, 40, 1000)
  const gate = (h: Element): boolean => {
    const now = Date.now()
    if (now - (CDS.get(h) ?? 0) < cd) return false
    CDS.set(h, now)
    return true
  }

  const onOver = (e: Event): void => {
    const tier = resolveMotionTier(opts)
    if (tier === 'off' || tier === 'subtle') return
    const target = e.target instanceof Element ? e.target : null
    if (isThoughtExcluded(target)) return
    const t = findTarget(target, true)
    const rel = (e as PointerEvent).relatedTarget as Node | null
    if (t === null || isDis(t.hostEl) || (rel !== null && t.hostEl.contains(rel))) return
    if (gate(t.hostEl)) triggerIcon(t.hostEl, 'hover', opts)
  }

  const onFocus = (e: Event): void => {
    const tier = resolveMotionTier(opts)
    if (tier === 'off' || tier === 'subtle') return
    const target = e.target instanceof Element ? e.target : null
    if (target === null || isThoughtExcluded(target)) return
    try {
      if (!target.matches(':focus-visible')) return
    /* v8 ignore next -- jsdom :focus-visible fallback */
    } catch {}
    const t = findTarget(target, true)
    if (t !== null && !isDis(t.hostEl) && gate(t.hostEl)) {
      triggerIcon(t.hostEl, 'hover', opts)
    }
  }

  const onDown = (e: Event): void => {
    const pe = e as PointerEvent
    if ((typeof pe.button === 'number' && pe.button !== 0) || isThoughtExcluded(pe.target)) return
    const tier = resolveMotionTier(opts)
    if (tier !== 'standard' && tier !== 'ultra') return
    const target = pe.target instanceof Element ? pe.target : null
    // Read the host geometry before icon animation writes invalidate layout.
    const btn = findPressBtn(target)
    const t = findTarget(target, true)
    if (t !== null && !isDis(t.hostEl)) {
      spring(t.svgEl, [{ transform: 'scale(1)' }, { transform: 'scale(0.9)' }, { transform: 'scale(1)' }], {
        stiffness: 520,
        damping: 28,
        mass: 0.7,
        transformBox: 'view-box',
        transformOrigin: '12px 12px',
        reducedMotion: opts.reducedMotion,
        motionTier: opts.motionTier,
        slot: 'press',
      })
    }
    if (btn !== null) {
      const tf = (btn as { style?: CSSStyleDeclaration }).style?.transform.trim() ?? ''
      const kf = tf !== '' && tf !== 'none' && !/^scale\([^)]+\)$/.test(tf)
        ? [{ scale: '1' }, { scale: '0.965' }, { scale: '1' }]
        : [{ transform: 'scale(1)' }, { transform: 'scale(0.965)' }, { transform: 'scale(1)' }]
      spring(btn, kf, {
        stiffness: 520,
        damping: 30,
        mass: 0.72,
        reducedMotion: opts.reducedMotion,
        motionTier: opts.motionTier,
        slot: 'btn-press',
      })
    }
  }

  r.addEventListener('pointerover', onOver, { passive: true })
  r.addEventListener('focusin', onFocus, { passive: true })
  r.addEventListener('pointerdown', onDown, { passive: true })

  const binding: MicroInteractionBinding = {
    root: r,
    trigger: triggerIcon,
    unbind() {
      r.removeEventListener('pointerover', onOver)
      r.removeEventListener('focusin', onFocus)
      r.removeEventListener('pointerdown', onDown)
      ROOTS.delete(r)
    },
  }
  ROOTS.set(r, binding)
  return binding
}
