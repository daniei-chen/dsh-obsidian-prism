/** Small owner for independent, cancellable native adaptation chunks. */
import type { PrismSettings } from '../../shared/schema.ts'
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import type { TelemetryContextPressure } from './telemetry-core.ts'
import { ConditionalController } from './conditional-controller.ts'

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
  hasCommand?: (name: string) => boolean
  restart: (prompt: string) => void
  settings: PrismSettings
  locale: PrismLocaleCode
  factories?: Partial<Record<NativeFeatureName, NativeFeatureFactory>>
  loadFeature?: (name: NativeFeatureName) => Promise<{ create: NativeFeatureFactory }>
  onError?: (error: unknown) => void
}

export interface NativeFeatureConfig extends NativeAdaptationOptions {
  enabled: boolean
  allowReturnFocus?: (element: HTMLElement | null, ms: number) => void
}
export interface NativeFeatureController {
  configure(config: NativeFeatureConfig): void
  refresh?(structural: boolean): void
  allowReturnFocus?(element: HTMLElement | null, ms: number): void
  destroy(): void
}
export type NativeFeatureName = 'focus' | 'performance' | 'context' | 'prompt'
export type NativeFeatureFactory = (config: NativeFeatureConfig) => NativeFeatureController
const switches = { focus: 'strictInputFocus', performance: 'hostPerf', context: 'contextGuard', prompt: 'promptEnhancer' } as const

export class NativeAdaptation {
  private readonly features = new Map<NativeFeatureName, ConditionalController<NativeFeatureConfig, NativeFeatureController>>()
  private destroyed = false
  private refreshTimer: ReturnType<typeof setTimeout> | undefined
  private refreshStructure = false
  constructor(options: NativeAdaptationOptions) {
    for (const name of Object.keys(switches) as NativeFeatureName[]) {
      const initial: NativeFeatureConfig = { ...options, enabled: false,
        allowReturnFocus: (element, ms) => this.features.get('focus')?.current?.allowReturnFocus?.(element, ms) }
      const factory = options.factories?.[name] ?? { load: async () => {
        if (!options.loadFeature) throw new Error(`No native feature loader for ${name}`)
        const module = await options.loadFeature(name)
        return (module as { create: NativeFeatureFactory }).create
      } }
      this.features.set(name, new ConditionalController(initial, factory, { onLoadError: options.onError }))
    }
    this.configure(options.settings, options.locale)
  }
  configure(settings: PrismSettings, locale: PrismLocaleCode): void {
    if (this.destroyed) return
    for (const [name, controller] of this.features) controller.configure({ settings, locale, enabled: settings.enabled && settings[switches[name]] === 'on' })
  }
  refresh(structural = true): void {
    if (this.destroyed) return
    this.refreshStructure ||= structural
    if (this.refreshTimer) return
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = undefined
      if (this.destroyed) return
      for (const controller of this.features.values()) controller.current?.refresh?.(this.refreshStructure)
      this.refreshStructure = false
    }, 80)
  }
  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    clearTimeout(this.refreshTimer)
    for (const controller of this.features.values()) controller.destroy()
    this.features.clear()
  }
}
