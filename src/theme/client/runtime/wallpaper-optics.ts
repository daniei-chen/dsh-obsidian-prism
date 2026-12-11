/** Native geometry/lifetime adapter for the original beta.10 optical algorithms. */
import type { WallpaperOptics } from '../../shared/wallpaper-optics.ts'
import { createProceduralEngine, type ProceduralEngine } from './wallpaper-upstream/wallpaper-procedural.cjs'
import { computeZonalSmokedGlassAlphas, buildMeltScrimGradient, buildClearFeatherCloudGradient, buildLocalLightFieldCloud, getStaticBlueNoiseUri, resolveFocalAndObjectPos, resolveDirectorMoodTokens, computeCrossThemeProtection } from './wallpaper-upstream/optics-tokens.cjs'
import { deriveCohesiveSurfaceTokens } from './wallpaper-upstream/optics-color.cjs'
import { measureLayoutMetrics } from './wallpaper-upstream/optics-layout.cjs'
import { WallpaperLivingStage, type WallpaperLivingOptions } from './wallpaper-living.ts'
import { WallpaperCurator } from './wallpaper-curator.ts'
import { WallpaperSurfaceController } from './wallpaper-surfaces.ts'
import { ensureWallpaperStage } from './wallpaper-stage-dom.ts'
import type { WallpaperImageCompanions } from './wallpaper-upstream/stage-bridge.cjs'
import type { PrismObserveSize } from './dom-observation.ts'
import { readPrismPerformanceCaps } from './performance-caps.ts'

export class WallpaperOpticsController {
  private engine: ProceduralEngine | undefined
  private canvas: HTMLCanvasElement | undefined
  private curator: WallpaperCurator | undefined
  private readonly surfaces: WallpaperSurfaceController
  private root: HTMLElement | undefined
  private mask: HTMLDivElement | undefined
  private grain: HTMLDivElement | undefined
  private resize: (() => void) | undefined
  private resizeTarget: HTMLElement | null = null
  private living: WallpaperLivingStage | undefined
  private masterImage: HTMLImageElement | undefined
  private paused = false
  private path = ''
  private fit = 'cover'
  private companions: WallpaperImageCompanions | undefined
  liveMedia: ReturnType<typeof import('./wallpaper-live-renderer.ts').mountLiveWallpaper> = null
  private latest: { optics: WallpaperOptics; exposure: number; media?: HTMLImageElement | HTMLVideoElement; blurPx: number; customized: boolean } | undefined
  private readonly onResize = () => {
    const state = this.latest
    if (this.root && state) this.configure(this.root, state.optics, state.exposure, state.media, state.blurPx, state.customized)
  }

  constructor(private readonly doc: Document, private readonly win: Window,
    private readonly options: WallpaperLivingOptions = {}, private readonly observeSize?: PrismObserveSize) {
    this.surfaces = new WallpaperSurfaceController(doc, win, {
      // Older flat settings and unsaved slider previews can supply explicit blur
      // before a recipe exists. Preserve the configured blur in both cases.
      getVisualContext: () => ({ paused: this.paused, customized: Boolean(this.latest?.customized || this.latest?.blurPx) }),
    })
  }

  setMediaInfo(path: string, fit: string, companions?: WallpaperImageCompanions): void {
    this.path = path; this.fit = fit; this.companions = companions
  }

  /** A source change releases GL resources; optics edits keep the existing renderer and actors. */
  mountBuiltin(root: HTMLElement): void {
    this.release()
    this.root = root
    const canvas = this.doc.createElement('canvas')
    canvas.className = 'ag-prism-wallpaper-media ag-prism-wp-media'
    canvas.setAttribute('data-prism-wallpaper-builtin', '')
    const stage = ensureWallpaperStage(root)
    stage.replaceChildren(canvas)
    root.replaceChildren(stage)
    this.canvas = canvas
    this.engine = createProceduralEngine({ document: this.doc, window: this.win, onCanvasSwap: next => {
      this.canvas = next
      next.classList.add('ag-prism-wallpaper-media', 'ag-prism-wp-media')
      next.setAttribute('data-prism-wallpaper-builtin', '')
    } })
    this.engine.attach(canvas, null)
  }

  get activeBuiltin(): boolean { return this.engine !== undefined }
  get imageStageActive(): boolean { return this.living?.imageStageActive === true }

  /** The retained curator performs a bounded read after decode. */
  sample(media: HTMLVideoElement, resample = false): boolean {
    if (!this.root || this.latest?.media !== media) return false
    if (resample) this.curator?.resampleVideo(media)
    this.onResize()
    return this.curator?.videoPaletteReady === true
  }

