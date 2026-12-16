/** Additive navigation for native open tabs. This component never renders or retains their bodies. */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react'
import { useSidebarHover, type SidebarPresentation } from './native-sidebar-hover.ts'
import { isCompletionReady, NativeTabCompletion, subagentSessionId } from './native-sidebar-completion.ts'
import { createPortal } from 'react-dom'
import { createNativeTerminalTitles, type NativeTerminalTitleSource } from './native-terminal-titles.ts'
import { AnimatedIcon } from './theme/client/ui/AnimatedIcon.tsx'
import { resolvePrismLocale, translatePrism } from './theme/shared/i18n.ts'
import {
  mapNativeSidebarTabs, nativeSidebarCopy, nativeTabMarks, normalizeNativeSidebarPreferences,
  type NativeSidebarOpenTab, type NativeSidebarPreferences, type NativeSidebarTabRecord, type NativeTabRole, type NativeTabSessions, type NativeTabStatuses,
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
  setHoverExpand?(value: 'on' | 'off'): void | Promise<void>
  readonly sessionList?: NativeSidebarObservable<NativeTabSessions>
  readonly sessionStatus?: NativeSidebarObservable<NativeTabStatuses | undefined>
  /** Both ids fence an event from an outgoing Session. */
  activate(sessionId: string, tabId: string, expected?: NativeSidebarTabRecord): void
  toggleExpanded(sessionId: string): void
  /** Inventory does not notify on focus/title-only changes; sample again when the navigator opens. */
  refresh(): void
}

