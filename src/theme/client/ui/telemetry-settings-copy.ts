// SPDX-License-Identifier: GPL-3.0-only
// wsTelMetricsMinOne from RMvdesi/Obsidian Prism, vendor/prism-dock/dock-i18n-v2-{cjk,latin}.js
// at 6a8919dd41ee5db907692d79cbf7094f18787456.
import type { PrismLocaleCode } from '../../shared/i18n.ts'

export const minimumMetricHint = {
  'zh-CN': '至少保留 1 项显示指标',
  'zh-TW': '至少保留 1 項顯示指標',
  ja: '最低 1 つの指標を残してください',
  ko: '최소 1개의 지표는 유지해야 합니다',
  en: 'Keep at least 1 visible metric',
  es: 'Mantén al menos 1 métrica visible',
  fr: 'Conservez au moins 1 indicateur',
  de: 'Mindestens 1 Metrik muss aktiv bleiben',
  tr: 'En az 1 görünür metrik bırakın',
} satisfies Record<PrismLocaleCode, string>
