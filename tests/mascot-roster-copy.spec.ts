// SPDX-License-Identifier: GPL-3.0-only
// Dock copy: Copyright (C) 2026 RMvdesi / Obsidian Prism, https://github.com/RMvdesi/obsidian-prism
// Modified 2026-12-14: check beta.10 roster labels and native language selection.
import { describe, expect, it } from 'vitest'
import { mascotRosterCopy } from '../src/theme/client/ui/mascot-roster-copy.ts'

describe('mascot roster copy', () => {
  it.each([
    ['zh-CN', '桌宠阵容', '火蟹+猫', '隐藏留栏', '撤销'],
    ['zh-TW', '桌寵陣容', '火蟹+貓', '隱藏留欄', '復原'],
    ['en', 'Mascot Roster', 'Crab+Cat', 'Hide only', 'Undo'],
    ['ja', 'マスコット編成', '炎ガニ+猫', '非表示', '戻す'],
    ['ko', '마스코트 편성', '크랩+캣', '숨김', '되돌리기'],
    ['es', 'Mascotas', 'Cangrejo+Gato', 'Solo ocultar', 'Deshacer'],
    ['fr', 'Mascottes', 'Crabe+Chat', 'Masquer seul', 'Annuler'],
    ['de', 'Maskottchen', 'Krabbe+Katze', 'Nur ausblenden', 'Rückgängig'],
    ['tr', 'Maskotlar', 'Yengeç+Kedi', 'Yalnızca gizle', 'Geri Al'],
  ])('keeps the dual pair, hide-only preset and module undo distinct in %s', (locale, group, pair, hide, undo) => {
    const copy = mascotRosterCopy(locale)
    expect(copy.group).toBe(group)
    expect(copy.presets.crab.subtitle).toBe(pair)
    expect(copy.presets.off.subtitle).toBe(hide)
    expect(copy.undo).toBe(undo)
    expect(Object.keys(copy.presets).sort()).toEqual(['crab', 'minis', 'off', 'quad', 'quad-minis'])
    expect(copy.disable).not.toBe(copy.presets.off.title)
  })

  it('resolves regional tags for custom lineups, the codex warning and preset captions', () => {
    expect(mascotRosterCopy('zh_Hant_HK')).toMatchObject({
      lineup: '登場角色', customHint: '預設或酒館', disable: '停用桌寵',
      unavailable: '請先啟用桌寵以載入互動圖鑑',
    })
    expect(mascotRosterCopy('tr-TR').presets).toMatchObject({
      minis: { title: 'İkili + Miniler', subtitle: 'İkili+mini' },
      quad: { title: 'Dörtlü', subtitle: '4 maskot' },
      'quad-minis': { title: 'Dörtlü + Miniler', subtitle: 'Tümü+mini' },
    })
  })

  it('falls back to the English roster for an unsupported locale', () => {
    expect(mascotRosterCopy('it-IT')).toEqual(mascotRosterCopy('en'))
  })
})
