/** Additive navigation for native open tabs. This component never renders or retains their bodies. */
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { createNativeTerminalTitles, type NativeTerminalTitleSource } from './native-terminal-titles.ts'
import { AnimatedIcon } from './theme/client/ui/AnimatedIcon.tsx'
import {
  mapNativeSidebarTabs, nativeSidebarCopy, normalizeNativeSidebarPreferences,
  type NativeSidebarOpenTab, type NativeSidebarPreferences, type NativeSidebarTabRecord,
} from './theme/shared/native-sidebar.ts'
import css from './native-sidebar.module.css'

export type { NativeTerminalTitleSource } from './native-terminal-titles.ts'

export interface NativeSidebarObservable<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
}

export interface NativeSidebarSnapshot {
  readonly sessionId: string | undefined
  readonly tabs: readonly NativeSidebarTabRecord[]
  readonly activeTabId: string | undefined
  readonly expanded: boolean
}

export interface NativeSidebarActions {
  /** Both ids fence an event from an outgoing Session. */
  activate(sessionId: string, tabId: string): void
  toggleExpanded(sessionId: string): void
  /** Inventory does not notify on focus/title-only changes; sample again when the navigator opens. */
  refresh(): void
}

/** Structural face supplied by the client integration; no native runtime imports. */
export interface NativeSidebarRuntime<SessionId extends string, TabId extends string> {
  readonly mounted: NativeSidebarObservable<SessionId | undefined>
  readonly openTabs: NativeSidebarObservable<readonly NativeSidebarOpenTab<SessionId, TabId>[]>
  tabsIn(sessionId: SessionId): readonly NativeSidebarTabRecord<TabId>[]
  active(): { readonly id: TabId } | undefined
  isExpanded(): boolean
  focus(tabId: TabId): void
  toggleExpanded(): void
}

/**
 * Public metadata bridge. Subscriptions are shared and released with the last reader.
 * External layout/adopted-title changes are sampled on refresh. Optional terminal
 * titles come from the public roster, not from native bodies or browser stores.
 */
export function createNativeSidebarBridge<SessionId extends string, TabId extends string>(
  runtime: NativeSidebarRuntime<SessionId, TabId>, terminalSource?: NativeTerminalTitleSource<SessionId>,
) {
  const listeners = new Set<() => void>()
  let unsubscribers: Array<() => void> = []
  let disposed = false
  let cached: NativeSidebarSnapshot | undefined
  let currentTerminalSource = terminalSource
  let terminalTitles = terminalSource && createNativeTerminalTitles(terminalSource, runtime.mounted, refresh)
  function read(): NativeSidebarSnapshot {
    if (disposed && cached) return cached
    const sessionId = runtime.mounted.getSnapshot()
    const tabs = mapNativeSidebarTabs(runtime.openTabs.getSnapshot(), sessionId, sessionId === undefined ? [] : runtime.tabsIn(sessionId))
      .map(tab => {
        const title = sessionId !== undefined && tab.kind === 'terminal' ? terminalTitles?.title(sessionId, tab.contentId) : undefined
        return Object.freeze(title === undefined || title === tab.title ? { ...tab } : { ...tab, title })
      })
    const activeTabId = sessionId === undefined ? undefined : runtime.active()?.id
    const next = Object.freeze({ sessionId, tabs: Object.freeze(tabs), activeTabId, expanded: sessionId !== undefined && runtime.isExpanded() })
    if (!cached || next.sessionId !== cached.sessionId || next.activeTabId !== cached.activeTabId
      || next.expanded !== cached.expanded || next.tabs.length !== cached.tabs.length
      || next.tabs.some((tab, index) => {
        const previous = cached!.tabs[index]!
        return tab.id !== previous.id || tab.kind !== previous.kind || tab.contentId !== previous.contentId || tab.title !== previous.title
      })) cached = next
    return cached
  }
  function refresh() {
    if (disposed) return
    const before = cached
    terminalTitles?.sync()
    if (read() !== before) for (const listener of [...listeners]) listener()
  }
  const source: NativeSidebarObservable<NativeSidebarSnapshot> = {
    // React can read repeatedly during one render; only source events or explicit
    // refreshes resample the native inventory and adopted metadata.
    getSnapshot: () => cached ?? read(),
    subscribe(listener) {
      if (disposed) return () => {}
      const notify = () => listener()
      listeners.add(notify)
      if (listeners.size === 1) {
        unsubscribers = [runtime.openTabs.subscribe(refresh), runtime.mounted.subscribe(refresh)]
        terminalTitles?.start()
      }
      refresh()
      return () => {
        if (!listeners.delete(notify)) return
        if (!listeners.size) {
          for (const unsubscribe of unsubscribers.splice(0)) unsubscribe()
          terminalTitles?.stop()
          if (terminalTitles) cached = undefined
        }
      }
    },
  }
  const actions: NativeSidebarActions = {
    refresh,
    activate(expectedSessionId, tabId) {
      if (disposed) return
      const sessionId = runtime.mounted.getSnapshot()
      if (sessionId === undefined || sessionId !== expectedSessionId) return
      const record = mapNativeSidebarTabs(runtime.openTabs.getSnapshot(), sessionId, runtime.tabsIn(sessionId)).find(tab => tab.id === tabId)
      if (record) {
        // Reveal before focusing so the final focus still belongs to the selected native tab, including a float.
        if (!runtime.isExpanded()) runtime.toggleExpanded()
        runtime.focus(record.id)
      }
      refresh()
    },
    toggleExpanded(expectedSessionId) {
      if (disposed || runtime.mounted.getSnapshot() !== expectedSessionId) return
      runtime.toggleExpanded()
      refresh()
    },
  }
  function setTerminalSource(next: NativeTerminalTitleSource<SessionId> | undefined): void {
    if (disposed || currentTerminalSource === next) return
    terminalTitles?.stop()
    currentTerminalSource = next
    terminalTitles = next ? createNativeTerminalTitles(next, runtime.mounted, refresh) : undefined
    if (listeners.size) terminalTitles?.start()
    refresh()
  }
  return { source, actions, setTerminalSource, dispose() {
    terminalTitles?.stop()
    read()
    disposed = true
    for (const unsubscribe of unsubscribers.splice(0)) unsubscribe()
    listeners.clear()
  } }
}

