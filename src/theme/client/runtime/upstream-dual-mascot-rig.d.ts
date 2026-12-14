/** Observable actor state from the pinned upstream companion rig. */
import type { BondSnapshot } from './upstream-mascot-bond-core.cjs'
import type { MascotCodexLoader } from './mascot-codex.ts'
import type { MascotHopTransition } from './upstream-mascot-hop-transition.cjs'

export type UpstreamMascotCamp = 'claude' | 'gemini' | 'gpt' | 'deepseek'

export interface UpstreamMascotActorLayoutSnapshot {
  id: string
  pose: string
  pokeCount: number
  stackedOn: string | null
}

/** Observable actor and scheduler state from the pinned upstream companion rig. */
export interface UpstreamMascotLayoutSnapshot {
  camp: UpstreamMascotCamp
  mascot: string
  winter: boolean
  roster: { c: number; k: number; d: number; w: number; minis: boolean }
  miniPileEnabled: boolean
  dozing: boolean
  towers: readonly unknown[]
  actors?: readonly UpstreamMascotActorLayoutSnapshot[]
  perf: {
    timerIntervalMs: number
    timerPaused: boolean
    quietPaused: boolean
    vramReclaimed: boolean
    [key: string]: unknown
  }
}

/** Mounted upstream companion stage controlled by the Harness adapter. */
export interface UpstreamDualMascotStage {
  notify(event: string, payload?: Record<string, unknown>): void
  onUserType(text?: string): void
  feed(id?: string, item?: 'donut' | 'coffee'): boolean
  getBondState(): BondSnapshot | null
  flushBond(): boolean
  getHopBridge(): MascotHopTransition
  setState(next: {
    mascot?: string
    camp?: UpstreamMascotCamp
    streamTier?: 2 | 3
    streaming?: boolean
    hasError?: boolean
    yieldMode?: 'none' | 'peek'
    reducedMotion?: boolean
    winter?: boolean
  }): void
  setHabitatPreview(mode: string): string
  refresh(): void
  getLayoutSnapshot(): UpstreamMascotLayoutSnapshot
  stackOnto(moverId: string, holderId: string): boolean
  pullFromStack(id: string, mode?: string): boolean
  poke(id?: string): void
  park(on?: boolean): void
  resume(): void
  destroy(): void
}

/**
 * Mount the pinned upstream companion stage into a Harness DOM host.
 * @param host - Connected stage host inside the native composer.
 * @param options - Mascot specification, motion policy, interaction capabilities and optional whale painter.
 * @returns The mounted stage, or `null` when the specification has no actors.
 */
export function mountDualMascotStage(
  host: HTMLElement,
  options: {
    mascot: string
    camp?: UpstreamMascotCamp
    streamTier?: 2 | 3
    reducedMotion: boolean
    miniPileEnabled?: boolean
    keyboardAccess?: boolean
    /** Keep visible native-window companions active when another window has focus. */
    pauseOnBlur?: boolean
    storage?: Pick<Storage, 'getItem' | 'setItem'> | null
    winter?: boolean
    hopApi?: MascotHopTransition
    paintWhale?: (canvas: HTMLCanvasElement, frame: { pose: string; tick: number; reducedMotion: boolean; mirror: boolean }) => void
  },
): UpstreamDualMascotStage | null

/** On-demand upstream casting-stage controls, renderer, and lifecycle. */
export interface UpstreamMascotCastingStage {
  el: HTMLDivElement
  canvas: HTMLCanvasElement
  open(): void
  openCodex(): void
  close(): void
  dispose(): void
  sync(): void
  refresh(): void
  isOpen(): boolean
  getActiveRafId(): number
  getFrameCount(): number
  getBackend(): string
  getArtSource(): string
  clickSlot(index: number): void
  renderNow(): void
  setPaused(paused: boolean): void
}

/**
 * Create the GPL upstream settings casting stage with Harness persistence and locale adapters.
 * @param options - Connected settings host, current roster, persistence, locale, and motion callbacks.
 * @returns The stage, initially closed and without allocated canvas backing stores.
 */
export function createMascotCastingStage(options: {
  doc: Document
  sec: HTMLElement
  foldBody: HTMLElement
  getMainBlocks: () => HTMLElement[]
  getLang: () => string
  uiText: (language: string) => Readonly<Record<string, string>>
  getCurMascot: () => string
  setMascotValue: (value: string) => void
  isLightThemeNow: () => boolean
  isReducedMotion: () => boolean
  syncRoot: () => void
  handledGroupClicks?: WeakSet<Event>
  BTN: string
  /** Receives the resident state module so a separately bundled panel sees unsaved deltas. */
  loadCodex?: MascotCodexLoader
  /** Original seasonal Clawd layers for the Canvas settings-stage renderer. */
  isWinter?: () => boolean
}): UpstreamMascotCastingStage

/** Native private dependencies used by the separately requested beta.10 stage module. */
export function getCastingWebGL(): {
  createStage(options: Record<string, unknown>): unknown
} | null
export function getMascotStageDependencies(): {
  art: { drawMainActor: (...args: unknown[]) => number; drawMiniCrab: (...args: unknown[]) => number }
  engine: { createStage(options: Record<string, unknown>): unknown } | null
}
