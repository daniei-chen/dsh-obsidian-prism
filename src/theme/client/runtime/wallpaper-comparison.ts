// SPDX-License-Identifier: GPL-3.0-only
// Adapted from Obsidian Prism beta.10 runtime-dom.js (6a8919dd41ee5db907692d79cbf7094f18787456).
// Reuses the upstream still-image mirror and split curtain without clipping the native shell.

export const WALLPAPER_COMPARE_STATE = 'dsh:prism:wallpaper-compare-state'
export const WALLPAPER_COMPARE_TOGGLE = 'dsh:prism:wallpaper-compare-toggle'
export const WALLPAPER_COMPARE_CLOSE = 'dsh:prism:wallpaper-compare-close'

export class WallpaperComparison {
  private root: HTMLElement | undefined
  private source: HTMLImageElement | undefined
  private mirror: HTMLImageElement | undefined
  private curtain: HTMLElement | undefined
  private knob: HTMLElement | undefined
  private opener: HTMLElement | null = null
  private layoutObserver: ResizeObserver | undefined
  private pointer: number | undefined
  private percent = 50

  constructor(private readonly doc: Document, private readonly win: Window) {}

  sync(root: HTMLElement | undefined, source: HTMLImageElement | undefined): void {
    if (root === this.root && source === this.source) {
      if (this.mirror && source) this.mirror.style.objectPosition = source.style.objectPosition
      return
    }
    this.close()
    this.root?.removeAttribute('data-prism-wallpaper-compare-ready')
    this.root = root
    this.source = source
    root?.toggleAttribute('data-prism-wallpaper-compare-ready', Boolean(source))
    this.notify()
  }

  toggle(label: string): void {
    if (this.curtain) { this.close(); return }
    if (!this.root || !this.source) return
    this.opener = this.doc.activeElement instanceof HTMLElement ? this.doc.activeElement : null
    const mirror = this.doc.createElement('img')
    mirror.alt = ''
    mirror.className = 'ag-prism-wp-raw-mirror'
    mirror.setAttribute('aria-hidden', 'true')
    mirror.src = this.source.currentSrc || this.source.src
    mirror.style.objectPosition = this.source.style.objectPosition
    this.root.append(mirror)
    this.mirror = mirror

    const curtain = this.doc.createElement('div')
    curtain.id = 'ag-prism-wp-split-curtain'
    curtain.setAttribute('data-prism-ignore', '1')
    curtain.setAttribute('translate', 'no')
    const blade = this.doc.createElement('div')
    blade.className = 'ag-prism-wp-blade'
    const knob = this.doc.createElement('div')
    knob.className = 'ag-prism-wp-blade-knob'
    knob.textContent = '◀▶'
    knob.tabIndex = 0
    knob.setAttribute('role', 'slider')
    knob.setAttribute('aria-label', label)
    knob.setAttribute('aria-valuemin', '10')
    knob.setAttribute('aria-valuemax', '90')
    knob.setAttribute('data-testid', 'prism-wp-split-knob')
    knob.addEventListener('pointerdown', this.pointerDown)
    knob.addEventListener('pointermove', this.pointerMove)
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) knob.addEventListener(event, this.pointerEnd)
    knob.addEventListener('keydown', this.keyDown)
    curtain.append(blade, knob)
    this.doc.body.append(curtain)
    this.curtain = curtain
    this.knob = knob
    this.doc.documentElement.setAttribute('data-ag-prism-wp-split', '1')
    const Resize = this.doc.defaultView?.ResizeObserver
    if (Resize) {
      this.layoutObserver = new Resize(this.layout)
      this.layoutObserver.observe(this.root)
      const surface = this.root.closest('[data-prism-conversation-surface]')
      if (surface) this.layoutObserver.observe(surface)
    }
    this.win.addEventListener('resize', this.layout)
    this.doc.addEventListener('visibilitychange', this.onVisibility)
    this.layout()
    knob.focus({ preventScroll: true })
    this.notify()
  }

  private readonly layout = (): void => {
    if (!this.root || !this.curtain || !this.knob) return
    const backdrop = this.root.getBoundingClientRect()
    const surface = this.root.closest('[data-prism-conversation-surface]')?.getBoundingClientRect()
    const left = Math.max(backdrop.left, surface?.left ?? backdrop.left)
    const right = Math.min(backdrop.right, surface?.right ?? backdrop.right)
    const width = right - left
    if (width <= 0 || backdrop.width <= 0) return
    this.curtain.style.left = `${left}px`
    this.curtain.style.width = `${width}px`
    this.curtain.style.setProperty('--ag-prism-wp-split-x', `${this.percent}%`)
    const cut = (left + width * this.percent / 100 - backdrop.left) / backdrop.width
    const start = (left - backdrop.left) / backdrop.width
    this.root.style.setProperty('--prism-wp-comparison-x', `${(cut * 100).toFixed(4)}%`)
    this.root.style.setProperty('--prism-wp-comparison-start', `${(start * 100).toFixed(4)}%`)
    this.knob.setAttribute('aria-valuenow', String(Math.round(this.percent)))
  }

  private setPercent(value: number): void {
    if (!Number.isFinite(value)) return
    this.percent = Math.min(90, Math.max(10, value))
    this.layout()
  }

  private readonly pointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || this.pointer !== undefined) return
    this.pointer = event.pointerId
    this.knob?.setPointerCapture?.(event.pointerId)
  }

  private readonly pointerMove = (event: PointerEvent): void => {
    if (this.pointer !== event.pointerId || !this.curtain) return
    const rect = this.curtain.getBoundingClientRect()
    this.setPercent((event.clientX - rect.left) / rect.width * 100)
  }

  private readonly pointerEnd = (event: PointerEvent): void => {
    if (this.pointer === event.pointerId) this.pointer = undefined
  }

  private readonly onVisibility = (): void => { if (this.doc.hidden) this.close() }

  private readonly keyDown = (event: KeyboardEvent): void => {
    switch (event.key) {
      case 'ArrowLeft': case 'ArrowDown': this.setPercent(Math.round(this.percent) - 1); break
      case 'ArrowRight': case 'ArrowUp': this.setPercent(Math.round(this.percent) + 1); break
      case 'Home': this.setPercent(10); break
      case 'End': this.setPercent(90); break
      case 'Escape': this.close(true); break
      default: return
    }
    event.preventDefault()
    event.stopPropagation()
  }

  close(restoreFocus = false): void {
    if (!this.curtain) return
    const focused = this.doc.activeElement === this.knob
    this.pointer = undefined
    this.layoutObserver?.disconnect()
    this.layoutObserver = undefined
    this.win.removeEventListener('resize', this.layout)
    this.doc.removeEventListener('visibilitychange', this.onVisibility)
    this.curtain.remove()
    this.curtain = this.knob = undefined
    this.mirror?.remove()
    this.mirror = undefined
    this.doc.documentElement.removeAttribute('data-ag-prism-wp-split')
    this.root?.style.removeProperty('--prism-wp-comparison-x')
    this.root?.style.removeProperty('--prism-wp-comparison-start')
    if (restoreFocus && focused && this.opener?.isConnected) this.opener.focus({ preventScroll: true })
    this.opener = null
    this.notify()
  }

  private notify(): void { this.win.dispatchEvent(new CustomEvent(WALLPAPER_COMPARE_STATE)) }
}
