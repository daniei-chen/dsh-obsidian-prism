/**
 * Drive the host's model-menu effort radios from a Prism-material slider.
 *
 * The upstream Prism build expected a `[data-model-selector-panel]` with a
 * `[data-model-native-effort]` block and a `dsh:prism:model-state` event. The official
 * 0.2.2-rc.5 host has neither: effort lives in a two-level menu where the second level is
 * four `[role="menuitemradio"]` buttons (Off / Low / High / Max) carrying `aria-checked`.
 *
 * So this is an adapter, not a selector patch. It watches for that second level, renders a
 * Prism track above the radios, and turns pointer or keyboard input into a click on the
 * matching radio. Clicks stay the only way effort is committed, so the host's own selection
 * path (and whatever it persists or sends upstream) is unchanged.
 *
 * The track reuses the effort slider's existing `.ces-*` material so the control looks like
 * Prism rather than a browser range input; it does not reuse that controller, which is bound
 * to the model-state event this host does not emit.
 */
import { knobOffsetOf } from './effort-slider.ts'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import { isTranscriptBodyChurn } from './mutation-scope.ts'

/** Settings the bridge needs; mirrors the fields the effort slider already receives. */
export interface EffortMenuBridgeConfig {
  /** Owner document; the menu is a portal appended to `body`. */
  doc: Document | undefined
  observeDom?: PrismDomSubscribe | undefined
  /** Whether the Prism effort control is enabled at all. */
  enabled: boolean
  /** Localized accessible label for the slider. */
  label: string
  /** Skip transitions when the user asked for reduced motion. */
  reduceMotion: boolean
  /** Material applied to the track. */
  material: 'crystal' | 'starfield'
}

const SECTION_ATTR = 'data-prism-effort-menu'
const RADIO_ROLE = '[role="menuitemradio"]'

/** Keep the injected control visually attached to the menu it belongs to. */
const SECTION_STYLE = 'padding:6px 12px 10px;'

/** Match the existing slider material's usable track inset. */
const KNOB_RADIUS = 14

/**
 * One bridge per plugin lifetime.
 *
 * A menu is recreated per open, so the control is rebuilt whenever the observed menu node
 * changes identity. `syncing` guards the re-entrancy that our own DOM writes would otherwise
 * cause inside the mutation callback.
 */
export class EffortMenuBridge {
  private observer: PrismDomSubscription | null = null
  private section: HTMLElement | null = null
  private menu: HTMLElement | null = null
  private track: HTMLElement | null = null
  private fill: HTMLElement | null = null
  private knob: HTMLElement | null = null
  private radios: HTMLElement[] = []
  private syncing = false
  private dragging = false
  private pointerId: number | undefined
  private destroyed = false
  private scheduled = false
  private frameHandle: number | null = null
  private frameGeneration = 0
  private readonly cancelGesture = (): void => {
    this.cancelDrag()
    this.paint(this.checkedIndex())
  }

  constructor(private readonly config: EffortMenuBridgeConfig) {}

  /** Start observing; safe to call repeatedly. */
  attach(): void {
    if (this.destroyed || !this.config.enabled || this.observer !== null) return
    const doc = this.config.doc
    if (doc === undefined) return
    const body = doc.body
    doc.defaultView?.addEventListener('blur', this.cancelGesture)
    doc.addEventListener('visibilitychange', this.cancelGesture)
    // The observer watches the whole body because the menu appears anywhere under it.
    // Callers therefore must not reconcile per mutation: streaming output mutates the
    // body hundreds of times a second, and a full-document query on each of those
    // would stall the renderer. Collapse a burst into one pass on the next frame.
    const subscribe = this.config.observeDom ?? createPrismDomObserver(doc).subscribe
    this.observer = subscribe([{ target: body, options: { childList: true, subtree: true } }], records => {
      if (records.some(record => !isTranscriptBodyChurn(record) && !this.section?.contains(record.target))) this.scheduleSync()
    })
    this.sync()
  }

  /** Coalesce a burst of mutations into a single reconcile on the next animation frame. */
  private scheduleSync(): void {
    if (this.destroyed || this.scheduled) return
    this.scheduled = true
    const generation = ++this.frameGeneration
    const view = this.config.doc?.defaultView ?? null
    const run = (): void => {
      if (generation !== this.frameGeneration) return
      this.scheduled = false
      this.frameHandle = null
      this.sync()
    }
    if (view !== null) this.frameHandle = view.requestAnimationFrame(run)
    else run()
  }

