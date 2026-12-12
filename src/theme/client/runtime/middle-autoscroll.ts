// SPDX-License-Identifier: GPL-3.0-only
// Adapted from RMvdesi/obsidian-prism beta.10 (6a8919dd), src/runtime/middle-autoscroll.js.
// Harness retains reading/follow intent through its own pointer and scroll listeners.

const DEADZONE_PX = 8
const HOLD_DRAG_PX = 10
const HOLD_MAX_CLICK_MS = 260
const INTERACTIVE = [
  'a[href]', 'area[href]', 'button', 'input', 'textarea', 'select', 'option', 'label', 'summary',
  '[contenteditable]:not([contenteditable="false"])', '[role="textbox"]', '[role="button"]',
  '[role="tab"]', '[role="link"]', '[role="menuitem"]', '[role="option"]', '[role="switch"]',
  '[role="slider"]', '[role="spinbutton"]', '[role="checkbox"]', '[role="radio"]',
  '[role="combobox"]', '[role="listbox"]', '[role="dialog"]', '[role="menu"]',
  '[data-composer-seat]', '[data-composer-card]', '[data-composer-input]', '[data-input-scroll]',
  '.monaco-editor', '.cm-editor', '.ace_editor', '.xterm', 'iframe', 'object', 'embed', 'audio', 'video',
].join(',')
const HIDDEN = '[hidden], [inert], [aria-hidden="true"]'

type Mode = 'pending' | 'hold' | 'cruise'
interface Session {
  port: HTMLElement
  content: HTMLElement
  flow: HTMLElement
  sessionId: string
  href: string
  mode: Mode
  anchorX: number
  anchorY: number
  x: number
  y: number
  downAt: number
}

interface MiddleAutoscrollOptions {
  doc: Document
  win: Window
  now?: () => number
  /** Cancel Prism's return-to-tail glide before manual movement begins. */
  onStart?: () => void
}

/** Beta.10's deadzone and capped, nonlinear vertical speed, in pixels per second. */
export function computeMiddleAutoscrollVelocity(dy: number): number {
  const distance = Math.abs(dy) - DEADZONE_PX
  if (!Number.isFinite(distance) || distance <= 0) return 0
  return Math.sign(dy) * Math.min(3200, distance * 4.2 + distance ** 1.55 * 0.42)
}

function elementTarget(target: EventTarget | null): Element | null {
  const node = target as Node | null
  return node?.nodeType === 1 ? node as Element : node?.parentElement ?? null
}

/** Explicit middle-button gestures confined to a live native Harness message scrollport. */
export class MiddleAutoscrollController {
  private session: Session | null = null
  private ownedAuxPort: HTMLElement | null = null
  private raf = 0
  private lastFrame: number | null = null
  private remainder = 0
  private observer: MutationObserver | null = null
  private reticle: HTMLElement | null = null
  private upArrow: HTMLElement | null = null
  private downArrow: HTMLElement | null = null
  private direction = 0
  private destroyed = false
  private readonly doc: Document
  private readonly win: Window
  private readonly now: () => number

  constructor(private readonly options: MiddleAutoscrollOptions) {
    this.doc = options.doc
    this.win = options.win
    this.now = options.now ?? (() => this.win.performance.now())
    // The idle path rejects other buttons before inspecting any DOM. No idle scans or frames.
    this.doc.addEventListener('mousedown', this.onMouseDown, true)
    this.doc.addEventListener('auxclick', this.onAuxClick, true)
  }

  isActive(): boolean { return this.session !== null }
  getState(): { active: boolean; mode: Mode | null } {
    return { active: this.isActive(), mode: this.session?.mode ?? null }
  }

  /** Validate retained native identities without searching the document. */
  refresh = (): void => {
    const state = this.session
    if (state === null) return
    const phase = state.content.closest('[data-phase]')?.getAttribute('data-phase')
    if (this.doc.hidden || !state.port.isConnected || !state.flow.isConnected
      || state.port.closest('[data-conversation-content]') !== state.content
      || state.flow.closest('[data-conversation-scroll]') !== state.port
      || state.content.getAttribute('data-conversation-session') !== state.sessionId
      || state.content.getAttribute('data-content-phase') !== 'active'
      || (phase !== undefined && phase !== 'active') || state.port.closest(HIDDEN) !== null
      || this.win.location.href !== state.href || state.port.clientHeight <= 0
      || state.port.scrollHeight <= state.port.clientHeight + 4) this.stop()
  }

