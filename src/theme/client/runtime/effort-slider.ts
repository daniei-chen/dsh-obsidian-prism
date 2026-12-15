/**
 * Reasoning Effort Slider & Per-Model Effort Memory (Feature #18, R2 zero-crab).
 * Modified 2026-12-13: compare pinned RMvdesi / Obsidian Prism GPL-3.0-only
 * behavior; adapt gestures, settings and memory to native model ownership.
 * Binds dynamically to the active model's `reasoning.efforts` via DSH's
 * `dsh:prism:model-state` / `dsh:prism:select-model` bridge, integrates the
 * Cut-Crystal Voronoi track (`crystal-prism-bar.ts`), 22 golden-ratio starfield
 * particles, `detentTargetIndex` hysteresis, `motionStep` braking curve,
 * `effortSliderModule` (`auto`/`on`/`off`) external yield, and `ag.prism.effortMemory.v1`.
 */

import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import { isPrismMotionSuspended, MOTION_VISIBILITY_EVENT } from '../../shared/window-visibility.ts'
import { getPack, type EffortSettingsPack } from './upstream-effort-i18n.cjs'
import type { PrismAutoMode, PrismEffortSliderMaterial, PrismOnOff, PrismTargetFps } from '../../shared/schema.ts'
import { mountCrystalPrismBar, type CrystalPrismHandle } from './crystal-prism-bar.ts'
import { effortColor } from './model-glyphs.ts'
import { PrismFrameClock, subscribePrismFrames, type PrismFrameSubscription } from './frame-clock.ts'

/** Canonical 7-tier visual effort vocabulary (`off`..`max`). */
export const AG_EFFORT_ORDER = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
/** Effort tier identifier on the 7-tier scale. */
export type EffortOrderId = typeof AG_EFFORT_ORDER[number]

/** `localStorage` key for effort slider animation & tick preferences. */
export const EFFORT_SLIDER_SETTINGS_KEY = 'ag.codexEffortSlider.settings.v1'
/** Previous upstream key, read only until the next explicit settings edit. */
export const LEGACY_EFFORT_SLIDER_SETTINGS_KEY = 'dsh.codexEffortSlider.settings.v1'
/** Persisted settings change notification used by upstream slider integrations. */
export const EFFORT_SLIDER_SETTINGS_EVENT = 'ag:codex-effort-slider:settings'
/** `localStorage` key for per-model remembered reasoning efforts. */
export const EFFORT_MEMORY_KEY = 'ag.prism.effortMemory.v1'

/** Effort slider animation speed preset. */
export type EffortMotionMode = 'fast' | 'quick' | 'full'
/** Effort slider tick mark visibility preset. */
export type EffortTicksMode = 'highlight' | 'dim' | 'hidden'

/** Stored effort slider sub-settings. */
export interface EffortSliderSettings {
  readonly v: 1
  readonly motion: EffortMotionMode
  readonly ticks: EffortTicksMode
}

/** Physics constants for {@link motionStep}. */
export interface EffortMotionParams {
  readonly maxSpeed: number
  readonly accel: number
  readonly decel: number
  readonly snapEps: number
  readonly velEps: number
}

/** Mutable 1D spring/braking physics state for the slider knob. */
export interface EffortMotionState {
  x: number
  v: number
  a: number
  target: number
}

/** Deterministic golden-ratio starfield particle spec. */
export interface EffortStarParticle {
  readonly id: number
  readonly y: number
  readonly phase: number
  readonly threshold: number
  readonly brightness: number
}

/** Per-model effort memory map persisted in `localStorage` (max 64 entries). */
export interface EffortMemoryStore {
  readonly v: 1
  readonly models: Record<string, string>
}

/** Reasoning effort descriptor advertised by `ModelSelect`. */
export interface ModelBridgeEffort {
  readonly id: string
  readonly name: string
  readonly description?: string | undefined
}

/** Model descriptor advertised by `ModelSelect`. */
export interface ModelBridgeModel {
  readonly id: string
  readonly name: string
  readonly description?: string | undefined
  readonly inputModalities?: readonly string[] | undefined
  readonly contextWindow?: number | undefined
  readonly reasoning?: {
    readonly efforts: readonly ModelBridgeEffort[]
    readonly defaultEffort?: string | undefined
  } | undefined
}

/** Provider group advertised by `ModelSelect`. */
export interface ModelBridgeGroup {
  readonly id: string
  readonly name: string
  readonly models: readonly ModelBridgeModel[]
}

/** Snapshot emitted by `ModelSelect` on `dsh:prism:model-state`. */
export interface ModelBridgeSnapshot {
  /** A detached portal can no longer bubble its close event from this owner. */
  readonly owner?: HTMLElement
  readonly current: { provider: string; model: string; reasoningEffort?: string } | null
  readonly groups: readonly ModelBridgeGroup[]
  readonly effectiveEffort: string | undefined
  readonly providerDefaultLabel?: string
  readonly selecting?: boolean
  readonly locked: boolean
  readonly open: boolean
  readonly pane: 'root' | 'model' | 'effort'
  /** Provider being browsed; browsing alone never changes the selected route. */
  readonly browsingProvider?: string | undefined
  /** Read-only catalog preview; browsing never mutates the actual selection or effort memory. */
  readonly preview?: { readonly provider: string; readonly model: string } | undefined
}

/** Configuration passed to {@link EffortSliderController.configure}. */
export interface EffortSliderConfig {
  readonly enabled: boolean
  readonly effortSliderModule: PrismAutoMode
  readonly effortSliderMaterial: PrismEffortSliderMaterial
  readonly effortMemory: PrismOnOff
  readonly localeCode: PrismLocaleCode
  readonly isDark: boolean
  readonly accentTone: string
  readonly palette: string
  readonly ambientIntensity: number
  readonly reduceMotion: boolean
  /** Shared animation cap; omitted values use the Prism default. */
  readonly targetFps?: PrismTargetFps | undefined
}

/** Diagnostic state returned by {@link EffortSliderController.getState}. */
export interface EffortSliderDebugState {
  readonly mode: PrismAutoMode
  readonly rememberEffort: boolean
  readonly mountedPrism: boolean
  readonly memoryGuardActive: boolean
  readonly yieldedToExternal: boolean
  readonly activeEffortId: string | undefined
}

const KNOB_RADIUS = 14
const GOLDEN_RATIO = 0.6180339887498949
const PARTICLE_COUNT = 22
const STARFIELD_MIN = 0.5
// beta.10 vendor/effort-slider/upstream-client.js:183–203, 413–437, 1215–1231.
const STAR_MEAN_SECONDS = 1.5
const STAR_SPREAD = 0.08
const STAR_QUICK_SLOWDOWN = 2.6
const MAX_MEMORY_ENTRIES = 64

/** Physics preset for `'full'` smooth braking animation. */
export const EFFORT_MOTION_FULL: EffortMotionParams = Object.freeze({
  maxSpeed: 3.2,
  accel: 28,
  decel: 18,
  snapEps: 0.0015,
  velEps: 0.01,
})

/** Physics preset for `'fast'` ~70ms snap animation (default). */
export const EFFORT_MOTION_FAST: EffortMotionParams = Object.freeze({
  maxSpeed: 18,
  accel: 260,
  decel: 180,
  snapEps: 0.002,
  velEps: 0.04,
})

/** Physics preset for `'quick'` instant jump. */
export const EFFORT_MOTION_QUICK: EffortMotionParams = Object.freeze({
  maxSpeed: 1e6,
  accel: 1e9,
  decel: 1e9,
  snapEps: 1e-4,
  velEps: 1e6,
})

function starHash01(index: number, salt: number): number {
  const value = ((index + 1) * salt * 2654435761) % 4294967296
  return ((value >>> 8) % 1000) / 1000
}

/** 22 deterministic golden-ratio starfield particles rendered in `.ces-stars`. */
export const EFFORT_PARTICLES: readonly EffortStarParticle[] = (() => {
  type MutableStarParticle = { id: number; y: number; phase: number; threshold: number; brightness: number }
  const items: MutableStarParticle[] = []
  const byPhase: number[] = []
  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const b = STARFIELD_MIN + (1 - STARFIELD_MIN) * starHash01(i, 61)
    items.push({
      id: i,
      y: 0,
      phase: ((i + 1) * GOLDEN_RATIO) % 1,
      threshold: i / PARTICLE_COUNT,
      brightness: Math.round(b * 1000) / 1000,
    })
    byPhase.push(i)
  }
  /* v8 ignore next -- index bounded within PARTICLE_COUNT */
  const atArr = <T>(arr: readonly T[], i: number, fb: T): T => arr[i] ?? fb
  /* v8 ignore next -- items populated with PARTICLE_COUNT entries above */
  const fallbackParticle: MutableStarParticle = items[0] ?? {
    id: 0,
    y: 0,
    phase: 0,
    threshold: 0,
    brightness: 0.5,
  }
  byPhase.sort((a, b) => atArr(items, a, fallbackParticle).phase - atArr(items, b, fallbackParticle).phase)
  const slots = [10, 21, 1, 8, 19, 6, 17, 4, 15, 2, 13, 20, 0, 11, 18, 9, 16, 7, 14, 5, 12, 3]
  for (let r = 0; r < PARTICLE_COUNT; r += 1) {
    const idx = atArr(byPhase, r, 0)
    const slot = atArr(slots, r, r)
    const item = atArr(items, idx, fallbackParticle)
    item.y = Math.round((8 + (slot / (PARTICLE_COUNT - 1)) * 84) * 100) / 100
  }
  return Object.freeze(items.map(item => Object.freeze(item)))
})()

function clamp01(v: number): number {
  return !Number.isFinite(v) || v <= 0 ? 0 : v >= 1 ? 1 : v
}

