/**
 * Feature #20 — Custom Wallpaper Studio Beta Controller.
 * Zero DOM/observer/listener footprint when disabled.
 * Supports image & video (<=8 MiB Blob fallback when needed), blur/opacity/dim/fit,
 * pause-on-blur 0fps + decoder release on destroy(), browser-hole avoidance,
 * and stamps `data-ag-cs-wallpaper="true"` so ripples/auras suppress automatically.
 */

import { buildPrismApiUrl, callPrismApi, getPrismBootFlags } from './prism-api.ts'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import { normalizeWallpaperOptics, WALLPAPER_OPTICS_DEFAULTS, type WallpaperOptics } from '../../shared/wallpaper-optics.ts'
import { WallpaperOpticsController } from './wallpaper-optics.ts'
import '../styles/wallpaper-optics.css'

/** Object-fit sizing strategy for background wallpapers. */
export type WallpaperFit = 'cover' | 'contain'

/** Configuration options for {@link WallpaperController}. */
export interface WallpaperControllerConfig extends Partial<WallpaperOptics> {
  enabled: boolean
  mediaPath?: string | undefined
  mediaKind?: 'image' | 'video' | undefined
  opacity?: number | undefined
  blurPx?: number | undefined
  dimOpacity?: number | undefined
  convOverlay?: number | null | undefined
  fit?: WallpaperFit | undefined
  pauseOnBlur?: boolean | undefined
  /** Construction-only owner subscription; omission creates a standalone observation owner. */
  observeDom?: PrismDomSubscribe | undefined
  doc?: Document | undefined
  win?: Window | undefined
}

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v)$/i
const MAX_BLOB_FALLBACK_BYTES = 8 * 1024 * 1024

/** Controller rendering image/video background wallpapers with pause-on-blur lifecycle. */
export class WallpaperController {
  private enabled = false
  private mediaPath = ''
  private mediaKind: 'image' | 'video' = 'image'
  private opacity = 0.42
  private blurPx = 0
  private dimOpacity = 0.28
  private convOverlay: number | null = null
  private fit: WallpaperFit = 'cover'
  private pauseOnBlur = true
  private readonly doc: Document
  private readonly win: Window
  private optics: WallpaperOptics = { ...WALLPAPER_OPTICS_DEFAULTS }
  private readonly optical: WallpaperOpticsController
  private attached = false
  private rootEl: HTMLDivElement | null = null
  private videoEl: HTMLVideoElement | null = null
  private imageEl: HTMLImageElement | null = null
  private objectUrl: string | null = null
  private readonly observeDom: PrismDomSubscribe
  private observation: PrismDomSubscription | null = null
  private renderToken = 0
  private bootRequest: AbortController | null = null
  private mediaRequest: AbortController | null = null

  private readonly onBlurOrHidden = (): void => {
    /* v8 ignore next -- listener bound only while enabled */
    if (!this.enabled || !this.pauseOnBlur) return
    if (this.doc.visibilityState === 'hidden' || !this.doc.hasFocus()) {
      this.pauseVideo()
    }
  }

  private readonly onFocusOrVisible = (): void => {
    /* v8 ignore next -- listener bound only while enabled */
    if (!this.enabled) return
    if (this.pauseOnBlur && (this.doc.visibilityState === 'hidden' || !this.doc.hasFocus())) {
      this.pauseVideo()
    } else if (this.doc.visibilityState !== 'hidden' || !this.pauseOnBlur) {
      this.resumeVideo()
    }
  }

  constructor(config: WallpaperControllerConfig) {
    this.doc = config.doc ?? document
    this.win = config.win ?? window
    this.optical = new WallpaperOpticsController(this.doc, this.win)
    this.observeDom = config.observeDom ?? createPrismDomObserver(this.doc).subscribe
    this.configure(config)
  }

