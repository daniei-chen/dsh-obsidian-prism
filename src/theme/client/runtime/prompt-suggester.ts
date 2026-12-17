/**
 * Feature #20 — Ghost Prompt Suggester Beta Controller.
 * Zero DOM/CSS/listener/network footprint when `enabled === false` (default).
 * Renders `[data-testid="prism-ghost-overlay"]` & `[data-testid="prism-ghost-accept-btn"]`
 * after 750ms settle, caches per-session with TTL, handles capture-phase Tab/Escape,
 * and auto-hides during streaming, menus, dialogs, takeover, non-empty draft, or IME composition.
 * Upstream behavior: RMvdesi / Obsidian Prism, GPL-3.0-only.
 * Modified 2026-12-12: native ownership guards, expiry and cancellable suggestion lifetime.
 */

import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import {
  applyDraftToComposer,
  callPrismApi,
  findComposerInput,
  getPrismBootFlags,
} from './prism-api.ts'
import {
  createSuggesterRequestId,
  normalizeSuggesterRequestId,
  normalizeSuggesterTtlMinutes,
  readSuggesterRuntimeConfig,
  SUGGESTER_TTL_LIMITS,
} from '../../shared/suggester-contract.ts'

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
  composer: HTMLElement
  localeCode: PrismLocaleCode
  turns: Array<{ role: 'user' | 'assistant'; text: string }>
  fingerprint: string
}

const SETTLE_DELAY_MS = 750
const MAX_SESSION_ENTRIES = 24

const EXCLUDED_PANE_SELECTOR = [
  'aside', '[data-sidebar-chat]', '[data-resource-pane]', '[data-side-panel-focus-scope="true"]',
  '[data-testid="side-question-panel"]', '[data-testid="subagent-tab-conversation"]',
  '[role="dialog"]', '[role="menu"]', '[role="listbox"]',
  '.monaco-editor', '.cm-editor',
].join(',')

// Only the native input uses plain as an editable phase. Shells still need active,
// and a sending or inert Lexical editor cannot own an offer.
const HIDDEN_SELECTOR = [
  '[hidden]', '[inert]', '[aria-hidden="true"]', '.hidden',
  '[data-phase]:not([data-phase="active"]):not([data-composer-input][data-phase="plain"])',
  '[data-content-phase]:not([data-content-phase="active"])',
].join(',')

const BLOCKING_UI_SELECTOR = [
  '.ag-cs-ctx-menu',
  '.ag-cs-diff-ctx-menu',
  '.ag-omni-menu',
  '[role="dialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[aria-modal="true"]',
  '[data-testid="permission-takeover"]',
  '[data-approval-panel]',
  '[data-testid="interaction-takeover-card"]',
  '[data-testid="slash-command-menu"]',
  '[data-testid="model-selector-panel"]',
  '.ag-prism-sidebar-modal',
].join(',')

/** Controller driving idle composer ghost prompt suggestions with Tab acceptance. */
export class GhostSuggesterController {
  private enabled = false
  private localeCode: PrismLocaleCode = 'en'
  private ttlMinutes: number = SUGGESTER_TTL_LIMITS.defaultMinutes
  private getSessionId: () => string | undefined
  private isStreaming: () => boolean
  private collectRecentTurns?: (() => Array<{ role: 'user' | 'assistant'; text: string }>) | undefined
  private readonly doc: Document
  private readonly win: Window
  private attached = false
  private composing: { input: HTMLElement; sessionId: string | undefined } | null = null
  private settleTimer: number | null = null
  private settleContext: SuggestionContext | null = null
  private expiryTimer: number | null = null
  private readonly observeDom: PrismDomSubscribe
  private observation: PrismDomSubscription | null = null
  private overlayEl: HTMLDivElement | null = null
  private activeSuggestion: { context: SuggestionContext; text: string; expiresAt: number } | null = null
  private request: { context: SuggestionContext; controller: AbortController; requestId: string } | null = null
  private readonly ownedOverlays = new WeakSet<Node>()
  private bootRequest: AbortController | null = null
  private readonly sessionCache = new Map<string, SessionSuggestionEntry>()
  private readonly dismissedFingerprints = new Map<string, string>()