function clampAbs(v: number, limit: number): number {
  const m = Math.max(0, limit)
  return v > m ? m : v < -m ? -m : v
}

function isOpenPanel(panel: HTMLElement): boolean {
  if (!panel.isConnected || panel.closest('[hidden], [inert], [aria-hidden="true"], [data-state="closed"]')) return false
  for (let element: HTMLElement | null = panel; element !== null; element = element.parentElement) {
    if (element.style.display === 'none' || element.style.visibility === 'hidden') return false
  }
  return true
}

const modelRoot = '[data-model-selector-root]'

/** Native equivalent of model-sync-helper.js: match the actual menu, never a peer's setter. */
function openModelRoot(doc: Document): HTMLElement | null {
  const focused = doc.activeElement?.closest<HTMLElement>(modelRoot)
  if (focused && isOpenPanel(focused)) return focused
  return [...doc.querySelectorAll<HTMLElement>(modelRoot)].reverse().find(isOpenPanel) ?? null
}

/**
 * Compute normalized track percentage `[0, 1]` for detent index `index` of `count` steps.
 * @param index - Zero-based step index.
 * @param count - Total effort steps.
 * @returns Normalized position in `[0, 1]`.
 */
export function pctFromIndex(index: number, count: number): number {
  if (count <= 1) return 0
  return Math.max(0, Math.min(count - 1, Math.round(index))) / (count - 1)
}

/**
 * Map a normalized track percentage `[0, 1]` to the nearest detent index.
 * @param pct - Normalized track position.
 * @param count - Total effort steps.
 * @returns Clamped step index.
 */
export function indexFromPct(pct: number, count: number): number {
  if (count <= 1) return 0
  return Math.max(0, Math.min(count - 1, Math.round(clamp01(pct) * (count - 1))))
}

/**
 * Hysteresis detent snapper: requires `1/3` step travel past current index to advance
 * or `1/3` step travel back to retreat, eliminating boundary jitter.
 * @param currentIndex - Currently active detent index (`-1` for initial snap).
 * @param ptrPct - Normalized pointer position `[0, 1]`.
 * @param count - Total number of detents.
 * @returns Target detent index.
 */
export function detentTargetIndex(currentIndex: number, ptrPct: number, count: number): number {
  const p = clamp01(ptrPct)
  if (count <= 1) return 0
  if (currentIndex < 0 || currentIndex >= count) return indexFromPct(p, count)
  const step = 1 / (count - 1)
  let idx = currentIndex
  if (p >= idx * step) {
    while (idx < count - 1 && p >= (idx + 1 / 3) * step - 1e-9) idx += 1
  } else {
    while (idx > 0 && p <= (idx - 1 / 3) * step + 1e-9) idx -= 1
  }
  return idx
}

/**
 * Format CSS `calc(...)` horizontal offset for `.ces-knob` at `pct`.
 * @param pct - Normalized track position `[0, 1]`.
 * @param radiusPx - Knob radius in pixels (default `14`).
 * @returns CSS length expression.
 */
export function knobOffsetOf(pct: number, radiusPx = KNOB_RADIUS): string {
  const p = clamp01(pct)
  const r = Number.isFinite(radiusPx) ? radiusPx : KNOB_RADIUS
  return `calc(${r}px + (100% - ${r * 2}px) * ${p})`
}

/**
 * Check whether the slider knob motion state has settled at `target`.
 * @param state - Knob motion state.
 * @param params - Active motion parameters.
 * @returns `true` if position and velocity are within settle tolerances.
 */
export function motionSettled(state: EffortMotionState, params: EffortMotionParams = EFFORT_MOTION_FULL): boolean {
  const dist = Math.abs(state.target - state.x)
  const vel = Math.abs(state.v)
  return dist <= params.snapEps && vel <= params.velEps
}

/**
 * Advance knob position one frame using the `v^2 / (2 * decel)` braking distance law
 * so the knob reaches `target` with zero overshoot.
 * @param state - Mutable knob motion state.
 * @param dtSeconds - Frame delta in seconds.
 * @param params - Active motion parameters.
 */
export function motionStep(
  state: EffortMotionState,
  dtSeconds: number,
  params: EffortMotionParams = EFFORT_MOTION_FULL,
): void {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return
  const dt = Math.min(0.05, dtSeconds)
  const target = clamp01(state.target)
  const x = clamp01(state.x)
  const v = Number.isFinite(state.v) ? state.v : 0
  const diff = target - x
  const dist = Math.abs(diff)
  if (dist <= params.snapEps && Math.abs(v) <= params.velEps) {
    state.x = target
    state.v = 0
    state.a = 0
    return
  }
  const dir = diff >= 0 ? 1 : -1
  const a = (v * dir >= 0 && (v * v) / (2 * params.decel) >= dist) ? -dir * params.decel : dir * params.accel
  const nextV = clampAbs(v + a * dt, params.maxSpeed)
  const nextX = x + nextV * dt
  if ((target - x) * (target - nextX) <= 0) {
    state.x = target
    state.v = 0
    state.a = 0
    return
  }
  state.a = a
  if (nextX <= 0) {
    state.v = Math.max(0, nextV)
    state.x = 0
  } else if (nextX >= 1) {
    state.v = Math.min(0, nextV)
    state.x = 1
  } else {
    state.v = nextV
    state.x = nextX
  }
}

/**
 * Exponentially decay pointer flick velocity after idle time before release projection.
 * @param rawSpeed - Last pointer speed in normalized units/sec.
 * @param idleSeconds - Time elapsed since last pointer movement.
 * @returns Decayed speed.
 */
export function decayPointerSpeed(rawSpeed: number, idleSeconds: number): number {
  if (idleSeconds <= 0.05) return rawSpeed
  const out = rawSpeed * Math.exp(-(idleSeconds - 0.05) / 0.035)
  return Math.abs(out) < 1e-4 ? 0 : out
}

/**
 * Project release target detent index using decayed pointer flick velocity.
 * @param ptrPct - Normalized pointer position at release.
 * @param rawSpeed - Pointer speed at release.
 * @param idleSeconds - Idle time prior to pointerup.
 * @param count - Total effort steps.
 * @returns Target step index.
 */
export function releaseIndexFor(
  ptrPct: number,
  rawSpeed: number,
  idleSeconds: number,
  count: number,
): number {
  const v = decayPointerSpeed(rawSpeed, idleSeconds)
  return indexFromPct(clamp01(ptrPct + v * 0.09), count)
}

/**
 * Return the `EffortMotionParams` preset corresponding to `mode`.
 * @param mode - Motion mode (`'fast' | 'quick' | 'full'`).
 * @returns Motion parameter struct.
 */
export function motionParamsForMode(mode: EffortMotionMode): EffortMotionParams {
  if (mode === 'quick') return EFFORT_MOTION_QUICK
  if (mode === 'full') return EFFORT_MOTION_FULL
  return EFFORT_MOTION_FAST
}

function defaultSettings(): EffortSliderSettings {
  return { v: 1, motion: 'fast', ticks: 'highlight' }
}

/**
 * Read effort slider sub-settings (`motion`, `ticks`) from `localStorage`.
 * @param storage - Optional Storage implementation (defaults to `window.localStorage`).
 * @returns Normalized effort slider settings.
 */
export function readEffortSliderSettings(storage?: Pick<Storage, 'getItem'>): EffortSliderSettings {
  try {
    /* v8 ignore next -- SSR localStorage guard */
    const store = storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage)
    const raw = store?.getItem(EFFORT_SLIDER_SETTINGS_KEY) || store?.getItem(LEGACY_EFFORT_SLIDER_SETTINGS_KEY)
    if (raw === null || raw === undefined || raw === '') return defaultSettings()
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return defaultSettings()
    const value = parsed as { motion?: unknown; ticks?: unknown; reducedMotion?: unknown }
    const motion: EffortMotionMode =
      value.motion === 'quick' || value.motion === 'full' ? value.motion
        : !value.motion && value.reducedMotion === true ? 'quick' : 'fast'
    const ticks: EffortTicksMode =
      value.ticks === 'dim' || value.ticks === 'hidden' ? value.ticks : 'highlight'
    return { v: 1, motion, ticks }
  } catch {
    return defaultSettings()
  }
}

/**
 * Persist effort slider sub-settings (`motion`, `ticks`) to `localStorage`.
 * @param patch - Partial settings update.
 * @param storage - Optional Storage override.
 * @returns Normalized saved settings.
 */
export function writeEffortSliderSettings(
  patch: Partial<Pick<EffortSliderSettings, 'motion' | 'ticks'>>,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): EffortSliderSettings {
  const cur = readEffortSliderSettings(storage)
  const next: EffortSliderSettings = {
    v: 1,
    motion: patch.motion === 'quick' || patch.motion === 'full' || patch.motion === 'fast'
      ? patch.motion
      : cur.motion,
    ticks: patch.ticks === 'dim' || patch.ticks === 'hidden' || patch.ticks === 'highlight'
      ? patch.ticks
      : cur.ticks,
  }
  let store: Pick<Storage, 'getItem' | 'setItem'> | undefined
  try {
    /* v8 ignore next -- SSR localStorage guard */
    store = storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage)
    store?.setItem(EFFORT_SLIDER_SETTINGS_KEY, JSON.stringify(next))
  } catch {
    /* v8 ignore next -- storage quota fallback */
  }
  try {
    if (typeof window !== 'undefined' && store === window.localStorage) {
      window.dispatchEvent(new window.CustomEvent(EFFORT_SLIDER_SETTINGS_EVENT, { detail: next }))
    }
  } catch { /* Notifications cannot make a settings edit fail. */ }
  return next
}

