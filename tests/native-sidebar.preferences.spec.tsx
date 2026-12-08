import { describe, expect, it } from 'vitest'
import {
  encodeHiddenDockTabs, isNativeGuideEntryHidden, mapNativeSidebarTabs, nativeSidebarCopy,
  normalizeNativeSidebarPreferences, parseHiddenDockTabs, setNativeGuideEntryHidden,
} from '../src/theme/shared/native-sidebar.ts'

const terminal = { kind: 'terminal', providerId: '@native/terminal', id: 'new' }

describe('native sidebar preference identities', () => {
  it('defaults the opt-in off and retains unsupported imports for an explicit recovery', () => {
    expect(normalizeNativeSidebarPreferences()).toMatchObject({ sidePanelVerticalTabs: 'off', hiddenDockTabs: '' })
    expect(normalizeNativeSidebarPreferences({ sidePanelVerticalTabs: true, hiddenDockTabs: 'builtinbrowser,terminal' }))
      .toMatchObject({ sidePanelVerticalTabs: 'off', hiddenDockTabs: 'builtinbrowser,terminal' })
    expect(normalizeNativeSidebarPreferences({ sidePanelVerticalTabs: 'on', hiddenDockTabs: ' [] ' }))
      .toMatchObject({ sidePanelVerticalTabs: 'on', hiddenDockTabs: '[]' })
  })

  it('accepts exact kind or provider identities without matching titles, prefixes, or another provider', () => {
    expect(isNativeGuideEntryHidden(terminal, parseHiddenDockTabs('["terminal:new"]'))).toBe(true)
    expect(isNativeGuideEntryHidden(terminal, parseHiddenDockTabs('["@native/terminal:new"]'))).toBe(true)
    for (const identity of ['terminal:news', '@other/terminal:new', 'Terminal:new', 'files:new']) {
      expect(isNativeGuideEntryHidden(terminal, parseHiddenDockTabs(JSON.stringify([identity])))).toBe(false)
    }
    expect(isNativeGuideEntryHidden({ ...terminal, providerId: '@other/terminal' }, parseHiddenDockTabs('["@native/terminal:new"]'))).toBe(false)
  })

  it('rejects bare/comma upstream IDs and invalid arrays as a whole, including builtinbrowser', () => {
    for (const value of ['builtinbrowser', 'builtinbrowser,terminal', 'browser:new', 'terminal,files']) {
      expect(parseHiddenDockTabs(value)).toEqual({ format: 'legacy', identities: [] })
      expect(setNativeGuideEntryHidden(value, terminal, true)).toBeUndefined()
    }
    for (const value of ['["terminal:new", "builtinbrowser"]', '["terminal:new", 3]', '["terminal:"]', '[" terminal:new"]', '["terminal:new"] trailing', '{"terminal":true}', 'null']) {
      expect(parseHiddenDockTabs(value)).toEqual({ format: 'invalid', identities: [] })
    }
  })

  it('writes provider identity and restores both aliases while retaining absent providers', () => {
    const value = '["terminal:new","@native/terminal:new","@missing/plugin:tool","terminal:new"]'
    expect(setNativeGuideEntryHidden(value, terminal, false)).toBe('["@missing/plugin:tool"]')
    expect(setNativeGuideEntryHidden('', terminal, true)).toBe('["@native/terminal:new"]')
    expect(encodeHiddenDockTabs([])).toBe('')
    expect(encodeHiddenDockTabs(['files:new', 'files:new'])).toBe('["files:new"]')
  })
})

describe('native sidebar mapping', () => {
  it('uses native tab ids and current-session inventory, including duplicates of one content address', () => {
    const records = [
      { id: 'native-tab-1', kind: 'terminal', contentId: 'same', title: 'Shell one' },
      { id: 'native-tab-2', kind: 'terminal', contentId: 'same', title: 'Shell two' },
      { id: 'not-in-inventory', kind: 'files', contentId: 'files', title: 'Stale' },
    ]
    const inventory = [
      { sessionId: 'other', tabId: 'native-tab-1', kind: 'terminal', contentId: 'same' },
      ...records.slice(0, 2).map(record => ({ sessionId: 'current', tabId: record.id, kind: record.kind, contentId: record.contentId })),
      { sessionId: 'current', tabId: 'native-tab-2', kind: 'terminal', contentId: 'same' },
    ]
    expect(mapNativeSidebarTabs(inventory, 'current', records)).toEqual(records.slice(0, 2))
    expect(mapNativeSidebarTabs(inventory, undefined, records)).toEqual([])
    expect(mapNativeSidebarTabs(inventory, 'current', [{ ...records[0]!, contentId: 'changed' }])).toEqual([])
  })

  it('has complete, distinct local copy for all nine Prism languages and locale variants', () => {
    const english = nativeSidebarCopy('en')
    for (const language of ['zh-CN', 'zh-TW', 'ja', 'ko', 'es', 'fr', 'de', 'tr']) {
      const copy = nativeSidebarCopy(language)
      expect(Object.keys(copy)).toEqual(Object.keys(english))
      expect(Object.values(copy).every(value => typeof value === 'string' && value.length > 0)).toBe(true)
      expect(copy.navigation).not.toBe(english.navigation)
    }
    expect(nativeSidebarCopy('zh-Hant-TW')).toBe(nativeSidebarCopy('zh-TW'))
    expect(nativeSidebarCopy('de-DE')).toBe(nativeSidebarCopy('de'))
    expect(nativeSidebarCopy('unknown')).toBe(english)
  })
})