  /**
   * Apply wallpaper settings and render or tear down the wallpaper backdrop.
   * @param config - Partial configuration update.
   */
  configure(config: Partial<WallpaperControllerConfig>): void {
    const source = `${this.optics.source}:${this.optics.builtinId}:${this.mediaKind}:${this.mediaPath}`
    this.optics = normalizeWallpaperOptics(config, this.optics)
    this.bootRequest?.abort()
    this.bootRequest = null
    if (typeof config.mediaPath === 'string') {
      this.mediaPath = config.mediaPath.trim()
      this.mediaKind = config.mediaKind ?? (VIDEO_EXT_RE.test(this.mediaPath) ? 'video' : 'image')
    } else if (config.mediaKind) {
      this.mediaKind = config.mediaKind
    }
    if (typeof config.opacity === 'number') {
      this.opacity = Math.max(0.05, Math.min(0.85, config.opacity))
    }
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
    if (typeof config.pauseOnBlur === 'boolean') {
      this.pauseOnBlur = config.pauseOnBlur
    }
    if (typeof config.enabled === 'boolean') {
      this.enabled = config.enabled
    }

    if (!this.enabled || this.optics.source === 'local' && !this.mediaPath) {
      this.destroy()
      return
    }

    this.attach()
    if (`${this.optics.source}:${this.optics.builtinId}:${this.mediaKind}:${this.mediaPath}` === source && (this.imageEl || this.videoEl || this.mediaRequest || this.optical.activeBuiltin)) {
      this.syncPresentation()
      if (!this.pauseOnBlur || (this.doc.visibilityState !== 'hidden' && this.doc.hasFocus())) this.resumeVideo()
      else this.onBlurOrHidden()
    } else void this.renderWallpaper()
  }

  private syncPresentation(): void {
    const root = this.rootEl
    if (!root) return
    this.optical.configure(root, this.optics, this.opacity, this.imageEl ?? this.videoEl ?? undefined)
    if (this.convOverlay === null) this.doc.documentElement.style.removeProperty('--ag-prism-wp-conv-scrim')
    else this.doc.documentElement.style.setProperty('--ag-prism-wp-conv-scrim', `${Math.round(this.convOverlay * 100)}%`)
    root.style.setProperty('--ag-wp-opacity', String(this.opacity))
    root.style.setProperty('--ag-wp-blur', `${this.blurPx}px`)
    root.style.setProperty('--ag-wp-dim', String(this.dimOpacity))
    root.style.setProperty('--ag-wp-fit', this.fit)
    const media = this.imageEl ?? this.videoEl ?? root.querySelector('canvas')
    if (media) {
      media.style.opacity = String(this.opacity)
      media.style.filter = this.blurPx > 0 ? `blur(${this.blurPx}px)` : 'none'
      media.style.objectFit = this.fit
    }
    const scrim = root.querySelector<HTMLElement>('.ag-prism-wallpaper-scrim')
    if (scrim) scrim.style.opacity = String(this.dimOpacity)
  }

