/** Prism settings and native session state for the pinned upstream pet stage. */

import type { ConversationSnapshot, ISessions, SessionFace, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { PrismHabitatMode, PrismMascotMode, PrismMotionLevel } from '../../shared/schema.ts'
import { DeepyWhaleArtwork } from './deepy-whale-art.ts'
import { mountDualMascotStage, type UpstreamDualMascotStage } from './upstream-dual-mascot-rig.js'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'

/** Composer artwork width in logical CSS pixels. */
export const DEEPY_CANVAS_W = 80
/** Composer artwork height in logical CSS pixels. */
export const DEEPY_CANVAS_H = 56
/** Stationary hold duration used by the upstream pet interaction. */
export const DEEPY_PET_HOLD_MS = 360
/** Inactivity duration before the upstream stage enters its resting state. */
export const DEEPY_DOZE_AFTER_MS = 45_000

/** Deepy behavioral pose identifier. */
export type DeepyPose =
  | 'stand'
  | 'squash'
  | 'loaf'
  | 'stretch'
  | 'flat'
  | 'turnL'
  | 'turnR'
  | 'leanL'
  | 'leanR'
  | 'peek'
  | 'happy'
  | 'pet'
  | 'whaleSpout'
  | 'streaming'
  | 'thinking'
  | 'error'
  | 'dangle'
  | 'sleep'

/** Configuration snapshot passed to {@link DeepyMascotController}. */
export interface DeepyMascotConfig {
  enabled: boolean
  mascot: PrismMascotMode
  habitat: PrismHabitatMode
  motionLevel: PrismMotionLevel
  osReducedMotion: boolean
}

function nativeSignals(snapshot: ConversationSnapshot) {
  const lastBlock = snapshot.partial?.blocks.at(-1)
  return {
    running: snapshot.running,
    thinking: snapshot.running && (
      lastBlock?.kind === 'reasoning'
      || lastBlock?.kind === 'tool-call'
      || (snapshot.runningCalls.length > 0 && lastBlock?.kind !== 'text')
    ),
    waiting: snapshot.pending.length > 0,
    error: snapshot.promptError !== null || snapshot.openError !== null || snapshot.lastAgentError !== null,
  }
}

function upstreamMascotSpec(mode: PrismMascotMode): string | null {
  switch (mode) {
    case 'clawd': return 'r:c1'
    case 'cat': return 'r:k1'
    case 'dragon': return 'r:d1'
    case 'crew': return 'r:c1,k1,w1+m'
    case 'whale': return 'r:w1'
    case 'off': return null
  }
}

function deepyPoseForUpstream(pose: string): DeepyPose {
  switch (pose) {
    case 'whaleSpout': return 'whaleSpout'
    case 'pet': return 'pet'
    case 'sleep':
    case 'loaf': return 'sleep'
    case 'squash': return 'squash'
    case 'flat': return 'flat'
    case 'stretch': return 'stretch'
    case 'peek': return 'peek'
    case 'lean':
    case 'turnR': return 'leanR'
    case 'turnL': return 'turnL'
    case 'dangle': return 'dangle'
    case 'happy':
    case 'wow':
    case 'salute': return 'happy'
    case 'idle':
    case 'walk':
    default: return 'stand'
  }
}

/** Mounts the pinned upstream companions above the native composer card. */
export class DeepyMascotController {
  private config: DeepyMascotConfig = {
    enabled: true,
    mascot: 'whale',
    habitat: 'auto',
    motionLevel: 'ultra',
    osReducedMotion: false,
  }

  private stageEl: HTMLDivElement | null = null
  private mountedCard: HTMLElement | null = null
  private artwork: DeepyWhaleArtwork | null = null
  private upstreamRig: UpstreamDualMascotStage | null = null
  private mountedMascot: PrismMascotMode | null = null
  private mountedHabitat: PrismHabitatMode | null = null
  private domSubscription: PrismDomSubscription | null = null
  private sessionUnsub: (() => void) | null = null
  private activeSession: SessionFace | undefined
  private activeSessionUnsub: (() => void) | null = null
  private attached = false
  private destroyed = false
  private sleeping = false
  private sessionRunning = false
  private sessionThinking = false
  private sessionError = false
  private peekActive = false

  private readonly onVisibilityOrAttr = (): void => {
    if (!this.destroyed) this.syncStageState()
  }

  /**
   * @param doc - Target Document instance.
   * @param getSessions - Optional getter for DSH `ctx.sessions`.
   * @param observeDom - Shared owner subscription; standalone instances observe locally.
   */
  constructor(
    private readonly doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
    private readonly getSessions?: () => ISessions | undefined,
    private readonly observeDom?: PrismDomSubscribe,
  ) {}

  /** Attach DOM observers and current-selection tracking once; bind the visible active SessionFace. */
  attach(): void {
    if (this.destroyed || this.doc === undefined || this.attached) return
    this.attached = true
    this.doc.addEventListener('visibilitychange', this.onVisibilityOrAttr)
    this.doc.defaultView?.addEventListener('resize', this.onVisibilityOrAttr)

    const sessions = this.getSessions?.()
    if (sessions !== undefined && typeof sessions.currentProvideInfo.subscribe === 'function') {
      this.sessionUnsub = sessions.currentProvideInfo.subscribe(() => { this.syncStageState() })
    }

    if (this.observeDom !== undefined || typeof MutationObserver !== 'undefined') {
      const subscribe = this.observeDom ?? createPrismDomObserver(this.doc).subscribe
      this.domSubscription = subscribe([
        { target: this.doc.body, options: {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['data-composer-stop', 'data-state', 'aria-expanded', 'data-ag-cs-win-blur', 'data-phase'],
        } },
        { target: this.doc.documentElement, options: {
          attributes: true,
          attributeFilter: ['data-ag-cs-win-blur', 'data-ag-cs-motion', 'data-ag-cs-style'],
        } },
      ], () => { if (!this.destroyed) this.syncStageState() })
    }

    this.syncStageState()
  }

  /**
   * Update configuration from Prism settings and re-sync the stage.
   * @param next - Current Prism companion and motion settings.
   */
  configure(next: DeepyMascotConfig): void {
    this.config = next
    this.syncStageState()
  }

  /**
   * Trigger the upstream whale's native poke reaction when the whale is selected.
   * @param _kind - Compatibility reaction name retained for the public controller.
   * @param _durationMs - Compatibility duration retained for the public controller.
   */
  triggerReaction(_kind: 'whaleSpout' | 'pet' = 'whaleSpout', _durationMs = 1600): void {
    if (!this.destroyed && !this.sleeping && this.config.mascot === 'whale') this.upstreamRig?.poke('whale')
  }

  /**
   * Read the native session pose or the current upstream pose for the selected whale.
   * @returns Current Deepy-compatible pose.
   */
  getPose(): DeepyPose {
    if (this.sessionError) return 'error'
    if (this.peekActive) return 'peek'
    if (this.sessionThinking) return 'thinking'
    if (this.sessionRunning) return 'streaming'
    const whale = this.upstreamRig?.getLayoutSnapshot().actors?.find(actor => actor.id === 'whale')
    return whale === undefined ? (this.sleeping ? 'sleep' : 'stand') : deepyPoseForUpstream(whale.pose)
  }

  /**
   * Read whether the mounted stage is parked while the page is hidden or blurred.
   * @returns `true` while the stage is parked.
   */
  isSleeping(): boolean {
    return this.sleeping
  }

  /** Synchronize the upstream stage with the active composer, session, and window state. */
  syncStageState(): void {
    if (this.destroyed || this.doc === undefined) return
    const active = this.config.enabled && this.config.mascot !== 'off'
    const card = active ? this.doc.querySelector<HTMLElement>('[data-composer-card]') : null

    if (!active || card === null) {
      this.unmountStage()
      return
    }

    const stage = this.ensureMounted(card)
    this.syncActiveSession()
    this.syncClearance(card)
    this.readRuntimeSignals(card)
    this.syncMascotRenderer()

    if (this.peekActive) stage.setAttribute('data-ag-mascot-peek', '1')
    else stage.removeAttribute('data-ag-mascot-peek')

    if (this.shouldSleep()) this.enterSleep()
    else this.wakeUp()
  }

  /** Tear down observers, the upstream animation rig, and the embedded whale image. */
  destroy(): void {
    this.destroyed = true
    this.domSubscription?.unsubscribe()
    this.domSubscription = null
    this.sessionUnsub?.()
    this.sessionUnsub = null
    this.doc?.removeEventListener('visibilitychange', this.onVisibilityOrAttr)
    this.doc?.defaultView?.removeEventListener('resize', this.onVisibilityOrAttr)
    this.unmountStage()
  }

  private isMotionEnabled(): boolean {
    return this.config.motionLevel !== 'off' && !this.config.osReducedMotion
  }

  private shouldSleep(): boolean {
    if (this.doc === undefined) return true
    if (this.doc.hidden) return true
    return this.doc.documentElement.getAttribute('data-ag-cs-win-blur') === '1'
  }

  private ensureMounted(card: HTMLElement): HTMLDivElement {
    if (this.doc === undefined) return card as HTMLDivElement
    if (this.mountedCard === card && this.stageEl !== null && this.stageEl.isConnected) return this.stageEl

    this.unmountStage()
    this.mountedCard = card
    card.setAttribute('data-ag-cs-mascot-anchor', 'composer')
    this.doc.documentElement.setAttribute('data-ag-cs-has-mascot', '1')

    const stage = this.doc.createElement('div')
    stage.className = 'ag-cs-mascot-stage'
    stage.setAttribute('data-mascot-stage', 'true')
    card.appendChild(stage)
    this.stageEl = stage
    return stage
  }

  private syncMascotRenderer(): void {
    const stage = this.stageEl
    if (stage === null || this.doc === undefined) return
    if (this.mountedMascot !== this.config.mascot) {
      this.destroyMascotRenderer()
      this.mountedMascot = this.config.mascot
      stage.setAttribute('data-ag-cs-mascot-species', this.config.mascot)
      const spec = upstreamMascotSpec(this.config.mascot)
      if (spec !== null) this.mountUpstreamRenderer(stage, spec)
    }
    if (this.upstreamRig !== null) {
      if (this.mountedHabitat !== this.config.habitat) {
        this.upstreamRig.setHabitatPreview(this.config.habitat)
        this.mountedHabitat = this.config.habitat
      }
      this.upstreamRig.setState({
        streaming: this.sessionRunning,
        hasError: this.sessionError,
        yieldMode: this.peekActive ? 'peek' : 'none',
        reducedMotion: !this.isMotionEnabled(),
      })
    }
  }

  private mountUpstreamRenderer(stage: HTMLDivElement, spec: string): void {
    if (this.doc === undefined) return
    stage.setAttribute('data-prism-upstream-mascot', '')
    if (this.config.mascot === 'whale') {
      this.artwork = new DeepyWhaleArtwork(this.doc, () => this.upstreamRig?.refresh())
    }
    const paintWhale = this.config.mascot === 'whale' ? (canvas: HTMLCanvasElement, frame: { pose: string; tick: number; reducedMotion: boolean; mirror: boolean }) => {
      const context = canvas.getContext('2d')
      if (context === null) return
      const density = canvas.width / 96
      context.setTransform(density, 0, 0, density, 0, 0)
      context.save()
      if (frame.mirror) {
        context.translate(96, 0)
        context.scale(-1, 1)
      }
      this.artwork?.paint(context, {
        width: 96,
        height: 84,
        pose: deepyPoseForUpstream(frame.pose),
        phase: frame.tick,
        animated: !frame.reducedMotion,
      })
      context.restore()
    } : undefined
    this.upstreamRig = mountDualMascotStage(stage, {
      mascot: spec,
      reducedMotion: !this.isMotionEnabled(),
      miniPileEnabled: this.config.mascot === 'crew',
      keyboardAccess: true,
      ...(paintWhale === undefined ? {} : { paintWhale }),
    })
    if (this.upstreamRig !== null) {
      const whale = stage.querySelector<HTMLElement>('[data-mascot-id="whale"]')
      if (whale !== null) whale.setAttribute('aria-label', 'Deepy')
      whale?.querySelector('canvas')?.setAttribute('aria-hidden', 'true')
      this.upstreamRig.setHabitatPreview(this.config.habitat)
      this.mountedHabitat = this.config.habitat
    }
  }

  private destroyMascotRenderer(): void {
    this.upstreamRig?.destroy()
    this.upstreamRig = null
    this.artwork?.dispose()
    this.artwork = null
    this.stageEl?.replaceChildren()
    this.mountedHabitat = null
    this.mountedMascot = null
  }

  private unmountStage(): void {
    this.releaseActiveSession()
    this.destroyMascotRenderer()
    this.stageEl?.remove()
    this.stageEl = null
    this.mountedCard?.removeAttribute('data-ag-cs-mascot-anchor')
    this.mountedCard = null
    this.sleeping = false
    if (this.doc !== undefined) {
      this.doc.documentElement.removeAttribute('data-ag-cs-has-mascot')
      for (const element of this.doc.querySelectorAll('[data-ag-cs-mascot-clearance]')) {
        element.removeAttribute('data-ag-cs-mascot-clearance')
      }
    }
  }

  private syncClearance(card: HTMLElement): void {
    if (this.doc === undefined) return
    for (const element of this.doc.querySelectorAll('[data-ag-cs-mascot-clearance]')) {
      element.removeAttribute('data-ag-cs-mascot-clearance')
    }
    const stack = card.closest<HTMLElement>('[data-composer-stack]')
    const root = card.closest<HTMLElement>('[data-composer-root]')
    if (stack === null || root === null) return

    const dock = stack.querySelector<HTMLElement>('[data-queue-dock]')
    if (dock !== null && dock.childElementCount > 0) dock.setAttribute('data-ag-cs-mascot-clearance', '1')
    const seat = stack.closest<HTMLElement>('[data-composer-seat]')
    const approval = seat?.querySelector<HTMLElement>('[data-approval-panel], [data-approval-key], [data-question-key], [data-plan-review-key]')
    approval?.setAttribute('data-ag-cs-mascot-clearance', '1')
  }

  private syncActiveSession(): void {
    const sessions = this.getSessions?.()
    const sessionId = sessions?.currentProvideInfo.getSnapshot().sessionId as SessionId | undefined
    const scope = sessionId !== undefined ? sessions?.scope(sessionId) : undefined
    const next = scope !== undefined ? sessions?.sessionOf(scope) : undefined
    if (next === this.activeSession) return
    this.releaseActiveSession()
    this.activeSession = next
    if (next !== undefined) {
      this.activeSessionUnsub = next.subscribe(() => {
        if (!this.destroyed && this.activeSession === next) this.syncStageState()
      })
    }
  }

  private releaseActiveSession(): void {
    this.activeSessionUnsub?.()
    this.activeSessionUnsub = null
    this.activeSession = undefined
  }

  private readRuntimeSignals(card: HTMLElement): void {
    if (this.doc === undefined) return
    const snapshot = this.activeSession?.getSnapshot()
    const signals = snapshot !== undefined
      ? nativeSignals(snapshot)
      : {
        running: this.doc.querySelector('[data-composer-submit][data-composer-stop]') !== null,
        thinking: this.doc.querySelector('[data-variant="think"][data-state="running"]') !== null,
        waiting: this.doc.querySelector('[role="menu"], [role="listbox"], [data-composer-seat] [data-approval-panel]') !== null,
        error: this.doc.querySelector('[data-state="error"]') !== null,
      }
    this.sessionRunning = signals.running
    this.sessionThinking = signals.thinking
    this.sessionError = signals.error
    this.peekActive = signals.waiting || card.querySelector('[aria-expanded="true"]') !== null
  }

  private enterSleep(): void {
    if (this.sleeping) return
    this.sleeping = true
    this.upstreamRig?.park(true)
  }

  private wakeUp(): void {
    if (!this.sleeping) return
    this.sleeping = false
    this.upstreamRig?.park(false)
  }
}