  /**
   * Apply a new enabled flag without re-creating the observer.
   * @param config Fields to merge into the live configuration.
   */
  configure(config: Partial<EffortMenuBridgeConfig>): void {
    Object.assign(this.config, config)
    if (!this.config.enabled) this.detach()
    else { this.attach(); this.sync() }
  }

  /** Stop observing and remove any injected control. */
  destroy(): void {
    this.destroyed = true
    this.detach()
  }

  private detach(): void {
    this.config.doc?.defaultView?.removeEventListener('blur', this.cancelGesture)
    this.config.doc?.removeEventListener('visibilitychange', this.cancelGesture)
    this.observer?.unsubscribe()
    this.observer = null
    this.cancelScheduled()
    this.teardown()
  }

  /** Drop a pending frame callback so a destroyed bridge cannot reconcile. */
  private cancelScheduled(): void {
    this.frameGeneration++
    if (this.frameHandle !== null) this.config.doc?.defaultView?.cancelAnimationFrame(this.frameHandle)
    this.frameHandle = null
    this.scheduled = false
  }

  /** Reconcile the injected control against the currently open menu. */
  private sync(): void {
    if (this.destroyed || !this.config.enabled || this.syncing) return
    this.syncing = true
    try {
      // Fast path: while the menu this control lives in is still mounted and still has its
      // radios, rescan only inside it. A full-document search is reserved for the case
      // where the menu has to be located, which is when it opens or closes.
      const current = this.menu
      if (current !== null && this.isEffortMenu(current)) {
        const currentRadios = this.menuRadios(current)
        if (currentRadios.length >= 2) {
          if (!this.section?.isConnected) this.mount(current, currentRadios)
          else this.refresh(currentRadios)
          return
        }
      }
      const menu = this.findEffortMenu()
      if (menu === null) {
        this.teardown()
        return
      }
      const radios = this.menuRadios(menu)
      if (radios.length < 2) {
        this.teardown()
        return
      }
      if (this.menu !== menu || !this.section?.isConnected) this.mount(menu, radios)
      else this.refresh(radios)
    } finally {
      this.syncing = false
    }
  }

  /**
   * Find the menu level that owns the effort radios.
   * @returns The radio container, or null when the menu is still on its first level.
   */
  private findEffortMenu(): HTMLElement | null {
    const root = this.config.doc
    /* v8 ignore next -- SSR guard */
    if (root === undefined) return null
    for (const menu of root.querySelectorAll<HTMLElement>('[role="menu"]')) {
      if (this.isEffortMenu(menu) && this.menuRadios(menu).length >= 2) return menu
    }
    return null
  }

  private isEffortMenu(menu: HTMLElement): boolean {
    for (let element: HTMLElement | null = menu; element !== null; element = element.parentElement) {
      if (element.style.display === 'none' || element.style.visibility === 'hidden') return false
    }
    // Catalog/model/provider menus retain their native owners, including reused nodes.
    return menu.isConnected && menu.getAttribute('role') === 'menu'
      && menu.closest('[data-model-selector-panel], [data-prism-native-model], [hidden], [inert], [aria-hidden="true"], [data-state="closed"]') === null
      && menu.querySelector('[data-model-selector-panel], [data-prism-native-model]') === null
      && menu.style.display !== 'none' && menu.style.visibility !== 'hidden'
      && /推理等级|推理强度|思考强度|Reasoning|Effort/i.test(menu.getAttribute('aria-label') ?? '')
  }

  private menuRadios(menu: HTMLElement): HTMLElement[] {
    return [...menu.querySelectorAll<HTMLElement>(RADIO_ROLE)].filter(radio => radio.closest('[role="menu"]') === menu)
  }

  private observeMenu(menu: HTMLElement | null): void {
    const body = this.config.doc?.body
    if (!body) return
    this.observer?.update([
      { target: body, options: { childList: true, subtree: true } },
      ...menu === null ? [] : [{ target: menu, options: { childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: ['role', 'aria-label', 'aria-checked', 'disabled', 'aria-disabled', 'data-disabled', 'hidden', 'inert', 'aria-hidden', 'data-state'] } }],
    ])
  }

  private enabledRadio(radio: HTMLElement): boolean {
    return radio.isConnected && radio.closest('[disabled], [aria-disabled="true"], [hidden], [inert], [aria-hidden="true"], [data-state="closed"]') === null
      && ![radio, this.menu].some(node => node?.hasAttribute('data-disabled') && node.getAttribute('data-disabled') !== 'false')
  }