/**
 * Reset effort slider sub-settings back to defaults (`fast`, `highlight`).
 * @param storage - Optional Storage override.
 * @returns Default effort slider settings.
 */
export function resetEffortSliderSettings(
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): EffortSliderSettings {
  return writeEffortSliderSettings({ motion: 'fast', ticks: 'highlight' }, storage)
}

/**
 * Load per-model remembered reasoning efforts from `localStorage` (`ag.prism.effortMemory.v1`).
 * @param storage - Optional Storage override.
 * @returns Validated effort memory store.
 */
export function loadEffortMemory(storage?: Pick<Storage, 'getItem'>): EffortMemoryStore {
  const models: Record<string, string> = Object.create(null) as Record<string, string>
  try {
    /* v8 ignore next -- SSR localStorage guard */
    const store = storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage)
    const raw = store?.getItem(EFFORT_MEMORY_KEY)
    if (raw === null || raw === undefined || raw === '') return { v: 1, models }
    const parsed = JSON.parse(raw) as { models?: unknown }
    if (typeof parsed.models === 'object' && parsed.models !== null && !Array.isArray(parsed.models)) {
      let count = 0
      for (const [k, v] of Object.entries(parsed.models)) {
        if (count >= MAX_MEMORY_ENTRIES) break
        const key = k.trim()
        // Native adapter IDs are opaque, including their case.
        const val = typeof v === 'string' ? v.trim() : ''
        if (key !== '' && val !== '') {
          models[key] = val
          count += 1
        }
      }
    }
  } catch {
    // Ignore corrupt memory payloads.
  }
  return { v: 1, models }
}

/**
 * Persist per-model remembered reasoning efforts to `localStorage` (capped at 64 entries).
 * @param storeData - Effort memory map to write.
 * @param storage - Optional Storage override.
 */
export function saveEffortMemory(
  storeData: EffortMemoryStore,
  storage?: Pick<Storage, 'setItem'>,
): void {
  const entries = Object.entries(storeData.models).slice(-MAX_MEMORY_ENTRIES)
  const bounded: Record<string, string> = Object.create(null) as Record<string, string>
  for (const [k, v] of entries) {
    bounded[k] = v
  }
  try {
    /* v8 ignore next -- SSR localStorage guard */
    const store = storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage)
    store?.setItem(EFFORT_MEMORY_KEY, JSON.stringify({ v: 1, models: bounded }))
  } catch {
    /* v8 ignore next -- storage quota fallback */
  }
}

/**
 * Remember a chosen `effortId` for `${provider}/${model}` in `localStorage`.
 * @param provider - Model provider identifier.
 * @param model - Model identifier.
 * @param effortId - Selected effort identifier.
 * @param storage - Optional Storage override.
 */
export function rememberModelEffort(
  provider: string,
  model: string,
  effortId: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): void {
  const key = `${provider}/${model}`.trim()
  const val = effortId.trim()
  if (!provider.trim() || !model.trim() || val === '') return
  const mem = loadEffortMemory(storage)
  if (mem.models[key] === val) return
  delete mem.models[key]
  mem.models[key] = val
  saveEffortMemory(mem, storage)
}

/**
 * Look up the remembered effort for `${provider}/${model}` if present.
 * @param provider - Model provider identifier.
 * @param model - Model identifier.
 * @param storage - Optional Storage override.
 * @returns Remembered effort identifier or `undefined`.
 */
export function getRememberedModelEffort(
  provider: string,
  model: string,
  storage?: Pick<Storage, 'getItem'>,
): string | undefined {
  const key = `${provider}/${model}`.trim()
  if (!provider.trim() || !model.trim()) return undefined
  return loadEffortMemory(storage).models[key]
}

function isReadOnlyAutoEffort(efforts: readonly { id: string | undefined; name: string }[]): boolean {
  const effort = efforts[0]
  // A provider-default entry is a separate native choice, even if its label says Auto.
  return efforts.length === 1 && effort?.id !== undefined
    && effortColor(effort.id, effort.name) === 'auto'
    && [effort.id, effort.name].some(value => /^(auto|自动|自動)$/i.test(value.trim()))
}

export function hasExternalEffortSlider(doc: Document | undefined): boolean {
  if (!doc) return false
  const win = doc.defaultView as unknown as { __agCodexEffortSliderInstance?: { __prismOwned?: boolean } } | null
  const instance = win?.__agCodexEffortSliderInstance
  if (instance != null && instance.__prismOwned !== true) return true
  const style = doc.getElementById('ag-codex-effort-slider-styles')
  return style !== null && style.getAttribute('data-ag-prism-slider') !== '1'
}

/** Only a currently advertised provider level can be replayed from the catalog. */
export function rememberedCatalogLevel(memory: EffortMemoryStore | undefined, provider: string, model: ModelBridgeModel): ModelBridgeEffort | undefined {
  const id = memory?.models[`${provider}/${model.id}`]
  const reasoning = model.reasoning
  if (!id || !reasoning || (reasoning.defaultEffort !== undefined && isReadOnlyAutoEffort(reasoning.efforts))) return undefined
  return reasoning.efforts.find(level => level.id === id)
}

interface MountedEffortControls {
  panel: HTMLElement
  valueEl: HTMLElement
  track: HTMLElement
  knob: HTMLElement | null
  ticksEl: HTMLElement | null
  tickEls: HTMLSpanElement[]
  starsEl: HTMLElement | null
  info: {
    efforts: readonly { id: string | undefined; name: string }[]
    currentIdx: number
    provider: string
    model: string
  }
  sliderSettings: EffortSliderSettings
  curIdx: number
  dragging: boolean
  commitIndex: (nextIdx: number, dragPosition?: number) => void
  cancelDrag: () => void
  paintPosition: (position: number) => void
  syncInPlace: (
    nextInfo: {
      efforts: readonly { id: string | undefined; name: string }[]
      currentIdx: number
      provider: string
      model: string
    },
    targetPct: number,
    nextSliderSettings: EffortSliderSettings,
  ) => void
}

/**
 * Controller managing the interactive Reasoning Effort Slider inside `ModelSelect`,
 * Starfield or Cut-Crystal materials, external slider coexistence (`auto`/`on`/`off`),
 * and per-model effort memory synchronization.
 */
export class EffortSliderController {
  private config: EffortSliderConfig = {
    enabled: true,
    effortSliderModule: 'auto',
    effortSliderMaterial: 'starfield',
    effortMemory: 'on',
    localeCode: 'en',
    isDark: true,
    accentTone: 'follow',
    palette: 'obsidian',
    ambientIntensity: 1,
    reduceMotion: false,
  }
  private modelState: ModelBridgeSnapshot | null = null
  private modelOwner: HTMLElement | null = null
  private lastAppliedModelKey = ''
  private mountedSection: HTMLElement | null = null
  private mountedControls: MountedEffortControls | null = null
  private mountedSig = ''
  private nativeEffort: { element: HTMLElement; hidden: HTMLElement['hidden'] } | null = null
  private crystalHandle: CrystalPrismHandle | null = null
  private frameSubscription: PrismFrameSubscription | undefined
  private readonly frameClock = new PrismFrameClock()
  private labelRise?: Animation
  private peakGlow?: Animation
  private knobAnimation: EffortMotionParams | undefined
  private motionState: EffortMotionState = { x: 0, v: 0, a: 0, target: 0 }
  private settingsOpen = false
  private settingsPress: { x: number; y: number; timer: number } | undefined
  private destroyed = false
  private storage: Pick<Storage, 'getItem' | 'setItem'> | undefined

  private readonly onModelState = (ev: Event): void => {
    /* v8 ignore next -- listener removed synchronously in destroy() */
    if (this.destroyed) return
    const detail = (ev as CustomEvent<ModelBridgeSnapshot | null | undefined>).detail
    if (detail === undefined || detail === null) return
    const origin = ev.target instanceof Element ? ev.target.closest<HTMLElement>(modelRoot) : null
    if (!detail.open) {
      const closing = detail.owner ?? origin
      if (closing && closing !== this.modelOwner) return
      this.modelState = null
      this.modelOwner = null
      this.lastAppliedModelKey = ''
      this.unmountSection()
      if (closing && this.doc) {
        const peer = openModelRoot(this.doc)
        if (peer && peer !== closing) peer.dispatchEvent(new CustomEvent('dsh:prism:query-model-state'))
      }
      return
    }
    const owner = origin ?? (this.doc ? openModelRoot(this.doc) : null)
    if (owner && !isOpenPanel(owner)) return
    if (owner !== this.modelOwner) {
      if (this.modelOwner && isOpenPanel(this.modelOwner) && this.modelOwner.contains(this.doc?.activeElement ?? null)) return
      this.unmountSection(false)
      this.lastAppliedModelKey = ''
      this.modelOwner = owner
    }
    this.modelState = detail
    this.handleEffortMemoryOnSwitch()
    this.syncDom()
  }

  private readonly onModelFocus = (ev: FocusEvent): void => {
    const root = ev.target instanceof Element ? ev.target.closest<HTMLElement>(modelRoot) : null
    if (root && root !== this.modelOwner && isOpenPanel(root)) {
      root.dispatchEvent(new CustomEvent('dsh:prism:query-model-state'))
    }
  }

  private readonly onDocPointerDown = (ev: PointerEvent): void => {
    if (!this.settingsOpen || this.mountedSection === null) return
    const popup = this.mountedSection.querySelector('.ces-set')
    if (popup !== null && ev.target instanceof Node && !popup.contains(ev.target)) {
      this.settingsOpen = false
      this.syncDom()
    }
  }

  private readonly cancelSettingsPress = (): void => {
    if (this.settingsPress) this.doc?.defaultView?.clearTimeout(this.settingsPress.timer)
    this.settingsPress = undefined
  }

