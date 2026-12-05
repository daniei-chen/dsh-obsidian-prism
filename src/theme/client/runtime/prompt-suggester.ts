/**
 * Feature #20 — Ghost Prompt Suggester Beta Controller.
 * Zero DOM/CSS/listener/network footprint when `enabled === false` (default).
 * Renders `[data-testid="prism-ghost-overlay"]` & `[data-testid="prism-ghost-accept-btn"]`
 * after 750ms settle, caches per-session with TTL, handles capture-phase Tab/Escape,
 * and auto-hides during streaming, menus, dialogs, takeover, non-empty draft, or IME composition.
 */

import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import {
  applyDraftToComposer,
  callPrismApi,
  findComposerInput,
  getPrismBootFlags,
} from './prism-api.ts'

/** Configuration options for {@link GhostSuggesterController}. */
export interface GhostSuggesterConfig {
  enabled: boolean
  localeCode: PrismLocaleCode
  ttlMinutes?: number | undefined
  getSessionId: () => string | undefined
  isStreaming: () => boolean
  collectRecentTurns?: (() => Array<{ role: 'user' | 'assistant'; text: string }>) | undefined
  /** Construction-only owner subscription; omission creates a standalone observation owner. */
  observeDom?: PrismDomSubscribe | undefined
  doc?: Document | undefined
  win?: Window | undefined
}

interface SessionSuggestionEntry {
  text: string
  fingerprint: string
  localeCode: PrismLocaleCode
  expiresAt: number
}

interface SuggestionContext {
  sessionId: string
  localeCode: PrismLocaleCode
  turns: Array<{ role: 'user' | 'assistant'; text: string }>
  fingerprint: string
}

const SETTLE_DELAY_MS = 750
const DEFAULT_TTL_MINUTES = 15

const BLOCKING_UI_SELECTOR = [
  '.ag-cs-ctx-menu',
  '.ag-cs-diff-ctx-menu',
  '.ag-omni-menu',
  '[role="dialog"]',
  '[aria-modal="true"]',
  '[data-testid="permission-takeover"]',
].join(',')

/** Controller driving idle composer ghost prompt suggestions with Tab acceptance. */
export class GhostSuggesterController {
  private enabled = false
  private localeCode: PrismLocaleCode = 'en'
  private ttlMinutes = DEFAULT_TTL_MINUTES
  private getSessionId: () => string | undefined
  private isStreaming: () => boolean
  private collectRecentTurns?: (() => Array<{ role: 'user' | 'assistant'; text: string }>) | undefined
  private readonly doc: Document
  private readonly win: Window
  private attached = false
  private composing = false
  private settleTimer: number | null = null
  private readonly observeDom: PrismDomSubscribe
  private observation: PrismDomSubscription | null = null
  private overlayEl: HTMLDivElement | null = null
  private activeSuggestion: { context: SuggestionContext; text: string } | null = null
  private request: { context: SuggestionContext; controller: AbortController } | null = null
  private readonly ownedOverlays = new WeakSet<Node>()
  private bootRequest: AbortController | null = null
  private readonly sessionCache = new Map<string, SessionSuggestionEntry>()
  private readonly dismissedFingerprints = new Map<string, string>()

  private readonly onKeyDownCapture = (ev: KeyboardEvent): void => {
    /* v8 ignore next -- listener bound only while enabled */
    if (!this.enabled || !this.activeSuggestion || !this.overlayEl) return
    /* v8 ignore next -- compositionstart hides overlayEl */
    if (this.composing) return
    const input = findComposerInput(this.doc)
    if (!input) return
    if (this.doc.activeElement && this.doc.activeElement !== input && this.doc.activeElement !== this.doc.body) {
      return
    }
    if (ev.key === 'Tab' && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault()
      ev.stopPropagation()
      this.acceptSuggestion()
      return
    }
    if (ev.key === 'Escape') {
      ev.preventDefault()
      ev.stopPropagation()
      this.dismissCurrent()
    }
  }

  private readonly onComposerInput = (): void => {
    /* v8 ignore next -- listener bound only while enabled */
    if (!this.enabled) return
    this.scheduleSettle()
  }

  private readonly onCompositionStart = (): void => {
    this.composing = true
    this.scheduleSettle()
  }

