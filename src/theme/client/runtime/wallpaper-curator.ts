/** Native input and read-only telemetry for the retained beta.10 director. */
import { createCuratorHelpers } from './wallpaper-upstream/runtime-curator.cjs'
import * as procedural from './wallpaper-upstream/wallpaper-procedural.cjs'
import { measureLayoutMetrics } from './wallpaper-upstream/optics-layout.cjs'
import type { ArtworkDna } from './wallpaper-upstream/optics-dna.cjs'
import type { WallpaperOptics } from '../../shared/wallpaper-optics.ts'
import { computeWallpaperMediaKey } from '../../shared/wallpaper-recipes.ts'
import type { LiveScenePixels } from './wallpaper-upstream/live-scene-stage.cjs'

type CuratorSource = {
  customized?: boolean
  mediaKey?: string
  live?: { canvas: HTMLCanvasElement; hasFrame: boolean; sample: LiveScenePixels | null }
}

export class WallpaperCurator {
  // Upstream runtime is an untyped private CJS boundary. Native owners project
  // only the wallpaper state needed by its analyzer, never host session state.
  private readonly rt: Record<string, any> = {
    destroyed: false, state: { enabled: true, _hasV2: true, slots: { dark: {} }, mediaRecipes: {} },
    focalPoint: { fx: 0.5, fy: 0.42 }, highlightRolloff: 0, currentContrast: 0, currentApcaLc: 0,
    livingStage: { seedAmbilightFromDna() {}, getStatus: () => ({}) },
  }
  private readonly core: ReturnType<typeof createCuratorHelpers>
  private sampled: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement | undefined
  private sampledProfile = ''
  private liveSample: LiveScenePixels | null | undefined
  private artworkKey = ''
  private dnaKey = ''
  private liveFrameReady = false
  private root: HTMLElement | undefined

  constructor(private readonly doc: Document, private readonly win: Window) {
    this.core = createCuratorHelpers({ doc, win, rt: this.rt,
      getProceduralMod: () => procedural,
      getMediaKey: () => this.artworkKey,
      getDnaKey: () => this.dnaKey,
      readAgentSignals: () => ({}),
      isBrowserHoleActive: () => doc.documentElement.getAttribute('data-ag-prism-wallpaper-hole') === 'true',
      onTelemetry: (value: Record<string, unknown>) => {
        const json = JSON.stringify(value.curator)
        if (this.root && this.root.dataset.prismWallpaperCurator !== json) {
          this.root.dataset.prismWallpaperCurator = json
          win.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-curator', { detail: value }))
        }
      },
    })
  }

  configure(root: HTMLElement, optics: WallpaperOptics, exposure: number, path: string, fit: string,
    blurPx: number, media?: HTMLImageElement | HTMLVideoElement, source: CuratorSource = {}): ArtworkDna {
    this.root = root
    this.rt.layoutMetrics = measureLayoutMetrics(this.doc, this.win)
    this.rt.state.slots.dark = { source: { kind: optics.source, builtinId: optics.builtinId, path },
      stage: optics.stage, directorMood: optics.directorMood, exposure, blurPx, fit, advanced: { ...optics } }
    this.rt.state.adaptiveTint = optics.adaptiveTint
    const live = source.live
    const liveSample = live?.sample
    const activeKey = source.mediaKey ?? computeWallpaperMediaKey({ ...optics, mediaPath: path })
    const decodedKey = computeWallpaperMediaKey({ ...optics, mediaPath: path })
    this.rt.state.mediaRecipes = source.customized && activeKey ? { [activeKey]: { customized: true } } : {}
    this.rt.state.mediaType = live ? 'live-scene' : media?.tagName === 'VIDEO' ? 'video' : 'image'
    // Only the renderer owns the transport descriptor. The analyzer needs the kind.
    this.rt.state.liveScene = live ? {} : null
    this.rt.state.mediaUrl = media?.src ?? ''
    // A local selection awaits its media element during mount.
    this.rt.renderMode = optics.source === 'builtin' ? 'builtin' : 'native'
    this.rt.mediaTag = live ? 'LIVE_SCENE' : media?.tagName ?? 'CANVAS'
    const dnaKey = live && decodedKey ? `${decodedKey}#live:${activeKey}` : decodedKey
    const html = this.doc.documentElement
    const profile = ['theme', 'palette', 'light-preset', 'accent'].map(key => html.getAttribute('data-ag-cs-' + key)).join(':')
    if (this.artworkKey !== activeKey || this.dnaKey !== dnaKey || this.sampledProfile !== profile
      || this.liveSample !== liveSample || this.liveFrameReady !== (live?.hasFrame === true)) {
      this.rt.dnaData = this.rt.paletteData = null
      this.sampled = undefined
    }
    this.artworkKey = activeKey
    this.dnaKey = dnaKey
    this.sampledProfile = profile
    this.liveSample = liveSample
    this.liveFrameReady = live?.hasFrame === true
    const drawable = live?.canvas ?? media
    if (!this.rt.dnaData || drawable && this.sampled !== drawable) {
      const ready = live ? live.hasFrame : !media || ('naturalWidth' in media ? media.naturalWidth > 0 : media.readyState >= 2)
      if (ready) {
        // A decoded local file may have changed at the same path. Bypass an older
        // cache entry for this source; the director still writes its bounded cache.
        this.core.sampleSourceDna(drawable, { ...liveSample, forceResample: true })
        this.sampled = drawable
      }
    }
    return this.rt.dnaData ?? this.core.sampleSourceDna(undefined, { forceResample: Boolean(live) })
  }

  /** Skip the cached DNA when a newly opened video has only decoded a dark frame. */
  resampleVideo(media: HTMLVideoElement): void {
    if (!this.rt.destroyed && this.sampled === media && media.readyState >= 2) {
      this.core.sampleSourceDna(media, { forceResample: true })
    }
  }

  get motionPaletteReady(): boolean {
    const dna = this.rt.dnaData as ArtworkDna | undefined
    return Boolean(dna && !dna.isFallbackDna && Number(dna.pixelCount) >= 4 && Number(dna.meanLuma) >= 0.015)
  }

  get profile() { return this.core.getThemeProfile() }
  publish(status: Record<string, unknown>, highlightRolloff: number,
    contrast?: { currentContrast: number; currentApcaLc: number }): void {
    this.rt.highlightRolloff = highlightRolloff
    this.rt.currentContrast = contrast?.currentContrast ?? 0
    this.rt.currentApcaLc = contrast?.currentApcaLc ?? 0
    this.rt.livingStage.getStatus = () => status
    this.rt.stageBridge = { isWebglActive: () => status.webglActive === true,
      getDepthSandwichState: () => status.depthSandwich }
    this.core.broadcastCuratorSync()
  }
  destroy(): void {
    this.rt.destroyed = true
    this.core.disposeDnaCanvas()
    this.root = undefined; this.sampled = undefined
  }
}