  /** Release manual movement; native follow state and return-to-tail controls remain host-owned. */
  stop = (): void => {
    if (this.session === null) return
    this.session.port.removeAttribute('data-prism-middle-scroll')
    this.session = null
    this.cancelFrame()
    this.observer?.disconnect()
    this.observer = null
    this.toggleActiveListeners(false)
    this.reticle?.remove()
    this.reticle = this.upArrow = this.downArrow = null
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.stop()
    this.ownedAuxPort = null
    this.doc.removeEventListener('mousedown', this.onMouseDown, true)
    this.doc.removeEventListener('auxclick', this.onAuxClick, true)
  }

  private resolveSession(target: Element, event: MouseEvent): Session | null {
    if (this.doc.hidden || target.closest(INTERACTIVE) !== null) return null
    const port = target.closest<HTMLElement>('[data-conversation-scroll]')
    const content = port?.closest<HTMLElement>('[data-conversation-content]')
    const sessionId = content?.getAttribute('data-conversation-session')
    if (!port || !content || !sessionId || content.getAttribute('data-content-phase') !== 'active'
      || port.closest(HIDDEN) !== null || port.clientHeight <= 0
      || port.scrollHeight <= port.clientHeight + 4) return null
    const phase = content.closest('[data-phase]')?.getAttribute('data-phase')
    if (phase !== undefined && phase !== 'active') return null
    const flow = port.querySelector<HTMLElement>('[data-chat-flow]')
    if (!flow || flow.closest('[data-conversation-scroll]') !== port) return null

    // Yield to nested readers, horizontal code/table scrollers and the native scrollbar gutter.
    for (let node: Element | null = target; node !== null; node = node.parentElement) {
      const style = this.win.getComputedStyle(node)
      const x = style.overflowX || style.overflow
      const y = style.overflowY || style.overflow
      if ((node.scrollWidth > node.clientWidth + 4 && /^(auto|scroll|overlay)$/.test(x))
        || (node !== port && node.scrollHeight > node.clientHeight + 4 && /^(auto|scroll|overlay)$/.test(y))) return null
      if (node === port) {
        if (!/^(auto|scroll|overlay)$/.test(y) || style.display === 'none' || style.visibility === 'hidden') return null
        const rect = port.getBoundingClientRect()
        if (rect.width > 0 && (event.clientX < rect.left + port.clientLeft
          || event.clientX >= rect.left + port.clientLeft + port.clientWidth
          || event.clientY < rect.top + port.clientTop
          || event.clientY >= rect.top + port.clientTop + port.clientHeight)) return null
        break
      }
    }
    return { port, content, flow, sessionId, href: this.win.location.href, mode: 'pending',
      anchorX: event.clientX, anchorY: event.clientY, x: event.clientX, y: event.clientY, downAt: this.now() }
  }

  private readonly onMouseDown = (event: MouseEvent): void => {
    // A new press retires the preceding gesture's auxclick token, including presses on links.
    this.ownedAuxPort = null
    const previous = this.session
    if (previous !== null) this.stop()
    if (this.destroyed || event.button !== 1 || event.defaultPrevented
      || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || (event.buttons & 3) !== 0) return
    const target = elementTarget(event.target)
    if (target === null) return
    if (previous !== null) {
      if (previous.port.contains(target) && target.closest(INTERACTIVE) === null) {
        event.preventDefault()
        this.ownedAuxPort = previous.port
      }
      return
    }
    const state = this.resolveSession(target, event)
    if (state === null) return
    event.preventDefault()
    // Preserve propagation: the native viewport sees the original pointerdown and scroll events.
    this.options.onStart?.()
    this.session = state
    state.port.setAttribute('data-prism-middle-scroll', '1')
    this.ownedAuxPort = state.port
    this.mountReticle(state)
    this.toggleActiveListeners(true)
    this.observeSession(state)
  }

