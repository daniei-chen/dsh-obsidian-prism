/** Provider, model and reasoning controls inside the native model owner's options slot. */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { PropsStore, SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots'
import type { ModelSelection } from '@deepseek-ai/dsh-api-remotes/client'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { createPrismStore } from '../store.ts'
import { hasExternalEffortSlider, loadEffortMemory, rememberedCatalogLevel, type ModelBridgeGroup, type ModelBridgeSnapshot } from '../runtime/effort-slider.ts'
import { BRAND_SVG_PATHS, effortColor, effortGlyphTier, parseModelBrandAndTier } from '../runtime/model-glyphs.ts'
import './native-model.css'

interface DirectorySnapshot {
  current: ModelSelection | null
  groups: readonly ModelBridgeGroup[]
  failures: readonly { id: string; name: string; message: string }[]
  pending: ModelSelection | null
  status: string
  error: string | null
}

type NativeModelProps = PropsStore<ReturnType<typeof createPrismStore>> & {
  useDirectory: SnapshotSelectorHook<DirectorySnapshot>
  locked: boolean
  dismiss: () => void
  reportFailure: (message: string) => void
  load: () => Promise<unknown>
  select: (selection: ModelSelection) => Promise<RemoteResult<void>>
}

function Brand({ name, selected = false }: { name: string; selected?: boolean }) {
  const info = parseModelBrandAndTier(name)
  return <svg data-model-brand-icon="" data-selected={selected ? 'true' : undefined} viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path d={BRAND_SVG_PATHS[info.brand]} fill="currentColor" fillRule="evenodd" />
  </svg>
}

/**
 * Use the host catalog and selectModel path inside its native menu owner.
 * @param props - Reactive native directory, session locks, selection actions and Prism preferences.
 * @returns Provider models and current reasoning controls, or null when Prism is disabled.
 */
export function NativeModelOptions(props: NativeModelProps) {
  const enabled = props.useStore(state => state.settings.enabled)
  const periodicMode = props.useStore(state => state.settings.periodicModelPicker)
  const memoryEnabled = props.useStore(state => state.settings.effortMemory === 'on')
  const sliderMode = props.useStore(state => state.settings.effortSliderModule)
  const locale = props.useStore(state => state.localeCode)
  const state = props.useDirectory(snapshot => snapshot)
  const zh = locale.startsWith('zh')
  const [provider, setProvider] = useState<string | null>(null)
  const [providersOpen, setProvidersOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  const published = useRef<ModelBridgeSnapshot | null>(null)
  const live = useRef({ props, state })
  live.current = { props, state }
  const current = state.current
  const group = state.groups.find(item => item.id === (provider ?? current?.provider)) ?? state.groups[0]
  const activeModel = state.groups.find(item => item.id === current?.provider)?.models.find(item => item.id === current?.model)
  const effort = current?.reasoningEffort ?? activeModel?.reasoning?.defaultEffort
  const effortName = activeModel?.reasoning?.efforts.find(item => item.id === effort)?.name ?? effort
  const selectedColor = effortColor(effort, effortName)
  const readMemory = () => enabled && memoryEnabled && !(sliderMode === 'auto' && hasExternalEffortSlider(typeof document === 'undefined' ? undefined : document))
    ? loadEffortMemory() : undefined
  const busy = props.locked || state.pending !== null
  const browsingCurrent = group?.id === current?.provider
  const displayedModel = browsingCurrent ? activeModel : group?.models.find(model => model.reasoning?.efforts.length)
  const preview = !browsingCurrent && group && displayedModel ? { provider: group.id, model: displayedModel.id } : undefined
  const displayedEffort = preview ? displayedModel?.reasoning?.defaultEffort : effort

  const commit = async (selection: ModelSelection, dismiss: boolean) => {
    if (live.current.props.locked || live.current.state.pending !== null) return
    const model = live.current.state.groups.find(item => item.id === selection.provider)?.models.find(item => item.id === selection.model)
    if (model === undefined) return
    // The native menu can unmount immediately on success. Include the validated
    // effort on the switch itself, before the next snapshot or a possible close.
    const active = live.current.state.current
    if (dismiss && (selection.provider !== active?.provider || selection.model !== active.model)) {
      const remembered = rememberedCatalogLevel(readMemory(), selection.provider, model)
      const next = remembered?.id ?? model.reasoning?.defaultEffort
      selection = { provider: selection.provider, model: selection.model, ...(next === undefined ? {} : { reasoningEffort: next }) }
    }
    let result: RemoteResult<void>
    try { result = await live.current.props.select(selection) }
    catch (error) {
      if (rootRef.current?.isConnected) live.current.props.reportFailure(error instanceof Error ? error.message : String(error))
      return
    }
    if (!rootRef.current?.isConnected) return
    if (result.ok) { if (dismiss) live.current.props.dismiss() }
    else live.current.props.reportFailure(result.error.message)
  }
  const commitRef = useRef(commit)
  commitRef.current = commit

  // The existing Prism controller owns its exact crystal/starfield renderer,
  // motion, per-model memory and accessible keyboard slider.
  useEffect(() => {
    const root = rootRef.current
    if (!root || !enabled) return
    const onSelect = (event: Event) => {
      if (event.target !== root || !root.isConnected) return
      const selection = (event as CustomEvent<ModelSelection>).detail
      const active = live.current.state.current
      if (!selection || !active || active.provider !== selection.provider || active.model !== selection.model) return
      if (!published.current || published.current.pane !== 'root' || published.current.locked) return
      const selected = live.current.state.groups.find(item => item.id === active.provider)?.models.find(item => item.id === active.model)
      if (!selected?.reasoning || (selection.reasoningEffort === undefined
        ? selected.reasoning.defaultEffort !== undefined
        : !selected.reasoning.efforts.some(level => level.id === selection.reasoningEffort))) return
      void commitRef.current(selection, false)
    }
    const onQuery = () => {
      if (published.current) root.dispatchEvent(new CustomEvent('dsh:prism:model-state', { bubbles: true, detail: published.current }))
    }
    root.addEventListener('dsh:prism:select-model', onSelect)
    root.addEventListener('dsh:prism:query-model-state', onQuery)
    return () => {
      published.current = null
      root.removeEventListener('dsh:prism:select-model', onSelect)
      root.removeEventListener('dsh:prism:query-model-state', onQuery)
      root.ownerDocument.dispatchEvent(new CustomEvent('dsh:prism:model-state', { bubbles: true,
        detail: { owner: root, current: null, groups: [], locked: true, open: false, pane: 'root' } }))
    }
  }, [enabled])

  useEffect(() => {
    if (!enabled) return
    const snapshot: ModelBridgeSnapshot = {
      current, groups: state.groups, effectiveEffort: effort, locked: busy || preview !== undefined,
      selecting: state.pending !== null, open: true, pane: providersOpen ? 'model' : 'root',
      browsingProvider: group?.id, preview, providerDefaultLabel: zh ? '供应商默认' : 'Provider default',
    }
    published.current = snapshot
    rootRef.current?.dispatchEvent(new CustomEvent('dsh:prism:model-state', { bubbles: true, detail: snapshot }))
  }, [enabled, current, state.groups, state.pending, effort, busy, providersOpen, group?.id, displayedModel?.id, zh])

  // Native MenuSurface publishes its forwarded ref in its layout effect.
  // Focus after that ref exists so the host's blur handler recognizes this portal.
  useEffect(() => {
    if (!enabled) return
    const root = rootRef.current
    const menu = root?.closest('[role="menu"]')
    menu?.setAttribute('data-prism-model-menu', '')
    root?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
    return () => { menu?.removeAttribute('data-prism-model-menu') }
  }, [enabled])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      if (providersOpen) { event.preventDefault(); event.stopPropagation(); setProvidersOpen(false) }
      return
    }
    // Slider arrows remain with the upstream controller, never the parent menu.
    if ((event.target as HTMLElement).closest('[role="slider"]')) { event.stopPropagation(); return }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault(); event.stopPropagation()
    const controls = [...rootRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [role="slider"]') ?? []]
      .filter(item => item.getClientRects().length > 0 && !item.closest('[hidden]'))
    const index = controls.indexOf(document.activeElement as HTMLElement)
    controls[(index + (event.key === 'ArrowDown' ? 1 : -1) + controls.length) % controls.length]?.focus()
  }

  if (!enabled) return null
  const memory = readMemory()
  const providerName = (item: ModelBridgeGroup) => item.id === 'deepseek-account' ? (zh ? 'DeepSeek 账号' : 'DeepSeek Account') : item.name
  const visibleModels = group?.models.filter(model => model.name.toLowerCase().includes(query.toLowerCase())) ?? []
  return <div ref={rootRef} data-prism-native-model="" data-model-selector-root="" onKeyDown={onKeyDown}>
    {periodicMode !== 'off' && <button type="button" className="prism-model-periodic" disabled={busy || state.groups.length === 0}
      onClick={() => {
        const doc = rootRef.current?.ownerDocument
        props.dismiss()
        doc?.dispatchEvent(new CustomEvent('dsh:prism:open-periodic'))
      }}>{periodicMode === 'standard' ? (zh ? '元素周期表 · 2D' : 'Periodic table · 2D') : (zh ? '元素周期表 · 3D 模型键盘' : 'Periodic table · 3D model keyboard')}</button>}
    <button type="button" className="prism-model-provider" aria-expanded={providersOpen} disabled={busy}
      onClick={() => { setProvidersOpen(value => !value); setQuery('') }}>
      <span>{zh ? '供应商' : 'Provider'}</span>
      <strong>{group ? providerName(group) : '—'}</strong><span aria-hidden="true">⌄</span>
    </button>
    {providersOpen ? <div className="prism-model-list" role="group" aria-label={zh ? '供应商' : 'Provider'}>
      {state.groups.map(item => <button key={item.id} type="button" role="menuitemradio" aria-checked={item.id === group?.id}
        disabled={busy} onClick={() => { setProvider(item.id); setProvidersOpen(false); setQuery('') }}>
        <Brand name={item.name} /><span>{providerName(item)}</span><small>{item.models.length}</small><span>{item.id === group?.id ? '✓' : ''}</span>
      </button>)}
    </div> : <div data-model-selector-panel="" className="prism-model-panel">
      <span className="prism-model-section-label">{zh ? '模型' : 'Model'}</span>
      {(group?.models.length ?? 0) > 4 && <input className="prism-model-search" aria-label={zh ? '搜索模型' : 'Search models'}
        placeholder={zh ? '搜索模型' : 'Search models'} value={query} onChange={(event) => { setQuery(event.target.value) }} />}
      <div className="prism-model-list" role="group" aria-label={zh ? '模型' : 'Model'}>
        {visibleModels.map((model) => {
          if (group === undefined) return null
          const selected = current !== null && current.provider === group.id && current.model === model.id
          const recalled = selected ? undefined : rememberedCatalogLevel(memory, group.id, model)
          const color = selected ? selectedColor : effortColor(recalled?.id, recalled?.name)
          const label = selected ? effortName : recalled?.name
          return <button key={model.id} type="button" role="menuitemradio" aria-checked={selected} disabled={busy}
            data-model-option="" data-provider-id={group.id} data-model-id={model.id} data-selected={String(selected)} title={model.description}
            onClick={() => { void commit({ provider: group.id, model: model.id,
              ...(selected && effort !== undefined ? { reasoningEffort: effort } : {}) }, true) }}>
            <Brand name={model.name} selected={selected} /><span className="prism-model-name">{model.name}</span>
            {label && <small className={selected ? 'prism-model-effort' : 'prism-model-remembered-effort'}
              data-prism-effort-tier={effortGlyphTier(color)} data-prism-effort-color={color}>{label}</small>}
            <span data-model-indicator="">{selected ? '✓' : ''}</span>
          </button>
        })}
      </div>
      {visibleModels.length === 0 && <p className="prism-model-status">{state.status === 'loading' ? (zh ? '正在加载…' : 'Loading…') : (zh ? '暂无可用模型' : 'No models available')}</p>}
      {displayedModel?.reasoning && <div data-model-native-effort="" className="prism-model-fallback">
        <span className="prism-model-section-label">{zh ? '思考强度' : 'Reasoning effort'}</span>
        <div className="prism-model-efforts">{displayedModel.reasoning.efforts.map(level => <button type="button" key={level.id}
          aria-pressed={level.id === displayedEffort} data-prism-effort-color={effortColor(level.id, level.name)} disabled={busy || !browsingCurrent}
          onClick={() => { if (current && browsingCurrent) void commit({ ...current, reasoningEffort: level.id }, false) }}>{level.name}</button>)}</div>
      </div>}
      {!browsingCurrent && <p className="prism-model-preview-note" role="note">{displayedModel?.reasoning
        ? (zh ? '选择模型后可调整思考强度' : 'Select a model to adjust reasoning effort')
        : (zh ? '该供应商未提供可调思考强度' : 'This provider does not advertise reasoning controls')}</p>}
    </div>}
    {(state.error || state.failures.length > 0) && <div className="prism-model-status" role="status">
      <span>{state.error ?? state.failures.map(item => `${item.name}: ${item.message}`).join(' · ')}</span>
      <button type="button" disabled={busy} onClick={() => { void props.load() }}>{zh ? '重试' : 'Retry'}</button>
    </div>}
  </div>
}
