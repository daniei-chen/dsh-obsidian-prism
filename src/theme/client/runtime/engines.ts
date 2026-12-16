/** Owns reversible engine lifetimes; optional controllers arrive through private native module factories. */
import type { ISessions } from '@deepseek-ai/dsh-client-runtime/client'
import type { PrismSettings } from '../../shared/schema.ts'
import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import { InkStreamController } from './ink-stream.ts'
import { MotionChoreographyController } from './motion-choreography.ts'
import { SmoothCaretController } from './smooth-caret.ts'
import { PrismRimCanvasController } from './prism-rim-canvas.ts'
import { WorkbenchEnhancer } from './workbench-enhancer.ts'
import { PromptCollapseController } from './prompt-collapse.ts'
import { HostI18nRuntime } from './host-i18n.ts'
import { DeepyMascotController } from './deepy-mascot.ts'
import { HomeRippleController } from './home-ripple-controller.ts'
import { ConvAuraController } from './conv-aura-controller.ts'
import { ModelGlyphController } from './model-glyphs.ts'
import { EffortSliderController } from './effort-slider.ts'
import { EffortMenuBridge } from './effort-menu-bridge.ts'
import { SeasonalSnowController } from './seasonal-snow.ts'
import createRippleWorker from './upstream-ripple-worker.cjs'
import type { ContextMenuBtwController, ContextMenuBtwConfig } from './context-menu-btw.ts'
import type { InlineDiffController, InlineDiffControllerConfig } from './inline-diff-client.ts'
import type { OmniController, OmniControllerConfig, OmniOpenDetail } from './omni-client.ts'
import type { ThoughtTranslatorController, ThoughtTranslatorConfig } from './thought-translator.ts'
import type { GhostSuggesterController, GhostSuggesterConfig } from './prompt-suggester.ts'
import type { WallpaperController, WallpaperControllerConfig } from './wallpaper-controller.ts'
import type { WallpaperVisualPatch } from './wallpaper-visual-preview.ts'
import { ConditionalController } from './conditional-controller.ts'
import { PrismResourceScope } from './resource-scope.ts'
import { callPrismApi, getPrismBootFlags } from './prism-api.ts'
import { createPrismDomObserver, type PrismDomObservation } from './dom-observation.ts'
import { normalizeWallpaperOptics } from '../../shared/wallpaper-optics.ts'
import { readWallpaperLiveScene } from '../../shared/wallpaper-live-scene.ts'

type DeferredFactories = {
  'context-menu': typeof import('../deferred/context-menu.ts').create
  'inline-diff': typeof import('../deferred/inline-diff.ts').create
  omni: typeof import('../deferred/omni.ts').create
  thought: typeof import('../deferred/thought.ts').create
  suggester: typeof import('../deferred/suggester.ts').create
  wallpaper: typeof import('../deferred/wallpaper.ts').create
}

/** Retained host settings prevent stale boot flags from reviving a feature after the theme is re-enabled. */
export interface PrismBetaEngineState {
  thought?: { toolSummaries?: boolean; titles?: boolean; revision?: string }
  suggester?: Partial<GhostSuggesterConfig>
  wallpaper?: Partial<WallpaperControllerConfig>
}

/** Native host access supplied by the plugin; settings remain owned by the settings controller. */
export interface PrismEngineOptions {
  loadModule: (id: string) => Promise<unknown>
  onModuleError: (error: unknown) => void
  onOpenOmniPane: (detail: OmniOpenDetail) => void
  onOpenWeb?: OmniControllerConfig['onOpenWeb']
  doc: Document | undefined
  win: Window | undefined
  settings: PrismSettings
  localeCode: PrismLocaleCode
  getSessions: () => ISessions | undefined
  getWorkspaceRoot: () => string | undefined
  hasActiveSession: () => boolean
  getActiveSessionId?: () => string | undefined
  /** Synchronous lookup in the already-ready native command directory. */
  hasCommand?: (name: string) => boolean
  /** External Harness adapter; embedded hosts retain their own DOM and animation lifecycle. */
  nativeHost?: boolean
  isStreamingActive: () => boolean
  readWallpaperContextFill?: () => number
  onWallpaperEdit?: WallpaperControllerConfig['onOpticsEdit']
  /** Replay a still-active studio preview after the deferred wallpaper module arrives. */
  onWallpaperControllerReady?: () => void
  betaState: PrismBetaEngineState
}

