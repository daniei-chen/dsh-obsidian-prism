/**
 * Feature #20 — Custom Wallpaper Studio Beta Controller.
 * Zero DOM/observer/listener footprint when disabled.
 * Supports image & video (<=8 MiB Blob fallback when needed), blur/opacity/dim/fit,
 * pause-on-blur 0fps + decoder release on destroy(), browser-hole avoidance,
 * and stamps `data-ag-cs-wallpaper="true"` so ripples/auras suppress automatically.
 */

import { buildPrismApiUrl, callPrismApi, getPrismBootFlags, PrismApiError, PRISM_API_DEFAULT_TIMEOUT_MS } from './prism-api.ts'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import { normalizeWallpaperOptics, WALLPAPER_OPTICS_DEFAULTS, type WallpaperOptics } from '../../shared/wallpaper-optics.ts'
import { computeWallpaperMediaKey, isWallpaperRecipeCustomized, MAX_WALLPAPER_EXPOSURE } from '../../shared/wallpaper-recipes.ts'
import { WallpaperOpticsController } from './wallpaper-optics.ts'
import { ensureWallpaperStage } from './wallpaper-stage-dom.ts'
import { WallpaperComparison, WALLPAPER_COMPARE_CLOSE, WALLPAPER_COMPARE_STATE, WALLPAPER_COMPARE_TOGGLE } from './wallpaper-comparison.ts'
import { decodeBase64ToBytes, parseHotkeySpec } from './wallpaper-upstream/runtime-curator.cjs'
import { isEditableTarget } from './wallpaper-upstream/living-stage.cjs'
import type { WallpaperImageCompanions } from './wallpaper-upstream/stage-bridge.cjs'
import '../styles/wallpaper-optics.css'
import '../styles/wallpaper-surfaces.css'
// Pinned beta.10 stage/theater/secondary selectors. The native adapter supplies
// the live/stage attributes while Harness keeps ownership of its shell nodes.
import '../styles/wallpaper-upstream.css'
import '../styles/wallpaper-native-compat.css'
import { isAssistantTranscriptChurn, mutationElement } from './mutation-scope.ts'
import { readWallpaperLiveScene, type WallpaperLiveScene } from '../../shared/wallpaper-live-scene.ts'
import { readWallpaperRuntimeStatus, WALLPAPER_RUNTIME_STATUS_EVENT, type WallpaperRuntimeStatus } from '../../shared/wallpaper-runtime-status.ts'
import { mountLiveWallpaper } from './wallpaper-live-renderer.ts'
import { isPrismMotionSuspended, MOTION_VISIBILITY_EVENT } from './window-visibility.ts'

/** Object-fit sizing strategy for background wallpapers. */
export type WallpaperFit = 'cover' | 'contain'

/** Configuration options for {@link WallpaperController}. */
export interface WallpaperControllerConfig extends Partial<WallpaperOptics> {
  enabled: boolean
  mediaPath?: string | undefined
  steamSceneId?: string | undefined
  steamArtworkId?: string | undefined
  mediaKind?: 'image' | 'video' | undefined
  opacity?: number | undefined
  blurPx?: number | undefined
  dimOpacity?: number | undefined
  convOverlay?: number | null | undefined
  fit?: WallpaperFit | undefined
  pauseOnBlur?: boolean | undefined
  mediaRecipes?: unknown
  liveScene?: WallpaperLiveScene | null
  restoreLiveScene?: boolean
  /** Construction-only owner subscription; omission creates a standalone observation owner. */
  observeDom?: PrismDomSubscribe | undefined
  observeSize?: import('./dom-observation.ts').PrismObserveSize | undefined
  doc?: Document | undefined
  win?: Window | undefined
  /** Native signal and revision-safe edit owner; construction-only capabilities. */
  isStreaming?: () => boolean
  readAgentSignals?: import('./wallpaper-living.ts').WallpaperLivingOptions['readAgentSignals']
  isPerfBusy?: () => boolean
  onOpticsEdit?: (patch: Partial<WallpaperOptics>) => void
}

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v)$/i
const MAX_BLOB_FALLBACK_BYTES = 8 * 1024 * 1024
// Preserve beta.10's bounded first-paint wait for a new local image or video.
const IMAGE_REVEAL_WAIT_MS = 320
const VIDEO_REVEAL_WAIT_MS = 380
// The beta.10 wallpaper runtime retries one source load after 240 ms.
const VIDEO_RETRY_DELAY_MS = 240
const VIDEO_LOAD_TIMEOUT_MS = 6500
const VIDEO_PALETTE_RESAMPLE_DELAYS_MS = [120, 280, 520] as const
const WALLPAPER_RESTORE_TIMEOUT_MS = 30_000
const WALLPAPER_MEDIA_TIMEOUT_MS = PRISM_API_DEFAULT_TIMEOUT_MS

type WallpaperRenderMode = 'idle' | 'loading' | 'http' | 'builtin' | 'blob-fallback' | 'live-scene' | 'fallback-builtin'
type WallpaperRequestError = 'bridge-offline' | 'rpc-timeout' | 'rpc-error'

interface WallpaperDeadline {
  signal: AbortSignal
  timedOut: () => boolean
  dispose: () => void
}

type WallpaperVideoElement = HTMLVideoElement & {
  __agRvfcHandle?: number
  cancelVideoFrameCallback?: (handle: number) => void
}

function readImageCompanions(response: Response, doc: Document): WallpaperImageCompanions | undefined {
  const metadata = response.headers.get('x-prism-wallpaper-companions') ?? ''
  const match = /^(recent-[a-f0-9]{24}):(fg,depth|fg|depth)$/.exec(metadata)
  if (!match) return undefined
  const kinds = match[2]!.split(',')
  const route = `/prism-api/wallpaper/media/companion/${match[1]}`
  return {
    ...(kinds.includes('fg') ? { companionFgUrl: buildPrismApiUrl(`${route}/fg`, true, doc) } : {}),
    ...(kinds.includes('depth') ? { companionDepthUrl: buildPrismApiUrl(`${route}/depth`, true, doc) } : {}),
  }
}

function waitForWallpaperAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    void promise.catch(() => {})
    return Promise.reject(signal.reason)
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      cleanup()
      reject(signal.reason)
    }
    const cleanup = () => signal.removeEventListener('abort', onAbort)
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      value => { cleanup(); resolve(value) },
      error => { cleanup(); reject(error) },
    )
  })
}

function createWallpaperDeadline(signal: AbortSignal, timeoutMs: number): WallpaperDeadline {
  const controller = new AbortController()
  let timedOut = false
  const forwardAbort = () => controller.abort(signal.reason)
  if (signal.aborted) {
    forwardAbort()
  } else {
    signal.addEventListener('abort', forwardAbort, { once: true })
  }
  const timer = timeoutMs > 0 && !signal.aborted
    ? setTimeout(() => {
      timedOut = true
      controller.abort(new DOMException('Wallpaper media request timed out', 'TimeoutError'))
    }, timeoutMs)
    : undefined
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose: () => {
      if (timer !== undefined) clearTimeout(timer)
      signal.removeEventListener('abort', forwardAbort)
    },
  }
}

