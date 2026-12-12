/**
 * Home ASCII Matrix Ripple & Brand Horizon Glow Host (`home-ripple-controller.ts`):
 * Mounts `.ag-cs-ripple-host` inside `[data-phase="hero"]`, computes calm exclusion
 * zones inside the input card and optional dashboard, reacts to `pointermove` skimmer &
 * `pointerdown` ripple pulses, retains a static frame after `1200ms` of quiet
 * while reclaiming canvas backing, and suppresses rendering when
 * both `homeRipple` and `homeGlow` are false, `motionLevel === 'off'`, browser holes,
 * or custom wallpaper (`data-ag-cs-wallpaper="true"`) is active.
 */

import type { ISessions, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { PrismAccentTone, PrismConvRipple, PrismMotionLevel, PrismPalette, PrismTargetFps } from '../../shared/schema.ts'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import { isTranscriptBodyChurn } from './mutation-scope.ts'
import { PrismFrameClock, subscribePrismFrames, type PrismFrameSubscription } from './frame-clock.ts'
import {
  createGlyphMatrixRenderer,
  createHorizonGlowRenderer,
  createWaveField,
  RIPPLE_CONFIG,
  type CalmRect,
  type GlyphMatrixRenderer,
  type HorizonGlowRenderer,
  type MatrixDrawOptions,
  type SpectrumCode,
  type WaveField,
} from './ripple-engine.ts'
import upstreamHomeRippleModule from './upstream-home-ripple-host.cjs'
import upstreamRippleCoreModule from './upstream-ripple-core.cjs'

/** Inactivity duration (ms) before entering `0fps` sleep & `0x0` VRAM reclamation. */
export const HOME_RIPPLE_IDLE_SLEEP_MS = 1200

/** Runtime configuration for {@link HomeRippleController}. */
export interface HomeRippleConfig {
  enabled: boolean
  homeRipple: boolean
  homeGlow: boolean
  motionLevel: PrismMotionLevel
  osReducedMotion: boolean
  colorScheme: 'dark' | 'light'
  palette: PrismPalette
  accentTone: PrismAccentTone
  ambientMul: number
  convRipple?: PrismConvRipple
  targetFps?: PrismTargetFps | undefined
}

interface NativeRippleMount {
  sleeping?: boolean
  host?: HTMLElement | null
}

interface NativeRippleController {
  sync?: () => void
  park?: (on?: boolean) => void
  unmount?: () => void
  refreshTheme?: () => void
  getMount?: () => NativeRippleMount | null
  triggerLiftoffBurst?: (rect: DOMRect | null) => void
  triggerTideSwell?: () => void
}

interface NativeRippleFactory {
  createHomeRippleController?: (options: Record<string, unknown>) => NativeRippleController
}

function resolveSpectrumCode(palette: PrismPalette, accent: PrismAccentTone): SpectrumCode {
  if (accent === 'mono') return 5
  if (accent === 'amber') return 4
  if (accent === 'iris') return 3
  if (accent === 'cobalt') return 2
  if (palette === 'warm') return 1
  return 0
}

/** Manages the Home Hero ASCII Matrix Ripple & Horizon Glow host lifecycle. */
export class HomeRippleController {
  private config: HomeRippleConfig = {
    enabled: true,
    homeRipple: true,
    homeGlow: true,
    motionLevel: 'ultra',
    osReducedMotion: false,
    colorScheme: 'dark',
    palette: 'obsidian',
    accentTone: 'follow',
    ambientMul: 1,
    convRipple: 'off',
  }

  private heroRoot: HTMLElement | null = null
  private hostEl: HTMLDivElement | null = null
  private glowRenderer: HorizonGlowRenderer | null = null
  private matrixRenderer: GlyphMatrixRenderer | null = null
  private waves: WaveField | null = null
  private width = 0
  private height = 0
  private dpr = 1
  private calmGeometry = ''
  private restingPaint: string | null = null
  private domSubscription: PrismDomSubscription | null = null
  private resizeObserver: ResizeObserver | null = null
  private frameSubscription: PrismFrameSubscription | undefined
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private sleeping = false
  private destroyed = false
  private attached = false
  private readonly frameClock = new PrismFrameClock()
  private flowSec = 2.4
  private frameAtMs: number | null = null
  private lastPointerX = 0
  private lastPointerY = 0
  private lastPointerAtMs = 0
  private pointerEnteredAtMs = 0
  private hasLastPointer = false
  private nativeController: NativeRippleController | null = null

  private readonly onPointerMove = (e: PointerEvent): void => {
    /* v8 ignore next -- detached on unmount/destroy */
    if (this.destroyed || !this.isAllowed() || this.motionSuspended() || this.heroRoot === null) return
    const rect = this.heroRoot.getBoundingClientRect()
    const lx = e.clientX - rect.left
    const ly = e.clientY - rect.top
    const vx = this.hasLastPointer ? lx - this.lastPointerX : 0
    const vy = this.hasLastPointer ? ly - this.lastPointerY : 0
    const nowMs = Date.now()
    if (!this.hasLastPointer) this.pointerEnteredAtMs = nowMs
    this.lastPointerX = lx
    this.lastPointerY = ly
    this.lastPointerAtMs = nowMs
    this.hasLastPointer = true
    this.wake()
    this.waves?.skimmer(lx, ly, vx, vy)
  }

  private readonly onPointerLeave = (): void => {
    this.hasLastPointer = false
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    /* v8 ignore next -- detached on unmount/destroy */
    if (this.destroyed || this.heroRoot === null || !this.isAllowed() || this.motionSuspended()) return
    const rect = this.heroRoot.getBoundingClientRect()
    this.wake()
    this.waves?.disturb(e.clientX - rect.left, e.clientY - rect.top, 1.4)
  }

  private readonly onVisibilityOrAttr = (): void => {
    /* v8 ignore next -- listener detached on destroy */
    if (this.destroyed) return
    this.syncMount()
  }

  /**
   * @param doc - Target Document instance.
   * @param observeDom - Shared owner subscription; standalone instances observe locally.
   */
  /* v8 ignore next -- SSR default document guard */
  constructor(
    private readonly doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
    private readonly observeDom?: PrismDomSubscribe,
    private readonly getSessions?: () => ISessions | undefined,
    private readonly useNative = false,
    private readonly rippleWorker?: ReturnType<typeof import('./upstream-ripple-worker.cjs')>,
  ) {}

  /** Attach DOM observers and mount if hero phase is visible. */
  attach(): void {
    /* v8 ignore next -- SSR/destroyed guard */
    if (this.destroyed || this.attached || this.doc === undefined) return
    this.attached = true
    if (this.useNative) {
      this.nativeController = this.createNativeController()
      this.doc.addEventListener('visibilitychange', this.onVisibilityOrAttr)
      if (this.observeDom !== undefined || typeof MutationObserver !== 'undefined') {
        const subscribe = this.observeDom ?? createPrismDomObserver(this.doc).subscribe
        this.domSubscription = subscribe([
          { target: this.doc.body, options: {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['data-phase', 'data-content-phase', 'data-conversation-content', 'data-has-browser-hole', 'data-has-drawer-browser-hole'],
          } },
          { target: this.doc.documentElement, options: {
            attributes: true,
            attributeFilter: ['data-prism-motion-occluded', 'data-ag-cs-wallpaper', 'data-has-browser-hole', 'data-has-drawer-browser-hole', 'data-ag-cs-motion', 'data-ag-cs-ambient'],
          } },
        ], (records) => {
          /* v8 ignore next -- detached on destroy */
          if (!this.destroyed && !records.every(isTranscriptBodyChurn)) this.nativeController?.sync?.()
        })
      }
      this.nativeController.sync?.()
      return
    }
    this.doc.addEventListener('visibilitychange', this.onVisibilityOrAttr)
    if (this.observeDom !== undefined || typeof MutationObserver !== 'undefined') {
      const subscribe = this.observeDom ?? createPrismDomObserver(this.doc).subscribe
      this.domSubscription = subscribe([
        { target: this.doc.body, options: {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['data-phase', 'data-has-browser-hole', 'data-has-drawer-browser-hole'],
        } },
        { target: this.doc.documentElement, options: {
          attributes: true,
          attributeFilter: ['data-prism-motion-occluded', 'data-ag-cs-wallpaper', 'data-has-browser-hole', 'data-has-drawer-browser-hole'],
        } },
      ], (records) => {
        /* v8 ignore next -- detached on destroy */
        if (!this.destroyed && !records.every(isTranscriptBodyChurn)) this.syncMount()
      })
    }
    this.syncMount()
  }

  /**
   * Update ripple configuration from Prism settings.
   * @param next - Updated home ripple configuration.
   */
  configure(next: HomeRippleConfig): void {
    const previous = this.config
    if (previous.homeRipple !== next.homeRipple || previous.homeGlow !== next.homeGlow) this.unmount()
    if (previous.colorScheme !== next.colorScheme || previous.palette !== next.palette
      || previous.accentTone !== next.accentTone || previous.ambientMul !== next.ambientMul) {
      this.restingPaint = null
    }
    this.config = next
    if (this.useNative) {
      if (previous.colorScheme !== next.colorScheme || previous.palette !== next.palette
        || previous.accentTone !== next.accentTone || previous.ambientMul !== next.ambientMul) {
        this.nativeController?.refreshTheme?.()
      }
      this.nativeController?.sync?.()
      return
    }
    this.syncMount()
    if (previous.osReducedMotion && !next.osReducedMotion && this.isMounted()) this.wake()
  }

  /**
   * Read whether the controller is currently in `0fps` idle sleep (`0x0` backing).
   * @returns `true` when sleeping at `0fps`.
   */
  isSleeping(): boolean {
    if (this.useNative) return this.nativeController?.getMount?.()?.sleeping === true
    return this.sleeping
  }

  /**
   * Read whether `.ag-cs-ripple-host` is currently mounted in `[data-phase="hero"]`.
   * @returns `true` when mounted in the live DOM.
   */
  isMounted(): boolean {
    if (this.useNative) {
      const mount = this.nativeController?.getMount?.()
      return mount?.host?.isConnected === true
    }
    return this.hostEl !== null && this.hostEl.isConnected
  }

  /**
   * Forward the upstream home-send ripple using the sampled input geometry.
   * @param rect - Input card bounds.
   */
  triggerLiftoffBurst(rect: DOMRect | null): void {
    this.nativeController?.triggerLiftoffBurst?.(rect)
  }

  /** Forward the upstream new-conversation tide without substituting its timing. */
  triggerTideSwell(): void {
    this.nativeController?.sync?.()
    this.nativeController?.triggerTideSwell?.()
  }

  /** Synchronize mount, suppression checks, geometry, and animation state. */
  syncMount(): void {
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
    const hero = this.doc.querySelector<HTMLElement>('[data-phase="hero"]')
    if (hero === null) {
      this.unmount()
      return
    }
    this.ensureMounted(hero)
    this.updateSizeAndCalmZones()
    if (this.hiddenOrBlurred()) {
      this.restingPaint = null
      this.hostEl?.style.removeProperty('background-image')
      this.enterIdleSleep()
      return
    }
    if (this.config.osReducedMotion || (this.sleeping && this.restingPaint !== null)) {
      this.rest()
    } else if (!this.frameSubscription?.active) {
      this.wake()
    }
  }

  /** Enter `0fps` idle sleep and reclaim GPU/canvas backing (`0x0`). */
  enterIdleSleep(): void {
    if (this.useNative) {
      this.nativeController?.park?.(true)
      return
    }
    this.hasLastPointer = false
    this.frameAtMs = null
    this.frameClock.reset()
    this.sleeping = true
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
    this.frameSubscription?.stop()
    this.frameSubscription = undefined
    this.reclaimBacking()
  }

  private reclaimBacking(): void {
    this.glowRenderer?.reclaim()
    this.matrixRenderer?.reclaim()
    for (const canvas of this.hostEl?.querySelectorAll('canvas') ?? []) {
      if (canvas.width !== 0) canvas.width = 0
      if (canvas.height !== 0) canvas.height = 0
    }
  }

  /** Detach all listeners, observers, timers, and DOM nodes cleanly. */
  destroy(): void {
    this.destroyed = true
    this.domSubscription?.unsubscribe()
    this.domSubscription = null
    this.doc?.removeEventListener('visibilitychange', this.onVisibilityOrAttr)
    if (this.useNative) {
      this.nativeController?.unmount?.()
      this.nativeController = null
      return
    }
    this.unmount()
  }

  private createNativeController(): NativeRippleController {
    const factory = (upstreamHomeRippleModule as NativeRippleFactory).createHomeRippleController
    if (factory === undefined) return {}
    const config = () => this.config
    const isNativePrismMotionEnabled = (): boolean => {
      const root = this.doc?.documentElement
      const ambient = root?.getAttribute('data-ag-cs-ambient')
      return root?.getAttribute('data-ag-cs-style') === '1'
        && root.getAttribute('data-ag-cs-motion') !== 'off'
        && root.getAttribute('data-ag-cs-wallpaper') !== 'true'
        && ambient !== '0'
        && ambient !== '0.0'
    }
    const isConvRunning = (): boolean => {
      const sessions = this.getSessions?.()
      const info = sessions?.currentProvideInfo.getSnapshot()
      const sessionId = info?.sessionId
      if (sessionId !== undefined && sessions !== undefined) {
        const scope = sessions.scope(sessionId as SessionId)
        const face = scope !== undefined ? sessions.sessionOf(scope) : undefined
        if (face?.getSnapshot().running === true) return true
      }
      return this.doc?.querySelector(
        '[data-composer-submit][data-composer-stop], [data-testid="input-cancel-button"], [data-testid="stop-button"]',
      ) !== null
    }
    return factory({
      rippleCore: upstreamRippleCoreModule,
      rippleWorker: this.rippleWorker,
      isDestroyed: () => this.destroyed,
      isAllowed: () => {
        const next = config()
        return next.homeRipple && next.enabled && next.motionLevel !== 'off' && next.ambientMul > 0 && isNativePrismMotionEnabled()
      },
      isGlowAllowed: () => {
        const next = config()
        return next.homeGlow && next.enabled && next.ambientMul > 0 && isNativePrismMotionEnabled()
      },
      isConvAllowed: () => config().convRipple !== 'off' && isNativePrismMotionEnabled(),
      getConvLevel: () => config().convRipple ?? 'off',
      isConvRunning,
      isDarkTheme: () => config().colorScheme === 'dark',
      motionReduced: () => config().osReducedMotion || config().motionLevel === 'off',
      getMinFrameGapMs: () => {
        const targetFps = config().targetFps
        return targetFps === undefined || targetFps === 'native' ? 0 : 1000 / Number(targetFps)
      },
      getAmbientIntensity: () => config().ambientMul,
      getAccentTone: () => config().accentTone,
      conversationViewSelector: '[data-conversation-content][data-content-phase="active"]',
      homeRootSelector: '[data-phase="hero"]',
      setAttrIfChanged: (element: Element, name: string, value: string) => {
        if (element.getAttribute(name) !== value) element.setAttribute(name, value)
      },
      onPointerPressMascot: () => undefined,
    })
  }

  private isAllowed(): boolean {
    if (!this.config.enabled || (!this.config.homeRipple && !this.config.homeGlow) || this.config.ambientMul <= 0) return false
    if (this.config.motionLevel === 'off') return false
    /* v8 ignore next -- SSR document guard */
    if (this.doc === undefined) return false
    if (this.doc.documentElement.getAttribute('data-has-browser-hole') === 'true') return false
    if (this.doc.body.getAttribute('data-has-browser-hole') === 'true') return false
    if (this.doc.querySelector('[data-has-browser-hole="true"], [data-has-drawer-browser-hole="true"]') !== null) return false
    if (this.doc.documentElement.getAttribute('data-ag-cs-wallpaper') === 'true') return false
    return true
  }

  private hiddenOrBlurred(): boolean {
    return this.doc?.hidden === true
      || this.doc?.documentElement.getAttribute('data-prism-motion-occluded') === '1'
  }

  private motionSuspended(): boolean {
    return this.config.osReducedMotion || this.hiddenOrBlurred()
  }

  private ensureMounted(hero: HTMLElement): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return
    if (this.heroRoot === hero && this.hostEl !== null && this.hostEl.isConnected) return

    this.unmount()
    this.heroRoot = hero
    const host = this.doc.createElement('div')
    host.className = 'ag-cs-ripple-host'
    host.setAttribute('data-ripple-mode', 'home')
    host.setAttribute('aria-hidden', 'true')

    hero.insertBefore(host, hero.firstChild)
    this.hostEl = host
    if (this.config.homeGlow) {
      const glow = this.doc.createElement('canvas')
      glow.className = 'ag-cs-brand-glow'
      glow.setAttribute('data-testid', 'onboarding-brand-glow')
      glow.setAttribute('aria-hidden', 'true')
      host.append(glow)
      this.glowRenderer = createHorizonGlowRenderer(glow)
    }
    if (this.config.homeRipple) {
      const matrix = this.doc.createElement('canvas')
      matrix.className = 'ag-cs-ripple-canvas'
      matrix.setAttribute('aria-hidden', 'true')
      host.append(matrix)
      this.matrixRenderer = createGlyphMatrixRenderer(matrix)
    }

    hero.addEventListener('pointermove', this.onPointerMove, { passive: true })
    hero.addEventListener('pointerdown', this.onPointerDown, { passive: true })
    hero.addEventListener('pointerleave', this.onPointerLeave, { passive: true })

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        /* v8 ignore next -- detached on unmount */
        if (!this.destroyed) this.syncMount()
      })
      this.resizeObserver.observe(hero)
    }
  }

  private unmount(): void {
    this.enterIdleSleep()
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
    if (this.heroRoot !== null) {
      this.heroRoot.removeEventListener('pointermove', this.onPointerMove)
      this.heroRoot.removeEventListener('pointerdown', this.onPointerDown)
      this.heroRoot.removeEventListener('pointerleave', this.onPointerLeave)
    }
    this.glowRenderer?.dispose()
    this.matrixRenderer?.dispose()
    this.glowRenderer = null
    this.matrixRenderer = null
    this.hostEl?.remove()
    this.hostEl = null
    this.heroRoot = null
    this.waves = null
    this.width = 0
    this.height = 0
    this.calmGeometry = ''
    this.restingPaint = null
  }

  private updateSizeAndCalmZones(): void {
    /* v8 ignore next -- guarded by ensureMounted before updateSizeAndCalmZones */
    if (this.heroRoot === null) return
    const rect = this.heroRoot.getBoundingClientRect()
    const w = Math.max(1, Math.round(rect.width || 800))
    const h = Math.max(1, Math.round(rect.height || 600))
    const dpr = Math.min(1.5, this.doc?.defaultView?.devicePixelRatio || 1)

    if (w !== this.width || h !== this.height || dpr !== this.dpr) {
      this.width = w
      this.height = h
      this.dpr = dpr
      this.restingPaint = null
      if (!this.sleeping) this.resizeBacking()
    }

    const cols = Math.max(4, Math.ceil(w / RIPPLE_CONFIG.cellWidth))
    const rows = Math.max(4, Math.ceil(h / RIPPLE_CONFIG.cellHeight))
    if (this.config.homeRipple && (this.waves === null || this.waves.columns !== cols || this.waves.rows !== rows)) {
      this.waves = createWaveField(cols, rows)
    }

    const zones: CalmRect[] = []
    for (const sel of ['[data-composer-card]', '[data-ag-cs-home-panel]']) {
      const el = this.heroRoot.querySelector<HTMLElement>(sel)
      if (el === null) continue
      const er = el.getBoundingClientRect()
      if (er.width <= 0 || er.height <= 0) continue
      zones.push({
        left: er.left - rect.left,
        top: er.top - rect.top,
        right: er.right - rect.left,
        bottom: er.bottom - rect.top,
      })
    }
    const calmGeometry = JSON.stringify(zones)
    if (this.calmGeometry !== calmGeometry) {
      this.calmGeometry = calmGeometry
      this.restingPaint = null
      this.matrixRenderer?.setCalmZones(zones)
    }
  }

  private resizeBacking(): void {
    this.glowRenderer?.resize(this.width, this.height, Math.max(0.5, this.dpr * 0.7))
    this.matrixRenderer?.resize(this.width, this.height, this.dpr)
  }

  private rest(): void {
    if (this.restingPaint === null) {
      if (this.sleeping) this.resizeBacking()
      const timeSec = 14.4
      const { glow, matrix } = this.frameOptions(timeSec, true)
      let matrixImage: string | null = null
      if (this.waves !== null && this.matrixRenderer !== null) {
        this.waves.clear()
        this.matrixRenderer.draw(this.waves, timeSec, matrix)
        matrixImage = this.matrixRenderer.snapshot()
      }
      const glowImage = this.glowRenderer?.snapshot(glow)
      this.restingPaint = [matrixImage, glowImage]
        .filter(image => image != null)
        .map(image => `url("${image}")`).join(', ')
      if (this.sleeping) this.reclaimBacking()
    }
    this.hostEl?.style.setProperty('background-image', this.restingPaint)
    if (!this.sleeping) this.enterIdleSleep()
  }

  private wake(): void {
    /* v8 ignore next -- guarded by syncMount/pointer listeners */
    if (!this.isAllowed() || this.heroRoot === null) return
    if (this.motionSuspended()) {
      this.enterIdleSleep()
      return
    }
    const wasSleeping = this.sleeping
    this.sleeping = false
    if (wasSleeping) {
      this.resizeBacking()
    }
    this.armIdleTimer()
    const view = this.doc?.defaultView
    const nowMs = Date.now()
    const elapsed = this.frameClock.take(view?.performance.now() ?? nowMs, this.config.targetFps)
    if (elapsed !== null) {
      this.waves?.advance(elapsed)
      this.drawOnce(nowMs)
    }
    if (view !== null && view !== undefined && !this.frameSubscription?.active) {
      this.frameSubscription = subscribePrismFrames(view, {
        clock: this.frameClock,
        targetFps: () => this.config.targetFps,
        onFrame: (dt) => {
          if (this.destroyed || this.sleeping || !this.isAllowed() || this.motionSuspended()) {
            this.enterIdleSleep()
            return false
          }
          this.waves?.advance(dt)
          this.drawOnce(Date.now())
          if (this.waves?.active()) this.armIdleTimer()
          return true
        },
      })
    }
  }

  private drawOnce(nowMs: number): void {
    /* v8 ignore next -- renderers initialized before drawOnce */
    if (this.heroRoot === null) return
    if (this.frameAtMs !== null) this.flowSec += Math.max(0, Math.min(0.35, (nowMs - this.frameAtMs) / 1000))
    this.frameAtMs = nowMs
    const { glow, matrix } = this.frameOptions(12 + this.flowSec, this.config.motionLevel === 'subtle')
    this.glowRenderer?.draw(glow)
    if (this.waves !== null) {
      this.matrixRenderer?.draw(this.waves, nowMs / 1000, { ...matrix, pointer: this.pointerOptics(nowMs) })
    }
    this.hostEl?.style.removeProperty('background-image')
  }

  private pointerOptics(nowMs: number): MatrixDrawOptions['pointer'] {
    if (!this.hasLastPointer) return undefined
    const age = nowMs - this.lastPointerAtMs
    const fade = Math.min(1, Math.max(0, (HOME_RIPPLE_IDLE_SLEEP_MS - age) / 450))
    const appear = Math.min(1, Math.max(0.12, (nowMs - this.pointerEnteredAtMs) / 180))
    return {
      x: this.lastPointerX,
      y: this.lastPointerY,
      strength: fade * fade * (3 - 2 * fade) * appear,
      phase: this.flowSec * 0.6,
    }
  }

  private frameOptions(timeSec: number, still: boolean) {
    const dark = this.config.colorScheme === 'dark'
    const spec = resolveSpectrumCode(this.config.palette, this.config.accentTone)
    const amb = Math.max(0, Math.min(1, this.config.ambientMul))

    const glow = {
      timeSec,
      dark,
      reach: 0.47,
      strength: (dark ? 0.34 : 0.48) * amb,
      prism: 0.52 * amb,
      surge: 0,
      spectrumCode: spec,
      semanticCode: 0 as const,
      still,
    }
    const matrix = {
      dark,
      spectrumCode: spec,
      ambientIntensity: amb,
      still,
    }
    return { glow, matrix }
  }

  private armIdleTimer(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null
      /* v8 ignore next -- cleared on destroy */
      if (!this.destroyed) {
        this.waves?.clear()
        this.rest()
      }
    }, HOME_RIPPLE_IDLE_SLEEP_MS)
  }
}
