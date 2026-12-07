/** Retained upstream safety/interaction controllers with native session and input ownership. */
import strict from './adaptation-upstream/strict-input-focus.cjs'
import perf from './adaptation-upstream/host-perf-accelerator.cjs'
import media from './adaptation-upstream/host-media-reclaim.cjs'
import guard from './adaptation-upstream/context-guard-client.cjs'
import './adaptation-upstream/context-guard-i18n.cjs'
import './adaptation-upstream/context-guard-shield.cjs'
import enhancer from './adaptation-upstream/prompt-enhancer-client.cjs'
import './adaptation-upstream/prompt-enhancer-panel.cjs'
import './adaptation-upstream/prompt-enhancer-i18n.cjs'
import type { PrismSettings } from '../../shared/schema.ts'
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import { callPrismApi, findComposerInput } from './prism-api.ts'
import { readContextPressure, type TelemetryContextPressure } from './telemetry-core.ts'
import { createNativePerformanceDomBus } from './native-performance-dom.ts'

export interface NativeDraftContext {
  sessionId: string
  running: boolean
  awaitingInput?: boolean
  input: { draft: string; phase: string; attachmentIds: readonly unknown[]; occurrences: readonly unknown[] }
  inputActions: { setDraft(text: string): void; submit(): void }
  pressure?: TelemetryContextPressure
}
export interface NativeAdaptationOptions {
  doc: Document
  win: Window
  read: () => NativeDraftContext | undefined
  restart: (prompt: string) => void
  settings: PrismSettings
  locale: PrismLocaleCode
}

