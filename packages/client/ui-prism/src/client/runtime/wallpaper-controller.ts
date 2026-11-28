/**
 * Feature #20 — Custom Wallpaper Studio Beta Controller.
 * Zero DOM/observer/listener footprint when disabled.
 * Supports image & video (<=8 MiB Blob fallback when needed), blur/opacity/dim/fit,
 * pause-on-blur 0fps + decoder release on destroy(), browser-hole avoidance,
 * and stamps `data-ag-cs-wallpaper="true"` so ripples/auras suppress automatically.
 */

import { buildPrismApiUrl, callPrismApi, getPrismBootFlags } from './prism-api.ts'

/** Object-fit sizing strategy for background wallpapers. */
export type WallpaperFit = 'cover' | 'contain'

/** Configuration options for {@link WallpaperController}. */
export interface WallpaperControllerConfig {
  enabled: boolean
  mediaPath?: string | undefined
  mediaKind?: 'image' | 'video' | undefined
  opacity?: number | undefined
  blurPx?: number | undefined
  dimOpacity?: number | undefined
  fit?: WallpaperFit | undefined
  pauseOnBlur?: boolean | undefined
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
  private fit: WallpaperFit = 'cover'
  private pauseOnBlur = true
  private readonly doc: Document
  private readonly win: Window
  private attached = false
  private rootEl: HTMLDivElement | null = null
  private videoEl: HTMLVideoElement | null = null
  private imageEl: HTMLImageElement | null = null
  private objectUrl: string | null = null
  private holeObserver: MutationObserver | null = null
  private renderToken = 0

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
    if (this.doc.visibilityState !== 'hidden') {
      this.resumeVideo()
    }
  }

  constructor(config: WallpaperControllerConfig) {
    this.doc = config.doc ?? document
    this.win = config.win ?? window
    this.configure(config)
  }

  /**
   * Apply wallpaper settings and render or tear down the wallpaper backdrop.
   * @param config - Partial configuration update.
   */
  configure(config: Partial<WallpaperControllerConfig>): void {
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
    if (config.fit === 'cover' || config.fit === 'contain') {
      this.fit = config.fit
    }
    if (typeof config.pauseOnBlur === 'boolean') {
      this.pauseOnBlur = config.pauseOnBlur
    }
    if (typeof config.enabled === 'boolean') {
      this.enabled = config.enabled
    }

    if (!this.enabled || !this.mediaPath) {
      this.destroy()
      return
    }

    this.attach()
    void this.renderWallpaper()
  }

  /** Pull wallpaper settings from host RPC when enabled in boot metadata. */
  async syncFromHostIfBootFlagEnabled(): Promise<void> {
    if (!getPrismBootFlags(this.doc).wallpaperEnabled) return
    try {
      const state = await callPrismApi<{
        enabled?: boolean
        mediaPath?: string
        mediaType?: 'image' | 'video' | ''
        mediaKind?: 'image' | 'video'
        opacity?: number
        blurPx?: number
        dimOverlay?: number
        dimOpacity?: number
        fit?: WallpaperFit
        pauseOnBlur?: boolean
      }>('/prism-api/wallpaper/rpc', {
        method: 'POST',
        body: { action: 'get-config' },
        doc: this.doc,
      })
      if (state.enabled && state.mediaPath) {
        const nextKind = state.mediaKind ?? (state.mediaType === 'video' ? 'video' : state.mediaType === 'image' ? 'image' : undefined)
        const cfg: Partial<WallpaperControllerConfig> = {
          enabled: true,
          mediaPath: state.mediaPath,
        }
        if (nextKind !== undefined) cfg.mediaKind = nextKind
        if (typeof state.opacity === 'number') cfg.opacity = state.opacity
        if (typeof state.blurPx === 'number') cfg.blurPx = state.blurPx
        if (typeof state.dimOverlay === 'number') cfg.dimOpacity = state.dimOverlay
        else if (typeof state.dimOpacity === 'number') cfg.dimOpacity = state.dimOpacity
        if (state.fit === 'cover' || state.fit === 'contain') cfg.fit = state.fit
        if (typeof state.pauseOnBlur === 'boolean') cfg.pauseOnBlur = state.pauseOnBlur
        this.configure(cfg)
      }
    } catch {
      /* fail quietly if gateway is unavailable */
    }
  }

  /** Attach window visibility/blur listeners and browser-hole DOM observer. */
  attach(): void {
    if (!this.enabled || this.attached) return
    this.win.addEventListener('blur', this.onBlurOrHidden)
    this.win.addEventListener('focus', this.onFocusOrVisible)
    this.doc.addEventListener('visibilitychange', this.onFocusOrVisible)
    this.holeObserver = new MutationObserver(() => { this.syncBrowserHoleState() })
    this.holeObserver.observe(this.doc.body, {
      attributes: true,
      subtree: true,
      childList: true,
      attributeFilter: ['data-has-browser-hole', 'data-browser-hole'],
    })
    this.attached = true
  }

  /** Release active video decoders, remove backdrop DOM, and detach listeners. */
  destroy(): void {
    this.renderToken += 1
    this.releaseMediaElements()
    if (this.rootEl) {
      this.rootEl.remove()
      this.rootEl = null
    }
    if (this.holeObserver) {
      this.holeObserver.disconnect()
      this.holeObserver = null
    }
    const html = this.doc.documentElement
    html.removeAttribute('data-ag-cs-wallpaper')
    html.removeAttribute('data-ag-prism-wallpaper')
    html.removeAttribute('data-ag-prism-wallpaper-hole')

    if (!this.attached) return
    this.win.removeEventListener('blur', this.onBlurOrHidden)
    this.win.removeEventListener('focus', this.onFocusOrVisible)
    this.doc.removeEventListener('visibilitychange', this.onFocusOrVisible)
    this.attached = false
  }

  private async renderWallpaper(): Promise<void> {
    const token = ++this.renderToken
    const html = this.doc.documentElement
    html.setAttribute('data-ag-cs-wallpaper', 'true')
    html.setAttribute('data-ag-prism-wallpaper', 'on')

    const root = this.ensureRoot()
    root.style.setProperty('--ag-wp-opacity', String(this.opacity))
    root.style.setProperty('--ag-wp-blur', `${this.blurPx}px`)
    root.style.setProperty('--ag-wp-dim', String(this.dimOpacity))
    root.style.setProperty('--ag-wp-fit', this.fit)

    this.syncBrowserHoleState()

    const streamUrl = buildPrismApiUrl(
      `/prism-api/wallpaper/media?path=${encodeURIComponent(this.mediaPath)}`,
      true,
      this.doc,
    )

    if (this.mediaKind === 'image') {
      const resolvedSrc = await this.resolveWithSmallBlobFallback(streamUrl)
      if (token !== this.renderToken || !this.enabled) return
      this.mountImage(root, resolvedSrc)
    } else {
      this.mountVideo(root, streamUrl)
    }
  }

  private async resolveWithSmallBlobFallback(streamUrl: string): Promise<string> {
    try {
      const response = await fetch(streamUrl, { credentials: 'same-origin' })
      if (!response.ok) return streamUrl
      const contentLenHeader = response.headers.get('content-length')
      const declaredLen = contentLenHeader ? Number.parseInt(contentLenHeader, 10) : 0
      if (declaredLen > MAX_BLOB_FALLBACK_BYTES) {
        return streamUrl
      }
      const blob = await response.blob()
      if (blob.size > MAX_BLOB_FALLBACK_BYTES) {
        return streamUrl
      }
      this.revokeObjectUrl()
      this.objectUrl = URL.createObjectURL(blob)
      return this.objectUrl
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
    this.doc.body.prepend(root)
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
    img.style.objectFit = this.fit
    img.style.opacity = String(this.opacity)
    img.style.filter = this.blurPx > 0 ? `blur(${this.blurPx}px)` : 'none'

    const scrim = this.doc.createElement('div')
    scrim.className = 'ag-prism-wallpaper-scrim'
    scrim.style.opacity = String(this.dimOpacity)

    root.replaceChildren(img, scrim)
    this.imageEl = img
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
    video.style.objectFit = this.fit
    video.style.opacity = String(this.opacity)
    video.style.filter = this.blurPx > 0 ? `blur(${this.blurPx}px)` : 'none'

    const scrim = this.doc.createElement('div')
    scrim.className = 'ag-prism-wallpaper-scrim'
    scrim.style.opacity = String(this.dimOpacity)

    root.replaceChildren(video, scrim)
    this.videoEl = video

    if (this.pauseOnBlur && (this.doc.visibilityState === 'hidden' || !this.doc.hasFocus())) {
      this.pauseVideo()
    } else {
      void Promise.resolve(video.play()).catch(() => undefined)
    }
  }

  private pauseVideo(): void {
    if (this.videoEl) {
      this.videoEl.pause()
    }
    this.rootEl?.setAttribute('data-paused', 'true')
  }

  private resumeVideo(): void {
    this.rootEl?.removeAttribute('data-paused')
    if (this.videoEl) {
      void Promise.resolve(this.videoEl.play()).catch(() => undefined)
    }
  }

  private syncBrowserHoleState(): void {
    const hole = this.doc.querySelector('[data-has-browser-hole="true"], [data-browser-hole="true"]')
    const html = this.doc.documentElement
    if (hole) {
      html.setAttribute('data-ag-prism-wallpaper-hole', 'true')
    } else {
      html.removeAttribute('data-ag-prism-wallpaper-hole')
    }
  }

  private releaseMediaElements(): void {
    if (this.videoEl) {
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