  private readonly onCompositionEnd = (): void => {
    this.composing = false
    this.scheduleSettle()
  }

  constructor(config: GhostSuggesterConfig) {
    this.doc = config.doc ?? document
    this.win = config.win ?? window
    this.observeDom = config.observeDom ?? createPrismDomObserver(this.doc).subscribe
    this.getSessionId = config.getSessionId
    this.isStreaming = config.isStreaming
    this.collectRecentTurns = config.collectRecentTurns
    this.configure(config)
  }

  /**
   * Apply configuration updates and schedule or tear down suggestion fetching.
   * @param config - Partial configuration update.
   */
  configure(config: Partial<GhostSuggesterConfig>): void {
    this.bootRequest?.abort()
    this.bootRequest = null
    if (config.localeCode) this.localeCode = config.localeCode
    if (typeof config.ttlMinutes === 'number' && config.ttlMinutes > 0) {
      this.ttlMinutes = config.ttlMinutes
    }
    if (config.getSessionId) this.getSessionId = config.getSessionId
    if (config.isStreaming) this.isStreaming = config.isStreaming
    if (config.collectRecentTurns) this.collectRecentTurns = config.collectRecentTurns

    if (typeof config.enabled === 'boolean') {
      this.enabled = config.enabled
    }
    if (this.enabled) {
      this.attach()
      this.scheduleSettle()
    } else {
      this.destroy()
    }
  }

  /** Pull persisted suggester state from the host only when the boot flag is enabled. */
  async syncFromHostIfBootFlagEnabled(): Promise<void> {
    if (!getPrismBootFlags(this.doc).suggesterEnabled) return
    this.bootRequest?.abort()
    const request = new AbortController()
    this.bootRequest = request
    try {
      const state = await callPrismApi<{ enabled?: boolean; ttlMinutes?: number }>(
        '/prism-api/suggester/rpc',
        { method: 'POST', body: { action: 'get-config' }, signal: request.signal, doc: this.doc },
      )
      if (request.signal.aborted || this.bootRequest !== request) return
      if (typeof state.enabled === 'boolean') {
        const update: Partial<GhostSuggesterConfig> = { enabled: state.enabled }
        if (typeof state.ttlMinutes === 'number') {
          update.ttlMinutes = state.ttlMinutes
        }
        this.configure(update)
      }
    } catch {
      /* remain off quietly on disconnected host */
    } finally {
      if (this.bootRequest === request) this.bootRequest = null
    }
  }

  /** Attach capture-phase keyboard/input/composition listeners and DOM observer. */
  attach(): void {
    if (!this.enabled || this.attached) return
    this.doc.addEventListener('keydown', this.onKeyDownCapture, true)
    this.doc.addEventListener('input', this.onComposerInput, true)
    this.doc.addEventListener('compositionstart', this.onCompositionStart, true)
    this.doc.addEventListener('compositionend', this.onCompositionEnd, true)
    this.observation = this.observeDom([
      { target: this.doc.body, options: {
        childList: true, subtree: true, characterData: true, attributes: true,
        attributeFilter: ['data-session-selected', 'data-state', 'data-streaming', 'data-composer-stop', 'role', 'aria-modal', 'readonly', 'disabled'],
      } },
    ], (records) => {
      if (records.every(record => this.isOverlayMutation(record))) return
      this.scheduleSettle()
    })
    this.attached = true
  }

  /** Cancel pending timers/requests, clear overlay, and detach listeners. */
  destroy(): void {
    this.enabled = false
    this.bootRequest?.abort()
    this.bootRequest = null
    this.cancelTimersAndRequests()
    this.hideOverlay()
    this.observation?.unsubscribe()
    this.observation = null
    this.composing = false
    if (!this.attached) return
    this.doc.removeEventListener('keydown', this.onKeyDownCapture, true)
    this.doc.removeEventListener('input', this.onComposerInput, true)
    this.doc.removeEventListener('compositionstart', this.onCompositionStart, true)
    this.doc.removeEventListener('compositionend', this.onCompositionEnd, true)
    this.attached = false
  }

  /** Clear cached session suggestions and dismissed suggestion fingerprints. */
  clearCache(): void {
    this.cancelTimersAndRequests()
    this.sessionCache.clear()
    this.dismissedFingerprints.clear()
    this.hideOverlay()
  }

