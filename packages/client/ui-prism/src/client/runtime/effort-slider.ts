/**
 * Reasoning Effort Slider & Per-Model Effort Memory (Feature #18, R2 zero-crab).
 * Binds dynamically to the active model's `reasoning.efforts` via DSH's
 * `dsh:prism:model-state` / `dsh:prism:select-model` bridge, integrates the
 * Cut-Crystal Voronoi track (`crystal-prism-bar.ts`), 22 golden-ratio starfield
 * particles, `detentTargetIndex` hysteresis, `motionStep` braking curve,
 * `effortSliderModule` (`auto`/`on`/`off`) external yield, and `ag.prism.effortMemory.v1`.
 */

import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import type { PrismAutoMode, PrismOnOff } from '../../shared/schema.ts'
import { mountCrystalPrismBar, type CrystalPrismHandle } from './crystal-prism-bar.ts'

/** Canonical 7-tier visual effort vocabulary (`off`..`max`). */
export const AG_EFFORT_ORDER = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
/** Effort tier identifier on the 7-tier scale. */
export type EffortOrderId = typeof AG_EFFORT_ORDER[number]

/** `localStorage` key for effort slider animation & tick preferences. */
export const EFFORT_SLIDER_SETTINGS_KEY = 'ag.codexEffortSlider.settings.v1'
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
  readonly current: { provider: string; model: string; reasoningEffort?: string } | null
  readonly groups: readonly ModelBridgeGroup[]
  readonly effectiveEffort: string | undefined
  readonly locked: boolean
  readonly open: boolean
  readonly pane: 'root' | 'model' | 'effort'
}

