// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import {
  buildCustomFontsCss,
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