  private active(): boolean {
    return !this.destroyed && this.config.enabled && this.config.doc?.hidden !== true
      && this.menu !== null && this.isEffortMenu(this.menu) && this.section?.isConnected === true
  }

  /** Build the control once per menu instance. */
  private mount(menu: HTMLElement, radios: HTMLElement[]): void {
    this.teardown()
    this.menu = menu
    this.radios = radios
    const doc = this.config.doc
    /* v8 ignore next -- SSR guard */
    if (doc === undefined) return
    const count = radios.length

    const section = doc.createElement('div')
    section.setAttribute(SECTION_ATTR, '')
    section.setAttribute('data-ag-prism-root', '')
    section.setAttribute('data-ag-i18n-skip', '1')
    section.setAttribute('translate', 'no')
    section.style.cssText = SECTION_STYLE
    // Keep pointer gestures inside the control from reaching the host's outside-click closer.
    for (const name of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      section.addEventListener(name, event => { event.stopPropagation() })
    }

    const row = doc.createElement('div')
    row.className = 'ces-ag-effort-row'
    row.setAttribute('data-effort-material', this.config.material)
    row.toggleAttribute('data-ces-static', this.config.reduceMotion)

    const track = doc.createElement('div')
    track.className = 'ces-track ag-cs-orch-track'
    track.setAttribute('role', 'slider')
    track.setAttribute('tabindex', '0')
    track.setAttribute('aria-label', this.config.label)
    track.setAttribute('aria-valuemin', '0')
    track.setAttribute('aria-valuemax', String(count - 1))
    track.setAttribute('data-prism-effort-track', '')
    track.toggleAttribute('data-ces-static', this.config.reduceMotion)

    const fill = doc.createElement('div')
    fill.className = 'ces-fill'
    fill.setAttribute('aria-hidden', 'true')
    const knob = doc.createElement('div')
    knob.className = 'ces-knob'
    track.append(fill, knob)
    row.appendChild(track)
    section.appendChild(row)

    track.addEventListener('pointerdown', (event) => { this.onPointerDown(event) })
    track.addEventListener('pointermove', (event) => { this.onPointerMove(event) })
    track.addEventListener('pointerup', (event) => { this.onPointerUp(event) })
    for (const name of ['pointercancel', 'lostpointercapture'] as const) {
      track.addEventListener(name, event => {
        if (!this.dragging || event.pointerId !== this.pointerId) return
        this.cancelDrag()
        this.paint(this.checkedIndex())
      })
    }
    track.addEventListener('keydown', (event) => { this.onKeyDown(event) })

    menu.insertBefore(section, menu.firstChild)
    this.section = section
    this.track = track
    this.fill = fill
    this.knob = knob
    this.observeMenu(menu)
    this.refresh(radios)
  }

  /** Track the host's own choice (keyboard, or a click on a radio). */
  private refresh(radios: HTMLElement[]): void {
    if (radios.length !== this.radios.length || radios.some((radio, index) => radio !== this.radios[index])) this.cancelDrag()
    this.radios = radios
    const row = this.section?.querySelector('.ces-ag-effort-row')
    row?.setAttribute('data-effort-material', this.config.material)
    row?.toggleAttribute('data-ces-static', this.config.reduceMotion)
    this.track?.setAttribute('aria-label', this.config.label)
    this.track?.toggleAttribute('data-ces-static', this.config.reduceMotion)
    const disabled = radios.filter(radio => this.enabledRadio(radio)).length < 2
    this.track?.setAttribute('aria-disabled', String(disabled))
    if (disabled) this.cancelDrag()
    if (this.track !== null && !this.dragging) this.track.setAttribute('aria-valuemax', String(radios.length - 1))
    if (!this.dragging) this.paint(this.checkedIndex())
  }

  /** @returns The index of the radio the host currently reports as checked, or -1. */
  private checkedIndex(): number {
    return this.radios.findIndex(radio => radio.getAttribute('aria-checked') === 'true')
  }

