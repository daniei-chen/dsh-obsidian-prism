/** Native input and read-only telemetry for the retained beta.10 director. */
import { createCuratorHelpers } from './wallpaper-upstream/runtime-curator.cjs'
import * as procedural from './wallpaper-upstream/wallpaper-procedural.cjs'
import { measureLayoutMetrics } from './wallpaper-upstream/optics-layout.cjs'
import type { ArtworkDna } from './wallpaper-upstream/optics-dna.cjs'
import type { WallpaperOptics } from '../../shared/wallpaper-optics.ts'
import type { LiveScenePixels } from './wallpaper-upstream/live-scene-stage.cjs'

export class WallpaperCurator {
  // Upstream runtime is an untyped private CJS boundary. Native owners project
  // only the wallpaper state needed by its analyzer, never host session state.
  private readonly rt: Record<string, any> = {
    destroyed: false, state: { enabled: true, _hasV2: true, slots: { dark: {} }, mediaRecipes: {} },
    focalPoint: { fx: 0.5, fy: 0.42 }, highlightRolloff: 0, currentContrast: 0, currentApcaLc: 0,
    livingStage: { seedAmbilightFromDna() {}, getStatus: () => ({}) },
  }
  private readonly core: ReturnType<typeof createCuratorHelpers>
  private sampled: HTMLImageElement | HTMLVideoElement | undefined
  private sampledTheme = ''
  private liveSample: LiveScenePixels | null | undefined
  private mediaKey = ''
  private root: HTMLElement | undefined

  constructor(private readonly doc: Document, private readonly win: Window) {
    this.core = createCuratorHelpers({ doc, win, rt: this.rt,
      getProceduralMod: () => procedural,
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
    blurPx: number, media?: HTMLImageElement | HTMLVideoElement, customized = false, liveSample?: LiveScenePixels | null): ArtworkDna {
    this.root = root
    this.rt.layoutMetrics = measureLayoutMetrics(this.doc, this.win)
    this.rt.state.slots.dark = { source: { kind: optics.source, builtinId: optics.builtinId, path },
      stage: optics.stage, directorMood: optics.directorMood, exposure, blurPx, fit, advanced: { ...optics } }
    this.rt.state.adaptiveTint = optics.adaptiveTint
    const activeKey = this.core.getCurrentMediaKey()
    this.rt.state.mediaRecipes = customized && activeKey ? { [activeKey]: { customized: true } } : {}
    this.rt.state.mediaType = liveSample ? 'live-scene' : media?.tagName === 'VIDEO' ? 'video' : 'image'
    this.rt.state.mediaUrl = media?.src ?? ''
    this.rt.renderMode = media || liveSample ? 'native' : 'builtin'
    this.rt.mediaTag = liveSample ? 'LIVE_SCENE' : media?.tagName ?? 'CANVAS'
    const key = `${optics.source}:${optics.builtinId}:${path}`
    const theme = this.doc.documentElement.getAttribute('data-ag-cs-theme') ?? 'dark'
    if (this.mediaKey !== key || this.sampledTheme !== theme || this.liveSample !== liveSample) {
      this.rt.dnaData = this.rt.paletteData = null
      this.sampled = undefined
    }
    this.mediaKey = key; this.sampledTheme = theme; this.liveSample = liveSample
    if (!this.rt.dnaData || media && this.sampled !== media) {
      const ready = !media || ('naturalWidth' in media ? media.naturalWidth > 0 : media.readyState >= 2)
      if (ready) {
        // A decoded local file may have changed at the same path. Bypass an older
        // cache entry for this source; the director still writes its bounded cache.
        this.core.sampleSourceDna(media, { ...liveSample, forceResample: true })
        this.sampled = media
      }
    }
    return this.rt.dnaData ?? this.core.sampleSourceDna(undefined)
  }

  /** Skip the cached DNA when a newly opened video has only decoded a dark frame. */
  resampleVideo(media: HTMLVideoElement): void {
    if (!this.rt.destroyed && this.sampled === media && media.readyState >= 2) {
      this.core.sampleSourceDna(media, { forceResample: true })
    }
  }

  get videoPaletteReady(): boolean {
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
