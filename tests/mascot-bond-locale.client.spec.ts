// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import bond from '../src/theme/client/runtime/upstream-mascot-bond-core.cjs'
import i18n from '../src/theme/client/runtime/upstream-mascot-bond-i18n.cjs'
import createCodex from '../src/theme/client/runtime/upstream-mascot-codex-ui.cjs'
import { translatePrism, type PrismLocaleCode } from '../src/theme/shared/i18n.ts'

const ui = createCodex({ bond, i18n })
afterEach(() => {
  ui.dispose(document)
  document.body.replaceChildren()
})

function mount(getLang: () => string, uiText?: () => Record<string, string>) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  return ui.mountCodexPanel({ container, getLang, uiText })!
}

const gestures = {
  'zh-CN': ['按住', '右键', '叠'],
  'zh-TW': ['按住', '右鍵', '疊'],
  en: ['hold', 'right-click', 'stack'],
  ja: ['押し', '右クリック', '重ね'],
  ko: ['누르', '오른쪽', '쌓'],
  es: ['pulsad', 'derecho', 'torre'],
  fr: ['appuyé', 'clic droit', 'tour'],
  de: ['gedrückt', 'Rechtsklick', 'Turm'],
  tr: ['basılı', 'sağ tık', 'kule'],
} as const

describe('Bond interaction hints', () => {
  it.each(i18n.LOCALES)('shows the actual gestures without suggesting chat commands in %s', locale => {
    const panel = mount(() => locale)
    const hint = (id: string) => panel.el.querySelector('[data-ag-codex-entry="' + id + '"] .ag-cs-codex-entry-desc')!.textContent!
    const [hold, rightClick] = gestures[locale]
    expect(hint('pet')).toContain(hold)
    expect(hint('pet')).toContain('360')
    expect(hint('feed_donut')).toContain(rightClick)
    expect(hint('feed_coffee')).toContain('Alt')
    for (const id of ['feed_donut', 'feed_coffee', 'slash_theater']) {
      expect(hint(id)).not.toMatch(/[/／]/)
    }
  })

  it.each(i18n.LOCALES)('only reveals the tower gesture after Chroma discovery in %s', locale => {
    const panel = mount(() => locale)
    const snapshot = bond.readSnapshot(null, { storage: null })
    const entry = () => panel.el.querySelector('[data-ag-codex-entry="chroma_cat"]')!.textContent!
    panel.sync(snapshot)
    expect(entry()).toContain(i18n.t(locale, 'mc_chroma_cat_clue'))
    expect(entry()).toContain(i18n.t(locale, 'mascotCodexSecret'))
    expect(entry()).not.toContain(i18n.t(locale, 'mc_chroma_cat_t'))
    expect(entry()).not.toContain(i18n.t(locale, 'mc_chroma_cat_h'))
    snapshot.codex.chroma_cat = { n: 1, p: ['cat'] }
    panel.sync(snapshot)
    expect(entry()).not.toContain(i18n.t(locale, 'mc_chroma_cat_clue'))
    expect(entry()).toContain(i18n.t(locale, 'mc_chroma_cat_t'))
    const hint = panel.el.querySelector('[data-ag-codex-entry="chroma_cat"] .ag-cs-codex-entry-desc')!.textContent!
    expect(hint).toContain(gestures[locale][2])
    expect(hint).toContain('4')
    expect(hint).toMatch(/2[.,]6/)
  })
})

describe('Bond locale lookup', () => {
  it('returns inherited names and ordinary unknown keys as plain text', () => {
    for (const key of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'unknown']) {
      expect(i18n.t('zh-HK', key)).toBe(key)
    }
  })

  it('uses live casting labels for the four species while keeping Codex translations private', () => {
    let lang: PrismLocaleCode = 'en'
    const panel = mount(() => lang, () => ({
      mascotSpeciesCrab: translatePrism(lang, 'mascotClawd'),
      mascotSpeciesCat: translatePrism(lang, 'mascotCat'),
      mascotSpeciesDragon: translatePrism(lang, 'mascotDragon'),
      mascotSpeciesWhale: translatePrism(lang, 'mascotWhale'),
      mascotCodexAllPets: 'foreign filter',
    }))
    for (const locale of i18n.LOCALES) {
      lang = locale
      panel.sync()
      for (const [kind, key] of [['clawd', 'mascotClawd'], ['cat', 'mascotCat'], ['dragon', 'mascotDragon'], ['whale', 'mascotWhale']] as const) {
        expect(panel.el.querySelector('[data-ag-codex-pet="' + kind + '"] .ag-cs-codex-pet-name')!.textContent).toBe(translatePrism(locale, key))
      }
      expect(panel.el.querySelector('[data-ag-codex-filter="all"]')!.textContent).toBe(i18n.t(locale, 'mascotCodexAllPets'))
    }
  })

  it('prefers a supplied species label and ignores blank, inherited or missing labels', () => {
    const labels = Object.assign(Object.create({ mascotSpeciesCrab: 'inherited' }), {
      mascotSpeciesCat: 'Stage cat', mascotSpeciesDragon: '   ',
    })
    const panel = mount(() => 'tr', () => labels)
    expect([...panel.el.querySelectorAll('.ag-cs-codex-pet-name')].map(node => node.textContent)).toEqual([
      i18n.t('tr', 'mascotSpeciesCrab'), 'Stage cat', i18n.t('tr', 'mascotSpeciesDragon'), i18n.t('tr', 'mascotSpeciesWhale'),
    ])
  })
})
