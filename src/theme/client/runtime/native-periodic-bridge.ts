import originalBridge from './periodic-upstream/host-bridge.cjs'
import type { ModelBridgeGroup } from './effort-slider.ts'

export interface PeriodicSelection { provider: string; model: string; reasoningEffort?: string }
export interface PeriodicDirectory {
  current: PeriodicSelection | null
  groups: readonly ModelBridgeGroup[]
  pending: unknown
}
export interface NativePeriodicOptions {
  getState: () => PeriodicDirectory
  select: (selection: PeriodicSelection) => Promise<{ ok: boolean; error?: { message: string } }>
  onError: (error: unknown) => void
  doc?: Document
  win?: Window
}

export function periodicNativeContext(options: NativePeriodicOptions) {
  const state = options.getState()
  const modelOptions = state.groups.flatMap(group => group.models.flatMap(model => {
    const levels = model.reasoning?.efforts.length ? model.reasoning.efforts : [{ id: undefined, name: '' }]
    return levels.map(level => ({
      label: `${model.name} [${group.name}]${level.name ? ` (${level.name})` : ''}`,
      description: model.description ?? '',
      value: JSON.stringify([group.id, model.id, level.id ?? null]),
      nativeSelection: { provider: group.id, model: model.id, ...(level.id === undefined ? {} : { reasoningEffort: level.id }) },
    }))
  }))
  const selectedModel = modelOptions.find(option => {
    const selection = option.nativeSelection
    if (selection.provider !== state.current?.provider || selection.model !== state.current.model) return false
    const model = state.groups.find(group => group.id === selection.provider)?.models.find(model => model.id === selection.model)
    return selection.reasoningEffort === (state.current.reasoningEffort ?? model?.reasoning?.defaultEffort)
  }) ?? null
  return { modelOptions, selectedModel,
    unwrappedSetSelectedModel(option: { nativeSelection?: PeriodicSelection }) {
      const selection = option.nativeSelection
      if (!selection || options.getState().pending !== null || !modelOptions.some(candidate => candidate.nativeSelection === selection)) return
      void options.select(selection).then(result => {
        if (!result.ok) options.onError(new Error(result.error?.message ?? 'The host refused the model selection.'))
      }).catch(options.onError)
    },
  }
}

export function createNativePeriodicBridge(options: NativePeriodicOptions) {
  const doc = options.doc ?? document
  const win = options.win ?? window
  const trigger = () => [...doc.querySelectorAll<HTMLButtonElement>('[data-composer-card] button[aria-haspopup="menu"]')]
    .find(button => button.querySelector('[data-provider-id][data-model-id]') || /选择模型|Select model/i.test(button.getAttribute('aria-label') ?? '')) ?? null
  const locked = (button?: HTMLButtonElement | null) => {
    const state = options.getState()
    return !state.groups.some(group => group.models.length) || Boolean(button?.disabled && state.pending === null)
  }
  const bridge = { ...originalBridge,
    readHostModelContext: () => periodicNativeContext(options),
    readCleanButtonLabel: (button: HTMLElement | null) => button?.textContent?.trim() ?? '',
    collectVisibleModelTriggerButtons: () => { const button = trigger(); return button && button.getClientRects().length ? [button] : [] },
    findFallbackModelTrigger: trigger,
    matchModelTriggerButton: () => null,
    isModelTriggerLocked: locked,
    readHostContextTelemetry: () => ({ available: false, reason: 'offline', usedTokens: null, maxTokens: null, pct: null,
      kvCacheRate: null, pulsePoints: null, usedLabel: '—', maxLabel: '—', freeLabel: '—', ratio: null,
      percentText: '—', cacheText: '—', tpsText: '—', healthLevel: 'offline', pulse: null }),
    setHoldTooltipSuppression: () => {}, setOpenTooltipSuppression: () => {},
  }
  return { doc, win, bridge, trigger, locked }
}
