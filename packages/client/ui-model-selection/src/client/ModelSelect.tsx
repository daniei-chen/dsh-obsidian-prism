/**
 * Composer model menu over the shared per-session directory. The root shows
 * the browsed provider's models and a native effort fallback; Prism can own the
 * marked fallback while its single visual controller is mounted. Host
 * metadata supplies model and effort choices. Selection errors use the
 * composer toast; catalog errors keep their in-menu reload action.
 */
import {
  useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
  type KeyboardEvent, type FocusEvent,
} from 'react'
import clsx from 'clsx'
import type { ModelReasoningEffort, ModelSelection } from '@deepseek-ai/dsh-api-remotes/client'
import {
  IconCheckOutline16, IconChevronDownOutline14, IconChevronRightOutline14,
  IconWarningOutline16, Toast,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { ModelDirectoryState } from './directory.ts'
import type { ModelSelectInjected } from './slots.ts'
import { ModelBrandIcon } from './ModelBrandIcon.tsx'
import css from './ModelSelect.module.css'

/** Which catalog or native effort pane the dropdown shows. */
type Pane = 'root' | 'model' | 'effort'

/** One dynamic effort row; undefined means preserve the provider default. */
interface EffortChoice {
  key: string
  effort: string | undefined
  label: string
  description?: string
}

/**
 * Render the composer model seat.
 * @param props - owner share (locked) + injected face (shared directory
 * store/verbs) + the standard locale seat.
 * @returns the trigger and, while open, the two-level menu.
 */
export function ModelSelect(
  { locked, available, directory, load, select, t }:
  ModelSelectInjected & { locked: boolean } & PropsLocale<'model'>,
) {
  const state = useSyncExternalStore(
    fn => directory.subscribe(fn),
    () => directory.getSnapshot(),
  )
  const [open, setOpen] = useState(false)
  const [pane, setPane] = useState<Pane>('root')
  const [browsedProvider, setBrowsedProvider] = useState<string | null>(null)
  const previousPaneRef = useRef<Pane>('root')
  // The in-menu error strip serves catalog loads (its Retry re-runs the
  // load); a rejected SELECTION announces through the transient toast
  // instead, so the strip renders only while the latest failure-capable
  // action was a load.
  const lastActionRef = useRef<'load' | 'select'>('load')
  const [toast, setToast] = useState<{ seq: number; text: string } | null>(null)
  const toastSeq = useRef(0)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const id = useId()
  const bridgeRef = useRef<{
    snapshot: {
      current: ModelDirectoryState['current']
      groups: ModelDirectoryState['groups']
      effectiveEffort: string | undefined
      providerDefaultLabel: string
      selecting: boolean
      locked: boolean
      open: boolean
      pane: Pane
      browsingProvider: string | undefined
    }
    locked: boolean
    select: (selection: ModelSelection) => Promise<boolean>
    settle: (accepted: boolean) => void
  } | null>(null)

  const choices = useMemo(() => state.groups.flatMap(group =>
    group.models.map(model => ({
      group,
      model,
      selection: {
        provider: group.id,
        model: model.id,
        ...model.reasoning?.defaultEffort === undefined
          ? {}
          : { reasoningEffort: model.reasoning.defaultEffort },
      } satisfies ModelSelection,
    }))), [state.groups])
  const selectedIndex = state.current === null
    ? -1
    : choices.findIndex(c => c.selection.provider === state.current?.provider && c.selection.model === state.current.model)
  const currentChoice = choices[selectedIndex]
  const visibleGroup = state.groups.find(group => group.id === (browsedProvider ?? state.current?.provider))
    ?? state.groups.find(group => group.id === state.current?.provider)
    ?? state.groups[0]
  const visibleGroups = visibleGroup === undefined ? [] : [visibleGroup]
  const browsingCurrent = visibleGroup?.id === state.current?.provider
  const reasoning = currentChoice?.model.reasoning
  const effectiveEffort = state.current?.reasoningEffort ?? reasoning?.defaultEffort
  const effortLabel = reasoning === undefined
    ? undefined
    : effectiveEffort === undefined
      ? t('effort.providerDefault')
      : reasoning.efforts.find(level => level.id === effectiveEffort)?.name ?? effectiveEffort
  const effortChoices = useMemo<readonly EffortChoice[]>(() => reasoning === undefined
    ? []
    : [
      ...reasoning.defaultEffort === undefined
        ? [{ key: 'provider-default', effort: undefined, label: t('effort.providerDefault') }]
        : [],
      ...reasoning.efforts.map((effort: ModelReasoningEffort) => ({
        key: `effort:${effort.id}`,
        effort: effort.id,
        label: effort.name,
        ...effort.description === undefined ? {} : { description: effort.description },
      })),
    ], [reasoning, t])
  const busy = state.status === 'selecting'

  const reload = (): void => {
    lastActionRef.current = 'load'
    load()
  }

  // Mount-time load resolves the trigger label; every open refreshes.
  useEffect(() => {
    if (available) {
      lastActionRef.current = 'load'
      load()
    }
  }, [available, load])

  useEffect(() => {
    if (!open) return
    const closeOutside = (event: MouseEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', closeOutside)
    return () => { document.removeEventListener('mousedown', closeOutside) }
  }, [open])

  useLayoutEffect(() => {
    const panel = panelRef.current
    const root = rootRef.current
    if (!open || panel === null || root === null) return
    const viewport = root.closest<HTMLElement>('[data-conversation-scroll]')
    const fit = (): void => {
      const bounds = viewport?.getBoundingClientRect()
      const edgeLeft = Math.max(0, bounds?.left ?? 0)
      const edgeRight = Math.min(window.innerWidth, bounds?.right ?? window.innerWidth)
      const edgeTop = Math.max(0, bounds?.top ?? 0)
      const edgeBottom = Math.min(window.innerHeight, bounds?.bottom ?? window.innerHeight)
      const anchor = root.getBoundingClientRect()
      // Content-box width excludes the native 4px padding and 1px border on each side.
      panel.style.setProperty('--model-menu-space', `${Math.max(0, edgeRight - edgeLeft - 34)}px`)
      const width = panel.offsetWidth
      if (width === 0) return
      const left = anchor.right - width
      const bounded = Math.max(edgeLeft + 12, Math.min(left, edgeRight - width - 12))
      panel.style.setProperty('--model-menu-shift-x', `${bounded - left}px`)
      // Leave 8px to the trigger and 8px to the edge of the clipping column.
      const above = Math.max(0, Math.floor(anchor.top - edgeTop - 16))
      const below = Math.max(0, Math.floor(edgeBottom - anchor.bottom - 16))
      const preferredHeight = Math.min(370, panel.scrollHeight + panel.offsetHeight - panel.clientHeight)
      const placeBelow = above < preferredHeight && below > above
      panel.toggleAttribute('data-model-menu-below', placeBelow)
      panel.style.setProperty('--model-menu-space-y', `${placeBelow ? below : above}px`)
    }
    fit()
    window.addEventListener('resize', fit)
    window.addEventListener('scroll', fit, true)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit)
    observer?.observe(panel)
    observer?.observe(root)
    if (viewport !== null) observer?.observe(viewport)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', fit)
      window.removeEventListener('scroll', fit, true)
    }
  }, [open, pane])

  useLayoutEffect(() => {
    const previous = previousPaneRef.current
    previousPaneRef.current = open ? pane : 'root'
    if (!open) return
    const items = itemRefs.current.filter(item => item !== null)
    const target = pane === 'root'
      ? panelRef.current?.querySelector<HTMLButtonElement>(`[data-model-root-action="${previous === 'effort' ? 'effort' : 'model'}"]`)
      : items.find(item => item.getAttribute('aria-checked') === 'true') ?? items[0]
    target?.focus()
  }, [open, pane])

  bridgeRef.current = {
    snapshot: {
      current: state.current,
      groups: state.groups,
      effectiveEffort,
      providerDefaultLabel: t('effort.providerDefault'),
      selecting: busy,
      locked,
      open,
      pane,
      browsingProvider: visibleGroup?.id,
    },
    locked,
    select,
    settle: (accepted: boolean) => {
      if (accepted) {
        if (directory.getSnapshot().status === 'ready') setToast(null)
        return
      }
      const message = directory.getSnapshot().error
      if (message !== null) {
        toastSeq.current += 1
        setToast({ seq: toastSeq.current, text: t('error.action', { message }) })
      }
    },
  }

  useEffect(() => {
    const root = rootRef.current
    if (root === null || bridgeRef.current === null) return
    root.dispatchEvent(new CustomEvent('dsh:prism:model-state', {
      bubbles: true,
      detail: bridgeRef.current.snapshot,
    }))
  }, [available, state.current, state.groups, state.status, effectiveEffort, locked, open, pane, visibleGroup?.id, t])

  useEffect(() => {
    const root = rootRef.current
    if (root === null) return
    const onQuery = (): void => {
      /* v8 ignore next -- bridgeRef is always populated while root is mounted */
      if (bridgeRef.current === null) return
      root.dispatchEvent(new CustomEvent('dsh:prism:model-state', {
        bubbles: true,
        detail: bridgeRef.current.snapshot,
      }))
    }
    const onBridgeSelect = (event: Event): void => {
      const bridge = bridgeRef.current
      const detail = (event as CustomEvent<{
        provider?: unknown
        model?: unknown
        reasoningEffort?: unknown
      } | undefined>).detail
      if (
        bridge === null
        || bridge.locked
        || typeof detail?.provider !== 'string'
        || typeof detail.model !== 'string'
      ) {
        return
      }
      const effort = typeof detail.reasoningEffort === 'string' ? detail.reasoningEffort : undefined
      const live = directory.getSnapshot()
      const cur = live.current
      const currentModel = live.groups.find(group => group.id === cur?.provider)?.models.find(model => model.id === cur?.model)
      const currentEffort = cur?.reasoningEffort ?? currentModel?.reasoning?.defaultEffort
      if (
        cur?.provider === detail.provider
        && cur.model === detail.model
        && currentEffort === effort
        && live.status !== 'selecting'
      ) {
        return
      }
      const selection: ModelSelection = {
        provider: detail.provider,
        model: detail.model,
        ...effort === undefined ? {} : { reasoningEffort: effort },
      }
      lastActionRef.current = 'select'
      void bridge.select(selection).then((accepted) => {
        bridge.settle(accepted)
      })
    }
    root.addEventListener('dsh:prism:query-model-state', onQuery)
    root.addEventListener('dsh:prism:select-model', onBridgeSelect)
    return () => {
      root.removeEventListener('dsh:prism:query-model-state', onQuery)
      root.removeEventListener('dsh:prism:select-model', onBridgeSelect)
    }
  }, [available, directory])

  if (!available) return null

  const show = (): void => {
    setBrowsedProvider(null)
    setPane('root')
    setOpen(true)
    reload()
  }

  const close = (restoreFocus = false): void => {
    setOpen(false)
    setPane('root')
    if (restoreFocus) queueMicrotask(() => { triggerRef.current?.focus() })
  }

  const moveFocus = (offset: number): void => {
    const items = [...panelRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"], [role="slider"]') ?? []]
      .filter(item => item.closest('[hidden]') === null && !item.hasAttribute('disabled'))
    if (items.length === 0) return
    const active = items.findIndex(item => item === document.activeElement)
    const next = (Math.max(active, 0) + offset + items.length) % items.length
    items[next]?.focus()
  }

  const onRootKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      // Escape backs out of a drilled pane first, then closes.
      if (pane !== 'root') setPane('root')
      else close(true)
      return
    }
    if (!open) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      moveFocus(event.key === 'ArrowDown' ? 1 : -1)
    }
  }

  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    if (event.relatedTarget instanceof Node && rootRef.current?.contains(event.relatedTarget)) return
    close()
  }

  const settleSelection = (accepted: boolean): void => {
    if (accepted) {
      if (directory.getSnapshot().status === 'ready') setToast(null)
      if (rootRef.current !== null) close(true)
      return
    }
    const message = directory.getSnapshot().error
    if (message !== null) {
      toastSeq.current += 1
      setToast({ seq: toastSeq.current, text: t('error.action', { message }) })
    }
  }

  const choose = (selection: ModelSelection): void => {
    if (state.current?.provider === selection.provider && state.current.model === selection.model) {
      close(true)
      return
    }
    lastActionRef.current = 'select'
    void select(selection).then(settleSelection)
  }

  const chooseEffort = (effort: string | undefined): void => {
    if (state.current === null) return
    if (effectiveEffort === effort) {
      close(true)
      return
    }
    const selection: ModelSelection = {
      provider: state.current.provider,
      model: state.current.model,
      ...effort === undefined ? {} : { reasoningEffort: effort },
    }
    lastActionRef.current = 'select'
    void select(selection).then(settleSelection)
  }

  const modelLabel = currentChoice?.model.name ?? t('trigger.fallback')
  const triggerLabel = effortLabel === undefined ? modelLabel : `${modelLabel} · ${effortLabel}`
  const triggerAria = currentChoice === undefined
    ? t('trigger.selectAria')
    : effortLabel === undefined
      ? t('trigger.aria', { model: modelLabel })
      : t('trigger.ariaEffort', { model: modelLabel, effort: effortLabel })
  itemRefs.current = []
  let itemIndex = 0
  const itemRef = () => {
    const at = itemIndex++
    return (node: HTMLButtonElement | null) => { itemRefs.current[at] = node }
  }

  return (
    <div ref={rootRef} className={css.root} data-model-selector-root="" onKeyDown={onRootKeyDown} onBlur={onBlur}>
      <button
        ref={triggerRef}
        type="button"
        className={css.trigger}
        data-testid="model-selector-trigger"
        data-provider-id={state.current?.provider ?? ''}
        data-model-id={state.current?.model ?? ''}
        data-effort-id={effectiveEffort ?? ''}
        data-locked={locked ? '1' : '0'}
        aria-label={triggerAria}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
        title={triggerLabel}
        disabled={locked}
        onClick={() => {
          if (open) {
            close()
          } else {
            show()
          }
        }}
      >
        <ModelBrandIcon model={currentChoice?.model} provider={currentChoice?.group} />
        <span className={css.triggerLabel} data-model-label="">{modelLabel}</span>
        {effortLabel !== undefined && <span className={css.triggerEffort}>{effortLabel}</span>}
        <IconChevronDownOutline14 className={clsx(css.chevron, open && css.chevronOpen)} />
      </button>

      {open && (
        <div
          ref={panelRef}
          id={`${id}-menu`}
          className={clsx(css.menu, 'scrollable')}
          data-testid="model-selector-panel"
          data-model-selector-panel=""
          data-model-selector-pane={pane}
          role="menu"
          aria-label={t('menu.aria')}
          aria-busy={state.status === 'loading' || busy}
        >
          {pane === 'root' && (
            <>
              <button ref={itemRef()} type="button" role="menuitem" data-model-root-action="model" className={css.cell} onClick={() => { setPane('model') }}>
                <span className={css.cellLabel}>{t('menu.provider')}</span>
                <ModelBrandIcon provider={visibleGroup} />
                <span className={css.cellValue}>{visibleGroup?.name ?? t('provider.choose')}</span>
                <IconChevronRightOutline14 className={css.cellChevron} />
              </button>
            </>
          )}

          {(pane === 'root' || pane === 'model') && (
            <>
              {state.status === 'loading' && (
                <div className={css.status}>{t('status.loading')}</div>
              )}
              {state.error !== null && lastActionRef.current === 'load' && (
                <div className={css.error}>
                  <span>{t('error.action', { message: state.error })}</span>
                  <button type="button" className={css.retry} onClick={reload}>{t('retry')}</button>
                </div>
              )}
              {state.failures.map(failure => (
                <div className={css.warning} key={failure.id}>
                  <span>{t('warning.groupLoad', { name: failure.name, message: failure.message })}</span>
                  <button type="button" className={css.retry} onClick={reload}>{t('retry')}</button>
                </div>
              ))}
              {pane === 'model' && (
                <>
                  <button ref={itemRef()} type="button" role="menuitem" className={css.cell} onClick={() => { setPane('root') }}>
                    <span className={css.cellLabel}>{t('provider.back')}</span>
                  </button>
                  <div className={css.groups}>
                    {state.groups.map(group => (
                      <button
                        ref={itemRef()}
                        type="button"
                        role="menuitemradio"
                        aria-checked={visibleGroup?.id === group.id}
                        data-provider-option=""
                        data-provider-id={group.id}
                        className={clsx(css.option, visibleGroup?.id === group.id && css.selected)}
                        key={group.id}
                        disabled={busy || locked}
                        onClick={() => { setBrowsedProvider(group.id); setPane('root') }}
                      >
                        <ModelBrandIcon provider={group} />
                        <span className={css.optionCopy}><span className={css.modelName}>{group.name}</span></span>
                        <span className={css.providerCount} aria-label={t('provider.modelCount', { count: group.models.length })}>{group.models.length}</span>
                        <span className={css.check}>{visibleGroup?.id === group.id ? <IconCheckOutline16 /> : null}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
              {pane === 'root' && (
                <div className={css.groups}>
                  {visibleGroups.map((group) => {
                    const headingId = `${id}-${group.id}`
                    return (
                      <section role="group" aria-labelledby={headingId} className={css.group} key={group.id}>
                        <div className={css.groupTitle} id={headingId}>{group.name}</div>
                        {group.models.map((model) => {
                          const selected = state.current?.provider === group.id && state.current.model === model.id
                          return (
                            <button
                              ref={itemRef()}
                              type="button"
                              role="menuitemradio"
                              aria-checked={selected}
                              data-model-option=""
                              data-provider-id={group.id}
                              data-model-id={model.id}
                              data-selected={selected ? 'true' : 'false'}
                              className={clsx(css.option, selected && css.selected)}
                              key={model.id}
                              title={model.name}
                              disabled={busy || locked}
                              onClick={() => { choose({ provider: group.id, model: model.id }) }}
                            >
                              <ModelBrandIcon model={model} provider={group} />
                              <span className={css.optionCopy}>
                                <span className={css.modelName}>{model.name}</span>
                                {model.description !== undefined && (
                                  <span className={css.description}>{model.description}</span>
                                )}
                              </span>
                              <span className={css.check} data-model-indicator="">
                                {selected ? <IconCheckOutline16 /> : null}
                              </span>
                            </button>
                          )
                        })}
                      </section>
                    )
                  })}
                </div>
              )}
              {state.status === 'ready' && (choices.length === 0 || (pane === 'root' && visibleGroup?.models.length === 0)) && (
                <div className={css.empty}>{t('empty.models')}</div>
              )}
              {pane === 'root' && browsingCurrent && reasoning !== undefined && effortChoices.length > 0 && (
                <div data-model-native-effort="">
                  <button ref={itemRef()} type="button" role="menuitem" data-model-root-action="effort" className={css.cell} onClick={() => { setPane('effort') }}>
                    <span className={css.cellLabel}>{t('menu.effort')}</span>
                    <span className={css.cellValue}>{effortLabel}</span>
                    <IconChevronRightOutline14 className={css.cellChevron} />
                  </button>
                </div>
              )}
            </>
          )}

          {pane === 'effort' && (
            <>
              {state.error !== null && lastActionRef.current === 'load' && (
                <div className={css.error}>
                  <span>{t('error.action', { message: state.error })}</span>
                  <button type="button" className={css.retry} onClick={reload}>{t('action.reload')}</button>
                </div>
              )}
              <div data-model-native-effort="">
                {effortChoices.length === 0
                  ? <div className={css.empty}>{t('empty.efforts')}</div>
                  : effortChoices.map(level => (
                    <button
                      ref={itemRef()}
                      type="button"
                      role="menuitemradio"
                      aria-checked={effectiveEffort === level.effort}
                      data-effort-option=""
                      data-effort-id={level.effort ?? ''}
                      data-selected={effectiveEffort === level.effort ? 'true' : 'false'}
                      className={clsx(css.option, effectiveEffort === level.effort && css.selected)}
                      key={level.key}
                      disabled={busy}
                      onClick={() => { chooseEffort(level.effort) }}
                    >
                      <span className={css.optionCopy}>
                        <span className={css.modelName}>{level.label}</span>
                        {level.description !== undefined && (
                          <span className={css.description}>{level.description}</span>
                        )}
                      </span>
                      <span className={css.check}>
                        {effectiveEffort === level.effort ? <IconCheckOutline16 /> : null}
                      </span>
                    </button>
                  ))}
              </div>
            </>
          )}
        </div>
      )}
      {toast !== null && (
        <Toast
          key={toast.seq}
          text={toast.text}
          icon={<IconWarningOutline16 />}
          anchor={rootRef.current?.closest<HTMLElement>('[data-composer-card]') ?? null}
          onDone={() => { setToast(null) }}
        />
      )}
    </div>
  )
}
