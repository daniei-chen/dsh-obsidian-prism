/** Harness lifecycle adapter for the original Google Antigravity seasonal canvas routines. */
import { createOfficialSnowRenderer, resizeOfficialSeasonalCanvas, isOfficialSnowSeason,
  OFFICIAL_SNOW_DARK, OFFICIAL_SNOW_LIGHT, type OfficialSnowRenderer } from './antigravity-seasonal.js'
import { createPrismDomObserver, readPrismResizeBox, type PrismDomSubscribe, type PrismDomSubscription, type PrismObserveSize, type PrismObserveVisibility } from './dom-observation.ts'
import { isTranscriptBodyChurn, mutationElement } from './mutation-scope.ts'
import snowShed from './upstream-snow-shed.cjs'
import { isPrismMotionSuspended, MOTION_VISIBILITY_EVENT } from './window-visibility.ts'

interface SeasonalConfig { enabled: boolean; reducedMotion: boolean; dark: boolean }

// Portable timing from beta.10's holiday-snow-enhancer.js.
const SNOW_INTERACTION_MS = 1200

/** The same original particle/ridge state follows the visible composer across native routes. */
export class SeasonalSnowController {
  private config: SeasonalConfig = { enabled: false, reducedMotion: false, dark: false }
  private attached = false
  private destroyed = false
  private root: HTMLDivElement | undefined
  private canvas: HTMLCanvasElement | undefined
  private context: CanvasRenderingContext2D | null = null
  private renderer: OfficialSnowRenderer | undefined
  private shed: ReturnType<typeof snowShed.createSnowShed> | undefined
  private card: HTMLElement | undefined
  private observation: PrismDomSubscription | undefined
  private resize: (() => void) | undefined
  private visibility: (() => void) | undefined
  private attachmentEpoch = 0
  private intersecting = true
  private frame = 0
  private lastStep = 0
  private lastDraw = 0
  private lastInteractionAt = -Infinity
  private needsPaint = true
  private width = 0
  private pixelRatio = 0
  private previousLength = 0
  private previousText = ''
  private composing = false
  private compositionTarget: Node | null = null
  private lastPuff = 0
  private midnight: ReturnType<typeof setTimeout> | undefined
  private readonly onVisibility = () => {
    this.syncCanvas()
  }
  private readonly onWindowResize = () => {
    if (!this.resize) { this.width = 0; this.syncCanvas() }
    else if (this.width > 0) {
      this.updateWidth(this.width)
      this.syncPlayback()
    }
  }
  private readonly onPointerMove = (event: PointerEvent) => {
    if (event.clientY >= (this.doc?.defaultView?.innerHeight ?? 900) - 260) this.markInteraction()
  }
  private readonly markInteraction = () => {
    if (!this.canvas?.isConnected || this.config.reducedMotion || this.doc?.hidden || !this.intersecting) return
    this.lastInteractionAt = this.now()
    this.start()
  }
  private readonly input = (event: Event) => {
    if (!this.card?.contains(event.target as Node)) return
    this.syncTextLength(event)
  }
  private readonly onCompositionStart = (event: Event) => {
    const target = event.target
    if (!this.card || !(target instanceof Node) || !this.card.contains(target)) return
    this.composing = true
    this.compositionTarget = target
  }
  private readonly onCompositionEnd = (event: Event) => {
    const target = event.target
    if (!this.card || !(target instanceof Node) || !this.card.contains(target)) return
    // A duplicated or out-of-order compositionend has no matching open composition.
    if (!this.composing || this.compositionTarget !== target) return
    this.composing = false
    this.compositionTarget = null
    this.syncTextLength(event)
  }

  private syncTextLength(event?: Event): void {
    if (this.composing || (event && this.isCompositionInput(event))) return
    const text = this.editorText()
    const length = text.length
    const changed = text !== this.previousText
    const input = event as InputEvent | undefined
    const imeCommit = event?.type === 'compositionend' && typeof input?.data === 'string' && input.data.trim().length > 0
    // An unchanged input is an echo or stale delivery unless it is an explicit
    // history action. This holds beyond the upstream 40ms post-IME window.
    if (event?.type === 'input' && !changed && !/^history/i.test(input?.inputType ?? '')) return
    if (event && !this.eventDataMatchesEditor(event, text)) return
    const editDelta = changed || imeCommit || typeof input?.data === 'string' && input.data.length > 0
      || /^(?:delete|insert|history)/i.test(input?.inputType ?? '')
    if (!editDelta) return
    const now = this.now()
    if (!this.config.reducedMotion && !isPrismMotionSuspended(this.doc) && this.intersecting) {
      const burst = length === 0 && this.previousLength >= 2
      // Original official typing/clear reactions, including the 90ms admission.
      if (burst) this.renderer?.puff(22, .04)
      else if (changed && length > 0 && now - this.lastPuff > 90) { this.lastPuff = now; this.renderer?.puff(5, .74) }
      this.markInteraction()
      if (event && this.canvas && this.root && this.shed) {
        this.shed.trigger(this.root, this.root, this.width, burst
          ? { mode: 'burst' }
          : { mode: 'type', caretRatio: this.caretRatio(event) })
      }
    }
    this.previousLength = length
    this.previousText = text
  }

