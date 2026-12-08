/** Native geometry/lifetime adapter for the original beta.10 optical algorithms. */
import type { WallpaperOptics } from '../../shared/wallpaper-optics.ts'
import { createProceduralEngine, type ProceduralEngine } from './wallpaper-upstream/wallpaper-procedural.cjs'
import { analyzeArtworkDna, buildFallbackDna, type ArtworkDna } from './wallpaper-upstream/optics-dna.cjs'
import { computeZonalSmokedGlassAlphas, buildMeltScrimGradient, getStaticBlueNoiseUri, resolveFocalAndObjectPos } from './wallpaper-upstream/optics-tokens.cjs'
import { deriveBrandAccentTokens, deriveCohesiveSurfaceTokens } from './wallpaper-upstream/optics-color.cjs'

export class WallpaperOpticsController {
  private engine: ProceduralEngine | undefined
  private canvas: HTMLCanvasElement | undefined
  private dna: ArtworkDna | undefined
  private sampled: HTMLImageElement | HTMLVideoElement | undefined
  private sampleLight: boolean | undefined
  private sampleFailed: HTMLImageElement | HTMLVideoElement | undefined
  private root: HTMLElement | undefined
  private mask: HTMLDivElement | undefined
  private grain: HTMLDivElement | undefined
  private resize: ResizeObserver | undefined
  private latest: { optics: WallpaperOptics; exposure: number; media?: HTMLImageElement | HTMLVideoElement } | undefined
  private readonly onResize = () => { if (this.root && this.latest) this.configure(this.root, this.latest.optics, this.latest.exposure, this.latest.media) }

  constructor(private readonly doc: Document, private readonly win: Window) {}

  /** A source change releases GL resources; optics edits keep the existing renderer and actors. */
  mountBuiltin(root: HTMLElement): void {
    this.release()
    this.root = root
    const canvas = this.doc.createElement('canvas')
    canvas.className = 'ag-prism-wallpaper-media'
    canvas.setAttribute('data-prism-wallpaper-builtin', '')
    root.replaceChildren(canvas)
    this.canvas = canvas
    this.engine = createProceduralEngine({ document: this.doc, window: this.win, onCanvasSwap: next => {
      this.canvas = next
      next.setAttribute('data-prism-wallpaper-builtin', '')
    } })
    this.engine.attach(canvas, null)
  }

  get activeBuiltin(): boolean { return this.engine !== undefined }

