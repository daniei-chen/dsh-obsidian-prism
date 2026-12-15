// SPDX-License-Identifier: GPL-3.0-only
// Dock copy © 2026 RMvdesi / Obsidian Prism, https://github.com/RMvdesi/obsidian-prism
// vendor/prism-dock/dock-i18n-v2-{cjk,latin}.js at 6a8919dd41ee5db907692d79cbf7094f18787456
// Adapted aiEnableProfile, aiDisableProfile, toastUndo and wsCompactThreshold for
// named profiles, undo of the last disable/delete and automatic context compaction.
import type { PrismLocaleCode } from '../../shared/i18n.ts'

interface RuntimeSettingsCopy {
  enableProfile: (name: string) => string
  disableProfile: string
  undoProfile: string
  compactThreshold: string
}

export const runtimeSettingsCopy = {
  'zh-CN': {
    enableProfile: name => `启用 ${name}`,
    disableProfile: '停用此端点',
    undoProfile: '撤销最近停用或删除',
    compactThreshold: '自动压缩阈值',
  },
  'zh-TW': {
    enableProfile: name => `啟用 ${name}`,
    disableProfile: '停用此端點',
    undoProfile: '復原上次停用或刪除的操作',
    compactThreshold: '自動壓縮閾值',
  },
  en: {
    enableProfile: name => `Enable ${name}`,
    disableProfile: 'Disable profile',
    undoProfile: 'Undo last profile deactivation or deletion',
    compactThreshold: 'Auto-compact threshold',
  },
  ja: {
    enableProfile: name => `${name} を有効化`,
    disableProfile: 'この接続先を無効化',
    undoProfile: '直前の無効化または削除を元に戻す',
    compactThreshold: '自動圧縮のしきい値',
  },
  ko: {
    enableProfile: name => `${name} 활성화`,
    disableProfile: '프로필 비활성화',
    undoProfile: '마지막 비활성화 또는 삭제 실행 취소',
    compactThreshold: '자동 압축 임계값',
  },
  es: {
    enableProfile: name => `Activar ${name}`,
    disableProfile: 'Desactivar perfil',
    undoProfile: 'Deshacer la última desactivación o eliminación',
    compactThreshold: 'Umbral de compactación automática',
  },
  fr: {
    enableProfile: name => `Activer ${name}`,
    disableProfile: 'Désactiver le profil',
    undoProfile: 'Annuler la dernière désactivation ou suppression',
    compactThreshold: 'Seuil de compaction automatique',
  },
  de: {
    enableProfile: name => `${name} aktivieren`,
    disableProfile: 'Profil deaktivieren',
    undoProfile: 'Letzte Deaktivierung oder Löschung rückgängig machen',
    compactThreshold: 'Schwellenwert für automatische Komprimierung',
  },
  tr: {
    enableProfile: name => `Etkinleştir: ${name}`,
    disableProfile: 'Profili devre dışı bırak',
    undoProfile: 'Son devre dışı bırakma veya silme işlemini geri al',
    compactThreshold: 'Otomatik sıkıştırma eşiği',
  },
} satisfies Record<PrismLocaleCode, RuntimeSettingsCopy>
