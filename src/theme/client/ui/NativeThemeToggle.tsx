/** Native theme quick switch; right-click or hold restores the system preference. */
import { useEffect, useRef, useState } from 'react'
import type { SnapshotSelectorHook, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import { translatePrism } from '../../shared/i18n.ts'
import type { createPrismStore } from '../store.ts'
import type { NativeThemeTransition } from '../runtime/native-theme-transition.ts'
import css from './NativeThemeToggle.module.css'

interface ThemeSnapshot { preference: string; active: { colorScheme: 'light' | 'dark' } }
export function NativeThemeToggle({ useStore, useNativeTheme, transition }: PropsStore<ReturnType<typeof createPrismStore>> & {
  useNativeTheme: SnapshotSelectorHook<ThemeSnapshot>
  transition: NativeThemeTransition
}) {
  const enabled = useStore(state => state.settings.enabled)
  const locale = useStore(state => state.localeCode)
  const theme = useNativeTheme(snapshot => snapshot)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const held = useRef(false)
  const [error, setError] = useState(false)
  const t = (key: Parameters<typeof translatePrism>[1]) => translatePrism(locale, key)
  const clear = () => { clearTimeout(timer.current); timer.current = undefined }
  useEffect(() => { held.current = false; return clear }, [enabled])
  const change = (element: HTMLElement, system = false) => {
    const rect = element.getBoundingClientRect()
    const origin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    setError(false)
    void (system ? transition.set('system', origin) : transition.toggle(origin)).catch(() => setError(true))
  }
  if (!enabled) return null
  const label = `${t('themeTitle')} · ${t(theme.active.colorScheme === 'dark' ? 'themeDark' : 'themeLight')} · ${t('themeToggleHint')}`
  return <button type="button" className={css.toggle} data-prism-theme-toggle="" data-preference={theme.preference}
    title={error ? t('operationError') : label} aria-label={error ? t('operationError') : label}
    onPointerDown={event => {
      if (event.button !== 0) return
      clear(); held.current = false
      const button = event.currentTarget
      timer.current = setTimeout(() => { timer.current = undefined; held.current = true; change(button, true) }, 550)
    }}
    onPointerUp={clear} onPointerLeave={clear} onPointerCancel={() => { clear(); held.current = false }}
    onClick={event => { clear(); if (held.current) held.current = false; else change(event.currentTarget) }}
    onContextMenu={event => { event.preventDefault(); clear(); change(event.currentTarget, true) }}>
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      {theme.active.colorScheme === 'dark'
        ? <path d="M20.2 12A6.2 6.2 0 0 1 12.4 4.2a7.8 7.8 0 1 0 7.8 7.8z" />
        : <path d="M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M12 4v1.8m0 12.4V20M4 12h1.8m12.4 0H20M6.3 6.3l1.3 1.3m8.8 8.8 1.3 1.3m0-11.4-1.3 1.3M7.6 16.4l-1.3 1.3" />}
    </svg>
  </button>
}
