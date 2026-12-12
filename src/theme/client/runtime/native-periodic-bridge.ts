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
  let saving = false
  const modelOptions = Object.freeze(state.groups.flatMap(group => group.models.flatMap(model => {
    const levels = model.reasoning?.efforts.length ? model.reasoning.efforts : [{ id: undefined, name: '' }]
    return levels.map(level => Object.freeze({
      label: `${model.name} [${group.name}]${level.name ? ` (${level.name})` : ''}`,
      nativeTitle: `${model.name} [${group.name}]`,
      nativeEffortLabel: level.name,
      nativeDefault: level.id === model.reasoning?.defaultEffort,
      description: model.description ?? '',
      value: JSON.stringify([group.id, model.id, level.id ?? null]),
      nativeSelection: Object.freeze({ provider: group.id, model: model.id, ...(level.id === undefined ? {} : { reasoningEffort: level.id }) }),
    }))
  })))
  const selectedModel = modelOptions.find(option => {
    const selection = option.nativeSelection
    if (selection.provider !== state.current?.provider || selection.model !== state.current.model) return false
    const model = state.groups.find(group => group.id === selection.provider)?.models.find(model => model.id === selection.model)
    return selection.reasoningEffort === (state.current.reasoningEffort ?? model?.reasoning?.defaultEffort)
  }) ?? null
  return { nativeOwned: true, conversationId: options.sessionId ?? '', modelOptions, selectedModel,
    catalogSignature: JSON.stringify(modelOptions),
    unwrappedSetSelectedModel(option: { nativeSelection?: PeriodicSelection }) {
      if (!modelOptions.includes(option as typeof modelOptions[number]) || saving) return false
      const selection = option.nativeSelection
      const live = options.getState()
      const model = live.groups.find(group => group.id === selection?.provider)?.models.find(model => model.id === selection?.model)
      if (!selection || live.pending !== null || !model) return false
      if (selection.reasoningEffort === undefined ? model.reasoning?.efforts.length : !model.reasoning?.efforts.some(level => level.id === selection.reasoningEffort)) return false
      if (live.current?.provider === selection.provider && live.current.model === selection.model
        && (live.current.reasoningEffort ?? model.reasoning?.defaultEffort) === selection.reasoningEffort) return false
      saving = true
      try {
        void Promise.resolve(options.select(selection)).then(result => {
          if (!result.ok) options.onError(new Error(result.error?.message ?? 'The host refused the model selection.'))
        }).catch(options.onError).finally(() => { saving = false })
      } catch (error) { saving = false; options.onError(error); return false }
      return true
    },
  }
}

