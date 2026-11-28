/**
 * Conversation 32%-Height Horizon Aura Controller (`conv-aura-controller.ts`):
 * Mounts `.ag-cs-conv-aura-host` (`height: 32%` bottom of `[data-phase="active"]`),
 * coordinates `darkAuraStyle` (`prism` | `neon`), `darkAura` (`subtle` | `balanced` | `vivid`),
 * `convRipple`, and `ambientIntensity`, and drives the semantic afterglow state machine:
 * `idle`, `running`, `awaiting-decision`, `error-halted`, and `long-task-complete`
 * (`>= 15000ms` running duration completing cleanly) via `ctx.sessions` + DOM fallback,
 * with `0fps` idle sleep and `0x0` canvas VRAM reclamation.
 */

import type { ISessions, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type {
  PrismAccentTone,
  PrismConvRipple,
  PrismDarkAura,
  PrismDarkAuraStyle,
  PrismMotionLevel,
  PrismPalette,
} from '../../shared/schema.ts'
import {
  createHorizonGlowRenderer,
  type HorizonGlowRenderer,
  type SpectrumCode,
} from './ripple-engine.ts'

/** Fraction of the active conversation pane height occupied by the bottom horizon aura. */
export const CONV_AURA_HEIGHT_RATIO = 0.32
/** Idle duration in ms before the aura enters `0fps` sleep and reclaims canvas backing. */
export const CONV_AURA_IDLE_SLEEP_MS = 1200
/** Minimum streaming run duration in ms required to emit the `long-task-complete` afterglow. */
export const CONV_AURA_LONG_TASK_MS = 15_000

/** Semantic phase states of the 32% Conversation Horizon Aura. */
export type ConvAuraPhase =
  | 'idle'
  | 'running'
  | 'awaiting-decision'
  | 'error-halted'
  | 'long-task-complete'

/** Computed shader optics for a conversation horizon frame. */
export interface ConvAuraOptics {
  strength: number
  reach: number
  prism: number
  surge: number
  semanticCode: 0 | 1 | 2 | 3
}

/** Configuration passed to {@link ConvAuraController}. */
export interface ConvAuraConfig {
  enabled: boolean
  convRipple: PrismConvRipple
  darkAuraStyle: PrismDarkAuraStyle
  darkAura: PrismDarkAura
  motionLevel: PrismMotionLevel
  osReducedMotion: boolean
  colorScheme: 'dark' | 'light'
  palette: PrismPalette
  accentTone: PrismAccentTone
  ambientMul: number
}

const STRENGTH_MUL: Readonly<Record<PrismDarkAura, number>> = {
  subtle: 0.68,
  balanced: 1.0,
  vivid: 1.38,
}

const CONV_RIPPLE_MUL: Readonly<Record<PrismConvRipple, number>> = {
  off: 0,
  subtle: 0.72,
  medium: 1.0,
  full: 1.28,
}

function resolveSpectrum(palette: PrismPalette, accent: PrismAccentTone): SpectrumCode {
  if (accent === 'mono') return 5
  if (accent === 'amber') return 4
  if (accent === 'iris') return 3
  if (accent === 'cobalt') return 2
  if (palette === 'warm') return 1
  return 0
}

/**
 * Compute shader optics for a semantic conversation aura phase.
 * @param phase - Current semantic aura phase.
 * @param phaseElapsedMs - Elapsed time in ms since entering `phase`.
 * @param dark - Whether the active theme is dark mode.
 * @param style - Selected aura shader style (`'prism'` or `'neon'`).
 * @param auraStrength - Aura intensity tier (`'subtle'`, `'balanced'`, or `'vivid'`).
 * @param convRipple - Conversation ripple intensity setting.
 * @param ambientMul - Normalized ambient multiplier in `[0, 1]`.
 * @returns Computed shader optics parameters.
 */
export function computeConvAuraOptics(
  phase: ConvAuraPhase,
  phaseElapsedMs: number,
  dark: boolean,
  style: PrismDarkAuraStyle,
  auraStrength: PrismDarkAura,
  convRipple: PrismConvRipple,
  ambientMul: number,
): ConvAuraOptics {
  const scale = STRENGTH_MUL[auraStrength] * Math.max(0.4, CONV_RIPPLE_MUL[convRipple]) * Math.max(0, Math.min(1, ambientMul))
  const stylePrism = style === 'neon' ? 0.84 : 0.48
  const baseIdle = (dark ? 0.21 : 0.42) * scale

  if (phase === 'running') {
    const pulse = 0.035 * Math.sin(phaseElapsedMs * 0.0022)
    return {
      strength: Math.min(0.95, (dark ? 0.34 : 0.56) * scale + pulse),
      reach: 0.72,
      prism: stylePrism,
      surge: 0.22,
      semanticCode: 0,
    }
  }
  if (phase === 'awaiting-decision') {
    return {
      strength: Math.min(0.92, (dark ? 0.30 : 0.48) * scale),
      reach: 0.62,
      prism: 0.34,
      surge: 0.14,
      semanticCode: 1,
    }
  }
  if (phase === 'error-halted') {
    return {
      strength: Math.min(0.92, (dark ? 0.32 : 0.50) * scale),
      reach: 0.66,
      prism: 0.38,
      surge: -0.44,
      semanticCode: 2,
    }
  }
  if (phase === 'long-task-complete') {
    return {
      strength: Math.min(0.95, (dark ? 0.38 : 0.60) * scale),
      reach: 0.78,
      prism: 0.62,
      surge: -0.36,
      semanticCode: 3,
    }
  }
  return {
    strength: baseIdle,
    reach: 0.5,
    prism: stylePrism * 0.5,
    surge: 0,
    semanticCode: 0,
  }
}

/** Manages `.ag-cs-conv-aura-host` (`height: 32%`) and semantic afterglow states. */
export class ConvAuraController {
  private config: ConvAuraConfig = {
    enabled: true,
    convRipple: 'off',
    darkAuraStyle: 'prism',
    darkAura: 'balanced',
    motionLevel: 'ultra',
    osReducedMotion: false,
    colorScheme: 'dark',
    palette: 'obsidian',
    accentTone: 'follow',
    ambientMul: 1,
  }

  private activeRoot: HTMLElement | null = null
  private hostEl: HTMLDivElement | null = null
  private renderer: HorizonGlowRenderer | null = null
  private observer: MutationObserver | null = null
  private resizeObserver: ResizeObserver | null = null
  private sessionUnsub: (() => void) | null = null
  private rafId = 0
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private phase: ConvAuraPhase = 'idle'
  private phaseAtMs = Date.now()
  private runningStartedAt: number | null = null
  private sleeping = false
  private destroyed = false

  private readonly onSignalChange = (): void => {
    /* v8 ignore next -- listener detached on destroy */
    if (!this.destroyed) this.syncState()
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
    this.doc.addEventListener('visibilitychange', this.onSignalChange)

    const sessions = this.getSessions?.()
    if (sessions !== undefined && typeof sessions.currentProvideInfo.subscribe === 'function') {
      this.sessionUnsub = sessions.currentProvideInfo.subscribe(() => {
        this.syncState()
      })
    }

    if (typeof MutationObserver !== 'undefined') {
      this.observer = new MutationObserver(() => {
        /* v8 ignore next -- detached on destroy */
        if (!this.destroyed) this.syncState()
      })
      this.observer.observe(this.doc.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-phase', 'data-composer-stop', 'data-state', 'data-has-browser-hole'],
      })
      this.observer.observe(this.doc.documentElement, {
        attributes: true,
        attributeFilter: ['data-ag-cs-win-blur', 'data-ag-cs-wallpaper', 'data-has-browser-hole'],
      })
    }

    this.syncState()
  }

  /**
   * Update aura configuration from Prism settings.
   * @param next - Updated conversation aura configuration.
   */
  configure(next: ConvAuraConfig): void {
    this.config = next
    this.syncState()
  }

  /**
   * Read the current semantic aura phase (`idle`, `running`, `awaiting-decision`, `error-halted`, `long-task-complete`).
   * @returns Current semantic aura phase.
   */
  getPhase(): ConvAuraPhase {
    return this.phase
  }

  /**
   * Read whether the controller is currently in `0fps` idle sleep (`0x0` backing).
   * @returns `true` when sleeping at `0fps`.
   */
  isSleeping(): boolean {
    return this.sleeping
  }

  /**
   * Read whether `.ag-cs-conv-aura-host` is mounted in `[data-phase="active"]`.
   * @returns `true` when mounted in the live DOM.
   */
  isMounted(): boolean {
    return this.hostEl !== null && this.hostEl.isConnected
  }

  /**
   * Synchronize mount, semantic state transitions, geometry, and idle sleep.
   * @param nowMs - Current timestamp in milliseconds.
   */
  syncState(nowMs = Date.now()): void {
    /* v8 ignore next -- SSR/destroyed guard */
    if (this.destroyed || this.doc === undefined) return
    if (!this.isAllowed()) {
      this.unmount()
      return
    }
    const activeView = this.doc.querySelector<HTMLElement>('[data-phase="active"]')
    if (activeView === null) {
      this.unmount()
      return
    }

    this.ensureMounted(activeView)
    this.updateSize()
    this.evaluatePhase(nowMs)

    if (this.doc.hidden || this.doc.documentElement.getAttribute('data-ag-cs-win-blur') === '1') {
      this.enterIdleSleep()
      return
    }

    this.wake(nowMs)
  }

  /** Enter `0fps` idle sleep and reclaim canvas backing (`0x0`). */
  enterIdleSleep(): void {
    this.sleeping = true
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
    if (this.rafId !== 0 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId)
    }
    this.rafId = 0
    this.renderer?.reclaim()
  }

  /** Tear down observers, subscriptions, timers, and DOM nodes. */
  destroy(): void {
    this.destroyed = true
    this.observer?.disconnect()
    this.observer = null
    this.sessionUnsub?.()
    this.sessionUnsub = null
    this.doc?.removeEventListener('visibilitychange', this.onSignalChange)
    this.unmount()
  }

  private isAllowed(): boolean {
    if (!this.config.enabled || this.config.convRipple === 'off' || this.config.ambientMul <= 0) return false
    if (this.config.motionLevel === 'off') return false
    /* v8 ignore next -- SSR document guard */
    if (this.doc === undefined) return false
    if (this.doc.documentElement.getAttribute('data-has-browser-hole') === 'true') return false
    if (this.doc.body.getAttribute('data-has-browser-hole') === 'true') return false
    if (this.doc.querySelector('[data-has-browser-hole="true"]') !== null) return false
    if (this.doc.documentElement.getAttribute('data-ag-cs-wallpaper') === 'true') return false
    return true
  }

  private readSignals(): { running: boolean; awaiting: boolean; error: boolean } {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return { running: false, awaiting: false, error: false }
    let running = false
    let awaiting = false
    let error = false

    const sessions = this.getSessions?.()
    const info = sessions?.currentProvideInfo.getSnapshot()
    const sessionId = info?.sessionId as SessionId | undefined
    if (sessionId !== undefined && sessions !== undefined) {
      const scope = sessions.scope(sessionId)
      const face = scope !== undefined ? sessions.sessionOf(scope) : undefined
      const snap = face?.getSnapshot()
      if (snap !== undefined) {
        running = snap.running
        awaiting = snap.pending.length > 0
        error = snap.promptError !== null || snap.openError !== null
      }
    }

    if (!running && this.doc.querySelector('[data-composer-submit][data-composer-stop]') !== null) {
      running = true
    }
    if (!awaiting && this.doc.querySelector('[data-approval-key], [data-question-key], [data-plan-review-key]') !== null) {
      awaiting = true
    }
    if (!error && this.doc.querySelector('[data-state="error"]') !== null) {
      error = true
    }
    return { running, awaiting, error }
  }

  private evaluatePhase(nowMs: number): void {
    const { running, awaiting, error } = this.readSignals()
    let nextPhase: ConvAuraPhase = this.phase

    if (error && !running) {
      this.runningStartedAt = null
      nextPhase = 'error-halted'
    } else if (awaiting) {
      nextPhase = 'awaiting-decision'
    } else if (running) {
      if (this.runningStartedAt === null) {
        this.runningStartedAt = nowMs
      }
      nextPhase = 'running'
    } else if (this.phase === 'running') {
      /* v8 ignore next -- runningStartedAt initialized before entering running phase */
      const elapsed = this.runningStartedAt !== null ? nowMs - this.runningStartedAt : 0
      this.runningStartedAt = null
      nextPhase = elapsed >= CONV_AURA_LONG_TASK_MS ? 'long-task-complete' : 'idle'
    } else if (this.phase === 'awaiting-decision') {
      nextPhase = 'idle'
    }

    if (nextPhase !== this.phase) {
      this.phase = nextPhase
      this.phaseAtMs = nowMs
      this.hostEl?.setAttribute('data-aura-phase', nextPhase)
    }
  }

  private ensureMounted(activeRoot: HTMLElement): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return
    if (this.activeRoot === activeRoot && this.hostEl !== null && this.hostEl.isConnected) return

    this.unmount()
    this.activeRoot = activeRoot
    const host = this.doc.createElement('div')
    host.className = 'ag-cs-conv-aura-host'
    host.setAttribute('data-aura-phase', this.phase)
    host.setAttribute('aria-hidden', 'true')

    const canvas = this.doc.createElement('canvas')
    canvas.className = 'ag-cs-conv-glow'
    canvas.setAttribute('aria-hidden', 'true')

    host.appendChild(canvas)
    activeRoot.insertBefore(host, activeRoot.firstChild)

    this.hostEl = host
    this.renderer = createHorizonGlowRenderer(canvas)

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        /* v8 ignore next -- detached on unmount */
        if (!this.destroyed) this.updateSize()
      })
      this.resizeObserver.observe(activeRoot)
    }
  }

  private unmount(): void {
    this.enterIdleSleep()
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
    this.renderer?.dispose()
    this.renderer = null
    this.hostEl?.remove()
    this.hostEl = null
    this.activeRoot = null
    this.runningStartedAt = null
    this.phase = 'idle'
  }

  private updateSize(): void {
    if (this.activeRoot === null || this.renderer === null || this.sleeping) return
    const rect = this.activeRoot.getBoundingClientRect()
    const w = Math.max(1, Math.round(rect.width || 800))
    const h = Math.max(1, Math.round((rect.height || 600) * CONV_AURA_HEIGHT_RATIO))
    /* v8 ignore next -- SSR window fallback */
    const dpr = Math.min(1.5, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)
    this.renderer.resize(w, h, dpr)
  }

  private wake(nowMs: number): void {
    /* v8 ignore next -- guarded by syncState before calling wake */
    if (!this.isAllowed() || this.activeRoot === null) return
    const wasSleeping = this.sleeping
    this.sleeping = false
    if (wasSleeping) {
      this.updateSize()
    }
    this.drawOnce(nowMs)
    this.armIdleTimer()
    if (this.phase === 'running' && this.rafId === 0 && typeof requestAnimationFrame === 'function') {
      const step = (): void => {
        this.rafId = 0
        /* v8 ignore next -- cancelled on sleep/unmount/destroy */
        if (this.destroyed || this.sleeping || this.phase !== 'running' || !this.isAllowed()) return
        this.drawOnce(Date.now())
        this.rafId = requestAnimationFrame(step)
      }
      this.rafId = requestAnimationFrame(step)
    }
  }

  private drawOnce(nowMs: number): void {
    /* v8 ignore next -- renderer initialized in ensureMounted before wake */
    if (this.renderer === null) return
    const dark = this.config.colorScheme === 'dark'
    const optics = computeConvAuraOptics(
      this.phase,
      nowMs - this.phaseAtMs,
      dark,
      this.config.darkAuraStyle,
      this.config.darkAura,
      this.config.convRipple,
      this.config.ambientMul,
    )
    this.renderer.draw({
      timeSec: nowMs / 1000,
      dark,
      reach: optics.reach,
      strength: optics.strength,
      prism: optics.prism,
      surge: optics.surge,
      spectrumCode: resolveSpectrum(this.config.palette, this.config.accentTone),
      semanticCode: optics.semanticCode,
    })
  }

  private armIdleTimer(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer)
    if (this.phase === 'running' || this.phase === 'awaiting-decision') return
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null
      /* v8 ignore next -- cleared on destroy */
      if (!this.destroyed && this.phase !== 'running' && this.phase !== 'awaiting-decision') {
        this.enterIdleSleep()
      }
    }, CONV_AURA_IDLE_SLEEP_MS)
  }
}