function wallpaperResponseError(payload: { ok?: boolean; offline?: boolean; code?: string }): WallpaperRequestError {
  if (payload.offline === true || payload.code === 'offline' || payload.code === 'bridge-offline') return 'bridge-offline'
  if (payload.code === 'rpc-timeout') return 'rpc-timeout'
  return 'rpc-error'
}

function wallpaperThrownError(error: unknown): WallpaperRequestError | undefined {
  if (error instanceof DOMException && error.name === 'AbortError') return undefined
  if (error instanceof PrismApiError) return error.code === 'offline' ? 'bridge-offline' : error.code
  return 'rpc-error'
}

function isWallpaperRequestError(error: string): error is WallpaperRequestError {
  return error === 'bridge-offline' || error === 'rpc-timeout' || error === 'rpc-error'
}

/** Controller rendering image/video background wallpapers with pause-on-blur lifecycle. */
export class WallpaperController {
  private enabled = false
  private mediaPath = ''
  private steamSceneId = ''
  private steamArtworkId = ''
  private mediaKind: 'image' | 'video' = 'image'
  private opacity = 0.42
  private blurPx = 0
  private dimOpacity = 0.28
  private convOverlay: number | null = null
  private fit: WallpaperFit = 'cover'
  private readonly doc: Document
  private readonly win: Window
  private optics: WallpaperOptics = { ...WALLPAPER_OPTICS_DEFAULTS }
  private mediaRecipes: unknown
  private liveScene: WallpaperLiveScene | null = null
  private liveRenderer: ReturnType<typeof mountLiveWallpaper> = null
  private restoreLiveScene = false
  private sceneRestoreRequest: AbortController | undefined
  private readonly reducedMotion: MediaQueryList | undefined
  private readonly optical: WallpaperOpticsController
  private readonly comparison: WallpaperComparison
  private readonly isStreaming: (() => boolean) | undefined
  private readonly isBusy: (() => boolean) | undefined
  private comparisonActive = false
  private peekHotkey = parseHotkeySpec(WALLPAPER_OPTICS_DEFAULTS.peekHotkey)
  private keyboardPeek = false
  private controlPeek = false
  private attached = false
  private rootEl: HTMLDivElement | null = null
  private videoEl: HTMLVideoElement | null = null
  private videoPlayBlocked = false
  private videoPlayPending = false
  private videoRecovery: { watch(): void; pause(): void; dispose(): void } | undefined
  private videoMuteGuard: { video: HTMLVideoElement; onVolumeChange: () => void } | undefined
  private imageEl: HTMLImageElement | null = null
  private imageCompanions: WallpaperImageCompanions | undefined
  private mediaReveal: { stage: HTMLElement; media: HTMLImageElement | HTMLVideoElement; timer: number } | undefined
  private objectUrl: string | null = null
  private renderMode: WallpaperRenderMode = 'idle'
  private lastError = ''
  private lastPublishedRuntimeStatus = ''
  private readonly observeDom: PrismDomSubscribe
  private observation: PrismDomSubscription | null = null
  private renderToken = 0
  private imageRenderToken = 0
  private bootRequest: AbortController | null = null
  private mediaRequest: AbortController | null = null
  private readonly pendingRequests = new Set<AbortController>()
  private readonly onCompareToggle = (event: Event): void => {
    const label = (event as CustomEvent<unknown>).detail
    if (typeof label === 'string' && label) this.comparison.toggle(label)
  }
  private readonly onCompareClose = (): void => this.comparison.close()
  private readonly onCompareState = (): void => {
    const active = this.doc.documentElement.hasAttribute('data-ag-prism-wp-split')
    if (active === this.comparisonActive) return
    this.comparisonActive = active
    if (this.enabled && this.rootEl) this.optical.syncComparison()
  }
  private readonly onPeek = (event: Event): void => {
    this.controlPeek = (event as CustomEvent).detail === true && this.canPeek()
    this.applyPeek()
  }

  private canPeek(): boolean {
    const html = this.doc.documentElement
    return this.enabled && Boolean(this.rootEl) && !this.doc.hidden && !html.hasAttribute('data-ag-prism-wallpaper-hole')
      && !html.hasAttribute('data-prism-theme-transition')
  }

  private applyPeek(refresh = true): void {
    const html = this.doc.documentElement
    const active = (this.controlPeek || this.keyboardPeek) && this.canPeek()
    if (html.hasAttribute('data-prism-wallpaper-peek') === active) return
    html.toggleAttribute('data-prism-wallpaper-peek', active)
    if (refresh) this.syncPresentation()
  }