  private readonly onAuxClick = (event: MouseEvent): void => {
    if (event.button !== 1) return
    const port = this.ownedAuxPort
    this.ownedAuxPort = null
    const target = elementTarget(event.target)
    if (port !== null && target !== null && port.contains(target)) event.preventDefault()
  }

  private readonly onMove = (event: MouseEvent): void => {
    this.refresh()
    const state = this.session
    if (state === null || ('pointerType' in event && event.pointerType !== 'mouse' && event.pointerType !== '')) return
    if (state.mode !== 'cruise' && (event.buttons & 4) === 0) {
      if (state.mode === 'hold' || this.now() - state.downAt > HOLD_MAX_CLICK_MS) { this.stop(); return }
      state.mode = 'cruise'
    }
    state.x = event.clientX
    state.y = event.clientY
    if (state.mode === 'pending' && Math.hypot(state.x - state.anchorX, state.y - state.anchorY) >= HOLD_DRAG_PX) state.mode = 'hold'
    const velocity = computeMiddleAutoscrollVelocity(state.y - state.anchorY)
    this.updateDirection(Math.sign(velocity))
    if (velocity === 0) this.cancelFrame()
    else this.scheduleFrame()
  }

  private readonly onMouseUp = (event: MouseEvent): void => {
    this.refresh()
    const state = this.session
    if (state === null || event.button !== 1 || state.mode === 'cruise') return
    if (state.mode === 'hold' || this.now() - state.downAt > HOLD_MAX_CLICK_MS
      || Math.hypot(event.clientX - state.anchorX, event.clientY - state.anchorY) >= HOLD_DRAG_PX) this.stop()
    else state.mode = 'cruise'
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    // A primary/right/touch press cancels cruise without consuming the ensuing native click/input.
    // Middle presses are handled once by mousedown, avoiding pointerdown/mousedown double toggles.
    if (event.button !== 1 || event.pointerType !== 'mouse') this.stop()
  }
  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') { event.preventDefault(); this.stop() }
    else if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Tab'].includes(event.key)) this.stop()
  }
  private readonly onVisibility = (): void => { if (this.doc.hidden) this.stop() }

  private toggleActiveListeners(on: boolean): void {
    const listen = <K extends keyof WindowEventMap>(type: K, handler: (event: WindowEventMap[K]) => void,
      options?: boolean | AddEventListenerOptions): void => {
      if (on) this.win.addEventListener(type, handler, options)
      else this.win.removeEventListener(type, handler, options)
    }
    listen('pointermove', this.onMove, true)
    listen('mousemove', this.onMove, true)
    listen('pointerup', this.onMouseUp, true)
    listen('mouseup', this.onMouseUp, true)
    listen('pointerdown', this.onPointerDown, true)
    listen('pointercancel', this.stop, true)
    listen('wheel', this.stop, { capture: true, passive: true })
    listen('touchstart', this.stop, { capture: true, passive: true })
    listen('contextmenu', this.stop, true)
    listen('keydown', this.onKeyDown, true)
    listen('blur', this.stop)
    listen('popstate', this.stop)
    listen('hashchange', this.stop)
    if (on) this.doc.addEventListener('visibilitychange', this.onVisibility)
    else this.doc.removeEventListener('visibilitychange', this.onVisibility)
  }

  private observeSession(state: Session): void {
    this.observer = new MutationObserver(this.refresh)
    // Only active identity/ancestry edges; no document subtree or streamed text observation.
    for (let node: HTMLElement | null = state.flow; node !== null; node = node.parentElement) {
      this.observer.observe(node, { childList: true, attributes: true,
        attributeFilter: ['data-conversation-session', 'data-content-phase', 'data-phase', 'hidden', 'inert', 'aria-hidden'] })
    }
  }

  private cancelFrame(): void {
    if (this.raf !== 0) this.win.cancelAnimationFrame(this.raf)
    this.raf = 0
    this.lastFrame = null
    this.remainder = 0
  }
  private scheduleFrame(): void {
    if (this.raf === 0) this.raf = this.win.requestAnimationFrame(this.step)
  }
  private readonly step = (time: number): void => {
    this.raf = 0
    this.refresh()
    const state = this.session
    if (state === null) return
    const velocity = computeMiddleAutoscrollVelocity(state.y - state.anchorY)
    if (velocity === 0) { this.lastFrame = null; return }
    const dt = this.lastFrame === null ? 0.016 : Math.max(0.004, Math.min(0.05, (time - this.lastFrame) / 1000))
    this.lastFrame = time
    const before = state.port.scrollTop
    const floor = Math.max(0, state.port.scrollHeight - state.port.clientHeight)
    const next = Math.max(0, Math.min(floor, before + velocity * dt + this.remainder))
    state.port.scrollTop = next
    const after = state.port.scrollTop
    // Stop at either edge and on a rejected write (e.g. a native/safety owner), with no busy loop.
    if (next === 0 || next === floor || (Math.abs(next - before) >= 1 && Math.abs(after - before) < 0.01)) this.stop()
    else {
      // Chromium can quantize scrollTop to device pixels; retain low-speed subpixel progress.
      this.remainder = next - after
      this.scheduleFrame()
    }
  }

  private mountReticle(state: Session): void {
    const root = this.doc.documentElement
    const theme = root.getAttribute('data-ag-cs-theme')
    const dark = theme === 'dark' || theme !== 'light' && !root.classList.contains('light')
    const ring = this.doc.createElement('div')
    ring.className = 'ag-cs-mid-scroll-reticle'
    ring.setAttribute('aria-hidden', 'true')
    ring.setAttribute('data-ag-owned', '1')
    ring.setAttribute('data-ag-no-i18n', '')
    ring.setAttribute('data-prism-ignore', '1')
    ring.style.cssText = `position:fixed;left:${Math.round(state.anchorX - 13)}px;top:${Math.round(state.anchorY - 13)}px;` +
      'width:26px;height:26px;border-radius:50%;pointer-events:none;z-index:2147483640;display:flex;' +
      'flex-direction:column;align-items:center;justify-content:space-between;padding:3px 0;box-sizing:border-box;' +
      'backdrop-filter:blur(8px);' + (dark
        ? 'background:rgba(16,19,27,.82);border:1px solid rgba(180,205,255,.34);box-shadow:0 4px 16px rgba(0,0,0,.48),inset 0 1px 0 rgba(255,255,255,.16);'
        : 'background:rgba(248,250,254,.88);border:1px solid rgba(15,23,42,.22);box-shadow:0 4px 14px rgba(15,23,42,.18),inset 0 1px 0 rgba(255,255,255,.9);')
    const tick = (up: boolean): HTMLElement => {
      const arrow = this.doc.createElement('span')
      arrow.style.cssText = 'width:0;height:0;border-left:3.5px solid transparent;border-right:3.5px solid transparent;opacity:.42;transition:opacity 90ms ease;' +
        `border-${up ? 'bottom' : 'top'}:4px solid ${dark ? '#d9e6ff' : '#1e293b'};`
      return arrow
    }
    const dot = this.doc.createElement('span')
    dot.style.cssText = 'width:4px;height:4px;border-radius:50%;' + (dark
      ? 'background:#8ab4f8;box-shadow:0 0 6px rgba(138,180,248,.7);'
      : 'background:#2563eb;box-shadow:0 0 6px rgba(37,99,235,.45);')
    this.upArrow = tick(true)
    this.downArrow = tick(false)
    ring.append(this.upArrow, dot, this.downArrow)
    this.doc.body.appendChild(ring)
    this.reticle = ring
    this.direction = 0
  }

  private updateDirection(direction: number): void {
    if (this.direction === direction) return
    this.direction = direction
    if (this.upArrow !== null) this.upArrow.style.opacity = direction < 0 ? '.98' : '.34'
    if (this.downArrow !== null) this.downArrow.style.opacity = direction > 0 ? '.98' : '.34'
  }
}