export type NativeSidebarPreferencesHook = <T>(select: (preferences: Readonly<NativeSidebarPreferences>) => T) => T

export interface NativeSidebarProps {
  useNativeSidebar: <T>(select: (sidebar: NativeSidebarSnapshot) => T) => T
  useSidebarPreferences: NativeSidebarPreferencesHook
  useLanguage: <T>(select: (language: string) => T) => T
  actions: NativeSidebarActions
}

/** Intended for the additive conversation.session.header.utilities seat. */
export function NativeSidebar({ useNativeSidebar, useSidebarPreferences, useLanguage, actions }: NativeSidebarProps) {
  const preferences = normalizeNativeSidebarPreferences(useSidebarPreferences(value => value))
  if (preferences.sidePanelVerticalTabs !== 'on') return null
  return <EnabledNativeSidebar useNativeSidebar={useNativeSidebar} useLanguage={useLanguage} actions={actions} />
}

function EnabledNativeSidebar({ useNativeSidebar, useLanguage, actions }: Omit<NativeSidebarProps, 'useSidebarPreferences'>) {
  const sidebar = useNativeSidebar(value => value)
  const language = useLanguage(value => value)
  if (sidebar.sessionId === undefined) return null
  return <NativeSidebarControl key={sidebar.sessionId} sidebar={sidebar} language={language} actions={actions} />
}

