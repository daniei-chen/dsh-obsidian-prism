/** Harness lifecycle adapter for the original Google Antigravity seasonal canvas routines. */
import { createOfficialSnowRenderer, resizeOfficialSeasonalCanvas, isOfficialSnowSeason,
  OFFICIAL_SNOW_DARK, OFFICIAL_SNOW_LIGHT, type OfficialSnowRenderer } from './antigravity-seasonal.js'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import { isTranscriptBodyChurn, mutationElement } from './mutation-scope.ts'

interface SeasonalConfig { enabled: boolean; reducedMotion: boolean; dark: boolean }

/** The same original particle/ridge state follows the visible composer across native routes. */
export class SeasonalSnowController {
  private config: SeasonalConfig = { enabled: false, reducedMotion: false, dark: false }
  private attached = false
  private destroyed = false
  private root: HTMLDivElement | undefined
  private canvas: HTMLCanvasElement | undefined
  private context: CanvasRenderingContext2D | null = null
  private renderer: OfficialSnowRenderer | undefined
  private card: HTMLElement | undefined
  private observation: PrismDomSubscription | undefined
  private resize: ResizeObserver | undefined
  private intersection: IntersectionObserver | undefined
  private intersecting = true
  private frame = 0
  private lastStep = 0
  private lastDraw = 0
  private width = 0
  private pixelRatio = 0
  private previousLength = 0
  private lastPuff = 0
  private midnight: ReturnType<typeof setTimeout> | undefined
  private readonly sync = () => { this.syncCanvas() }
  private readonly onWindowResize = () => {
    if (!this.resize) { this.width = 0; this.syncCanvas() }
    else if (this.width > 0) this.updateWidth(this.width)
  }
  private readonly input = (event: Event) => {
    if (!this.card?.contains(event.target as Node)) return
    this.syncTextLength()
  }

  private syncTextLength(): void {
    const length = this.textLength()
    if (length === this.previousLength) return
    if (!this.config.reducedMotion && !this.doc?.hidden && this.intersecting) {
      const now = this.doc?.defaultView?.performance.now() ?? 0
      // Original official typing/clear reactions, including the 90ms admission.
      if (length === 0 && this.previousLength >= 2) this.renderer?.puff(22, .04)
      else if (length > 0 && now - this.lastPuff > 90) { this.lastPuff = now; this.renderer?.puff(5, .74) }
    }
    this.previousLength = length
  }

  constructor(private readonly doc: Document | undefined, private readonly observeDom?: PrismDomSubscribe,
    private readonly activeSession?: () => string | undefined) {}

  configure(config: SeasonalConfig): void {
    this.config = config
    if (this.attached) this.syncCanvas()
  }

  attach(): void {
    if (this.attached || this.destroyed || !this.doc) return
    this.attached = true
    this.doc.addEventListener('visibilitychange', this.sync)
    this.doc.addEventListener('input', this.input, true)
    this.doc.defaultView?.addEventListener('resize', this.onWindowResize)
    this.syncCanvas()
  }

  private textLength(): number {
    const editor = this.card?.querySelector<HTMLTextAreaElement>('textarea')
    return editor?.value.length ?? this.card?.querySelector('[contenteditable="true"]')?.textContent?.length ?? 0
  }

  private stop(): void {
    if (this.frame) this.doc?.defaultView?.cancelAnimationFrame(this.frame)
    this.frame = this.lastStep = this.lastDraw = 0
  }

  private readonly tick = (now: number): void => {
    this.frame = 0
    if (this.destroyed || !this.canvas?.isConnected || this.doc?.hidden || !this.intersecting || this.config.reducedMotion) {
      this.lastStep = this.lastDraw = 0
      return
    }
    // Original official cadence: 30fps while falling; native RAF during puffs.
    if (this.renderer?.hasActivePuffs() || this.lastDraw === 0 || now - this.lastDraw >= 33) {
      const elapsed = this.lastStep > 0 ? Math.min(.05, (now - this.lastStep) / 1000) : .016
      this.lastStep = this.lastDraw = now
      if (this.context) this.renderer?.stepAndDraw(this.context, now / 1000, elapsed, this.palette())
    }
    this.frame = this.doc!.defaultView!.requestAnimationFrame(this.tick)
  }

  private palette() { return this.config.dark ? OFFICIAL_SNOW_DARK : OFFICIAL_SNOW_LIGHT }

  private start(): void {
    if (this.frame || this.width <= 0 || this.config.reducedMotion || this.doc?.hidden || !this.intersecting || !this.context) return
    this.lastStep = this.lastDraw = 0
    this.frame = this.doc!.defaultView!.requestAnimationFrame(this.tick)
  }

  private scheduleCalendar(): void {
    if (this.midnight || !this.config.enabled) return
    const next = new Date(); next.setHours(24, 0, 0, 0)
    this.midnight = setTimeout(() => { this.midnight = undefined; this.syncCanvas() }, next.getTime() - Date.now() + 20)
  }

