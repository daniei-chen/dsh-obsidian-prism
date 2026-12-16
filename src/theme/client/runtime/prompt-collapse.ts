/**
 * Long user-prompt collapse/expand for native Harness UserMessageBubble nodes.
 *
 * The controller never appends to, wraps, or reparents a native message bubble.
 * It only writes a reversible state attribute and height variable on the bubble,
 * and renders its own button in a body portal outside the React-owned DOM.
 */

import type { PrismLocaleCode } from '../../shared/i18n.ts'
import {
  createPrismDomObserver,
  readPrismResizeBox,
  type PrismDomSubscribe,
  type PrismDomSubscription,
  type PrismObserveSize,
} from './dom-observation.ts'

/** Collapsed bubble border-box height, matching four native prompt lines plus padding. */
export const PROMPT_COLLAPSE_HEIGHT_PX = 108
/** Natural heights at or below this threshold remain untouched (1px rounding tolerance). */
export const PROMPT_COLLAPSE_OVERFLOW_PX = PROMPT_COLLAPSE_HEIGHT_PX + 1
/** Reversible bubble state attribute consumed by prism-workbench.css. */
export const PROMPT_STATE_ATTRIBUTE = 'data-ag-prism-prompt-state'
/** Reversible inline custom property holding the measured natural height. */
export const PROMPT_HEIGHT_VARIABLE = '--ag-prism-prompt-height'
/** Theme-owned portal/button selectors. */
export const PROMPT_CONTROLS_SELECTOR = '.ag-prism-prompt-controls'
export const PROMPT_TOGGLE_SELECTOR = '.ag-prism-prompt-toggle'
/** Native Harness user prompt shapes; never select unqualified assistant bubbles. */
export const PROMPT_BUBBLE_SELECTOR = [
  '[data-user-bubble]',
  '[data-user-message] [data-message-bubble]',
  '[data-chat-flow-kind="user"] [data-message-bubble]',
].join(', ')

const USER_TURN_SELECTOR = '[data-user-message], [data-chat-flow-kind="user"]'
const ELIGIBILITY_ATTRIBUTES = [
  'hidden',
  'inert',
  'aria-hidden',
  'data-user-message',
  'data-user-bubble',
  'data-message-bubble',
  'data-chat-flow-kind',
  'data-chat-turn',
  'data-conversation-content',
  'data-content-phase',
  'data-phase',
]

/** Localized copy for the native prompt toggle button across all nine Prism locales. */
export interface PromptCollapseCopy {
  readonly expand: string
  readonly collapse: string
}

/** Nine-language prompt toggle labels adapted from beta.10's long-question control. */
export const PROMPT_COLLAPSE_COPY: Readonly<Record<PrismLocaleCode, PromptCollapseCopy>> = {
  'zh-CN': { expand: '展开全部长提问', collapse: '收起长提问' },
  'zh-TW': { expand: '展開全部長提問', collapse: '收起長提問' },
  en: { expand: 'Show full prompt', collapse: 'Collapse prompt' },
  ja: { expand: '長い質問をすべて表示', collapse: '質問を折りたたむ' },
  ko: { expand: '긴 질문 모두 펼치기', collapse: '질문 접기' },
  es: { expand: 'Mostrar pregunta completa', collapse: 'Contraer pregunta' },
  fr: { expand: 'Afficher toute la question', collapse: 'Réduire la question' },
  de: { expand: 'Ganze Frage anzeigen', collapse: 'Frage einklappen' },
  tr: { expand: 'Uzun soruyu tamamen göster', collapse: 'Soruyu daralt' },
}

type PromptState = 'collapsed' | 'expanded'

interface BubbleEntry {
  state: PromptState | null
  lastWidth: number
  lastHeight: number
  button: HTMLButtonElement | null
  capturedState: boolean
  originalState: string | null
  wroteHeight: boolean
  styleExisted: boolean | null
  sizeRelease: (() => void) | null
  localSizeObserved: boolean
}

/**
 * Theme-owned prompt collapse controller.
 * Independent of native React state, observers and message-bubble DOM ownership.
 */
