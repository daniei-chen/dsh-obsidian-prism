/** Native input and real capacity facts for the isolated upstream context-guard chunk. */
import guard from '../runtime/adaptation-upstream/context-guard-client.cjs'
import '../runtime/adaptation-upstream/context-guard-i18n.cjs'
import '../runtime/adaptation-upstream/context-guard-shield.cjs'
import { findComposerInput } from '../runtime/prism-api.ts'
import { readContextPressure } from '../runtime/telemetry-core.ts'
import type { NativeFeatureConfig, NativeFeatureController } from '../runtime/native-adaptation.ts'
export function create(config: NativeFeatureConfig): NativeFeatureController {
  const { doc, win, read } = config
  const blocker = () => {
    const state = read()
    if (!state) return 'session-not-ready'
    if (state.running || state.input.phase !== 'plain') return 'streaming'
    if (state.input.draft.trim() || state.input.attachmentIds.length || state.input.occurrences.length) return 'draft-present'
    if (state.awaitingInput || doc.querySelector('[role="dialog"], [data-permission-request], [data-interaction-pending], [data-testid="permission-takeover"]')) return 'pending-approval'
    return ''
  }
  const fraction = () => {
    const { usedTokens, maxTokens } = readContextPressure(read()?.pressure)
    return usedTokens !== null && maxTokens !== null ? usedTokens / maxTokens : undefined
  }
  const controller = guard.createContextGuardController({ doc, win, lang: config.locale, compactThreshold: config.settings.compactThreshold,
    getSessionId: () => read()?.sessionId || 'native-unavailable', authoritativeSnapshot: true,
    findComposer: () => findComposerInput(doc), readDraft: () => read()?.input.draft || '',
    getSafetyBlocker: blocker, canCompact: () => fraction() !== undefined && !blocker(),
    getContextSnapshot: () => { const ratio = fraction(), state = read(); return ratio === undefined || !state ? null : {
      cascadeId: state.sessionId, usedFraction: ratio, streaming: state.running, draft: state.input.draft, pendingApproval: Boolean(blocker()) } },
    writeComposer: (text, { allowEmptyOnly }) => {
      const state = read(), editor = findComposerInput(doc)
      if (!state || !editor || allowEmptyOnly && blocker()) return { ok: false, reason: 'draft-present' }
      if (text !== '/compact') state.inputActions.setDraft(text)
      return { ok: true, editor }
    },
    onSubmitCompact: () => {
      if (blocker() || fraction() === undefined) return
      const state = read()!
      state.inputActions.setDraft('/compact'); state.inputActions.submit()
    },
    onNavigateNewConversation: ({ prompt }) => config.restart(prompt),
  })
  const configure = (next: NativeFeatureConfig) => controller.sync({ enabled: true, compactThreshold: next.settings.compactThreshold, lang: next.locale })
  configure(config)
  return { configure, refresh: () => { void controller.evaluateNow() }, destroy: () => controller.destroy() }
}
