/**
 * Cursor-reactive 2D Prism Rim Canvas for `[data-composer-card]` (`1800ms` idle
 * `0x0` VRAM reclamation, `dpr <= 1.5`, `1.5px` pointer deadzone, and CSS
 * `--ag-px`/`--ag-py` radial fallback when 2D Canvas is unavailable). Hidden
 * documents release backing stores and timers until the next visible pointer input.
 */

import type { PrismAccentTone, PrismPalette, PrismTargetFps } from '../../shared/schema.ts'
import upstreamRimModule from './upstream-prism-rim-canvas.cjs'
import { createPrismDomObserver, type PrismDomObservation, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import { isTranscriptBodyChurn } from './mutation-scope.ts'
import { adaptivePrismDprCap, prismRimFrameGap } from './performance-caps.ts'

/** Color stops per palette/accent in dark and light modes. */
export type RimStops = readonly (readonly [number, string])[]

const RIM_PALETTES: Readonly<Record<string, { dark: RimStops; light: RimStops }>> = {
  obsidian: {
    dark: [
      [0, 'rgba(255,255,255,0.96)'],
      [0.24, '#4285F4'],
      [0.50, '#9B72CB'],
      [0.74, '#EA4335'],
      [0.92, '#FBBC04'],
      [1, 'rgba(251,188,4,0)'],
    ],
    light: [
      [0, '#2563EB'],
      [0.32, '#7C3AED'],
      [0.64, '#EA4335'],
      [0.88, '#D97706'],
      [1, 'rgba(217,119,6,0)'],
    ],
  },
  warm: {
    dark: [
      [0, 'rgba(255,246,238,0.95)'],
      [0.26, '#F6BD60'],
      [0.54, '#F0A37E'],
      [0.82, '#D97757'],
      [1, 'rgba(217,119,87,0)'],
    ],
    light: [
      [0, '#9A3412'],
      [0.34, '#C25934'],
      [0.68, '#D97757'],
      [0.90, '#D97706'],
      [1, 'rgba(217,119,6,0)'],
    ],
  },
  cobalt: {
    dark: [
      [0, 'rgba(240,249,255,0.96)'],
      [0.26, '#7CE2FF'],
      [0.56, '#4285F4'],
      [0.86, '#1B49B2'],
      [1, 'rgba(27,73,178,0)'],
    ],
    light: [
      [0, '#1D4ED8'],
      [0.35, '#2563EB'],
      [0.70, '#0284C7'],
      [0.92, '#38BDF8'],
      [1, 'rgba(56,189,248,0)'],
    ],
  },
  iris: {
    dark: [
      [0, 'rgba(245,243,255,0.95)'],
      [0.26, '#DDD6FE'],
      [0.56, '#A58AF8'],
      [0.86, '#6D28D9'],
      [1, 'rgba(109,40,217,0)'],
    ],
    light: [
      [0, '#5B21B6'],
      [0.36, '#7C3AED'],
      [0.70, '#8B5CF6'],
      [0.92, '#A855F7'],
      [1, 'rgba(168,85,247,0)'],
    ],
  },
  amber: {
    dark: [
      [0, 'rgba(255,251,235,0.95)'],
      [0.26, '#FDE68A'],
      [0.56, '#F2B84B'],
      [0.86, '#D97706'],
      [1, 'rgba(217,119,6,0)'],
    ],
    light: [
      [0, '#92400E'],
      [0.36, '#B45309'],
      [0.70, '#D97706'],
      [0.92, '#F59E0B'],
      [1, 'rgba(245,158,11,0)'],
    ],
  },
  mono: {
    dark: [
      [0, 'rgba(248,250,252,0.92)'],
      [0.28, '#E2E8F0'],
      [0.60, '#94A3B8'],
      [0.88, '#64748B'],
      [1, 'rgba(100,116,139,0)'],
    ],
    light: [
      [0, '#1E293B'],
      [0.36, '#334155'],
      [0.70, '#64748B'],
      [0.92, '#94A3B8'],
      [1, 'rgba(148,163,184,0)'],
    ],
  },
}

/** Idle delay in ms before shrinking prism rim canvases to `0x0` to reclaim VRAM. */
export const RIM_IDLE_RECLAIM_MS = 1800

interface NativeRimController {
  onPointerMove?: (event: PointerEvent) => void
  mountNewBoxes?: () => void
  rescanNow?: () => void
  invalidateMetrics?: () => void
  teardown?: () => void
}

interface NativeRimFactory {
  createPrismRimCanvasController?: (options: Record<string, unknown>) => NativeRimController
}

/**
 * Resolve rim gradient color stops for a given palette, accent, and color scheme.
 * @param palette - Active Prism palette.
 * @param accent - Active accent tone.
 * @param colorScheme - Resolved `'dark' | 'light'` mode.
 * @returns Gradient color stops.
 */
export function resolveRimStops(
  palette: PrismPalette,
  accent: PrismAccentTone,
  colorScheme: 'dark' | 'light',
): RimStops {
  const key = accent !== 'follow' ? accent : (palette === 'warm' ? 'warm' : 'obsidian')
  /* v8 ignore next -- defensive fallback; RIM_PALETTES covers all resolved keys */
  const entry = RIM_PALETTES[key] ?? RIM_PALETTES.obsidian
  /* v8 ignore next */
  return entry !== undefined ? entry[colorScheme] : []
}

/** Controller managing cursor-reactive Prism Rim Canvases on composer cards. */
export class PrismRimCanvasController {
  private readonly canvases = new WeakMap<HTMLElement, HTMLCanvasElement>()
  private readonly idleTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>()
  private readonly lastPointer = new WeakMap<HTMLElement, { x: number; y: number }>()
  private enabled = true
  private palette: PrismPalette = 'obsidian'
  private accent: PrismAccentTone = 'follow'
  private colorScheme: 'dark' | 'light' = 'dark'
  private ambientMul = 1
  private targetFps: PrismTargetFps = 'native'
  private destroyed = false
  private readonly useNative: boolean
  private nativeController: NativeRimController | null = null
  private nativeObserver: PrismDomSubscription | null = null

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (!this.enabled || this.destroyed || this.ambientMul <= 0) return
    if (this.useNative) {
      this.nativeController?.onPointerMove?.(e)
      return
    }
    const target = e.target
    if (!(target instanceof Element)) return
    const card = target.closest<HTMLElement>('[data-composer-card]')
    if (card === null) return
    this.renderForCard(card, e.clientX, e.clientY)
  }

  private readonly onPointerLeave = (e: Event): void => {
    const target = e.target
    if (target === this.doc) {
      this.reclaimAll()
      return
    }
    if (!(target instanceof Element)) return
    const card = target.closest<HTMLElement>('[data-composer-card]')
    if (card !== null) {
      this.reclaimCard(card)
    }
  }

  private readonly onVisibilityChange = (): void => {
    if (this.doc?.hidden === true) this.reclaimAll()
  }

  /**
   * @param doc - Target Document instance.
   */
  /* v8 ignore next -- SSR default document guard */
  constructor(
    private readonly doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
    useNative = false,
    private readonly observeDom?: PrismDomSubscribe,
    private readonly observation?: Pick<PrismDomObservation, 'observeSize' | 'observeVisibility' | 'measure' | 'isSkipped'>,
  ) {
    this.useNative = useNative
    if (useNative) this.nativeController = this.createNativeController()
  }

  /**
   * Update visual configuration for rim rendering.
   * @param options - Enabled flag, palette, accent, colorScheme, and ambient multiplier (`0..1`).
   */
  configure(options: {
    enabled: boolean
    palette: PrismPalette
    accent: PrismAccentTone
    colorScheme: 'dark' | 'light'
    ambientMul: number
    targetFps?: PrismTargetFps
  }): void {
    this.enabled = options.enabled
    this.palette = options.palette
    this.accent = options.accent
    this.colorScheme = options.colorScheme
    this.ambientMul = options.ambientMul
    this.targetFps = options.targetFps ?? 'native'
    if (this.useNative) {
      this.nativeController?.rescanNow?.()
      return
    }
    if (!options.enabled || options.ambientMul <= 0) {
      this.reclaimAll()
    }
  }

  /** Attach delegated pointer listeners and hidden-document reclamation. */
  attach(): void {
    /* v8 ignore next -- destroyed/SSR guard */
    if (this.destroyed || this.doc === undefined) return
    if (this.useNative) {
      this.doc.addEventListener('pointermove', this.onPointerMove, { passive: true })
      this.nativeController?.rescanNow?.()
      if (this.nativeObserver === null) {
        const subscribe = this.observeDom ?? createPrismDomObserver(this.doc).subscribe
        this.nativeObserver = subscribe([{ target: this.doc.body, options: {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['data-ag-cs-prism-box', 'data-composer-card'],
        } }], records => { if (!records.every(isTranscriptBodyChurn)) this.nativeController?.mountNewBoxes?.() })
      }
      return
    }
    this.doc.addEventListener('pointermove', this.onPointerMove, { passive: true })
    this.doc.addEventListener('pointerleave', this.onPointerLeave, true)
    this.doc.addEventListener('visibilitychange', this.onVisibilityChange)
  }

  /**
   * Render or update the rim highlight for a composer card at viewport `(clientX, clientY)`.
   * @param card - Composer card element.
   * @param clientX - Viewport X coordinate.
   * @param clientY - Viewport Y coordinate.
   */
  renderForCard(card: HTMLElement, clientX: number, clientY: number): void {
    if (this.useNative) {
      this.nativeController?.onPointerMove?.({ target: card, clientX, clientY } as unknown as PointerEvent)
      return
    }
    if (!this.enabled || this.destroyed || this.ambientMul <= 0 || this.doc === undefined || this.doc.hidden) return
    const rect = card.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return

    const localX = clientX - rect.left
    const localY = clientY - rect.top
    const prev = this.lastPointer.get(card)
    if (prev !== undefined && Math.hypot(localX - prev.x, localY - prev.y) < 1.5) {
      this.armIdle(card)
      return
    }
    this.lastPointer.set(card, { x: localX, y: localY })
    card.style.setProperty('--ag-px', `${Math.round(localX)}px`)
    card.style.setProperty('--ag-py', `${Math.round(localY)}px`)

    const canvas = this.ensureCanvas(card, this.doc)
    const ctx2d = canvas.getContext('2d')
    if (ctx2d === null) {
      card.setAttribute('data-ag-cs-prism-fallback', '1')
      this.armIdle(card)
      return
    }

    card.removeAttribute('data-ag-cs-prism-fallback')
    /* v8 ignore next -- SSR window fallback */
    const dpr = Math.min(1.5, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)
    const targetW = Math.max(1, Math.round((rect.width + 2) * dpr))
    const targetH = Math.max(1, Math.round((rect.height + 2) * dpr))
    /* v8 ignore next -- size-change micro-optimization */
    if (canvas.width !== targetW) canvas.width = targetW
    /* v8 ignore next -- size-change micro-optimization */
    if (canvas.height !== targetH) canvas.height = targetH

    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx2d.clearRect(0, 0, rect.width + 2, rect.height + 2)

    const radius = Math.max(140, Math.min(260, Math.max(rect.width, rect.height) * 0.42))
    const grad = ctx2d.createRadialGradient(localX + 1, localY + 1, 0, localX + 1, localY + 1, radius)
    for (const [stop, color] of resolveRimStops(this.palette, this.accent, this.colorScheme)) {
      grad.addColorStop(stop, color)
    }

    ctx2d.save()
    ctx2d.globalAlpha = Math.max(0, Math.min(1, 0.72 * this.ambientMul))
    ctx2d.strokeStyle = grad
    ctx2d.lineWidth = 1.5
    ctx2d.strokeRect(0.75, 0.75, rect.width + 0.5, rect.height + 0.5)
    ctx2d.restore()

    this.armIdle(card)
  }

  /**
   * Reclaim canvas VRAM for a specific composer card by shrinking to `0x0`.
   * @param card - Composer card element.
   */
  reclaimCard(card: HTMLElement): void {
    this.lastPointer.delete(card)
    const timer = this.idleTimers.get(card)
    if (timer !== undefined) {
      clearTimeout(timer)
      this.idleTimers.delete(card)
    }
    const canvas = this.canvases.get(card)
    if (canvas !== undefined) {
      canvas.width = 0
      canvas.height = 0
    }
  }

  /** Reclaim all managed prism rim canvases across the document. */
  reclaimAll(): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return
    const cards = new Set([
      ...this.doc.querySelectorAll<HTMLElement>('[data-composer-card]'),
      ...this.idleTimers.keys(),
    ])
    for (const card of cards) {
      this.reclaimCard(card)
    }
  }

  /** Detach listeners and remove all mounted rim canvases. */
  destroy(): void {
    this.destroyed = true
    if (this.useNative) {
      this.doc?.removeEventListener('pointermove', this.onPointerMove)
      this.nativeObserver?.unsubscribe()
      this.nativeObserver = null
      this.nativeController?.teardown?.()
      this.nativeController = null
      return
    }
    /* v8 ignore next -- SSR guard */
    if (this.doc !== undefined) {
      this.doc.removeEventListener('pointermove', this.onPointerMove)
      this.doc.removeEventListener('pointerleave', this.onPointerLeave, true)
      this.doc.removeEventListener('visibilitychange', this.onVisibilityChange)
      for (const card of this.idleTimers.keys()) {
        this.reclaimCard(card)
        this.canvases.get(card)?.remove()
      }
      this.reclaimAll()
      for (const cv of this.doc.querySelectorAll('.ag-cs-prism-rim-cv')) {
        cv.remove()
      }
      for (const card of this.doc.querySelectorAll('[data-ag-cs-prism-fallback]')) {
        card.removeAttribute('data-ag-cs-prism-fallback')
      }
    }
  }

  private ensureCanvas(card: HTMLElement, doc: Document): HTMLCanvasElement {
    let canvas = this.canvases.get(card)
    if (canvas !== undefined && canvas.isConnected) return canvas
    canvas = doc.createElement('canvas')
    canvas.className = 'ag-cs-prism-rim-cv'
    canvas.setAttribute('aria-hidden', 'true')
    card.appendChild(canvas)
    this.canvases.set(card, canvas)
    return canvas
  }

  private createNativeController(): NativeRimController {
    const factory = (upstreamRimModule as NativeRimFactory).createPrismRimCanvasController
    if (factory === undefined) return {}
    return factory({
      observation: {
        ...this.observation,
        getAdaptiveDprCap: (baseCap: number) => adaptivePrismDprCap(this.doc, baseCap),
      },
      isDestroyed: () => this.destroyed,
      isDarkTheme: () => this.colorScheme === 'dark',
      motionReduced: () => !this.enabled || this.ambientMul <= 0,
      getMinFrameGapMs: () => prismRimFrameGap(this.doc, this.targetFps),
      getAmbientIntensity: () => this.ambientMul,
      getAccentTone: () => this.accent,
      canMountRealCanvas: () => true,
      setAttrIfChanged: (element: Element, name: string, value: string) => {
        if (element.getAttribute(name) !== value) element.setAttribute(name, value)
      },
      runGuardedMut: (fn: () => void) => { try { fn() } catch {} },
      getActiveCrystalTrack: () => null,
      setCrystalPointerClient: () => undefined,
      onPointerActivity: () => undefined,
      onComposerRimUpdate: () => undefined,
    })
  }

  private armIdle(card: HTMLElement): void {
    const existing = this.idleTimers.get(card)
    if (existing !== undefined) clearTimeout(existing)
    const timer = setTimeout(() => {
      this.idleTimers.delete(card)
      this.reclaimCard(card)
    }, RIM_IDLE_RECLAIM_MS)
    this.idleTimers.set(card, timer)
  }
}
