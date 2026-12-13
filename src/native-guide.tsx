/** A compact start page over native registered tools; resource owners keep their tabs and lifetimes. */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentType, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { AnimatedIcon } from './theme/client/ui/AnimatedIcon.tsx'
import type { NativeSidebarPreferencesHook } from './native-sidebar.tsx'
import {
  DEFAULT_NATIVE_SIDEBAR_PREFERENCES, encodeHiddenDockTabs, isNativeGuideEntryHidden,
  nativeGuideEntryAliases, nativeGuideEntryIdentity, nativeSidebarCopy, normalizeNativeSidebarPreferences,
  parseHiddenDockTabs, setNativeGuideEntryHidden,
} from './theme/shared/native-sidebar.ts'
import css from './native-guide.module.css'

export interface NativeGuideEntry {
  id: string
  providerId: string
  kind: string
  commandId?: string
  title: () => string
  icon?: ComponentType<{ size?: number }>
}

interface GuideShortcut {
  readonly id: string
  readonly aria?: string
  readonly keys: readonly string[]
}

interface TerminalLaunchShells {
  readonly shells: readonly { readonly name: string; readonly path: string }[]
  readonly selectedShell?: string
}

interface GuideTerminals {
  launchShells(sessionId: string, signal: AbortSignal): Promise<TerminalLaunchShells>
  selectShell(path: string): void
}

type TerminalTranslate = (key: 'shell' | 'shellLoading' | 'shellEmpty' | 'failed' | 'retry', params?: { message: string }) => string

