/**
 * Home ASCII Matrix Ripple & Brand Horizon Glow Host (`home-ripple-controller.ts`):
 * Mounts `.ag-cs-ripple-host` inside `[data-phase="hero"]`, computes calm exclusion
 * zones around greeting/composer/HomeStudioPanel, reacts to `pointermove` skimmer &
 * `pointerdown` ripple pulses, enters `0fps` idle sleep after `1200ms` + shrinks
 * canvases to `0x0` VRAM reclamation, and suppresses rendering when
 * `homeRipple === false`, `motionLevel === 'off'`, `data-has-browser-hole="true"`,
 * or custom wallpaper (`data-ag-cs-wallpaper="true"`) is active.
 */

import type { PrismAccentTone, PrismMotionLevel, PrismPalette } from '../../shared/schema.ts'
import {
  createGlyphMatrixRenderer,
  createHorizonGlowRenderer,
  createWaveField,
  RIPPLE_CONFIG,
  type CalmRect,
  type GlyphMatrixRenderer,
  type HorizonGlowRenderer,
  type SpectrumCode,
  type WaveField,
} from './ripple-engine.ts'

/** Inactivity duration (ms) before entering `0fps` sleep & `0x0` VRAM reclamation. */
export const HOME_RIPPLE_IDLE_SLEEP_MS = 1200