  configure(root: HTMLElement, optics: WallpaperOptics, exposure: number, media?: HTMLImageElement | HTMLVideoElement,
    blurPx = 0, customized = false): void {
    this.root = root
    this.latest = { optics, exposure, media, blurPx, customized }
    const html = this.doc.documentElement
    const light = html.getAttribute('data-ag-cs-theme') === 'light'
    const motion = html.getAttribute('data-ag-cs-motion') || html.getAttribute('data-ag-cs-motion-level') || 'standard'
    const caps = readPrismPerformanceCaps(this.doc)
    const reduced = motion === 'off' || motion === 'subtle' || caps.mode === 'performance'
      || html.getAttribute('data-ag-cs-ignore-rm') !== '1' && this.win.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
    const vibe = reduced ? 'static' : optics.vibe
    this.curator ??= new WallpaperCurator(this.doc, this.win)
    const fallback = optics.builtinId === 'daylight-blinds' ? [204, 162, 108] : optics.builtinId === 'liquid-mica' ? [122, 167, 248] : [91, 137, 214]
    const dna = this.curator.configure(root, optics, exposure, this.path, this.fit, blurPx,
      media ?? this.masterImage, customized, this.liveMedia?.sample)
    const surfaceVisual = this.surfaces.configure(root, optics, exposure, this.path, this.fit, blurPx, media, dna, this.curator.profile)
    const surfaceMode = optics.stage === 'island' || optics.directorMood === 'focus' ? 'smoked' : 'clear'
    const zones = computeZonalSmokedGlassAlphas(dna, optics.directorMood, exposure, light, optics.wcagLock, surfaceMode)
    const metrics = measureLayoutMetrics(this.doc, this.win)
    const { seatWidth: width, colLeft: left, colRight: right } = metrics
    const swatches = dna.swatches?.map(swatch => swatch.rgb).slice(0, 4) ?? [fallback]
    root.dataset.prismWallpaperPalette = JSON.stringify(swatches)
    const selectedColor = swatches[optics.selectedSwatchIndex] ?? swatches[0] ?? fallback
    const profile = this.curator.profile
    const cohesive = deriveCohesiveSurfaceTokens(selectedColor, profile, optics.adaptiveTint ? optics.surfaceCohesion : 0)
    const rgb = (Array.isArray(cohesive.glassRgb) ? cohesive.glassRgb : cohesive.l1) as number[]
    root.dataset.prismWallpaperStage = optics.stage
    root.dataset.prismWallpaperMood = optics.directorMood
    root.dataset.prismWallpaperMotion = reduced ? 'static' : motion
    root.dataset.prismWallpaperSurface = surfaceMode
    html.setAttribute('data-prism-wallpaper-bottom-aura', String(optics.bottomAura))
    root.style.setProperty('--prism-wp-reading-alpha', String(zones.readingAlpha))
    root.style.setProperty('--prism-wp-panel-rgb', rgb.join(','))
    root.style.setProperty('--prism-wp-col-left', `${left}px`)
    root.style.setProperty('--prism-wp-col-right', `${Math.max(0, width - right)}px`)
    if (!this.mask || this.mask.parentElement !== root) {
      this.mask = this.doc.createElement('div')
      this.mask.className = 'ag-prism-wallpaper-reading-mask'
      root.append(this.mask)
    }
    const focal = resolveFocalAndObjectPos({ focalMode: optics.focalMode, directorMood: optics.directorMood }, dna.focal, dna.smartComposition, metrics)
    this.mask.style.backgroundImage = [surfaceMode === 'clear'
      ? buildClearFeatherCloudGradient(rgb, zones.readingAlpha!, left, right, width, metrics.narrow)
      : buildMeltScrimGradient(rgb, zones.readingAlpha!, 0.16, left, right, width, metrics.narrow),
      buildLocalLightFieldCloud(rgb, dna, metrics, this.win.innerWidth, light, false, optics.directorMood)].join(',')
    const positionedMedia = this.liveMedia?.canvas ?? media
    if (positionedMedia) positionedMedia.style.objectPosition = focal.objPos
    if (!this.grain || this.grain.parentElement !== root) {
      this.grain = this.doc.createElement('div')
      this.grain.className = 'ag-prism-wallpaper-grain ag-prism-wp-grain'
      root.append(this.grain)
    }
    this.grain.style.backgroundImage = optics.filmGrain ? `url("${getStaticBlueNoiseUri(this.doc)}")` : 'none'
    this.grain.hidden = !optics.filmGrain
    this.engine?.configure({ useBuiltin: true, builtinId: optics.builtinId, theme: light ? 'light' : 'dark',
      motion: reduced ? 'off' : motion, vibe, reducedMotion: reduced, disableParticles: caps.mode === 'performance', maxDpr: caps.maxDpr })
    this.living ??= new WallpaperLivingStage(this.doc, this.win, { ...this.options,
      onPointer: (x, y) => this.engine?.setPointer(x, y),
      onMasterImage: image => { this.masterImage = image; this.onResize() },
      onMasterPresentation: active => {
        if (active === root.hasAttribute('data-prism-wallpaper-master')) return
        root.toggleAttribute('data-prism-wallpaper-master', active)
        const stage = root.querySelector<HTMLElement>('.ag-prism-wp-webgl')
        if (stage) stage.style.opacity = root.style.getPropertyValue('--ag-wp-opacity') || String(exposure)
        this.engine?.configure({ paused: active || this.paused, forceRedraw: !active && !this.paused })
      },
    })
    this.living.liveMedia = this.liveMedia
    this.living.configure(root, optics, media, dna, this.path, this.fit, {
      ...surfaceVisual?.stageVisual,
      focalOut: surfaceVisual?.stageVisual.focalOut ?? focal,
      moodTokens: surfaceVisual?.stageVisual.moodTokens ?? resolveDirectorMoodTokens(optics.directorMood, dna, light),
      prof: surfaceVisual?.stageVisual.prof ?? profile, exposure, blurPx,
      customized: surfaceVisual?.stageVisual.customized ?? customized, fit: this.fit,
      vibe, activeRimRgb: surfaceVisual?.activeRimRgb ?? selectedColor,
      tokens: surfaceVisual?.tokens ?? cohesive,
      highlightRolloff: surfaceVisual?.highlightRolloff ?? computeCrossThemeProtection(dna, light, optics.directorMood).highlightRolloff,
    }, this.companions)
    this.living.pause(this.paused || reduced)
    if (media?.tagName === 'IMG') {
      media.style.opacity = this.living.imageStageActive ? '0' : String(exposure)
      media.style.filter = this.living.imageStageActive ? 'none' : blurPx > 0 ? `blur(${blurPx}px)` : 'none'
    }
    const stage = root.querySelector<HTMLElement>('.ag-prism-wp-webgl')
    if (stage) stage.style.opacity = String(exposure)
    this.curator.publish(this.living.snapshot, surfaceVisual?.highlightRolloff
      ?? computeCrossThemeProtection(dna, light, optics.directorMood).highlightRolloff, surfaceVisual)
    const Resize = (this.win as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver
    const target = root.parentElement
    if (target !== this.resizeTarget) {
      this.resize?.()
      this.resize = undefined
      this.resizeTarget = target
      if (target && this.observeSize) this.resize = this.observeSize(target, this.onResize)
      else if (target && Resize) {
        const observer = new Resize(this.onResize)
        observer.observe(target)
        this.resize = () => observer.disconnect()
      }
    }
    this.win.addEventListener('resize', this.onResize)
  }

  pause(paused: boolean): void {
    this.paused = paused
    const frozen = paused || this.root?.hasAttribute('data-prism-wallpaper-master') === true
    this.engine?.configure({ paused: frozen, forceRedraw: !frozen })
    const motion = this.latest?.optics && this.root?.dataset.prismWallpaperMotion
    this.living?.pause(paused || motion === 'static')
  }

  syncComparison(): void { this.living?.syncComparison() }

  sampleLiveMica(pixels: Uint8ClampedArray, width: number, height: number, first: boolean): void {
    this.living?.sampleLiveMica(pixels, width, height, first)
  }

  release(): void {
    this.liveMedia = null
    this.surfaces.disable()
    this.living?.destroy()
    this.living = undefined
    this.masterImage = undefined
    this.root?.removeAttribute('data-prism-wallpaper-master')
    this.engine?.destroy()
    this.engine = undefined
    this.canvas = undefined
    this.curator?.destroy()
    this.curator = undefined
    this.resize?.()
    this.resize = undefined
    this.resizeTarget = null
    this.win.removeEventListener('resize', this.onResize)
    this.mask?.remove()
    this.grain?.remove()
    this.mask = this.grain = undefined
    this.latest = undefined
    this.root = undefined
    this.doc.documentElement.removeAttribute('data-prism-wallpaper-bottom-aura')
  }
}