/** Session status is an optional service; only an open child navigator needs its notifications. */
export function nativeSidebarStatusSource() {
  let source: NativeSidebarObservable<NativeTabStatuses> | undefined
  const listeners = new Set<() => void>()
  const notify = () => { for (const listener of listeners) listener() }
  let off: (() => void) | undefined
  return {
    getSnapshot: () => source?.getSnapshot(),
    subscribe(listener: () => void) {
      listeners.add(listener)
      if (listeners.size === 1) off = source?.subscribe(notify)
      return () => {
        listeners.delete(listener)
        if (!listeners.size) { off?.(); off = undefined }
      }
    },
    attach(next: NativeSidebarObservable<NativeTabStatuses>) {
      off?.()
      source = next
      off = listeners.size ? next.subscribe(notify) : undefined
      notify()
      return () => {
        if (source !== next) return
        off?.(); off = undefined; source = undefined
        notify()
      }
    },
  }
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
    activate(expectedSessionId, tabId, expected) {
      if (disposed) return
      const sessionId = runtime.mounted.getSnapshot()
      if (sessionId === undefined || sessionId !== expectedSessionId) return
      const record = mapNativeSidebarTabs(runtime.openTabs.getSnapshot(), sessionId, runtime.tabsIn(sessionId)).find(tab => tab.id === tabId)
      if (record && (!expected || (record.kind === expected.kind && record.contentId === expected.contentId))) {
        // Reveal before focusing so the final focus still belongs to the selected native tab, including a float.
        if (!runtime.isExpanded()) {
          runtime.toggleExpanded()
          // Revealing a collapsed panel can synchronously replace the active
          // session or reuse a tab id for a different resource.
          if (disposed || runtime.mounted.getSnapshot() !== sessionId) return
          const visible = mapNativeSidebarTabs(runtime.openTabs.getSnapshot(), sessionId, runtime.tabsIn(sessionId))
          if (!visible.some(tab => tab.id === record.id && tab.contentId === record.contentId && tab.kind === record.kind)) {
            refresh()
            return
          }
        }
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
  return <EnabledNativeSidebar useNativeSidebar={useNativeSidebar} useLanguage={useLanguage} actions={actions} preferences={preferences} />
}

function EnabledNativeSidebar({ useNativeSidebar, useLanguage, actions, preferences }: Omit<NativeSidebarProps, 'useSidebarPreferences'> & { preferences: NativeSidebarPreferences }) {
  const sidebar = useNativeSidebar(value => value)
  const language = useLanguage(value => value)
  if (sidebar.sessionId === undefined) return null
  return <NativeSidebarControl key={sidebar.sessionId} sidebar={sidebar} language={language} actions={actions} preferences={preferences} />
}

// Adapted from RMvdesi/obsidian-prism beta.10 vtabs-dom-actions.js, GPL-3.0-only.
// Only the Prism navigator owns these icons. The resource's original mark stays in place.
function TabRoleIcon({ role }: { role: NativeTabRole }) {
  return <svg data-prism-tab-role={role} width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor"
    strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {role === 'director' && <><path d="M8 1.8 L13.4 8 L8 14.2 L2.6 8 Z" /><line x1="2.6" y1="8" x2="13.4" y2="8" opacity="0.48" /></>}
    {role === 'audit' && <><path d="M8 1.8 L13 3.8 V7.9 C13 11 10.9 13.2 8 14.2 C5.1 13.2 3 11 3 7.9 V3.8 Z" /><polyline points="5.8 7.9 7.4 9.5 10.3 6.4" /></>}
    {role === 'eng' && <><polyline points="5.6 4.6 2.4 8 5.6 11.4" /><polyline points="10.4 4.6 13.6 8 10.4 11.4" /><line x1="8.9" y1="3.4" x2="7.1" y2="12.6" /></>}
    {role === 'agent' && <><circle cx="8" cy="8" r="1.9" /><path d="M2.6 8 C4.4 5 6.2 3.9 8 3.9 C9.8 3.9 11.6 5 13.4 8 C11.6 11 9.8 12.1 8 12.1 C6.2 12.1 4.4 11 2.6 8 Z" opacity="0.62" /></>}
  </svg>
}

function ExpansionIcon({ expanded }: { expanded: boolean }) {
  const rail = expanded ? '13.5' : '2.5'
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <line x1={rail} y1="3.5" x2={rail} y2="12.5" opacity="0.72" />
    <polyline points={expanded ? '3 4.5 6.5 8 3 11.5' : '8.5 4.5 5 8 8.5 11.5'} />
    <polyline points={expanded ? '7.5 4.5 11 8 7.5 11.5' : '13 4.5 9.5 8 13 11.5'} />
  </svg>
}

const noSubscription = () => () => {}
const noSessions = () => undefined

function HoverMenu({ point, anchor, copy, checked, writable, change, onClose }: {
  point: { x: number; y: number }; anchor: HTMLElement; copy: ReturnType<typeof nativeSidebarCopy>
  checked: boolean; writable: boolean; change: NonNullable<NativeSidebarActions['setHoverExpand']>
  onClose: (value: undefined) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  useLayoutEffect(() => {
    const menu = root.current!, doc = anchor.ownerDocument, win = doc.defaultView!
    menu.style.left = `${Math.max(8, Math.min(point.x, win.innerWidth - menu.offsetWidth - 8))}px`
    menu.style.top = `${Math.max(8, Math.min(point.y, win.innerHeight - menu.offsetHeight - 8))}px`
    menu.querySelector('button')?.focus({ preventScroll: true })
    const close = () => onClose(undefined)
    function outside(event: Event) { if (!(event.target instanceof Node) || !menu.contains(event.target)) close() }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return
      event.preventDefault(); event.stopPropagation()
      close(); anchor.focus({ preventScroll: true })
    }
    doc.addEventListener('pointerdown', outside, true)
    doc.addEventListener('focusin', outside, true)
    doc.addEventListener('keydown', escape, true)
    win.addEventListener('resize', close)
    win.addEventListener('blur', close)
    win.addEventListener('scroll', outside, true)
    return () => {
      doc.removeEventListener('pointerdown', outside, true)
      doc.removeEventListener('focusin', outside, true)
      doc.removeEventListener('keydown', escape, true)
      win.removeEventListener('resize', close)
      win.removeEventListener('blur', close)
      win.removeEventListener('scroll', outside, true)
    }
  }, [point, onClose, anchor, failed])
  async function toggle() {
    if (!writable || saving) return
    setSaving(true); setFailed(false)
    try { await change(checked ? 'off' : 'on') }
    catch { setFailed(true) }
    finally { setSaving(false) }
  }
  return createPortal(<div role="menu" className={css.hoverMenu} aria-label={copy.hoverAutoExpand} ref={root}>
    <button type="button" role="menuitemcheckbox" aria-checked={checked} aria-disabled={!writable || saving} onClick={toggle}>
      <span aria-hidden="true">{checked ? '✓' : ''}</span>{copy.hoverAutoExpand}
    </button>
    {failed && <div role="alert">{copy.saveError}</div>}
  </div>, anchor.ownerDocument.body)
}

function NativeSidebarControl({ sidebar, language, actions, preferences }: { sidebar: NativeSidebarSnapshot; language: string; actions: NativeSidebarActions; preferences: NativeSidebarPreferences }) {
  const copy = nativeSidebarCopy(language)
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const lastFocusedRow = useRef<HTMLButtonElement | null>(null)
  const [mode, setMode] = useState<SidebarPresentation>('closed')
  const [menu, setMenu] = useState<{ x: number; y: number }>()
  const hover = preferences.sidePanelHoverExpand === 'on'
  const open = mode !== 'closed'
  const [top, setTop] = useState(56)
  const [focusedId, setFocusedId] = useState<string>()
  const close = useCallback(() => setMode('closed'), [])
  const reveal = useCallback((next: SidebarPresentation) => {
    actions.refresh()
    setFocusedId(undefined)
    setTop(Math.max(8, (trigger.current?.getBoundingClientRect().bottom ?? 48) + 8))
    setMode(next)
  }, [actions])
  const preview = useCallback(() => reveal('preview'), [reveal])
  useSidebarHover(trigger, panel, hover && !menu, mode, preview, close)
  useLayoutEffect(() => { if (mode === 'preview' && !hover) close() }, [hover, mode, close])
  function preferencesMenu(event: MouseEvent | KeyboardEvent) {
    if (!actions.setHoverExpand || event.defaultPrevented) return
    event.preventDefault()
    event.stopPropagation()
    const rect = trigger.current!.getBoundingClientRect()
    close()
    setMenu('clientX' in event && (event.clientX || event.clientY)
      ? { x: event.clientX, y: event.clientY } : { x: rect.left, y: rect.bottom })
  }
  function menuKey(event: KeyboardEvent) {
    if (!event.nativeEvent.isComposing && (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) preferencesMenu(event)
  }
  const roster = open && sidebar.tabs.some(tab => tab.kind === 'subagentchat' || tab.kind === 'subagent') ? actions.sessionList : undefined
  const sessions = useSyncExternalStore(roster?.subscribe ?? noSubscription, roster?.getSnapshot ?? noSessions, noSessions)
  const status = roster && actions.sessionStatus
  const statuses = useSyncExternalStore(status?.subscribe ?? noSubscription, status?.getSnapshot ?? noSessions, noSessions)
  const rows = useMemo(() => open ? nativeTabMarks(sidebar.tabs, sidebar.sessionId, sessions, statuses) : [], [open, sidebar.tabs, sidebar.sessionId, sessions, statuses])
  const [causticTabs, setCausticTabs] = useState<ReadonlySet<string>>(() => new Set())
  const completionRef = useRef<NativeTabCompletion>()
  completionRef.current ??= new NativeTabCompletion(setCausticTabs)
  const completion = completionRef.current
  const completionRows = useMemo(() => rows.map(row => {
    const childId = row.role === undefined ? undefined : subagentSessionId(row.tab, true)
    const status = childId === undefined ? undefined : statuses?.get(childId)
    return {
      ...row,
      confirmedChild: row.role !== undefined,
      ready: childId !== undefined && isCompletionReady(row.tab.id === sidebar.activeTabId, row.running, status),
    }
  }), [rows, statuses, sidebar.activeTabId])
  const completionInput = useMemo(() => completionRows.map(({ tab, confirmedChild, running }) => ({ tab, confirmedChild, running })), [completionRows])
  const runningLabel = translatePrism(resolvePrismLocale(language), 'organizationRunning')
  const readyLabel = translatePrism(resolvePrismLocale(language), 'organizationUnread')
  const rovingId = sidebar.tabs.some(tab => tab.id === focusedId) ? focusedId
    : sidebar.tabs.some(tab => tab.id === sidebar.activeTabId) ? sidebar.activeTabId : sidebar.tabs[0]?.id

  useLayoutEffect(() => {
    const doc = trigger.current?.ownerDocument ?? (typeof document === 'undefined' ? undefined : document)
    completion.sync({
      open,
      activeTabId: sidebar.activeTabId,
      rows: completionInput,
      statuses,
    }, doc)
  }, [completion, open, sidebar.activeTabId, completionInput, statuses])
  useLayoutEffect(() => () => completion.dispose(), [completion])

  useEffect(() => {
    if (!open) return
    const doc = trigger.current?.ownerDocument
    const win = doc?.defaultView
    if (!doc || !win) return
    const selected = panel.current?.querySelector<HTMLButtonElement>('[data-prism-native-tab][tabindex="0"]')
    if (mode === 'manual' && !panel.current?.contains(doc.activeElement)) (selected ?? panel.current)?.focus()
    function outside(event: PointerEvent) {
      const target = event.target as Node | null
      if (target && !panel.current?.contains(target) && !trigger.current?.contains(target)) close()
    }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      if (mode === 'preview') { close(); return }
      if (!(event.target instanceof Node) || !panel.current?.contains(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      close()
      trigger.current?.focus({ preventScroll: true })
    }
    function resize() {
      if (panel.current?.contains(doc!.activeElement)) trigger.current?.focus({ preventScroll: true })
      close()
    }
    doc.addEventListener('pointerdown', outside)
    doc.addEventListener('keydown', escape)
    win.addEventListener('resize', resize)
    return () => {
      doc.removeEventListener('pointerdown', outside)
      doc.removeEventListener('keydown', escape)
      win.removeEventListener('resize', resize)
    }
  }, [open, mode, close])

  useLayoutEffect(() => {
    if (mode !== 'manual' || !lastFocusedRow.current || lastFocusedRow.current.isConnected) return
    const doc = panel.current?.ownerDocument
    if (!doc || doc.activeElement !== doc.body) return
    // A native tab can close while its navigation row has focus. Repair only
    // that removed row's focus; other controls and native resources keep theirs.
    const selected = panel.current?.querySelector<HTMLButtonElement>('[data-prism-native-tab][tabindex="0"]')
    ;(selected ?? panel.current)?.focus({ preventScroll: true })
  }, [mode, rovingId, sidebar.tabs])

  function dismiss() { close(); trigger.current?.focus({ preventScroll: true }) }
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
      onContextMenu={preferencesMenu} onKeyDown={menuKey}
      onClick={() => { if (mode === 'manual') close(); else reveal('manual') }}>
      <AnimatedIcon name="panel-left" size={16} motionLevel="off" />
    </button>
    {menu && actions.setHoverExpand && <HoverMenu point={menu} anchor={trigger.current!} copy={copy} checked={hover}
      writable={preferences.writable !== false} change={actions.setHoverExpand} onClose={setMenu} />}
    {open && createPortal(<div ref={panel} id={id} className={css.panel} style={{ '--prism-native-nav-top': `${top}px` } as CSSProperties} role="dialog" aria-modal="false"
      aria-label={copy.navigation} tabIndex={-1} data-prism-native-sidebar="" data-session-id={sidebar.sessionId}
      data-prism-nav-mode={mode} onContextMenu={preferencesMenu} onKeyDown={menuKey}
      onFocus={() => { if (mode === 'preview') setMode('manual') }}
      onBlur={event => {
        const target = event.relatedTarget as Node | null
        if (target && !event.currentTarget.contains(target) && !trigger.current?.contains(target)) close()
      }}>
      <div className={css.heading}><div><strong>{copy.navigation}</strong><small>{copy.currentSession}</small></div>
        <button className={css.iconButton} type="button" aria-label={copy.close} onClick={dismiss}>×</button>
      </div>
      <nav className={css.navigation} aria-label={copy.navigation} onKeyDown={navigate}>
        {completionRows.length ? <ul>{completionRows.map(({ tab, role, running, count, ordinal, dark, light, ready }) => {
          const caustic = causticTabs.has(tab.id)
          return <li key={tab.id}>
            <button type="button" data-prism-native-tab={tab.id} aria-current={tab.id === sidebar.activeTabId ? 'page' : undefined}
              data-prism-tab-caustic={caustic ? '' : undefined}
              style={{ '--prism-tab-dark': dark, '--prism-tab-light': light } as CSSProperties}
              aria-description={[ordinal && `${ordinal} / ${count}`, running && runningLabel, ready && readyLabel].filter(Boolean).join(' · ') || undefined}
              tabIndex={tab.id === rovingId ? 0 : -1} title={tab.title || tab.kind}
              onFocus={event => { lastFocusedRow.current = event.currentTarget; setFocusedId(tab.id) }}
              onClick={() => { close(); actions.activate(sidebar.sessionId!, tab.id, tab) }}>
              <span className={css.tabTitle}>{role && <TabRoleIcon role={role} />}{tab.title || tab.kind}</span>{' '}
              <small>
                {running && <span className={css.running} data-prism-tab-running="" aria-hidden="true" title={runningLabel} />}
                {ready && !caustic && <span className={css.ready} data-prism-tab-ready="" aria-hidden="true" title={readyLabel} />}
                {tab.kind}
              </small>
              {ordinal && <span aria-hidden="true" className={css.ordinal} data-prism-tab-ordinal={ordinal}>#{ordinal}</span>}
            </button>
          </li>
        })}</ul> : <p role="status">{copy.noTabs}</p>}
      </nav>
      <button className={css.expansion} type="button" aria-expanded={sidebar.expanded}
        onClick={() => { dismiss(); actions.toggleExpanded(sidebar.sessionId!) }}>
        <ExpansionIcon expanded={sidebar.expanded} />{sidebar.expanded ? copy.collapse : copy.expand}
      </button>
    </div>, trigger.current?.ownerDocument.body ?? document.body)}
  </>
}
