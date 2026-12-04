/** A compact start page over native registered tools; resource owners keep their tabs and lifetimes. */
import { useState, useSyncExternalStore, type ComponentType, type CSSProperties } from 'react'
import { AnimatedIcon } from './theme/client/ui/AnimatedIcon.tsx'
import css from './native-guide.module.css'

export interface NativeGuideEntry {
  id: string
  providerId: string
  kind: string
  title: () => string
  icon?: ComponentType<{ size?: number }>
}

export interface NativeRecentWebsite { url: string; title: string }

/** In-window recents contain only visited website origins/paths, never authentication queries. */
export function createNativeWebHistory() {
  let snapshot: readonly NativeRecentWebsite[] = []
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    record(url: string) {
      let parsed: URL
      try { parsed = new URL(url) } catch { return }
      if (!['https:', 'http:'].includes(parsed.protocol)) return
      const safe = `${parsed.origin}${parsed.pathname}`
      snapshot = [{ url: safe, title: `${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname}` }, ...snapshot.filter(item => item.url !== safe)].slice(0, 5)
      for (const listener of listeners) listener()
    },
  }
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

/** Registered through the native guide replacement seam; no browser or terminal implementation is replaced. */
export function NativeGuide({ useTabInfo, useGuideEntries, useLanguage, history, onVisit, canBrowse = () => true, openExternal }: {
  useTabInfo: () => { tab: { actions: { openTab: (kind: string, options?: object) => void } } }
  useGuideEntries: <T>(select: (entries: readonly NativeGuideEntry[]) => T) => T
  useLanguage: <T>(select: (language: string) => T) => T
  history: ReturnType<typeof createNativeWebHistory>
  onVisit: (url: string) => void
  canBrowse?: () => boolean
  openExternal?: (url: string) => void
}) {
  const { tab } = useTabInfo()
  const entries = useGuideEntries(value => value)
  const language = useLanguage(value => value)
  const recent = useSyncExternalStore(history.subscribe, history.getSnapshot)
  const zh = language.toLowerCase().startsWith('zh')
  const [query, setQuery] = useState('')
  const [more, setMore] = useState(false)
  const filtered = entries.filter(entry => entry.title().toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const visible = more || query ? filtered : filtered.slice(0, 4)
  const website = guideWebsite(query)
  function openWebsite(url: string) {
    onVisit(url)
    if (canBrowse()) tab.actions.openTab('browser', { params: { url }, replaceTab: true })
    else openExternal?.(url)
  }
  return <section className={css.root} data-prism-native-guide="" aria-label={zh ? '新标签页' : 'New tab'}>
    <div className={css.content}>
      <form className={css.search} onSubmit={event => {
        event.preventDefault()
        if (website) openWebsite(website)
        else if (filtered.length === 1) tab.actions.openTab(filtered[0]!.kind, { replaceTab: true })
      }}>
        <AnimatedIcon name="search" size={16} motionLevel="off" />
        <input aria-label={zh ? '搜索工具或输入 URL' : 'Search tools or enter a URL'} placeholder={zh ? '搜索工具或输入 URL' : 'Search tools or enter a URL'}
          value={query} onChange={event => { setQuery(event.target.value) }} autoComplete="off" spellCheck={false} />
      </form>
      <div className={css.heading}><h2>{zh ? '打开' : 'Open'}</h2>
        {entries.length > 4 && <button type="button" aria-label={zh ? '更多工具' : 'More tools'} aria-expanded={more} onClick={() => { setMore(!more) }}>
          <AnimatedIcon name="more-horizontal" size={17} motionLevel="off" />
        </button>}
      </div>
      {website ? <button className={css.website} type="button" onClick={() => { openWebsite(website) }}>
        <AnimatedIcon name="arrow-up" size={17} motionLevel="off" /><span>{website}<small>{zh ? '在内置浏览器打开' : 'Open in the built-in browser'}</small></span>
      </button> : visible.length ? <div className={css.entries} style={{ '--prism-guide-columns': Math.min(4, visible.length) } as CSSProperties}>
        {visible.map(entry => {
          const Icon = entry.icon
          return <button key={`${entry.providerId}:${entry.id}`} type="button" data-prism-guide-entry={entry.kind} onClick={() => { tab.actions.openTab(entry.kind, { replaceTab: true }) }}>
            {Icon ? <Icon size={18} /> : <AnimatedIcon name="folder" size={18} motionLevel="off" />}<span>{entry.title()}</span>
          </button>
        })}
      </div> : <p className={css.empty} role="status">{zh ? '没有匹配的工具。输入完整网址以打开网页。' : 'No matching tools. Enter a full URL to open a website.'}</p>}
      {recent.length > 0 && !query && <><div className={css.heading}><h2>{zh ? '最近打开' : 'Recently opened'}</h2></div>
        <div className={css.recents}>{recent.map(item => <button className={css.website} key={item.url} type="button" onClick={() => { openWebsite(item.url) }}>
          <AnimatedIcon name="clock" size={17} motionLevel="off" /><span>{item.title}<small>{zh ? '网站' : 'Website'}</small></span>
        </button>)}</div>
      </>}
    </div>
  </section>
}