/** An enabled-only engine group; disabling destroys it and re-enabling creates a fresh group. */
export class PrismEngines {
  /** Streaming text reveal highlights. */
  readonly inkStream: InkStreamController
  /** Native component transition choreography. */
  readonly motionChoreography: MotionChoreographyController
  /** Composer caret rendering. */
  readonly smoothCaret: SmoothCaretController
  /** Optical composer edge rendering. */
  readonly rimCanvas: PrismRimCanvasController
  /** Native component visual enhancements. */
  readonly workbench: WorkbenchEnhancer
  /** Long native user prompts with a theme-owned collapse/expand control. */
  readonly promptCollapse: PromptCollapseController
  /** Optional host string localization. */
  readonly hostI18n: HostI18nRuntime
  /** Pixel whale rendering and interaction. */
  readonly deepyMascot: DeepyMascotController
  /** Home background ripple rendering. */
  readonly homeRipple: HomeRippleController
  /** Conversation background aura rendering. */
  readonly convAura: ConvAuraController
  /** Native model selector brand glyphs. */
  readonly modelGlyphs: ModelGlyphController
  /** Native reasoning-effort controls and memory. */
  readonly effortSlider: EffortSliderController
  /** Lightweight winter detail sharing the document observer and frame scheduler. */
  readonly seasonalSnow: SeasonalSnowController
  /** Slider driven over the official model menu's effort radios. */
  private readonly effortMenu: EffortMenuBridge
  private readonly contextMenu: ConditionalController<ContextMenuBtwConfig, ContextMenuBtwController>
  private readonly diff: ConditionalController<InlineDiffControllerConfig, InlineDiffController>
  private readonly omni: ConditionalController<OmniControllerConfig, OmniController>
  private readonly thought: ConditionalController<ThoughtTranslatorConfig & { enabled: boolean }, ThoughtTranslatorController>
  private readonly suggester: ConditionalController<GhostSuggesterConfig, GhostSuggesterController>
  private readonly wallpaper: ConditionalController<WallpaperControllerConfig, WallpaperController>
  private readonly domObservation: PrismDomObservation | undefined
  private readonly rippleWorker: ReturnType<typeof createRippleWorker> | undefined
  private localeCode: PrismLocaleCode
  private attached = false
  private destroyed = false
  private thoughtRead: AbortController | undefined
  private readonly resources: PrismResourceScope