  private eventDataMatchesEditor(event: Event, text: string): boolean {
    const data = (event as InputEvent | CompositionEvent).data
    if (typeof data !== 'string' || data.length === 0) return true
    const normalize = (value: string): string => value.replace(/\r\n?/g, '\n')
    const wanted = normalize(data)
    const normalized = normalize(text)
    const target = event.target
    if (target instanceof HTMLTextAreaElement) {
      const end = Number.isFinite(target.selectionEnd) ? target.selectionEnd : target.value.length
      // Synthetic DOM updates may not move the default caret. A focused editor
      // at offset 0 is a real caret position and must not fall back to the end.
      if (end === 0 && target.value.length > 0 && this.doc?.activeElement !== target) return normalized.endsWith(wanted)
      return normalized.slice(Math.max(0, end - wanted.length), end).endsWith(wanted)
    }
    const selection = this.doc?.getSelection?.()
    if (selection?.focusNode && this.card?.contains(selection.focusNode) && Number.isFinite(selection.focusOffset)) {
      const node = selection.focusNode
      if (node.nodeType === 3) {
        return normalize((node.nodeValue ?? '').slice(0, selection.focusOffset)).endsWith(wanted)
      }
      const previous = selection.focusOffset > 0 ? node.childNodes[selection.focusOffset - 1] : null
      if (previous?.textContent) return normalize(previous.textContent).endsWith(wanted)
    }
    return normalized.endsWith(wanted)
  }

  private isCompositionInput(event: Event): boolean {
    const input = event as InputEvent
    return event.type === 'compositionupdate'
      || (event.type === 'input' && (input.isComposing === true || input.inputType === 'insertCompositionText'))
  }

  private caretRatio(event: Event): number {
    const target = event.target
    if (target instanceof HTMLTextAreaElement && Number.isFinite(target.selectionStart)) {
      return Math.max(.06, Math.min(.94, target.selectionStart / Math.max(1, target.value.length)))
    }
    const selection = this.doc?.getSelection()
    if (selection?.focusNode && this.card?.contains(selection.focusNode) && Number.isFinite(selection.focusOffset)) {
      return Math.max(.06, Math.min(.94, .08 + (selection.focusOffset % 44) / 44 * .8))
    }
    return Math.max(.06, Math.min(.94, .08 + (this.textLength() % 44) / 44 * .8))
  }

  constructor(private readonly doc: Document | undefined, private readonly observeDom?: PrismDomSubscribe,
    private readonly activeSession?: () => string | undefined, private readonly observeSize?: PrismObserveSize,
    private readonly observeVisibility?: PrismObserveVisibility,
    private readonly isBusy?: () => boolean) {}

  configure(config: SeasonalConfig): void {
    if (this.config.reducedMotion !== config.reducedMotion || this.config.dark !== config.dark) {
      this.needsPaint = true
    }
    this.config = config
    if (this.attached) this.syncCanvas()
  }

  attach(): void {
    if (this.attached || this.destroyed || !this.doc) return
    this.attached = true
    this.doc.addEventListener('visibilitychange', this.onVisibility)
    this.doc.addEventListener('input', this.input, true)
    this.doc.addEventListener('compositionstart', this.onCompositionStart, true)
    this.doc.addEventListener('compositionend', this.onCompositionEnd, true)
    this.doc.addEventListener('keydown', this.markInteraction, { capture: true, passive: true })
    this.doc.addEventListener('pointerdown', this.markInteraction, { capture: true, passive: true })
    this.doc.addEventListener('pointermove', this.onPointerMove, { capture: true, passive: true })
    this.doc.defaultView?.addEventListener('resize', this.onWindowResize)
    this.doc.defaultView?.addEventListener(MOTION_VISIBILITY_EVENT, this.onVisibility)
    this.syncCanvas()
  }

  private textLength(): number {
    return this.editorText().length
  }

  private editorText(): string {
    const editor = this.card?.querySelector<HTMLTextAreaElement>('textarea')
    return editor?.value ?? this.card?.querySelector('[contenteditable="true"]')?.textContent ?? ''
  }

  private stop(): void {
    if (this.frame) this.doc?.defaultView?.cancelAnimationFrame(this.frame)
    this.frame = this.lastStep = this.lastDraw = 0
  }

  private now(): number { return this.doc?.defaultView?.performance.now() ?? 0 }

  private canAnimate(): boolean {
    return !this.destroyed && this.canvas?.isConnected === true && !isPrismMotionSuspended(this.doc)
      && this.intersecting && !this.config.reducedMotion
  }

  private readonly tick = (now: number): void => {
    this.frame = 0
    const puffs = this.renderer?.hasActivePuffs() === true
    if (!this.canAnimate()) {
      this.lastStep = this.lastDraw = 0
      return
    }
    const busy = this.isBusy?.() === true
    const gap = busy ? 110 : now - this.lastInteractionAt <= SNOW_INTERACTION_MS ? 16 : 52
    if ((!busy && puffs) || this.lastDraw === 0 || now - this.lastDraw >= gap - 3) {
      const elapsed = this.lastStep > 0 ? Math.min(.05, (now - this.lastStep) / 1000) : .016
      this.lastStep = this.lastDraw = now
      if (this.context) this.renderer?.stepAndDraw(this.context, now / 1000, elapsed, this.palette())
    }
    this.frame = this.doc!.defaultView!.requestAnimationFrame(this.tick)
  }

