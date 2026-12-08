/** Load only the original focus guard when that switch is enabled. */
import strict from '../runtime/adaptation-upstream/strict-input-focus.cjs'
import type { NativeFeatureConfig, NativeFeatureController } from '../runtime/native-adaptation.ts'
export function create(config: NativeFeatureConfig): NativeFeatureController {
  const focus = strict.mountStrictInputFocus({ doc: config.doc, win: config.win })
  return { configure() {}, allowReturnFocus: (element, ms) => focus.allowReturnFocus(element, ms), destroy: () => focus.destroy() }
}
