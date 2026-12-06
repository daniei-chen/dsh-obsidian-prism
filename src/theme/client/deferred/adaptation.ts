import { NativeAdaptation, type NativeAdaptationOptions } from '../runtime/native-adaptation.ts'
export function create(options: NativeAdaptationOptions) { return new NativeAdaptation(options) }
