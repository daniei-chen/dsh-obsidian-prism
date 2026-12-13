/** Only an explicit Enhance or Retry may start an enhancer operation. */
import enhancer from '../runtime/adaptation-upstream/prompt-enhancer-client.cjs'
import { callPrismApi } from '../runtime/prism-api.ts'
import type { NativeFeatureConfig, NativeFeatureController } from '../runtime/native-adaptation.ts'

export function create(config: NativeFeatureConfig): NativeFeatureController {
  const { doc, win } = config
  const options = () => ({ enabled: config.enabled, lang: config.locale })
  const controller = enhancer.createRuntime({
    doc, win, config: options(), read: () => config.read(),
    allowReturnFocus: (editor: HTMLElement, ms: number) => config.allowReturnFocus?.(editor, ms),
    rpc: (action: 'get-config' | 'enhance', params: Record<string, unknown> | undefined, signal: AbortSignal) =>
      callPrismApi('/prism-api/enhancer/rpc', { doc, body: { action, params }, signal }),
  })
  return {
    configure(next) { config = next; controller.applyConfig(options()) },
    refresh: controller.sync,
    destroy: controller.destroy,
  }
}
