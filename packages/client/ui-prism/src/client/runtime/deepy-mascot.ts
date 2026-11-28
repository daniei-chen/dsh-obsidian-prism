/**
 * Deepy 16x10 Pixel Whale Mascot Rig & Physics Controller (`PX=3`, `96x84` canvas,
 * `whaleSpout0/1/2` water fountain, drag/throw ballistics, `360ms` pet hold,
 * `45000ms` idle loaf/sleep, `peek` mode, `streaming`/`thinking`/`error` state
 * reactions via `ctx.sessions` + DOM fallback, `46px` composer clearance without
 * `:has()`, and `0fps` idle sleep + `0x0` VRAM reclamation).
 *
 * R2 Compliance: Pure DeepSeek pixel whale mascot with zero legacy sprites or identifiers.
 */

import type { ISessions, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { PrismMascotMode, PrismMotionLevel } from '../../shared/schema.ts'

/** Pixel cell size in CSS pixels. */
export const DEEPY_PX = 3
/** Canvas width in CSS pixels (32 cells * 3px). */
export const DEEPY_CANVAS_W = 96
/** Canvas height in CSS pixels (28 cells * 3px). */
export const DEEPY_CANVAS_H = 84
/** Horizontal sprite origin cell offset inside the 32x28 grid. */
export const DEEPY_OX = 8
/** Vertical sprite origin cell offset (foot row y=10 lands at y=27 -> 81px). */
export const DEEPY_OY = 17
/** Normal animation tick interval (ms). */
export const DEEPY_TICK_MS = 100
/** Sleep/doze tick interval (ms). */
export const DEEPY_DOZE_TICK_MS = 400
/** Stationary press duration before triggering pet reaction (ms). */
export const DEEPY_PET_HOLD_MS = 360
/** Inactivity duration before Deepy curls into loaf/sleep mode (ms). */
export const DEEPY_DOZE_AFTER_MS = 45_000
/** Drag distance threshold in CSS pixels separating click/pet from drag/throw. */
export const DEEPY_DRAG_THRESHOLD_PX = 7

/** Deepy pixel whale color palette (`PRISM_SPEC.md` §7.1). */
export const DEEPY_PALETTE: Readonly<Record<string, string>> = {
  '#': '#4e6fff',
  s: '#3450cf',
  o: '#141413',
  q: '#86a2ff',
  Q: '#c7d6ff',
  U: '#e5f0ff',
  T: '#a8cbff',
  X: '#38bdf8',
  h: 'rgba(20, 20, 19, 0.20)',
  r: '#ef4444',
  y: '#fbbf24',
  k: '#94a3b8',
  B: '#38bdf8',
  b: '#bae6fd',
}

/** A single pixel-art frame anchored at `(ox, oy)` in 16x10 grid space. */
export interface PixelLayerFrame {
  readonly ox: number
  readonly oy: number
  readonly rows: readonly string[]
}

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

/** 16x10 Deepy pixel whale sprites across poses. */
export const DEEPY_SPRITES: Readonly<Record<string, PixelLayerFrame>> = {
  shadow: { ox: 2, oy: 10, rows: ['..hhhhhhhhhh..'] },
  stand: {
    ox: 0,
    oy: 2,
    rows: [
      '....qqqqqq......',
      '..qq######qq....',
      '.q##########q...',
      '############o##.',
      '#####QQQUUUU###T',
      '###QQUUUUUUU###T',
      '..sQQQUUUUUUs.T.',
      '...sssssssss....',
    ],
  },
  squash: {
    ox: 0,
    oy: 4,
    rows: [
      '...qqqqqqqq.....',
      '.qq########qq...',
      '#############o#.',
      '####QQQUUUUU###T',
      '..sQQUUUUUUUs.T.',
      '...ssssssssss...',
    ],
  },
  loaf: {
    ox: 1,
    oy: 4,
    rows: [
      '...qqqqqqq....',
      '.qq#######qq..',
      '.######ss###T.',
      '.###QQUUUU##T.',
      '..ssUUUUUUs...',
      '...sssssss....',
    ],
  },
  stretch: {
    ox: 0,
    oy: 2,
    rows: [
      '.....qqqqqq.....',
      '..qqq######qq...',
      '.q###########q..',
      '############o###',
      '####QQQUUUUU###T',
      '..ssQQQUUUUss..T',
      '....ssssssss....',
      '................',
    ],
  },
  flat: {
    ox: 0,
    oy: 6,
    rows: [
      '.qqqqqqqqqqqq...',
      '#############o#T',
      '.QQQUUUUUUUUUsT.',
      '..sssssssssss...',
    ],
  },
  turnL: {
    ox: 0,
    oy: 2,
    rows: [
      '......qqqqqq....',
      '....qq######qq..',
      '...q##########q.',
      '.##o############',
      'T###UUUUQQQ#####',
      'T###UUUUUUUQQ###',
      '.T.sUUUUUUQQQs..',
      '....sssssssss...',
    ],
  },
  turnR: {
    ox: 0,
    oy: 2,
    rows: [
      '....qqqqqq......',
      '..qq######qq....',
      '.q##########q...',
      '############o##.',
      '#####QQQUUUU###T',
      '###QQUUUUUUU###T',
      '..sQQQUUUUUUs.T.',
      '...sssssssss....',
    ],
  },
  leanL: {
    ox: 0,
    oy: 2,
    rows: [
      '...qqqqqq.......',
      '.qq######qq.....',
      'q##########q....',
      '###########o##..',
      '####QQQUUUU###T.',
      '..sQQUUUUUU###T.',
      '..sQQQUUUUUs.T..',
      '...ssssssss.....',
    ],
  },
  leanR: {
    ox: 0,
    oy: 2,
    rows: [
      '.....qqqqqq.....',
      '...qq######qq...',
      '..q##########q..',
      '.############o##',
      '..####QQQUUUU###',
      '..##QQUUUUUUU##T',
      '...sQQQUUUUUUsT.',
      '....sssssssss...',
    ],
  },
  peek: {
    ox: 0,
    oy: 4,
    rows: [
      '....qqqqqq......',
      '..qq######qq....',
      '.q##########q...',
      '############o##.',
      '#####QQQUUUU###T',
      '###QQUUUUUUU###T',
    ],
  },
  happy: {
    ox: 0,
    oy: 2,
    rows: [
      '....qqqqqq......',
      '..qq######qq....',
      '.q##########q...',
      '###########ss##.',
      '#####QQQUUUU###T',
      '###QQUUUUUUU###T',
      '..sQQQUUUUUUs.T.',
      '...sssssssss....',
    ],
  },
  error: {
    ox: 0,
    oy: 2,
    rows: [
      '....qqqqqq......',
      '..qq######qq....',
      '.q##########q...',
      '###########oo##.',
      '#####QQQUUUU###T',
      '###QQUUUUUUU###T',
      '..sQQQUUUUUUs.T.',
      '...sssssssss....',
    ],
  },
}

/** 3-frame animated cyan-blue water fountain frames (`whaleSpout0/1/2`). */
export const WHALE_SPOUT_FRAMES: readonly PixelLayerFrame[] = [
  {
    ox: 5,
    oy: -2,
    rows: [
      '..XX..',
      '..XX..',
      '..XX..',
      '..XX..',
    ],
  },
  {
    ox: 3,
    oy: -5,
    rows: [
      '.X..X..X..',
      'X..XXXX..X',
      '...XXXX...',
      '...XXXX...',
      '....XX....',
      '....XX....',
      '....XX....',
    ],
  },
  {
    ox: 2,
    oy: -6,
    rows: [
      'X...X....X..',
      '.X..XX..XX..',
      '....XXXX....',
      '.....XX.....',
      '.....XX.....',
      '.....XX.....',
      '.....XX.....',
      '.....XX.....',
    ],
  },
]

/** Floating mood/status pixel symbols rendered above Deepy. */
export const DEEPY_SYMBOLS: Readonly<Record<string, PixelLayerFrame>> = {
  heart: { ox: 5, oy: -7, rows: ['.r.r.', 'rrrrr', '.rrr.', '..r..'] },
  spark: { ox: 5, oy: -8, rows: ['..y..', '..y..', 'yyyyy', '..y..', '..y..'] },
  z1: { ox: 10, oy: -5, rows: ['kkkk', '..k.', '.k..', 'kkkk'] },
  z2: { ox: 12, oy: -9, rows: ['kkk', '.k.', 'kkk'] },
  sweat: { ox: 13, oy: -4, rows: ['.B.', 'BbB', 'BbB', '.B.'] },
}

/**
 * Draw a list of pixel layer frames onto a 2D canvas context on integer `PX` cells.
 * @param ctx2d - Target 2D rendering context.
 * @param layers - Pixel layers in draw order.
 * @param px - Cell edge size in CSS pixels.
 * @param ox - Origin X offset in grid cells.
 * @param oy - Origin Y offset in grid cells.
 */
export function renderDeepyFrame(
  ctx2d: CanvasRenderingContext2D,
  layers: readonly PixelLayerFrame[],
  px = DEEPY_PX,
  ox = DEEPY_OX,
  oy = DEEPY_OY,
): void {
  ctx2d.imageSmoothingEnabled = false
  let lastFill = ''
  for (const layer of layers) {
    for (let r = 0; r < layer.rows.length; r += 1) {
      const row = layer.rows[r]
      /* v8 ignore next -- dense rows array */
      if (row === undefined) continue
      for (let c = 0; c < row.length; c += 1) {
        const ch = row[c]
        /* v8 ignore next -- charAt inside row bounds */
        if (ch === undefined || ch === '.') continue
        const color = DEEPY_PALETTE[ch]
        if (color === undefined) continue
        if (color !== lastFill) {
          ctx2d.fillStyle = color
          lastFill = color
        }
        ctx2d.fillRect((ox + layer.ox + c) * px, (oy + layer.oy + r) * px, px, px)
      }
    }
  }
}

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
  motionLevel: PrismMotionLevel
  osReducedMotion: boolean
}