  /** Pull wallpaper settings from host RPC when enabled in boot metadata. */
  async syncFromHostIfBootFlagEnabled(): Promise<void> {
    if (!getPrismBootFlags(this.doc).wallpaperEnabled) return
    this.bootRequest?.abort()
    const request = new AbortController()
    this.bootRequest = request
    try {
      const state = await callPrismApi<Partial<WallpaperOptics> & {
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
      }>('/prism-api/wallpaper/rpc', {
        method: 'POST',
        body: { action: 'get-config' },
        signal: request.signal,
        doc: this.doc,
      })
      if (request.signal.aborted || this.bootRequest !== request) return
      if (state.enabled && (state.source === 'builtin' || state.mediaPath)) {
        const nextKind = state.mediaKind ?? (state.mediaType === 'video' ? 'video' : state.mediaType === 'image' ? 'image' : undefined)
        const cfg: Partial<WallpaperControllerConfig> = {
          ...normalizeWallpaperOptics(state),
          enabled: true,
          mediaPath: state.mediaPath,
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
      }
    } catch {
      /* fail quietly if gateway is unavailable */
    } finally {
      if (this.bootRequest === request) this.bootRequest = null
    }
  }

  /** Attach window visibility/blur listeners and browser-hole DOM observer. */
  attach(): void {
    if (!this.enabled || this.attached) return
    this.win.addEventListener('blur', this.onBlurOrHidden)
    this.win.addEventListener('focus', this.onFocusOrVisible)
    this.doc.addEventListener('visibilitychange', this.onFocusOrVisible)
    this.observation = this.observeDom([
      { target: this.doc.documentElement, options: { attributes: true, attributeFilter: ['data-ag-cs-theme', 'data-ag-cs-motion', 'data-ag-cs-motion-level', 'data-ag-cs-perf-mode'] } },
      { target: this.doc.body, options: {
        attributes: true,
        subtree: true,
        childList: true,
        attributeFilter: ['data-has-browser-hole', 'data-browser-hole'],
      } },
    ], () => { this.syncBrowserHoleState(); this.syncPresentation(); this.onFocusOrVisible() })
    this.attached = true
  }

  /** Release active video decoders, remove backdrop DOM, and detach listeners. */
  destroy(): void {
    this.enabled = false
    this.bootRequest?.abort()
    this.bootRequest = null
    this.mediaRequest?.abort()
    this.mediaRequest = null
    this.renderToken += 1
    this.releaseMediaElements()
    if (this.rootEl) {
      this.rootEl.remove()
      this.rootEl = null
    }
    this.observation?.unsubscribe()
    this.observation = null
    const html = this.doc.documentElement
    html.removeAttribute('data-ag-cs-wallpaper')
    html.removeAttribute('data-ag-prism-wallpaper')
    html.removeAttribute('data-ag-prism-wallpaper-hole')
    html.style.removeProperty('--ag-prism-wp-conv-scrim')

    if (!this.attached) return
    this.win.removeEventListener('blur', this.onBlurOrHidden)
    this.win.removeEventListener('focus', this.onFocusOrVisible)
    this.doc.removeEventListener('visibilitychange', this.onFocusOrVisible)
    this.attached = false
  }

  private async renderWallpaper(): Promise<void> {
    const token = ++this.renderToken
    this.mediaRequest?.abort()
    this.mediaRequest = null
    const html = this.doc.documentElement
    html.setAttribute('data-ag-cs-wallpaper', 'true')
    html.setAttribute('data-ag-prism-wallpaper', 'on')

    const root = this.ensureRoot()
    root.style.setProperty('--ag-wp-opacity', String(this.opacity))
    root.style.setProperty('--ag-wp-blur', `${this.blurPx}px`)
    root.style.setProperty('--ag-wp-dim', String(this.dimOpacity))
    root.style.setProperty('--ag-wp-fit', this.fit)

    this.syncBrowserHoleState()

    if (this.optics.source === 'local' && this.optical.activeBuiltin) this.optical.release()

    const streamUrl = buildPrismApiUrl(
      `/prism-api/wallpaper/media?path=${encodeURIComponent(this.mediaPath)}`,
      true,
      this.doc,
    )

    if (this.optics.source === 'builtin') {
      this.releaseMediaElements()
      this.optical.mountBuiltin(root)
      this.syncPresentation()
      if (this.pauseOnBlur && (this.doc.visibilityState === 'hidden' || !this.doc.hasFocus())) this.pauseVideo()
      else this.resumeVideo()
      return
    }

    if (this.mediaKind === 'image') {
      const request = new AbortController()
      this.mediaRequest = request
      try {
        const resolvedSrc = await this.resolveWithSmallBlobFallback(streamUrl, request.signal)
        if (request.signal.aborted || token !== this.renderToken || !this.enabled) {
          if (resolvedSrc !== streamUrl) URL.revokeObjectURL(resolvedSrc)
          return
        }
        this.mountImage(root, resolvedSrc)
        if (resolvedSrc !== streamUrl) this.objectUrl = resolvedSrc
      } finally {
        if (this.mediaRequest === request) this.mediaRequest = null
      }
    } else {
      this.mountVideo(root, streamUrl)
    }
  }

  private async resolveWithSmallBlobFallback(streamUrl: string, signal: AbortSignal): Promise<string> {
    try {
      const response = await fetch(streamUrl, { credentials: 'same-origin', signal })
      if (!response.ok) return streamUrl
      const contentLenHeader = response.headers.get('content-length')
      const declaredLen = contentLenHeader ? Number.parseInt(contentLenHeader, 10) : 0
      if (declaredLen > MAX_BLOB_FALLBACK_BYTES) {
        return streamUrl
      }
      const blob = await response.blob()
      if (signal.aborted || blob.size > MAX_BLOB_FALLBACK_BYTES) {
        return streamUrl
      }
      return URL.createObjectURL(blob)
    } catch {
      return streamUrl
    }
  }

  private ensureRoot(): HTMLDivElement {
    if (this.rootEl) return this.rootEl
    const existing = this.doc.getElementById('ag-prism-wallpaper-root')
    if (existing instanceof HTMLDivElement) {
      this.rootEl = existing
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
    return root
  }

  private mountImage(root: HTMLDivElement, src: string): void {
    this.releaseMediaElements()
    const img = this.doc.createElement('img')
    img.className = 'ag-prism-wallpaper-media'
    img.alt = ''
    img.decoding = 'async'
    img.src = src
    img.onload = () => { this.optical.sample(img) }
    img.style.objectFit = this.fit
    img.style.opacity = String(this.opacity)
    img.style.filter = this.blurPx > 0 ? `blur(${this.blurPx}px)` : 'none'

    const scrim = this.doc.createElement('div')
    scrim.className = 'ag-prism-wallpaper-scrim'
    scrim.style.opacity = String(this.dimOpacity)

    root.replaceChildren(img, scrim)
    this.imageEl = img
    this.syncPresentation()
  }

  private mountVideo(root: HTMLDivElement, src: string): void {
    this.releaseMediaElements()
    const video = this.doc.createElement('video')
    video.className = 'ag-prism-wallpaper-media'
    video.muted = true
    video.loop = true
    video.playsInline = true
    video.autoplay = true
    video.preload = 'metadata'
    video.src = src
    video.onloadeddata = () => { this.optical.sample(video) }
    video.style.objectFit = this.fit
    video.style.opacity = String(this.opacity)
    video.style.filter = this.blurPx > 0 ? `blur(${this.blurPx}px)` : 'none'

    const scrim = this.doc.createElement('div')
    scrim.className = 'ag-prism-wallpaper-scrim'
    scrim.style.opacity = String(this.dimOpacity)

    root.replaceChildren(video, scrim)
    this.videoEl = video
    this.syncPresentation()

    if (this.pauseOnBlur && (this.doc.visibilityState === 'hidden' || !this.doc.hasFocus())) {
      this.pauseVideo()
    } else {
      void Promise.resolve(video.play()).catch(() => undefined)
    }
  }

  private pauseVideo(): void {
    this.optical.pause(true)
    if (this.videoEl) {
      this.videoEl.pause()
    }
    this.rootEl?.setAttribute('data-paused', 'true')
  }

  private resumeVideo(): void {
    this.optical.pause(this.doc.hidden || this.doc.documentElement.getAttribute('data-ag-prism-wallpaper-hole') === 'true')
    this.rootEl?.removeAttribute('data-paused')
    if (this.videoEl) {
      void Promise.resolve(this.videoEl.play()).catch(() => undefined)
    }
  }

  private syncBrowserHoleState(): void {
    const surface = this.doc.querySelector('[data-prism-conversation-surface]')
    if (surface && this.rootEl && this.rootEl.parentElement !== surface) surface.prepend(this.rootEl)
    const hole = this.doc.querySelector('[data-has-browser-hole="true"], [data-browser-hole="true"]')
    const html = this.doc.documentElement
    if (hole) {
      html.setAttribute('data-ag-prism-wallpaper-hole', 'true')
    } else {
      html.removeAttribute('data-ag-prism-wallpaper-hole')
    }
  }

  private releaseMediaElements(): void {
    this.optical.release()
    if (this.videoEl) {
      this.videoEl.onloadeddata = null
      this.videoEl.pause()
      this.videoEl.removeAttribute('src')
      try {
        this.videoEl.load()
      } catch {
        /* jsdom does not implement HTMLMediaElement.load */
      }
      this.videoEl.remove()
      this.videoEl = null
    }
    if (this.imageEl) {
      this.imageEl.onload = null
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
}
