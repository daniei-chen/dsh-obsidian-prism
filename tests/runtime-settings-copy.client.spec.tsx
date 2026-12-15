// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RuntimeSettings } from '../src/theme/client/ui/RuntimeSettings.tsx'
import { runtimeSettingsCopy } from '../src/theme/client/ui/runtime-settings-copy.ts'
import { PRISM_LOCALE_CODES, translatePrism, type PrismLocaleCode } from '../src/theme/shared/i18n.ts'
import { nativeSidebarCopy } from '../src/theme/shared/native-sidebar.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'

afterEach(cleanup)

const terms = {
  'zh-CN': [/启用/, /停用/, /撤销.*停用.*删除/, /自动压缩/],
  'zh-TW': [/啟用/, /停用.*端點/, /復原.*停用.*刪除/, /自動壓縮/],
  en: [/Enable/, /Disable/, /Undo.*deactivation.*deletion/, /Auto-compact/],
  ja: [/有効化/, /無効化/, /無効化.*削除.*戻す/, /自動圧縮/],
  ko: [/활성화/, /비활성화/, /비활성화.*삭제.*취소/, /자동 압축/],
  es: [/Activar/, /Desactivar/, /Deshacer.*desactivación.*eliminación/, /compactación automática/],
  fr: [/Activer/, /Désactiver/, /Annuler.*désactivation.*suppression/, /compaction automatique/],
  de: [/aktivieren/, /deaktivieren/, /Deaktivierung.*Löschung.*rückgängig/, /automatische Komprimierung/],
  tr: [/Etkinleştir/, /devre dışı bırak/, /devre dışı.*silme.*geri al/, /Otomatik sıkıştırma/],
} as const satisfies Record<PrismLocaleCode, readonly [RegExp, RegExp, RegExp, RegExp]>

const hoverExpandHints: Record<PrismLocaleCode, string> = {
  'zh-CN': '悬停在纵向标签栏上时自动展开侧栏。',
  'zh-TW': '將游標停留在縱向分頁列上時，自動展開側欄。',
  en: 'Hover over the vertical tab rail to expand the sidebar automatically.',
  ja: '縦型タブにカーソルを合わせると、サイドバーを自動で展開します。',
  ko: '세로 탭 위에 포인터를 두면 사이드바가 자동으로 펼쳐집니다.',
  es: 'Pasa el cursor sobre las pestañas verticales para expandir la barra lateral automáticamente.',
  fr: 'Survolez les onglets verticaux pour déployer automatiquement le panneau latéral.',
  de: 'Beim Überfahren der vertikalen Tabs wird die Seitenleiste automatisch ausgeklappt.',
  tr: 'Dikey sekmelerin üzerine gelince kenar çubuğu otomatik genişler.',
}

describe('runtime settings copy', () => {
  it.each(PRISM_LOCALE_CODES)('describes hover expansion in %s', locale => {
    render(<RuntimeSettings nativeHost locale={locale} setField={vi.fn()}
      settings={{ ...DEFAULT_PRISM_SETTINGS, sidePanelVerticalTabs: 'on' }} />)
    const toggle = document.querySelector('[data-prism-setting="sidePanelHoverExpand"]')
    expect(toggle).not.toBeNull()
    const row = toggle?.closest('div')?.parentElement
    expect(row?.textContent).toContain(nativeSidebarCopy(locale).hoverAutoExpand)
    expect(row?.textContent).toContain(hoverExpandHints[locale])
  })

  it.each(PRISM_LOCALE_CODES)('names the profile literally and scopes undo to disable or delete in %s', locale => {
    const [enable, disable, undo] = terms[locale]
    const copy = runtimeSettingsCopy[locale]
    const name = 'A & B $& {name} 端点'
    const label = copy.enableProfile(name)
    expect(label.split(name)).toHaveLength(2)
    expect(label).toMatch(enable)
    expect(copy.disableProfile).toMatch(disable)
    expect(copy.undoProfile).toMatch(undo)
  })

  it.each(PRISM_LOCALE_CODES)('labels the existing threshold selector and preserves its values in %s', locale => {
    const setField = vi.fn()
    render(<RuntimeSettings nativeHost locale={locale} setField={setField}
      settings={{ ...DEFAULT_PRISM_SETTINGS, contextGuard: 'on', compactThreshold: '80' }} />)
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: terms[locale][3] })
    expect(select.value).toBe('80')
    expect(Array.from(select.options, option => option.value)).toEqual(['off', '75', '80', '85', '90'])
    expect(select.options[0]!.text).toBe(translatePrism(locale, 'offLabel'))
    fireEvent.change(select, { target: { value: '85' } })
    expect(setField).toHaveBeenCalledExactlyOnceWith('compactThreshold', '85')
  })

  it('keeps the threshold hidden with the guard off and changes language without saving', () => {
    const setField = vi.fn()
    const settings = { ...DEFAULT_PRISM_SETTINGS, compactThreshold: '90' as const }
    const view = render(<RuntimeSettings settings={{ ...settings, contextGuard: 'off' }} locale="en" setField={setField} />)
    expect(screen.queryByRole('combobox')).toBeNull()
    const enabled = { ...settings, contextGuard: 'on' as const }
    view.rerender(<RuntimeSettings settings={enabled} locale="en" setField={setField} />)
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: /Auto-compact/ })
    view.rerender(<RuntimeSettings settings={enabled} locale="zh-TW" setField={setField} />)
    expect(screen.getByRole('combobox', { name: /自動壓縮/ })).toBe(select)
    expect(select.value).toBe('90')
    expect(setField).not.toHaveBeenCalled()
  })
})
