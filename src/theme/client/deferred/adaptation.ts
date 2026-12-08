import { NativeAdaptation, type NativeAdaptationOptions } from '../runtime/native-adaptation.ts'
import { loadDeferredFactory } from '../../../deferred.ts'
export function create(options: NativeAdaptationOptions) {
  return new NativeAdaptation({ ...options, loadFeature: name => loadDeferredFactory(`adaptation-${name}`) as ReturnType<NonNullable<NativeAdaptationOptions['loadFeature']>> })
}
