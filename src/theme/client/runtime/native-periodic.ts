/** Native catalog bridge for the retained GPL Prism periodic keyboard. No React internals or DOM-menu writes. */
import upstream from './periodic-upstream/periodic-picker.cjs'
import originalBridge from './periodic-upstream/host-bridge.cjs'
import './periodic-upstream/audio-fx.cjs'
import './periodic-upstream/bento-ui.cjs'
import './periodic-upstream/model-catalog.cjs'
import './periodic-upstream/keyboard-3d-gl.cjs'
import './periodic-upstream/pbr-grain-assets.cjs'
import './periodic-upstream/oled-cyber-screen.cjs'
import './periodic-upstream/orch-live-badge.cjs'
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

/** Flatten only advertised models and efforts; opaque native IDs never pass through label parsing. */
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
    // Upstream calls this synchronously; the native catalog remains the authority on completion/failure.
    unwrappedSetSelectedModel(option: { nativeSelection?: PeriodicSelection }) {
      const selection = option.nativeSelection
      if (!selection || options.getState().pending !== null || !modelOptions.some(candidate => candidate.nativeSelection === selection)) return
      void options.select(selection).then(result => {
        if (!result.ok) options.onError(new Error(result.error?.message ?? 'The host refused the model selection.'))
      }).catch(options.onError)
    },
  }
}

export function createNativePeriodicPicker(options: NativePeriodicOptions) {
  const doc = options.doc ?? document
  const win = options.win ?? window
  const trigger = () => [...doc.querySelectorAll<HTMLButtonElement>('[data-composer-card] button[aria-haspopup="menu"]')]
    .find(button => button.querySelector('[data-provider-id][data-model-id]') || /选择模型|Select model/i.test(button.getAttribute('aria-label') ?? '')) ?? null
  const locked = (button?: HTMLButtonElement | null) => {
    const state = options.getState()
    // Harness temporarily disables the trigger while saving a model or effort.
    // The catalog already serializes those writes; closing here would remove the
    // upstream effort controls immediately after the user selected a model.
    return !state.groups.some(group => group.models.length) || Boolean(button?.disabled && state.pending === null)
  }
  const bridge = { ...originalBridge,
    readHostModelContext: () => periodicNativeContext(options),
    readCleanButtonLabel: (button: HTMLElement | null) => button?.textContent?.trim() ?? '',
    collectVisibleModelTriggerButtons: () => { const button = trigger(); return button && button.getClientRects().length ? [button] : [] },
    findFallbackModelTrigger: trigger,
    matchModelTriggerButton: () => null, // The native adapter owns long-press/explicit entry and lifecycle.
    isModelTriggerLocked: locked,
    readHostContextTelemetry: () => ({ available: false, reason: 'offline', usedTokens: null, maxTokens: null, pct: null,
      kvCacheRate: null, pulsePoints: null, usedLabel: '—', maxLabel: '—', freeLabel: '—', ratio: null,
      percentText: '—', cacheText: '—', tpsText: '—', healthLevel: 'offline', pulse: null }),
    setHoldTooltipSuppression: () => {}, setOpenTooltipSuppression: () => {},
  }
  const controller = upstream.mountPeriodicPicker({ root: win, doc, hostBridge: bridge, mode: 'on', initialStageMode: 'fullscreen' })
  return {
    open() { const button = trigger(); if (!button || options.getState().pending !== null || locked(button)) return false; return controller.open(button) },
    destroy() { controller.destroy() },
    getStatus() { return controller.getStatus() },
  }
}