  /** @param options - Current settings and native host access for one enabled lifetime. */
  constructor(private readonly options: PrismEngineOptions) {
    this.resources = new PrismResourceScope(options.onModuleError)
    const { doc, win, localeCode, settings, getSessions, getWorkspaceRoot, hasActiveSession } = options
    this.localeCode = localeCode
    try {
      this.domObservation = doc === undefined ? undefined : createPrismDomObserver(doc, undefined, { isStreaming: options.isStreamingActive })
      this.resources.add(() => this.domObservation?.dispose())
      const observeDom = this.domObservation?.subscribe
      const observeSize = this.domObservation?.observeSize
      const observeVisibility = this.domObservation?.observeVisibility
      this.localeCode = localeCode
      this.inkStream = this.resources.own(new InkStreamController(doc, observeDom))
      const nativeHost = options.nativeHost === true
      this.rippleWorker = nativeHost && win ? createRippleWorker(win) : undefined
      this.resources.add(() => this.rippleWorker?.disposeAll())
      this.motionChoreography = this.resources.own(new MotionChoreographyController(doc, observeDom, nativeHost ? {
        homeBurst: (rect) => { this.homeRipple.triggerLiftoffBurst(rect) },
        homeReturn: () => { this.homeRipple.triggerTideSwell() },
        conversationEbb: (now) => { this.convAura.triggerLiftoffEbb(now) },
        conversationStart: () => { this.convAura.triggerStart() },
        notifyMascot: (event, payload) => { this.deepyMascot.notify(event, payload) },
      } : undefined, observeVisibility, this.domObservation ? { isSkipped: this.domObservation.isSkipped } : undefined))
      this.smoothCaret = this.resources.own(new SmoothCaretController(doc, this.domObservation))
      this.rimCanvas = this.resources.own(new PrismRimCanvasController(doc, true, observeDom, this.domObservation))
      this.workbench = this.resources.own(new WorkbenchEnhancer(settings, localeCode, doc, win, observeDom))
      this.promptCollapse = this.resources.own(new PromptCollapseController(
        doc, win, localeCode, observeDom, observeSize,
      ))
      this.promptCollapse.configure(settings.enabled, localeCode)
      this.hostI18n = this.resources.own(new HostI18nRuntime(doc, observeDom, this.domObservation?.tasks))
      const getActiveSessionId = options.getActiveSessionId
      this.seasonalSnow = this.resources.own(new SeasonalSnowController(doc, observeDom, getActiveSessionId, observeSize, observeVisibility, this.domObservation?.isBusy))
      this.deepyMascot = this.resources.own(new DeepyMascotController(doc, getSessions, observeDom, getActiveSessionId, observeSize))
      this.homeRipple = this.resources.own(new HomeRippleController(doc, observeDom, getSessions, nativeHost, this.rippleWorker))
      this.convAura = this.resources.own(new ConvAuraController(doc, getSessions, observeDom, nativeHost, getActiveSessionId, this.rippleWorker))
      this.modelGlyphs = this.resources.own(new ModelGlyphController(doc, observeDom))
      this.effortSlider = this.resources.own(new EffortSliderController(doc))
      this.effortMenu = this.resources.own(new EffortMenuBridge({ doc, observeDom, enabled: false, label: '', reduceMotion: false, material: 'starfield' }))
      const getContextSessionId = () => options.getActiveSessionId?.() ?? getSessions()?.list.getSnapshot().current
      this.contextMenu = this.resources.own(new ConditionalController<ContextMenuBtwConfig, ContextMenuBtwController>(
        {
          enabled: false, localeCode, hasActiveSession, getSessionId: getContextSessionId,
          hasCommand: options.hasCommand, doc, win,
        }, { load: () => this.loadFactory('context-menu') },
        { release: (controller) => { controller.configure({ enabled: false }) }, onLoadError: options.onModuleError },
      ))
      this.diff = this.resources.own(new ConditionalController<InlineDiffControllerConfig, InlineDiffController>(
        { enabled: false, localeCode, getWorkspaceRoot, doc, win }, { load: () => this.loadFactory('inline-diff') },
        { release: (controller) => { controller.configure({ enabled: false }) }, onLoadError: options.onModuleError },
      ))
      this.omni = this.resources.own(new ConditionalController<OmniControllerConfig, OmniController>(
        {
          enabled: false, linkTarget: settings.linkTarget, localeCode, getWorkspaceRoot,
          doc, win, observeDom, onOpenPane: options.onOpenOmniPane, onOpenWeb: options.onOpenWeb,
        },
        { load: () => this.loadFactory('omni') },
        { release: (controller) => { controller.configure({ enabled: false }) }, onLoadError: options.onModuleError },
      ))
      this.thought = this.resources.own(new ConditionalController<ThoughtTranslatorConfig & { enabled: boolean }, ThoughtTranslatorController>({
        enabled: false, mode: 'off', trigger: 'preload', view: 'immersive', translateToolSummaries: false,
        translateTitles: false, localeCode, doc, win, observeDom, observeVisibility, tasks: this.domObservation?.tasks,
      }, { load: () => this.loadFactory('thought') }, {
        release: (controller) => { controller.configure({ mode: 'off' }) }, onLoadError: options.onModuleError,
      }))
      this.suggester = this.resources.own(new ConditionalController<GhostSuggesterConfig, GhostSuggesterController>({
        enabled: false, localeCode, getSessionId: () => options.getActiveSessionId?.() ?? getSessions()?.list.getSnapshot().current,
        isStreaming: options.isStreamingActive, doc, win, observeDom,
      }, { load: () => this.loadFactory('suggester') }, {
        onLoadError: options.onModuleError,
        onUpdate: update => Object.assign(options.betaState.suggester ??= {}, update),
      }))
      this.wallpaper = this.resources.own(new ConditionalController<WallpaperControllerConfig, WallpaperController>({ enabled: false, doc, win, observeDom, observeSize,
        isStreaming: options.isStreamingActive, isPerfBusy: this.domObservation?.isBusy, onOpticsEdit: options.onWallpaperEdit,
        readAgentSignals: () => {
          const streaming = options.isStreamingActive()
          const phase = this.convAura.getPhase()
          return {
            phase: phase === 'awaiting-decision' ? 'approval' : phase === 'error-halted' ? 'error'
              : phase === 'idle' && streaming ? 'running' : phase,
            streaming, vialFill: options.readWallpaperContextFill?.() ?? 0,
          }
        } },
        { load: () => this.loadFactory('wallpaper') }, {
          onLoadError: options.onModuleError,
          canActivate: config => config.source === 'builtin' || Boolean(config.mediaPath?.trim()),
          onUpdate: update => Object.assign(options.betaState.wallpaper ??= {}, update),
          onInstance: () => options.onWallpaperControllerReady?.(),
        }))
    } catch (error) {
      this.resources.dispose()
      throw error
    }
  }