  private readonly onSettingsKeyDown = (ev: KeyboardEvent): void => {
    if (ev.defaultPrevented || ev.isComposing || !this.settingsOpen || ev.key !== 'Escape') return
    ev.preventDefault()
    ev.stopPropagation()
    this.closeSettings()
  }

  private closeSettings(): void {
    this.settingsOpen = false
    // Move focus while both nodes are still connected. Removing the focused
    // button first emits a blur outside the native menu and closes its owner.
    this.mountedControls?.track.focus({ preventScroll: true })
    this.mountedSection?.querySelector('.ces-set')?.remove()
  }

  private readonly onVisibilityChange = (): void => {
    const suspended = isPrismMotionSuspended(this.doc)
    this.mountedSection?.setAttribute('data-effort-suspended', String(suspended))
    if (suspended) {
      this.cancelSettingsPress()
      this.stopAnimations()
      this.mountedControls?.cancelDrag()
      this.crystalHandle?.setPointerClient(-9999, -9999)
    } else {
      this.crystalHandle?.invalidate()
      this.syncDom()
    }
  }

  private readonly onViewResize = (): void => {
    this.renderCrystal(false, true)
  }

  private readonly onSettingsChange = (): void => { this.syncDom() }

  private readonly onStorage = (event: StorageEvent): void => {
    if (event.storageArea !== null && event.storageArea !== this.storage) return
    if (event.key === null || event.key === EFFORT_SLIDER_SETTINGS_KEY || event.key === LEGACY_EFFORT_SLIDER_SETTINGS_KEY) {
      this.syncDom()
    }
  }

  private readonly onViewBlur = (): void => {
    this.cancelSettingsPress()
    this.mountedControls?.cancelDrag()
    this.syncDom()
  }

  /**
   * @param doc - Target Document instance (optional in SSR).
   * @param storage - Optional Storage override for tests.
   */
  constructor(
    private readonly doc: Document | undefined,
    storage?: Pick<Storage, 'getItem' | 'setItem'>,
  ) {
    /* v8 ignore next -- SSR localStorage guard */
    try { this.storage = storage ?? doc?.defaultView?.localStorage } catch { /* Storage can be unavailable. */ }
  }

  /** Attach event listeners and query initial `ModelSelect` state. */
  attach(): void {
    /* v8 ignore next -- SSR or destroyed guard */
    if (this.destroyed || this.doc === undefined) return
    this.doc.addEventListener('dsh:prism:model-state', this.onModelState)
    this.doc.addEventListener('focusin', this.onModelFocus)
    this.doc.addEventListener('pointerdown', this.onDocPointerDown)
    this.doc.addEventListener('pointerup', this.cancelSettingsPress)
    this.doc.addEventListener('pointercancel', this.cancelSettingsPress)
    // Consume Escape before the native menu's document/React handlers so only
    // this nested settings popup closes.
    this.doc.defaultView?.addEventListener('keydown', this.onSettingsKeyDown, true)
    this.doc.addEventListener('visibilitychange', this.onVisibilityChange)
    this.doc.defaultView?.addEventListener(MOTION_VISIBILITY_EVENT, this.onVisibilityChange)
    this.doc.defaultView?.addEventListener('resize', this.onViewResize)
    this.doc.defaultView?.addEventListener('blur', this.onViewBlur)
    this.doc.defaultView?.addEventListener('storage', this.onStorage)
    this.doc.defaultView?.addEventListener(EFFORT_SLIDER_SETTINGS_EVENT, this.onSettingsChange)
    openModelRoot(this.doc)?.dispatchEvent(
      new CustomEvent('dsh:prism:query-model-state'),
    )
    this.syncDom()
  }

  /**
   * Update active Prism settings and re-evaluate coexistence & DOM rendering.
   * @param next - Updated configuration.
   */
  configure(next: EffortSliderConfig): void {
    if (next.enabled && next.effortMemory === 'on'
      && (!this.config.enabled || this.config.effortMemory !== 'on')) {
      this.lastAppliedModelKey = ''
    }
    this.config = next
    this.syncDom()
  }

  /**
   * Read current controller diagnostics for status & tests.
   * @returns Current coexistence, memory, and mount state.
   */
  getState(): EffortSliderDebugState {
    const ext = hasExternalEffortSlider(this.doc)
    const yielded = this.config.effortSliderModule === 'auto' && ext
    return {
      mode: this.config.effortSliderModule,
      rememberEffort: this.config.effortMemory === 'on',
      mountedPrism: this.mountedSection?.isConnected === true,
      memoryGuardActive: !this.destroyed && this.config.enabled && this.config.effortMemory === 'on' && !yielded,
      yieldedToExternal: yielded,
      activeEffortId: this.modelState?.effectiveEffort,
    }
  }

  /** Unmount slider UI, cancel animations, and remove event listeners. */
  destroy(): void {
    this.destroyed = true
    this.doc?.removeEventListener('dsh:prism:model-state', this.onModelState)
    this.doc?.removeEventListener('focusin', this.onModelFocus)
    this.doc?.removeEventListener('pointerdown', this.onDocPointerDown)
    this.doc?.removeEventListener('pointerup', this.cancelSettingsPress)
    this.doc?.removeEventListener('pointercancel', this.cancelSettingsPress)
    this.doc?.defaultView?.removeEventListener('keydown', this.onSettingsKeyDown, true)
    this.doc?.removeEventListener('visibilitychange', this.onVisibilityChange)
    this.doc?.defaultView?.removeEventListener(MOTION_VISIBILITY_EVENT, this.onVisibilityChange)
    this.doc?.defaultView?.removeEventListener('resize', this.onViewResize)
    this.doc?.defaultView?.removeEventListener('blur', this.onViewBlur)
    this.doc?.defaultView?.removeEventListener('storage', this.onStorage)
    this.doc?.defaultView?.removeEventListener(EFFORT_SLIDER_SETTINGS_EVENT, this.onSettingsChange)
    this.modelState = null
    this.modelOwner = null
    this.unmountSection()
  }

  private getActiveModelEfforts(): {
    efforts: readonly { id: string | undefined; name: string }[]
    currentIdx: number
    provider: string
    model: string
  } | null {
    const cur = this.modelState?.preview ?? this.modelState?.current
    if (cur === null || cur === undefined) return null
    const group = this.modelState?.groups.find(g => g.id === cur.provider)
    const model = group?.models.find(m => m.id === cur.model)
    const declared = model?.reasoning?.efforts ?? []
    if (declared.length === 0) return null
    // DSH adapters can advertise unsorted levels. Keep unknown ids in their
    // adapter slots, sorting only known strengths (Nwflower's ladder convention).
    const strength: Readonly<Record<string, number>> = {
      none: 0, off: 0, minimal: 1, light: 2, low: 3, medium: 4,
      high: 5, on: 5, xhigh: 6, max: 7, ultra: 8,
    }
    const rank = (id: string): number | undefined => Object.hasOwn(strength, id) ? strength[id] : undefined
    const ranked = declared.filter(e => rank(e.id) !== undefined)
      .sort((a, b) => (rank(a.id) ?? 0) - (rank(b.id) ?? 0))
    let next = 0
    const efforts: { id: string | undefined; name: string }[] = declared.map(e => rank(e.id) === undefined ? e : ranked[next++] ?? e)
    if (model?.reasoning?.defaultEffort === undefined) {
      efforts.unshift({ id: undefined, name: this.modelState?.providerDefaultLabel ?? translatePrism(this.config.localeCode, 'effortProviderDefault') })
    }
    const effId = this.modelState?.preview ? model?.reasoning?.defaultEffort : this.modelState?.effectiveEffort
    const idx = Math.max(0, efforts.findIndex(e => e.id === effId))
    return { efforts, currentIdx: idx, provider: cur.provider, model: cur.model }
  }

  private dispatchSelectEffort(provider: string, model: string, effortId: string | undefined): void {
    if (this.modelState?.preview || this.modelState?.locked || !this.config.enabled) return
    /* v8 ignore next -- SSR document guard */
    if (this.doc === undefined) return
    // Persist only the host's eventual snapshot, never an unacknowledged request.
    const root = this.modelOwner
    if (!root || !isOpenPanel(root) || this.modelState?.current?.provider !== provider || this.modelState.current.model !== model) return
    root.dispatchEvent(new CustomEvent('dsh:prism:select-model', {
      bubbles: true,
      detail: { provider, model, ...effortId === undefined ? {} : { reasoningEffort: effortId } },
    }))
  }

  private handleEffortMemoryOnSwitch(): void {
    if (this.modelState?.preview) return
    if (!this.config.enabled || this.config.effortMemory !== 'on') return
    if (this.config.effortSliderModule === 'auto' && hasExternalEffortSlider(this.doc)) {
      this.lastAppliedModelKey = ''
      return
    }
    if (this.modelState?.selecting === true || this.mountedControls?.dragging === true) return
    const info = this.getActiveModelEfforts()
    if (info === null) {
      this.lastAppliedModelKey = ''
      return
    }
    const modelKey = `${info.provider}/${info.model}`
    const currentEffort = this.modelState?.effectiveEffort
    // The first snapshot belongs to the host's current selection, not a user model switch.
    // A sole native Auto tier is descriptive; never replay memory as a selection.
    if (this.lastAppliedModelKey === '' || this.lastAppliedModelKey === modelKey || isReadOnlyAutoEffort(info.efforts)) {
      this.lastAppliedModelKey = modelKey
      if (currentEffort !== undefined && info.efforts.some(e => e.id === currentEffort)) {
        rememberModelEffort(info.provider, info.model, currentEffort, this.storage)
      } else if (currentEffort === undefined) {
        const memory = loadEffortMemory(this.storage)
        if (Object.hasOwn(memory.models, modelKey)) {
          delete memory.models[modelKey]
          saveEffortMemory(memory, this.storage)
        }
      }
      return
    }
    const remembered = getRememberedModelEffort(info.provider, info.model, this.storage)
    if (
      remembered !== undefined
      && remembered !== currentEffort
      && info.efforts.some(e => e.id === remembered)
    ) {
      // Retain the previous key while locked so the next unlocked snapshot can restore.
      if (this.modelState?.locked === true) return
      this.lastAppliedModelKey = modelKey
      this.dispatchSelectEffort(info.provider, info.model, remembered)
    } else {
      this.lastAppliedModelKey = modelKey
      if (currentEffort !== undefined && info.efforts.some(e => e.id === currentEffort)) {
        rememberModelEffort(info.provider, info.model, currentEffort, this.storage)
      }
    }
  }

