// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 RMvdesi / Obsidian Prism. https://github.com/RMvdesi/obsidian-prism
// Source: vendor/prism-dock/dock-tab-mascot.js, dock-bridges.js and dock-i18n-{,v2-}{cjk,latin}.js
// at 6a8919dd41ee5db907692d79cbf7094f18787456 (beta.10).
// Modified 2026-12-14: extract only the roster strings for native locale resolution.
import { resolvePrismLocale, type PrismLocaleCode } from '../../shared/i18n.ts'

type RosterCopy = {
  lineup: string
  customHint: string
  group: string
  disable: string
  undo: string
  unavailable: string
  presets: Record<'crab' | 'minis' | 'quad' | 'quad-minis' | 'off', { title: string; subtitle: string }>
}

const roster: Record<PrismLocaleCode, RosterCopy> = {
  'zh-CN': {
    lineup: '登场角色', customHint: '预设或酒馆', group: '桌宠阵容',
    disable: '停用桌宠', undo: '撤销',
    unavailable: '请先启用桌宠以加载互动图鉴',
    presets: {
      crab: { title: '经典双宠', subtitle: '火蟹+猫' },
      minis: { title: '双宠 + 迷你蟹', subtitle: '双宠+迷你' },
      quad: { title: '四宠全员', subtitle: '四宠' },
      'quad-minis': { title: '四宠 + 迷你蟹', subtitle: '全员+迷你' },
      off: { title: '全部休息 (关)', subtitle: '隐藏留栏' },
    },
  },
  'zh-TW': {
    lineup: '登場角色', customHint: '預設或酒館', group: '桌寵陣容',
    disable: '停用桌寵', undo: '復原',
    unavailable: '請先啟用桌寵以載入互動圖鑑',
    presets: {
      crab: { title: '經典雙寵', subtitle: '火蟹+貓' },
      minis: { title: '雙寵 + 迷你蟹', subtitle: '雙寵+迷你' },
      quad: { title: '四寵全員', subtitle: '四寵' },
      'quad-minis': { title: '四寵 + 迷你蟹', subtitle: '全員+迷你' },
      off: { title: '全員休息 (關)', subtitle: '隱藏留欄' },
    },
  },
  en: {
    lineup: 'Lineup', customHint: 'Preset/Tavern', group: 'Mascot Roster',
    disable: 'Disable Mascot', undo: 'Undo',
    unavailable: 'Enable mascots first to load the interaction codex',
    presets: {
      crab: { title: 'Classic Dual', subtitle: 'Crab+Cat' },
      minis: { title: 'Dual + Minis', subtitle: 'Dual+minis' },
      quad: { title: 'All Four', subtitle: 'All 4' },
      'quad-minis': { title: 'Quad + Minis', subtitle: 'All+minis' },
      off: { title: 'Off', subtitle: 'Hide only' },
    },
  },
  ja: {
    lineup: '登場キャラ', customHint: 'プリセット', group: 'マスコット編成',
    disable: 'マスコット無効化', undo: '戻す',
    unavailable: '図鑑を開くには先にマスコットを有効にしてください',
    presets: {
      crab: { title: '定番ペア', subtitle: '炎ガニ+猫' },
      minis: { title: 'ペア+ミニ蟹', subtitle: '定番+ミニ' },
      quad: { title: '4体共演', subtitle: '全員' },
      'quad-minis': { title: '4体+ミニ蟹', subtitle: '全員+ミニ' },
      off: { title: 'お休み (切)', subtitle: '非表示' },
    },
  },
  ko: {
    lineup: '등장 캐릭터', customHint: '프리셋', group: '마스코트 편성',
    disable: '마스코트 끄기', undo: '되돌리기',
    unavailable: '도감을 열려면 먼저 마스코트를 켜세요',
    presets: {
      crab: { title: '클래식 듀오', subtitle: '크랩+캣' },
      minis: { title: '듀오+미니', subtitle: '듀얼+미니' },
      quad: { title: '4종 편성', subtitle: '전원' },
      'quad-minis': { title: '4종+미니', subtitle: '전원+미니' },
      off: { title: '휴식 (끔)', subtitle: '숨김' },
    },
  },
  es: {
    lineup: 'Personajes', customHint: 'Preajuste', group: 'Mascotas',
    disable: 'Desactivar', undo: 'Deshacer',
    unavailable: 'Activa primero las mascotas para cargar el códice de interacción',
    presets: {
      crab: { title: 'Dúo clásico', subtitle: 'Cangrejo+Gato' },
      minis: { title: 'Dúo + minis', subtitle: 'Dúo+minis' },
      quad: { title: 'Cuarteto', subtitle: 'Las 4' },
      'quad-minis': { title: 'Cuarteto + minis', subtitle: 'Todas+minis' },
      off: { title: 'No', subtitle: 'Solo ocultar' },
    },
  },
  fr: {
    lineup: 'Équipe', customHint: 'Préréglage', group: 'Mascottes',
    disable: 'Désactiver', undo: 'Annuler',
    unavailable: "Activez d'abord les mascottes pour charger le codex d'interaction",
    presets: {
      crab: { title: 'Duo classique', subtitle: 'Crabe+Chat' },
      minis: { title: 'Duo + minis', subtitle: 'Duo+minis' },
      quad: { title: 'Quatuor', subtitle: 'Les 4' },
      'quad-minis': { title: 'Quatuor + minis', subtitle: 'Toutes+minis' },
      off: { title: 'Off', subtitle: 'Masquer seul' },
    },
  },
  de: {
    lineup: 'Besetzung', customHint: 'Preset', group: 'Maskottchen',
    disable: 'Maskottchen aus', undo: 'Rückgängig',
    unavailable: 'Aktiviere zuerst Maskottchen, um den Interaktions-Kodex zu laden',
    presets: {
      crab: { title: 'Klassisches Duo', subtitle: 'Krabbe+Katze' },
      minis: { title: 'Duo + Minis', subtitle: 'Duo+Minis' },
      quad: { title: 'Alle vier', subtitle: 'Alle 4' },
      'quad-minis': { title: 'Quartett + Minis', subtitle: 'Alle+Minis' },
      off: { title: 'Aus', subtitle: 'Nur ausblenden' },
    },
  },
  tr: {
    lineup: 'Kadro', customHint: 'Ön ayar', group: 'Maskotlar',
    disable: 'Kapat', undo: 'Geri Al',
    unavailable: 'Etkileşim kodeksini yüklemek için önce maskotları etkinleştirin',
    presets: {
      crab: { title: 'Klasik İkili', subtitle: 'Yengeç+Kedi' },
      minis: { title: 'İkili + Miniler', subtitle: 'İkili+mini' },
      quad: { title: 'Dörtlü', subtitle: '4 maskot' },
      'quad-minis': { title: 'Dörtlü + Miniler', subtitle: 'Tümü+mini' },
      off: { title: 'Kapalı', subtitle: 'Yalnızca gizle' },
    },
  },
}

/** Dock's crab preset is the native dual pair. The native whale default has its own copy. */
export function mascotRosterCopy(locale: string): RosterCopy {
  return roster[resolvePrismLocale(locale)]
}