  private async loadFactory<Name extends keyof DeferredFactories>(name: Name): Promise<DeferredFactories[Name]> {
    const module = await this.options.loadModule(`@deepseek-ai/dsh-client-ui-prism/deferred/${name}`)
    return (module as { create: DeferredFactories[Name] }).create
  }

  /**
   * Apply settings to opt-in engines without allocating disabled controllers.
   * @param settings - Current theme settings.
   * @param localeCode - Current resolved locale.
   * @param flags - Confirmed host translation flags.
   */
  configureOptional(settings: PrismSettings, localeCode: PrismLocaleCode, flags?: { toolSummaries: boolean; titles: boolean }): void {
    if (this.destroyed) return
    this.localeCode = localeCode
    if (flags) this.options.betaState.thought = { ...flags }
    const thoughtFlags = this.options.betaState.thought
    const omniEnabled = settings.enabled && settings.omniModule === 'on'
    this.promptCollapse.configure(settings.enabled, localeCode)
    this.effortMenu.configure({
      enabled: settings.enabled && settings.effortSliderModule !== 'off',
      label: translatePrism(localeCode, 'effortSliderTitle'),
      reduceMotion: settings.motionLevel === 'off' || settings.motionLevel === 'subtle'
        || Boolean(this.options.win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches && !settings.ignoreReducedMotion),
      material: settings.effortSliderMaterial,
    })
    this.contextMenu.configure({ enabled: settings.contextMenu, localeCode })
    this.diff.configure({
      enabled: settings.inlineDiff === 'on', localeCode,
      onOpenInSidebar: omniEnabled ? (target) => {
        this.options.onOpenOmniPane({ target, workspaceRoot: this.options.getWorkspaceRoot() })
      } : undefined,
    })
    this.omni.configure({ enabled: omniEnabled, linkTarget: settings.linkTarget, localeCode })
    this.thought.configure({
        settingsRevision: thoughtFlags?.revision,
      enabled: settings.thoughtTranslate !== 'off', mode: settings.thoughtTranslate,
      trigger: settings.thoughtTrigger, view: settings.thoughtView,
      translateToolSummaries: thoughtFlags?.toolSummaries ?? false, translateTitles: thoughtFlags?.titles ?? false, localeCode,
      onOpenOmni: omniEnabled ? (target) => { this.options.onOpenOmniPane({ target }) } : undefined,
    })
    this.suggester.configure({ localeCode })
    if (settings.thoughtTranslate === 'off') {
      this.thoughtRead?.abort()
      this.thoughtRead = undefined
    } else if (!thoughtFlags && !this.thoughtRead) {
      const read = new AbortController()
      this.thoughtRead = read
      void callPrismApi<{ translateToolSummaries?: boolean; translateTitles?: boolean; revision?: string }>('/prism-api/thought/rpc', {
        body: { action: 'get-config' }, signal: read.signal, doc: this.options.doc,
      }).then(state => {
        if (read.signal.aborted || this.destroyed || this.options.betaState.thought) return
        this.options.betaState.thought = { toolSummaries: state.translateToolSummaries === true, titles: state.translateTitles === true, revision: state.revision }
        this.thought.configure({ translateToolSummaries: state.translateToolSummaries === true, translateTitles: state.translateTitles === true, settingsRevision: state.revision })
      }).catch(() => { /* The normal settings panel can retry an unavailable optional service. */ })
        .finally(() => { if (this.thoughtRead === read) this.thoughtRead = undefined })
    }
  }

  /**
   * Apply confirmed suggestion settings, loading its controller only when enabled.
   * @param update - Confirmed live host suggester settings.
   */
  configureSuggester(update: Partial<GhostSuggesterConfig>): void { this.suggester.configure(update) }

  /**
   * Apply confirmed wallpaper settings, loading its controller only for enabled media.
   * @param update - Confirmed live host wallpaper settings.
   */
  configureWallpaper(update: Partial<WallpaperControllerConfig>): void { this.wallpaper.configure(update) }

