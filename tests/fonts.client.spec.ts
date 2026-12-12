// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import {
  buildCustomFontsCss,
  CHAT_FONT_STACKS,
  CODE_FONT_STACKS,
  DEFAULT_CODE_FONT_STACK,
  DEFAULT_LIGATURE_CODE_FONT_STACK,
  MAX_CUSTOM_FONT_LENGTH,
  resolveChatFontStack,
  resolveCodeFontStack,
  sanitizeCustomFontInput,
} from '../src/theme/shared/fonts.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import {
  clearCustomFontsStyle,
  CUSTOM_FONTS_STYLE_ID,
  queryLocalFontsSafe,
  syncCustomFontsStyle,
} from '../src/theme/client/runtime/font-customizer.ts'
import { NATIVE_TERMINAL_FONTS, NATIVE_UI_FONTS, nativeFontPreset, sanitizeNativeAppearance } from '../src/theme/shared/native-appearance.ts'
import { validateImportedConfigJson } from '../src/theme/shared/schema.ts'

describe('ui-prism font sanitizer and customizer', () => {
  it('sanitizes custom font lists against CSS injection, reserved keywords, and caps', () => {
    const dirty = sanitizeCustomFontInput(
      '"Inter", url(https://evil.test), @import foo, inherit, Initial, bad;color:red, \'PingFang SC\', sans-serif, Inter',
    )
    expect(dirty.hadRejected).toBe(true)
    expect(dirty.families).toEqual(['Inter', 'PingFang SC', 'sans-serif'])
    expect(dirty.cssList).toBe('"Inter", "PingFang SC", sans-serif')

    const tooMany = sanitizeCustomFontInput('A, B, C, D, E, F, G, H, I, J')
    expect(tooMany.hadRejected).toBe(true)
    expect(tooMany.families).toHaveLength(8)

    const tooLong = sanitizeCustomFontInput('A'.repeat(MAX_CUSTOM_FONT_LENGTH + 10))
    expect(tooLong.hadRejected).toBe(true)

    const emptyQuoted = sanitizeCustomFontInput('"", "   "')
    expect(emptyQuoted.hadRejected).toBe(true)
    expect(emptyQuoted.families).toEqual([])
  })

  it('resolves chat and code font stacks and builds isolated CSS', () => {
    expect(resolveChatFontStack('default', '')).toBeUndefined()
    expect(resolveChatFontStack('inter', '')).toContain("'Inter'")
    expect(resolveChatFontStack('custom', ';;;')).toBeUndefined()
    expect(resolveChatFontStack('custom', 'HarmonyOS Sans')).toContain('"HarmonyOS Sans"')

    expect(resolveCodeFontStack('default', '', false)).toContain('--editor-font-family')
    expect(resolveCodeFontStack('default', '', true)).toContain("'JetBrains Mono'")
    expect(resolveCodeFontStack('cascadia', '', false)).toContain("'Cascadia Code'")
    expect(resolveCodeFontStack('custom', ';;;', false)).toContain('--editor-font-family')
    expect(resolveCodeFontStack('custom', ';;;', true)).toContain("'JetBrains Mono'")
    expect(resolveCodeFontStack('custom', 'Maple Mono', false)).toContain('"Maple Mono"')

    expect(buildCustomFontsCss('default', '', 'default', '', false)).toBe('')
    const css = buildCustomFontsCss('noto-sans', '', 'jetbrains', '', true)
    expect(css).toContain('--dsw-font-family:')
    expect(css).toContain('--ds-font-family-code:')
    expect(css).toContain('[data-conversation-content],[data-composer-root],[data-chat-flow]){--dsh-font-family-text:')
    expect(css).not.toContain('[data-ag-prism-native] body{--dsh-font-family-text:')
    expect(css).toContain('[data-ag-prism-native] body{--dsh-font-family-code:')
  })

  it.each([
    'Bad"Quote', "Bad'Quote", 'A:B', 'A/B', 'A+B', 'none', 'AUTO',
    'Bad\tName', 'Bad\u0001Name', 'Bad\u007fName', '\nArial', 'Arial\t',
    '@charset utf8', '@font-face', '@media print', '@layer theme', 'data:font',
    'A'.repeat(65),
  ])('rejects invalid family grammar without discarding a separate safe family: %j', raw => {
    const result = sanitizeCustomFontInput(`${raw}, Inter`)
    expect(result).toEqual({ families: ['Inter'], normalized: 'Inter', cssList: '"Inter"', hadRejected: true })
  })

  it('unwraps matching quote layers, normalizes spaces and retains Unicode names and CSS generics', () => {
    const result = sanitizeCustomFontInput(`"'Inter  UI'", Inter UI, 霞鹜文楷, Noto\u00a0Sans\u3000JP, SFMono-Regular_2.0, SANS-SERIF`)
    expect(result).toEqual({
      families: ['Inter UI', '霞鹜文楷', 'Noto Sans JP', 'SFMono-Regular_2.0', 'SANS-SERIF'],
      normalized: 'Inter UI, 霞鹜文楷, Noto Sans JP, SFMono-Regular_2.0, SANS-SERIF',
      cssList: '"Inter UI", "霞鹜文楷", "Noto Sans JP", "SFMono-Regular_2.0", sans-serif',
      hadRejected: false,
    })
    expect(sanitizeCustomFontInput('A'.repeat(64)).families).toEqual(['A'.repeat(64)])
    expect(sanitizeCustomFontInput('A,B,C,D,E,F,G,H,I').hadRejected).toBe(true)
    expect(sanitizeCustomFontInput(`Inter${' '.repeat(MAX_CUSTOM_FONT_LENGTH)}`).hadRejected).toBe(true)
  })

  it.each(['', '   ', ';;;', 'none', 'Bad"Quote', 'Bad\u007fName'])('keeps empty/rejected custom code input on native defaults without a CSS variable cycle: %j', raw => {
    expect(resolveCodeFontStack('custom', raw, false)).toBe(DEFAULT_CODE_FONT_STACK)
    expect(buildCustomFontsCss('default', '', 'custom', raw, false)).toBe('')
    expect(buildCustomFontsCss('inter', '', 'custom', raw, false)).toBe(buildCustomFontsCss('inter', '', 'default', '', false))
    const ligatures = buildCustomFontsCss('default', '', 'custom', raw, true)
    expect(ligatures).toContain(`--editor-font-family:${DEFAULT_LIGATURE_CODE_FONT_STACK};`)
    expect(ligatures).not.toContain('var(--editor-font-family')
  })

  it('removes an existing code override when custom input becomes invalid and restores valid fonts', () => {
    const doc = document.implementation.createHTMLDocument('custom code fallback')
    const settings = { ...DEFAULT_PRISM_SETTINGS, codeFont: 'custom' as const, codeFontCustom: 'Maple Mono', codeLigatures: false }
    syncCustomFontsStyle(doc, settings)
    expect(doc.getElementById(CUSTOM_FONTS_STYLE_ID)?.textContent).toContain('"Maple Mono"')
    syncCustomFontsStyle(doc, { ...settings, codeFontCustom: 'none' })
    expect(doc.getElementById(CUSTOM_FONTS_STYLE_ID)).toBeNull()
    syncCustomFontsStyle(doc, { ...settings, codeFontCustom: 'none', codeLigatures: true })
    expect(doc.getElementById(CUSTOM_FONTS_STYLE_ID)?.textContent).toContain(DEFAULT_LIGATURE_CODE_FONT_STACK)
    syncCustomFontsStyle(doc, settings)
    expect(doc.getElementById(CUSTOM_FONTS_STYLE_ID)?.textContent).toContain('"Maple Mono"')
  })

  it('preserves every native UI/terminal preset and code preset with either ligature setting', () => {
    for (const [role, presets] of [['text', NATIVE_UI_FONTS], ['terminal', NATIVE_TERMINAL_FONTS]] as const) {
      for (const [preset, stack] of Object.entries(presets)) {
        const normalized = sanitizeNativeAppearance({ fontFamilies: { [role]: stack } })?.fontFamilies?.[role]
        expect(normalized, `${role}/${preset}`).toBeDefined()
        expect(nativeFontPreset(normalized!, presets), `${role}/${preset}`).toBe(preset === 'custom' ? 'default' : preset)
      }
    }
    for (const [preset, stack] of Object.entries(CODE_FONT_STACKS)) {
      for (const ligatures of [false, true]) {
        expect(resolveCodeFontStack(preset as keyof typeof CODE_FONT_STACKS, '', ligatures)).toBe(stack)
        expect(buildCustomFontsCss('default', '', preset as keyof typeof CODE_FONT_STACKS, '', ligatures)).toContain(`--editor-font-family:${stack};`)
      }
    }
    for (const [preset, stack] of Object.entries(CHAT_FONT_STACKS)) {
      expect(resolveChatFontStack(preset as keyof typeof CHAT_FONT_STACKS, '')).toBe(stack)
    }
  })

  it('applies the shared grammar to configuration imports and native appearance validation', () => {
    const imported = validateImportedConfigJson(JSON.stringify({ settings: { chatFont: 'custom', chatFontCustom: 'Bad"Quote, Inter  UI', codeFont: 'custom', codeFontCustom: 'auto' } }))
    expect(imported).toMatchObject({ ok: true, settings: { chatFontCustom: 'Inter UI', codeFontCustom: '' } })
    expect(sanitizeNativeAppearance({ fontFamilies: { text: 'none', terminal: 'A:B' } })).toBeUndefined()
  })

  it('mounts, updates, and clears <style id="ag-prism-custom-fonts-style"> and queries local fonts safely', async () => {
    syncCustomFontsStyle(document, { ...DEFAULT_PRISM_SETTINGS, chatFont: 'inter', codeLigatures: true })
    const styleEl = document.getElementById(CUSTOM_FONTS_STYLE_ID)
    expect(styleEl).not.toBeNull()
    expect(styleEl?.textContent).toContain('--dsw-font-family:')

    // Updating existing node reuses it in place
    syncCustomFontsStyle(document, { ...DEFAULT_PRISM_SETTINGS, chatFont: 'harmony' })
    expect(document.getElementById(CUSTOM_FONTS_STYLE_ID)?.textContent).toContain('HarmonyOS')

    // Default fonts remove the style element
    syncCustomFontsStyle(document, DEFAULT_PRISM_SETTINGS)
    expect(document.getElementById(CUSTOM_FONTS_STYLE_ID)).toBeNull()

    // Disabled plugin removes the style element
    syncCustomFontsStyle(document, { ...DEFAULT_PRISM_SETTINGS, chatFont: 'inter' })
    syncCustomFontsStyle(document, { ...DEFAULT_PRISM_SETTINGS, enabled: false, chatFont: 'inter' })
    expect(document.getElementById(CUSTOM_FONTS_STYLE_ID)).toBeNull()

    syncCustomFontsStyle(document, { ...DEFAULT_PRISM_SETTINGS, chatFont: 'inter' })
    clearCustomFontsStyle(document)
    expect(document.getElementById(CUSTOM_FONTS_STYLE_ID)).toBeNull()

    expect(await queryLocalFontsSafe(undefined)).toEqual([])
    const mockWin = {
      queryLocalFonts: vi.fn(async () => [
        { family: 'JetBrains Mono' },
        { family: 'bad;injection' },
        { family: 'Arial' },
        { family: 123 as never },
      ]),
    }
    expect(await queryLocalFontsSafe(mockWin)).toEqual(['Arial', 'JetBrains Mono'])

    const throwingWin = {
      queryLocalFonts: vi.fn(async () => {
        throw new Error('Permission denied')
      }),
    }
    expect(await queryLocalFontsSafe(throwingWin)).toEqual([])
  })
})