export function createNativePeriodicBridge(options: NativePeriodicOptions) {
  const doc = options.doc ?? document
  const win = options.win ?? window
  let destroyed = false, saving = false
  let onSelectionSettled = () => {}
  const nativeOptions: NativePeriodicOptions = { ...options,
    getState: () => {
      const state = options.getState()
      return destroyed || saving || locked(trigger()) ? { ...state, pending: true } : state
    },
    onError: error => { if (!destroyed) options.onError(error) },
    select: async selection => {
      saving = true
      try { return await options.select(selection) }
      finally { saving = false; if (!destroyed) onSelectionSettled() }
    },
  }
  const offline = (reason = 'offline') => ({ available: false, reason, usedTokens: null, maxTokens: null, pct: null,
    kvCacheRate: null, pulsePoints: null, usedLabel: '—', maxLabel: '—', freeLabel: '—', ratio: null,
    percentText: '—', cacheText: '—', tpsText: '—', healthLevel: 'offline', pulse: null })
  const compactTokens = (value: number) => value >= 1_000_000
    ? (value / 1_000_000).toFixed(1).replace(/\.0$/u, '') + 'M'
    : value >= 1_000 ? (Math.round(value / 100) / 10).toFixed(1).replace(/\.0$/u, '') + 'k'
      : String(Math.round(value))
  const readTelemetry = () => {
    if (doc.documentElement.getAttribute('data-ag-cs-telemetry') === 'off') return offline('disabled')
    const snapshot = readNativePeriodicTelemetry(win, options.sessionId)
    const used = snapshot?.usedTokens, max = snapshot?.maxTokens
    if (typeof used !== 'number' || typeof max !== 'number' || Math.round(max) <= 0) return offline()
    const maxTokens = Math.round(max)
    const usedTokens = Math.min(maxTokens, Math.max(0, Math.round(used)))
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
    return destroyed || !state.groups.some(group => group.models.length) || Boolean(button?.disabled && state.pending === null && !saving)
  }
  type NativeLevel = { effort: string; option?: { nativeSelection?: PeriodicSelection; value?: string } }
  type NativeSlot = { levels?: NativeLevel[]; defaultOption?: unknown; available?: boolean }
  const resolveLevel = (slot: NativeSlot, preferred: string, local: string) => {
    const levels = slot.levels ?? []
    const current = periodicNativeContext(nativeOptions).selectedModel?.value
    return levels.find(level => level.effort === (preferred || local))
      ?? levels.find(level => level.option?.value === current)
      ?? levels.find(level => level.option === slot.defaultOption) ?? levels[0] ?? null
  }
  const bridge = { ...originalBridge,
    readLocale: () => options.getLocale?.() ?? 'en',
    readHostModelContext: () => periodicNativeContext(nativeOptions),
    readCleanButtonLabel: () => periodicNativeContext(nativeOptions).selectedModel?.label ?? '',
    collectVisibleModelTriggerButtons: () => { const button = trigger(); return button && button.getClientRects().length ? [button] : [] },
    findFallbackModelTrigger: trigger,
    matchModelTriggerButton: () => null,
    isModelTriggerLocked: locked,
    readHostContextTelemetry: readTelemetry,
    // Harness owns persistence, menu actions and reasoning defaults. Never enter the foreign DOM/Fiber paths.
    dismissNativeHostMenu: () => {}, suppressNativeTooltip: () => {},
    getRememberedEffort: () => '', writeSharedEffortMemory: () => {},
    normalizeEffortToken: (raw: unknown) => typeof raw === 'string' ? raw : '',
    resolveLevelForAuxSlot: resolveLevel,
    syncHostWithActiveState: (params: {
      activeHostCtx?: ReturnType<typeof periodicNativeContext>; orchLatched?: boolean
      selectedAuxIndex?: number | null; auxSlots?: NativeSlot[]; activeEffortByAux?: Map<number, string>
      activeCommittedElementZ?: number | null; activeCommittedAuxBadge?: unknown
    }) => {
      const index = params.selectedAuxIndex
      const slot = index == null ? undefined : params.auxSlots?.[index]
      const level = slot && resolveLevel(slot, '', params.activeEffortByAux?.get(index!) ?? '')
      const requested = !params.orchLatched && slot?.available && level?.option
        ? originalBridge.commitModelOption(params.activeHostCtx, level.option, doc) : false
      // A dispatched async request is not an accepted native selection or a committed badge.
      return { requested: Boolean(requested), committed: false, hasModified: false,
        activeCommittedElementZ: params.activeCommittedElementZ ?? null,
        activeCommittedAuxBadge: params.activeCommittedAuxBadge ?? null }
    },
    // Keep the original document marker callbacks. Both pickers and the
    // companion, ripple and wallpaper controllers share this open lifetime.
  }
  type Controller = { open: (button: HTMLButtonElement) => boolean; destroy: () => void; getStatus: () => { open: boolean }; onHostTriggerChanged?: () => void }
  function bind(controller: Controller) {
    let timer: number | undefined, stamp = ''
    const stop = () => { if (timer !== undefined) win.clearInterval(timer); timer = undefined }
    onSelectionSettled = () => {
      // select() may settle before the Session projection changes. The immediate
      // refresh can still read B even when consecutive polls both see A.
      stamp = ''
      controller.onHostTriggerChanged?.()
    }
    const refresh = () => {
      if (destroyed || !controller.getStatus().open) { stop(); return }
      const state = options.getState()
      const next = JSON.stringify([state.current, state.groups, state.pending !== null, options.getLocale?.(), readTelemetry()])
      if (next !== stamp) { stamp = next; controller.onHostTriggerChanged?.() }
    }
    const destroyController = controller.destroy.bind(controller)
    controller.destroy = () => { destroyed = true; stop(); destroyController() }
    return {
      open() {
        const button = trigger()
        if (!button || nativeOptions.getState().pending !== null || locked(button)) return false
        const opened = controller.open(button)
        if (opened && timer === undefined) { stamp = ''; timer = win.setInterval(refresh, 280) }
        return opened
      },
      destroy() { controller.destroy() },
      getStatus() { return controller.getStatus() },
    }
  }
  return { doc, win, bridge, trigger, locked, bind }
}
