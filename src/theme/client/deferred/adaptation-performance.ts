/** The performance/media pair shares one private DOM observer and no safety/enhancer payload. */
import perf from '../runtime/adaptation-upstream/host-perf-accelerator.cjs'
import media from '../runtime/adaptation-upstream/host-media-reclaim.cjs'
import { createNativePerformanceDomBus } from '../runtime/native-performance-dom.ts'
import type { NativeFeatureConfig, NativeFeatureController } from '../runtime/native-adaptation.ts'
export function create(config: NativeFeatureConfig): NativeFeatureController {
  const { doc, win } = config
  const isStreaming = () => config.read()?.running === true
  const domBus = createNativePerformanceDomBus(doc, isStreaming)
  const performance = perf.mountHostPerfAccelerator({ doc, root: win, config: config.settings, domBus, isStreaming })
  const reclaim = media.mountHostMediaReclaim({ doc, root: win, config: config.settings, domBus })
  return {
    configure: next => { performance.sync(next.settings); reclaim.sync(next.settings) },
    refresh: structural => { if (structural) { performance.scanNow(); reclaim.scanNow() } },
    destroy() { performance.destroy(); reclaim.destroy(); domBus.dispose() },
  }
}
