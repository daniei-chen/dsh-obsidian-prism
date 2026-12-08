/** Original prompt enhancement UI/protocol, downloaded only on explicit activation. */
import enhancer from '../runtime/adaptation-upstream/prompt-enhancer-client.cjs'
import '../runtime/adaptation-upstream/prompt-enhancer-panel.cjs'
import '../runtime/adaptation-upstream/prompt-enhancer-i18n.cjs'
import { callPrismApi, findComposerInput } from '../runtime/prism-api.ts'
import type { NativeFeatureConfig, NativeFeatureController } from '../runtime/native-adaptation.ts'
export function create(config: NativeFeatureConfig): NativeFeatureController {
  const { doc, win, read } = config
  let locale = config.locale
  const pending = new Set<AbortController>()
  const call = async (action: string, payload: Record<string, unknown>) => {
    const request = new AbortController(); pending.add(request)
    try {
      const body = { ...payload }
      if (action === 'enhance') {
        const latest = await callPrismApi<{ config: Record<string, unknown> }>('/prism-api/enhancer/rpc', { body: { action: 'get-config' }, signal: request.signal })
        Object.assign(body, latest.config)
        if (latest.config.includeRecentContext) body.recentContext = [...doc.querySelectorAll('[data-chat-flow-kind="user"], [data-chat-flow-kind="assistant"]')]
          .filter(turn => !turn.closest('[data-step-process-body], [hidden]')).slice(-Number(latest.config.recentContextCount || 1) * 2)
          .map(turn => ({ role: turn.getAttribute('data-chat-flow-kind') === 'user' ? 'user' : 'assistant', text: (turn.querySelector('[data-message-bubble]') || turn).textContent }))
      }
      return await callPrismApi('/prism-api/enhancer/rpc', { body: { action, params: body }, signal: request.signal })
    } catch { return { ok: false, reason: 'request-failed', error: locale.startsWith('zh') ? '操作未完成，草稿已保留。' : 'The operation did not finish; your draft was preserved.' } }
    finally { pending.delete(request) }
  }
  const controller = enhancer.createRuntime({ doc, win, config: { enabled: true, lang: locale },
    getSessionId: () => read()?.sessionId || 'native-unavailable', readDraft: () => read()?.input.draft || '',
    canEnhance: () => { const state = read(); return Boolean(state && !state.running && state.input.phase === 'plain' && !state.input.occurrences.length) },
    unavailableMessage: locale.startsWith('zh') ? '请先完成当前操作；含引用的草稿会原样保留。' : 'Finish the current operation first; referenced drafts are preserved.',
    writeDraft: (_editor, text) => {
      const state = read()
      if (!state || state.running || state.input.phase !== 'plain' || state.input.occurrences.length) return false
      config.allowReturnFocus?.(findComposerInput(doc), 500)
      state.inputActions.setDraft(text); return true
    }, call,
  })
  const refresh = () => { void controller.refresh() }
  win.addEventListener('dsh:prism:enhancer-changed', refresh)
  refresh()
  return {
    configure(next) { locale = next.locale; controller.applyConfig({ enabled: true, lang: locale }) },
    refresh: structural => { if (structural) controller.sync() },
    destroy() { win.removeEventListener('dsh:prism:enhancer-changed', refresh); controller.destroy(); for (const request of pending) request.abort(); pending.clear() },
  }
}
