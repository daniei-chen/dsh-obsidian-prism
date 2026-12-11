import { describe, expect, it } from 'vitest'
import {
  PRISM_LOCALE_CODES,
  PRISM_LOCALES,
  resolvePrismLocale,
  translatePrism,
} from '../src/theme/shared/i18n.ts'

const CJK_RE = /[\u4E00-\u9FFF\u3040-\u30FF]/

describe('ui-prism 9-language i18n dictionaries', () => {
  it('ships all 9 locales with identical key sets and zero CJK leakage in non-CJK locales', () => {
    expect(PRISM_LOCALE_CODES).toEqual(['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr'])
    const baseKeys = Object.keys(PRISM_LOCALES['zh-CN']).sort()

    for (const code of PRISM_LOCALE_CODES) {
      const dict = PRISM_LOCALES[code]
      expect(Object.keys(dict).sort()).toEqual(baseKeys)
      for (const [key, value] of Object.entries(dict)) {
        expect(value.length).toBeGreaterThan(0)
        expect(key.toLowerCase()).not.toContain('claude')
        expect(key.toLowerCase()).not.toContain('crab')
      }
      expect(dict.vialTaskLoading.length).toBeGreaterThan(0)
      expect(dict.vialTaskPartial.length).toBeGreaterThan(0)
    }

    for (const nonCjk of ['en', 'es', 'fr', 'de', 'tr'] as const) {
      for (const [key, value] of Object.entries(PRISM_LOCALES[nonCjk])) {
        if (key === 'hostI18nTitle' || key === 'hostI18nOn') continue
        expect(CJK_RE.test(value), `${nonCjk}.${key} leaked CJK: ${value}`).toBe(false)
      }
    }
  })

  it('normalizes auto, yue, and regional tags across all 9 locales', () => {
    expect(resolvePrismLocale('auto', 'zh')).toBe('zh-CN')
    expect(resolvePrismLocale('auto', 'yue')).toBe('zh-CN')
    expect(resolvePrismLocale('auto', 'zh-TW')).toBe('zh-TW')
    expect(resolvePrismLocale('auto', 'ja-JP')).toBe('ja')
    expect(resolvePrismLocale('auto', 'ko-KR')).toBe('ko')
    expect(resolvePrismLocale('auto', 'es-ES')).toBe('es')
    expect(resolvePrismLocale('auto', 'fr-FR')).toBe('fr')
    expect(resolvePrismLocale('auto', 'de-DE')).toBe('de')
    expect(resolvePrismLocale('auto', 'tr-TR')).toBe('tr')
    expect(resolvePrismLocale('auto', undefined)).toBe('en')
    expect(resolvePrismLocale('fr', 'zh')).toBe('fr')

    expect(translatePrism('en', 'presetUltra')).toBe('Full Visuals')
    expect(translatePrism('zh-CN', 'presetUltra')).toBe('完整光效')
  })
})
