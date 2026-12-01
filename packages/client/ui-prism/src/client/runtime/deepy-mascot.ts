/** Interactive pixel whale companion driven by the active native SessionFace. */

import type { ConversationSnapshot, ISessions, SessionFace, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { PrismHabitatMode, PrismMascotMode, PrismMotionLevel } from '../../shared/schema.ts'
import { DEEPY_HABITAT_ART } from '../assets/habitat-props.ts'
import { resolveDeepyHabitat } from './deepy-habitat.ts'
import { DeepyWhaleArtwork } from './deepy-whale-art.ts'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'

/** Composer artwork width in logical CSS pixels. */
export const DEEPY_CANVAS_W = 80
/** Composer artwork height in logical CSS pixels. */
export const DEEPY_CANVAS_H = 56
/** Active-pose sampling interval in milliseconds. */
export const DEEPY_TICK_MS = 100
/** Stationary hold duration before the pet reaction. */
export const DEEPY_PET_HOLD_MS = 360
/** Inactivity duration before the static resting pose. */
export const DEEPY_DOZE_AFTER_MS = 45_000
/** Pointer travel separating activation from drag. */
export const DEEPY_DRAG_THRESHOLD_PX = 7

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

/** Physics state for ballistic drag/throw bounce simulation. */
export interface DeepyPhysicsState {
  x: number
  y: number
  vx: number
  vy: number
  rot: number
  bounces: number
  thrown: boolean
}

/**
 * Advance one physics step for a thrown Deepy mascot.
 * @param state - Mutable physics coordinates and velocity.
 * @param halfSpan - Horizontal stage bound from center in CSS px.
 * @returns `'air' | 'bounce' | 'landed'` transition outcome.
 */
export function computeBounceStep(state: DeepyPhysicsState, halfSpan: number): 'air' | 'bounce' | 'landed' {
  state.vy += 0.44
  state.vx *= 0.988
  state.x += state.vx
  state.y += state.vy
  state.rot = Math.max(-0.42, Math.min(0.42, state.vx * 0.035))

  const clampX = Math.max(24, halfSpan)
  if (state.x < -clampX) {
    state.x = -clampX
    state.vx = Math.abs(state.vx) * 0.55
  } else if (state.x > clampX) {
    state.x = clampX
    state.vx = -Math.abs(state.vx) * 0.55
  }

  if (state.y >= 0) {
    state.y = 0
    if (Math.abs(state.vy) > 2.1 && state.bounces < 2) {
      state.vy = -state.vy * 0.36
      state.vx *= 0.65
      state.bounces += 1
      return 'bounce'
    }
    state.vx = 0
    state.vy = 0
    state.rot = 0
    state.thrown = false
    return 'landed'
  }
  return 'air'
}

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

/**
 * Mounts and drives the interactive Deepy whale stage above `[data-composer-card]`.
 */
export class DeepyMascotController {
  private config: DeepyMascotConfig = {
    enabled: true,
    mascot: 'whale',
    habitat: 'auto',
    motionLevel: 'ultra',
    osReducedMotion: false,
  }

  private stageEl: HTMLDivElement | null = null
  private actorEl: HTMLDivElement | null = null
  private habitatEl: { frame: HTMLDivElement; image: HTMLImageElement } | null = null
  private canvasEl: HTMLCanvasElement | null = null
  private artwork: DeepyWhaleArtwork | null = null
  private density = 1
  private mountedCard: HTMLElement | null = null
  private domSubscription: PrismDomSubscription | null = null
  private sessionUnsub: (() => void) | null = null
  private activeSession: SessionFace | undefined
  private activeSessionUnsub: (() => void) | null = null
  private attached = false
  private tickTimer: ReturnType<typeof setTimeout> | null = null
  private petTimer: ReturnType<typeof setTimeout> | null = null
  private spoutTimer: ReturnType<typeof setTimeout> | null = null
  private landingTimer: ReturnType<typeof setTimeout> | null = null
  private physicsRaf = 0
  private destroyed = false

  private pose: DeepyPose = 'stand'
  private spoutFrame = -1
  private symFrame = 0
  private lastSignature = ''
  private lastActivityAt = Date.now()
  private throwStreak = 0
  private throwStreakResetAt = 0
  private sleeping = false
  private sessionRunning = false
  private sessionThinking = false
  private sessionWaiting = false
  private sessionError = false
  private peekActive = false

  private dragging = false
  private dragPointerId: number | null = null
  private dragStartClientX = 0
  private dragStartClientY = 0
  private dragStartOffsetX = 0
  private dragMoved = false
  private petTriggered = false
  private lastMoveClientX = 0
  private lastMoveAt = 0

  private readonly physics: DeepyPhysicsState = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    rot: 0,
    bounces: 0,
    thrown: false,
  }

  private readonly onVisibilityOrAttr = (): void => {
    /* v8 ignore next -- listener detached on destroy */
    if (this.destroyed) return
    this.syncStageState()
  }

  private readonly onActorPointerDown = (e: PointerEvent): void => {
    /* v8 ignore next -- guard for inactive or secondary button */
    if (this.destroyed || this.sleeping || this.dragging || e.button !== 0 || this.actorEl === null) return
    this.touchActivity()
    this.clearTimers()
    this.cancelPhysics()
    this.physics.thrown = false
    this.physics.vx = 0
    this.physics.vy = 0
    this.physics.bounces = 0
    this.spoutFrame = -1
    this.pose = this.resolveBasePose()
    this.dragging = true
    this.dragPointerId = e.pointerId
    this.dragStartClientX = e.clientX
    this.dragStartClientY = e.clientY
    this.dragStartOffsetX = this.physics.x
    this.dragMoved = false
    this.petTriggered = false
    this.lastMoveClientX = e.clientX
    this.lastMoveAt = Date.now()
    if (typeof this.actorEl.setPointerCapture === 'function') {
      try {
        this.actorEl.setPointerCapture(e.pointerId)
      } catch {
        // Ignore synthetic pointer events in tests without active pointer id.
      }
    }
    this.clearPetTimer()
    this.petTimer = setTimeout(() => {
      this.petTimer = null
      /* v8 ignore next -- cleared on move/up/destroy */
      if (this.destroyed || !this.dragging || this.dragMoved) return
      this.petTriggered = true
      this.triggerReaction('pet', 1800)
    }, DEEPY_PET_HOLD_MS)
    this.drawCurrentFrame()
    this.scheduleNextTick()
  }

  private readonly onActorPointerMove = (e: PointerEvent): void => {
    if (!this.dragging || this.destroyed || !this.isMotionEnabled() || e.pointerId !== this.dragPointerId) return
    const dx = e.clientX - this.dragStartClientX
    const dy = e.clientY - this.dragStartClientY
    if (!this.dragMoved && Math.hypot(dx, dy) > DEEPY_DRAG_THRESHOLD_PX) {
      this.dragMoved = true
      this.clearPetTimer()
      this.pose = 'dangle'
      this.spoutFrame = -1
    }
    if (!this.dragMoved) return

    const now = Date.now()
    const dt = Math.max(8, now - this.lastMoveAt)
    const vxSample = ((e.clientX - this.lastMoveClientX) / dt) * 16
    this.physics.vx = Math.max(-18, Math.min(18, vxSample))
    this.lastMoveClientX = e.clientX
    this.lastMoveAt = now

    const halfSpan = this.horizontalTravelLimit()
    this.physics.x = Math.max(-halfSpan, Math.min(halfSpan, this.dragStartOffsetX + dx))
    this.physics.y = Math.max(-28, Math.min(0, dy * 0.4))
    this.physics.rot = Math.max(-0.36, Math.min(0.36, this.physics.vx * 0.025))
    this.pose = this.physics.vx < -0.8 ? 'turnL' : this.physics.vx > 0.8 ? 'turnR' : 'dangle'
    this.applyActorTransform()
    this.drawCurrentFrame()
  }

  private readonly onActorPointerUp = (e: PointerEvent): void => {
    if (!this.dragging || e.pointerId !== this.dragPointerId) return
    this.dragging = false
    this.clearPetTimer()
    if (this.actorEl !== null && typeof this.actorEl.releasePointerCapture === 'function') {
      try {
        this.actorEl.releasePointerCapture(e.pointerId)
      } catch {
        // Ignore when pointer capture was not active.
      }
    }
    this.dragPointerId = null

    if (!this.dragMoved) {
      if (!this.petTriggered) {
        this.triggerReaction('whaleSpout', 1600)
      }
      this.petTriggered = false
      return
    }
    this.petTriggered = false

    const now = Date.now()
    this.throwStreak = now - this.throwStreakResetAt < 4000 ? this.throwStreak + 1 : 1
    this.throwStreakResetAt = now
    this.physics.bounces = 0
    this.physics.thrown = true
    this.physics.vy = -Math.min(7.5, Math.max(2.5, Math.abs(this.physics.vx) * 0.45))
    this.startPhysicsLoop()
  }

  private readonly onActorPointerCancel = (e: PointerEvent): void => {
    if (!this.dragging || e.pointerId !== this.dragPointerId) return
    this.resetInteraction()
    this.pose = this.resolveBasePose()
    this.drawCurrentFrame()
    this.scheduleNextTick()
  }

  private readonly onActorKeyDown = (e: KeyboardEvent): void => {
    /* v8 ignore next -- listener detached on unmount/destroy */
    if (this.destroyed) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      this.touchActivity()
      this.triggerReaction('whaleSpout', 1600)
    }
  }

  /**
   * @param doc - Target Document instance.
   * @param getSessions - Optional getter for DSH `ctx.sessions`.
   * @param observeDom - Shared owner subscription; standalone instances observe locally.
   */
  /* v8 ignore next -- SSR default document guard */
  constructor(
    private readonly doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
    private readonly getSessions?: () => ISessions | undefined,
    private readonly observeDom?: PrismDomSubscribe,
  ) {}

  /** Attach DOM observers and current-selection tracking once; bind the visible active SessionFace. */
  attach(): void {
    /* v8 ignore next -- SSR/destroyed guard */
    if (this.destroyed || this.doc === undefined || this.attached) return
    this.attached = true
    this.doc.addEventListener('visibilitychange', this.onVisibilityOrAttr)
    this.doc.defaultView?.addEventListener('resize', this.onVisibilityOrAttr)

    const sessions = this.getSessions?.()
    if (sessions !== undefined && typeof sessions.currentProvideInfo.subscribe === 'function') {
      this.sessionUnsub = sessions.currentProvideInfo.subscribe(() => {
        this.syncStageState()
      })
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
      ], () => {
        /* v8 ignore next -- detached/destroyed guard */
        if (!this.destroyed) this.syncStageState()
      })
    }

    this.syncStageState()
  }

  /**
   * Update configuration from Prism settings and re-sync the stage.
   * @param next - Updated mascot configuration.
   */
  configure(next: DeepyMascotConfig): void {
    const wasAnimated = this.isMotionEnabled()
    this.config = next
    if (wasAnimated && !this.isMotionEnabled()) this.resetInteraction()
    this.syncStageState()
  }

  /**
   * Trigger a water-spout or pet reaction (`whaleSpout0/1/2`).
   * @param kind - Reaction kind (`'whaleSpout'` or `'pet'`).
   * @param durationMs - Reaction duration in milliseconds.
   */
  triggerReaction(kind: 'whaleSpout' | 'pet' = 'whaleSpout', durationMs = 1600): void {
    if (this.destroyed || this.stageEl === null || this.sleeping) return
    this.touchActivity()
    this.pose = kind
    this.spoutFrame = this.isMotionEnabled() ? 0 : -1
    this.symFrame += 1
    this.drawCurrentFrame()
    this.scheduleNextTick()

    if (this.spoutTimer !== null) clearTimeout(this.spoutTimer)
    if (!this.isMotionEnabled()) {
      this.spoutTimer = setTimeout(() => {
        this.spoutTimer = null
        this.pose = this.resolveBasePose()
        this.drawCurrentFrame()
      }, durationMs)
      return
    }
    const startedAt = Date.now()
    const advance = (): void => {
      /* v8 ignore next -- cleared on destroy */
      if (this.destroyed) return
      const elapsed = Date.now() - startedAt
      if (elapsed >= durationMs) {
        this.spoutTimer = null
        this.spoutFrame = -1
        this.pose = this.resolveBasePose()
        this.drawCurrentFrame()
        return
      }
      this.spoutFrame = (this.spoutFrame + 1) % 12
      this.drawCurrentFrame()
      this.spoutTimer = setTimeout(advance, DEEPY_TICK_MS)
    }
    this.spoutTimer = setTimeout(advance, DEEPY_TICK_MS)
  }

  /**
   * Read the current Deepy pose (`stand`, `whaleSpout`, `sleep`, `peek`, etc.).
   * @returns Active Deepy pose identifier.
   */
  getPose(): DeepyPose {
    return this.pose
  }

  /**
   * Read whether the controller is currently in `0fps` sleep with `0x0` VRAM reclaimed.
   * @returns `true` when sleeping at `0fps`.
   */
  isSleeping(): boolean {
    return this.sleeping
  }

  /** Synchronize DOM mount, clearance attributes, session status, and sleep state. */
  syncStageState(): void {
    /* v8 ignore next -- SSR/destroyed guard */
    if (this.destroyed || this.doc === undefined) return
    const active = this.isFeatureActive()
    const card = active ? this.doc.querySelector<HTMLElement>('[data-composer-card]') : null

    if (!active || card === null) {
      this.unmountStage()
      return
    }

    const stage = this.ensureMounted(card)
    this.syncActiveSession()
    this.syncClearance(card)
    this.readRuntimeSignals(card)
    this.syncHabitat()

    if (this.peekActive) {
      stage.setAttribute('data-ag-mascot-peek', '1')
    } else {
      stage.removeAttribute('data-ag-mascot-peek')
    }

    if (this.shouldSleep()) {
      this.enterSleep()
      return
    }

    this.wakeUp()
  }

  /** Tear down all timers, listeners, observers, canvas VRAM, and injected DOM nodes. */
  destroy(): void {
    this.destroyed = true
    this.clearTimers()
    this.cancelPhysics()
    this.domSubscription?.unsubscribe()
    this.domSubscription = null
    this.sessionUnsub?.()
    this.sessionUnsub = null
    this.doc?.removeEventListener('visibilitychange', this.onVisibilityOrAttr)
    this.doc?.defaultView?.removeEventListener('resize', this.onVisibilityOrAttr)
    this.unmountStage()
  }

  private isFeatureActive(): boolean {
    return this.config.enabled && this.config.mascot !== 'off'
  }

  private isMotionEnabled(): boolean {
    return this.config.motionLevel !== 'off' && !this.config.osReducedMotion
  }

  private shouldSleep(): boolean {
    /* v8 ignore next -- SSR document guard */
    if (this.doc === undefined) return true
    if (this.doc.hidden) return true
    if (this.doc.documentElement.getAttribute('data-ag-cs-win-blur') === '1') return true
    return false
  }

  private ensureMounted(card: HTMLElement): HTMLDivElement {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return card as HTMLDivElement
    if (this.mountedCard === card && this.stageEl !== null && this.stageEl.isConnected) return this.stageEl

    this.unmountStage()
    this.mountedCard = card
    card.setAttribute('data-ag-cs-mascot-anchor', 'composer')
    this.doc.documentElement.setAttribute('data-ag-cs-has-mascot', '1')

    const stage = this.doc.createElement('div')
    stage.className = 'ag-cs-mascot-stage'
    stage.setAttribute('data-mascot-stage', 'true')
    stage.setAttribute('data-ag-cs-mascot-species', 'whale')

    const actor = this.doc.createElement('div')
    actor.className = 'ag-v2-mascot-actor'
    actor.setAttribute('role', 'button')
    actor.setAttribute('tabindex', '0')
    actor.setAttribute('aria-label', 'Deepy')

    const canvas = this.doc.createElement('canvas')
    canvas.className = 'ag-v2-mascot-canvas'
    canvas.width = DEEPY_CANVAS_W
    canvas.height = DEEPY_CANVAS_H
    canvas.setAttribute('aria-label', '蓝色鲸鱼 Deepy')
    canvas.setAttribute('aria-hidden', 'true')

    actor.appendChild(canvas)
    stage.appendChild(actor)
    card.appendChild(stage)

    actor.addEventListener('pointerdown', this.onActorPointerDown)
    actor.addEventListener('pointermove', this.onActorPointerMove)
    actor.addEventListener('pointerup', this.onActorPointerUp)
    actor.addEventListener('pointercancel', this.onActorPointerCancel)
    actor.addEventListener('lostpointercapture', this.onActorPointerCancel)
    actor.addEventListener('keydown', this.onActorKeyDown)

    this.stageEl = stage
    this.actorEl = actor
    this.canvasEl = canvas
    this.artwork = new DeepyWhaleArtwork(this.doc, () => {
      if (this.destroyed || this.canvasEl !== canvas) return
      this.lastSignature = ''
      this.drawCurrentFrame()
    })
    this.lastSignature = ''
    this.applyActorTransform()
    return stage
  }

  private unmountStage(): void {
    this.releaseActiveSession()
    this.resetInteraction()
    if (this.actorEl !== null) {
      this.actorEl.removeEventListener('pointerdown', this.onActorPointerDown)
      this.actorEl.removeEventListener('pointermove', this.onActorPointerMove)
      this.actorEl.removeEventListener('pointerup', this.onActorPointerUp)
      this.actorEl.removeEventListener('pointercancel', this.onActorPointerCancel)
      this.actorEl.removeEventListener('lostpointercapture', this.onActorPointerCancel)
      this.actorEl.removeEventListener('keydown', this.onActorKeyDown)
    }
    this.reclaimCanvas()
    this.artwork?.dispose()
    this.artwork = null
    this.stageEl?.remove()
    this.stageEl = null
    this.actorEl = null
    this.habitatEl = null
    this.canvasEl = null
    this.mountedCard?.removeAttribute('data-ag-cs-mascot-anchor')
    this.mountedCard = null
    this.lastSignature = ''
    /* v8 ignore next -- SSR document guard */
    if (this.doc !== undefined) {
      this.doc.documentElement.removeAttribute('data-ag-cs-has-mascot')
      for (const el of this.doc.querySelectorAll('[data-ag-cs-mascot-clearance]')) {
        el.removeAttribute('data-ag-cs-mascot-clearance')
      }
    }
  }

  private syncClearance(card: HTMLElement): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return
    for (const el of this.doc.querySelectorAll('[data-ag-cs-mascot-clearance]')) {
      el.removeAttribute('data-ag-cs-mascot-clearance')
    }
    const stack = card.closest<HTMLElement>('[data-composer-stack]')
    const root = card.closest<HTMLElement>('[data-composer-root]')
    if (stack === null || root === null) return

    const dock = stack.querySelector<HTMLElement>('[data-queue-dock]')
    if (dock !== null && dock.childElementCount > 0) {
      dock.setAttribute('data-ag-cs-mascot-clearance', '1')
    }
    const seat = stack.closest<HTMLElement>('[data-composer-seat]')
    const approval = seat?.querySelector<HTMLElement>('[data-approval-panel], [data-approval-key], [data-question-key], [data-plan-review-key]')
    if (approval !== null && approval !== undefined) {
      approval.setAttribute('data-ag-cs-mascot-clearance', '1')
    }
  }

  private syncActiveSession(): void {
    const sessions = this.getSessions?.()
    const sessionId = sessions?.currentProvideInfo.getSnapshot().sessionId as SessionId | undefined
    const scope = sessionId !== undefined ? sessions?.scope(sessionId) : undefined
    const next = scope !== undefined ? sessions?.sessionOf(scope) : undefined
    if (next === this.activeSession) return
    this.releaseActiveSession()
    this.resetInteraction()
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
    /* v8 ignore next -- SSR guard */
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
    const { running, thinking, waiting, error } = signals
    const menuOpen = waiting || card.querySelector('[aria-expanded="true"]') !== null

    const prevBusy = this.sessionRunning || this.sessionThinking || this.sessionWaiting || this.sessionError
    if ((error && !this.sessionError) || (waiting && !this.sessionWaiting)) this.resetInteraction()
    const nextBusy = running || thinking || error || waiting
    if (nextBusy !== prevBusy) {
      this.touchActivity()
    }
    this.sessionRunning = running
    this.sessionThinking = thinking
    this.sessionWaiting = waiting
    this.sessionError = error
    this.peekActive = menuOpen
  }

  private resolveBasePose(): DeepyPose {
    if (this.sessionError) return 'error'
    if (this.peekActive) return 'peek'
    if (this.sessionThinking) return 'thinking'
    if (this.sessionRunning) return 'streaming'
    if (Date.now() - this.lastActivityAt >= DEEPY_DOZE_AFTER_MS) return 'sleep'
    return 'stand'
  }

  private enterSleep(): void {
    this.sleeping = true
    this.stageEl?.setAttribute('data-habitat-motion', 'off')
    this.resetInteraction()
    this.reclaimCanvas()
  }

  private wakeUp(): void {
    this.sleeping = false
    this.density = Math.min(3, Math.max(1, this.doc?.defaultView?.devicePixelRatio ?? 1))
    const width = Math.round(DEEPY_CANVAS_W * this.density)
    const height = Math.round(DEEPY_CANVAS_H * this.density)
    if (this.canvasEl !== null && (this.canvasEl.width !== width || this.canvasEl.height !== height)) {
      this.canvasEl.width = width
      this.canvasEl.height = height
      this.lastSignature = ''
    }
    if (this.spoutTimer === null && !this.dragging && !this.physics.thrown) {
      this.pose = this.resolveBasePose()
    }
    this.drawCurrentFrame()
    this.scheduleNextTick()
  }

  private scheduleNextTick(): void {
    /* v8 ignore next -- guarded by wakeUp before scheduling */
    if (this.destroyed || this.sleeping || !this.isFeatureActive() || !this.isMotionEnabled()) return
    if (this.pose === 'sleep' || this.tickTimer !== null) return
    const delay = DEEPY_TICK_MS
    this.tickTimer = setTimeout(() => {
      this.tickTimer = null
      /* v8 ignore next -- cleared on destroy */
      if (this.destroyed || this.sleeping) return
      this.symFrame = (this.symFrame + 1) % 60
      if (this.spoutTimer === null && !this.dragging && !this.physics.thrown) {
        this.pose = this.resolveBasePose()
      }
      this.drawCurrentFrame()
      this.scheduleNextTick()
    }, delay)
  }

  private startPhysicsLoop(): void {
    this.cancelPhysics()
    const step = (): void => {
      /* v8 ignore next -- cancelled on destroy/unmount */
      if (this.destroyed || this.stageEl === null) return
      const halfSpan = this.horizontalTravelLimit()
      const outcome = computeBounceStep(this.physics, halfSpan)
      if (outcome === 'bounce') {
        this.pose = 'squash'
      } else if (outcome === 'landed') {
        this.pose = this.throwStreak >= 3 ? 'error' : 'flat'
        this.applyActorTransform()
        this.drawCurrentFrame()
        if (this.landingTimer !== null) clearTimeout(this.landingTimer)
        this.landingTimer = setTimeout(() => {
          this.landingTimer = null
          /* v8 ignore next -- cleared on destroy */
          if (!this.destroyed && !this.dragging) {
            this.pose = this.resolveBasePose()
            this.drawCurrentFrame()
          }
        }, 280)
        return
      } else {
        this.pose = this.physics.vx < -0.5 ? 'turnL' : this.physics.vx > 0.5 ? 'turnR' : 'dangle'
      }
      this.applyActorTransform()
      this.drawCurrentFrame()
      /* v8 ignore next -- RAF guaranteed here as outer branch checks requestAnimationFrame */
      if (typeof requestAnimationFrame === 'function') {
        this.physicsRaf = requestAnimationFrame(step)
      }
    }
    if (typeof requestAnimationFrame === 'function') {
      this.physicsRaf = requestAnimationFrame(step)
    } else {
      /* v8 ignore next -- non-RAF fallback */
      step()
    }
  }

  private cancelPhysics(): void {
    if (this.physicsRaf !== 0 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.physicsRaf)
    }
    this.physicsRaf = 0
  }

  private horizontalTravelLimit(): number {
    const stage = this.stageEl
    const actor = this.actorEl
    if (stage === null || actor === null) return DEEPY_CANVAS_W / 2
    const stageBounds = stage.getBoundingClientRect()
    const stageWidth = stageBounds.width || 320
    const actorWidth = actor.offsetWidth || DEEPY_CANVAS_W
    const actorLeft = stageBounds.width > 0
      ? actor.offsetLeft
      : (stageWidth - actorWidth) / 2
    return Math.max(24, Math.min(actorLeft, stageWidth - actorLeft - actorWidth))
  }

  private resetInteraction(): void {
    this.clearTimers()
    this.cancelPhysics()
    const pointerId = this.dragPointerId
    this.dragging = false
    this.dragPointerId = null
    if (pointerId !== null && typeof this.actorEl?.releasePointerCapture === 'function') {
      try {
        this.actorEl.releasePointerCapture(pointerId)
      } catch {
        // Synthetic events and already-released pointers have no capture to release.
      }
    }
    this.dragMoved = false
    this.petTriggered = false
    this.physics.x = 0
    this.physics.y = 0
    this.physics.vx = 0
    this.physics.vy = 0
    this.physics.rot = 0
    this.physics.bounces = 0
    this.physics.thrown = false
    this.spoutFrame = -1
    this.symFrame = 0
    this.lastSignature = ''
    this.applyActorTransform()
  }

  private applyActorTransform(): void {
    /* v8 ignore next -- actorEl initialized in ensureMounted */
    if (this.actorEl === null) return
    this.actorEl.style.transform = `translate3d(${Math.round(this.physics.x)}px, ${Math.round(this.physics.y)}px, 0) rotate(${this.physics.rot.toFixed(3)}rad)`
  }

  private drawCurrentFrame(): void {
    if (this.canvasEl === null || this.sleeping) return
    this.syncHabitat()
    const ctx2d = this.canvasEl.getContext('2d')
    if (ctx2d === null) return

    const animated = this.isMotionEnabled()
    const active = ['streaming', 'thinking', 'whaleSpout', 'pet'].includes(this.pose)
    const phase = animated && active ? this.symFrame : 0
    const sig = `${this.pose}:${phase}:${this.density}`
    if (sig === this.lastSignature) return
    this.lastSignature = sig
    this.stageEl?.setAttribute('data-deepy-pose', this.pose)
    this.canvasEl.setAttribute('data-deepy-state', this.pose)
    ctx2d.setTransform(this.density, 0, 0, this.density, 0, 0)
    this.artwork?.paint(ctx2d, {
      width: DEEPY_CANVAS_W, height: DEEPY_CANVAS_H,
      pose: this.pose, phase, animated,
    })
  }

  private syncHabitat(): void {
    const stage = this.stageEl
    if (stage === null || this.doc === undefined) return
    const mode = resolveDeepyHabitat(this.config.habitat, Date.now(), this.activeSession !== undefined && this.sessionWaiting)
    if (mode === null) {
      this.habitatEl?.frame.remove()
      this.habitatEl = null
      return
    }
    if (this.habitatEl === null) {
      const frame = this.doc.createElement('div')
      frame.className = 'ag-v2-habitat-frame'
      frame.setAttribute('aria-hidden', 'true')
      const image = this.doc.createElement('img')
      image.className = 'ag-v2-habitat-prop'
      image.alt = ''
      image.draggable = false
      image.width = 24
      image.height = 30
      frame.append(image)
      stage.append(frame)
      this.habitatEl = { frame, image }
    }
    const { frame, image } = this.habitatEl
    if (image.getAttribute('data-habitat-mode') !== mode) {
      image.src = DEEPY_HABITAT_ART[mode]
      image.setAttribute('data-habitat-mode', mode)
      const light = ['lamp', 'lantern', 'candle', 'campfire'].includes(mode) ? 'warm'
        : ['crystal', 'starjar'].includes(mode) ? 'prism' : 'none'
      frame.setAttribute('data-habitat-light', light)
    }
    const motion = this.isMotionEnabled() && !this.sleeping ? 'on' : 'off'
    if (stage.getAttribute('data-habitat-motion') !== motion) stage.setAttribute('data-habitat-motion', motion)
  }

  private reclaimCanvas(): void {
    if (this.canvasEl !== null) {
      this.canvasEl.width = 0
      this.canvasEl.height = 0
    }
  }

  private touchActivity(): void {
    this.lastActivityAt = Date.now()
  }

  private clearPetTimer(): void {
    if (this.petTimer !== null) {
      clearTimeout(this.petTimer)
      this.petTimer = null
    }
  }

  private clearTickTimer(): void {
    if (this.tickTimer !== null) {
      clearTimeout(this.tickTimer)
      this.tickTimer = null
    }
  }

  private clearTimers(): void {
    this.clearTickTimer()
    this.clearPetTimer()
    if (this.spoutTimer !== null) {
      clearTimeout(this.spoutTimer)
      this.spoutTimer = null
    }
    if (this.landingTimer !== null) {
      clearTimeout(this.landingTimer)
      this.landingTimer = null
    }
  }
}