/** Configuration passed to {@link EffortSliderController.configure}. */
export interface EffortSliderConfig {
  readonly enabled: boolean
  readonly effortSliderModule: PrismAutoMode
  readonly effortMemory: PrismOnOff
  readonly localeCode: PrismLocaleCode
  readonly isDark: boolean
  readonly accentTone: string
  readonly palette: string
  readonly ambientIntensity: number
  readonly reduceMotion: boolean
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
    const raw = store?.getItem(EFFORT_SLIDER_SETTINGS_KEY)
    if (raw === null || raw === undefined || raw === '') return defaultSettings()
    const parsed = JSON.parse(raw) as { motion?: unknown; ticks?: unknown }
    const motion: EffortMotionMode =
      parsed.motion === 'quick' || parsed.motion === 'full' ? parsed.motion : 'fast'
    const ticks: EffortTicksMode =
      parsed.ticks === 'dim' || parsed.ticks === 'hidden' ? parsed.ticks : 'highlight'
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
  try {
    /* v8 ignore next -- SSR localStorage guard */
    const store = storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage)
    store?.setItem(EFFORT_SLIDER_SETTINGS_KEY, JSON.stringify(next))
  } catch {
    /* v8 ignore next -- storage quota fallback */
  }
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
  const models: Record<string, string> = {}
  try {
    /* v8 ignore next -- SSR localStorage guard */
    const store = storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage)
    const raw = store?.getItem(EFFORT_MEMORY_KEY)
    if (raw === null || raw === undefined || raw === '') return { v: 1, models }
    const parsed = JSON.parse(raw) as { models?: unknown }
    if (typeof parsed.models === 'object' && parsed.models !== null) {
      let count = 0
      for (const [k, v] of Object.entries(parsed.models)) {
        if (count >= MAX_MEMORY_ENTRIES) break
        const key = k.trim()
        const val = typeof v === 'string' ? v.trim().toLowerCase() : ''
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
  const bounded: Record<string, string> = {}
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
  const val = effortId.trim().toLowerCase()
  if (key === '/' || val === '') return
  const mem = loadEffortMemory(storage)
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
  if (key === '/') return undefined
  return loadEffortMemory(storage).models[key]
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
    efforts: readonly ModelBridgeEffort[]
    currentIdx: number
    provider: string
    model: string
  }
  sliderSettings: EffortSliderSettings
  curIdx: number
  dragging: boolean
  commitIndex: (nextIdx: number) => void
  syncInPlace: (
    nextInfo: {
      efforts: readonly ModelBridgeEffort[]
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
 * Cut-Crystal track integration, external slider coexistence (`auto`/`on`/`off`),
 * and per-model effort memory synchronization.
 */
export class EffortSliderController {
  private config: EffortSliderConfig = {
    enabled: true,
    effortSliderModule: 'auto',
    effortMemory: 'on',
    localeCode: 'en',
    isDark: true,
    accentTone: 'follow',
    palette: 'obsidian',
    ambientIntensity: 1,
    reduceMotion: false,
  }
  private modelState: ModelBridgeSnapshot | null = null
  private lastAppliedModelKey = ''
  private mountedSection: HTMLElement | null = null
  private mountedControls: MountedEffortControls | null = null
  private mountedSig = ''
  private crystalHandle: CrystalPrismHandle | null = null
  private crystalRaf = 0
  private knobRaf = 0
  private motionState: EffortMotionState = { x: 0, v: 0, a: 0, target: 0 }
  private settingsOpen = false
  private destroyed = false
  private storage: Pick<Storage, 'getItem' | 'setItem'> | undefined

  private readonly onModelState = (ev: Event): void => {
    /* v8 ignore next -- listener removed synchronously in destroy() */
    if (this.destroyed) return
    const detail = (ev as CustomEvent<ModelBridgeSnapshot | null | undefined>).detail
    if (detail === undefined || detail === null) return
    this.modelState = detail
    this.handleEffortMemoryOnSwitch()
    this.syncDom()
  }

  private readonly onDocPointerDown = (ev: PointerEvent): void => {
    if (!this.settingsOpen || this.mountedSection === null) return
    const popup = this.mountedSection.querySelector('.ces-set')
    if (popup !== null && ev.target instanceof Node && !popup.contains(ev.target)) {
      this.settingsOpen = false
      this.syncDom()
    }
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
    this.storage = storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage)
  }

  /** Attach event listeners and query initial `ModelSelect` state. */
  attach(): void {
    /* v8 ignore next -- SSR or destroyed guard */
    if (this.destroyed || this.doc === undefined) return
    this.doc.addEventListener('dsh:prism:model-state', this.onModelState)
    this.doc.addEventListener('pointerdown', this.onDocPointerDown)
    this.doc.querySelector('[data-model-selector-root]')?.dispatchEvent(
      new CustomEvent('dsh:prism:query-model-state'),
    )
    this.syncDom()
  }

  /**
   * Update active Prism settings and re-evaluate coexistence & DOM rendering.
   * @param next - Updated configuration.
   */
  configure(next: EffortSliderConfig): void {
    this.config = next
    this.syncDom()
  }

  /**
   * Read current controller diagnostics for status & tests.
   * @returns Current coexistence, memory, and mount state.
   */
  getState(): EffortSliderDebugState {
    const ext = this.hasExternalSlider()
    const yielded = this.config.effortSliderModule === 'auto' && ext
    return {
      mode: this.config.effortSliderModule,
      rememberEffort: this.config.effortMemory === 'on',
      mountedPrism: this.mountedSection !== null,
      memoryGuardActive: this.config.enabled && this.config.effortMemory === 'on',
      yieldedToExternal: yielded,
      activeEffortId: this.modelState?.effectiveEffort,
    }
  }

  /** Unmount slider UI, cancel animations, and remove event listeners. */
  destroy(): void {
    this.destroyed = true
    this.doc?.removeEventListener('dsh:prism:model-state', this.onModelState)
    this.doc?.removeEventListener('pointerdown', this.onDocPointerDown)
    this.unmountSection()
  }

  private hasExternalSlider(): boolean {
    /* v8 ignore next -- SSR window/doc guard */
    if (this.doc === undefined || typeof window === 'undefined') return false
    const win = window as unknown as { __agCodexEffortSliderInstance?: { __prismOwned?: boolean } }
    if (win.__agCodexEffortSliderInstance !== undefined && win.__agCodexEffortSliderInstance.__prismOwned !== true) {
      return true
    }
    const styleEl = this.doc.getElementById('ag-codex-effort-slider-styles')
    return styleEl !== null && styleEl.getAttribute('data-ag-prism-slider') !== '1'
  }

  private getActiveModelEfforts(): {
    efforts: readonly ModelBridgeEffort[]
    currentIdx: number
    provider: string
    model: string
  } | null {
    const cur = this.modelState?.current
    if (cur === null || cur === undefined) return null
    const group = this.modelState?.groups.find(g => g.id === cur.provider)
    const model = group?.models.find(m => m.id === cur.model)
    const efforts = model?.reasoning?.efforts ?? []
    if (efforts.length === 0) return null
    const effId = this.modelState?.effectiveEffort
    const idx = Math.max(0, efforts.findIndex(e => e.id === effId))
    return { efforts, currentIdx: idx, provider: cur.provider, model: cur.model }
  }

  private dispatchSelectEffort(provider: string, model: string, effortId: string): void {
    /* v8 ignore next -- SSR document guard */
    if (this.doc === undefined) return
    if (this.config.effortMemory === 'on') {
      rememberModelEffort(provider, model, effortId, this.storage)
    }
    const root = this.doc.querySelector('[data-model-selector-root]')
    root?.dispatchEvent(new CustomEvent('dsh:prism:select-model', {
      bubbles: true,
      detail: { provider, model, reasoningEffort: effortId },
    }))
  }

  private handleEffortMemoryOnSwitch(): void {
    if (!this.config.enabled || this.config.effortMemory !== 'on') return
    const info = this.getActiveModelEfforts()
    if (info === null) {
      this.lastAppliedModelKey = ''
      return
    }
    const modelKey = `${info.provider}/${info.model}`
    const currentEffort = this.modelState?.effectiveEffort
    if (this.lastAppliedModelKey === modelKey) {
      if (currentEffort !== undefined) {
        rememberModelEffort(info.provider, info.model, currentEffort, this.storage)
      }
      return
    }
    this.lastAppliedModelKey = modelKey
    const remembered = getRememberedModelEffort(info.provider, info.model, this.storage)
    if (
      remembered !== undefined
      && remembered !== currentEffort
      && info.efforts.some(e => e.id === remembered)
      && this.modelState?.locked !== true
    ) {
      this.dispatchSelectEffort(info.provider, info.model, remembered)
    } else if (currentEffort !== undefined) {
      rememberModelEffort(info.provider, info.model, currentEffort, this.storage)
    }
  }

  private unmountSection(): void {
    if (this.crystalRaf !== 0 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.crystalRaf)
      this.crystalRaf = 0
    }
    if (this.knobRaf !== 0 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.knobRaf)
      this.knobRaf = 0
    }
    this.crystalHandle?.dispose()
    this.crystalHandle = null
    this.mountedSection?.remove()
    this.mountedSection = null
    this.mountedControls = null
    this.mountedSig = ''
    this.settingsOpen = false
  }

  private renderStars(doc: Document, starsEl: HTMLElement, targetPct: number): void {
    starsEl.replaceChildren()
    for (const p of EFFORT_PARTICLES) {
      if (p.threshold > targetPct + 0.02) continue
      const star = doc.createElement('span')
      star.className = 'ces-star'
      star.style.top = `${p.y}%`
      star.style.setProperty('--ces-star-delay', `${(-p.phase * 3.2).toFixed(2)}s`)
      star.style.opacity = String(p.brightness)
      const dot = doc.createElement('i')
      dot.className = 'ces-star__dot'
      star.appendChild(dot)
      starsEl.appendChild(star)
    }
  }

  private syncSettingsPopup(
    doc: Document,
    sec: HTMLElement,
    sliderSettings: EffortSliderSettings,
    t: (k: Parameters<typeof translatePrism>[1]) => string,
  ): void {
    const existingPopup = sec.querySelector('.ces-set')
    if (!this.settingsOpen) {
      existingPopup?.remove()
      return
    }
    const popup = doc.createElement('div')
    popup.className = 'ces-set'
    popup.setAttribute('data-ces-settings', '1')

    const motionRow = doc.createElement('div')
    motionRow.className = 'ces-set-row'
    for (const [val, labelKey] of [
      ['fast', 'effortMotionFast'],
      ['quick', 'effortMotionQuick'],
      ['full', 'effortMotionFull'],
    ] as const) {
      const btn = doc.createElement('button')
      btn.type = 'button'
      btn.className = sliderSettings.motion === val ? 'ces-set-btn is-active' : 'ces-set-btn'
      btn.textContent = t(labelKey)
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation()
        writeEffortSliderSettings({ motion: val }, this.storage)
        this.syncDom()
      })
      motionRow.appendChild(btn)
    }

    const ticksRow = doc.createElement('div')
    ticksRow.className = 'ces-set-row'
    for (const [val, labelKey] of [
      ['highlight', 'effortTicksBright'],
      ['dim', 'effortTicksDim'],
      ['hidden', 'effortTicksHidden'],
    ] as const) {
      const btn = doc.createElement('button')
      btn.type = 'button'
      btn.className = sliderSettings.ticks === val ? 'ces-set-btn is-active' : 'ces-set-btn'
      btn.textContent = t(labelKey)
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation()
        writeEffortSliderSettings({ ticks: val }, this.storage)
        this.syncDom()
      })
      ticksRow.appendChild(btn)
    }

    const resetBtn = doc.createElement('button')
    resetBtn.type = 'button'
    resetBtn.className = 'ces-set-btn'
    resetBtn.textContent = t('effortResetBtn')
    resetBtn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      resetEffortSliderSettings(this.storage)
      this.syncDom()
    })

    popup.append(motionRow, ticksRow, resetBtn)
    if (existingPopup !== null) {
      existingPopup.replaceWith(popup)
    } else {
      sec.appendChild(popup)
    }
  }

  private syncDom(): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined || this.destroyed) return
    const yielded = this.config.effortSliderModule === 'auto' && this.hasExternalSlider()
    if (!this.config.enabled || this.config.effortSliderModule === 'off' || yielded) {
      this.unmountSection()
      return
    }

    const panel = this.doc.querySelector<HTMLElement>('[data-model-selector-panel]')
    if (panel === null || this.modelState === null || !this.modelState.open) {
      this.unmountSection()
      return
    }

    if (this.modelState.pane === 'model') {
      this.unmountSection()
      return
    }

    const info = this.getActiveModelEfforts()
    if (info === null) {
      this.unmountSection()
      return
    }

    const sliderSettings = readEffortSliderSettings(this.storage)
    const count = info.efforts.length
    const activeEffort = info.efforts[info.currentIdx]
    const targetPct = pctFromIndex(info.currentIdx, count)
    const t = (k: Parameters<typeof translatePrism>[1]): string => translatePrism(this.config.localeCode, k)
    const hideLock = count > 1
    const structSig = `${info.provider}/${info.model}:${info.efforts.map(e => e.id).join(',')}|${sliderSettings.motion}|${sliderSettings.ticks}|${this.config.reduceMotion ? 1 : 0}|${this.config.localeCode}`

    if (
      this.mountedSection !== null
      && this.mountedSection.parentElement === panel
      && this.mountedControls !== null
      && this.mountedSig === structSig
    ) {
      this.motionState.target = targetPct
      if (sliderSettings.motion === 'quick' || this.config.reduceMotion) {
        this.motionState.x = targetPct
        this.motionState.v = 0
        this.motionState.a = 0
      }
      this.mountedControls.syncInPlace(info, targetPct, sliderSettings)
      this.syncSettingsPopup(this.doc, this.mountedSection, sliderSettings, t)
      return
    }

    if (this.knobRaf !== 0 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.knobRaf)
      this.knobRaf = 0
    }
    this.motionState.target = targetPct
    this.motionState.x = targetPct
    this.motionState.v = 0
    this.motionState.a = 0

    if (this.mountedSection === null || this.mountedSection.parentElement !== panel) {
      this.unmountSection()
      const section = this.doc.createElement('div')
      section.className = 'ces-ag-section'
      section.setAttribute('data-ag-owned', '1')
      section.setAttribute('data-effort-slot', 'true')
      panel.appendChild(section)
      this.mountedSection = section
    }

    const sec = this.mountedSection
    this.mountedSig = structSig

    const row = this.doc.createElement('div')
    row.className = 'ces-ag-effort-row'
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
    track.setAttribute('role', 'slider')
    track.setAttribute('tabindex', '0')
    track.setAttribute('aria-label', t('effortSliderTitle'))
    track.setAttribute('aria-valuemin', '0')
    track.setAttribute('aria-valuemax', String(Math.max(0, count - 1)))
    track.setAttribute('aria-valuenow', String(info.currentIdx))
    /* v8 ignore next -- activeEffort name fallback */
    track.setAttribute('aria-valuetext', activeEffort?.name ?? '')
    track.style.setProperty('--ces-fill', knobOffsetOf(this.motionState.x))

    const cv = this.doc.createElement('canvas')
    cv.className = 'ag-cs-orch-canvas'
    cv.setAttribute('data-orch-crystal-canvas', 'true')
    cv.setAttribute('aria-hidden', 'true')
    track.appendChild(cv)

    const doc = this.doc
    let starsEl: HTMLElement | null = null
    if (sliderSettings.motion === 'full' && !this.config.reduceMotion && hideLock) {
      starsEl = doc.createElement('div')
      starsEl.className = 'ces-stars'
      starsEl.setAttribute('aria-hidden', 'true')
      this.renderStars(doc, starsEl, targetPct)
      track.appendChild(starsEl)
    }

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
      commitIndex: (nextIdx: number): void => {
        const curInfo = controls.info
        const curCount = curInfo.efforts.length
        const clamped = Math.max(0, Math.min(curCount - 1, nextIdx))
        const chosen = curInfo.efforts[clamped]
        /* v8 ignore next -- clamped index guarantees chosen exists */
        if (chosen === undefined) return
        controls.curIdx = clamped
        const nextPct = pctFromIndex(clamped, curCount)
        this.motionState.target = nextPct
        valueEl.textContent = chosen.name
        track.setAttribute('aria-valuenow', String(clamped))
        track.setAttribute('aria-valuetext', chosen.name)
        for (let i = 0; i < tickEls.length; i += 1) {
          const tick = tickEls[i]
          /* v8 ignore next -- i < tickEls.length */
          if (tick === undefined) continue
          tick.className = i <= clamped && controls.sliderSettings.ticks === 'highlight' ? 'ces-tick is-on' : 'ces-tick'
        }
        if (starsEl !== null) {
          this.renderStars(doc, starsEl, nextPct)
        }
        if (controls.sliderSettings.motion === 'quick' || this.config.reduceMotion) {
          this.motionState.x = nextPct
          this.motionState.v = 0
          const off = knobOffsetOf(nextPct)
          track.style.setProperty('--ces-fill', off)
          /* v8 ignore next -- knob non-null when hideLock creates slider */
          if (knob !== null) knob.style.left = off
        } else {
          this.startKnobLoop(track, knob, controls.sliderSettings.motion)
        }
        this.crystalHandle?.invalidate()
        this.crystalHandle?.wake()
        this.startCrystalLoop()
        if (chosen.id !== this.modelState?.effectiveEffort) {
          this.dispatchSelectEffort(curInfo.provider, curInfo.model, chosen.id)
        }
      },
      syncInPlace: (nextInfo, nextTargetPct, nextSliderSettings): void => {
        controls.info = nextInfo
        controls.sliderSettings = nextSliderSettings
        if (!controls.dragging) {
          controls.curIdx = nextInfo.currentIdx
        }
        const nextEffort = nextInfo.efforts[nextInfo.currentIdx]
        /* v8 ignore next -- nextEffort name fallback */
        const nextLabel = nextEffort?.name ?? ''
        valueEl.textContent = nextLabel
        track.setAttribute('aria-valuenow', String(nextInfo.currentIdx))
        track.setAttribute('aria-valuetext', nextLabel)
        for (let i = 0; i < tickEls.length; i += 1) {
          const tick = tickEls[i]
          /* v8 ignore next -- i < tickEls.length */
          if (tick === undefined) continue
          tick.className = i <= nextInfo.currentIdx && nextSliderSettings.ticks === 'highlight' ? 'ces-tick is-on' : 'ces-tick'
        }
        if (starsEl !== null) {
          this.renderStars(doc, starsEl, nextTargetPct)
        }
        const off = knobOffsetOf(this.motionState.x)
        track.style.setProperty('--ces-fill', off)
        /* v8 ignore next -- knob non-null when hideLock creates slider */
        if (knob !== null) knob.style.left = off
        if (
          nextSliderSettings.motion !== 'quick'
          && !this.config.reduceMotion
          && this.knobRaf === 0
          && !motionSettled(this.motionState, motionParamsForMode(nextSliderSettings.motion))
        ) {
          this.startKnobLoop(track, knob, nextSliderSettings.motion)
        }
        this.crystalHandle?.invalidate()
        this.crystalHandle?.step(0.016)
        this.startCrystalLoop()
      },
    }
    this.mountedControls = controls

    if (hideLock) {
      let lastPtrPct = targetPct
      let lastMoveAt = performance.now()
      let lastSpeed = 0

      const pctFromClientX = (clientX: number): number => {
        const rect = track.getBoundingClientRect()
        const usable = Math.max(1, rect.width - KNOB_RADIUS * 2)
        return clamp01((clientX - (rect.left + KNOB_RADIUS)) / usable)
      }

      track.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || this.modelState?.locked === true) return
        e.preventDefault()
        e.stopPropagation()
        controls.dragging = true
        lastPtrPct = pctFromClientX(e.clientX)
        lastMoveAt = performance.now()
        lastSpeed = 0
        this.crystalHandle?.setPointerClient(e.clientX, e.clientY)
        this.crystalHandle?.wake()
        const snapped = detentTargetIndex(controls.curIdx, lastPtrPct, controls.info.efforts.length)
        if (snapped !== controls.curIdx) {
          controls.commitIndex(snapped)
        }
      })

      track.addEventListener('pointermove', (e) => {
        this.crystalHandle?.setPointerClient(e.clientX, e.clientY)
        if (!controls.dragging) return
        const now = performance.now()
        const nextPct = pctFromClientX(e.clientX)
        const dt = Math.max(0.001, (now - lastMoveAt) / 1000)
        lastSpeed = (nextPct - lastPtrPct) / dt
        lastPtrPct = nextPct
        lastMoveAt = now
        const snapped = detentTargetIndex(controls.curIdx, nextPct, controls.info.efforts.length)
        if (snapped !== controls.curIdx) {
          controls.commitIndex(snapped)
        }
      })

      const finishDrag = (): void => {
        if (!controls.dragging) return
        controls.dragging = false
        const idleSec = (performance.now() - lastMoveAt) / 1000
        const finalIdx = releaseIndexFor(lastPtrPct, lastSpeed, idleSec, controls.info.efforts.length)
        controls.commitIndex(finalIdx)
      }
      track.addEventListener('pointerup', finishDrag)
      track.addEventListener('pointercancel', finishDrag)

      track.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault()
          controls.commitIndex(controls.curIdx + 1)
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault()
          controls.commitIndex(controls.curIdx - 1)
        } else if (e.key === 'Home') {
          e.preventDefault()
          controls.commitIndex(0)
        } else if (e.key === 'End') {
          e.preventDefault()
          controls.commitIndex(controls.info.efforts.length - 1)
        }
      })
    }

    track.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      e.stopPropagation()
      this.settingsOpen = !this.settingsOpen
      this.syncDom()
    })

    inline.appendChild(track)
    row.appendChild(inline)

    sec.replaceChildren(row)
    this.syncSettingsPopup(doc, sec, sliderSettings, t)

    this.crystalHandle?.dispose()
    this.crystalHandle = mountCrystalPrismBar(cv, {
      reduceMotion: this.config.reduceMotion,
      getState: () => ({
        isDark: this.config.isDark,
        prismStrength: 1,
        ambientIntensity: this.config.ambientIntensity,
        accentTone: this.config.accentTone === 'follow' && this.config.palette === 'warm'
          ? 'warm'
          : this.config.accentTone,
        reduceMotion: this.config.reduceMotion,
        hideLock,
        fillRatio: hideLock ? this.motionState.x : -1,
      }),
    })
    this.crystalHandle?.step(0.016)
    this.startCrystalLoop()
  }

  private startKnobLoop(track: HTMLElement, knob: HTMLElement | null, mode: EffortMotionMode): void {
    /* v8 ignore next 4 -- RAF cancel guard */
    if (this.knobRaf !== 0 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.knobRaf)
      this.knobRaf = 0
    }
    const params = motionParamsForMode(mode)
    let lastMs = performance.now()
    const tick = (now: number): void => {
      this.knobRaf = 0
      if (this.destroyed || !track.isConnected) return
      const dt = Math.max(0.002, Math.min(0.05, (now - lastMs) / 1000))
      lastMs = now
      motionStep(this.motionState, dt, params)
      const off = knobOffsetOf(this.motionState.x)
      track.style.setProperty('--ces-fill', off)
      /* v8 ignore next -- knob non-null when hideLock creates slider */
      if (knob !== null) knob.style.left = off
      /* v8 ignore next -- SSR RAF guard */
      if (!motionSettled(this.motionState, params) && typeof requestAnimationFrame === 'function') {
        this.knobRaf = requestAnimationFrame(tick)
      }
    }
    /* v8 ignore next -- SSR RAF guard */
    if (typeof requestAnimationFrame === 'function') {
      this.knobRaf = requestAnimationFrame(tick)
    }
  }

  private startCrystalLoop(): void {
    if (this.crystalRaf !== 0 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.crystalRaf)
      this.crystalRaf = 0
    }
    if (this.crystalHandle === null || this.crystalHandle.isIdle() || this.config.reduceMotion) return
    let lastMs = performance.now()
    const tick = (now: number): void => {
      this.crystalRaf = 0
      if (this.destroyed || this.crystalHandle === null || this.doc?.hidden === true) return
      const dt = Math.max(0.002, Math.min(0.05, (now - lastMs) / 1000))
      lastMs = now
      this.crystalHandle.step(dt)
      /* v8 ignore next -- SSR RAF guard */
      if (!this.crystalHandle.isIdle() && typeof requestAnimationFrame === 'function') {
        this.crystalRaf = requestAnimationFrame(tick)
      }
    }
    /* v8 ignore next -- SSR RAF guard */
    if (typeof requestAnimationFrame === 'function') {
      this.crystalRaf = requestAnimationFrame(tick)
    }
  }
}
