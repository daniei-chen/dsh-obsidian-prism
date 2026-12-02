/**
 * Drive the host's model-menu effort radios from a Prism slider.
 *
 * The upstream Prism build expected a `[data-model-selector-panel]` with a
 * `[data-model-native-effort]` block and a `dsh:prism:model-state` event. The official
 * 0.2.2-rc.5 host has neither: effort lives in a two-level menu where the second level is
 * four `[role="menuitemradio"]` buttons (Off / Low / High / Max) carrying `aria-checked`.
 *
 * So this is an adapter, not a selector patch. It watches for that second level, renders a
 * slider above the radios, and turns slider input into a click on the matching radio. Clicks
 * stay the only way effort is committed, so the host's own selection path (and whatever it
 * persists or sends upstream) is unchanged.
 */

/** Settings the bridge needs; mirrors the fields the effort slider already receives. */
export interface EffortMenuBridgeConfig {
  /** Owner document; the menu is a portal appended to `body`. */
  doc: Document
  /** Whether the Prism effort control is enabled at all. */
  enabled: boolean
  /** Localized accessible label for the slider. */
  label: string
  /** Skip transitions when the user asked for reduced motion. */
  reduceMotion: boolean
}

const SECTION_ATTR = 'data-prism-effort-menu'
const RADIO_ROLE = '[role="menuitemradio"]'

/** Keep the injected slider visually attached to the menu it belongs to. */
const SECTION_STYLE = 'padding:4px 12px 8px;'

/**
 * One bridge per plugin lifetime.
 *
 * A menu is recreated per open, so the section is rebuilt whenever the observed menu node
 * changes identity. `syncing` guards the re-entrancy that our own DOM writes would otherwise
 * cause inside the mutation callback.
 */
export class EffortMenuBridge {
  private observer: MutationObserver | null = null
  private section: HTMLElement | null = null
  private menu: HTMLElement | null = null
  private radios: HTMLElement[] = []
  private slider: HTMLInputElement | null = null
  private syncing = false
  private destroyed = false

  constructor(private readonly config: EffortMenuBridgeConfig) {}

  /** Start observing; safe to call repeatedly. */
  attach(): void {
    if (this.destroyed || !this.config.enabled || this.observer !== null) return
    const body = this.config.doc.body
    if (body === null) return
    this.observer = new MutationObserver(() => { this.sync() })
    this.observer.observe(body, { childList: true, subtree: true })
    this.sync()
  }

  /** Apply a new enabled flag without re-creating the observer. */
  configure(config: Partial<EffortMenuBridgeConfig>): void {
    Object.assign(this.config, config)
    if (!this.config.enabled) this.teardown()
    else this.attach()
  }

  /** Stop observing and remove any injected slider. */
  destroy(): void {
    this.destroyed = true
    this.observer?.disconnect()
    this.observer = null
    this.teardown()
  }

  /** Reconcile the injected slider against the currently open menu. */
  private sync(): void {
    if (this.destroyed || this.syncing) return
    this.syncing = true
    try {
      const menu = this.findEffortMenu()
      if (menu === null) {
        this.teardown()
        return
      }
      const radios = [...menu.querySelectorAll<HTMLElement>(RADIO_ROLE)]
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
    for (const menu of this.config.doc.querySelectorAll<HTMLElement>('[role="menu"]')) {
      const radios = menu.querySelectorAll(RADIO_ROLE)
      if (radios.length > 0) return menu
    }
    return null
  }

  /** Build the section once per menu instance. */
  private mount(menu: HTMLElement, radios: HTMLElement[]): void {
    this.teardown()
    this.menu = menu
    this.radios = radios

    const section = this.config.doc.createElement('div')
    section.setAttribute(SECTION_ATTR, '')
    section.style.cssText = SECTION_STYLE

    const slider = this.config.doc.createElement('input')
    slider.type = 'range'
    slider.min = '0'
    slider.max = String(radios.length - 1)
    slider.step = '1'
    slider.className = 'ces-effort-menu-range'
    slider.setAttribute('aria-label', this.config.label)
    slider.style.cssText = `width:100%;accent-color:currentColor;${this.config.reduceMotion ? '' : 'transition:none;'}`
    slider.addEventListener('input', () => { this.refreshValue() })
    slider.addEventListener('change', () => { this.commit() })
    // Keep pointer gestures inside the menu from reaching the host's outside-click closer.
    section.addEventListener('pointerdown', (event) => { event.stopPropagation() })

    section.appendChild(slider)
    menu.insertBefore(section, menu.firstChild)
    this.section = section
    this.slider = slider
    this.refreshValue()
  }

  /** Track the host's own choice (keyboard, or a click on a radio). */
  private refresh(radios: HTMLElement[]): void {
    this.radios = radios
    if (this.slider !== null) this.slider.max = String(radios.length - 1)
    this.refreshValue()
  }

  /** Mirror the checked radio into the slider position and its spoken value. */
  private refreshValue(): void {
    const slider = this.slider
    if (slider === null) return
    const index = this.checkedIndex()
    const label = index === -1 ? '' : (this.radios[index]?.textContent ?? '').trim()
    if (document.activeElement !== slider) slider.value = String(Math.max(0, index))
    if (label !== '') slider.setAttribute('aria-valuetext', label)
  }

  /** @returns The index of the radio the host currently reports as checked, or -1. */
  private checkedIndex(): number {
    return this.radios.findIndex((radio) => radio.getAttribute('aria-checked') === 'true')
  }

  /** Commit the slider position by clicking the radio the host itself would click. */
  private commit(): void {
    const slider = this.slider
    if (slider === null) return
    const index = Number(slider.value)
    if (!Number.isFinite(index)) return
    const radio = this.radios[index]
    if (radio === undefined || radio.getAttribute('aria-checked') === 'true') return
    radio.click()
  }

  /** Remove the injected section and forget the menu it belonged to. */
  private teardown(): void {
    this.section?.remove()
    this.section = null
    this.slider = null
    this.menu = null
    this.radios = []
  }
}