  private readonly onKeyDownCapture = (ev: KeyboardEvent): void => {
    /* v8 ignore next -- listener bound only while enabled */
    if (!this.enabled || !this.activeSuggestion || !this.overlayEl) return
    if (ev.defaultPrevented || ev.isComposing || ev.keyCode === 229 || this.composing
      || ev.shiftKey || ev.ctrlKey || ev.metaKey || ev.altKey) return
    const input = this.activeSuggestion.context.composer
    if (!this.isShortcutTarget(ev.target, input) || !this.isShortcutTarget(this.doc.activeElement, input)) return
    if (!this.isCurrentSuggestion()) {
      this.hideOverlay()
      this.scheduleSettle()
      return
    }
    if (ev.key === 'Tab' && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      if (!this.acceptSuggestion()) return
      ev.preventDefault()
      ev.stopPropagation()
      ev.stopImmediatePropagation()
      return
    }
    if (ev.key === 'Escape') {
      ev.preventDefault()
      ev.stopPropagation()
      ev.stopImmediatePropagation()
      this.dismissCurrent()
    }
  }

  private readonly onComposerInput = (ev: Event): void => {
    /* v8 ignore next -- listener bound only while enabled */
    if (!this.enabled || !this.composerTarget(ev.target)) return
    this.cancelSettle()
    this.scheduleSettle()
  }

  private readonly onComposerBeforeEdit = (ev: Event): void => {
    if (!this.composerTarget(ev.target)) return
    this.cancelTimersAndRequests()
    this.hideOverlay()
    this.scheduleSettle()
  }

  private readonly onCompositionStart = (ev: Event): void => {
    const input = this.composerTarget(ev.target)
    if (!input) return
    this.composing = { input, sessionId: this.getSessionId() }
    this.scheduleSettle()
  }

  private readonly onCompositionEnd = (ev: Event): void => {
    // A native menu can temporarily hide the editor during composition.
    if (!this.composing || !ev.target || !('nodeType' in ev.target) || !this.composing.input.contains(ev.target as Node)) return
    this.composing = null
    this.scheduleSettle()
  }