  private releasePeek(refresh = true): void {
    this.controlPeek = this.keyboardPeek = false
    this.applyPeek(refresh)
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.isComposing) return
    const key = event.key.toLowerCase()
    if (key === 'escape' && this.keyboardPeek) { this.releasePeek(); return }
    if (event.repeat || !this.canPeek() || this.isNativeEditor(event.target) || this.isNativeEditor(this.doc.activeElement)) return
    const hk = this.peekHotkey
    if (event.altKey === hk.alt && event.shiftKey === hk.shift && event.ctrlKey === hk.ctrl && event.metaKey === hk.meta && key === hk.key) {
      this.keyboardPeek = true
      this.applyPeek()
      event.preventDefault()
    }
  }

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (!this.keyboardPeek) return
    const key = event.key.toLowerCase()
    if (key === this.peekHotkey.key || ['alt', 'shift', 'control', 'meta'].includes(key)) {
      this.keyboardPeek = false
      this.applyPeek()
    }
  }

  private isNativeEditor(target: EventTarget | null): boolean {
    return isEditableTarget(target) || target instanceof Element
      && Boolean(target.closest('[contenteditable]:not([contenteditable="false"]), [role="textbox"], .xterm'))
  }

  private readonly onBlurOrHidden = (): void => {
    this.releasePeek()
    /* v8 ignore next -- listener bound only while enabled */
    if (!this.enabled) return
    if (isPrismMotionSuspended(this.doc)) {
      this.pauseVideo()
    }
  }

  private readonly onFocusOrVisible = (): void => {
    /* v8 ignore next -- listener bound only while enabled */
    if (!this.enabled) return
    if (!this.canPeek()) this.releasePeek()
    if (isPrismMotionSuspended(this.doc) || this.doc.documentElement.hasAttribute('data-prism-theme-transition')
      || this.doc.documentElement.getAttribute('data-ag-prism-wallpaper-hole') === 'true') {
      this.pauseVideo()
    } else {
      this.resumeVideo()
    }
  }

  private readonly onPlaybackGesture = (event: Event): void => {
    if (!event.isTrusted || !this.videoPlayBlocked) return
    this.videoPlayBlocked = false
    this.onFocusOrVisible()
  }

  constructor(config: WallpaperControllerConfig) {
    this.doc = config.doc ?? document
    this.win = config.win ?? window
    this.isStreaming = config.isStreaming
    this.isBusy = config.isPerfBusy
    this.reducedMotion = this.win.matchMedia?.('(prefers-reduced-motion: reduce)')
    this.optical = new WallpaperOpticsController(this.doc, this.win,
      { isStreaming: config.isStreaming, readAgentSignals: config.readAgentSignals,
        isPerfBusy: config.isPerfBusy, edit: config.onOpticsEdit }, config.observeSize)
    this.comparison = new WallpaperComparison(this.doc, this.win)
    this.observeDom = config.observeDom ?? createPrismDomObserver(this.doc).subscribe
    this.configure(config)
  }

  /** Current render/error snapshot without changing wallpaper configuration. */
  getDebugState(): {
    enabled: boolean
    source: 'local' | 'builtin'
    mediaKind: 'image' | 'video'
    mediaPath: string
    renderMode: WallpaperRenderMode
    lastError: string
    mediaFallback: string
  } {
    return {
      enabled: this.enabled,
      source: this.optics.source,
      mediaKind: this.mediaKind,
      mediaPath: this.mediaPath,
      renderMode: this.renderMode,
      lastError: this.lastError,
      mediaFallback: this.rootEl?.getAttribute('data-prism-wallpaper-media-fallback') ?? '',
    }
  }

  /**
   * Apply wallpaper settings and render or tear down the wallpaper backdrop.
   * @param config - Partial configuration update.
   */
  configure(config: Partial<WallpaperControllerConfig>): void {
    const source = `${this.optics.source}:${this.optics.builtinId}:${this.mediaKind}:${this.mediaPath}`
    const sceneId = this.liveScene?.id
    const sceneSequence = this.liveScene?.switchSeq ?? 0
    const previousHotkey = this.optics.peekHotkey
    this.optics = normalizeWallpaperOptics(config, this.optics)
    if (previousHotkey !== this.optics.peekHotkey) {
      this.peekHotkey = parseHotkeySpec(this.optics.peekHotkey)
      this.releasePeek(false)
    }
    this.bootRequest?.abort()
    this.bootRequest = null
    if (typeof config.mediaPath === 'string') {
      if (this.mediaPath !== config.mediaPath.trim()) {
        this.steamSceneId = ''
        this.steamArtworkId = ''
      }
      this.mediaPath = config.mediaPath.trim()
      this.mediaKind = config.mediaKind ?? (VIDEO_EXT_RE.test(this.mediaPath) ? 'video' : 'image')
    } else if (config.mediaKind) {
      this.mediaKind = config.mediaKind
    }
    if (typeof config.steamSceneId === 'string') this.steamSceneId = config.steamSceneId
    if (typeof config.steamArtworkId === 'string') this.steamArtworkId = config.steamArtworkId
    if (typeof config.opacity === 'number' && Number.isFinite(config.opacity)) {
      this.opacity = Math.max(0.05, Math.min(MAX_WALLPAPER_EXPOSURE, config.opacity))
    }
    if (Object.hasOwn(config, 'mediaRecipes')) this.mediaRecipes = config.mediaRecipes
    if (Object.hasOwn(config, 'liveScene')) this.liveScene = readWallpaperLiveScene(config.liveScene)
    if (typeof config.restoreLiveScene === 'boolean') this.restoreLiveScene = config.restoreLiveScene
    if (typeof config.blurPx === 'number') {
      this.blurPx = Math.max(0, Math.min(24, config.blurPx))
    }
    if (typeof config.dimOpacity === 'number') {
      this.dimOpacity = Math.max(0, Math.min(0.85, config.dimOpacity))
    }
    if (config.convOverlay === null) this.convOverlay = null
    else if (typeof config.convOverlay === 'number' && Number.isFinite(config.convOverlay)) {
      this.convOverlay = Math.max(0, Math.min(1, config.convOverlay))
    }
    if (config.fit === 'cover' || config.fit === 'contain') {
      this.fit = config.fit
    }
    // Retain pauseOnBlur for imported configuration compatibility; native motion
    // follows measured overlap rather than focus, including previously saved true.
    if (typeof config.enabled === 'boolean') {
      this.enabled = config.enabled
      this.publishRuntimeStatus()
    }

    if (!this.enabled || this.optics.source === 'local' && !this.mediaPath) {
      this.destroy()
      return
    }

    this.attach()
    if (this.liveRenderer && this.liveScene?.id === sceneId && this.liveScene?.switchSeq !== undefined
      && this.liveScene.switchSeq > sceneSequence && this.liveScene.workshopId) {
      const cover = buildPrismApiUrl(`/prism-api/wallpaper/media?path=${encodeURIComponent(this.mediaPath)}`, true, this.doc)
      this.liveRenderer.switchScene(cover, this.liveScene.switchSeq, this.liveScene.workshopId)
      this.syncPresentation()
      this.onFocusOrVisible()
      return
    }
    if (`${this.optics.source}:${this.optics.builtinId}:${this.mediaKind}:${this.mediaPath}` === source
      && sceneId === this.liveScene?.id && (this.imageEl || this.videoEl || this.liveRenderer || this.mediaRequest || this.optical.activeBuiltin)) {
      this.syncPresentation()
      this.resumeVideo()
      this.maybeRestoreLiveScene()
    } else void this.renderWallpaper()
  }

  private syncPresentation(): void {
    const root = this.rootEl
    if (!root) return
    const fallback = root.hasAttribute('data-prism-wallpaper-media-fallback')
    const optics = fallback ? { ...this.optics, source: 'builtin' as const } : this.optics
    const mediaKey = computeWallpaperMediaKey({
      ...this.optics, mediaPath: this.mediaPath, steamSceneId: this.steamSceneId, steamArtworkId: this.steamArtworkId,
    })
    const customized = !fallback && isWallpaperRecipeCustomized(this.mediaRecipes, mediaKey)
    this.optical.liveMedia = this.liveRenderer
    this.optical.setMediaInfo(fallback ? '' : this.mediaPath, this.fit, this.imageCompanions, fallback ? '' : mediaKey)
    this.optical.configure(root, optics, this.opacity, this.imageEl ?? this.videoEl ?? undefined, this.blurPx, customized)
    if (this.convOverlay === null) this.doc.documentElement.style.removeProperty('--ag-prism-wp-conv-scrim')
    else this.doc.documentElement.style.setProperty('--ag-prism-wp-conv-scrim', `${Math.round(this.convOverlay * 100)}%`)
    root.style.setProperty('--ag-wp-opacity', String(this.opacity))
    root.style.setProperty('--ag-wp-blur', `${this.blurPx}px`)
    root.style.setProperty('--ag-wp-dim', String(this.dimOpacity))
    root.style.setProperty('--ag-wp-fit', this.fit)
    const media = this.imageEl ?? this.videoEl ?? (!this.liveRenderer ? root.querySelector('canvas') : null)
    if (media) {
      media.style.opacity = this.imageEl && this.optical.imageStageActive ? '0' : String(this.opacity)
      media.style.filter = this.imageEl && this.optical.imageStageActive ? 'none' : this.blurPx > 0 ? `blur(${this.blurPx}px)` : 'none'
      media.style.objectFit = this.fit
    }
    const stage = root.querySelector<HTMLElement>('.ag-prism-wp-webgl')
    if (stage) stage.style.opacity = String(this.opacity)
    const scrim = root.querySelector<HTMLElement>('.ag-prism-wallpaper-scrim')
    if (scrim) scrim.style.opacity = String(this.dimOpacity)
    const html = this.doc.documentElement
    const image = this.imageEl
    this.comparison.sync(root, this.imageRenderToken === this.renderToken && image && image.naturalWidth > 0
      && !html.hasAttribute('data-ag-prism-wallpaper-hole') && !html.hasAttribute('data-prism-wallpaper-peek') ? image : undefined)
    this.publishRuntimeStatus()
  }

  /** Pull wallpaper settings from host RPC when enabled in boot metadata. */
  async syncFromHostIfBootFlagEnabled(): Promise<void> {
    if (!getPrismBootFlags(this.doc).wallpaperEnabled) return
    this.bootRequest?.abort()
    const request = this.beginPendingRequest()
    this.bootRequest = request
    try {
      const state = await callPrismApi<Partial<WallpaperOptics> & {
        ok?: boolean
        offline?: boolean
        code?: string
        enabled?: boolean
        mediaPath?: string
        mediaType?: 'image' | 'video' | ''
        mediaKind?: 'image' | 'video'
        opacity?: number
        blurPx?: number
        dimOverlay?: number
        dimOpacity?: number
        convOverlay?: number | null
        fit?: WallpaperFit
        pauseOnBlur?: boolean
        mediaRecipes?: unknown
        steamSceneId?: string
        steamArtworkId?: string
        liveScene?: unknown
        restoreLiveScene?: boolean
      }>('/prism-api/wallpaper/rpc', {
        method: 'POST',
        body: { action: 'get-config' },
        signal: request.signal,
        doc: this.doc,
        timeoutMs: PRISM_API_DEFAULT_TIMEOUT_MS,
      })
      if (request.signal.aborted || this.bootRequest !== request) return
      if (state.ok === false) {
        this.setLastError(wallpaperResponseError(state))
        return
      }
      if (isWallpaperRequestError(this.lastError)) this.setLastError('')
      if (state.enabled && (state.source === 'builtin' || state.mediaPath)) {
        const nextKind = state.mediaKind ?? (state.mediaType === 'video' ? 'video' : state.mediaType === 'image' ? 'image' : undefined)
        const cfg: Partial<WallpaperControllerConfig> = {
          ...normalizeWallpaperOptics(state),
          enabled: true,
          mediaPath: state.mediaPath,
          mediaRecipes: state.mediaRecipes,
          steamSceneId: typeof state.steamSceneId === 'string' ? state.steamSceneId : '',
          steamArtworkId: typeof state.steamArtworkId === 'string' ? state.steamArtworkId : '',
          liveScene: readWallpaperLiveScene(state.liveScene),
          restoreLiveScene: state.restoreLiveScene === true,
        }
        if (nextKind !== undefined) cfg.mediaKind = nextKind
        if (typeof state.opacity === 'number') cfg.opacity = state.opacity
        if (typeof state.blurPx === 'number') cfg.blurPx = state.blurPx
        if (typeof state.dimOverlay === 'number') cfg.dimOpacity = state.dimOverlay
        else if (typeof state.dimOpacity === 'number') cfg.dimOpacity = state.dimOpacity
        if (state.convOverlay === null || typeof state.convOverlay === 'number') cfg.convOverlay = state.convOverlay
        if (state.fit === 'cover' || state.fit === 'contain') cfg.fit = state.fit
        if (typeof state.pauseOnBlur === 'boolean') cfg.pauseOnBlur = state.pauseOnBlur
        this.configure(cfg)
      } else if (state.enabled === false && this.enabled) {
        this.configure({ enabled: false })
      }
    } catch (error) {
      if (!request.signal.aborted && this.bootRequest === request) {
        const failure = wallpaperThrownError(error)
        if (failure) this.setLastError(failure)
      }
    } finally {
      if (this.bootRequest === request) this.bootRequest = null
      this.settlePendingRequest(request)
    }
  }

  /** Attach window visibility/blur listeners and browser-hole DOM observer. */
  attach(): void {
    if (!this.enabled || this.attached) return
    this.win.addEventListener('blur', this.onBlurOrHidden)
    this.win.addEventListener('focus', this.onFocusOrVisible)
    this.win.addEventListener(MOTION_VISIBILITY_EVENT, this.onFocusOrVisible)
    this.doc.addEventListener('visibilitychange', this.onFocusOrVisible)
    this.reducedMotion?.addEventListener?.('change', this.onFocusOrVisible)
    this.doc.addEventListener('keydown', this.onKeyDown)
    this.doc.addEventListener('keyup', this.onKeyUp)
    this.doc.addEventListener('pointerdown', this.onPlaybackGesture, true)
    this.doc.addEventListener('keydown', this.onPlaybackGesture, true)
    this.win.addEventListener('dsh:prism:wallpaper-peek', this.onPeek)
    this.win.addEventListener(WALLPAPER_COMPARE_TOGGLE, this.onCompareToggle)
    this.win.addEventListener(WALLPAPER_COMPARE_CLOSE, this.onCompareClose)
    this.win.addEventListener(WALLPAPER_COMPARE_STATE, this.onCompareState)
    this.observation = this.observeDom([
      { target: this.doc.documentElement, options: { attributes: true, attributeFilter: ['data-ag-cs-theme', 'data-ag-cs-motion', 'data-ag-cs-motion-level', 'data-ag-cs-perf-mode', 'data-ag-cs-ignore-rm', 'data-prism-theme-transition'] } },
      { target: this.doc.body, options: {
        attributes: true,
        subtree: true,
        childList: true,
        attributeFilter: ['data-has-browser-hole', 'data-browser-hole', 'data-phase', 'data-content-phase', 'data-composer-stop', 'data-conversation-session', 'data-aura-phase'],
      } },
    ], records => {
      if (records.every(record => isAssistantTranscriptChurn(record)
        || record.type === 'childList' && mutationElement(record)?.closest('#ag-prism-wallpaper-root,#ag-prism-wp-plaque,#ag-prism-wp-split-curtain'))) return
      this.syncBrowserHoleState(); this.syncPresentation(); this.onFocusOrVisible()
    })
    this.attached = true
  }

  syncAgentSignals(): void { this.optical.syncAgentSignals(); this.liveRenderer?.syncThrottle() }

  /** Release active video decoders, remove backdrop DOM, and detach listeners. */
  destroy(): void {
    this.enabled = false
    this.releasePeek(false)
    this.abortPendingRequests()
    this.bootRequest = null
    this.mediaRequest = null
    this.sceneRestoreRequest = undefined
    this.renderToken += 1
    this.releaseMediaElements()
    this.setRenderMode('idle')
    this.setLastError('')
    if (this.rootEl) {
      this.rootEl.removeAttribute('data-prism-wallpaper-media-fallback')
      this.rootEl.remove()
      this.rootEl = null
    }
    this.observation?.unsubscribe()
    this.observation = null
    const html = this.doc.documentElement
    html.removeAttribute('data-ag-cs-wallpaper')
    html.removeAttribute('data-ag-prism-wallpaper')
    html.removeAttribute('data-ag-prism-wallpaper-hole')
    html.removeAttribute('data-prism-wallpaper-peek')
    html.style.removeProperty('--ag-prism-wp-conv-scrim')
    this.publishRuntimeStatus()

    if (!this.attached) return
    this.win.removeEventListener('blur', this.onBlurOrHidden)
    this.win.removeEventListener('focus', this.onFocusOrVisible)
    this.win.removeEventListener(MOTION_VISIBILITY_EVENT, this.onFocusOrVisible)
    this.doc.removeEventListener('visibilitychange', this.onFocusOrVisible)
    this.reducedMotion?.removeEventListener?.('change', this.onFocusOrVisible)
    this.doc.removeEventListener('keydown', this.onKeyDown)
    this.doc.removeEventListener('keyup', this.onKeyUp)
    this.doc.removeEventListener('pointerdown', this.onPlaybackGesture, true)
    this.doc.removeEventListener('keydown', this.onPlaybackGesture, true)
    this.win.removeEventListener('dsh:prism:wallpaper-peek', this.onPeek)
    this.win.removeEventListener(WALLPAPER_COMPARE_TOGGLE, this.onCompareToggle)
    this.win.removeEventListener(WALLPAPER_COMPARE_CLOSE, this.onCompareClose)
    this.win.removeEventListener(WALLPAPER_COMPARE_STATE, this.onCompareState)
    this.attached = false
  }

  private async renderWallpaper(): Promise<void> {
    const token = ++this.renderToken
    this.comparison.sync(this.rootEl ?? undefined, undefined)
    this.releasePeek(false)
    this.mediaRequest?.abort()
    this.mediaRequest = null
    this.sceneRestoreRequest?.abort()
    this.sceneRestoreRequest = undefined
    const html = this.doc.documentElement
    html.setAttribute('data-ag-cs-wallpaper', 'true')
    html.setAttribute('data-ag-prism-wallpaper', 'on')
    this.publishRuntimeStatus()

    const root = this.ensureRoot()
    this.setRenderMode('loading')
    root.removeAttribute('data-prism-wallpaper-media-fallback')
    this.publishRuntimeStatus()
    if (this.lastError === 'image-decode-failed' || this.lastError === 'video-stream-blocked'
      || isWallpaperRequestError(this.lastError)) this.setLastError('')
    root.style.setProperty('--ag-wp-opacity', String(this.opacity))
    root.style.setProperty('--ag-wp-blur', `${this.blurPx}px`)
    root.style.setProperty('--ag-wp-dim', String(this.dimOpacity))
    root.style.setProperty('--ag-wp-fit', this.fit)

    this.syncBrowserHoleState()

    if (this.optics.source === 'local' && this.optical.activeBuiltin) this.optical.release()

    const streamPath = `/prism-api/wallpaper/media?path=${encodeURIComponent(this.mediaPath)}`
    const streamUrl = buildPrismApiUrl(streamPath, true, this.doc)

    if (this.optics.source === 'builtin') {
      this.releaseMediaElements()
      this.setRenderMode('builtin')
      this.setLastError('')
      this.optical.mountBuiltin(root)
      this.syncPresentation()
      if (isPrismMotionSuspended(this.doc)) this.pauseVideo()
      else this.resumeVideo()
      return
    }

    if (this.liveScene && ['127.0.0.1', 'localhost', '[::1]'].includes(this.doc.location.hostname)
      && this.mountLiveScene(root, streamUrl, this.liveScene, token)) return

    if (this.mediaKind === 'image') {
      const request = this.beginPendingRequest()
      const deadline = createWallpaperDeadline(request.signal, WALLPAPER_MEDIA_TIMEOUT_MS)
      this.mediaRequest = request
      try {
        const { src: resolvedSrc, companions, error: requestError } = await this.resolveWithSmallBlobFallback(streamUrl, deadline)
        if (request.signal.aborted || token !== this.renderToken || !this.enabled) {
          if (resolvedSrc !== streamUrl) URL.revokeObjectURL(resolvedSrc)
          return
        }
        this.mountImage(root, resolvedSrc, companions)
        if (requestError) this.setLastError(requestError)
        if (resolvedSrc !== streamUrl) this.objectUrl = resolvedSrc
        this.maybeRestoreLiveScene()
      } finally {
        deadline.dispose()
        if (this.mediaRequest === request) this.mediaRequest = null
        this.settlePendingRequest(request)
      }
    } else {
      this.mountVideo(root, streamPath, token)
    }
  }

  private maybeRestoreLiveScene(): void {
    if (!this.restoreLiveScene || this.liveScene || this.sceneRestoreRequest || this.optics.source !== 'local'
      || !['127.0.0.1', 'localhost', '[::1]'].includes(this.doc.location.hostname)) return
    const request = this.beginPendingRequest()
    const path = this.mediaPath
    this.sceneRestoreRequest = request
    this.restoreLiveScene = false
    void callPrismApi<{ ok?: boolean; offline?: boolean; code?: string; enabled?: boolean; mediaPath?: string; liveScene?: unknown }>('/prism-api/wallpaper/rpc', {
      doc: this.doc, signal: request.signal, body: { action: 'restore-live-scene' },
      timeoutMs: WALLPAPER_RESTORE_TIMEOUT_MS,
    }).then(state => {
      if (request.signal.aborted || this.sceneRestoreRequest !== request) return
      const liveScene = readWallpaperLiveScene(state.liveScene)
      if (state.ok === true && state.enabled === true && state.mediaPath === path && liveScene) {
        this.configure({ liveScene, restoreLiveScene: false })
      } else if (state.ok === false) {
        this.setLastError(wallpaperResponseError(state))
      }
    }).catch(error => {
      if (request.signal.aborted || this.sceneRestoreRequest !== request) return
      const failure = wallpaperThrownError(error)
      if (failure) this.setLastError(failure)
    }).finally(() => {
      if (this.sceneRestoreRequest === request) this.sceneRestoreRequest = undefined
      this.settlePendingRequest(request)
    })
  }

  private async readBoundedImageBlob(response: Response, signal: AbortSignal): Promise<Blob | undefined> {
    const body = response.body
    if (body && typeof body.getReader === 'function') {
      const reader = body.getReader()
      const chunks: Uint8Array<ArrayBuffer>[] = []
      let total = 0
      let complete = false
      try {
        while (true) {
          if (signal.aborted) return undefined
          const next = await waitForWallpaperAbort(reader.read(), signal)
          if (signal.aborted) return undefined
          if (next.done) {
            complete = true
            break
          }
          if (!next.value) continue
          total += next.value.byteLength
          if (total > MAX_BLOB_FALLBACK_BYTES) return undefined
          const chunk = new Uint8Array(next.value.byteLength)
          chunk.set(next.value)
          chunks.push(chunk)
        }
        const type = response.headers.get('content-type') ?? ''
        return type ? new Blob(chunks, { type }) : new Blob(chunks)
      } catch {
        return undefined
      } finally {
        if (!complete) {
          try { await reader.cancel() } catch { /* The stream may already be closed. */ }
        }
        try { reader.releaseLock() } catch { /* A partially implemented reader may not support releaseLock. */ }
      }
    }
    const blob = await waitForWallpaperAbort(response.blob(), signal)
    return !signal.aborted && blob.size <= MAX_BLOB_FALLBACK_BYTES ? blob : undefined
  }

  private async resolveWithSmallBlobFallback(
    streamUrl: string,
    deadline: WallpaperDeadline,
  ): Promise<{ src: string; companions?: WallpaperImageCompanions | undefined; error?: WallpaperRequestError }> {
    const signal = deadline.signal
    try {
      const response = await waitForWallpaperAbort(fetch(streamUrl, { credentials: 'same-origin', signal }), signal)
      if (!response.ok) return { src: streamUrl }
      const companions = readImageCompanions(response, this.doc)
      const contentLenHeader = response.headers.get('content-length')
      const declaredLen = contentLenHeader ? Number.parseInt(contentLenHeader, 10) : 0
      if (signal.aborted || declaredLen > MAX_BLOB_FALLBACK_BYTES) {
        void response.body?.cancel().catch(() => {})
        return { src: streamUrl, companions }
      }
      const blob = await this.readBoundedImageBlob(response, signal)
      if (!blob || signal.aborted || blob.size > MAX_BLOB_FALLBACK_BYTES) {
        return { src: streamUrl, companions, ...(deadline.timedOut() ? { error: 'rpc-timeout' as const } : {}) }
      }
      return { src: URL.createObjectURL(blob), companions }
    } catch {
      return {
        src: streamUrl,
        ...(deadline.timedOut() ? { error: 'rpc-timeout' as const }
          : signal.aborted ? {} : { error: 'bridge-offline' as const }),
      }
    }
  }

  private ensureRoot(): HTMLDivElement {
    if (this.rootEl) {
      this.syncRootStatus(this.rootEl)
      return this.rootEl
    }
    const existing = this.doc.getElementById('ag-prism-wallpaper-root')
    if (existing instanceof HTMLDivElement) {
      this.rootEl = existing
      this.syncRootStatus(existing)
      return existing
    }
    const root = this.doc.createElement('div')
    root.id = 'ag-prism-wallpaper-root'
    root.className = 'ag-prism-wallpaper-root'
    root.setAttribute('aria-hidden', 'true')
    root.setAttribute('data-testid', 'prism-wallpaper-root')
    const surface = this.doc.querySelector('[data-prism-conversation-surface]') ?? this.doc.body
    surface.prepend(root)
    this.rootEl = root
    this.syncRootStatus(root)
    return root
  }

  private mountImage(root: HTMLDivElement, src: string, companions?: WallpaperImageCompanions): void {
    this.releaseMediaElements()
    const img = this.doc.createElement('img')
    img.className = 'ag-prism-wallpaper-media ag-prism-wp-media'
    img.alt = ''
    img.decoding = 'async'
    const token = this.renderToken
    const ownsImage = () => this.enabled && this.renderToken === token && this.imageEl === img
    img.onload = () => {
      if (!ownsImage()) return
      this.syncPresentation()
      this.finishMediaReveal(img)
      this.publishRuntimeStatus()
    }
    const reportFailure = (requestError?: WallpaperRequestError) => {
      if (ownsImage()) this.activateBuiltinFallback(root, 'image-decode-failed', requestError)
    }
    img.onerror = () => {
      if (!ownsImage()) return
      this.finishMediaReveal(img)
      img.onerror = () => reportFailure()
      if (img.src === this.objectUrl) reportFailure()
      else void this.recoverImage(img, ownsImage).then(result => {
        if (!result.recovered) reportFailure(result.error)
      })
    }
    img.style.objectFit = this.fit
    img.style.opacity = String(this.opacity)
    img.style.filter = this.blurPx > 0 ? `blur(${this.blurPx}px)` : 'none'

    const scrim = this.doc.createElement('div')
    scrim.className = 'ag-prism-wallpaper-scrim ag-prism-wp-dim'
    scrim.style.opacity = String(this.dimOpacity)

    const stage = ensureWallpaperStage(root)
    stage.replaceChildren(img)
    root.replaceChildren(stage, scrim)
    this.imageEl = img
    this.imageRenderToken = this.renderToken
    this.imageCompanions = companions
    this.setRenderMode('http')
    this.setLastError('')
    this.armMediaReveal(stage, img, IMAGE_REVEAL_WAIT_MS)
    img.src = src
    this.syncPresentation()
    if (img.complete && img.naturalWidth > 0) this.finishMediaReveal(img)
  }

  private mountLiveScene(root: HTMLDivElement, cover: string, descriptor: WallpaperLiveScene, token: number): boolean {
    this.releaseMediaElements()
    const stage = ensureWallpaperStage(root)
    const layer = this.doc.createElement('div')
    layer.className = 'ag-prism-wp-live-layer'
    stage.replaceChildren(layer)
    const scrim = this.doc.createElement('div')
    scrim.className = 'ag-prism-wallpaper-scrim ag-prism-wp-dim'
    root.replaceChildren(stage, scrim)
    this.liveRenderer = mountLiveWallpaper({
      doc: this.doc, win: this.win, stage: layer, descriptor, cover,
      isStreaming: this.isStreaming, isBusy: this.isBusy,
      onDnaFrame: () => {
        if (this.renderToken !== token) return true
        this.syncPresentation()
        this.publishRuntimeStatus()
        return this.optical.motionPaletteReady
      },
      onMicaPixels: (pixels, width, height, first) => {
        if (this.renderToken === token) this.optical.sampleLiveMica(pixels, width, height, first)
      },
      onFailure: () => {
        if (this.renderToken !== token || !this.enabled) return
        this.liveScene = null
        void this.renderWallpaper()
      },
    })
    if (!this.liveRenderer) return false
    this.setRenderMode('live-scene')
    this.setLastError('')
    this.syncPresentation()
    this.onFocusOrVisible()
    this.liveRenderer.start()
    return true
  }

  /** The beta.10 direct-stream error path asks the Host for the selected small image once. */
  private async recoverImage(
    image: HTMLImageElement,
    ownsImage: () => boolean,
  ): Promise<{ recovered: boolean; error?: WallpaperRequestError }> {
    const request = this.beginPendingRequest()
    this.mediaRequest?.abort()
    this.mediaRequest = request
    try {
      const result = await callPrismApi<{ ok?: boolean; mediaType?: string; mimeType?: string; base64?: string }>(
        '/prism-api/wallpaper/rpc', {
          body: { action: 'get-media-blob', params: { mediaPath: this.mediaPath } },
          doc: this.doc,
          signal: request.signal,
          timeoutMs: PRISM_API_DEFAULT_TIMEOUT_MS,
        },
      )
      if (!ownsImage() || request.signal.aborted || result.ok !== true || result.mediaType !== 'image'
        || !result.mimeType?.startsWith('image/') || !result.base64 || result.base64.length > Math.ceil(MAX_BLOB_FALLBACK_BYTES / 3) * 4) {
        return { recovered: false }
      }
      const decoded = decodeBase64ToBytes(result.base64, this.win)
      if (decoded.byteLength === 0 || decoded.byteLength > MAX_BLOB_FALLBACK_BYTES) return { recovered: false }
      const url = URL.createObjectURL(new Blob([decoded], { type: result.mimeType }))
      this.revokeObjectUrl()
      this.objectUrl = url
      this.setRenderMode('blob-fallback')
      this.setLastError('')
      image.setAttribute('data-render-mode', 'blob-fallback')
      image.src = url
      return { recovered: true }
    } catch (error) {
      const failure = wallpaperThrownError(error)
      return { recovered: false, ...(failure ? { error: failure } : {}) }
    } finally {
      if (this.mediaRequest === request) this.mediaRequest = null
      this.settlePendingRequest(request)
    }
  }

  private mountVideo(root: HTMLDivElement, streamPath: string, token: number): void {
    this.releaseMediaElements()
    const video = this.doc.createElement('video')
    video.className = 'ag-prism-wallpaper-media ag-prism-wp-media'
    this.lockVideoMuted(video)
    const onVolumeChange = () => {
      if (!video.muted || !video.defaultMuted || video.volume !== 0) this.lockVideoMuted(video)
    }
    video.addEventListener('volumechange', onVolumeChange)
    this.videoMuteGuard = { video, onVolumeChange }
    video.loop = true
    video.playsInline = true
    // Playback is admitted by the same policy as live scenes; an autoplay
    // attribute would start a decoder before that policy has been consulted.
    video.autoplay = false
    video.preload = 'metadata'
    video.onplay = () => { this.onFocusOrVisible(); this.syncPresentation(); this.videoRecovery?.watch() }
    video.onpause = () => this.syncPresentation()
    video.style.objectFit = this.fit
    video.style.opacity = String(this.opacity)
    video.style.filter = this.blurPx > 0 ? `blur(${this.blurPx}px)` : 'none'

    const scrim = this.doc.createElement('div')
    scrim.className = 'ag-prism-wallpaper-scrim ag-prism-wp-dim'
    scrim.style.opacity = String(this.dimOpacity)

    const stage = ensureWallpaperStage(root)
    stage.replaceChildren(video)
    root.replaceChildren(stage, scrim)
    this.videoEl = video
    this.videoRecovery = this.watchVideoLoad(root, video, streamPath, token)
    this.setRenderMode('http')
    this.setLastError('')
    this.armMediaReveal(stage, video, VIDEO_REVEAL_WAIT_MS)
    video.src = buildPrismApiUrl(streamPath, true, this.doc)
    this.syncPresentation()

    this.onFocusOrVisible()
  }

  private watchVideoLoad(root: HTMLDivElement, video: HTMLVideoElement, streamPath: string, token: number) {
    let loadTimer: number | undefined
    let retryTimer: number | undefined
    let paletteTimer: number | undefined
    let retried = false
    let needsPalette = false
    let paletteAttempt = 0
    const ownsVideo = () => this.enabled && this.renderToken === token && this.videoEl === video
    const pause = () => {
      if (loadTimer !== undefined) this.win.clearTimeout(loadTimer)
      loadTimer = undefined
      if (paletteTimer !== undefined) this.win.clearTimeout(paletteTimer)
      paletteTimer = undefined
    }
    const clearRetry = () => {
      if (retryTimer !== undefined) this.win.clearTimeout(retryTimer)
      retryTimer = undefined
    }
    const fallback = () => {
      this.activateBuiltinFallback(root, 'video-stream-blocked')
    }
    const failed = () => {
      if (!ownsVideo() || retryTimer !== undefined) return
      this.finishMediaReveal(video)
      pause()
      if (retried) {
        fallback()
        return
      }
      retried = true
      retryTimer = this.win.setTimeout(() => {
        retryTimer = undefined
        if (!ownsVideo()) return
        video.src = buildPrismApiUrl(streamPath, true, this.doc)
        video.load()
        this.onFocusOrVisible()
      }, VIDEO_RETRY_DELAY_MS)
    }
    const watchPalette = () => {
      const delay = VIDEO_PALETTE_RESAMPLE_DELAYS_MS[paletteAttempt]
      if (!needsPalette || delay === undefined || paletteTimer !== undefined || video.paused) return
      paletteTimer = this.win.setTimeout(() => {
        paletteTimer = undefined
        if (!ownsVideo() || video.paused || video.readyState < 2) return
        paletteAttempt++
        needsPalette = !this.optical.sample(video, true)
        watchPalette()
      }, delay)
    }
    video.onerror = failed
    video.onloadeddata = () => {
      if (!ownsVideo()) return
      pause()
      clearRetry()
      retried = false
      paletteAttempt = 0
      needsPalette = !this.optical.sample(video)
      this.finishMediaReveal(video)
      watchPalette()
      this.publishRuntimeStatus()
    }
    return {
      watch: () => {
        if (!ownsVideo() || retryTimer !== undefined) return
        if (video.readyState >= 2) { watchPalette(); return }
        if (loadTimer !== undefined) return
        loadTimer = this.win.setTimeout(() => {
          loadTimer = undefined
          if (video.readyState < 2) failed()
        }, VIDEO_LOAD_TIMEOUT_MS)
      },
      pause,
      dispose: () => {
        pause()
        clearRetry()
        video.onerror = video.onloadeddata = null
      },
    }
  }

  private pauseVideo(): void {
    this.liveRenderer?.setPaused(true)
    this.videoRecovery?.pause()
    this.optical.pause(true)
    if (this.videoEl) {
      this.videoEl.pause()
    }
    this.rootEl?.setAttribute('data-paused', 'true')
  }

  private resumeVideo(): void {
    if (isPrismMotionSuspended(this.doc) || this.doc.documentElement.hasAttribute('data-prism-theme-transition')
      || this.doc.documentElement.getAttribute('data-ag-prism-wallpaper-hole') === 'true') { this.pauseVideo(); return }
    const html = this.doc.documentElement
    const motion = html.getAttribute('data-ag-cs-motion') || html.getAttribute('data-ag-cs-motion-level')
    const paused = motion === 'off' || motion === 'subtle'
      || html.getAttribute('data-ag-cs-perf-mode') === 'performance'
      || html.getAttribute('data-ag-cs-ignore-rm') !== '1' && this.reducedMotion?.matches === true
    if (paused) { this.pauseVideo(); return }
    this.optical.pause(false)
    this.liveRenderer?.setPaused(false)
    this.rootEl?.removeAttribute('data-paused')
    if (this.videoEl && this.videoEl.paused && !this.videoPlayBlocked && !this.videoPlayPending) {
      const video = this.videoEl
      this.videoPlayPending = true
      const rejected = (error: unknown) => {
        if (this.videoEl !== video) return
        // Only an explicit user gesture retries a policy rejection. Decoder
        // errors keep the existing bounded load-recovery path.
        if ((error as { name?: string })?.name === 'NotAllowedError') this.videoPlayBlocked = true
      }
      try {
        void Promise.resolve(video.play()).catch(rejected).finally(() => {
          if (this.videoEl !== video) return
          this.videoPlayPending = false
        })
      } catch (error) { this.videoPlayPending = false; rejected(error) }
      this.videoRecovery?.watch()
    }
  }

  private syncBrowserHoleState(): void {
    const surface = this.doc.querySelector('[data-prism-conversation-surface]')
    if (surface && this.rootEl && this.rootEl.parentElement !== surface) surface.prepend(this.rootEl)
    const hole = this.doc.querySelector('[data-has-browser-hole="true"], [data-browser-hole="true"]')
    const html = this.doc.documentElement
    if (hole) {
      html.setAttribute('data-ag-prism-wallpaper-hole', 'true')
      if (this.rootEl) this.rootEl.hidden = true
      this.releasePeek(false)
    } else {
      html.removeAttribute('data-ag-prism-wallpaper-hole')
      if (this.rootEl) this.rootEl.hidden = false
    }
  }

  private setRenderMode(mode: WallpaperRenderMode): void {
    this.renderMode = mode
    this.rootEl?.setAttribute('data-prism-wallpaper-render-mode', mode)
    this.publishRuntimeStatus()
  }

  private setLastError(code: string): void {
    this.lastError = code
    if (this.rootEl) {
      if (code) this.rootEl.setAttribute('data-prism-wallpaper-error', code)
      else this.rootEl.removeAttribute('data-prism-wallpaper-error')
    }
    this.publishRuntimeStatus()
  }

  private beginPendingRequest(): AbortController {
    const request = new AbortController()
    this.pendingRequests.add(request)
    return request
  }

  private settlePendingRequest(request: AbortController): void {
    this.pendingRequests.delete(request)
  }

  private abortPendingRequests(): void {
    for (const request of this.pendingRequests) request.abort()
    this.pendingRequests.clear()
  }

  private publishRuntimeStatus(): void {
    const eventWindow = this.doc.defaultView
    const EventCtor = eventWindow?.CustomEvent
    if (!EventCtor) return
    const runtimeStatus = this.rootEl ? readWallpaperRuntimeStatus(this.doc) : undefined
    const status: WallpaperRuntimeStatus = {
      enabled: this.enabled && this.doc.documentElement.getAttribute('data-ag-prism-wallpaper') === 'on',
      renderMode: this.renderMode,
      lastError: this.lastError,
      mediaFallback: this.rootEl?.getAttribute('data-prism-wallpaper-media-fallback') ?? '',
      mediaKind: this.mediaKind,
      mediaReady: runtimeStatus?.mediaReady === true,
      swatchStart: runtimeStatus?.swatchStart,
      swatchEnd: runtimeStatus?.swatchEnd,
    }
    const snapshot = JSON.stringify(status)
    if (snapshot === this.lastPublishedRuntimeStatus) return
    this.lastPublishedRuntimeStatus = snapshot
    eventWindow.dispatchEvent(new EventCtor<WallpaperRuntimeStatus>(WALLPAPER_RUNTIME_STATUS_EVENT, { detail: status }))
  }

  private syncRootStatus(root: HTMLDivElement): void {
    root.setAttribute('data-prism-wallpaper-render-mode', this.renderMode)
    root.setAttribute('data-prism-wallpaper-media-kind', this.mediaKind)
    if (this.lastError) root.setAttribute('data-prism-wallpaper-error', this.lastError)
    else root.removeAttribute('data-prism-wallpaper-error')
  }

  private activateBuiltinFallback(
    root: HTMLDivElement,
    reason: 'image-decode-failed' | 'video-stream-blocked',
    requestError?: WallpaperRequestError,
  ): void {
    this.releaseMediaElements()
    this.setRenderMode('fallback-builtin')
    this.setLastError(requestError ?? reason)
    root.setAttribute('data-prism-wallpaper-media-fallback', reason)
    this.optical.mountBuiltin(root)
    this.syncPresentation()
    this.publishRuntimeStatus()
    this.onFocusOrVisible()
  }

  private lockVideoMuted(video: HTMLVideoElement): void {
    try {
      video.muted = true
      video.defaultMuted = true
      video.volume = 0
    } catch {
      /* Detached or partially implemented media elements must not break rendering. */
    }
  }

  private detachVideoMuteGuard(video?: HTMLVideoElement): void {
    const guard = this.videoMuteGuard
    if (!guard || video && guard.video !== video) return
    guard.video.removeEventListener('volumechange', guard.onVolumeChange)
    this.videoMuteGuard = undefined
  }

  private releaseMediaElements(): void {
    this.videoPlayBlocked = false
    this.videoPlayPending = false
    this.liveRenderer?.dispose()
    this.liveRenderer = null
    this.comparison.sync(undefined, undefined)
    this.finishMediaReveal()
    this.imageCompanions = undefined
    this.videoRecovery?.dispose()
    this.videoRecovery = undefined
    this.optical.release()
    if (this.videoEl) {
      const video = this.videoEl
      this.lockVideoMuted(video)
      video.onplay = video.onpause = null
      const callbackVideo = video as WallpaperVideoElement
      if (callbackVideo.__agRvfcHandle && typeof callbackVideo.cancelVideoFrameCallback === 'function') {
        try { callbackVideo.cancelVideoFrameCallback(callbackVideo.__agRvfcHandle) } catch { /* The callback may already be finished. */ }
      }
      callbackVideo.__agRvfcHandle = 0
      video.pause()
      video.removeAttribute('src')
      try {
        video.load()
      } catch {
        /* jsdom does not implement HTMLMediaElement.load */
      }
      this.lockVideoMuted(video)
      this.detachVideoMuteGuard(video)
      video.remove()
      this.videoEl = null
    } else {
      this.detachVideoMuteGuard()
    }
    if (this.imageEl) {
      this.imageEl.onload = this.imageEl.onerror = null
      this.imageEl.removeAttribute('src')
      this.imageEl.remove()
      this.imageEl = null
    }
    this.revokeObjectUrl()
  }

  private revokeObjectUrl(): void {
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl)
      this.objectUrl = null
    }
  }

  private armMediaReveal(stage: HTMLElement, media: HTMLImageElement | HTMLVideoElement, waitMs: number): void {
    stage.setAttribute('data-prism-wallpaper-loading', '')
    const timer = this.win.setTimeout(() => this.finishMediaReveal(media), waitMs)
    this.mediaReveal = { stage, media, timer }
  }

  private finishMediaReveal(media?: HTMLImageElement | HTMLVideoElement): void {
    const reveal = this.mediaReveal
    if (!reveal || media && reveal.media !== media) return
    this.mediaReveal = undefined
    this.win.clearTimeout(reveal.timer)
    reveal.stage.removeAttribute('data-prism-wallpaper-loading')
  }
}