export class NativeAdaptation {
  private settings: PrismSettings
  private locale: PrismLocaleCode
  private focus: ReturnType<typeof strict.mountStrictInputFocus> | undefined
  private performance: ReturnType<typeof perf.mountHostPerfAccelerator> | undefined
  private media: ReturnType<typeof media.mountHostMediaReclaim> | undefined
  private performanceDom: ReturnType<typeof createNativePerformanceDomBus> | undefined
  private context: ReturnType<typeof guard.createContextGuardController> | undefined
  private prompt: ReturnType<typeof enhancer.createRuntime> | undefined
  private readonly pending = new Set<AbortController>()
  private destroyed = false
  private refreshTimer: ReturnType<typeof setTimeout> | undefined
  private refreshStructure = false
  private readonly refreshPrompt = () => { void this.prompt?.refresh() }
  constructor(private readonly options: NativeAdaptationOptions) {
    this.settings = options.settings; this.locale = options.locale
    options.win.addEventListener('dsh:prism:enhancer-changed', this.refreshPrompt)
    this.configure(options.settings, options.locale)
  }
  private blocker = () => {
    const state = this.options.read()
    if (!state) return 'session-not-ready'
    if (state.running || state.input.phase !== 'plain') return 'streaming'
    if (state.input.draft.trim() || state.input.attachmentIds.length || state.input.occurrences.length) return 'draft-present'
    if (state.awaitingInput) return 'pending-approval'
    if (this.options.doc.querySelector('[role="dialog"], [data-permission-request], [data-interaction-pending], [data-testid="permission-takeover"]')) return 'pending-approval'
    return ''
  }
  private fraction = () => {
    const { usedTokens, maxTokens } = readContextPressure(this.options.read()?.pressure)
    return usedTokens !== null && maxTokens !== null ? usedTokens / maxTokens : undefined
  }
  configure(settings: PrismSettings, locale: PrismLocaleCode): void {
    if (this.destroyed) return
    this.settings = settings; this.locale = locale
    const { doc, win } = this.options
    if (settings.enabled && settings.strictInputFocus === 'on') this.focus ??= strict.mountStrictInputFocus({ doc, win })
    else { this.focus?.destroy(); this.focus = undefined }
    if (settings.enabled && settings.hostPerf === 'on') {
      const domBus = this.performanceDom ??= createNativePerformanceDomBus(doc, win)
      if (this.performance) this.performance.sync(settings)
      else this.performance = perf.mountHostPerfAccelerator({ doc, root: win, config: settings, domBus,
        isStreaming: () => this.options.read()?.running === true })
      this.media ??= media.mountHostMediaReclaim({ doc, root: win, config: settings, domBus })
    } else {
      this.performance?.destroy(); this.performance = undefined; this.media?.destroy(); this.media = undefined
      this.performanceDom?.dispose(); this.performanceDom = undefined
    }
    if (settings.enabled && settings.contextGuard === 'on') {
      this.context ??= guard.createContextGuardController({ doc, win, lang: locale, compactThreshold: settings.compactThreshold,
        getSessionId: () => this.options.read()?.sessionId || 'native-unavailable', authoritativeSnapshot: true,
        findComposer: () => findComposerInput(doc), readDraft: () => this.options.read()?.input.draft || '',
        getSafetyBlocker: this.blocker, canCompact: () => this.fraction() !== undefined && !this.blocker(),
        getContextSnapshot: () => { const fraction = this.fraction(), state = this.options.read(); return fraction === undefined || !state ? null : {
          cascadeId: state.sessionId, usedFraction: fraction, streaming: state.running, draft: state.input.draft, pendingApproval: Boolean(this.blocker()) } },
        // The original countdown uses the native submit plane; no synthetic keystrokes or DOM text writes.
        writeComposer: (text, { allowEmptyOnly }) => {
          const state = this.options.read(), editor = findComposerInput(doc)
          if (!state || !editor || allowEmptyOnly && this.blocker()) return { ok: false, reason: 'draft-present' }
          if (text !== '/compact') state.inputActions.setDraft(text)
          return { ok: true, editor }
        },
        onSubmitCompact: () => {
          if (this.blocker() || this.fraction() === undefined) return
          const state = this.options.read()!
          state.inputActions.setDraft('/compact'); state.inputActions.submit()
        },
        onNavigateNewConversation: ({ prompt }) => this.options.restart(prompt),
      })
      this.context.sync({ enabled: true, compactThreshold: settings.compactThreshold, lang: locale })
    } else { this.context?.destroy(); this.context = undefined }
    if (settings.enabled && settings.promptEnhancer === 'on') {
      if (!this.prompt) {
        this.prompt = enhancer.createRuntime({ doc, win, config: { enabled: true, lang: locale },
          getSessionId: () => this.options.read()?.sessionId || 'native-unavailable',
          readDraft: () => this.options.read()?.input.draft || '',
          canEnhance: () => { const state = this.options.read(); return Boolean(state && !state.running && state.input.phase === 'plain' && !state.input.occurrences.length) },
          unavailableMessage: locale.startsWith('zh') ? '请先完成当前操作；含引用的草稿会原样保留。' : 'Finish the current operation first; referenced drafts are preserved.',
          writeDraft: (_editor, text) => {
            const state = this.options.read()
            if (!state || state.running || state.input.phase !== 'plain' || state.input.occurrences.length) return false
            this.focus?.allowReturnFocus(findComposerInput(doc), 500)
            state.inputActions.setDraft(text)
            return true
          },
          call: (action, payload) => this.call(action, payload),
        })
        void this.prompt.refresh()
      }
      this.prompt.applyConfig({ enabled: true, lang: locale })
    } else { this.prompt?.destroy(); this.prompt = undefined; for (const request of this.pending) request.abort() }
  }
  private async call(action: string, payload: Record<string, unknown>) {
    const request = new AbortController(); this.pending.add(request)
    try {
      const body = { ...payload }
      if (action === 'enhance') {
        const latest = await callPrismApi<{ config: Record<string, unknown> }>('/prism-api/enhancer/rpc', { body: { action: 'get-config' }, signal: request.signal })
        Object.assign(body, latest.config)
        if (latest.config.includeRecentContext) body.recentContext = [...this.options.doc.querySelectorAll('[data-chat-flow-kind="user"], [data-chat-flow-kind="assistant"]')]
          .filter(turn => !turn.closest('[data-step-process-body], [hidden]')).slice(-Number(latest.config.recentContextCount || 1) * 2)
          .map(turn => ({ role: turn.getAttribute('data-chat-flow-kind') === 'user' ? 'user' : 'assistant',
            text: (turn.querySelector('[data-message-bubble]') || turn).textContent }))
      }
      return await callPrismApi('/prism-api/enhancer/rpc', { body: { action, params: body }, signal: request.signal })
    } catch { return { ok: false, reason: 'request-failed', error: this.locale.startsWith('zh') ? '操作未完成，草稿已保留。' : 'The operation did not finish; your draft was preserved.' } }
    finally { this.pending.delete(request) }
  }
  refresh(structural = true): void {
    if (this.destroyed) return
    this.refreshStructure ||= structural
    if (this.refreshTimer) return
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = undefined
      if (!this.destroyed) {
        if (this.refreshStructure) { this.prompt?.sync(); this.performance?.scanNow(); this.media?.scanNow() }
        this.refreshStructure = false
        void this.context?.evaluateNow()
      }
    }, 80)
  }
  destroy(): void {
    this.destroyed = true; this.focus?.destroy(); this.performance?.destroy(); this.media?.destroy(); this.context?.destroy(); this.prompt?.destroy()
    this.performanceDom?.dispose(); this.performanceDom = undefined
    clearTimeout(this.refreshTimer)
    for (const request of this.pending) request.abort(); this.pending.clear()
    this.options.win.removeEventListener('dsh:prism:enhancer-changed', this.refreshPrompt)
  }
}