  /** A single small read after decode, never a video-frame sampling loop. */
  sample(media: HTMLImageElement | HTMLVideoElement): void {
    if (!this.root || this.latest?.media !== media) return
    if (this.sampleFailed === media) return
    const light = this.doc.documentElement.getAttribute('data-ag-cs-theme') === 'light'
    if (this.sampled === media && this.sampleLight === light) return
    const width = 'naturalWidth' in media ? media.naturalWidth : media.videoWidth
    if (!width) return
    const canvas = this.doc.createElement('canvas')
    canvas.width = canvas.height = 32
    try {
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) return
      context.drawImage(media, 0, 0, 32, 32)
      this.dna = analyzeArtworkDna(context.getImageData(0, 0, 32, 32).data, 32, 32, { isLight: light })
      this.sampled = media
      this.sampleLight = light
    } catch { this.sampleFailed = media /* Keep upstream's safe fallback for an unreadable frame. */ }
    finally { canvas.width = canvas.height = 0 }
    if (this.sampled === media || this.sampleFailed === media) this.onResize()
  }

  configure(root: HTMLElement, optics: WallpaperOptics, exposure: number, media?: HTMLImageElement | HTMLVideoElement): void {
    this.root = root
    this.latest = { optics, exposure, media }
    const html = this.doc.documentElement
    const light = html.getAttribute('data-ag-cs-theme') === 'light'
    const motion = html.getAttribute('data-ag-cs-motion') || html.getAttribute('data-ag-cs-motion-level') || 'standard'
    const reduced = motion === 'off' || motion === 'subtle' || html.getAttribute('data-ag-cs-perf-mode') === 'performance'
      || html.getAttribute('data-ag-cs-ignore-rm') !== '1' && this.win.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
    if (media && this.sampleLight !== light && this.sampleFailed !== media) {
      const ready = 'naturalWidth' in media ? media.naturalWidth > 0 : media.readyState >= 2
      if (ready) this.sample(media)
    }
    const fallback = optics.builtinId === 'daylight-blinds' ? [204, 162, 108] : optics.builtinId === 'liquid-mica' ? [122, 167, 248] : [91, 137, 214]
    const dna = this.dna && (!media || this.sampleLight === light) ? this.dna : buildFallbackDna(fallback, light)
    const zones = computeZonalSmokedGlassAlphas(dna, optics.directorMood, exposure, light, optics.wcagLock, 'smoked')
    const surface = root.parentElement?.getBoundingClientRect()
    const rect = this.doc.querySelector('[data-conversation-content]')?.getBoundingClientRect()
    const width = surface?.width || this.win.innerWidth
    const left = rect?.width ? Math.max(0, rect.left - (surface?.left || 0)) : Math.max(16, (width - 768) / 2)
    const right = rect?.width ? Math.min(width, left + rect.width) : Math.min(width - 16, left + 768)
    const cohesive = deriveCohesiveSurfaceTokens(dna.swatches?.[0]?.rgb ?? fallback, { isLight: light }, optics.adaptiveTint ? optics.surfaceCohesion : 0)
    const rgb = Array.isArray(cohesive.l0) ? cohesive.l0 as number[] : light ? [255, 255, 255] : [14, 16, 21]
    root.dataset.prismWallpaperStage = optics.stage
    root.dataset.prismWallpaperMood = optics.directorMood
    root.dataset.prismWallpaperMotion = reduced ? 'static' : motion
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
    this.mask.style.backgroundImage = buildMeltScrimGradient(rgb, zones.readingAlpha!, 0.16, left, right, width, width < 920)
    if (media) media.style.objectPosition = resolveFocalAndObjectPos({ focalMode: optics.focalMode, directorMood: optics.directorMood }, dna.focal, dna.smartComposition, { narrow: width < 920 }).objPos
    if (optics.adaptiveTint) {
      const accent = deriveBrandAccentTokens(dna.swatches?.[0]?.rgb ?? fallback, light)
      root.style.setProperty('--prism-wp-accent', String(accent.hex))
      html.style.setProperty('--prism-wallpaper-tint', String(accent.hex))
    } else {
      root.style.removeProperty('--prism-wp-accent')
      html.style.removeProperty('--prism-wallpaper-tint')
    }
    if (!this.grain || this.grain.parentElement !== root) {
      this.grain = this.doc.createElement('div')
      this.grain.className = 'ag-prism-wallpaper-grain'
      root.append(this.grain)
    }
    this.grain.style.backgroundImage = optics.filmGrain ? `url("${getStaticBlueNoiseUri(this.doc)}")` : 'none'
    this.grain.hidden = !optics.filmGrain
    this.engine?.configure({ useBuiltin: true, builtinId: optics.builtinId, theme: light ? 'light' : 'dark', motion: reduced ? 'off' : motion, reducedMotion: reduced, disableParticles: true, maxDpr: 1.25 })
    const Resize = (this.win as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver
    if (!this.resize && Resize && root.parentElement) {
      this.resize = new Resize(this.onResize)
      this.resize.observe(root.parentElement)
    }
    this.win.addEventListener('resize', this.onResize)
  }

  pause(paused: boolean): void { this.engine?.configure({ paused, forceRedraw: !paused }) }

  release(): void {
    this.engine?.destroy()
    this.engine = undefined
    this.canvas = undefined
    this.dna = undefined
    this.sampled = undefined
    this.sampleLight = undefined
    this.sampleFailed = undefined
    this.resize?.disconnect()
    this.resize = undefined
    this.win.removeEventListener('resize', this.onResize)
    this.mask?.remove()
    this.grain?.remove()
    this.mask = this.grain = undefined
    this.latest = undefined
    this.root = undefined
    this.doc.documentElement.removeAttribute('data-prism-wallpaper-bottom-aura')
    this.doc.documentElement.style.removeProperty('--prism-wallpaper-tint')
  }
}