/** Runtime configuration for {@link HomeRippleController}. */
export interface HomeRippleConfig {
  enabled: boolean
  homeRipple: boolean
  motionLevel: PrismMotionLevel
  osReducedMotion: boolean
  colorScheme: 'dark' | 'light'
  palette: PrismPalette
  accentTone: PrismAccentTone
  ambientMul: number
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
    motionLevel: 'ultra',
    osReducedMotion: false,
    colorScheme: 'dark',
    palette: 'obsidian',
    accentTone: 'follow',
    ambientMul: 1,
  }

  private heroRoot: HTMLElement | null = null
  private hostEl: HTMLDivElement | null = null
  private glowRenderer: HorizonGlowRenderer | null = null
  private matrixRenderer: GlyphMatrixRenderer | null = null
  private waves: WaveField | null = null
  private observer: MutationObserver | null = null
  private resizeObserver: ResizeObserver | null = null
  private rafId = 0
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private sleeping = false
  private destroyed = false
  private lastFrameMs = 0
  private lastPointerX = 0
  private lastPointerY = 0
  private hasLastPointer = false

  private readonly onPointerMove = (e: PointerEvent): void => {
    /* v8 ignore next -- detached on unmount/destroy */
    if (this.destroyed || this.sleeping && !this.isAllowed() || this.heroRoot === null) return
    const rect = this.heroRoot.getBoundingClientRect()
    const lx = e.clientX - rect.left
    const ly = e.clientY - rect.top
    const vx = this.hasLastPointer ? lx - this.lastPointerX : 0
    const vy = this.hasLastPointer ? ly - this.lastPointerY : 0
    this.lastPointerX = lx
    this.lastPointerY = ly
    this.hasLastPointer = true
    this.wake()
    this.waves?.skimmer(lx, ly, vx, vy)
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    /* v8 ignore next -- detached on unmount/destroy */
    if (this.destroyed || this.heroRoot === null || !this.isAllowed()) return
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
   */
  /* v8 ignore next -- SSR default document guard */
  constructor(private readonly doc: Document | undefined = typeof document === 'undefined' ? undefined : document) {}

  /** Attach DOM observers and mount if hero phase is visible. */
  attach(): void {
    /* v8 ignore next -- SSR/destroyed guard */
    if (this.destroyed || this.doc === undefined) return
    this.doc.addEventListener('visibilitychange', this.onVisibilityOrAttr)
    if (typeof MutationObserver !== 'undefined') {
      this.observer = new MutationObserver(() => {
        /* v8 ignore next -- detached on destroy */
        if (!this.destroyed) this.syncMount()
      })
      this.observer.observe(this.doc.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-phase', 'data-has-browser-hole', 'data-has-drawer-browser-hole'],
      })
      this.observer.observe(this.doc.documentElement, {
        attributes: true,
        attributeFilter: ['data-ag-cs-win-blur', 'data-ag-cs-wallpaper', 'data-has-browser-hole'],
      })
    }
    this.syncMount()
  }

  /**
   * Update ripple configuration from Prism settings.
   * @param next - Updated home ripple configuration.
   */
  configure(next: HomeRippleConfig): void {
    this.config = next
    this.syncMount()
  }

  /**
   * Read whether the controller is currently in `0fps` idle sleep (`0x0` backing).
   * @returns `true` when sleeping at `0fps`.
   */
  isSleeping(): boolean {
    return this.sleeping
  }

  /**
   * Read whether `.ag-cs-ripple-host` is currently mounted in `[data-phase="hero"]`.
   * @returns `true` when mounted in the live DOM.
   */
  isMounted(): boolean {
    return this.hostEl !== null && this.hostEl.isConnected
  }

  /** Synchronize mount, suppression checks, geometry, and animation state. */
  syncMount(): void {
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
    if (this.doc.hidden || this.doc.documentElement.getAttribute('data-ag-cs-win-blur') === '1') {
      this.enterIdleSleep()
      return
    }
    this.wake()
  }

  /** Enter `0fps` idle sleep and reclaim GPU/canvas backing (`0x0`). */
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
    this.glowRenderer?.reclaim()
    this.matrixRenderer?.reclaim()
  }

  /** Detach all listeners, observers, timers, and DOM nodes cleanly. */
  destroy(): void {
    this.destroyed = true
    this.observer?.disconnect()
    this.observer = null
    this.doc?.removeEventListener('visibilitychange', this.onVisibilityOrAttr)
    this.unmount()
  }

  private isAllowed(): boolean {
    if (!this.config.enabled || !this.config.homeRipple || this.config.ambientMul <= 0) return false
    if (this.config.motionLevel === 'off') return false
    /* v8 ignore next -- SSR document guard */
    if (this.doc === undefined) return false
    if (this.doc.documentElement.getAttribute('data-has-browser-hole') === 'true') return false
    if (this.doc.body.getAttribute('data-has-browser-hole') === 'true') return false
    if (this.doc.querySelector('[data-has-browser-hole="true"]') !== null) return false
    if (this.doc.documentElement.getAttribute('data-ag-cs-wallpaper') === 'true') return false
    return true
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

    const glow = this.doc.createElement('canvas')
    glow.className = 'ag-cs-brand-glow'
    glow.setAttribute('data-testid', 'onboarding-brand-glow')
    glow.setAttribute('aria-hidden', 'true')

    const matrix = this.doc.createElement('canvas')
    matrix.className = 'ag-cs-ripple-canvas'
    matrix.setAttribute('aria-hidden', 'true')

    host.append(glow, matrix)
    hero.insertBefore(host, hero.firstChild)

    this.hostEl = host
    this.glowRenderer = createHorizonGlowRenderer(glow)
    this.matrixRenderer = createGlyphMatrixRenderer(matrix)

    hero.addEventListener('pointermove', this.onPointerMove, { passive: true })
    hero.addEventListener('pointerdown', this.onPointerDown, { passive: true })

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        /* v8 ignore next -- detached on unmount */
        if (!this.destroyed) this.updateSizeAndCalmZones()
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
    }
    this.glowRenderer?.dispose()
    this.matrixRenderer?.dispose()
    this.glowRenderer = null
    this.matrixRenderer = null
    this.hostEl?.remove()
    this.hostEl = null
    this.heroRoot = null
    this.waves = null
    this.hasLastPointer = false
  }

  private updateSizeAndCalmZones(): void {
    /* v8 ignore next -- guarded by ensureMounted before updateSizeAndCalmZones */
    if (this.heroRoot === null || this.glowRenderer === null || this.matrixRenderer === null) return
    const rect = this.heroRoot.getBoundingClientRect()
    const w = Math.max(1, Math.round(rect.width || 800))
    const h = Math.max(1, Math.round(rect.height || 600))
    /* v8 ignore next -- SSR window fallback */
    const dpr = Math.min(1.5, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)

    if (!this.sleeping) {
      this.glowRenderer.resize(w, h, dpr)
      this.matrixRenderer.resize(w, h, dpr)
    }

    const cols = Math.max(4, Math.ceil(w / RIPPLE_CONFIG.cellWidth))
    const rows = Math.max(4, Math.ceil(h / RIPPLE_CONFIG.cellHeight))
    if (this.waves === null || this.waves.columns !== cols || this.waves.rows !== rows) {
      this.waves = createWaveField(cols, rows)
    }

    const zones: CalmRect[] = []
    for (const sel of ['[data-hero-shell]', '[data-composer-stack]', '[data-ag-cs-home-panel]']) {
      const el = this.heroRoot.querySelector<HTMLElement>(sel)
      if (el === null) continue
      const er = el.getBoundingClientRect()
      if (er.width <= 0 || er.height <= 0) continue
      zones.push({
        left: er.left - rect.left - 18,
        top: er.top - rect.top - 12,
        right: er.right - rect.left + 18,
        bottom: er.bottom - rect.top + 12,
      })
    }
    this.matrixRenderer.setCalmZones(zones)
  }

  private wake(): void {
    /* v8 ignore next -- guarded by syncMount/pointer listeners */
    if (!this.isAllowed() || this.heroRoot === null) return
    const wasSleeping = this.sleeping
    this.sleeping = false
    if (wasSleeping) {
      this.updateSizeAndCalmZones()
    }
    this.armIdleTimer()
    this.drawOnce(Date.now())
    if (this.rafId === 0 && typeof requestAnimationFrame === 'function') {
      this.lastFrameMs = Date.now()
      const step = (): void => {
        this.rafId = 0
        /* v8 ignore next -- cancelled on sleep/unmount/destroy */
        if (this.destroyed || this.sleeping || !this.isAllowed()) return
        const now = Date.now()
        const dt = Math.max(0.001, (now - this.lastFrameMs) / 1000)
        this.lastFrameMs = now
        this.waves?.advance(dt)
        this.drawOnce(now)
        if (this.waves?.active()) {
          this.armIdleTimer()
        }
        this.rafId = requestAnimationFrame(step)
      }
      this.rafId = requestAnimationFrame(step)
    }
  }

  private drawOnce(nowMs: number): void {
    /* v8 ignore next -- renderers initialized before drawOnce */
    if (this.waves === null || this.glowRenderer === null || this.matrixRenderer === null) return
    const timeSec = nowMs / 1000
    const dark = this.config.colorScheme === 'dark'
    const spec = resolveSpectrumCode(this.config.palette, this.config.accentTone)
    const amb = Math.max(0, Math.min(1, this.config.ambientMul))

    this.glowRenderer.draw({
      timeSec,
      dark,
      reach: 0.47,
      strength: (dark ? 0.34 : 0.48) * amb,
      prism: 0.52 * amb,
      surge: 0,
      spectrumCode: spec,
      semanticCode: 0,
    })

    this.matrixRenderer.draw(this.waves, timeSec, {
      dark,
      spectrumCode: spec,
      ambientIntensity: amb,
      still: this.config.motionLevel === 'subtle',
    })
  }

  private armIdleTimer(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null
      /* v8 ignore next -- cleared on destroy */
      if (!this.destroyed) {
        this.waves?.clear()
        this.enterIdleSleep()
      }
    }, HOME_RIPPLE_IDLE_SLEEP_MS)
  }
}