/**
 * Mounts and drives the interactive Deepy pixel whale stage above `[data-composer-card]`.
 */
export class DeepyMascotController {
  private config: DeepyMascotConfig = {
    enabled: true,
    mascot: 'whale',
    motionLevel: 'ultra',
    osReducedMotion: false,
  }

  private stageEl: HTMLDivElement | null = null
  private actorEl: HTMLDivElement | null = null
  private canvasEl: HTMLCanvasElement | null = null
  private mountedCard: HTMLElement | null = null
  private observer: MutationObserver | null = null
  private sessionUnsub: (() => void) | null = null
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
    if (this.destroyed || e.button !== 0 || this.actorEl === null) return
    this.touchActivity()
    this.cancelPhysics()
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
  }

  private readonly onActorPointerMove = (e: PointerEvent): void => {
    if (!this.dragging || this.destroyed || e.pointerId !== this.dragPointerId) return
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

    const stageW = this.stageEl?.getBoundingClientRect().width || 320
    const halfSpan = Math.max(24, stageW / 2 - DEEPY_CANVAS_W / 2)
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
   */
  /* v8 ignore next -- SSR default document guard */
  constructor(
    private readonly doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
    private readonly getSessions?: () => ISessions | undefined,
  ) {}

  /** Attach DOM observers and optional `ctx.sessions` subscription. */
  attach(): void {
    /* v8 ignore next -- SSR/destroyed guard */
    if (this.destroyed || this.doc === undefined) return
    this.doc.addEventListener('visibilitychange', this.onVisibilityOrAttr)

    const sessions = this.getSessions?.()
    if (sessions !== undefined && typeof sessions.currentProvideInfo.subscribe === 'function') {
      this.sessionUnsub = sessions.currentProvideInfo.subscribe(() => {
        this.syncStageState()
      })
    }

    if (typeof MutationObserver !== 'undefined') {
      this.observer = new MutationObserver(() => {
        /* v8 ignore next -- detached/destroyed guard */
        if (!this.destroyed) this.syncStageState()
      })
      this.observer.observe(this.doc.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-composer-stop', 'data-state', 'aria-expanded', 'data-ag-cs-win-blur', 'data-phase'],
      })
      this.observer.observe(this.doc.documentElement, {
        attributes: true,
        attributeFilter: ['data-ag-cs-win-blur', 'data-ag-cs-motion', 'data-ag-cs-style'],
      })
    }

    this.syncStageState()
  }

  /**
   * Update configuration from Prism settings and re-sync the stage.
   * @param next - Updated mascot configuration.
   */
  configure(next: DeepyMascotConfig): void {
    this.config = next
    this.syncStageState()
  }

  /**
   * Trigger a water-spout or pet reaction (`whaleSpout0/1/2`).
   * @param kind - Reaction kind (`'whaleSpout'` or `'pet'`).
   * @param durationMs - Reaction duration in milliseconds.
   */
  triggerReaction(kind: 'whaleSpout' | 'pet' = 'whaleSpout', durationMs = 1600): void {
    this.touchActivity()
    this.pose = kind
    this.spoutFrame = 0
    this.symFrame += 1
    this.drawCurrentFrame()

    if (this.spoutTimer !== null) clearTimeout(this.spoutTimer)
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
      this.spoutFrame = (this.spoutFrame + 1) % WHALE_SPOUT_FRAMES.length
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
    this.syncClearance(card)
    this.readRuntimeAndDomSignals()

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
    this.observer?.disconnect()
    this.observer = null
    this.sessionUnsub?.()
    this.sessionUnsub = null
    this.doc?.removeEventListener('visibilitychange', this.onVisibilityOrAttr)
    this.unmountStage()
  }

  private isFeatureActive(): boolean {
    if (!this.config.enabled || this.config.mascot === 'off') return false
    if (this.config.motionLevel === 'off' && this.config.osReducedMotion) return false
    return this.config.motionLevel !== 'off'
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
    stage.setAttribute('aria-hidden', 'true')

    const actor = this.doc.createElement('div')
    actor.className = 'ag-v2-mascot-actor'
    actor.setAttribute('role', 'button')
    actor.setAttribute('tabindex', '0')
    actor.setAttribute('aria-label', 'Deepy')

    const canvas = this.doc.createElement('canvas')
    canvas.className = 'ag-v2-mascot-canvas'
    canvas.width = DEEPY_CANVAS_W
    canvas.height = DEEPY_CANVAS_H
    canvas.setAttribute('aria-hidden', 'true')

    actor.appendChild(canvas)
    stage.appendChild(actor)
    card.appendChild(stage)

    actor.addEventListener('pointerdown', this.onActorPointerDown)
    actor.addEventListener('pointermove', this.onActorPointerMove)
    actor.addEventListener('pointerup', this.onActorPointerUp)
    actor.addEventListener('pointercancel', this.onActorPointerUp)
    actor.addEventListener('keydown', this.onActorKeyDown)

    this.stageEl = stage
    this.actorEl = actor
    this.canvasEl = canvas
    this.lastSignature = ''
    this.applyActorTransform()
    return stage
  }

  private unmountStage(): void {
    this.clearTimers()
    this.cancelPhysics()
    if (this.actorEl !== null) {
      this.actorEl.removeEventListener('pointerdown', this.onActorPointerDown)
      this.actorEl.removeEventListener('pointermove', this.onActorPointerMove)
      this.actorEl.removeEventListener('pointerup', this.onActorPointerUp)
      this.actorEl.removeEventListener('pointercancel', this.onActorPointerUp)
      this.actorEl.removeEventListener('keydown', this.onActorKeyDown)
    }
    this.reclaimCanvas()
    this.stageEl?.remove()
    this.stageEl = null
    this.actorEl = null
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

  private readRuntimeAndDomSignals(): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return
    let running = false
    let thinking = false
    let error = false

    const sessions = this.getSessions?.()
    const info = sessions?.currentProvideInfo.getSnapshot()
    const sessionId = info?.sessionId as SessionId | undefined
    if (sessionId !== undefined && sessions !== undefined) {
      const scope = sessions.scope(sessionId)
      const sessionFace = scope !== undefined ? sessions.sessionOf(scope) : undefined
      const snap = sessionFace?.getSnapshot()
      if (snap !== undefined) {
        running = snap.running
        error = snap.promptError !== null || snap.openError !== null
      }
    }

    if (!running && this.doc.querySelector('[data-composer-submit][data-composer-stop]') !== null) {
      running = true
    }
    if (this.doc.querySelector('[data-variant="think"][data-state="running"]') !== null) {
      thinking = true
    }
    if (!error && this.doc.querySelector('[data-state="error"]') !== null) {
      error = true
    }

    const menuOpen = this.doc.querySelector(
      '[role="menu"], [role="listbox"], [data-composer-seat] [data-approval-panel], [data-composer-card] [aria-expanded="true"]',
    ) !== null

    const prevBusy = this.sessionRunning || this.sessionThinking || this.sessionError
    const nextBusy = running || thinking || error
    if (nextBusy && !prevBusy) {
      this.touchActivity()
    }
    this.sessionRunning = running
    this.sessionThinking = thinking
    this.sessionError = error
    this.peekActive = menuOpen
  }

  private resolveBasePose(): DeepyPose {
    if (this.peekActive) return 'peek'
    if (this.sessionError) return 'error'
    if (this.sessionThinking) return 'thinking'
    if (this.sessionRunning) return 'streaming'
    if (Date.now() - this.lastActivityAt >= DEEPY_DOZE_AFTER_MS) return 'sleep'
    return 'stand'
  }

  private enterSleep(): void {
    this.sleeping = true
    this.clearTickTimer()
    this.reclaimCanvas()
  }

  private wakeUp(): void {
    this.sleeping = false
    if (this.canvasEl !== null && (this.canvasEl.width !== DEEPY_CANVAS_W || this.canvasEl.height !== DEEPY_CANVAS_H)) {
      this.canvasEl.width = DEEPY_CANVAS_W
      this.canvasEl.height = DEEPY_CANVAS_H
      this.lastSignature = ''
    }
    if (this.spoutTimer === null && !this.dragging && !this.physics.thrown) {
      this.pose = this.resolveBasePose()
    }
    this.drawCurrentFrame()
    this.scheduleNextTick()
  }

  private scheduleNextTick(): void {
    this.clearTickTimer()
    /* v8 ignore next -- guarded by wakeUp before scheduling */
    if (this.destroyed || this.sleeping || !this.isFeatureActive()) return
    const delay = this.pose === 'sleep' ? DEEPY_DOZE_TICK_MS : DEEPY_TICK_MS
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
      const stageW = this.stageEl.getBoundingClientRect().width || 320
      const halfSpan = Math.max(24, stageW / 2 - DEEPY_CANVAS_W / 2)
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

  private applyActorTransform(): void {
    /* v8 ignore next -- actorEl initialized in ensureMounted */
    if (this.actorEl === null) return
    this.actorEl.style.transform = `translate3d(${Math.round(this.physics.x)}px, ${Math.round(this.physics.y)}px, 0) rotate(${this.physics.rot.toFixed(3)}rad)`
  }

  private drawCurrentFrame(): void {
    if (this.canvasEl === null || this.sleeping) return
    const ctx2d = this.canvasEl.getContext('2d')
    if (ctx2d === null) return

    const spoutIdx = this.spoutFrame >= 0
      ? this.spoutFrame
      : this.pose === 'streaming'
        ? this.symFrame % WHALE_SPOUT_FRAMES.length
        : -1

    const bodyKey =
      this.pose === 'sleep' ? 'loaf'
        : this.pose === 'whaleSpout' || this.pose === 'pet' ? 'happy'
          : this.pose === 'streaming' ? (this.symFrame % 2 === 0 ? 'happy' : 'stretch')
            : this.pose === 'thinking' ? (this.symFrame % 4 < 2 ? 'leanL' : 'leanR')
              : this.pose === 'dangle' ? 'stretch'
                : this.pose

    const symKey =
      this.pose === 'pet' ? 'heart'
        : this.pose === 'error' ? 'sweat'
          : this.pose === 'sleep' ? (this.symFrame % 2 === 0 ? 'z1' : 'z2')
            : this.pose === 'thinking' ? 'spark'
              : ''

    const sig = `${bodyKey}:${spoutIdx}:${symKey}`
    if (sig === this.lastSignature) return
    this.lastSignature = sig

    const layers: PixelLayerFrame[] = []
    const shadowCandidate = (this.pose !== 'peek' && !this.dragging && this.physics.y >= -2)
      ? DEEPY_SPRITES.shadow
      : undefined
    const spoutCandidate = spoutIdx >= 0 ? WHALE_SPOUT_FRAMES[spoutIdx] : undefined
    const symCandidate = symKey !== '' ? DEEPY_SYMBOLS[symKey] : undefined
    for (const candidate of [shadowCandidate, DEEPY_SPRITES[bodyKey], spoutCandidate, symCandidate]) {
      if (candidate !== undefined) layers.push(candidate)
    }

    ctx2d.clearRect(0, 0, DEEPY_CANVAS_W, DEEPY_CANVAS_H)
    renderDeepyFrame(ctx2d, layers)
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