  private readonly onVisibilityChange = (): void => {
    if (!this.enabled) return
    if (this.doc.hidden) {
      this.cancelTimersAndRequests()
      this.hideOverlay()
      return
    }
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
    const ttlMinutes = normalizeSuggesterTtlMinutes(config.ttlMinutes, this.ttlMinutes)
    // ConditionalController forwards the complete configuration on ordinary theme updates.
    // Keep dismissed turns and cached offers unless their actual inputs changed.
    if (this.enabled && (ttlMinutes !== this.ttlMinutes
      || (config.localeCode !== undefined && config.localeCode !== this.localeCode)
      || (config.getSessionId !== undefined && config.getSessionId !== this.getSessionId)
      || (config.collectRecentTurns !== undefined && config.collectRecentTurns !== this.collectRecentTurns))) this.clearCache()
    if (config.localeCode) this.localeCode = config.localeCode
    this.ttlMinutes = ttlMinutes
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
      const state = await callPrismApi<unknown>(
        '/prism-api/suggester/rpc',
        { method: 'POST', body: { action: 'get-config' }, signal: request.signal, doc: this.doc },
      )
      if (request.signal.aborted || this.bootRequest !== request) return
      const runtime = readSuggesterRuntimeConfig(state)
      if (runtime.enabled !== undefined || runtime.ttlMinutes !== undefined) {
        const update: Partial<GhostSuggesterConfig> = {}
        if (runtime.enabled !== undefined) update.enabled = runtime.enabled
        if (runtime.ttlMinutes !== undefined) update.ttlMinutes = runtime.ttlMinutes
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
    this.doc.addEventListener('beforeinput', this.onComposerBeforeEdit, true)
    this.doc.addEventListener('paste', this.onComposerBeforeEdit, true)
    this.doc.addEventListener('cut', this.onComposerBeforeEdit, true)
    this.doc.addEventListener('compositionstart', this.onCompositionStart, true)
    this.doc.addEventListener('compositionend', this.onCompositionEnd, true)
    this.doc.addEventListener('visibilitychange', this.onVisibilityChange)
    this.observation = this.observeDom([
      { target: this.doc.body, options: {
        childList: true, subtree: true, characterData: true, attributes: true,
        attributeFilter: ['data-session-selected', 'data-state', 'data-streaming', 'data-composer-stop', 'role', 'aria-modal', 'readonly', 'disabled',
          'hidden', 'inert', 'aria-hidden', 'aria-disabled', 'contenteditable', 'style', 'class', 'data-phase', 'data-content-phase',
          'data-conversation-session', 'data-conversation-content', 'data-composer-input', 'data-lexical-ghost-text',
          'data-has-draft', 'data-composer-draft', 'data-approval-panel', 'data-side-panel-focus-scope', 'data-sidebar-chat', 'data-testid'],
      } },
    ], (records) => {
      if (records.every(record => this.isOverlayMutation(record)
        || record.attributeName === 'style' && (record.target as Element).localName === 'canvas')) return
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
    this.sessionCache.clear()
    this.dismissedFingerprints.clear()
    this.observation?.unsubscribe()
    this.observation = null
    this.composing = null
    if (!this.attached) return
    this.doc.removeEventListener('keydown', this.onKeyDownCapture, true)
    this.doc.removeEventListener('input', this.onComposerInput, true)
    this.doc.removeEventListener('beforeinput', this.onComposerBeforeEdit, true)
    this.doc.removeEventListener('paste', this.onComposerBeforeEdit, true)
    this.doc.removeEventListener('cut', this.onComposerBeforeEdit, true)
    this.doc.removeEventListener('compositionstart', this.onCompositionStart, true)
    this.doc.removeEventListener('compositionend', this.onCompositionEnd, true)
    this.doc.removeEventListener('visibilitychange', this.onVisibilityChange)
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
    if (!this.isCurrentSuggestion()) {
      this.hideOverlay()
      this.scheduleSettle()
      return false
    }
    const { context, text } = suggestion
    this.cancelTimersAndRequests()
    this.hideOverlay()
    const input = context.composer
    if (findComposerInput(this.doc) === input) return applyDraftToComposer(text, this.doc, true)

    // A cached pane can precede the selected editor. The shared bridge re-queries the
    // whole document, so in this case address the native draft event and edit directly.
    input.focus()
    if (this.doc.activeElement !== input || !this.sameContext(context, this.readContext())) return false
    input.dispatchEvent(new CustomEvent('dsh:prism:apply-draft', { detail: { text } }))
    if ((input instanceof HTMLTextAreaElement ? input.value : input.textContent) === text) return true
    if (this.doc.activeElement !== input || !this.sameContext(context, this.readContext())) return false
    // oxlint-disable-next-line typescript/no-deprecated -- preserve native Lexical input and undo ownership.
    return typeof this.doc.execCommand === 'function' && this.doc.execCommand('insertText', false, text)
  }

  /** Dismiss the active suggestion and remember its turn fingerprint so it stays hidden. */
  dismissCurrent(): void {
    const suggestion = this.activeSuggestion
    if (suggestion && this.sameContext(suggestion.context, this.readContext())) {
      this.touchEntry(this.dismissedFingerprints, suggestion.context.sessionId, suggestion.context.fingerprint)
    }
    this.cancelTimersAndRequests()
    this.hideOverlay()
  }

  private scheduleSettle(): void {
    /* v8 ignore next -- only scheduled while enabled */
    if (!this.enabled || this.doc.hidden) return
    const context = this.readContext()
    if (this.request && !this.sameContext(this.request.context, context)) this.cancelRequest()
    if (this.activeSuggestion) {
      if (this.sameContext(this.activeSuggestion.context, context) && this.overlayEl?.isConnected
        && this.overlayEl.parentElement === context?.composer.parentElement) return
      this.hideOverlay()
      this.cancelSettle()
    }
    // Keep the deadline (or a completed sample) through unrelated animation and sidebar updates.
    if (this.settleContext && this.sameContext(this.settleContext, context)) return
    this.cancelSettle()
    if (!context || this.request !== null) return
    this.settleContext = context
    this.settleTimer = this.win.setTimeout(() => {
      this.settleTimer = null
      if (!this.sameContext(context, this.readContext())) {
        this.scheduleSettle()
        return
      }
      void this.evaluateAndSuggest(context)
    }, SETTLE_DELAY_MS)
  }

  private cancelSettle(): void {
    this.settleContext = null
    if (this.settleTimer !== null) {
      this.win.clearTimeout(this.settleTimer)
      this.settleTimer = null
    }
  }

  private cancelTimersAndRequests(): void {
    this.cancelSettle()
    this.cancelRequest()
  }

  private cancelRequest(): void {
    const request = this.request
    this.request = null
    request?.controller.abort()
  }

  private resolveComposer(sessionId: string): { input: HTMLElement; scope: Document | HTMLElement } | undefined {
    const roots = [...this.doc.querySelectorAll<HTMLElement>('[data-conversation-content]')]
      .filter(root => !root.closest(EXCLUDED_PANE_SELECTOR))
    const active = roots.filter(root => !root.closest(HIDDEN_SELECTOR)
      && (!root.hasAttribute('data-conversation-session') || root.dataset.conversationSession === sessionId))
    if (roots.length && active.length !== 1) return undefined
    const scope = active[0]
    if (scope?.hasAttribute('data-conversation-session') || scope?.hasAttribute('data-content-phase')) {
      // Never fall back to a document-wide textarea during native navigation or hydration.
      if (scope.dataset.contentPhase !== 'active') return undefined
      const selector = scope.querySelector('[data-composer-input]')
        ? '[data-composer-input][contenteditable="true"], textarea[data-composer-input]'
        : '[data-composer-card] textarea, [data-composer-root] textarea'
      const candidates = [...scope.querySelectorAll<HTMLElement>(selector)]
        .filter(el => el.closest('[data-conversation-content]') === scope && !el.closest(EXCLUDED_PANE_SELECTOR) && this.isVisible(el))
      const input = candidates[0]
      return input && candidates.length === 1 ? { input, scope } : undefined
    }
    // Earlier hosts put a marked composer next to the transcript, sometimes without a conversation wrapper.
    const input = findComposerInput(this.doc)
    if (!input || !input.closest('[data-composer-root], [data-composer-card], [data-testid="composer-input"], [data-composer-input], textarea[data-prism-composer]')
      || input.closest(EXCLUDED_PANE_SELECTOR) || !this.isVisible(input)) return undefined
    return { input, scope: scope ?? this.doc }
  }

  private shouldAutoHide(input: HTMLElement, scope: Document | HTMLElement): boolean {
    if (this.composing || this.isStreaming()) return true
    if ([...this.doc.querySelectorAll<HTMLElement>(BLOCKING_UI_SELECTOR)].some(el => this.isVisible(el))) return true
    if (input.closest('[aria-disabled="true"], [contenteditable="false"]') || input.matches(':disabled, [readonly]')) return true
    if ([...this.doc.querySelectorAll<HTMLElement>('[data-has-draft="true"], [data-composer-draft="true"], [data-composer-stop]')]
      .some(el => !el.closest(EXCLUDED_PANE_SELECTOR) && (el.closest('[data-conversation-content]') ?? scope) === scope && this.isVisible(el))) return true
    // A contenteditable composer reports its draft through textContent, not value.
    const draft = input.tagName === 'TEXTAREA' ? (input as HTMLTextAreaElement).value : input.textContent
    if (draft.trim().length > 0) return true
    if (input.querySelector('[data-lexical-ghost-text], .lexical-ghost-text')) return true
    return false
  }

  private readContext(): SuggestionContext | undefined {
    if (!this.enabled) return undefined
    const sessionId = this.getSessionId()
    const owner = sessionId ? this.resolveComposer(sessionId) : undefined
    if (this.composing && (!this.composing.input.isConnected || (owner && this.composing.input !== owner.input)
      || this.composing.sessionId !== sessionId)) {
      this.composing = null
    }
    if (!sessionId || !owner || this.shouldAutoHide(owner.input, owner.scope)) return undefined
    const turns = this.collectRecentTurns ? this.collectRecentTurns() : this.readDomTurns(owner.scope)
    if (turns.length === 0) return undefined
    return { sessionId, composer: owner.input, localeCode: this.localeCode, turns, fingerprint: JSON.stringify(turns) }
  }

  private sameContext(expected: SuggestionContext, current: SuggestionContext | undefined): boolean {
    return current !== undefined && expected.sessionId === current.sessionId
      && expected.composer === current.composer && expected.localeCode === current.localeCode && expected.fingerprint === current.fingerprint
  }

  private isCurrentSuggestion(): boolean {
    const suggestion = this.activeSuggestion
    return suggestion !== null && this.overlayEl?.isConnected === true && suggestion.expiresAt > Date.now()
      && this.sameContext(suggestion.context, this.readContext())
  }

  private isVisible(el: HTMLElement, allowTextSlot = false): boolean {
    if (!el.isConnected || el.closest(HIDDEN_SELECTOR)) return false
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      if (node.style.display === 'none' || node.style.visibility === 'hidden' || node.style.opacity === '0') return false
    }
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility()) {
      // Harness wraps Markdown and user bubbles in boxless native slots.
      // checkVisibility() is false for the slot even when its children paint.
      // Traverse only transcript slots; controls must own a visible box.
      if (!allowTextSlot) return false
      const style = this.win.getComputedStyle(el)
      return style.display === 'contents' && style.visibility !== 'hidden' && style.opacity !== '0'
        && (!el.parentElement || this.isVisible(el.parentElement, true))
    }
    return true
  }

  private composerTarget(target: EventTarget | null): HTMLElement | undefined {
    const sessionId = this.getSessionId()
    const input = sessionId ? this.resolveComposer(sessionId)?.input : undefined
    return target && 'nodeType' in target && input?.contains(target as Node) ? input : undefined
  }

  private isShortcutTarget(target: EventTarget | null, input: HTMLElement): boolean {
    return target === null || target === this.doc || target === this.doc.body || target === this.doc.documentElement
      || ('nodeType' in target && (input.contains(target as Node) || this.overlayEl?.contains(target as Node) === true))
  }

  private touchEntry<T>(map: Map<string, T>, key: string, value: T): void {
    map.delete(key)
    map.set(key, value)
    while (map.size > MAX_SESSION_ENTRIES) map.delete(map.keys().next().value!)
  }

  private async evaluateAndSuggest(context: SuggestionContext): Promise<void> {
    const { sessionId, fingerprint, localeCode, turns } = context
    if (this.dismissedFingerprints.get(sessionId) === fingerprint) {
      return
    }

    const now = Date.now()
    const cached = this.sessionCache.get(sessionId)
    if (cached && cached.localeCode === localeCode && cached.fingerprint === fingerprint && cached.expiresAt > now) {
      this.touchEntry(this.sessionCache, sessionId, cached)
      this.showOverlay(context, cached.text, cached.expiresAt)
      return
    }

    this.cancelRequest()
    const request = { context, controller: new AbortController(), requestId: createSuggesterRequestId() }
    this.request = request
    try {
      const response = await callPrismApi<{ ok?: boolean; suggestion?: string; requestId?: unknown }>('/prism-api/suggester/rpc', {
        method: 'POST',
        body: {
          action: 'suggest',
          sessionId,
          turns,
          locale: localeCode,
          requestId: request.requestId,
          automatic: true,
        },
        signal: request.controller.signal,
        doc: this.doc,
      })
      if (this.request !== request || request.controller.signal.aborted || !this.sameContext(context, this.readContext())) return
      if (response.requestId !== undefined
        && normalizeSuggesterRequestId(response.requestId) !== request.requestId) return
      const text = response.ok === false || typeof response.suggestion !== 'string' ? '' : response.suggestion.trim()
      if (!text) return
      const expiresAt = Date.now() + this.ttlMinutes * 60_000
      this.touchEntry(this.sessionCache, sessionId, {
        text,
        fingerprint,
        localeCode,
        expiresAt,
      })
      this.showOverlay(context, text, expiresAt)
    } catch {
      /* ignore aborted or unavailable suggester requests */
    } finally {
      if (this.request === request) {
        this.request = null
        if (!this.sameContext(context, this.readContext())) this.scheduleSettle()
      }
    }
  }

  private readDomTurns(scope: Document | HTMLElement): Array<{ role: 'user' | 'assistant'; text: string }> {
    const rawNodes = Array.from(scope.querySelectorAll<HTMLElement>(
      '[data-user-message], [data-assistant-markdown], [data-message-id], [data-chat-group-part="response"]',
    )).filter(el => (el.closest('[data-conversation-content]') ?? this.doc) === scope
      && !el.closest(EXCLUDED_PANE_SELECTOR) && this.isVisible(el, true))
    const nodes = rawNodes.filter(el => !rawNodes.some(other => other !== el && el.contains(other)))
    const turns = nodes.slice(-6).map((el) => {
      const role: 'user' | 'assistant' =
        el.hasAttribute('data-user-message') || el.getAttribute('data-message-role') === 'user'
          ? 'user'
          : 'assistant'
      const textHost = el.hasAttribute('data-user-message')
        ? (el.querySelector<HTMLElement>('[data-user-bubble], [data-message-bubble]') ?? el)
        : el
      const cleanText = (node: Node): string => {
        if (node.nodeType === 3) return node.textContent ?? ''
        if (node.nodeType !== 1) return ''
        const element = node as HTMLElement
        if (element.matches('button, [role="button"], script, style, svg, [data-reasoning-content], [data-turn-process], .ag-prism-thought-overlay')
          || element.matches(EXCLUDED_PANE_SELECTOR) || !this.isVisible(element, true)) return ''
        if (element.tagName === 'BR') return '\n'
        const text = [...element.childNodes].map(cleanText).join('')
        return /^(P|DIV|LI|PRE|BLOCKQUOTE|SECTION|ARTICLE|H[1-6])$/.test(element.tagName) ? text + '\n' : text
      }
      return { role, text: cleanText(textHost).trim().slice(-2200) }
    }).filter(t => t.text.length > 0)
    // DOM-backed auto sampling requires a completed assistant tail. An injected turn
    // collector remains responsible for the native store's completion semantics.
    return turns.at(-1)?.role === 'assistant' ? turns : []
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

  private showOverlay(context: SuggestionContext, text: string, expiresAt: number): void {
    const input = context.composer
    /* v8 ignore next -- composer input in document always has parentElement */
    const parent = input.parentElement ?? this.doc.body
    this.activeSuggestion = { context, text, expiresAt }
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
    overlay.setAttribute('data-ag-prism-root', '')
    overlay.setAttribute('data-ag-prism-suggester-owned', '1')
    overlay.setAttribute('translate', 'no')
    overlay.setAttribute('data-no-translate', 'true')
    overlay.setAttribute('data-ag-localization-skip', 'true')
    overlay.setAttribute('data-agy-no-translate', 'true')
    overlay.setAttribute('data-antigravity-zh-skip', '1')
    overlay.setAttribute('data-ag-no-i18n', '')

    const textSpan = this.doc.createElement('span')
    textSpan.className = 'ag-prism-ghost-text'
    textSpan.textContent = text
    overlay.appendChild(textSpan)

    const acceptBtn = this.doc.createElement('button')
    acceptBtn.type = 'button'
    acceptBtn.className = 'ag-prism-ghost-accept'
    acceptBtn.setAttribute('data-testid', 'prism-ghost-accept-btn')
    acceptBtn.textContent = hint
    acceptBtn.setAttribute('aria-label', hint)
    acceptBtn.tabIndex = -1
    acceptBtn.addEventListener('pointerdown', ev => ev.preventDefault())
    acceptBtn.addEventListener('mousedown', ev => ev.preventDefault())
    acceptBtn.addEventListener('click', (ev) => {
      ev.preventDefault()
      ev.stopPropagation()
      if (this.overlayEl !== overlay || !overlay.isConnected) return
      this.acceptSuggestion()
    })
    overlay.appendChild(acceptBtn)

    this.ownedOverlays.add(overlay)
    parent.appendChild(overlay)
    this.overlayEl = overlay
    this.expiryTimer = this.win.setTimeout(() => {
      this.expiryTimer = null
      const cached = this.sessionCache.get(context.sessionId)
      if (cached && cached.expiresAt <= Date.now()) this.sessionCache.delete(context.sessionId)
      this.hideOverlay()
    }, Math.max(0, expiresAt - Date.now()))
  }

  private hideOverlayDomOnly(): void {
    if (this.expiryTimer !== null) this.win.clearTimeout(this.expiryTimer)
    this.expiryTimer = null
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