  private palette() { return this.config.dark ? OFFICIAL_SNOW_DARK : OFFICIAL_SNOW_LIGHT }

  private start(): void {
    if (this.frame || this.width <= 0 || !this.context || !this.canAnimate()) return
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
    if (!card) { this.detachCard(); return }
    if (!this.root) {
      this.root = doc.createElement('div'); this.root.className = 'prism-seasonal-overlay'
      this.root.setAttribute('data-prism-seasonal-snow', ''); this.root.setAttribute('aria-hidden', 'true')
      this.canvas = doc.createElement('canvas'); this.root.append(this.canvas)
      this.renderer = createOfficialSnowRenderer()
      const win = doc.defaultView
      if (win) this.shed = snowShed.createSnowShed({
        doc,
        win,
        isSuspended: () => this.destroyed || this.config.reducedMotion || isPrismMotionSuspended(doc) || !this.intersecting,
        isLight: () => !this.config.dark,
      })
    }
    if (this.card !== card || this.root.parentElement !== card) {
      this.detachCard()
      this.card = card; card.append(this.root)
      this.previousLength = this.textLength()
      this.previousText = this.editorText()
      this.intersecting = true
      const epoch = this.attachmentEpoch
      const current = () => !this.destroyed && epoch === this.attachmentEpoch && this.card === card && this.root?.isConnected
      const receive = (entry: ResizeObserverEntry) => {
        if (!current() || entry.target !== this.root) return
        const box = readPrismResizeBox(entry)
        if (!box) return
        this.updateWidth(box.width)
        this.syncPlayback()
      }
      if (this.observeSize) this.resize = this.observeSize(this.root, receive)
      else if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(entries => { for (const entry of entries) receive(entry) })
        observer.observe(this.root)
        this.resize = () => observer.disconnect()
      } else this.width = 0
      const watch = this.observeVisibility ?? createPrismDomObserver(doc).observeVisibility
      this.visibility = watch?.(card, ({ visible }) => {
        if (!current()) return
        this.intersecting = visible
        if (visible) {
          this.syncPlayback()
        }
        else { this.stop(); this.shed?.clear() }
      }, { rootMargin: '120px' })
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
    if (width <= 0) { this.width = 0; this.stop(); this.shed?.clear(); return }
    const pixelRatio = Math.min(2, this.doc?.defaultView?.devicePixelRatio || 1)
    if (width !== this.width || pixelRatio !== this.pixelRatio) {
      this.width = width
      this.pixelRatio = pixelRatio
      this.context = resizeOfficialSeasonalCanvas(this.canvas!, width + 32, 124)
      this.renderer!.resize(width + 32, 124, { x: 11, y: 96, w: width + 10 })
      this.shed?.resize(width)
      this.needsPaint = true
    }
  }

  private syncPlayback(): void {
    if (this.config.reducedMotion || isPrismMotionSuspended(this.doc)) {
      this.stop()
      this.shed?.clear()
    }
    if (this.needsPaint && this.context && !isPrismMotionSuspended(this.doc) && this.intersecting) {
      this.renderer!.stepAndDraw(this.context, 0, 0, this.palette())
      this.needsPaint = false
    }
    this.start()
  }

  /** Retire layout deliveries and transient FX while retaining the original ridge and flakes. */
  private detachCard(): void {
    this.attachmentEpoch++
    this.stop()
    this.shed?.clear()
    this.resize?.(); this.resize = undefined
    this.visibility?.(); this.visibility = undefined
    this.root?.remove()
    this.card = undefined
    this.intersecting = false
    this.composing = false
    this.compositionTarget = null
  }

  private releaseCanvas(): void {
    this.observation?.unsubscribe(); this.observation = undefined
    this.detachCard()
    this.shed?.destroy(); this.shed = undefined
    this.root = undefined
    this.canvas = undefined; this.context = null; this.renderer = undefined; this.card = undefined; this.width = this.pixelRatio = 0
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    clearTimeout(this.midnight); this.midnight = undefined
    this.doc?.removeEventListener('visibilitychange', this.onVisibility)
    this.doc?.removeEventListener('input', this.input, true)
    this.doc?.removeEventListener('compositionstart', this.onCompositionStart, true)
    this.doc?.removeEventListener('compositionend', this.onCompositionEnd, true)
    this.doc?.removeEventListener('keydown', this.markInteraction, true)
    this.doc?.removeEventListener('pointerdown', this.markInteraction, true)
    this.doc?.removeEventListener('pointermove', this.onPointerMove, true)
    this.doc?.defaultView?.removeEventListener('resize', this.onWindowResize)
    this.doc?.defaultView?.removeEventListener(MOTION_VISIBILITY_EVENT, this.onVisibility)
    this.releaseCanvas()
  }
}