  private syncCanvas(): void {
    const doc = this.doc
    if (!doc || this.destroyed) return
    if (!this.config.enabled || !isOfficialSnowSeason()) {
      this.releaseCanvas()
      clearTimeout(this.midnight); this.midnight = undefined
      this.scheduleCalendar()
      return
    }
    this.scheduleCalendar()
    if (!this.observation) {
      const subscribe = this.observeDom ?? createPrismDomObserver(doc).subscribe
      this.observation = subscribe([{ target: doc.body, options: { childList: true, subtree: true, attributes: true,
        attributeFilter: ['hidden', 'aria-hidden', 'data-conversation-session'] } }], records => {
          if (records.some(record => !isTranscriptBodyChurn(record)
            && !mutationElement(record)?.closest('[data-mascot-stage], [data-prism-seasonal-snow], [data-composer-input]'))) this.syncCanvas()
          else if (records.some(record => mutationElement(record)?.closest('[data-composer-input]'))) this.syncTextLength()
        })
    }
    const route = this.activeSession?.()
    const cards = [...doc.querySelectorAll<HTMLElement>('[data-composer-card]')].filter(card => !card.closest('[hidden], [aria-hidden="true"]'))
    const card = cards.find(candidate => candidate.closest('[data-conversation-content]')?.getAttribute('data-conversation-session') === route) ?? cards[0]
    if (!card) { this.stop(); return }
    if (!this.root) {
      this.root = doc.createElement('div'); this.root.className = 'prism-seasonal-overlay'
      this.root.setAttribute('data-prism-seasonal-snow', ''); this.root.setAttribute('aria-hidden', 'true')
      this.canvas = doc.createElement('canvas'); this.root.append(this.canvas)
      this.renderer = createOfficialSnowRenderer()
    }
    if (this.card !== card || this.root.parentElement !== card) {
      this.resize?.disconnect(); this.intersection?.disconnect()
      this.card = card; card.append(this.root)
      this.previousLength = this.textLength()
      this.intersecting = true
      if (typeof ResizeObserver !== 'undefined') {
        this.resize ??= new ResizeObserver(entries => {
          const entry = entries.find(entry => entry.target === this.root)
          if (!entry || this.destroyed || !this.root?.isConnected) return
          this.updateWidth(entry.contentRect.width)
          this.syncPlayback()
        })
        this.resize.observe(this.root)
      } else this.width = 0
      if (typeof IntersectionObserver !== 'undefined') {
        this.intersection ??= new IntersectionObserver(entries => {
          this.intersecting = entries.at(-1)?.isIntersecting ?? false
          if (this.intersecting) this.start(); else this.stop()
        }, { rootMargin: '120px' })
        this.intersection.observe(card)
      }
    }
    // ResizeObserver delivers the layout result after the browser's measure
    // phase. Never force a synchronous layout for streamed text or pet changes.
    if (!this.resize && this.width === 0) this.updateWidth(this.root.clientWidth || card.getBoundingClientRect().width)
    this.syncTextLength()
    this.syncPlayback()
  }

  private updateWidth(width: number): void {
    // Match the previous clientWidth geometry and avoid reallocating the canvas
    // for subpixel layout jitter while a menu or conversation route settles.
    width = Math.round(width)
    if (width <= 0) { this.width = 0; this.stop(); return }
    const pixelRatio = Math.min(2, this.doc?.defaultView?.devicePixelRatio || 1)
    if (width !== this.width || pixelRatio !== this.pixelRatio) {
      this.width = width
      this.pixelRatio = pixelRatio
      this.context = resizeOfficialSeasonalCanvas(this.canvas!, width + 32, 124)
      this.renderer!.resize(width + 32, 124, { x: 11, y: 96, w: width + 10 })
    }
  }

  private syncPlayback(): void {
    if (this.config.reducedMotion || this.doc?.hidden) this.stop()
    if (this.context && !this.doc?.hidden && (this.config.reducedMotion || !this.frame)) {
      this.renderer!.stepAndDraw(this.context, 0, 0, this.palette())
    }
    this.start()
  }

  private releaseCanvas(): void {
    this.stop(); this.observation?.unsubscribe(); this.observation = undefined
    this.resize?.disconnect(); this.resize = undefined
    this.intersection?.disconnect(); this.intersection = undefined
    this.root?.remove(); this.root = undefined
    this.canvas = undefined; this.context = null; this.renderer = undefined; this.card = undefined; this.width = this.pixelRatio = 0
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    clearTimeout(this.midnight); this.midnight = undefined
    this.doc?.removeEventListener('visibilitychange', this.sync)
    this.doc?.removeEventListener('input', this.input, true)
    this.doc?.defaultView?.removeEventListener('resize', this.onWindowResize)
    this.releaseCanvas()
  }
}