  /** Position the fill and knob for one index and publish it to assistive tech. */
  private paint(index: number): void {
    const track = this.track
    if (track === null) return
    const count = this.radios.length
    const safe = index < 0 ? 0 : Math.min(count - 1, index)
    const pct = count < 2 ? 0.5 : safe / (count - 1)
    const radio = this.radios[safe]
    const label = (radio?.getAttribute('aria-label') ?? radio?.textContent ?? '').trim()
    const offset = knobOffsetOf(pct)
    track.style.setProperty('--ces-fill', offset)
    track.setAttribute('aria-valuenow', String(safe))
    track.setAttribute('aria-valuetext', label)
    track.setAttribute('data-ces-active', label)
    this.fill?.style.setProperty('width', offset)
    if (this.knob !== null) this.knob.style.left = offset
  }

  /** @returns The index nearest to a client x position, or -1 when the track is unmeasurable. */
  private indexAt(clientX: number): number {
    const track = this.track
    if (track === null) return -1
    const rect = track.getBoundingClientRect()
    if (rect.width <= 0 || !Number.isFinite(clientX)) return -1
    const pct = Math.min(1, Math.max(0, (clientX - rect.left - KNOB_RADIUS) / Math.max(1, rect.width - KNOB_RADIUS * 2)))
    const count = this.radios.length
    if (count < 2) return 0
    return Math.round(pct * (count - 1))
  }

  private onPointerDown(event: PointerEvent): void {
    if (event.defaultPrevented || event.button !== 0 || this.dragging || !this.active() || this.track?.getAttribute('aria-disabled') === 'true') return
    if (this.indexAt(event.clientX) < 0) return
    event.preventDefault()
    this.track?.focus({ preventScroll: true })
    this.dragging = true
    this.pointerId = event.pointerId
    try { if (event.pointerId !== undefined) this.track?.setPointerCapture?.(event.pointerId) } catch { /* Capture is optional. */ }
    this.moveTo(this.indexAt(event.clientX))
  }

  private onPointerMove(event: PointerEvent): void {
    if (!this.dragging || event.pointerId !== this.pointerId || !this.active()) return
    this.moveTo(this.indexAt(event.clientX))
  }

  private onPointerUp(event: PointerEvent): void {
    if (!this.dragging || event.pointerId !== this.pointerId) return
    const index = this.indexAt(event.clientX)
    this.cancelDrag()
    this.commit(index)
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing || !this.active() || this.track?.getAttribute('aria-disabled') === 'true') return
    const count = this.radios.length
    if (count < 2) return
    const current = this.checkedIndex()
    const base = current < 0 ? 0 : current
    let next: number
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      next = base
      for (let index = base + 1; index < count; index++) if (this.enabledRadio(this.radios[index]!)) { next = index; break }
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      next = base
      for (let index = base - 1; index >= 0; index--) if (this.enabledRadio(this.radios[index]!)) { next = index; break }
    }
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = count - 1
    else return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Home' || event.key === 'End') {
      const indices = this.radios.map((_, index) => index).filter(index => this.enabledRadio(this.radios[index]!))
      next = event.key === 'Home' ? indices[0] ?? base : indices.at(-1) ?? base
    }
    this.commit(next)
  }

  /** Show the position without committing, so a drag reads smoothly. */
  private moveTo(index: number): void {
    if (index >= 0 && this.radios[index] !== undefined && this.enabledRadio(this.radios[index]!)) this.paint(index)
  }

  /** Commit one index by clicking the radio the host itself would click. */
  private commit(index: number): void {
    if (index < 0 || !this.active()) return
    const radio = this.radios[index]
    const live = this.menuRadios(this.menu!)
    if (live.length !== this.radios.length || live.some((item, position) => item !== this.radios[position])) {
      this.refresh(live)
      return
    }
    if (radio === undefined || !this.enabledRadio(radio)) { this.paint(this.checkedIndex()); return }
    if (radio.getAttribute('aria-checked') === 'true') {
      this.paint(index)
      return
    }
    radio.click()
    if (this.active()) this.refresh(this.menuRadios(this.menu!))
  }

  private cancelDrag(): void {
    this.dragging = false
    const pointer = this.pointerId
    this.pointerId = undefined
    try {
      if (pointer !== undefined && this.track?.hasPointerCapture?.(pointer)) this.track.releasePointerCapture?.(pointer)
    } catch { /* A native menu may already have retired the captured track. */ }
  }

  /** Remove the injected control and forget the menu it belonged to. */
  private teardown(): void {
    this.cancelDrag()
    this.section?.remove()
    this.section = null
    this.track = null
    this.fill = null
    this.knob = null
    this.menu = null
    this.radios = []
    this.dragging = false
    this.observeMenu(null)
  }
}