  /** Paint the current renderer only. ConditionalController.configure also records a confirmed update. */
  previewWallpaperVisual(patch: WallpaperVisualPatch): void { this.wallpaper.current?.configure(patch) }
  syncWallpaperAgentSignals(): void { this.wallpaper.current?.syncAgentSignals() }
  /** Mark a short shared activity lease for native controllers that just changed layout. */
  bumpBusy(durationMs?: number): void {
    this.domObservation?.bumpBusy(durationMs)
    this.domObservation?.pruneDetached()
  }

  /** Clear translation cache only when its controller exists. */
  clearThoughtCache(): void { this.thought.current?.clearClientCache() }

  /** Clear prediction cache only when its controller exists. */
  clearSuggesterCache(): void { this.suggester.current?.clearCache() }

  /** Attach configured engines once for this enabled lifetime. */
  attach(): void {
    if (this.destroyed || this.attached) return
    this.attached = true
    this.inkStream.attach()
    this.motionChoreography.attach()
    this.smoothCaret.attach()
    this.rimCanvas.attach()
    this.workbench.attach()
    this.promptCollapse.attach()
    this.deepyMascot.attach()
    this.homeRipple.attach()
    this.convAura.attach()
    this.modelGlyphs.attach()
    this.effortSlider.attach()
    this.effortMenu.attach()
    this.seasonalSnow.attach()
    const { doc, betaState } = this.options
    if (doc === undefined) return
    const boot = getPrismBootFlags(doc)
    if (typeof betaState.suggester?.enabled === 'boolean') {
      this.configureSuggester({ ...betaState.suggester, localeCode: this.localeCode })
    } else if (boot.suggesterEnabled) {
      void this.suggester.hydrate(async (signal) => {
        const state = await callPrismApi<Partial<GhostSuggesterConfig> & { ok?: boolean }>('/prism-api/suggester/rpc', {
          method: 'POST', body: { action: 'get-config' }, signal, doc,
        })
        return {
          enabled: state.ok !== false && state.enabled === true,
          ...(typeof state.ttlMinutes === 'number' && Number.isFinite(state.ttlMinutes) && state.ttlMinutes > 0
            ? { ttlMinutes: state.ttlMinutes } : {}),
        }
      })
    }
    if (typeof betaState.wallpaper?.enabled === 'boolean') {
      this.configureWallpaper(betaState.wallpaper)
    } else if (boot.wallpaperEnabled) {
      void this.wallpaper.hydrate(async (signal) => {
        const state = await callPrismApi<Partial<WallpaperControllerConfig> & { ok?: boolean; dimOverlay?: number; mediaType?: string }>(
          '/prism-api/wallpaper/rpc', { method: 'POST', body: { action: 'get-config' }, signal, doc },
        )
        const config: Partial<WallpaperControllerConfig> = {
          ...normalizeWallpaperOptics(state),
          enabled: state.ok !== false && state.enabled === true,
          mediaPath: typeof state.mediaPath === 'string' ? state.mediaPath : '',
          mediaRecipes: state.mediaRecipes,
          steamSceneId: typeof state.steamSceneId === 'string' ? state.steamSceneId : '',
          steamArtworkId: typeof state.steamArtworkId === 'string' ? state.steamArtworkId : '',
          liveScene: readWallpaperLiveScene(state.liveScene),
          restoreLiveScene: state.restoreLiveScene === true,
        }
        const kind = state.mediaKind ?? state.mediaType
        if (kind === 'image' || kind === 'video') config.mediaKind = kind
        for (const key of ['opacity', 'blurPx', 'dimOpacity'] as const) {
          const value = state[key]
          if (typeof value === 'number' && Number.isFinite(value)) config[key] = value
        }
        if (typeof state.dimOverlay === 'number' && Number.isFinite(state.dimOverlay)) config.dimOpacity = state.dimOverlay
        if (state.convOverlay === null || typeof state.convOverlay === 'number') config.convOverlay = state.convOverlay
        if (state.fit === 'cover' || state.fit === 'contain') config.fit = state.fit
        if (typeof state.pauseOnBlur === 'boolean') config.pauseOnBlur = state.pauseOnBlur
        return config
      })
    }
  }

  /** Release engine-owned DOM, observers, listeners, timers, animation frames, and requests. */
  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.thoughtRead?.abort()
    this.resources.dispose()
  }
}