  /**
   * Commit the currently displayed ghost suggestion into the composer input.
   * @returns `true` if a suggestion existed and was written to the composer.
   */
  acceptSuggestion(): boolean {
    const suggestion = this.activeSuggestion
    if (!suggestion) return false
    if (!this.sameContext(suggestion.context, this.readContext())) {
      this.scheduleSettle()
      return false
    }
    const text = suggestion.text
    this.cancelTimersAndRequests()
    this.hideOverlay()
    return applyDraftToComposer(text, this.doc, true)
  }

  /** Dismiss the active suggestion and remember its turn fingerprint so it stays hidden. */
  dismissCurrent(): void {
    const suggestion = this.activeSuggestion
    if (suggestion && this.sameContext(suggestion.context, this.readContext())) {
      this.dismissedFingerprints.set(suggestion.context.sessionId, suggestion.context.fingerprint)
    }
    this.cancelTimersAndRequests()
    this.hideOverlay()
  }

  private scheduleSettle(): void {
    /* v8 ignore next -- only scheduled while enabled */
    if (!this.enabled) return
    if (this.settleTimer !== null) {
      this.win.clearTimeout(this.settleTimer)
      this.settleTimer = null
    }
    const context = this.readContext()
    if (this.request && !this.sameContext(this.request.context, context)) this.cancelRequest()
    if (this.activeSuggestion && !this.sameContext(this.activeSuggestion.context, context)) this.hideOverlay()
    if (!context || this.request !== null) return
    const input = findComposerInput(this.doc)
    if (this.activeSuggestion && this.overlayEl?.isConnected && this.overlayEl.parentElement === input?.parentElement) return
    this.settleTimer = this.win.setTimeout(() => {
      this.settleTimer = null
      void this.evaluateAndSuggest()
    }, SETTLE_DELAY_MS)
  }

  private cancelTimersAndRequests(): void {
    if (this.settleTimer !== null) {
      this.win.clearTimeout(this.settleTimer)
      this.settleTimer = null
    }
    this.cancelRequest()
  }

  private cancelRequest(): void {
    const request = this.request
    this.request = null
    request?.controller.abort()
  }

  private shouldAutoHide(): boolean {
    if (!this.enabled || this.composing) return true
    if (this.isStreaming()) return true
    if (this.doc.querySelector(BLOCKING_UI_SELECTOR)) return true
    const input = findComposerInput(this.doc)
    if (!input) return true
    // A contenteditable composer reports its draft through textContent, not value.
    const draft = input instanceof HTMLTextAreaElement ? input.value : input.textContent
    if (draft.trim().length > 0) return true
    return false
  }

  private readContext(): SuggestionContext | undefined {
    if (this.shouldAutoHide()) return undefined
    const sessionId = this.getSessionId()
    if (!sessionId) return undefined
    const turns = this.collectRecentTurns ? this.collectRecentTurns() : this.readDomTurns()
    if (turns.length === 0) return undefined
    return { sessionId, localeCode: this.localeCode, turns, fingerprint: JSON.stringify(turns) }
  }

  private sameContext(expected: SuggestionContext, current: SuggestionContext | undefined): boolean {
    return current !== undefined && expected.sessionId === current.sessionId
      && expected.localeCode === current.localeCode && expected.fingerprint === current.fingerprint
  }

  private async evaluateAndSuggest(): Promise<void> {
    const context = this.readContext()
    if (!context) {
      this.hideOverlay()
      return
    }
    const { sessionId, fingerprint, localeCode, turns } = context
    if (this.dismissedFingerprints.get(sessionId) === fingerprint) {
      return
    }

    const now = Date.now()
    const cached = this.sessionCache.get(sessionId)
    if (cached && cached.localeCode === localeCode && cached.fingerprint === fingerprint && cached.expiresAt > now) {
      this.showOverlay(context, cached.text)
      return
    }

    this.cancelRequest()
    const request = { context, controller: new AbortController() }
    this.request = request
    try {
      const response = await callPrismApi<{ suggestion?: string }>('/prism-api/suggester/rpc', {
        method: 'POST',
        body: {
          action: 'suggest',
          sessionId,
          turns,
          locale: localeCode,
        },
        signal: request.controller.signal,
        doc: this.doc,
      })
      if (this.request !== request || request.controller.signal.aborted || !this.sameContext(context, this.readContext())) return
      const text = (response.suggestion ?? '').trim()
      if (!text) return
      this.sessionCache.set(sessionId, {
        text,
        fingerprint,
        localeCode,
        expiresAt: Date.now() + this.ttlMinutes * 60_000,
      })
      this.showOverlay(context, text)
    } catch {
      /* ignore aborted or unavailable suggester requests */
    } finally {
      if (this.request === request) {
        this.request = null
        if (!this.sameContext(context, this.readContext())) this.scheduleSettle()
      }
    }
  }