export class PromptCollapseController {
  private readonly win: Window | undefined
  private localeCode: PrismLocaleCode
  private enabled = false
  private attached = false
  private active = false
  private listening = false
  private destroyed = false
  private readonly entries = new Map<HTMLElement, BubbleEntry>()
  private readonly buttonToBubble = new Map<HTMLButtonElement, HTMLElement>()
  private portal: HTMLElement | null = null
  private domSubscription: PrismDomSubscription | null = null
  private localObservation: ReturnType<typeof createPrismDomObserver> | null = null
  private localResizeObserver: ResizeObserver | null = null
  private readonly localSizeTargets = new Set<Element>()

  /**
   * @param doc - Owning document.
   * @param win - Owning window, used for geometry, resize fallback, and listeners.
   * @param initialLocale - Initial resolved Prism locale.
   * @param observeDom - Shared owner DOM subscription; a local observer is used when absent.
   * @param observeSize - Shared owner size subscription; a local ResizeObserver is used when absent.
   */
  constructor(
    private readonly doc: Document | undefined,
    win: Window | undefined,
    initialLocale: PrismLocaleCode = 'en',
    private readonly observeDom?: PrismDomSubscribe,
    private readonly observeSize?: PrismObserveSize,
  ) {
    this.win = win ?? doc?.defaultView ?? undefined
    this.localeCode = initialLocale
  }

  /**
   * Apply enabled and locale changes without rebuilding the controller lifetime.
   * @param enabled - Whether long user prompts should be collapsible.
   * @param localeCode - Current resolved Prism locale.
   */
  configure(enabled: boolean, localeCode: PrismLocaleCode): void {
    if (this.destroyed) return
    this.enabled = enabled
    this.localeCode = localeCode
    if (!enabled) {
      this.deactivate()
      return
    }
    if (!this.attached) return
    if (!this.active) {
      this.activate()
      return
    }
    this.sync()
  }

  /** Attach one enabled lifetime; safe to call repeatedly. */
  attach(): void {
    if (this.destroyed || this.attached || this.doc === undefined) return
    this.attached = true
    if (this.enabled) this.activate()
  }

  /** Reconcile all native user bubbles and remeasure their natural height. */
  sync(): void {
    if (!this.isActive() || this.doc === undefined) return
    const seen = new Set<HTMLElement>()
    for (const bubble of this.doc.querySelectorAll<HTMLElement>(PROMPT_BUBBLE_SELECTOR)) {
      if (!this.isEligibleBubble(bubble)) continue
      seen.add(bubble)
      let entry = this.entries.get(bubble)
      if (entry === undefined) {
        entry = this.createEntry()
        this.entries.set(bubble, entry)
        this.observeBubbleSize(bubble, entry)
      }
      this.updateBubble(bubble, entry)
    }
    for (const bubble of [...this.entries.keys()]) {
      if (!seen.has(bubble) || !bubble.isConnected) this.retireBubble(bubble)
    }
    this.prunePortal()
    this.positionControls()
  }

