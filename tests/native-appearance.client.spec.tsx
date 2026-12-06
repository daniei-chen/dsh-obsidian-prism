// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativeTypographySettings } from '../src/theme/client/ui/NativeTypographySettings.tsx'
import { applyNativeAppearance, importUpstreamAppearance, NATIVE_TERMINAL_FONTS, NATIVE_UI_FONTS, nativeFontPreset, sanitizeNativeAppearance } from '../src/theme/shared/native-appearance.ts'
import { validateImportedConfigJson } from '../src/theme/shared/schema.ts'

afterEach(cleanup)

describe('native appearance mapping', () => {
  it('maps upstream font and theme choices into real native roles, preserving complete known stacks', () => {
    const imported = importUpstreamAppearance({ themeOverride: 'auto', uiFont: 'inter', terminalFont: 'nerd-mono', uiFontSize: '16px' })
    expect(imported).toEqual({ preference: 'system', fontFamilies: { text: NATIVE_UI_FONTS.inter, terminal: NATIVE_TERMINAL_FONTS['nerd-mono'] } })
    for (const family of Object.values(NATIVE_UI_FONTS)) {
      const appearance = sanitizeNativeAppearance({ fontFamilies: { text: family } })!
      expect(appearance.fontFamilies?.text).toBeDefined()
      expect(nativeFontPreset(appearance.fontFamilies?.text ?? '', NATIVE_UI_FONTS)).toBe(nativeFontPreset(family, NATIVE_UI_FONTS))
    }
    const native = { getTheme: vi.fn(), setTheme: vi.fn(), setFontFamily: vi.fn(), setFontSize: vi.fn() }
    applyNativeAppearance(native, imported!)
    expect(native.setTheme).toHaveBeenCalledWith('system')
    expect(native.setFontFamily).toHaveBeenCalledWith('terminal', NATIVE_TERMINAL_FONTS['nerd-mono'])
    expect(native.setFontSize).not.toHaveBeenCalled()
  })

  it('rejects unsafe font strings and out-of-range sizes without writing native settings', () => {
    expect(sanitizeNativeAppearance({ preference: 'unknown', fontFamilies: { text: 'bad; color: red', terminal: 'url(evil)' }, fontSizes: { text: 100, terminal: 12.5 } })).toBeUndefined()
    expect(importUpstreamAppearance({ uiFont: 'custom', uiFontCustom: 'Arial; bad', terminalFont: 'unknown', uiFontSize: '16px; color:red' })).toBeUndefined()
    expect(importUpstreamAppearance({ uiFont: 'custom', uiFontCustom: 'Arial' })).toEqual({ fontFamilies: { text: 'Arial' } })
    expect(sanitizeNativeAppearance({ fontFamilies: { text: 'A,'.repeat(17) } })).toBeUndefined()
    expect(sanitizeNativeAppearance({ fontSizes: { terminal: 21 } })).toBeUndefined()
  })

  it('imports native-only backups and original upstream appearance-only configurations', () => {
    const appearance = { preference: 'dark', fontFamilies: { text: 'Arial', terminal: 'Consolas' }, fontSizes: { text: 15, terminal: 13 } }
    expect(validateImportedConfigJson(JSON.stringify({ nativeAppearance: appearance }))).toEqual({ ok: true, settings: {}, nativeAppearance: appearance })
    expect(validateImportedConfigJson('{"themeOverride":"light","uiFont":"inter"}')).toMatchObject({ ok: true, nativeAppearance: { preference: 'light', fontFamilies: { text: NATIVE_UI_FONTS.inter } } })
    expect(validateImportedConfigJson('{"nativeAppearance":{"fontFamilies":{"text":"url(evil)"}}}').ok).toBe(false)
  })

  it('calls native actions from presets, custom font validation and font size controls', () => {
    const actions = { setFamily: vi.fn(), setSize: vi.fn() }
    render(<NativeTypographySettings appearance={{ fontFamilies: { text: '', terminal: '' }, fontSizes: { text: 14 } }} actions={actions} locale="en" />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Native interface font' }), { target: { value: 'inter' } })
    expect(actions.setFamily).toHaveBeenCalledWith('text', NATIVE_UI_FONTS.inter)
    const terminal = screen.getByRole('combobox', { name: 'Terminal font' })
    fireEvent.change(terminal, { target: { value: 'custom' } })
    const custom = screen.getByRole('textbox', { name: /Terminal font/ })
    fireEvent.change(custom, { target: { value: 'url(evil)' } })
    fireEvent.blur(custom)
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(actions.setFamily).toHaveBeenCalledTimes(1)
    fireEvent.change(custom, { target: { value: 'Courier New' } })
    fireEvent.blur(custom)
    expect(actions.setFamily).toHaveBeenLastCalledWith('terminal', 'Courier New')
    fireEvent.change(screen.getByRole('combobox', { name: 'Native content size' }), { target: { value: '16' } })
    expect(actions.setSize).toHaveBeenCalledExactlyOnceWith('text', 16)
  })
})
