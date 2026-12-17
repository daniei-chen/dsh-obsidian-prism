/** Native contracts for the retained beta.10 Mica, living stage, plaque and admire modules. */
import { createLivingStageController, isEditableTarget, isPerformanceEcoMode, isReducedMotionActive, wrapStageBridgeForZeroBlur } from './wallpaper-upstream/living-stage.cjs'
import { createHomePlaqueController } from './wallpaper-upstream/home-plaque.cjs'
import { createAdmireController } from './wallpaper-upstream/wallpaper-admire.cjs'
import { createStageBridgeController } from './wallpaper-upstream/stage-bridge.cjs'
import type { WallpaperImageCompanions } from './wallpaper-upstream/stage-bridge.cjs'
import { measureLayoutMetrics } from './wallpaper-upstream/optics-layout.cjs'
import { ensureWallpaperStage } from './wallpaper-stage-dom.ts'
import { type WallpaperOptics, WALLPAPER_OPTICS_DEFAULTS } from '../../shared/wallpaper-optics.ts'
import type { ArtworkDna } from './wallpaper-upstream/optics-dna.cjs'
import { resolveWallpaperThemeProfile, type WallpaperThemeProfile } from './wallpaper-theme-profile.ts'
import daylightBeauty from './wallpaper-upstream/masters/daylight-blinds.avif?inline'
import daylightDepth from './wallpaper-upstream/masters/daylight-blinds-depth.png?inline'

export interface WallpaperAgentSignals {
  phase: string
  streaming: boolean
  vialFill?: number
}

export interface WallpaperLivingOptions {
  isStreaming?: () => boolean
  readAgentSignals?: () => WallpaperAgentSignals
  isPerfBusy?: () => boolean
  edit?: (patch: Partial<WallpaperOptics>) => void
  onMasterImage?: (image: HTMLImageElement) => void
  onMasterPresentation?: (active: boolean) => void
  onPointer?: (x: number, y: number) => void
  getThemeProfile?: () => WallpaperThemeProfile
}

/** No renderer or document listeners are allocated before a wallpaper actually mounts. */
export class WallpaperLivingStage {
  private root: HTMLElement | undefined
  private media: HTMLImageElement | HTMLVideoElement | undefined
  liveMedia: ReturnType<typeof import('./wallpaper-live-renderer.ts').mountLiveWallpaper> = null
  private dna: ArtworkDna | undefined
  private optics: WallpaperOptics = { ...WALLPAPER_OPTICS_DEFAULTS }
  private path = ''
  private fit = 'cover'
  private paused = false
  private visual: Record<string, unknown> = {}
  private attachedImage: HTMLImageElement | undefined
  private masterImage: HTMLImageElement | undefined
  private masterRequested = false
  private bound = false
  private pointerBound = false
  private pointerFrame = 0
  private pendingPointer: { x: number; y: number } | undefined
  private shiftedStage: HTMLElement | undefined
  private readonly state = { destroyed: false, state: { enabled: true }, admireActive: false,
    admireEnteredAt: 0, admireKeyHeld: false, admireKeyDownAt: 0 }
  private readonly living: ReturnType<typeof createLivingStageController>
  private readonly plaque: ReturnType<typeof createHomePlaqueController>
  private readonly admire: ReturnType<typeof createAdmireController>
  private readonly bridge: ReturnType<typeof createStageBridgeController>