  private stopAnimations(): void {
    this.labelRise?.cancel()
    this.peakGlow?.cancel()
    this.labelRise = this.peakGlow = undefined
    this.frameSubscription?.stop()
    this.frameSubscription = undefined
    this.frameClock.reset()
    this.knobAnimation = undefined
  }

  private unmountSection(restoreFocus = true): void {
    this.cancelSettingsPress()
    this.mountedControls?.cancelDrag()
    const heldFocus = this.mountedSection?.contains(this.doc?.activeElement ?? null) === true
    this.stopAnimations()
    this.crystalHandle?.dispose()
    this.crystalHandle = null
    this.mountedSection?.remove()
    this.mountedSection = null
    this.mountedControls = null
    this.mountedSig = ''
    this.settingsOpen = false
    if (this.nativeEffort !== null) {
      this.nativeEffort.element.hidden = this.nativeEffort.hidden
      if (restoreFocus && heldFocus && !this.nativeEffort.hidden && this.nativeEffort.element.isConnected) {
        this.nativeEffort.element.querySelector<HTMLElement>('[aria-checked="true"], button')?.focus({ preventScroll: true })
      }
      this.nativeEffort = null
    }
  }

  private hideNativeEffort(panel: HTMLElement): void {
    const element = panel.querySelector<HTMLElement>('[data-model-native-effort]')
    if (this.nativeEffort?.element === element) return
    if (this.nativeEffort !== null) this.nativeEffort.element.hidden = this.nativeEffort.hidden
    this.nativeEffort = element === null ? null : { element, hidden: element.hidden }
    if (element !== null) {
      const heldFocus = element.contains(this.doc?.activeElement ?? null)
      element.hidden = true
      if (heldFocus) this.mountedControls?.track.focus({ preventScroll: true })
    }
  }

  private renderStars(doc: Document, starsEl: HTMLElement, targetPct: number, mode: EffortMotionMode, energy?: number): void {
    const strength = clamp01(energy ?? targetPct)
    const speed = Math.max(0.35, 2 * strength)
    const duration = STAR_MEAN_SECONDS * 2 / speed * (mode === 'quick' ? STAR_QUICK_SLOWDOWN : 1)
    const visible = energy === undefined ? Math.min(PARTICLE_COUNT, Math.floor((targetPct + 0.02) * PARTICLE_COUNT) + 1)
      : Math.round(strength * PARTICLE_COUNT)
    const key = `${duration.toFixed(5)}:${visible}`
    if (starsEl.dataset.cesTiming === key) return
    starsEl.dataset.cesTiming = key
    if (starsEl.childElementCount === 0) {
      for (const p of EFFORT_PARTICLES) {
        const star = doc.createElement('span')
        star.className = 'ces-star'
        star.style.top = `${p.y}%`
        star.style.setProperty('--ces-star-x', `${(p.phase * 100).toFixed(2)}%`)
        const dot = doc.createElement('i')
        dot.className = 'ces-star__dot'
        dot.style.opacity = String(p.brightness)
        dot.style.transform = `scale(${p.brightness})`
        star.appendChild(dot)
        starsEl.appendChild(star)
      }
    }
    // Retain each running animation's current time. Rewriting its CSS duration
    // on every input would remap all elapsed time to the new speed and jump.
    const running = new Map<Element, Animation>()
    if (starsEl.isConnected && starsEl.dataset.starMotion === 'full') {
      for (const animation of starsEl.getAnimations?.({ subtree: true }) ?? []) {
        const target = (animation.effect as KeyframeEffect | null)?.target
        if (target?.parentElement === starsEl && (animation as CSSAnimation).animationName === 'ces-star-sweep') {
          running.set(target, animation)
        }
      }
    }
    for (const p of EFFORT_PARTICLES) {
      const star = starsEl.children[p.id] as HTMLElement | undefined
      if (star !== undefined) {
        const period = duration * (1 - STAR_SPREAD + 2 * STAR_SPREAD * starHash01(p.id, 29))
        const animation = running.get(star)
        const baseMs = animation?.effect?.getTiming().duration
        const hidden = p.id >= visible
        if (!hidden && !star.hidden && animation?.updatePlaybackRate && typeof baseMs === 'number' && baseMs > 0) {
          animation.updatePlaybackRate(baseMs / (period * 1000))
        } else {
          const phase = (p.phase + starHash01(p.id, 53) * 0.03) % 1
          star.style.setProperty('--ces-star-duration', `${period.toFixed(3)}s`)
          star.style.setProperty('--ces-star-delay', `${(-phase * period).toFixed(3)}s`)
        }
        if (star.hidden !== hidden) star.hidden = hidden
      }
    }
  }

