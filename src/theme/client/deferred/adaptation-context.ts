/** Native input and real capacity facts for the isolated upstream context-guard chunk. */
import guard from '../runtime/adaptation-upstream/context-guard-client.cjs'
import { readContextPressure } from '../runtime/telemetry-core.ts'
import type { NativeDraftContext, NativeFeatureConfig, NativeFeatureController } from '../runtime/native-adaptation.ts'

function blocker(state: NativeDraftContext | undefined, cid: string, expected: string) {
  if (!state || !cid || state.sessionId !== cid) return 'session-not-ready'
  if (state.running || state.input.phase !== 'plain') return 'streaming'
  if (state.input.draft !== expected || state.input.attachmentIds.length || state.input.occurrences.length) return 'draft-present'
  if (state.awaitingInput) return 'pending-approval'
  return ''
}

function fraction(state: NativeDraftContext) {
  const { usedTokens, maxTokens } = readContextPressure(state.pressure)
  return usedTokens !== null && maxTokens !== null ? usedTokens / maxTokens : undefined
}

export function create(config: NativeFeatureConfig): NativeFeatureController {
  const { doc, win, read } = config
  const canCompact = (state: NativeDraftContext | undefined, cid: string, threshold: number, expected = '') => {
    if (!state || blocker(state, cid, expected)) return false
    if (config.hasCommand && config.hasCommand('compact') !== true) return false
    const ratio = fraction(state)
    return ratio !== undefined && Number.isFinite(ratio) && ratio >= threshold / 100
  }
  const controller = guard.createContextGuardController({
    doc, win, enabled: config.enabled, lang: config.locale, compactThreshold: config.settings.compactThreshold, onError: config.onError,
    getSessionId: () => read()?.sessionId,
    getInputOwner: () => read()?.inputActions,
    isStreaming: () => read()?.running === true,
    getSafetyBlocker: (cid: string, expected: string) => blocker(read(), cid, expected),
    canCompact: (cid: string, threshold: number) => canCompact(read(), cid, threshold),
    getContextSnapshot: ({ cascadeId }: { cascadeId: string }) => {
      const state = read()
      if (!state || state.sessionId !== cascadeId) return null
      return { cascadeId, usedFraction: fraction(state), streaming: state.running, pendingApproval: state.awaitingInput }
    },
    stageCompact: (cid: string, threshold: number, owner: NativeDraftContext['inputActions']) => {
      const state = read()
      if (!state || state.inputActions !== owner || !canCompact(state, cid, threshold)) return
      owner.setDraft('/compact')
      return () => {
        const live = read()
        if (live?.inputActions !== owner || !canCompact(live, cid, threshold, '/compact')) return false
        owner.submit()
        return true
      }
    },
    onNavigateNewConversation: (cid: string, draft: string, prompt: string, owner: NativeDraftContext['inputActions']) => {
      const state = read()
      if (!state || state.inputActions !== owner || blocker(state, cid, draft)) return
      // Hand off only once. Never save a brief or retry it into a later session.
      config.restart(prompt)
      const live = read()
      if (live?.inputActions === owner && !blocker(live, cid, draft)) owner.setDraft('')
    },
  })
  const configure = (next: NativeFeatureConfig) => {
    config = next
    controller.sync({ enabled: next.enabled, compactThreshold: next.settings.compactThreshold, lang: next.locale })
  }
  return { configure, refresh: () => { void controller.evaluateNow() }, destroy: () => controller.destroy() }
}
