import { describe, expect, it } from 'vitest'
import { RELEASE_CARD_COPY, describeReleaseCardError } from '../src/theme/client/ui/release-card-copy.ts'
import { PRISM_LOCALE_CODES, type PrismLocaleCode } from '../src/theme/shared/i18n.ts'
import { describePrismUpdateError, PrismUpdateError } from '../src/theme/shared/prism-update-error.ts'

const prompts: Record<PrismLocaleCode, [string, string, string, string]> = {
  'zh-CN': ['检查更新', '安装更新', '诊断信息', '重启'],
  'zh-TW': ['檢查更新', '安裝更新', '診斷資訊', '重新啟動'],
  en: ['Check for updates', 'Install update', 'Diagnostic details', 'Restart'],
  ja: ['更新を確認', '更新をインストール', '診断情報', '再起動'],
  ko: ['업데이트 확인', '업데이트 설치', '진단 정보', '다시 시작'],
  es: ['Buscar actualizaciones', 'Instalar actualización', 'Detalles del diagnóstico', 'Reinicia'],
  fr: ['Rechercher des mises à jour', 'Installer la mise à jour', 'Détails du diagnostic', 'Redémarrez'],
  de: ['Nach Updates suchen', 'Update installieren', 'Diagnosedetails', 'Starte Harness neu'],
  tr: ['Güncellemeleri denetle', 'Güncellemeyi yükle', 'Tanılama ayrıntıları', 'yeniden başlatın'],
}

const codes = [
  'profile-moved', 'package-files-missing', 'network', 'timeout', 'disk-full', 'permission',
  'incompatible-version', 'integrity', 'build-blocked', 'release-changed', 'verification', 'cancelled', 'rate-limit',
]

describe('release card copy', () => {
  it.each(PRISM_LOCALE_CODES)('distinguishes actions, progress, diagnostics and both install outcomes in %s', locale => {
    const text = RELEASE_CARD_COPY[locale]
    const [check, install, details, restart] = prompts[locale]
    expect(text).toMatchObject({ check, install, details })
    expect(text.readyRestart).toContain(restart)
    expect(text.readyRestart).toContain('Harness')
    expect(text.ready).not.toContain(restart)
    expect(new Set([text.check, text.checking, text.install, text.installing, text.download, text.releases]).size).toBe(6)
    expect(text.features).toHaveLength(4)
    expect(text.featureDetails).toHaveLength(text.features.length)
    for (const value of Object.values(text).flat()) expect(value.trim()).not.toBe('')
    if (locale !== 'en') {
      for (const key of ['checking', 'installing', 'releases', 'download', 'log', 'verified', 'available', 'ready', 'description'] as const) {
        expect(text[key]).not.toBe(RELEASE_CARD_COPY.en[key])
      }
    }
  })

  it.each(PRISM_LOCALE_CODES)('uses the actual failure stage and preserves sanitized diagnostics in %s', locale => {
    const error = new PrismUpdateError('permission', 'enable', 'No access: https://example.test/file', 'logs/update.log')
    const failure = describeReleaseCardError(error, locale, 'check')
    const shared = describePrismUpdateError(error, locale, 'check')
    expect(failure).toMatchObject({ code: 'permission', diagnostic: 'No access: [URL]', logPath: 'logs/update.log' })
    const check = describeReleaseCardError(new Error(), locale, 'check')
    const install = describeReleaseCardError(new Error(), locale, 'install')
    const titles = [check.title, install.title, failure.title]
    expect(new Set(titles).size).toBe(3)
    if (locale === 'zh-CN' || locale === 'en') expect(failure).toEqual(shared)
    if (locale !== 'en') expect(titles.join(' ')).not.toContain('failed')
    expect(describeReleaseCardError(new PrismUpdateError('future-code', 'install', ''), locale, 'check'))
      .toMatchObject({ code: 'future-code', title: install.title, reason: install.reason })
  })

  it.each(PRISM_LOCALE_CODES)('keeps specific recovery steps separate from generic guidance in %s', locale => {
    const reason = (code: string) => describeReleaseCardError(new PrismUpdateError(code, 'install', ''), locale, 'install').reason
    const all = [...codes, 'unknown'].map(reason)
    expect(new Set(all).size).toBe(codes.length + 1)
    expect(reason('package-files-missing')).toContain('.tgz')
    expect(reason('rate-limit')).toContain('GitHub')
    for (const code of [...codes, 'unknown']) {
      expect(reason(code).trim()).not.toBe('')
      if (locale !== 'en') {
        const english = describePrismUpdateError(new PrismUpdateError(code, 'install', ''), 'en', 'install')
        expect(reason(code)).not.toBe(english.reason)
      }
    }
  })
})
