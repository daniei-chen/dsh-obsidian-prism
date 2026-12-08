export interface HopMotionProfile {
  mode: 'off' | 'subtle' | 'full'
  enabled: boolean
  diveMs: number
  popMs: number
  hopUpMs: number
  landMs: number
  miniStaggerMs: number
  actorStaggerMs: number
}
export interface HopOptions {
  doc?: Document
  win?: Window | null
  stageEl: HTMLElement
  fromAnchor?: HTMLElement | null
  toAnchor?: HTMLElement | null
  fromRect?: DOMRect
  toRect?: DOMRect
  reducedMotion?: boolean
  motionLevel?: string
  onCommitAnchor?(): boolean | void
  onComplete?(result: { completed: boolean; gen: number; phase?: string }): void
}
export interface HopResult {
  animated: boolean
  reason?: string
  phase?: string
  mode?: string
  durationMs?: number
  diveMs?: number
  popMs?: number
  maxDelayMs?: number
  reused?: boolean
  reversed?: boolean
}
export interface MascotHopTransition {
  readonly STYLE_ID: string
  readonly HOP_CSS: string
  isReducedMotionActive(options: Pick<HopOptions, 'doc' | 'win' | 'reducedMotion' | 'motionLevel'>): boolean
  resolveHopMotionProfile(options: Pick<HopOptions, 'doc' | 'win' | 'reducedMotion' | 'motionLevel'>): HopMotionProfile
  isComposerInputTarget(target: Element, targetCard?: Element | null): boolean
  runMascotHopTransition(options: HopOptions): HopResult
  runVerticalRoofTransition(options: HopOptions & { direction?: 'hop-up' | 'gravity-land'; deltaPx?: number }): HopResult
  getTransitionState(): { active: boolean; phase: string; timersCount: number; toAnchor: HTMLElement | null }
  cancelForStage(stage: HTMLElement): boolean
  cancelActiveTransition(): { cancelled: boolean; gen: number }
  dispose(doc?: Document): void
}
/** Every native companion owner receives an isolated transition state machine. */
export default function createMascotHopTransition(): MascotHopTransition
