import { useEffect, useState } from 'react'
import { NATIVE_TERMINAL_FONTS, NATIVE_UI_FONTS, nativeFontPreset, type NativeAppearance } from '../../shared/native-appearance.ts'
import { sanitizeCustomFontInput } from '../../shared/fonts.ts'
import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import css from './PrismSettings.module.css'

export interface NativeTypographyActions {
  setFamily(role: 'text' | 'terminal', family: string): void
  setSize(role: 'text' | 'terminal', size: number): void
}

function FontRow({ role, appearance, actions, locale }: { role: 'text' | 'terminal'; appearance: NativeAppearance; actions: NativeTypographyActions; locale: PrismLocaleCode }) {
  const t = (key: Parameters<typeof translatePrism>[1]) => translatePrism(locale, key)
  const presets = role === 'text' ? NATIVE_UI_FONTS : NATIVE_TERMINAL_FONTS
  const family = appearance.fontFamilies?.[role] ?? ''
  const [selected, setSelected] = useState(() => nativeFontPreset(family, presets))
  const [draft, setDraft] = useState(family)
  const [invalid, setInvalid] = useState(false)
  const title = t(role === 'text' ? 'uiFontTitle' : 'terminalFontTitle')
  useEffect(() => { setSelected(nativeFontPreset(family, presets)); setDraft(family) }, [family, presets])
  function commit() {
    const clean = sanitizeCustomFontInput(draft)
    setInvalid(clean.hadRejected)
    if (clean.hadRejected) return
    actions.setFamily(role, clean.normalized)
  }
  return <div className={css.row}>
    <span className={css.rowTitle}>{title}</span>
    <div className={css.actionRow}>
      <select className={css.select} aria-label={title} data-prism-native-font={role} data-appearance-target={role === 'text' ? 'uiFont' : 'terminalFont'} value={selected} onChange={event => {
        const next = event.target.value
        setSelected(next)
        setInvalid(false)
        if (next !== 'custom') actions.setFamily(role, presets[next as keyof typeof presets])
      }}>
        {Object.keys(presets).map(key => <option key={key} value={key}>{key === 'default' ? t('chatFontDefault') : key === 'custom' ? t('chatFontCustom') : key}</option>)}
      </select>
      {selected === 'custom' && <input type="text" className={css.wbInput} aria-label={`${title} ${t('chatFontCustom')}`} data-prism-native-font-custom={role}
        value={draft} aria-invalid={invalid} onChange={event => { setDraft(event.target.value); setInvalid(false) }} onBlur={commit}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); commit() } }} />}
      {invalid && <span className={css.warnMsg} role="alert">{t('fontInvalidHint')}</span>}
    </div>
  </div>
}

export function NativeTypographySettings({ appearance, actions, locale }: { appearance: NativeAppearance; actions: NativeTypographyActions; locale: PrismLocaleCode }) {
  return <div data-prism-native-typography="">
    <FontRow role="text" appearance={appearance} actions={actions} locale={locale} />
    <FontRow role="terminal" appearance={appearance} actions={actions} locale={locale} />
    <label className={css.row}>
      <span className={css.rowTitle}>{translatePrism(locale, 'uiFontSizeTitle')}</span>
      <select className={css.select} data-prism-native-font-size="text" value={appearance.fontSizes?.text ?? 14}
        onChange={event => actions.setSize('text', Number(event.target.value))}>
        {Array.from({ length: 13 }, (_, index) => index + 10).map(size => <option key={size} value={size}>{size}px</option>)}
      </select>
    </label>
  </div>
}