  constructor(private readonly doc: Document, private readonly win: Window, private readonly options: WallpaperLivingOptions) {
    const shared = { doc, win, markNoTrOwned: (element: HTMLElement) => {
      element.setAttribute('translate', 'no'); element.setAttribute('data-prism-ignore', '1'); return element
    }, isDestroyed: () => this.state.destroyed, isEnabled: () => Boolean(this.root),
      isBrowserHoleActive: () => this.hole(), getActiveSlot: () => this.slot(),
      getLayoutMetrics: () => this.metrics(),
      getThemeProfile: () => options.getThemeProfile?.() ?? resolveWallpaperThemeProfile(doc) }
    this.living = createLivingStageController({ ...shared,
      shouldPauseDynamic: () => this.paused, isStreaming: options.isStreaming, isPerfBusy: options.isPerfBusy,
      getRootEl: () => this.root, getMediaEl: () => this.liveMedia?.canvas ?? this.media ?? this.masterImage,
      getMediaTag: () => this.liveMedia ? 'LIVE_SCENE' : (this.media ?? this.masterImage)?.tagName ?? 'CANVAS',
      getRenderMode: () => 'native',
      getIsLivePaused: () => this.liveMedia?.isPaused() ?? true,
      isLiveSceneWorkerMica: () => this.liveMedia?.isWorkerMode() ?? false,
      getBackdropRect: () => this.root?.getBoundingClientRect(),
      getOpticalComposition: () => {
        const position = this.media?.style.objectPosition.match(/[\d.]+/g)?.map(Number)
        return { fx: (position?.[0] ?? 50) / 100, fy: (position?.[1] ?? 50) / 100, fit: this.fit }
      },
      isPeekOrSplitActive: () => this.isPreviewing(),
      readAgentSignals: () => this.signals(), onCuratorSync: () => this.status(),
      onActChange: (act: string) => this.bridge?.setTheaterAct(act),
    })
    this.plaque = createHomePlaqueController({ ...shared, getStateRef: () => ({ syncLightDarkSlot: false }),
      getActiveSlotKey: () => 'dark', getDnaData: () => this.dna,
      onSelectSwatch: (index: number) => options.edit?.({ selectedSwatchIndex: index }),
      onSetPeek: (active: boolean) => win.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-peek', { detail: active })),
      onDismissPersist: () => options.edit?.({ homePlaque: false }),
    })
    this.admire = createAdmireController({ doc, win, rt: this.state,
      alive: () => this.canAdmire(), notify: () => this.sync(),
      isBrowserHoleActive: () => this.hole(), isEditableTarget,
    })
    this.bridge = wrapStageBridgeForZeroBlur(createStageBridgeController({ ...shared,
      shouldPauseDynamic: () => this.paused, getDnaData: () => this.dna,
      getStageEl: () => this.root ? ensureWallpaperStage(this.root) : null, getHomePlaque: () => this.plaque,
      getBackdropRect: () => this.root?.getBoundingClientRect(),
      // The native home contains live cards and a composer where upstream has
      // an editorial canvas. Limit its foreground overlay to our own plaque.
      getForegroundClipRect: () => this.foregroundClip(),
      getStateRef: () => ({}), getDaylightMasterAssets: () => ({ beauty: daylightBeauty, depth: daylightDepth }),
      onMasterDnaReady: (image: HTMLImageElement) => {
        this.masterImage = image
        options.onMasterImage?.(image)
      },
      onDepthStateChanged: () => this.status(), onPresentationChange: () => this.status(),
    }), { getBlurPx: () => this.visual.blurPx })
  }

  private hole(): boolean { return this.doc.documentElement.getAttribute('data-ag-prism-wallpaper-hole') === 'true' }
  private isPreviewing(): boolean {
    const html = this.doc.documentElement
    return html.hasAttribute('data-prism-wallpaper-peek') || html.hasAttribute('data-ag-prism-wp-split')
  }
  private canAdmire(): boolean { return Boolean(this.root) && !this.state.destroyed && !this.paused && !this.hole()
    && !this.isPreviewing() }
  private signals(): WallpaperAgentSignals {
    const streaming = this.options.isStreaming?.() === true
    return this.options.readAgentSignals?.() ?? { phase: streaming ? 'running' : 'idle', streaming }
  }
  private slot() {
    return { source: { kind: this.optics.source, builtinId: this.optics.builtinId, path: this.path },
      vibe: this.optics.vibe, fit: this.fit,
      advanced: { homePlaque: this.optics.homePlaque, ambilight: this.optics.ambilight,
        depthSandwich: this.optics.depthSandwich, selectedSwatchIndex: this.optics.selectedSwatchIndex } }
  }
  private metrics() {
    return measureLayoutMetrics(this.doc, this.win)
  }

  private foregroundClip(): Pick<DOMRect, 'left' | 'top' | 'width' | 'height'> | undefined {
    const plaque = this.doc.getElementById('ag-prism-wp-plaque')?.getBoundingClientRect()
    if (!plaque) return undefined
    const composer = this.doc.querySelector('[data-composer-card]')?.getBoundingClientRect()
    const overlapsComposer = composer && composer.width > 0 && composer.height > 0
      && composer.left < plaque.right && composer.right > plaque.left
      && composer.top < plaque.bottom && composer.bottom > plaque.top
    return { left: plaque.left, top: plaque.top, height: plaque.height,
      width: overlapsComposer ? Math.max(0, composer.left - plaque.left) : plaque.width }
  }

