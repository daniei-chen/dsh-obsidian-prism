/** Only an explicit Enhance or Retry may start an enhancer operation. */
import enhancer from '../runtime/adaptation-upstream/prompt-enhancer-client.cjs'
import { callPrismApi } from '../runtime/prism-api.ts'
import type { NativeFeatureConfig, NativeFeatureController } from '../runtime/native-adaptation.ts'

export function create(config: NativeFeatureConfig): NativeFeatureController {
  const { doc, win } = config
  const options = () => ({ enabled: config.enabled, lang: config.locale })
  // Pin the selection read by each Enhance/Retry, including a followed profile
  // whose endpoint can change without altering the enhancer's own settings.
  const revisions = new WeakMap<AbortSignal, { expectedRevision?: string; expectedBindingRevision?: string }>()
  const controller = enhancer.createRuntime({
    doc, win, config: options(), read: () => config.read(),
    allowReturnFocus: (editor: HTMLElement, ms: number) => config.allowReturnFocus?.(editor, ms),
    rpc: async (action: 'get-config' | 'enhance', params: Record<string, unknown> | undefined, signal: AbortSignal) => {
      if (action === 'get-config') {
        const result = await callPrismApi<{ ok: boolean; revision?: string; bindingRevision?: string }>(
          '/prism-api/enhancer/rpc', { doc, body: { action }, signal })
        if (result.ok) revisions.set(signal, { expectedRevision: result.revision, expectedBindingRevision: result.bindingRevision })
        return result
      }
      const expected = revisions.get(signal)
      revisions.delete(signal)
      return callPrismApi('/prism-api/enhancer/rpc', { doc, body: { action, params: { ...params, ...expected } }, signal })
    },
  })
  return {
    configure(next) { config = next; controller.applyConfig(options()) },
    refresh: controller.sync,
    destroy: controller.destroy,
  }
}