  private readDomTurns(): Array<{ role: 'user' | 'assistant'; text: string }> {
    const scope = this.doc.querySelector('[data-phase="active"] [data-conversation-content]') ?? this.doc
    const rawNodes = Array.from(scope.querySelectorAll<HTMLElement>(
      '[data-user-message], [data-assistant-markdown], [data-message-id], [data-chat-group-part="response"]',
    ))
    const nodes = rawNodes.filter(el => !rawNodes.some(other => other !== el && other.contains(el)))
    return nodes.slice(-4).map((el) => {
      const role: 'user' | 'assistant' =
        el.hasAttribute('data-user-message') || el.getAttribute('data-message-role') === 'user'
          ? 'user'
          : 'assistant'
      const textHost = el.hasAttribute('data-user-message')
        ? (el.querySelector<HTMLElement>('[data-user-bubble], [data-message-bubble]') ?? el)
        : el
      return { role, text: textHost.textContent.trim().slice(0, 600) }
    }).filter(t => t.text.length > 0)
  }

  private isOverlayMutation(record: MutationRecord): boolean {
    // nodeType avoids a global `Element` lookup, which is absent in some test environments
    // and differs across realms in embedded documents.
    const target = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement
    const overlay = target?.closest('.ag-prism-ghost-overlay')
    if (overlay && this.ownedOverlays.has(overlay)) return true
    const changed = [...record.addedNodes, ...record.removedNodes]
    return changed.length > 0 && changed.every(node => this.ownedOverlays.has(node))
  }

  private showOverlay(context: SuggestionContext, text: string): void {
    const input = findComposerInput(this.doc)
    /* v8 ignore next -- caller verifies composer input exists */
    if (!input) return
    /* v8 ignore next -- composer input in document always has parentElement */
    const parent = input.parentElement ?? this.doc.body
    this.activeSuggestion = { context, text }
    const existingText = this.overlayEl?.querySelector('.ag-prism-ghost-text')
    const existingAccept = this.overlayEl?.querySelector('.ag-prism-ghost-accept')
    const hint = translatePrism(this.localeCode, 'suggesterAcceptHint')
    if (this.overlayEl?.parentElement === parent && existingText && existingAccept) {
      if (existingText.textContent !== text) existingText.textContent = text
      if (existingAccept.textContent !== hint) existingAccept.textContent = hint
      return
    }
    this.hideOverlayDomOnly()

    const overlay = this.doc.createElement('div')
    overlay.className = 'ag-prism-ghost-overlay'
    overlay.setAttribute('data-testid', 'prism-ghost-overlay')

    const textSpan = this.doc.createElement('span')
    textSpan.className = 'ag-prism-ghost-text'
    textSpan.textContent = text
    overlay.appendChild(textSpan)

    const acceptBtn = this.doc.createElement('button')
    acceptBtn.type = 'button'
    acceptBtn.className = 'ag-prism-ghost-accept'
    acceptBtn.setAttribute('data-testid', 'prism-ghost-accept-btn')
    acceptBtn.textContent = hint
    acceptBtn.addEventListener('click', (ev) => {
      ev.preventDefault()
      ev.stopPropagation()
      this.acceptSuggestion()
    })
    overlay.appendChild(acceptBtn)

    this.ownedOverlays.add(overlay)
    parent.appendChild(overlay)
    this.overlayEl = overlay
  }

  private hideOverlayDomOnly(): void {
    if (this.overlayEl) {
      this.overlayEl.remove()
      this.overlayEl = null
    }
  }

  private hideOverlay(): void {
    this.activeSuggestion = null
    this.hideOverlayDomOnly()
  }
}