  configure(root: HTMLElement, optics: WallpaperOptics, media: HTMLImageElement | HTMLVideoElement | undefined, dna: ArtworkDna, path: string, fit: string, visual: Record<string, unknown> = {}, companions?: WallpaperImageCompanions): void {
    const mediaChanged = this.media !== media
    const resetPlaque = !this.optics.homePlaque && optics.homePlaque || this.path !== path
      || this.optics.source !== optics.source || this.optics.builtinId !== optics.builtinId
    this.root = root; this.media = media; this.optics = optics; this.path = path; this.fit = fit
    this.visual = visual
    if (resetPlaque) this.plaque.resetDismissed()
    if (mediaChanged) this.living.clearMicaCache()
    if (this.dna !== dna) { this.dna = dna; this.living.seedAmbilightFromDna(dna) }
    if (!this.bound) {
      this.bound = true
      this.doc.addEventListener('dblclick', this.doubleClick)
      this.doc.addEventListener('pointerdown', this.pointerDown)
      this.doc.addEventListener('keydown', this.keyDown)
      this.doc.addEventListener('keyup', this.keyUp)
      this.win.addEventListener('blur', this.blur)
      this.win.addEventListener('dsh:prism:wallpaper-peek', this.peek)
    }
    this.bridge.syncVisualState({ ...visual, layoutMetrics: this.metrics(), paused: this.paused })
    if (media?.tagName === 'IMG' && (media as HTMLImageElement).naturalWidth > 0 && this.attachedImage !== media) {
      this.attachedImage = media as HTMLImageElement
      this.bridge.attachStaticImage(this.attachedImage, companions)
    }
    this.bridge.resize()
    this.sync()
    if (!this.masterRequested && optics.source === 'builtin' && optics.builtinId === 'daylight-blinds' && !this.hole()
      && !['performance', 'eco'].includes(this.doc.documentElement.getAttribute('data-ag-cs-perf-mode') ?? '')) {
      this.masterRequested = true
      this.bridge.attachDaylightBlindsMaster(() => this.status())
    }
  }

  pause(paused: boolean): void { this.paused = paused; if (paused) this.admire.handleWindowBlur(); this.bridge.syncLifecycle(paused); this.sync() }
  private sync(): void {
    if (!this.root || this.state.destroyed) return
    const metrics = this.metrics()
    this.root.dataset.prismWallpaperScene = metrics.scene
    const plaque = this.doc.getElementById('ag-prism-wp-plaque')
    if (this.hole() || this.isPreviewing()) this.admire.setAdmire(false)
    this.syncPointerBinding()
    this.living.syncAgentBreathing(this.signals())
    this.living.syncAmbilightLoop()
    this.plaque.sync()
    const activePlaque = this.doc.getElementById('ag-prism-wp-plaque') ?? plaque
    activePlaque?.style.setProperty('--ag-prism-wp-plaque-left', `${Math.min(Math.max(16, this.win.innerWidth - 300), metrics.plaqueLeft)}px`)
    this.bridge.setTheaterAct(String(this.living.getStatus().currentAct))
    this.bridge.syncDepthSandwich(false)
    this.status()
  }
  syncComparison(): void { this.sync() }
  /** Native session state can change without replacing a wallpaper DOM node. */
  syncAgentSignals(): void {
    if (!this.root || this.state.destroyed) return
    this.living.syncAgentBreathing(this.signals())
    this.status()
  }

  sampleLiveMica(pixels: Uint8ClampedArray, width: number, height: number, firstInScene: boolean): void {
    if (this.liveMedia && this.living.applyExternalMicaPixels(pixels, width, height, { firstInScene })) this.status()
  }