function NativeSidebarControl({ sidebar, language, actions }: { sidebar: NativeSidebarSnapshot; language: string; actions: NativeSidebarActions }) {
  const copy = nativeSidebarCopy(language)
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const lastFocusedRow = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const [top, setTop] = useState(56)
  const [focusedId, setFocusedId] = useState<string>()
  const rovingId = sidebar.tabs.some(tab => tab.id === focusedId) ? focusedId
    : sidebar.tabs.some(tab => tab.id === sidebar.activeTabId) ? sidebar.activeTabId : sidebar.tabs[0]?.id

  useEffect(() => {
    if (!open) return
    const doc = trigger.current?.ownerDocument
    const win = doc?.defaultView
    if (!doc || !win) return
    const selected = panel.current?.querySelector<HTMLButtonElement>('[data-prism-native-tab][tabindex="0"]')
    ;(selected ?? panel.current)?.focus()
    function outside(event: PointerEvent) {
      const target = event.target as Node | null
      if (target && !panel.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false)
    }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229
        || !(event.target instanceof Node) || !panel.current?.contains(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      trigger.current?.focus({ preventScroll: true })
    }
    function resize() {
      if (panel.current?.contains(doc!.activeElement)) trigger.current?.focus({ preventScroll: true })
      setOpen(false)
    }
    doc.addEventListener('pointerdown', outside)
    doc.addEventListener('keydown', escape)
    win.addEventListener('resize', resize)
    return () => {
      doc.removeEventListener('pointerdown', outside)
      doc.removeEventListener('keydown', escape)
      win.removeEventListener('resize', resize)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open || !lastFocusedRow.current || lastFocusedRow.current.isConnected) return
    const doc = panel.current?.ownerDocument
    if (!doc || doc.activeElement !== doc.body) return
    // A native tab can close while its navigation row has focus. Repair only
    // that removed row's focus; other controls and native resources keep theirs.
    const selected = panel.current?.querySelector<HTMLButtonElement>('[data-prism-native-tab][tabindex="0"]')
    ;(selected ?? panel.current)?.focus({ preventScroll: true })
  }, [open, rovingId, sidebar.tabs])

  function dismiss() { setOpen(false); trigger.current?.focus({ preventScroll: true }) }
  function navigate(event: KeyboardEvent<HTMLElement>) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-prism-native-tab]')]
    const index = buttons.indexOf(event.target as HTMLButtonElement)
    if (index < 0 || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    buttons[next]?.focus()
  }

  return <>
    <button ref={trigger} type="button" className={css.trigger} data-prism-native-sidebar-toggle=""
      aria-label={copy.navigation} title={copy.navigation} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => {
        if (!open) {
          actions.refresh()
          setFocusedId(undefined)
          setTop(Math.max(8, (trigger.current?.getBoundingClientRect().bottom ?? 48) + 8))
        }
        setOpen(value => !value)
      }}>
      <AnimatedIcon name="panel-left" size={16} motionLevel="off" />
    </button>
    {open && createPortal(<div ref={panel} id={id} className={css.panel} style={{ '--prism-native-nav-top': `${top}px` } as CSSProperties} role="dialog" aria-modal="false"
      aria-label={copy.navigation} tabIndex={-1} data-prism-native-sidebar="" data-session-id={sidebar.sessionId}
      onBlur={event => {
        const target = event.relatedTarget as Node | null
        if (target && !event.currentTarget.contains(target) && !trigger.current?.contains(target)) setOpen(false)
      }}>
      <div className={css.heading}><div><strong>{copy.navigation}</strong><small>{copy.currentSession}</small></div>
        <button className={css.iconButton} type="button" aria-label={copy.close} onClick={dismiss}>×</button>
      </div>
      <nav className={css.navigation} aria-label={copy.navigation} onKeyDown={navigate}>
        {sidebar.tabs.length ? <ul>{sidebar.tabs.map(tab => <li key={tab.id}>
          <button type="button" data-prism-native-tab={tab.id} aria-current={tab.id === sidebar.activeTabId ? 'page' : undefined}
            tabIndex={tab.id === rovingId ? 0 : -1} title={tab.title || tab.kind}
            onFocus={event => { lastFocusedRow.current = event.currentTarget; setFocusedId(tab.id) }}
            onClick={() => { setOpen(false); actions.activate(sidebar.sessionId!, tab.id) }}>
            <span className={css.tabTitle}>{tab.title || tab.kind}</span>{' '}<small>{tab.kind}</small>
          </button>
        </li>)}</ul> : <p role="status">{copy.noTabs}</p>}
      </nav>
      <button className={css.expansion} type="button" aria-expanded={sidebar.expanded}
        onClick={() => { dismiss(); actions.toggleExpanded(sidebar.sessionId!) }}>{sidebar.expanded ? copy.collapse : copy.expand}</button>
    </div>, trigger.current?.ownerDocument.body ?? document.body)}
  </>
}
