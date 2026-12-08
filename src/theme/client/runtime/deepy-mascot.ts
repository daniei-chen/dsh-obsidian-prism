/** Prism settings and native session state for the pinned upstream pet stage. */

import type { ConversationSnapshot, ISessions, SessionFace, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import { encodePrismMascotRoster, parsePrismMascotRoster, type PrismHabitatMode, type PrismMascotMode, type PrismMotionLevel } from '../../shared/schema.ts'
import { mountDualMascotStage, type UpstreamDualMascotStage } from './upstream-dual-mascot-rig.js'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import { isTranscriptBodyChurn } from './mutation-scope.ts'
import type { BondSnapshot } from './upstream-mascot-bond-core.cjs'
import { isOfficialSnowSeason } from './antigravity-seasonal.js'
import createMascotHopTransition from './upstream-mascot-hop-transition.cjs'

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
  /** Reuse the existing native seasonalTouches setting and official date window. */
  seasonalTouches?: boolean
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
  const roster = parsePrismMascotRoster(mode)
  const spec = roster === null ? 'off' : encodePrismMascotRoster(roster)
  return spec === 'off' ? null : spec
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
  private upstreamRig: UpstreamDualMascotStage | null = null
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
  private sessionWaiting = false
  private menuWaiting = false
  private peekActive = false
  private renderedRigState = ''
  private readonly hop = createMascotHopTransition()
  private winterCalendar: ReturnType<typeof setTimeout> | undefined

  private readonly onVisibilityOrAttr = (): void => {
    if (!this.destroyed) this.syncStageState()
  }

  private readonly onComposerInput = (event: Event): void => {
    const ElementCtor = this.doc?.defaultView?.Element
    const target = event.target
    if (!ElementCtor || !(target instanceof ElementCtor) || target.closest('[data-composer-card]') !== this.mountedCard
      || this.sleeping || !this.config.enabled || !target.matches('textarea, [data-composer-input][contenteditable="true"]')) return
    const input = event as InputEvent
    if (input.isComposing || (typeof input.inputType === 'string' && input.inputType.startsWith('delete'))) return
    const text = target instanceof this.doc!.defaultView!.HTMLTextAreaElement ? (target as HTMLTextAreaElement).value : target.textContent ?? ''
    this.onUserType(text)
  }

  /**
   * @param doc - Target Document instance.
   * @param getSessions - Optional getter for DSH `ctx.sessions`.
   * @param observeDom - Shared owner subscription; standalone instances observe locally.
   * @param getActiveSessionId - Native route selection when the host can keep two composers mounted.
   */
  constructor(
    private readonly doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
    private readonly getSessions?: () => ISessions | undefined,
    private readonly observeDom?: PrismDomSubscribe,
    private readonly getActiveSessionId?: () => string | undefined,
  ) {}

  /** Attach DOM observers and current-selection tracking once; bind the visible active SessionFace. */
  attach(): void {
    if (this.destroyed || this.doc === undefined || this.attached) return
    this.attached = true
    this.doc.addEventListener('visibilitychange', this.onVisibilityOrAttr)
    this.doc.addEventListener('input', this.onComposerInput, true)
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
          attributeFilter: ['data-composer-stop', 'data-state', 'aria-expanded', 'data-ag-cs-win-blur', 'data-phase', 'data-content-phase', 'data-conversation-session', 'hidden', 'aria-hidden'],
        } },
        { target: this.doc.documentElement, options: {
          attributes: true,
          attributeFilter: ['data-ag-cs-win-blur', 'data-ag-cs-motion', 'data-ag-cs-style'],
        } },
      ], (records) => {
        if (!this.destroyed && !records.every(isTranscriptBodyChurn)) this.syncStageState()
      })
    }

    this.syncStageState()
  }

  /**
   * Update configuration from Prism settings and re-sync the stage.
   * @param next - Current Prism companion and motion settings.
   */
  configure(next: DeepyMascotConfig): void {
    this.config = next
    if (!next.seasonalTouches) {
      clearTimeout(this.winterCalendar)
      this.winterCalendar = undefined
    }
    this.syncStageState()
  }

  /**
   * Trigger the upstream whale's native poke reaction when the current roster contains it.
   * @param _kind - Compatibility reaction name retained for the public controller.
   * @param _durationMs - Compatibility duration retained for the public controller.
   */
  triggerReaction(_kind: 'whaleSpout' | 'pet' = 'whaleSpout', _durationMs = 1600): void {
    if (!this.destroyed && !this.sleeping && parsePrismMascotRoster(this.config.mascot)?.w) this.upstreamRig?.poke('whale')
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
   * Read whether the mounted stage is parked while the page is hidden.
   * @returns `true` while the stage is parked.
   */
  isSleeping(): boolean {
    return this.sleeping
  }

  /** Synchronize the upstream stage with the active composer, session, and window state. */
  syncStageState(): void {
    if (this.destroyed || this.doc === undefined) return
    if (this.doc.hidden || !this.isMotionEnabled()) this.cancelHop()
    const active = this.config.enabled && upstreamMascotSpec(this.config.mascot) !== null
    const route = this.getActiveSessionId?.()
    const cards = active ? [...this.doc.querySelectorAll<HTMLElement>('[data-composer-card]')]
      .filter(card => !card.closest('[hidden], [aria-hidden="true"]')) : []
    const card = (route === undefined ? undefined : cards.find(candidate =>
      candidate.closest('[data-conversation-content]')?.getAttribute('data-conversation-session') === route)) ?? cards[0] ?? null

    if (!active) {
      this.unmountStage()
      return
    }
    // A session route can briefly have no editor. Keep the same rig (and its
    // towers, positions and interactions) parked until its new card mounts.
    if (card === null) {
      if (this.stageEl) this.hop.cancelForStage(this.stageEl)
      this.stageEl?.remove()
      this.mountedCard?.removeAttribute('data-ag-cs-mascot-anchor')
      this.mountedCard = null
      this.releaseActiveSession()
      this.enterSleep()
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

  /** Tear down observers, session subscriptions, and the upstream animation rig. */
  destroy(): void {
    this.destroyed = true
    this.domSubscription?.unsubscribe()
    this.domSubscription = null
    this.sessionUnsub?.()
    this.sessionUnsub = null
    this.doc?.removeEventListener('visibilitychange', this.onVisibilityOrAttr)
    this.doc?.removeEventListener('input', this.onComposerInput, true)
    this.doc?.defaultView?.removeEventListener('resize', this.onVisibilityOrAttr)
    this.unmountStage()
  }

  private isMotionEnabled(): boolean {
    return this.config.motionLevel !== 'off' && !this.config.osReducedMotion
  }

  private shouldSleep(): boolean {
    // An unfocused window can still be fully visible on another monitor.
    // Only real document invisibility may reclaim the companion canvases.
    return this.doc === undefined || this.doc.hidden
  }

  private ensureMounted(card: HTMLElement): HTMLDivElement {
    if (this.doc === undefined) return card as HTMLDivElement
    if (this.mountedCard === card && this.stageEl !== null && this.stageEl.isConnected) return this.stageEl

    this.mountedCard?.removeAttribute('data-ag-cs-mascot-anchor')
    this.mountedCard = card
    card.setAttribute('data-ag-cs-mascot-anchor', 'composer')
    this.doc.documentElement.setAttribute('data-ag-cs-has-mascot', '1')

    const stage = this.stageEl ?? this.doc.createElement('div')
    const fromAnchor = stage.parentElement
    if (this.stageEl === null) {
      stage.className = 'ag-cs-mascot-stage'
      stage.setAttribute('data-mascot-stage', 'true')
    }
    this.stageEl = stage
    const transition = fromAnchor && fromAnchor.isConnected && (fromAnchor !== card || this.hop.getTransitionState().active) && !this.shouldSleep()
      ? this.hop.runMascotHopTransition({
        doc: this.doc, win: this.doc.defaultView, stageEl: stage, fromAnchor, toAnchor: card,
        motionLevel: this.config.motionLevel, reducedMotion: !this.isMotionEnabled(),
        onCommitAnchor: () => {
          if (this.destroyed || this.mountedCard !== card || !card.isConnected) return false
          card.appendChild(stage)
          return true
        },
      }) : null
    if (!transition?.animated) {
      this.hop.cancelForStage(stage)
      card.appendChild(stage)
    }
    return stage
  }

  private cancelHop(): void {
    if (!this.stageEl) return
    this.hop.cancelForStage(this.stageEl)
    if (this.mountedCard?.isConnected && this.stageEl.parentElement !== this.mountedCard) this.mountedCard.appendChild(this.stageEl)
  }

  private syncWinterCalendar(): void {
    if (!this.config.seasonalTouches) {
      clearTimeout(this.winterCalendar)
      this.winterCalendar = undefined
    } else if (this.winterCalendar === undefined) {
      const next = new Date(); next.setHours(24, 0, 0, 0)
      this.winterCalendar = setTimeout(() => {
        this.winterCalendar = undefined
        this.syncStageState()
      }, next.getTime() - Date.now() + 20)
    }
  }

  /**
   * Forward choreography activity to the mounted upstream actors.
   * @param event - Upstream activity name.
   * @param payload - Activity details.
   */
  notify(event: string, payload?: Record<string, unknown>): void {
    this.upstreamRig?.notify(event, payload)
  }

  /** Forward actual native editor input to the upstream punctuation interaction. */
  onUserType(text: string): void {
    if (!this.destroyed && !this.sleeping) this.upstreamRig?.onUserType(text)
  }

  /** Read the mounted actors' live Bond state without publishing a window API. */
  getBondState(): BondSnapshot | null {
    return this.upstreamRig?.getBondState() ?? null
  }

  /** Flush queued interaction deltas when the owner closes an external view. */
  flushBond(): boolean {
    return this.upstreamRig?.flushBond() ?? false
  }

  private syncMascotRenderer(): void {
    const stage = this.stageEl
    if (stage === null || this.doc === undefined) return
    const spec = upstreamMascotSpec(this.config.mascot)
    stage.setAttribute('data-ag-cs-mascot-species', this.config.mascot)
    if (this.upstreamRig === null && spec !== null) this.mountUpstreamRenderer(stage, spec)
    if (this.upstreamRig !== null) {
      if (this.mountedHabitat !== this.config.habitat) {
        this.upstreamRig.setHabitatPreview(this.config.habitat)
        this.mountedHabitat = this.config.habitat
      }
      const reducedMotion = !this.isMotionEnabled()
      const winter = this.config.seasonalTouches === true && isOfficialSnowSeason()
      this.syncWinterCalendar()
      const stateKey = JSON.stringify([spec, this.sessionRunning, this.sessionError, this.peekActive, reducedMotion, winter])
      if (stateKey !== this.renderedRigState) {
        this.upstreamRig.setState({
          ...(spec === null ? {} : { mascot: spec }),
          streaming: this.sessionRunning,
          hasError: this.sessionError,
          yieldMode: this.peekActive ? 'peek' : 'none',
          reducedMotion,
          winter,
        })
        this.renderedRigState = stateKey
        for (const canvas of stage.querySelectorAll('canvas')) {
          if (canvas.getAttribute('aria-hidden') !== 'true') canvas.setAttribute('aria-hidden', 'true')
        }
      }
    }
  }

  private mountUpstreamRenderer(stage: HTMLDivElement, spec: string): void {
    if (this.doc === undefined) return
    stage.setAttribute('data-prism-upstream-mascot', '')
    this.upstreamRig = mountDualMascotStage(stage, {
      mascot: spec,
      reducedMotion: !this.isMotionEnabled(),
      keyboardAccess: true,
      pauseOnBlur: false,
      hopApi: this.hop,
      winter: this.config.seasonalTouches === true && isOfficialSnowSeason(),
    })
    if (this.upstreamRig !== null) {
      this.upstreamRig.setHabitatPreview(this.config.habitat)
      this.mountedHabitat = this.config.habitat
    }
  }

  private destroyMascotRenderer(): void {
    this.upstreamRig?.destroy()
    this.upstreamRig = null
    this.renderedRigState = ''
    this.stageEl?.replaceChildren()
    this.mountedHabitat = null
  }

  private unmountStage(): void {
    clearTimeout(this.winterCalendar)
    this.winterCalendar = undefined
    this.hop.dispose(this.doc)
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
        if (!this.destroyed && this.activeSession === next) this.syncSessionSignals()
      })
    }
  }

  /** Apply only meaningful session-state changes; streaming deltas must not rescan the DOM. */
  private syncSessionSignals(): void {
    const snapshot = this.activeSession?.getSnapshot()
    if (snapshot === undefined) return
    const signals = nativeSignals(snapshot)
    const renderChanged = this.sessionRunning !== signals.running
      || this.sessionError !== signals.error
      || this.sessionWaiting !== signals.waiting
    this.sessionRunning = signals.running
    this.sessionThinking = signals.thinking
    this.sessionError = signals.error
    this.sessionWaiting = signals.waiting
    const nextPeek = signals.waiting || this.menuWaiting
    const peekChanged = nextPeek !== this.peekActive
    this.peekActive = nextPeek
    if (peekChanged) {
      if (this.peekActive) this.stageEl?.setAttribute('data-ag-mascot-peek', '1')
      else this.stageEl?.removeAttribute('data-ag-mascot-peek')
    }
    if (renderChanged || peekChanged) this.syncMascotRenderer()
  }

  private releaseActiveSession(): void {
    this.activeSessionUnsub?.()
    this.activeSessionUnsub = null
    this.activeSession = undefined
  }

  private readRuntimeSignals(card: HTMLElement): void {
    if (this.doc === undefined) return
    const snapshot = this.activeSession?.getSnapshot()
    const triggerOpen = this.doc.querySelector('[data-trigger-menu]') !== null
    const signals = snapshot !== undefined
      ? nativeSignals(snapshot)
      : {
        running: this.doc.querySelector('[data-composer-submit][data-composer-stop]') !== null,
        thinking: this.doc.querySelector('[data-variant="think"][data-state="running"]') !== null,
        waiting: this.doc.querySelector('[role="menu"], [role="listbox"]:not([data-trigger-menu] *), [data-composer-seat] [data-approval-panel]') !== null,
        error: this.doc.querySelector('[data-state="error"]') !== null,
      }
    this.sessionRunning = signals.running
    this.sessionThinking = signals.thinking
    this.sessionError = signals.error
    this.sessionWaiting = signals.waiting
    this.menuWaiting = !triggerOpen && card.querySelector('[aria-expanded="true"]') !== null
    this.peekActive = this.sessionWaiting || this.menuWaiting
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