  private status(): void {
    if (!this.root) return
    this.options.onMasterPresentation?.(this.bridge?.isMasterActive() && this.bridge.isWebglActive())
    const value = JSON.stringify({ ...this.living.getStatus(), webglActive: this.bridge?.isWebglActive() ?? false,
      depthSandwich: this.bridge?.getDepthSandwichState() })
    if (this.root.dataset.prismWallpaperLiving !== value) this.root.dataset.prismWallpaperLiving = value
  }
  get imageStageActive(): boolean { return this.bridge.isWebglActive() }
  get snapshot(): Record<string, unknown> {
    return { ...this.living.getStatus(), webglActive: this.bridge.isWebglActive(), depthSandwich: this.bridge.getDepthSandwichState() }
  }
  private readonly doubleClick = (event: MouseEvent) => this.admire.onDocDblClick(event)
  private readonly pointerDown = () => this.admire.onDocPointerDown()
  private readonly keyDown = (event: KeyboardEvent) => { if (this.canAdmire()) this.admire.handleKeyDown(event, event.key.toLowerCase()) }
  private readonly keyUp = (event: KeyboardEvent) => this.admire.handleKeyUp(event.key.toLowerCase())
  private readonly blur = () => { this.admire.handleWindowBlur(); this.resetPointer() }
  private readonly peek = () => this.sync()
  private motion(): string {
    return this.doc.documentElement.getAttribute('data-ag-cs-motion')
      || this.doc.documentElement.getAttribute('data-ag-cs-motion-level') || 'standard'
  }
  private pointerEligible(): boolean {
    return !this.state.destroyed && Boolean(this.root) && !this.paused && !this.doc.hidden
      && this.optics.vibe !== 'static' && !this.hole() && !this.isPreviewing() && !this.state.admireActive
      && !isPerformanceEcoMode(this.doc, this.win) && !isReducedMotionActive(this.doc, this.win)
      && ['standard', 'ultra'].includes(this.motion())
  }
  private syncPointerBinding(): void {
    const enabled = this.pointerEligible()
    if (this.pointerBound === enabled) return
    this.pointerBound = enabled
    if (enabled) this.doc.addEventListener('pointermove', this.pointerMove, { passive: true })
    else {
      this.doc.removeEventListener('pointermove', this.pointerMove)
      this.resetPointer()
    }
  }
  private resetPointer(): void {
    if (this.pointerFrame) this.win.cancelAnimationFrame(this.pointerFrame)
    this.pointerFrame = 0
    this.pendingPointer = undefined
    if (!this.shiftedStage) return
    this.shiftedStage.style.removeProperty('transform')
    this.shiftedStage = undefined
  }
  private readonly pointerMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch' || event.buttons !== 0) return
    this.pendingPointer = { x: event.clientX, y: event.clientY }
    if (!this.pointerFrame) this.pointerFrame = this.win.requestAnimationFrame(this.flushPointer)
  }
  // beta.10 wallpaper-runtime.js. Coalesce input into one frame and keep
  // movement on the wallpaper stage behind native controls.
  private readonly flushPointer = () => {
    this.pointerFrame = 0
    const point = this.pendingPointer
    this.pendingPointer = undefined
    if (!point || !this.root || !this.pointerEligible()) { this.resetPointer(); return }
    const rect = this.root?.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const normalized = (coordinate: number, offset: number, size: number) => Math.max(-1, Math.min(1, (coordinate - offset) / size * 2 - 1))
    const nx = normalized(point.x, rect.left, rect.width)
    const ny = normalized(point.y, rect.top, rect.height)
    const travel = this.motion() === 'ultra' ? 6 : 4.5
    const stage = ensureWallpaperStage(this.root)
    stage.style.transform = `translate3d(${(-nx * travel).toFixed(2)}px, ${(-ny * travel).toFixed(2)}px, 0) scale(1.022)`
    this.shiftedStage = stage
    if (this.media?.tagName !== 'VIDEO') {
      this.bridge.setPointer(nx, ny)
      this.options.onPointer?.(nx, ny)
    }
  }

  destroy(): void {
    this.state.destroyed = true; this.state.state.enabled = false
    this.admire.cleanup(); this.plaque.unmount(); this.bridge.teardownAll(); this.living.teardownAll(true)
    this.doc.removeEventListener('dblclick', this.doubleClick)
    this.doc.removeEventListener('pointerdown', this.pointerDown)
    this.doc.removeEventListener('keydown', this.keyDown)
    this.doc.removeEventListener('keyup', this.keyUp)
    this.win.removeEventListener('blur', this.blur)
    this.win.removeEventListener('dsh:prism:wallpaper-peek', this.peek)
    this.doc.removeEventListener('pointermove', this.pointerMove)
    this.pointerBound = false
    this.resetPointer()
    this.root = undefined; this.media = undefined; this.masterImage = undefined
  }
}
