/** A compact start page over native registered tools; resource owners keep their tabs and lifetimes. */
import { useEffect, useId, useRef, useState, type ComponentType, type CSSProperties } from 'react'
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
  title: () => string
  icon?: ComponentType<{ size?: number }>
}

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
  useTabInfo: () => { tab: { actions: { openTab: (kind: string, options?: object) => void; close: () => void } } }
  useGuideEntries: <T>(select: (entries: readonly NativeGuideEntry[]) => T) => T
  useLanguage: <T>(select: (language: string) => T) => T
  useSidebarPreferences?: NativeSidebarPreferencesHook
  /** Persistence is supplied by the native configuration form, never localStorage. */
  setHiddenDockTabs?: (value: string) => void | Promise<void>
  canBrowse?: () => boolean
  openExternal?: (url: string) => void
}

const useDefaultSidebarPreferences: NativeSidebarPreferencesHook = select => select(DEFAULT_NATIVE_SIDEBAR_PREFERENCES)

/** Registered through the native guide replacement seam; no browser or terminal implementation is replaced. */
export function NativeGuide({ useTabInfo, useGuideEntries, useLanguage, useSidebarPreferences = useDefaultSidebarPreferences,
  setHiddenDockTabs, canBrowse = () => true, openExternal }: NativeGuideProps) {
  const { tab } = useTabInfo()
  const entries = useGuideEntries(value => value)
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
          return <button key={nativeGuideEntryIdentity(entry)} type="button" data-prism-guide-entry={entry.kind}
            data-prism-guide-identity={nativeGuideEntryIdentity(entry)} onClick={() => { openNativeTab(entry.kind) }}>
            {Icon ? <Icon size={18} /> : <AnimatedIcon name="folder" size={18} motionLevel="off" />}<span>{entry.title()}</span>
          </button>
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