  private syncSettingsPopup(
    doc: Document,
    sec: HTMLElement,
    sliderSettings: EffortSliderSettings,
    t: (k: Parameters<typeof translatePrism>[1]) => string,
    previousFocus?: string,
  ): void {
    const existingPopup = sec.querySelector('.ces-set')
    if (!this.settingsOpen) {
      existingPopup?.remove()
      return
    }
    if (existingPopup instanceof HTMLElement && existingPopup.dataset.cesLocale === this.config.localeCode) {
      for (const button of existingPopup.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')) {
        const selected = button.dataset.cesSetting === sliderSettings.motion || button.dataset.cesSetting === sliderSettings.ticks
        button.classList.toggle('is-active', selected)
        button.setAttribute('aria-pressed', String(selected))
      }
      return
    }
    const popup = doc.createElement('div')
    popup.className = 'ces-set'
    popup.setAttribute('data-ces-settings', '1')
    popup.dataset.cesLocale = this.config.localeCode
    popup.setAttribute('role', 'dialog')
    popup.setAttribute('aria-label', t('effortSliderTitle'))
    const pack = getPack(this.config.localeCode)
    const focused = previousFocus ?? (existingPopup?.contains(doc.activeElement)
      ? (doc.activeElement as HTMLElement).dataset.cesSetting : undefined)

    const group = (name: string, selected: string, options: Array<[string, keyof EffortSettingsPack, keyof EffortSettingsPack]>,
      apply: (value: string) => void): HTMLElement => {
      const container = doc.createElement('div')
      container.className = 'ces-set-group'
      const label = doc.createElement('div')
      label.className = 'ces-set-label'
      label.textContent = name
      const row = doc.createElement('div')
      row.className = 'ces-set-row'
      for (const [value, textKey, hintKey] of options) {
        const button = doc.createElement('button')
        button.type = 'button'
        button.className = selected === value ? 'ces-set-btn is-active' : 'ces-set-btn'
        button.textContent = pack[textKey]
        button.title = pack[hintKey]
        button.setAttribute('aria-pressed', String(selected === value))
        button.dataset.cesSetting = value
        button.addEventListener('click', event => {
          event.stopPropagation()
          // Native popovers can prevent pointer focus; keep the selected control
          // focused before rebuilding the slider row.
          button.focus({ preventScroll: true })
          apply(value)
          this.syncDom()
        })
        row.append(button)
      }
      container.append(label, row)
      return container
    }

    const motionRow = group(pack.motionLbl, sliderSettings.motion, [
      ['fast', 'fastLbl', 'fastHint'], ['quick', 'quickLbl', 'quickHint'], ['full', 'fullLbl', 'fullHint'],
    ], value => writeEffortSliderSettings({ motion: value as EffortMotionMode }, this.storage))
    const ticksRow = group(pack.ticksLbl, sliderSettings.ticks, [
      ['highlight', 'hiLbl', 'hiHint'], ['dim', 'dimLbl', 'dimHint'], ['hidden', 'hidLbl', 'hidHint'],
    ], value => writeEffortSliderSettings({ ticks: value as EffortTicksMode }, this.storage))

    const actions = doc.createElement('div')
    actions.className = 'ces-set-row'
    const copyBtn = doc.createElement('button')
    copyBtn.type = 'button'
    copyBtn.className = 'ces-set-btn'
    copyBtn.textContent = pack.copyBtn
    copyBtn.dataset.cesSetting = 'copy'
    copyBtn.addEventListener('click', async event => {
      event.stopPropagation()
      try {
        const clipboard = doc.defaultView?.navigator.clipboard
        if (!clipboard) throw new Error('Clipboard unavailable')
        await clipboard.writeText(JSON.stringify({ settings: readEffortSliderSettings(this.storage),
          state: this.getState() }, null, 2))
        if (copyBtn.isConnected) copyBtn.textContent = pack.copiedBtn
      } catch {
        if (copyBtn.isConnected) copyBtn.title = t('operationError')
      }
    })

    const resetBtn = doc.createElement('button')
    resetBtn.type = 'button'
    resetBtn.className = 'ces-set-btn'
    resetBtn.textContent = pack.resetBtn
    resetBtn.dataset.cesSetting = 'reset'
    resetBtn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      resetBtn.focus({ preventScroll: true })
      resetEffortSliderSettings(this.storage)
      this.syncDom()
    })

    const closeBtn = doc.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'ces-set-btn'
    closeBtn.textContent = pack.closeBtn
    closeBtn.dataset.cesSetting = 'close'
    closeBtn.addEventListener('click', event => { event.stopPropagation(); this.closeSettings() })
    actions.append(copyBtn, resetBtn, closeBtn)
    popup.append(motionRow, ticksRow, actions)
    if (existingPopup !== null) {
      existingPopup.replaceWith(popup)
    } else {
      sec.appendChild(popup)
    }
    if (focused) popup.querySelector<HTMLElement>(`[data-ces-setting="${focused}"]`)?.focus({ preventScroll: true })
  }

  private syncDom(): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined || this.destroyed) return
    const yielded = this.config.effortSliderModule === 'auto' && hasExternalEffortSlider(this.doc)
    if (!this.config.enabled || this.config.effortSliderModule === 'off' || yielded) {
      this.unmountSection()
      return
    }

    const owner = this.modelOwner
    const panels = '[data-model-selector-panel]'
    // Older hosts expose one sibling panel. A scoped menu must never borrow
    // that fallback while the provider submenu or a closing portal is present.
    const panel = [...(owner ?? this.doc).querySelectorAll<HTMLElement>(panels)].reverse()
      .find(item => item.closest(modelRoot) === owner && isOpenPanel(item))
      ?? (owner && !owner.hasAttribute('data-prism-native-model') && isOpenPanel(owner)
        && this.doc.querySelectorAll(modelRoot).length === 1
        ? [...this.doc.querySelectorAll<HTMLElement>(panels)].reverse().find(item => !item.closest(modelRoot) && isOpenPanel(item))
        : undefined)
    if (panel === undefined || this.modelState === null || !this.modelState.open
      || this.modelState.pane === 'model'
      || (this.modelState.browsingProvider !== undefined && this.modelState.browsingProvider !== this.modelState.current?.provider
        && this.modelState.preview?.provider !== this.modelState.browsingProvider)) {
      this.unmountSection()
      return
    }

    const info = this.getActiveModelEfforts()
    if (info === null) {
      this.unmountSection()
      return
    }

    const sliderSettings = readEffortSliderSettings(this.storage)
    const settingsFocus = this.mountedSection?.contains(this.doc.activeElement)
      ? (this.doc.activeElement as HTMLElement).dataset.cesSetting : undefined
    const count = info.efforts.length
    const activeEffort = info.efforts[info.currentIdx]
    const targetPct = pctFromIndex(info.currentIdx, count)
    const t = (k: Parameters<typeof translatePrism>[1]): string => translatePrism(this.config.localeCode, k)
    const hideLock = count > 1
    const readOnlyAuto = isReadOnlyAutoEffort(info.efforts)
    const structSig = `${info.provider}/${info.model}:${JSON.stringify(info.efforts)}|${sliderSettings.motion}|${sliderSettings.ticks}|${this.config.reduceMotion ? 1 : 0}|${this.config.localeCode}|${this.config.effortSliderMaterial}|${this.modelState.preview ? 'preview' : 'active'}`

    if (
      this.mountedSection !== null
      && this.mountedSection.parentElement === panel
      && this.mountedControls !== null
      && this.mountedSig === structSig
    ) {
      this.mountedControls.syncInPlace(info, targetPct, sliderSettings)
      this.hideNativeEffort(panel)
      this.syncSettingsPopup(this.doc, this.mountedSection, sliderSettings, t, settingsFocus)
      return
    }

    const restoreTrackFocus = this.mountedControls?.track === this.doc.activeElement
    this.cancelSettingsPress()
    this.mountedControls?.cancelDrag()
    this.stopAnimations()
    this.motionState.target = targetPct
    this.motionState.x = targetPct
    this.motionState.v = 0
    this.motionState.a = 0

    if (this.mountedSection === null || this.mountedSection.parentElement !== panel) {
      this.unmountSection()
      const section = this.doc.createElement('div')
      section.className = 'ces-ag-section'
      section.setAttribute('data-ag-owned', '1')
      section.setAttribute('data-ag-prism-root', '')
      section.setAttribute('data-ag-i18n-skip', '1')
      section.setAttribute('translate', 'no')
      section.setAttribute('data-effort-slot', 'true')
      panel.appendChild(section)
      this.mountedSection = section
    }

    const sec = this.mountedSection
    sec.toggleAttribute('data-effort-preview', this.modelState.preview !== undefined)
    this.mountedSig = structSig
    sec.setAttribute('data-effort-suspended', String(isPrismMotionSuspended(this.doc)))

    const row = this.doc.createElement('div')
    row.className = 'ces-ag-effort-row'
    row.setAttribute('data-effort-material', this.config.effortSliderMaterial)
    if (hideLock) row.setAttribute('data-ag-orch-p', '1')
    else row.setAttribute('data-testid', 'orchestrator-effort-bar')

    const head = this.doc.createElement('div')
    head.className = 'ces-ag-effort-head'
    const titleEl = this.doc.createElement('span')
    titleEl.className = 'ces-ag-effort-title'
    titleEl.textContent = t('effortSliderTitle')
    const valueEl = this.doc.createElement('span')
    valueEl.className = 'ces-ag-effort-value'
    /* v8 ignore next -- activeEffort name fallback */
    valueEl.textContent = activeEffort?.name ?? ''
    head.append(titleEl, valueEl)
    row.appendChild(head)

    const inline = this.doc.createElement('div')
    inline.className = 'ces-inline'

    const track = this.doc.createElement('div')
    track.className = 'ces-track ag-cs-orch-track'
    track.setAttribute('role', readOnlyAuto ? 'status' : 'slider')
    // Keep programmatic focus for native-menu/settings handoff without advertising a tab-stop control.
    track.setAttribute('tabindex', readOnlyAuto ? '-1' : '0')
    if (readOnlyAuto) {
      track.setAttribute('aria-label', activeEffort?.name ?? '')
    } else {
      track.setAttribute('aria-label', t('effortSliderTitle'))
      track.setAttribute('aria-valuemin', '0')
      track.setAttribute('aria-valuemax', String(Math.max(0, count - 1)))
      track.setAttribute('aria-valuenow', String(info.currentIdx))
      /* v8 ignore next -- activeEffort name fallback */
      track.setAttribute('aria-valuetext', activeEffort?.name ?? '')
      track.setAttribute('aria-disabled', String(this.modelState.locked || this.modelState.preview !== undefined || count < 2))
    }
    track.style.setProperty('--ces-fill', knobOffsetOf(this.motionState.x))

    const cv = this.config.effortSliderMaterial === 'crystal' ? this.doc.createElement('canvas') : null
    if (cv !== null) {
      cv.className = 'ag-cs-orch-canvas'
      cv.setAttribute('data-orch-crystal-canvas', 'true')
      cv.setAttribute('aria-hidden', 'true')
      track.appendChild(cv)
    }

    const doc = this.doc
    const starfield = cv === null
    if (starfield) {
      track.toggleAttribute('data-ces-static', this.config.reduceMotion)
      const fill = doc.createElement('div')
      fill.className = 'ces-fill'
      fill.setAttribute('aria-hidden', 'true')
      const sheen = doc.createElement('span')
      sheen.className = 'ces-energy-sheen'
      fill.appendChild(sheen)
      track.appendChild(fill)
    }
    let starsEl: HTMLElement | null = null
    if (hideLock && (this.config.effortSliderMaterial === 'starfield' || (sliderSettings.motion === 'full' && !this.config.reduceMotion))) {
      starsEl = doc.createElement('div')
      starsEl.className = 'ces-stars'
      starsEl.setAttribute('aria-hidden', 'true')
      starsEl.setAttribute('data-star-motion', !this.config.reduceMotion && (this.config.effortSliderMaterial === 'starfield' || sliderSettings.motion === 'full') ? 'full' : 'static')
      track.appendChild(starsEl)
    }

    const syncMaterial = (ladder: typeof info.efforts, index: number, position: number): void => {
      const level = ladder[index]
      const color = effortColor(level?.id, level?.name)
      if (sec.dataset.prismEffortColor !== color) sec.dataset.prismEffortColor = color
      if (row.dataset.prismEffortColor !== color) row.dataset.prismEffortColor = color
      if (!starfield) {
        if (starsEl !== null) this.renderStars(doc, starsEl, position, sliderSettings.motion)
        return
      }
      // Harness locks input while acknowledging the requested level. Hiding the
      // stars for that transient lock would discard the active CSS animations.
      const locked = (this.modelState?.locked === true && !this.modelState.preview && !this.modelState.selecting) || ladder.length < 2
      const offIndex = ladder[0]?.id === undefined ? 1 : 0
      const first = ladder[offIndex]
      const hasOff = effortColor(first?.id, first?.name) === 'off'
      const off = color === 'off'
      // On an Off/On ladder the only active level is also the energy floor.
      const start = hasOff && offIndex + 1 < ladder.length ? pctFromIndex(offIndex + 1, ladder.length) : 0
      const energy = locked || position <= start || (off && !hasOff) ? 0 : (position - start) / (1 - start)
      row.toggleAttribute('data-ces-max', !off && !locked && (color === 'max' || color === 'ultra'))
      track.toggleAttribute('data-ces-off', off && position <= pctFromIndex(index, ladder.length))
      track.style.setProperty('--ces-energy', energy.toFixed(3))
      if (starsEl !== null) {
        this.renderStars(doc, starsEl, position, sliderSettings.motion, energy)
        starsEl.style.opacity = energy === 0 ? '0' : (0.6 + 0.4 * energy).toFixed(3)
      }
    }
    syncMaterial(info.efforts, info.currentIdx, targetPct)

    let ticksEl: HTMLElement | null = null
    const tickEls: HTMLSpanElement[] = []
    if (sliderSettings.ticks !== 'hidden' && count > 1) {
      ticksEl = this.doc.createElement('div')
      ticksEl.className = 'ces-ticks'
      ticksEl.setAttribute('data-ticks-mode', sliderSettings.ticks)
      for (let i = 0; i < count; i += 1) {
        const tick = this.doc.createElement('span')
        const isReached = i <= info.currentIdx
        tick.className = isReached && sliderSettings.ticks === 'highlight' ? 'ces-tick is-on' : 'ces-tick'
        tick.style.left = knobOffsetOf(pctFromIndex(i, count))
        ticksEl.appendChild(tick)
        tickEls.push(tick)
      }
      track.appendChild(ticksEl)
    }

    let knob: HTMLDivElement | null = null
    if (hideLock) {
      knob = this.doc.createElement('div')
      knob.className = 'ces-knob'
      knob.style.left = knobOffsetOf(this.motionState.x)
      track.appendChild(knob)
    }

    // Upstream applyVisualPct separates the continuous pointer from the
    // detent selected by the current motion mode. Only the latter is submitted.
    const syncTicks = (position: number, settings: EffortSliderSettings): void => {
      tickEls.forEach((tick, index) => {
        const reached = position + 1e-4 >= pctFromIndex(index, tickEls.length)
        tick.classList.toggle('is-on', settings.ticks === 'highlight' && reached)
      })
    }
    // Match the upstream label rise and peak feedback with owned animations.
    // A drag may preview the last label; wait for native confirmation to glow.
    let confirmed = info.currentIdx
    const showLabel = (name: string, index: number, acknowledged: boolean): void => {
      const changed = valueEl.textContent !== name
      const peak = index === count - 1 && count > 1 && effortColor(info.efforts[index]?.id, name) !== 'off'
      const enteringPeak = acknowledged && peak && confirmed !== index
      if (acknowledged) confirmed = index
      if (changed) valueEl.textContent = name
      if (!peak) this.peakGlow?.cancel()
      if (this.config.reduceMotion || isPrismMotionSuspended(doc) || typeof valueEl.animate !== 'function') return
      if (changed) {
        this.labelRise?.cancel()
        this.labelRise = valueEl.animate([
          { transform: 'translateY(20%) scale(.98)', opacity: 0.15 },
          { opacity: 1, offset: 0.6 },
          { transform: 'translateY(-2%) scale(1.01)', offset: 0.85 },
          { transform: 'none', opacity: 1 },
        ], { duration: 240, easing: 'cubic-bezier(.2,.85,.25,1)' })
      }
      if (enteringPeak) {
        this.peakGlow?.cancel()
        this.peakGlow = valueEl.animate([
          { textShadow: '0 0 2px currentColor' },
          { textShadow: '0 0 9px currentColor', offset: 0.3 },
          { textShadow: '0 0 14px transparent' },
        ], { duration: 400, easing: 'cubic-bezier(.16,1,.3,1)' })
      }
    }
    const controls: MountedEffortControls = {
      panel,
      valueEl,
      track,
      knob,
      ticksEl,
      tickEls,
      starsEl,
      info,
      sliderSettings,
      curIdx: info.currentIdx,
      dragging: false,
      cancelDrag: () => { controls.dragging = false },
      // Like beta.10 applyVisualPct, show the selected label immediately but
      // derive tick crossings, energy and particle speed from the moving knob.
      paintPosition: (position) => {
        const offset = knobOffsetOf(position)
        track.style.setProperty('--ces-fill', offset)
        if (knob !== null) knob.style.left = offset
        syncTicks(position, controls.sliderSettings)
        syncMaterial(controls.info.efforts, controls.curIdx, position)
      },
      commitIndex: (nextIdx: number, dragPosition?: number): void => {
        if (readOnlyAuto || this.destroyed || this.mountedControls !== controls || !track.isConnected
          || this.modelState?.locked === true || this.modelState?.preview) return
        const curInfo = controls.info
        const curCount = curInfo.efforts.length
        const clamped = Math.max(0, Math.min(curCount - 1, nextIdx))
        const chosen = curInfo.efforts[clamped]
        /* v8 ignore next -- clamped index guarantees chosen exists */
        if (chosen === undefined) return
        controls.curIdx = clamped
        const nextPct = dragPosition ?? pctFromIndex(clamped, curCount)
        this.motionState.target = nextPct
        if (track.getAttribute('aria-valuenow') !== String(clamped)) {
          showLabel(chosen.name, clamped, false)
          track.setAttribute('aria-valuenow', String(clamped))
          track.setAttribute('aria-valuetext', chosen.name)
        }
        if (dragPosition !== undefined || controls.sliderSettings.motion === 'quick' || this.config.reduceMotion) {
          this.knobAnimation = undefined
          this.motionState.x = nextPct
          this.motionState.v = 0
          this.motionState.a = 0
        } else {
          this.startKnobLoop(track, controls.sliderSettings.motion)
        }
        controls.paintPosition(this.motionState.x)
        this.crystalHandle?.invalidate()
        this.renderCrystal(true)
        // The native directory owns deduplication; its rendered snapshot can lag rapid input.
        if (dragPosition === undefined) this.dispatchSelectEffort(curInfo.provider, curInfo.model, chosen.id)
      },
      syncInPlace: (nextInfo, nextTargetPct, nextSliderSettings): void => {
        controls.info = nextInfo
        controls.sliderSettings = nextSliderSettings
        if (!readOnlyAuto) track.setAttribute('aria-disabled', String(this.modelState?.locked === true || this.modelState?.preview !== undefined || nextInfo.efforts.length < 2))
        if (this.modelState?.locked === true) controls.cancelDrag()
        // Pending native acknowledgements must not pull an active gesture back
        // to the previously rendered tier. Final success/failure reconciles it.
        const keepGesture = controls.dragging || this.modelState?.selecting === true
        const visibleIdx = keepGesture ? controls.curIdx : nextInfo.currentIdx
        const visiblePct = controls.dragging ? this.motionState.x
          : keepGesture ? pctFromIndex(visibleIdx, nextInfo.efforts.length) : nextTargetPct
        controls.curIdx = visibleIdx
        this.motionState.target = visiblePct
        const params = motionParamsForMode(nextSliderSettings.motion)
        if (nextSliderSettings.motion === 'quick' || this.config.reduceMotion || motionSettled(this.motionState, params)) {
          this.knobAnimation = undefined
          this.motionState.x = visiblePct
          this.motionState.v = 0
          this.motionState.a = 0
        }
        const nextEffort = nextInfo.efforts[visibleIdx]
        /* v8 ignore next -- nextEffort name fallback */
        const nextLabel = nextEffort?.name ?? ''
        // Install the new color before starting keyframes that use currentColor.
        controls.paintPosition(this.motionState.x)
        showLabel(nextLabel, visibleIdx, !keepGesture)
        if (readOnlyAuto) {
          track.setAttribute('aria-label', nextLabel)
        } else {
          track.setAttribute('aria-valuenow', String(visibleIdx))
          track.setAttribute('aria-valuetext', nextLabel)
        }
        if (this.knobAnimation === undefined && !motionSettled(this.motionState, params)) {
          this.startKnobLoop(track, nextSliderSettings.motion)
        }
        this.crystalHandle?.invalidate()
        this.renderCrystal()
      },
    }
    this.mountedControls = controls

    const isCurrent = (): boolean => !this.destroyed && !isPrismMotionSuspended(this.doc)
      && this.mountedControls === controls && track.isConnected && isOpenPanel(panel)
    const updatePointer = (event: PointerEvent, wake = false): void => {
      const press = this.settingsPress
      if (press && (event.clientX - press.x) ** 2 + (event.clientY - press.y) ** 2 > 36) this.cancelSettingsPress()
      if (!isCurrent() || this.config.reduceMotion) return
      this.crystalHandle?.setPointerClient(event.clientX, event.clientY)
      this.renderCrystal(wake)
    }
    const clearPointer = (): void => {
      if (!isCurrent() || this.config.reduceMotion) return
      this.crystalHandle?.setPointerClient(-9999, -9999)
      this.renderCrystal()
    }
    track.addEventListener('pointerenter', (event) => { updatePointer(event) })
    track.addEventListener('pointermove', (event) => { updatePointer(event) })
    track.addEventListener('pointerleave', clearPointer)
    track.addEventListener('pointercancel', () => { this.cancelSettingsPress(); clearPointer() })
    track.addEventListener('pointerup', this.cancelSettingsPress)
    track.addEventListener('pointerleave', this.cancelSettingsPress)
    track.addEventListener('pointerdown', (event) => {
      this.cancelSettingsPress()
      if (event.button === 0 && isCurrent() && doc.defaultView) {
        this.settingsPress = { x: event.clientX, y: event.clientY, timer: doc.defaultView.setTimeout(() => {
          this.settingsPress = undefined
          if (!isCurrent()) return
          controls.cancelDrag()
          this.settingsOpen = true
          this.syncDom()
        }, 500) }
      }
      if (event.button === 0 && this.modelState?.locked !== true) updatePointer(event, true)
    })

    track.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.isComposing || !isCurrent()
        || !(event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey)) return
      event.preventDefault()
      event.stopPropagation()
      this.settingsOpen = true
      this.syncDom()
      sec.querySelector<HTMLElement>('.ces-set button')?.focus({ preventScroll: true })
    })

    if (hideLock) {
      const pointerTarget: {
        setPointerCapture?: (pointerId: number) => void
        hasPointerCapture?: (pointerId: number) => boolean
        releasePointerCapture?: (pointerId: number) => void
      } = track
      let lastPtrPct = targetPct
      let lastMoveAt = performance.now()
      let lastSpeed = 0
      let pointerId: number | undefined

      const pctFromClientX = (clientX: number): number | null => {
        const rect = track.getBoundingClientRect()
        if (!Number.isFinite(clientX) || rect.width <= 0) return null
        const usable = Math.max(1, rect.width - KNOB_RADIUS * 2)
        return clamp01((clientX - (rect.left + KNOB_RADIUS)) / usable)
      }

      const motionMode = (): EffortMotionMode => this.config.reduceMotion ? 'quick' : controls.sliderSettings.motion
      const ownsPointer = (event: PointerEvent): boolean => pointerId === event.pointerId
      controls.cancelDrag = (): void => {
        controls.dragging = false
        const captured = pointerId
        pointerId = undefined
        lastSpeed = 0
        try {
          if (captured !== undefined && pointerTarget.hasPointerCapture?.(captured)) pointerTarget.releasePointerCapture?.(captured)
        } catch { /* The host can detach a captured track. */ }
      }

      track.addEventListener('pointerdown', (e) => {
        if (e.defaultPrevented || !isCurrent() || e.button !== 0 || controls.dragging
          || this.modelState?.locked === true || this.modelState?.preview) return
        const position = pctFromClientX(e.clientX)
        if (position === null) return
        e.preventDefault()
        e.stopPropagation()
        track.focus({ preventScroll: true })
        pointerId = e.pointerId
        try { if (pointerId !== undefined) pointerTarget.setPointerCapture?.(pointerId) } catch { /* Capture is optional. */ }
        controls.dragging = true
        lastPtrPct = position
        lastMoveAt = performance.now()
        lastSpeed = 0
        const snapped = indexFromPct(lastPtrPct, controls.info.efforts.length)
        controls.commitIndex(snapped, position)
      })

      track.addEventListener('pointermove', (e) => {
        if (!isCurrent() || !controls.dragging || !ownsPointer(e)) return
        const now = performance.now()
        const nextPct = pctFromClientX(e.clientX)
        if (nextPct === null) return
        const dt = (now - lastMoveAt) / 1000
        if (dt > 1e-4 && dt < 0.25) lastSpeed = lastSpeed * 0.55 + (nextPct - lastPtrPct) / dt * 0.45
        else lastSpeed = 0
        lastPtrPct = nextPct
        lastMoveAt = now
        const snapped = motionMode() === 'fast'
          ? detentTargetIndex(controls.curIdx, nextPct, controls.info.efforts.length)
          : indexFromPct(nextPct, controls.info.efforts.length)
        controls.commitIndex(snapped, nextPct)
      })

      const finishDrag = (e: PointerEvent): void => {
        if (!isCurrent() || !controls.dragging || !ownsPointer(e)) return
        const position = pctFromClientX(e.clientX) ?? lastPtrPct
        const idleSec = (performance.now() - lastMoveAt) / 1000
        const count = controls.info.efforts.length
        const mode = motionMode()
        const finalIdx = mode === 'fast' ? detentTargetIndex(controls.curIdx, position, count)
          : mode === 'quick' ? indexFromPct(position, count) : releaseIndexFor(position, lastSpeed, idleSec, count)
        // The release can arrive without a final move. Both branches below repaint the knob.
        if (!this.config.reduceMotion) this.crystalHandle?.setPointerClient(e.clientX, e.clientY)
        controls.cancelDrag()
        if (controls.info.efforts[finalIdx]?.id !== this.modelState?.effectiveEffort) controls.commitIndex(finalIdx)
        else this.syncDom()
      }
      track.addEventListener('pointerup', finishDrag)
      const cancelDrag = (e: PointerEvent): void => {
        if (!controls.dragging || !ownsPointer(e)) return
        controls.cancelDrag()
        if (isCurrent()) this.syncDom()
      }
      track.addEventListener('pointercancel', cancelDrag)
      track.addEventListener('lostpointercapture', cancelDrag)

      track.addEventListener('keydown', (e) => {
        if (e.defaultPrevented || e.isComposing || !isCurrent() || this.modelState?.locked === true || this.modelState?.preview) return
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault()
          e.stopPropagation()
          controls.commitIndex(controls.curIdx + 1)
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault()
          e.stopPropagation()
          controls.commitIndex(controls.curIdx - 1)
        } else if (e.key === 'Home') {
          e.preventDefault()
          e.stopPropagation()
          controls.commitIndex(0)
        } else if (e.key === 'End') {
          e.preventDefault()
          e.stopPropagation()
          controls.commitIndex(controls.info.efforts.length - 1)
        }
      })
    }

    track.addEventListener('contextmenu', (e) => {
      if (!isCurrent()) return
      this.cancelSettingsPress()
      e.preventDefault()
      e.stopPropagation()
      this.settingsOpen = !this.settingsOpen
      this.syncDom()
    })

    inline.appendChild(track)
    row.appendChild(inline)

    // Keep settings controls connected through their own trusted click. Native
    // popovers test event targets after the handler and retain focus by identity.
    const previousRow = sec.querySelector('.ces-ag-effort-row')
    if (previousRow) previousRow.replaceWith(row)
    else sec.prepend(row)
    this.hideNativeEffort(panel)
    this.syncSettingsPopup(doc, sec, sliderSettings, t, settingsFocus)

    this.crystalHandle?.dispose()
    this.crystalHandle = null
    if (restoreTrackFocus) track.focus({ preventScroll: true })
    if (cv === null) return
    // beta.10 orch-crystal-panel.js:97–125. Use the same 14px inset as
    // knobOffsetOf, including fractional positions during drags and reversals.
    let lastX = -9999, lastY = -9999
    this.crystalHandle = mountCrystalPrismBar(cv, {
      reduceMotion: this.config.reduceMotion,
      canPaintOnResize: () => isOpenPanel(sec),
      onKnobPointer: (x, y) => {
        if (!knob) return
        const px = Math.round(x * 10) / 10, py = Math.round(y * 10) / 10
        if (lastX === px && lastY === py) return
        lastX = px
        lastY = py
        knob.style.setProperty('--knob-px', `${px}px`)
        knob.style.setProperty('--knob-py', `${py}px`)
      },
      getState: width => ({
        isDark: this.config.isDark,
        prismStrength: 1,
        ambientIntensity: this.config.ambientIntensity,
        accentTone: this.config.accentTone === 'follow' && this.config.palette === 'warm'
          ? 'warm'
          : this.config.accentTone,
        reduceMotion: this.config.reduceMotion,
        hideLock,
        fillRatio: hideLock ? (KNOB_RADIUS + (width - KNOB_RADIUS * 2) * clamp01(this.motionState.x)) / width : -1,
      }),
    })
    // The renderer changes its drawing surface first; an idle owner must then paint it.
    const redrawContext = (): void => { if (isCurrent()) this.renderCrystal(false, true) }
    cv.addEventListener('webglcontextlost', redrawContext)
    cv.addEventListener('webglcontextrestored', redrawContext)
    this.renderCrystal()
  }

  private startKnobLoop(track: HTMLElement, mode: EffortMotionMode): void {
    if (this.destroyed || isPrismMotionSuspended(this.doc) || this.config.reduceMotion || !track.isConnected) return
    this.knobAnimation = motionParamsForMode(mode)
    this.startFrames()
  }

  private renderCrystal(wake = false, redrawSurface = false): void {
    if (this.destroyed || isPrismMotionSuspended(this.doc) || !this.mountedSection || !isOpenPanel(this.mountedSection)) return
    if (wake && !this.config.reduceMotion) this.crystalHandle?.wake()
    this.crystalHandle?.invalidate()
    // Pointer bursts share the next admitted frame. Surface changes and reduced motion still paint once immediately.
    if (redrawSurface || this.config.reduceMotion || !this.frameSubscription?.active) {
      // Static changes have no later animation frame to paint a deferred value.
      if (redrawSurface || this.config.reduceMotion) this.frameClock.reset()
      const elapsed = this.frameClock.take(this.doc?.defaultView?.performance.now() ?? 0, this.config.targetFps)
      if (elapsed !== null) this.crystalHandle?.step(Math.min(0.05, elapsed))
    }
    this.startFrames()
  }

  private startFrames(): void {
    const view = this.doc?.defaultView
    if (this.frameSubscription?.active || view == null || this.destroyed || this.config.reduceMotion || isPrismMotionSuspended(this.doc)) return
    if (this.knobAnimation === undefined && (this.crystalHandle?.isIdle() ?? true)) return
    this.frameSubscription = subscribePrismFrames(view, {
      clock: this.frameClock,
      targetFps: () => this.config.targetFps,
      onFrame: (elapsed) => {
        if (this.destroyed || isPrismMotionSuspended(this.doc) || !this.mountedSection || !isOpenPanel(this.mountedSection)) {
          this.knobAnimation = undefined
          this.crystalHandle?.setPointerClient(-9999, -9999)
          return false
        }
        const dt = Math.min(0.05, elapsed)
        const params = this.knobAnimation
        if (params !== undefined) {
          motionStep(this.motionState, dt, params)
          if (motionSettled(this.motionState, params)) {
            this.motionState.x = this.motionState.target
            this.motionState.a = this.motionState.v = 0
            this.knobAnimation = undefined
          }
          this.mountedControls?.paintPosition(this.motionState.x)
        }
        this.crystalHandle?.step(dt)
        return this.knobAnimation !== undefined || !(this.crystalHandle?.isIdle() ?? true)
      },
    })
  }
}
