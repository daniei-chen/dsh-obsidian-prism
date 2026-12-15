/**
 * Conversation 32%-Height Horizon Aura Controller (`conv-aura-controller.ts`):
 * Mounts `.ag-cs-conv-aura-host` (`height: 32%` bottom of `[data-phase="active"]`),
 * coordinates `darkAuraStyle` (`prism` | `neon`), `darkAura` (`subtle` | `balanced` | `vivid`),
 * `convRipple`, and `ambientIntensity`, and drives the semantic afterglow state machine:
 * `idle`, `running`, `awaiting-decision`, `error-halted`, and `long-task-complete`
 * (`>= 15000ms` running duration completing cleanly) via `ctx.sessions` + DOM fallback,
 * with low-frequency focused idle motion in native balanced/quality modes,
 * `0fps` sleep on blur or performance/eco modes, and canvas VRAM reclamation.
 */

import type { ISessions, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type {
  PrismAccentTone,
  PrismConvRipple,
  PrismDarkAura,
  PrismDarkAuraStyle,
  PrismMotionLevel,
  PrismPalette,
  PrismTargetFps,
} from '../../shared/schema.ts'
import { PrismFrameClock, subscribePrismFrames, type PrismFrameSubscription } from './frame-clock.ts'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import { isTranscriptBodyChurn } from './mutation-scope.ts'
import {
  createHorizonGlowRenderer,
  type HorizonDrawParams,
  type HorizonGlowRenderer,
} from './ripple-engine.ts'
import type { HorizonSpectrumCode } from './horizon-shader.ts'
import upstreamConvAuraModule from './upstream-conv-aura.cjs'
import upstreamRippleCoreModule from './upstream-ripple-core.cjs'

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
  targetFps?: PrismTargetFps | undefined
}

interface NativeConvAuraInstance {
  host?: HTMLElement | null
  sleeping?: boolean
  phase?: string
  releaseBacking?: () => void
  isSleeping?: () => boolean
}

interface NativeConvAuraController {
  prime?: () => void
  sync?: () => void
  unmount?: () => void
  refreshTheme?: () => void
  getInstance?: () => NativeConvAuraInstance | null
  triggerStart?: () => void
  triggerLiftoffEbb?: (now: number) => void
}

interface NativeConvAuraFactory {
  computeConvAuraFrame: (phase: ConvAuraPhase, phaseAt: number, now: number, dark: boolean,
    wasRunning: boolean, tier: PrismDarkAura, warm: boolean) => {
      strength: number; reach: number; prism: number; surge: number; semantic: string
    }
  createConvAuraController?: (options: Record<string, unknown>) => NativeConvAuraController
}

const CONV_RIPPLE_MUL: Readonly<Record<PrismConvRipple, number>> = {
  off: 0,
  subtle: 0.72,
  medium: 1.0,
  full: 1.28,
}

function resolveSpectrum(palette: PrismPalette, accent: PrismAccentTone, dark: boolean, style: PrismDarkAuraStyle): HorizonSpectrumCode {
  if (accent === 'mono') return 5
  if (accent === 'amber') return 4
  if (accent === 'iris') return 3
  if (accent === 'cobalt') return 2
  if (palette === 'warm') return 1
  if (dark && style === 'neon') return 6
  return 0
}

/**
 * Compute shader optics for a semantic conversation aura phase.
 * @param phase - Current semantic aura phase.
 * @param phaseElapsedMs - Elapsed time in ms since entering `phase`.
 * @param dark - Whether the active theme is dark mode.
 * @param _style - Spectrum selection; both styles share upstream phase optics.
 * @param auraStrength - Aura intensity tier (`'subtle'`, `'balanced'`, or `'vivid'`).
 * @param convRipple - Conversation ripple intensity setting.
 * @param ambientMul - Normalized ambient multiplier in `[0, 1]`.
 * @param warm - Apply beta.10 warm-spectrum attenuation in dark mode.
 * @returns Computed shader optics parameters.
 */