/** Accept only website addresses; a search query never becomes a guessed external request. */
export function guideWebsite(value: string): string | undefined {
  const input = value.trim()
  const candidate = /^https?:\/\//i.test(input) ? input
    : /^(?:localhost(?::\d+)?|(?:[\w-]+\.)+[\w-]+)(?::\d+)?(?:[/?#]|$)/i.test(input) ? `https://${input}` : undefined
  if (!candidate || /\s/.test(candidate)) return undefined
  try {
    const parsed = new URL(candidate)
    if (parsed.username || parsed.password) return undefined
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') parsed.protocol = /^https:/i.test(input) ? 'https:' : 'http:'
    return parsed.href
  } catch { return undefined }
}

export interface NativeGuideProps {
  useTabInfo: () => { tab: {
    id?: string
    visible?: boolean
    signal?: AbortSignal
    actions: { openTab: (kind: string, options?: object) => void; close: () => void }
  } }
  /** Session slot identity and the terminal provider's sidebarTerminal locale seat. */
  sessionId?: string
  t?: TerminalTranslate
  getWebTerminals?: () => Partial<GuideTerminals> | undefined
  useGuideEntries: <T>(select: (entries: readonly NativeGuideEntry[]) => T) => T
  useShortcuts?: <T>(select: (entries: readonly GuideShortcut[]) => T) => T
  useLanguage: <T>(select: (language: string) => T) => T
  useSidebarPreferences?: NativeSidebarPreferencesHook
  /** Persistence is supplied by the native configuration form, never localStorage. */
  setHiddenDockTabs?: (value: string) => void | Promise<void>
  canBrowse?: () => boolean
  openExternal?: (url: string) => void
}

const useDefaultSidebarPreferences: NativeSidebarPreferencesHook = select => select(DEFAULT_NATIVE_SIDEBAR_PREFERENCES)
const useNoShortcuts: NonNullable<NativeGuideProps['useShortcuts']> = select => select([])

function supportsShells(service?: Partial<GuideTerminals>): service is GuideTerminals {
  return typeof service?.launchShells === 'function' && typeof service.selectShell === 'function'
}

type ShellMenu = { phase: 'loading' } | { phase: 'ready'; choices: TerminalLaunchShells } | { phase: 'failed'; message: string }

/** Each visible occurrence owns its menu. The tab signal alone survives a session switch. */
function ShellPicker({ sessionId, signal, t, getWebTerminals, launch }: {
  sessionId: string
  signal?: AbortSignal
  t: TerminalTranslate
  getWebTerminals: NonNullable<NativeGuideProps['getWebTerminals']>
  launch: (path: string) => void
}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const request = useRef<AbortController | undefined>(undefined)
  const [state, setState] = useState<ShellMenu>()
  const open = state !== undefined
  const close = useCallback(() => {
    request.current?.abort()
    setState(undefined)
  }, [])

  useLayoutEffect(() => {
    signal?.addEventListener('abort', close)
    return () => {
      signal?.removeEventListener('abort', close)
      request.current?.abort()
    }
  }, [signal, close])

  async function load() {
    const terminals = getWebTerminals()
    if (!supportsShells(terminals) || signal?.aborted) return close()
    request.current?.abort()
    const lifetime = new AbortController()
    request.current = lifetime
    setState({ phase: 'loading' })
    try {
      const choices = await terminals.launchShells(sessionId, lifetime.signal)
      if (!lifetime.signal.aborted) setState({ phase: 'ready', choices })
    } catch (error) {
      if (!lifetime.signal.aborted) setState({ phase: 'failed', message: error instanceof Error ? error.message : String(error) })
    }
  }

  function choose(path: string) {
    const terminals = getWebTerminals()
    if (!supportsShells(terminals) || signal?.aborted || request.current?.signal.aborted) return close()
    terminals.selectShell(path)
    close()
    launch(path)
  }

  useLayoutEffect(() => {
    const anchor = trigger.current, panel = menu.current
    if (!open || !anchor || !panel) return
    const doc = anchor.ownerDocument, win = doc.defaultView!
    const rect = anchor.getBoundingClientRect()
    const below = win.innerHeight - rect.bottom - 12
    const above = rect.top - 12
    const flip = below < 240 && above > below
    panel.style.left = `${Math.max(8, Math.min(rect.right - panel.offsetWidth, win.innerWidth - panel.offsetWidth - 8))}px`
    panel.style[flip ? 'bottom' : 'top'] = `${(flip ? win.innerHeight - rect.top : rect.bottom) + 4}px`
    panel.style.maxHeight = `${Math.max(0, Math.min(320, flip ? above : below))}px`
    const outside = (event: Event) => {
      const target = event.target as Node
      if (!anchor.contains(target) && !panel.contains(target)) close()
    }
    doc.addEventListener('pointerdown', outside, true)
    doc.addEventListener('focusin', outside, true)
    win.addEventListener('resize', close)
    return () => {
      doc.removeEventListener('pointerdown', outside, true)
      doc.removeEventListener('focusin', outside, true)
      win.removeEventListener('resize', close)
    }
  }, [open, close])

  useLayoutEffect(() => {
    const panel = menu.current
    if (panel) (panel.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? panel).focus({ preventScroll: true })
  }, [state])

  function navigate(event: KeyboardEvent<HTMLElement>) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
      || event.ctrlKey || event.altKey || event.metaKey) return
    if (open && (event.key === 'Escape' || event.key === 'Tab')) {
      if (event.key === 'Escape') event.preventDefault()
      event.stopPropagation()
      close()
      trigger.current?.focus({ preventScroll: true })
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault()
      event.stopPropagation()
      if (!open) return void load()
      const items = Array.from(menu.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
      if (!items.length) return
      const index = items.indexOf(event.target as HTMLButtonElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
      items[next]?.focus()
    }
  }

  if (signal?.aborted) return null
  const label = t('shell')
  return <>
    <button type="button" ref={trigger} className={css.shellTrigger} aria-label={label} title={label}
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      onKeyDown={navigate} onClick={() => { if (open) close(); else void load() }}>
      <AnimatedIcon name="chevron-down" size={15} motionLevel="off" />
    </button>
    {state && createPortal(<div ref={menu} id={id} role="menu" tabIndex={-1} aria-label={label} className={css.shellMenu} onKeyDown={navigate}>
      {state.phase === 'failed' ? <>
        <div role="alert">{t('failed', { message: state.message })}</div>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => { void load() }}>{t('retry')}</button>
      </> : state.phase === 'loading' || !state.choices.shells.length
        ? <div role="status">{t(state.phase === 'loading' ? 'shellLoading' : 'shellEmpty')}</div>
        : state.choices.shells.map(shell => <button type="button" key={shell.path} role="menuitemradio" tabIndex={-1}
          aria-checked={state.choices.selectedShell === shell.path} onClick={() => choose(shell.path)}>{shell.name}</button>)}
    </div>, trigger.current!.ownerDocument.body)}
  </>
}

/** Registered through the native guide replacement seam; no browser or terminal implementation is replaced. */
export function NativeGuide({ useTabInfo, useGuideEntries, useShortcuts = useNoShortcuts, useLanguage, useSidebarPreferences = useDefaultSidebarPreferences,
  setHiddenDockTabs, canBrowse = () => true, openExternal, sessionId, t, getWebTerminals }: NativeGuideProps) {
  const { tab } = useTabInfo()
  const entries = useGuideEntries(value => value)
  const shortcuts = useShortcuts(value => value)
  const language = useLanguage(value => value)
  const preferences = normalizeNativeSidebarPreferences(useSidebarPreferences(value => value))
  const copy = nativeSidebarCopy(language)
  const hidden = parseHiddenDockTabs(preferences.hiddenDockTabs)
  const unsupported = hidden.format === 'legacy' || hidden.format === 'invalid'
  const knownIdentities = new Set(entries.flatMap(nativeGuideEntryAliases))
  const unavailable = hidden.identities.filter(identity => !knownIdentities.has(identity))
  const [query, setQuery] = useState('')
  const [more, setMore] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const busy = useRef(false)
  const live = useRef(false)
  const managementId = useId()
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const writable = setHiddenDockTabs !== undefined && preferences.writable !== false
  const available = entries.filter(entry => !isNativeGuideEntryHidden(entry, hidden))
  const filtered = available.filter(entry => entry.title().toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const visible = more || query ? filtered : filtered.slice(0, 4)
  const website = guideWebsite(query)
  const hiddenBrowser = entries.some(entry => entry.kind === 'browser' && isNativeGuideEntryHidden(entry, hidden))
  async function persist(value: string | undefined) {
    if (!writable || !setHiddenDockTabs || value === undefined || busy.current) return
    busy.current = true
    setPending(true)
    setError(false)
    try { await setHiddenDockTabs(value) }
    catch { if (live.current) setError(true) }
    finally { busy.current = false; if (live.current) setPending(false) }
  }
  function openNativeTab(kind: string, options: object = {}) {
    tab.actions.openTab(kind, { ...options, replaceTab: true })
    // Revealing an existing page keeps the guide; close only this guide occurrence.
    // The native close is harmless when new content already replaced it.
    tab.actions.close()
  }
  function openWebsite(url: string) {
    // Hiding a launcher is not a navigation deny-list. A submitted URL is explicit user intent.
    if (canBrowse()) openNativeTab('browser', { params: { url } })
    else openExternal?.(url)
  }
  return <section className={css.root} data-prism-native-guide="" aria-label={copy.newTab}>
    <div className={css.content}>
      <form className={css.search} onSubmit={event => {
        event.preventDefault()
        if (website) openWebsite(website)
        else if (filtered.length === 1) openNativeTab(filtered[0]!.kind)
      }}>
        <AnimatedIcon name="search" size={16} motionLevel="off" />
        <input aria-label={copy.search} placeholder={copy.search}
          value={query} onChange={event => { setQuery(event.target.value) }} autoComplete="off" spellCheck={false} />
      </form>
      <div className={css.heading}><h2>{copy.open}</h2>
        {available.length > 4 && <button type="button" aria-label={copy.more} aria-expanded={more} onClick={() => { setMore(value => !value) }}>
          <AnimatedIcon name="more-horizontal" size={17} motionLevel="off" />
        </button>}
      </div>
      {website ? <button className={css.website} type="button" onClick={() => { openWebsite(website) }}>
        <AnimatedIcon name="arrow-up" size={17} motionLevel="off" /><span>{website}<small>{canBrowse()
          ? copy.builtin : copy.external}</small></span>
      </button> : visible.length ? <div className={css.entries} style={{ '--prism-guide-columns': Math.min(4, visible.length) } as CSSProperties}>
        {visible.map(entry => {
          const Icon = entry.icon
          const identity = nativeGuideEntryIdentity(entry)
          const nativeTerminal = entry.providerId === '@deepseek-ai/dsh-client-ui-sidebar-terminal' && entry.kind === 'terminal' && entry.id === 'new'
          // rc.1's TerminalGuide looks up its own command instead of declaring it on the registry entry.
          const commandId = entry.commandId ?? (nativeTerminal ? 'terminal.new' : undefined)
          const shortcut = shortcuts.find(row => row.id === commandId)
          const launch = <button key={identity} type="button" data-prism-guide-entry={entry.kind}
            data-prism-guide-identity={identity} aria-keyshortcuts={shortcut?.aria} onClick={() => { openNativeTab(entry.kind) }}>
            {Icon ? <Icon size={18} /> : <AnimatedIcon name="folder" size={18} motionLevel="off" />}
            <span className={css.entryLabel}>{entry.title()}
              {shortcut && shortcut.keys.length > 0 && <span className={css.shortcut} data-prism-guide-shortcut={shortcut.id} aria-hidden="true">
                {shortcut.keys.map((key, index) => <kbd key={index}>{key}</kbd>)}
              </span>}
            </span>
          </button>
          if (!nativeTerminal || !sessionId || !t || !getWebTerminals || tab.visible === false || tab.signal?.aborted
            || !supportsShells(getWebTerminals())) return launch
          return <div key={identity} className={css.terminalEntry}>
            {launch}
            <ShellPicker key={`${sessionId}:${tab.id}`} sessionId={sessionId} signal={tab.signal} getWebTerminals={getWebTerminals} t={t}
              launch={shellPath => tab.actions.openTab('terminal', { replaceTab: true, params: { shellPath } })} />
          </div>
        })}
      </div> : <p className={css.empty} role="status">{copy.noMatch}</p>}
      {website && hiddenBrowser && <p className={css.notice}>{copy.directUrl}</p>}
      {unsupported && <p className={css.notice} role="status">{hidden.format === 'legacy' ? copy.legacy : copy.invalid}</p>}
      {(setHiddenDockTabs || preferences.hiddenDockTabs) && <details className={css.management} data-prism-guide-management="">
        <summary>{copy.manage}</summary>
        <div id={managementId} aria-busy={pending}>
          <p className={css.notice}>{copy.managementHint}</p>
          <ul className={css.toolList}>{entries.map(entry => <li key={nativeGuideEntryIdentity(entry)}>
            <label><input type="checkbox" checked={!isNativeGuideEntryHidden(entry, hidden)} disabled={!writable || pending || unsupported}
              onChange={event => { void persist(setNativeGuideEntryHidden(preferences.hiddenDockTabs, entry, !event.target.checked)) }} />
              <span><span>{copy.show} {entry.title()}</span><small>{nativeGuideEntryIdentity(entry)}</small></span>
            </label>
          </li>)}</ul>
          {unavailable.length > 0 && <><p className={css.notice}>{copy.hidden} · {copy.unavailable}</p>
            <ul className={css.toolList}>{unavailable.map(identity => <li key={identity} className={css.unavailable}>
              <span>{identity}</span><button type="button" disabled={!writable || pending}
                aria-label={`${copy.recover} ${identity}`} onClick={() => { void persist(encodeHiddenDockTabs(hidden.identities.filter(value => value !== identity))) }}>{copy.recover}</button>
            </li>)}</ul>
          </>}
          <button className={css.reset} type="button" disabled={!writable || pending || !preferences.hiddenDockTabs}
            onClick={() => { void persist('') }}>{copy.reset}</button>
          {pending && <p className={css.notice} role="status">{copy.saving}</p>}
          {error && <p className={css.notice} role="alert">{copy.saveError}</p>}
        </div>
      </details>}
    </div>
  </section>
}