  /** Restore native DOM and release every observer, listener, and portal node. */
  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.enabled = false
    this.attached = false
    this.deactivate()
  }

  private isActive(): boolean {
    return !this.destroyed && this.active && this.enabled && this.attached
  }

  private activate(): void {
    if (this.destroyed || !this.attached || !this.enabled || this.active || this.doc === undefined) return
    this.active = true
    this.startViewportListeners()
    this.startDomObservation()
    this.sync()
  }

  private deactivate(): void {
    this.active = false
    this.domSubscription?.unsubscribe()
    this.domSubscription = null
    this.localObservation?.dispose()
    this.localObservation = null
    this.stopViewportListeners()
    for (const bubble of [...this.entries.keys()]) this.retireBubble(bubble)
    this.localSizeTargets.clear()
    this.localResizeObserver?.disconnect()
    this.localResizeObserver = null
    this.removePortal()
    this.buttonToBubble.clear()
  }

  private createEntry(): BubbleEntry {
    return {
      state: null,
      lastWidth: -1,
      lastHeight: -1,
      button: null,
      capturedState: false,
      originalState: null,
      wroteHeight: false,
      styleExisted: null,
      sizeRelease: null,
      localSizeObserved: false,
    }
  }

  private isEligibleBubble(bubble: HTMLElement): boolean {
    if (!bubble.isConnected || bubble.ownerDocument !== this.doc) return false
    if (bubble.closest('[hidden], [inert], [aria-hidden="true"]')) return false
    if (bubble.closest('[contenteditable="true"], [data-composer-card], [data-composer-root], .xterm')) return false
    if (bubble.closest('[data-conversation-content][data-content-phase]:not([data-content-phase="active"])')) return false
    if (bubble.closest('[data-phase]:not([data-phase="active"])')) return false
    return true
  }

  private updateBubble(
    bubble: HTMLElement,
    entry: BubbleEntry,
    hint?: { width?: number; height?: number },
  ): void {
    const rect = bubble.getBoundingClientRect()
    const rectWidth = Number.isFinite(rect.width) ? rect.width : 0
    const rectHeight = Number.isFinite(rect.height) ? rect.height : 0
    const width = hint?.width ?? rectWidth
    const observedHeight = hint?.height ?? rectHeight
    const naturalHeight = this.measureNaturalHeight(bubble, observedHeight)

    entry.lastWidth = width
    entry.lastHeight = observedHeight

    if (naturalHeight <= PROMPT_COLLAPSE_OVERFLOW_PX) {
      this.clearBubbleControl(bubble, entry)
      return
    }

    entry.state ??= 'collapsed'
    this.applyBubbleState(bubble, entry, entry.state)
    this.applyNaturalHeight(bubble, entry, naturalHeight)
    this.ensureButton(bubble, entry)
    this.updateButton(entry)
  }

  private measureNaturalHeight(bubble: HTMLElement, observedHeight: number): number {
    const scrollHeight = Number.isFinite(bubble.scrollHeight) ? bubble.scrollHeight : 0
    const style = this.win?.getComputedStyle?.(bubble)
    const borderHeight = style
      ? (Number.parseFloat(style.borderTopWidth) || 0) + (Number.parseFloat(style.borderBottomWidth) || 0)
      : 0
    return Math.max(0, Math.ceil(Math.max(scrollHeight + borderHeight, observedHeight)))
  }

  private applyBubbleState(bubble: HTMLElement, entry: BubbleEntry, state: PromptState): void {
    if (!entry.capturedState) {
      entry.capturedState = true
      entry.originalState = bubble.getAttribute(PROMPT_STATE_ATTRIBUTE)
    }
    entry.state = state
    if (bubble.getAttribute(PROMPT_STATE_ATTRIBUTE) !== state) {
      bubble.setAttribute(PROMPT_STATE_ATTRIBUTE, state)
    }
  }

  private applyNaturalHeight(bubble: HTMLElement, entry: BubbleEntry, height: number): void {
    const value = `${Math.max(0, Math.ceil(height))}px`
    if (entry.styleExisted === null) entry.styleExisted = bubble.hasAttribute('style')
    entry.wroteHeight = true
    if (bubble.style.getPropertyValue(PROMPT_HEIGHT_VARIABLE) !== value) {
      bubble.style.setProperty(PROMPT_HEIGHT_VARIABLE, value)
    }
  }

  private clearBubbleControl(bubble: HTMLElement, entry: BubbleEntry): void {
    this.removeButton(entry)
    if (entry.capturedState) {
      entry.capturedState = false
      if (entry.originalState === null) bubble.removeAttribute(PROMPT_STATE_ATTRIBUTE)
      else bubble.setAttribute(PROMPT_STATE_ATTRIBUTE, entry.originalState)
      entry.originalState = null
    }
    if (entry.wroteHeight) {
      entry.wroteHeight = false
      bubble.style.removeProperty(PROMPT_HEIGHT_VARIABLE)
      if (entry.styleExisted === false && bubble.style.length === 0) bubble.removeAttribute('style')
      entry.styleExisted = null
    }
    entry.state = null
  }

  private retireBubble(bubble: HTMLElement): void {
    const entry = this.entries.get(bubble)
    if (entry === undefined) return
    this.clearBubbleControl(bubble, entry)
    this.releaseSizeObservation(bubble, entry)
    this.entries.delete(bubble)
  }

  private ensurePortal(): HTMLElement | null {
    if (this.doc === undefined) return null
    if (this.portal?.isConnected) return this.portal
    if (this.portal !== null) {
      this.portal.removeEventListener('click', this.onPortalClick)
      this.portal.remove()
      this.portal = null
    }
    const host = this.doc.body ?? this.doc.documentElement
    if (host === null) return null
    const portal = this.doc.createElement('div')
    portal.className = PROMPT_CONTROLS_SELECTOR.slice(1)
    portal.setAttribute('data-ag-prism-prompt-controls', '')
    portal.setAttribute('data-ag-prism-root', 'prompt-collapse')
    portal.setAttribute('data-ag-no-i18n', '')
    portal.setAttribute('data-no-translate', 'true')
    portal.setAttribute('translate', 'no')
    portal.addEventListener('click', this.onPortalClick)
    host.appendChild(portal)
    this.portal = portal
    return portal
  }

  private ensureButton(bubble: HTMLElement, entry: BubbleEntry): void {
    if (entry.button?.isConnected) return
    if (entry.button !== null) {
      this.buttonToBubble.delete(entry.button)
      entry.button.remove()
      entry.button = null
    }
    const portal = this.ensurePortal()
    if (portal === null || this.doc === undefined) return
    const button = this.doc.createElement('button')
    button.type = 'button'
    button.className = PROMPT_TOGGLE_SELECTOR.slice(1)
    button.setAttribute('data-ag-prism-prompt-toggle', '')
    button.setAttribute('data-ag-prism-prompt-offscreen', '1')
    button.setAttribute('data-ag-no-i18n', '')
    button.setAttribute('data-ag-owned', '1')
    button.setAttribute('translate', 'no')
    portal.appendChild(button)
    entry.button = button
    this.buttonToBubble.set(button, bubble)
    this.updateButton(entry)
  }

  private updateButton(entry: BubbleEntry): void {
    const button = entry.button
    if (button === null) return
    const copy = PROMPT_COLLAPSE_COPY[this.localeCode]
    const expanded = entry.state === 'expanded'
    const label = expanded ? copy.collapse : copy.expand
    const expandedValue = String(expanded)
    if (button.textContent !== label) button.textContent = label
    if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label)
    if (button.getAttribute('title') !== label) button.setAttribute('title', label)
    if (button.getAttribute('aria-expanded') !== expandedValue) button.setAttribute('aria-expanded', expandedValue)
  }

  private removeButton(entry: BubbleEntry): void {
    const button = entry.button
    if (button === null) return
    entry.button = null
    this.buttonToBubble.delete(button)
    button.remove()
  }

  private prunePortal(): void {
    if (this.portal !== null && this.buttonToBubble.size > 0) return
    this.removePortal()
  }

  private removePortal(): void {
    const portal = this.portal
    if (portal === null) return
    portal.removeEventListener('click', this.onPortalClick)
    portal.remove()
    if (this.portal === portal) this.portal = null
  }

  private positionControls(): void {
    if (this.destroyed || !this.enabled || this.doc === undefined) return
    const viewportWidth = this.win?.innerWidth || this.doc.documentElement.clientWidth || 0
    const viewportHeight = this.win?.innerHeight || this.doc.documentElement.clientHeight || 0
    for (const [bubble, entry] of this.entries) {
      const button = entry.button
      if (button === null) continue
      if (!bubble.isConnected || entry.state === null) {
        this.setButtonOffscreen(button, true)
        continue
      }
      const rect = bubble.getBoundingClientRect()
      const hasRect = rect.width > 0 && rect.height > 0
      let visible = hasRect
      let top = rect.bottom + 4
      let right = 8
      if (hasRect) {
        right = viewportWidth > 16
          ? viewportWidth - Math.min(Math.max(rect.right, 8), viewportWidth - 8)
          : 8
        const scrollport = bubble.closest<HTMLElement>('[data-conversation-scroll]')
        if (scrollport !== null) {
          const clip = scrollport.getBoundingClientRect()
          if (clip.width > 0 && clip.height > 0) {
            visible = top >= clip.top - 2 && top <= clip.bottom + 2
              && rect.right > clip.left && rect.left < clip.right
          }
        }
        if (viewportHeight > 0 && (top < -2 || top > viewportHeight + 2)) visible = false
      }
      this.setButtonOffscreen(button, !visible)
      if (!visible) continue
      const topValue = `${Math.round(top)}px`
      const rightValue = `${Math.round(right)}px`
      if (button.style.top !== topValue) button.style.top = topValue
      if (button.style.right !== rightValue) button.style.right = rightValue
      if (button.style.left !== 'auto') button.style.left = 'auto'
      if (button.style.bottom !== 'auto') button.style.bottom = 'auto'
    }
  }

  private setButtonOffscreen(button: HTMLButtonElement, offscreen: boolean): void {
    const current = button.hasAttribute('data-ag-prism-prompt-offscreen')
    if (offscreen === current) return
    if (offscreen) button.setAttribute('data-ag-prism-prompt-offscreen', '1')
    else button.removeAttribute('data-ag-prism-prompt-offscreen')
  }

  private observeBubbleSize(bubble: HTMLElement, entry: BubbleEntry): void {
    if (this.observeSize !== undefined) {
      entry.sizeRelease = this.observeSize(bubble, (resizeEntry) => {
        this.onBubbleResize(bubble, entry, resizeEntry)
      })
      return
    }
    const ResizeCtor = (this.win as (Window & { ResizeObserver?: typeof ResizeObserver }) | undefined)?.ResizeObserver
      ?? (typeof ResizeObserver === 'function' ? ResizeObserver : undefined)
    if (ResizeCtor === undefined) return
    if (this.localResizeObserver === null) {
      try {
        this.localResizeObserver = new ResizeCtor((entries) => {
          for (const resizeEntry of entries) {
            const target = resizeEntry.target as Node | null
            if (target?.nodeType !== 1) continue
            const element = target as HTMLElement
            const current = this.entries.get(element)
            if (current !== undefined) this.onBubbleResize(element, current, resizeEntry)
          }
        })
      } catch {
        this.localResizeObserver = null
        return
      }
    }
    this.localResizeObserver.observe(bubble)
    this.localSizeTargets.add(bubble)
    entry.localSizeObserved = true
  }

  private releaseSizeObservation(bubble: HTMLElement, entry: BubbleEntry): void {
    const release = entry.sizeRelease
    entry.sizeRelease = null
    release?.()
    if (entry.localSizeObserved) {
      entry.localSizeObserved = false
      this.localSizeTargets.delete(bubble)
      this.localResizeObserver?.unobserve(bubble)
    }
    if (this.localSizeTargets.size === 0 && this.localResizeObserver !== null) {
      this.localResizeObserver.disconnect()
      this.localResizeObserver = null
    }
  }

  private onBubbleResize(bubble: HTMLElement, entry: BubbleEntry, resizeEntry?: ResizeObserverEntry): void {
    if (!this.isActive() || this.entries.get(bubble) !== entry || !bubble.isConnected) return
    if (!this.isEligibleBubble(bubble)) {
      this.retireBubble(bubble)
      this.prunePortal()
      return
    }
    const box = readPrismResizeBox(resizeEntry)
    const rect = bubble.getBoundingClientRect()
    const width = box?.width ?? rect.width
    const height = box?.height ?? rect.height
    const widthChanged = Math.abs(width - entry.lastWidth) >= 0.5
    const heightChanged = Math.abs(height - entry.lastHeight) >= 0.5
    if (!widthChanged && !heightChanged) return
    if (!widthChanged && entry.state === 'collapsed') {
      entry.lastHeight = height
      this.positionControls()
      return
    }
    this.updateBubble(bubble, entry, { width, height })
    this.prunePortal()
    this.positionControls()
  }

  private startDomObservation(): void {
    if (this.domSubscription !== null || this.doc === undefined) return
    const target = this.doc.body ?? this.doc.documentElement
    if (target === null) return
    const subscribe = this.observeDom ?? this.createLocalObservation()?.subscribe
    if (subscribe === undefined) return
    this.domSubscription = subscribe([{
      target,
      options: {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ELIGIBILITY_ATTRIBUTES,
      },
    }], this.onDomMutations)
  }

  private createLocalObservation(): ReturnType<typeof createPrismDomObserver> | undefined {
    if (this.localObservation !== null) return this.localObservation
    if (this.doc === undefined) return undefined
    const MutationCtor = (this.win as (Window & { MutationObserver?: typeof MutationObserver }) | undefined)?.MutationObserver
      ?? (typeof MutationObserver === 'function' ? MutationObserver : undefined)
    if (MutationCtor === undefined) return undefined
    this.localObservation = createPrismDomObserver(this.doc, receive => new MutationCtor(receive))
    return this.localObservation
  }

  private readonly onDomMutations = (records: readonly MutationRecord[]): void => {
    if (!this.isActive() || !this.mutationsRelevant(records)) return
    this.sync()
  }

  private readonly onViewportResize = (): void => {
    if (!this.isActive()) return
    this.sync()
  }

  private readonly onViewportScroll = (): void => {
    if (!this.isActive()) return
    this.positionControls()
  }

  private startViewportListeners(): void {
    if (this.listening) return
    this.win?.addEventListener('resize', this.onViewportResize, { passive: true })
    this.doc?.addEventListener('scroll', this.onViewportScroll, { capture: true, passive: true })
    this.listening = true
  }

  private stopViewportListeners(): void {
    if (!this.listening) return
    this.win?.removeEventListener('resize', this.onViewportResize)
    this.doc?.removeEventListener('scroll', this.onViewportScroll, true)
    this.listening = false
  }

  private mutationsRelevant(records: readonly MutationRecord[]): boolean {
    for (const record of records) {
      const target = this.eventElement(record.target)
      if (target !== null && this.portal?.contains(target)) continue
      if (record.type === 'attributes') return true
      if (record.type === 'characterData') {
        if (target !== null && this.isUserMessageContext(target)) return true
        continue
      }
      if (target !== null && this.isUserMessageContext(target)) return true
      for (const node of [...record.addedNodes, ...record.removedNodes]) {
        const element = node.nodeType === 1
          ? node as Element
          : (node as Node).parentElement
        if (element === null) continue
        if (element.matches(USER_TURN_SELECTOR) || element.matches(PROMPT_BUBBLE_SELECTOR)
          || element.querySelector(USER_TURN_SELECTOR) !== null
          || element.querySelector(PROMPT_BUBBLE_SELECTOR) !== null) return true
      }
    }
    return false
  }

  private isUserMessageContext(element: Element): boolean {
    return element.matches(PROMPT_BUBBLE_SELECTOR)
      || element.closest(PROMPT_BUBBLE_SELECTOR) !== null
      || element.closest(USER_TURN_SELECTOR) !== null
  }

  private eventElement(target: EventTarget | null): Element | null {
    const node = target as Node | null
    if (node?.nodeType === 1) return node as Element
    return node?.parentElement ?? null
  }

  private readonly onPortalClick = (event: Event): void => {
    if (!this.isActive()) return
    const buttonIndex = 'button' in event ? (event as MouseEvent).button : 0
    if (buttonIndex !== 0) return
    const target = this.eventElement(event.target)
    const button = target?.closest<HTMLButtonElement>(PROMPT_TOGGLE_SELECTOR) ?? null
    if (button === null || this.portal?.contains(button) !== true) return
    const bubble = this.buttonToBubble.get(button)
    if (bubble === undefined) return
    const entry = this.entries.get(bubble)
    if (entry === undefined || entry.button !== button || entry.state === null
      || !bubble.isConnected || !this.isEligibleBubble(bubble)) return
    event.preventDefault()
    event.stopPropagation()
    this.updateBubble(bubble, entry)
    if (entry.state === null) {
      this.prunePortal()
      return
    }
    const nextState: PromptState = entry.state === 'expanded' ? 'collapsed' : 'expanded'
    this.applyBubbleState(bubble, entry, nextState)
    this.updateButton(entry)
    this.positionControls()
  }
}