export function computeConvAuraOptics(
  phase: ConvAuraPhase,
  phaseElapsedMs: number,
  dark: boolean,
  _style: PrismDarkAuraStyle,
  auraStrength: PrismDarkAura,
  convRipple: PrismConvRipple,
  ambientMul: number,
  warm = false,
): ConvAuraOptics {
  const scale = CONV_RIPPLE_MUL[convRipple] * Math.max(0, Math.min(1, ambientMul))
  const frame = (upstreamConvAuraModule as NativeConvAuraFactory).computeConvAuraFrame(
    phase, 0, phaseElapsedMs, dark, phase === 'running', auraStrength, warm,
  )
  return {
    strength: Math.min(1, frame.strength * scale),
    reach: frame.reach,
    prism: frame.prism,
    surge: frame.surge,
    semanticCode: frame.semantic === 'awaiting-decision' ? 1 : frame.semantic === 'error-halted' ? 2
      : frame.semantic === 'long-task-complete' ? 3 : 0,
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
  private domSubscription: PrismDomSubscription | null = null
  private browserVisibilityObserver: MutationObserver | null = null
  private browserVisibilityTargets = new Set<Element>()
  private browserSuppressed = false
  private resizeObserver: ResizeObserver | null = null
  private sessionUnsub: (() => void) | null = null
  private activeSessionId: string | undefined
  private frameSubscription: PrismFrameSubscription | undefined
  private readonly frameClock = new PrismFrameClock()
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private phase: ConvAuraPhase = 'idle'
  private phaseAtMs = Date.now()
  private runningStartedAt: number | null = null
  private sleeping = false
  private restingKey = ''
  private flowSec = 2.4
  private frameAtMs: number | null = null
  private destroyed = false
  private attached = false
  private nativeController: NativeConvAuraController | null = null

  private readonly onSignalChange = (): void => {
    /* v8 ignore next -- listener detached on destroy */
    if (!this.destroyed) this.syncState()
  }

  /**
   * @param doc - Target Document instance.
   * @param getSessions - Optional getter for DSH `ctx.sessions`.
   * @param observeDom - Shared owner subscription; standalone instances observe locally.
   * @param useNative - Use the upstream renderer and the native conversation seat.
   * @param getActiveSessionId - Native route selection while the host keeps outgoing views mounted.
   */
  /* v8 ignore next -- SSR default document guard */
  constructor(
    private readonly doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
    private readonly getSessions?: () => ISessions | undefined,
    private readonly observeDom?: PrismDomSubscribe,
    private readonly useNative = false,
    private readonly getActiveSessionId?: () => string | undefined,
    private readonly rippleWorker?: ReturnType<typeof import('./upstream-ripple-worker.cjs')>,
  ) {}

  /** Attach DOM observers and optional `ctx.sessions` subscription. */
  attach(): void {
    /* v8 ignore next -- SSR/destroyed guard */
    if (this.destroyed || this.attached || this.doc === undefined) return
    this.attached = true
    this.activeSessionId = this.getActiveSessionId?.()
    if (this.useNative) {
      this.nativeController = this.createNativeController()
      this.doc.addEventListener('visibilitychange', this.onSignalChange)

      const sessions = this.getSessions?.()
      if (sessions !== undefined && typeof sessions.currentProvideInfo.subscribe === 'function') {
        this.sessionUnsub = sessions.currentProvideInfo.subscribe(() => {
          this.nativeController?.sync?.()
        })
      }

      if (this.observeDom !== undefined || typeof MutationObserver !== 'undefined') {
        const subscribe = this.observeDom ?? createPrismDomObserver(this.doc).subscribe
        this.domSubscription = subscribe([
          { target: this.doc.body, options: {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['data-phase', 'data-content-phase', 'data-conversation-session', 'data-conversation-content', 'data-conversation-region', 'data-composer-stop', 'aria-busy', 'aria-hidden', 'hidden', 'data-state', 'data-has-browser-hole', 'data-has-drawer-browser-hole', 'data-sidebar-right-open', 'data-sidebar-right-panel', 'data-sidebar-right-session', 'data-sidebar-browser-frame'],
          } },
          { target: this.doc.documentElement, options: {
            attributes: true,
            attributeFilter: ['data-prism-motion-occluded', 'data-ag-cs-wallpaper', 'data-prism-wallpaper-bottom-aura', 'data-prism-wallpaper-peek', 'data-ag-prism-wp-peek', 'data-ag-wp-admire', 'data-ag-wp-bottom-aura', 'data-has-browser-hole', 'data-has-drawer-browser-hole', 'data-sidebar-right-open', 'data-sidebar-right-panel', 'data-sidebar-right-session', 'data-sidebar-browser-frame', 'data-ag-cs-motion', 'data-ag-cs-ambient', 'data-ag-cs-perf-mode'],
          } },
        ], (records) => {
          /* v8 ignore next -- detached on destroy */
          if (!this.destroyed && !records.every(isTranscriptBodyChurn)) {
            this.refreshFullscreenBrowserVisibility()
            this.nativeController?.sync?.()
          }
        })
      }

      this.refreshFullscreenBrowserVisibility()

      this.nativeController.prime?.()
      this.nativeController.sync?.()
      return
    }
    this.doc.addEventListener('visibilitychange', this.onSignalChange)

    const sessions = this.getSessions?.()
    if (sessions !== undefined && typeof sessions.currentProvideInfo.subscribe === 'function') {
      this.sessionUnsub = sessions.currentProvideInfo.subscribe(() => {
        this.syncState()
      })
    }

    if (this.observeDom !== undefined || typeof MutationObserver !== 'undefined') {
      const subscribe = this.observeDom ?? createPrismDomObserver(this.doc).subscribe
      this.domSubscription = subscribe([
        { target: this.doc.body, options: {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['data-phase', 'data-composer-stop', 'data-state', 'aria-hidden', 'hidden', 'data-has-browser-hole', 'data-has-drawer-browser-hole', 'data-sidebar-right-open', 'data-sidebar-right-panel', 'data-sidebar-right-session', 'data-sidebar-browser-frame'],
        } },
        { target: this.doc.documentElement, options: {
          attributes: true,
          attributeFilter: ['data-prism-motion-occluded', 'data-ag-cs-wallpaper', 'data-prism-wallpaper-bottom-aura', 'data-prism-wallpaper-peek', 'data-ag-prism-wp-peek', 'data-ag-wp-admire', 'data-ag-wp-bottom-aura', 'data-has-browser-hole', 'data-has-drawer-browser-hole', 'data-sidebar-right-open', 'data-sidebar-right-panel', 'data-sidebar-right-session', 'data-sidebar-browser-frame'],
        } },
      ], (records) => {
        /* v8 ignore next -- detached on destroy */
        if (!this.destroyed && !records.every(isTranscriptBodyChurn)) {
          this.refreshFullscreenBrowserVisibility()
          this.syncState()
        }
      })
    }

    this.refreshFullscreenBrowserVisibility()
    this.syncState()
  }

  /** The current store can change its key before the next conversation DOM exists. */
  syncActiveSession(): void {
    if (this.destroyed || !this.attached) return
    const next = this.getActiveSessionId?.()
    if (next === this.activeSessionId) return
    this.activeSessionId = next
    this.refreshFullscreenBrowserVisibility()
    this.syncState()
  }

  private refreshFullscreenBrowserVisibility(): void {
    if (this.doc === undefined || typeof MutationObserver === 'undefined') return
    const targets = new Set<Element>()
    this.browserSuppressed = this.nativeBrowserFullscreen(targets)
    if (targets.size === this.browserVisibilityTargets.size
      && [...targets].every(target => this.browserVisibilityTargets.has(target))) return
    this.browserVisibilityTargets = targets
    this.browserVisibilityObserver?.disconnect()
    if (!targets.size) return
    // Only a change of suppression warrants a sync. The shared observer handles
    // structure and visibility attributes, never document-wide class/style.
    this.browserVisibilityObserver ??= new MutationObserver(() => {
      if (this.destroyed) return
      const suppressed = this.nativeBrowserFullscreen()
      if (suppressed === this.browserSuppressed) return
      this.browserSuppressed = suppressed
      this.syncState()
    })
    for (const target of targets) this.browserVisibilityObserver.observe(target, {
      attributes: true, attributeFilter: ['class', 'style'],
    })
  }

  /**
   * Update aura configuration from Prism settings.
   * @param next - Updated conversation aura configuration.
   */
  configure(next: ConvAuraConfig): void {
    this.config = next
    if (this.useNative) {
      this.nativeController?.refreshTheme?.()
      this.nativeController?.sync?.()
      return
    }
    this.syncState()
  }

  /**
   * Read the current semantic aura phase (`idle`, `running`, `awaiting-decision`, `error-halted`, `long-task-complete`).
   * @returns Current semantic aura phase.
   */
  getPhase(): ConvAuraPhase {
    if (this.useNative) {
      const phase = this.nativeController?.getInstance?.()?.phase
      if (phase === 'running') return 'running'
      if (phase === 'awaiting-decision') return 'awaiting-decision'
      if (phase === 'error-halted') return 'error-halted'
      if (phase === 'long-task-complete') return 'long-task-complete'
      return 'idle'
    }
    return this.phase
  }

  /** Forward the upstream start pulse after native input submission. */
  triggerStart(): void {
    this.nativeController?.sync?.()
    this.nativeController?.triggerStart?.()
  }

  /**
   * Forward the upstream home-to-conversation ebb.
   * @param now - Monotonic animation time.
   */
  triggerLiftoffEbb(now: number): void {
    this.nativeController?.sync?.()
    this.nativeController?.triggerLiftoffEbb?.(now)
  }

  /**
   * Read whether the controller is currently in `0fps` idle sleep (`0x0` backing).
   * @returns `true` when sleeping at `0fps`.
   */
  isSleeping(): boolean {
    if (this.useNative) {
      const instance = this.nativeController?.getInstance?.()
      return instance?.sleeping === true || instance?.isSleeping?.() === true
    }
    return this.sleeping
  }

  /**
   * Read whether `.ag-cs-conv-aura-host` is mounted in `[data-phase="active"]`.
   * @returns `true` when mounted in the live DOM.
   */
  isMounted(): boolean {
    if (this.useNative) return this.nativeController?.getInstance?.()?.host?.isConnected === true
    return this.hostEl !== null && this.hostEl.isConnected
  }

  /**
   * Synchronize mount, semantic state transitions, geometry, and idle sleep.
   * @param nowMs - Current timestamp in milliseconds.
   */
  syncState(nowMs = Date.now()): void {
    if (this.useNative) {
      this.nativeController?.sync?.()
      return
    }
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

    if (this.shouldSleep()) {
      this.enterIdleSleep()
      return
    }

    this.wake(nowMs)
  }

  /** Reclaim canvas backing at `0fps`, retaining a static horizon only while visible and enabled. */
  enterIdleSleep(): void {
    if (this.useNative) {
      this.nativeController?.getInstance?.()?.releaseBacking?.()
      return
    }
    this.stopFrames()
    if (this.hostEl === null) return
    if (this.isSuspended() || !this.isAllowed()) {
      this.renderer?.reclaim()
      this.clearRestingHorizon()
      return
    }
    const frame = this.frameParams(Date.now(), true)
    const key = JSON.stringify({ ...frame, timeSec: 0 })
    if (key === this.restingKey && this.hostEl.style.backgroundImage) return
    this.sleeping = false
    this.updateSize()
    const image = this.renderer?.snapshot(frame)
    this.renderer?.reclaim()
    this.sleeping = true
    if (!image) {
      this.clearRestingHorizon()
      return
    }
    this.restingKey = key
    this.hostEl.style.backgroundImage = `url("${image}")`
    this.activeRoot?.style.setProperty('--ag-cs-conv-resting-image', this.hostEl.style.backgroundImage)
    this.updateRestingSize()
  }

  private stopFrames(): void {
    this.frameClock.reset()
    this.sleeping = true
    this.frameAtMs = null
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
    this.frameSubscription?.stop()
    this.frameSubscription = undefined
  }

  private clearRestingHorizon(): void {
    this.restingKey = ''
    this.hostEl?.style.removeProperty('background-image')
    this.activeRoot?.style.removeProperty('--ag-cs-conv-resting-image')
    this.activeRoot?.style.removeProperty('--ag-cs-conv-resting-size')
  }

  private updateRestingSize(): void {
    if (this.activeRoot === null) return
    const rect = this.activeRoot.getBoundingClientRect()
    this.activeRoot.style.setProperty('--ag-cs-conv-resting-size', `${rect.width}px ${rect.height * CONV_AURA_HEIGHT_RATIO}px`)
  }

  /** Tear down observers, subscriptions, timers, and DOM nodes. */
  destroy(): void {
    this.destroyed = true
    this.domSubscription?.unsubscribe()
    this.domSubscription = null
    this.browserVisibilityObserver?.disconnect()
    this.browserVisibilityObserver = null
    this.browserVisibilityTargets.clear()
    this.sessionUnsub?.()
    this.sessionUnsub = null
    this.doc?.removeEventListener('visibilitychange', this.onSignalChange)
    if (this.useNative) {
      this.nativeController?.unmount?.()
      this.nativeController = null
      return
    }
    this.unmount()
  }

  // Both renderers must stop painting when wallpaper hides the aura. CSS alone
  // hides its canvas but leaves an active Worker and its backing store running.
  private wallpaperAllowsAura(root: HTMLElement): boolean {
    return root.getAttribute('data-ag-cs-wallpaper') !== 'true'
      || (root.getAttribute('data-prism-wallpaper-bottom-aura') === 'true'
        && root.getAttribute('data-ag-wp-bottom-aura') !== '0'
        && !root.hasAttribute('data-prism-wallpaper-peek')
        && root.getAttribute('data-ag-prism-wp-peek') !== '1'
        && root.getAttribute('data-ag-wp-admire') !== '1')
  }

  private nativeBrowserFullscreen(targets?: Set<Element>): boolean {
    const activeSession = this.getActiveSessionId?.()
    const visible = (element: HTMLElement): boolean => {
      if (element.closest('[hidden], [aria-hidden="true"]')) return false
      if (typeof element.checkVisibility === 'function') {
        return element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      }
      for (let node: HTMLElement | null = element; node; node = node.parentElement) {
        const style = this.doc?.defaultView?.getComputedStyle(node)
        if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse' || style?.opacity === '0') return false
      }
      return true
    }
    let suppressed = false
    for (const panel of this.doc?.querySelectorAll<HTMLElement>('[data-sidebar-right-panel="fullscreen"][data-sidebar-right-open]') ?? []) {
      if (activeSession !== undefined && panel.getAttribute('data-sidebar-right-session') !== activeSession) continue
      for (const frame of panel.querySelectorAll<HTMLElement>('iframe[data-sidebar-browser-frame], webview[data-sidebar-browser-frame]')) {
        if (targets) {
          targets.add(panel)
          for (let node: HTMLElement | null = frame; node && node !== panel; node = node.parentElement) targets.add(node)
        }
        suppressed ||= visible(frame)
        if (suppressed && !targets) return true
      }
    }
    return suppressed
  }

  private createNativeController(): NativeConvAuraController {
    const factory = (upstreamConvAuraModule as NativeConvAuraFactory).createConvAuraController
    if (factory === undefined) return {}
    const config = () => this.config
    const isNativePrismMotionEnabled = (): boolean => {
      const root = this.doc?.documentElement
      const ambient = root?.getAttribute('data-ag-cs-ambient')
      return root?.getAttribute('data-ag-cs-style') === '1'
        && this.wallpaperAllowsAura(root)
        && !this.doc?.querySelector('[data-has-browser-hole="true"], [data-has-drawer-browser-hole="true"]')
        && !this.nativeBrowserFullscreen()
        && root.getAttribute('data-ag-cs-motion') !== 'off'
        && ambient !== '0'
        && ambient !== '0.0'
    }
    return factory({
      isDestroyed: () => this.destroyed,
      isHomeRippleEnabled: isNativePrismMotionEnabled,
      isMotionStandardOrUltra: () => !config().osReducedMotion && (config().motionLevel === 'standard' || config().motionLevel === 'ultra'),
      isDarkTheme: () => config().colorScheme === 'dark',
      getMinFrameGapMs: () => {
        const targetFps = config().targetFps
        return targetFps === undefined || targetFps === 'native' ? 0 : 1000 / Number(targetFps)
      },
      getAmbientIntensity: () => config().ambientMul,
      getSpectrumMode: () => {
        const next = config()
        if (next.accentTone !== 'follow') return next.accentTone
        return next.palette === 'warm' ? 'warm' : 'default'
      },
      isWindowFocused: () => !this.isSuspended(),
      conversationViewSelector: '[data-conversation-content][data-content-phase="active"]',
      getActiveSessionId: this.getActiveSessionId,
      getSeatParent: (view: HTMLElement) => view.closest('[data-prism-conversation-surface]') ?? view.parentElement,
      rippleCore: upstreamRippleCoreModule,
      rippleWorker: this.rippleWorker,
      setAttrIfChanged: (element: Element, name: string, value: string) => {
        if (element.getAttribute(name) !== value) element.setAttribute(name, value)
      },
      runGuardedMut: (fn: () => void) => { try { fn() } catch {} },
    })
  }

  private isAllowed(): boolean {
    // The upstream aura is not gated by the ripple setting: `app.js` renders it with
    // `data-dormant` set only for the home view, the settings scene and the M3 lab, and the
    // live Antigravity page carries no `data-ag-cs-conv-ripple` attribute while its aura is
    // mounted. Tying this to `convRipple` hid the horizon glow for every user on the default
    // `off` ripple.
    if (!this.config.enabled || this.config.ambientMul <= 0) return false
    if (this.config.motionLevel === 'off') return false
    /* v8 ignore next -- SSR document guard */
    if (this.doc === undefined) return false
    if (this.doc.querySelector('[data-has-browser-hole="true"], [data-has-drawer-browser-hole="true"]') !== null) return false
    if (this.nativeBrowserFullscreen()) return false
    return this.wallpaperAllowsAura(this.doc.documentElement)
  }

  private shouldSleep(): boolean {
    return this.config.osReducedMotion || this.isSuspended()
  }

  private isSuspended(): boolean {
    return this.doc?.hidden === true
      || this.doc?.documentElement.getAttribute('data-prism-motion-occluded') === '1'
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
    this.stopFrames()
    this.clearRestingHorizon()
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
    if (this.activeRoot === null || this.renderer === null) return
    if (this.sleeping) {
      if (this.hostEl?.style.backgroundImage) this.updateRestingSize()
      return
    }
    const rect = this.activeRoot.getBoundingClientRect()
    const w = Math.max(1, Math.round(rect.width || 800))
    const h = Math.max(1, Math.round((rect.height || 600) * CONV_AURA_HEIGHT_RATIO))
    const dpr = Math.max(0.5, Math.min(1.35, (this.doc?.defaultView?.devicePixelRatio || 1) * 0.5))
    this.renderer.resize(w, h, dpr)
  }

  private wake(nowMs: number): void {
    /* v8 ignore next -- guarded by syncState before calling wake */
    if (!this.isAllowed() || this.activeRoot === null) return
    const wasSleeping = this.sleeping
    this.sleeping = false
    this.clearRestingHorizon()
    if (wasSleeping) {
      this.updateSize()
    }
    const view = this.doc?.defaultView
    if (this.phase !== 'running') {
      this.frameSubscription?.stop()
      this.frameSubscription = undefined
    }
    if (this.phase !== 'running' || this.frameClock.take(view?.performance.now() ?? nowMs, this.config.targetFps) !== null) {
      this.drawOnce(nowMs)
    }
    this.armIdleTimer()
    if (this.phase === 'running' && view !== null && view !== undefined && !this.frameSubscription?.active) {
      this.frameSubscription = subscribePrismFrames(view, {
        clock: this.frameClock,
        targetFps: () => this.config.targetFps,
        onFrame: () => {
          if (this.destroyed || this.sleeping || this.phase !== 'running' || !this.isAllowed() || this.shouldSleep()) {
            this.enterIdleSleep()
            return false
          }
          this.drawOnce(Date.now())
          return true
        },
      })
    }
  }

  private frameParams(nowMs: number, still: boolean): HorizonDrawParams {
    const dark = this.config.colorScheme === 'dark'
    const optics = computeConvAuraOptics(
      this.phase,
      still ? 0 : nowMs - this.phaseAtMs,
      dark,
      this.config.darkAuraStyle,
      this.config.darkAura,
      // The ripple setting scales the character-matrix ripple, not this horizon glow. Passing
      // it through here multiplied the aura to zero whenever ripple was `off`, which is the
      // default, so the glow never appeared. Intensity comes from `ambientMul` and `darkAura`.
      'medium',
      this.config.ambientMul,
      this.config.palette === 'warm' && this.config.accentTone === 'follow',
    )
    const speed = this.phase === 'running' ? 1.45 : 0.72
    if (!still && this.frameAtMs !== null) this.flowSec += Math.max(0, Math.min(0.35, (nowMs - this.frameAtMs) / 1000)) * speed
    this.frameAtMs = still ? null : nowMs
    return {
      timeSec: 12 + this.flowSec,
      dark,
      reach: optics.reach,
      strength: optics.strength,
      prism: optics.prism,
      surge: optics.surge,
      spectrumCode: resolveSpectrum(this.config.palette, this.config.accentTone, dark, this.config.darkAuraStyle),
      semanticCode: optics.semanticCode,
      speed,
      still,
    }
  }

  private drawOnce(nowMs: number): void {
    this.renderer?.draw(this.frameParams(nowMs, false))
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
