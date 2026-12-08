import originalBridge from './periodic-upstream/host-bridge.cjs'
import type { ModelBridgeGroup } from './effort-slider.ts'
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import { readNativePeriodicTelemetry } from './periodic-telemetry.ts'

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
  sessionId?: string
  getLocale?: () => PrismLocaleCode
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
  const offline = () => ({ available: false, reason: 'offline', usedTokens: null, maxTokens: null, pct: null,
    kvCacheRate: null, pulsePoints: null, usedLabel: '—', maxLabel: '—', freeLabel: '—', ratio: null,
    percentText: '—', cacheText: '—', tpsText: '—', healthLevel: 'offline', pulse: null })
  const compactTokens = (value: number) => value >= 1_000_000
    ? (value / 1_000_000).toFixed(1).replace(/\.0$/u, '') + 'M'
    : value >= 1_000 ? (Math.round(value / 100) / 10).toFixed(1).replace(/\.0$/u, '') + 'k'
      : String(Math.round(value))
  const readTelemetry = () => {
    const snapshot = readNativePeriodicTelemetry(win, options.sessionId)
    const used = snapshot?.usedTokens, max = snapshot?.maxTokens
    if (typeof used !== 'number' || typeof max !== 'number' || max <= 0) return offline()
    const usedTokens = Math.min(max, Math.max(0, Math.round(used)))
    const maxTokens = Math.round(max)
    const ratio = Math.max(0, Math.min(1, usedTokens / maxTokens))
    const cache = snapshot.cacheHitRate, tps = snapshot.tps
    const pct = Math.round(ratio * 1000) / 10
    return { available: true, reason: 'live', usedTokens, maxTokens, pct,
      kvCacheRate: cache === null ? null : Math.round(cache * 1000) / 10,
      pulsePoints: null, usedLabel: compactTokens(usedTokens), maxLabel: compactTokens(maxTokens),
      freeLabel: compactTokens(Math.max(0, maxTokens - usedTokens)), ratio, percentText: pct.toFixed(1) + '%',
      cacheText: cache === null ? '—' : Math.round(cache * 100) + '%',
      tpsText: tps === null ? '—' : Math.round(tps) + ' tok/s',
      healthLevel: ratio > 0.78 ? 'warn' : 'ok', pulse: null }
  }
  const trigger = () => [...doc.querySelectorAll<HTMLButtonElement>('[data-composer-card] button[aria-haspopup="menu"]')]
    .find(button => button.querySelector('[data-provider-id][data-model-id]') || /选择模型|Select model/i.test(button.getAttribute('aria-label') ?? '')) ?? null
  const locked = (button?: HTMLButtonElement | null) => {
    const state = options.getState()
    return !state.groups.some(group => group.models.length) || Boolean(button?.disabled && state.pending === null)
  }
  const bridge = { ...originalBridge,
    readLocale: () => options.getLocale?.() ?? 'en',
    readHostModelContext: () => periodicNativeContext(options),
    readCleanButtonLabel: (button: HTMLElement | null) => button?.textContent?.trim() ?? '',
    collectVisibleModelTriggerButtons: () => { const button = trigger(); return button && button.getClientRects().length ? [button] : [] },
    findFallbackModelTrigger: trigger,
    matchModelTriggerButton: () => null,
    isModelTriggerLocked: locked,
    readHostContextTelemetry: readTelemetry,
    setHoldTooltipSuppression: () => {}, setOpenTooltipSuppression: () => {},
  }
  return { doc, win, bridge, trigger, locked }
}
