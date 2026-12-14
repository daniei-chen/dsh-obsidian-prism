// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativeTypographySettings, type NativeTypographyDrafts } from '../src/theme/client/ui/NativeTypographySettings.tsx'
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

  it('calls native actions from presets and font size controls', () => {
    const actions = { setFamily: vi.fn(), setSize: vi.fn() }
    render(<NativeTypographySettings appearance={{ fontFamilies: { text: '', terminal: '' }, fontSizes: { text: 14 } }} actions={actions} locale="en" />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Native interface font' }), { target: { value: 'inter' } })
    expect(actions.setFamily).toHaveBeenCalledWith('text', NATIVE_UI_FONTS.inter)
    fireEvent.change(screen.getByRole('combobox', { name: 'Native content size' }), { target: { value: '16' } })
    expect(actions.setSize).toHaveBeenCalledExactlyOnceWith('text', 16)
  })

  it('rolls back a throwing preset setter and retries the exact preset, including long stacks', async () => {
    const setFamily = vi.fn().mockImplementationOnce(() => { throw new Error('write failed') })
    render(<NativeTypographySettings appearance={{ fontFamilies: { text: NATIVE_UI_FONTS.inter } }} actions={{ setFamily, setSize: vi.fn() }} locale="en" />)
    const select = screen.getByRole('combobox', { name: 'Native interface font' })
    fireEvent.change(select, { target: { value: 'system-sans' } })
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('Save failed'))
    expect(select).toHaveProperty('value', 'inter')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry' })) })
    expect(select).toHaveProperty('value', 'system-sans')
    fireEvent.change(select, { target: { value: 'system-sans' } })
    expect(setFamily.mock.calls).toEqual(Array(2).fill(['text', NATIVE_UI_FONTS['system-sans']]))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('restores the custom draft when a terminal preset rejects, even across a tab switch', async () => {
    const pending = Promise.withResolvers<void>()
    const setFamily = vi.fn().mockReturnValueOnce(pending.promise)
    const props = { appearance: { fontFamilies: { terminal: 'Before' } }, actions: { setFamily, setSize: vi.fn() }, locale: 'en' as const, drafts: {} }
    const first = render(<NativeTypographySettings {...props} />)
    const select = screen.getByRole('combobox', { name: 'Terminal font' })
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'Unsaved Mono' } })
    fireEvent.blur(input, { relatedTarget: select })
    fireEvent.change(select, { target: { value: 'nerd-mono' } })
    expect(setFamily).toHaveBeenCalledExactlyOnceWith('terminal', NATIVE_TERMINAL_FONTS['nerd-mono'])
    first.unmount()
    render(<NativeTypographySettings {...props} />)
    await act(async () => { pending.reject(new Error('write failed')) })
    expect(screen.getByRole('combobox', { name: 'Terminal font' })).toHaveProperty('value', 'custom')
    expect(screen.getByRole('textbox')).toHaveProperty('value', 'Unsaved Mono')
    fireEvent.blur(screen.getByRole('textbox'))
    expect(setFamily).toHaveBeenCalledOnce()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry' })) })
    expect(setFamily).toHaveBeenCalledTimes(2)
    expect(setFamily).toHaveBeenLastCalledWith('terminal', NATIVE_TERMINAL_FONTS['nerd-mono'])
    expect(screen.getByRole('combobox', { name: 'Terminal font' })).toHaveProperty('value', 'nerd-mono')
  })

  it('validates custom fonts and saves once across Enter, blur and save control', async () => {
    const actions = { setFamily: vi.fn(), setSize: vi.fn() }
    render(<NativeTypographySettings appearance={{ fontFamilies: { text: '', terminal: '' } }} actions={actions} locale="en" />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Terminal font' }), { target: { value: 'custom' } })
    const custom = screen.getByRole('textbox', { name: /Terminal font/ })
    expect(custom.getAttribute('data-appearance-target')).toBe('terminalFontCustom')
    fireEvent.change(custom, { target: { value: 'url(evil)' } })
    fireEvent.blur(custom)
    expect(screen.getByRole('alert').textContent).toContain('Invalid font')
    expect(actions.setFamily).not.toHaveBeenCalled()

    const exactFamily = 'Courier New, Cascadia Code, Consolas, ui-monospace, monospace'
    fireEvent.change(custom, { target: { value: exactFamily } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    fireEvent.keyDown(custom, { key: 'Enter' })
    fireEvent.blur(custom)
    await act(async () => {})
    expect(actions.setFamily).toHaveBeenCalledExactlyOnceWith('terminal', exactFamily)
    expect(document.querySelector('[data-prism-font-save]')).toBeNull()
  })

  it('ignores Enter and Ctrl/Cmd+S during IME composition, including keyCode 229', async () => {
    const actions = { setFamily: vi.fn(), setSize: vi.fn() }
    render(<NativeTypographySettings appearance={{ fontFamilies: { text: '', terminal: '' } }} actions={actions} locale="en" />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Native interface font' }), { target: { value: 'custom' } })
    const custom = screen.getByRole('textbox', { name: /Native interface font/ })
    fireEvent.change(custom, { target: { value: '霞鹜文楷' } })
    fireEvent.compositionStart(custom)
    expect(fireEvent.keyDown(custom, { key: 'Enter' })).toBe(true)
    expect(fireEvent.keyDown(custom, { key: 's', ctrlKey: true })).toBe(true)
    expect(fireEvent.keyDown(custom, { key: 'S', metaKey: true })).toBe(true)
    fireEvent.compositionEnd(custom)
    for (const ime of [{ keyCode: 229 }, { isComposing: true }]) {
      expect(fireEvent.keyDown(custom, { key: 'Enter', ...ime })).toBe(true)
      expect(fireEvent.keyDown(custom, { key: 's', ctrlKey: true, ...ime })).toBe(true)
      expect(fireEvent.keyDown(custom, { key: 'S', metaKey: true, ...ime })).toBe(true)
    }
    expect(actions.setFamily).not.toHaveBeenCalled()
    fireEvent.blur(custom)
    await act(async () => {})
    expect(actions.setFamily).toHaveBeenCalledExactlyOnceWith('text', '霞鹜文楷')
  })

  it('supports Meta+S as a save shortcut', async () => {
    const actions = { setFamily: vi.fn(), setSize: vi.fn() }
    render(<NativeTypographySettings appearance={{ fontFamilies: { text: '', terminal: '' } }} actions={actions} locale="en" />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Terminal font' }), { target: { value: 'custom' } })
    const custom = screen.getByRole('textbox', { name: /Terminal font/ })
    fireEvent.change(custom, { target: { value: 'Maple Mono' } })
    fireEvent.keyDown(custom, { key: 's', metaKey: true })
    await act(async () => {})
    expect(actions.setFamily).toHaveBeenCalledExactlyOnceWith('terminal', 'Maple Mono')
  })

  it('supports Cmd/Ctrl+S and retries failed setters while retaining the draft', async () => {
    const setFamily = vi.fn().mockRejectedValueOnce(new Error('native write failed')).mockResolvedValue(undefined)
    const actions = { setFamily, setSize: vi.fn() }
    render(<NativeTypographySettings appearance={{ fontFamilies: { text: '', terminal: '' } }} actions={actions} locale="en" />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Native interface font' }), { target: { value: 'custom' } })
    const custom = screen.getByRole('textbox', { name: /Native interface font/ })
    fireEvent.change(custom, { target: { value: 'Maple Sans' } })
    fireEvent.keyDown(custom, { key: 's', ctrlKey: true })
    await act(async () => {})
    expect(screen.getByRole('alert').textContent).toContain('Save failed')
    expect((custom as HTMLInputElement).value).toBe('Maple Sans')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await act(async () => {})
    expect(setFamily).toHaveBeenCalledTimes(2)
    expect(setFamily).toHaveBeenLastCalledWith('text', 'Maple Sans')
    expect(document.querySelector('[data-prism-font-save]')).toBeNull()
  })

  it('protects a dirty draft from incoming snapshots and requires a conflict choice', async () => {
    const actions = { setFamily: vi.fn(), setSize: vi.fn() }
    const view = render(<NativeTypographySettings appearance={{ fontFamilies: { text: 'Original', terminal: '' } }} actions={actions} locale="en" />)
    const custom = screen.getByRole('textbox', { name: /Native interface font/ })
    fireEvent.change(custom, { target: { value: 'My choice' } })
    view.rerender(<NativeTypographySettings appearance={{ fontFamilies: { text: 'External change', terminal: '' } }} actions={actions} locale="en" />)
    expect((custom as HTMLInputElement).value).toBe('My choice')
    expect(custom.getAttribute('data-appearance-target')).toBe('uiFontCustom')
    expect(screen.getByText('Font changed elsewhere.')).toBeTruthy()
    fireEvent.blur(custom)
    fireEvent.keyDown(custom, { key: 'Enter' })
    fireEvent.keyDown(custom, { key: 's', ctrlKey: true })
    expect(actions.setFamily).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Keep mine' }))
    await act(async () => {})
    expect(actions.setFamily).toHaveBeenCalledExactlyOnceWith('text', 'My choice')
  })

  it('compares Keep mine to the live font even when the draft returns to its old baseline', async () => {
    const actions = { setFamily: vi.fn(), setSize: vi.fn() }
    const row = (text: string) => <NativeTypographySettings appearance={{ fontFamilies: { text } }} actions={actions} locale="en" />
    const view = render(row('Original'))
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'Intermediate' } })
    view.rerender(row('External'))
    fireEvent.change(input, { target: { value: 'Original' } })
    fireEvent.blur(input)
    expect(actions.setFamily).not.toHaveBeenCalled()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Keep mine' })) })
    fireEvent.blur(input)
    expect(actions.setFamily).toHaveBeenCalledExactlyOnceWith('text', 'Original')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('preserves a newer cached draft across a previous mount’s late acknowledgement and snapshot', async () => {
    const pending = Promise.withResolvers<void>()
    const setFamily = vi.fn().mockReturnValueOnce(pending.promise)
    const drafts: NativeTypographyDrafts = {}
    const row = (terminal: string) => <NativeTypographySettings appearance={{ fontFamilies: { terminal } }} actions={{ setFamily, setSize: vi.fn() }} locale="en" drafts={drafts} />
    const first = render(row('Original'))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'First' } })
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' })
    first.unmount()
    const second = render(row('Original'))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Newer draft' } })
    await act(async () => { pending.resolve() })
    second.unmount()
    render(row('First'))
    expect(screen.getByRole('textbox')).toHaveProperty('value', 'Newer draft')
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy()
    expect(setFamily).toHaveBeenCalledExactlyOnceWith('terminal', 'First')
  })

  it('serializes explicit saves across remounts and coalesces duplicate triggers', async () => {
    const first = Promise.withResolvers<void>()
    const second = Promise.withResolvers<void>()
    const setFamily = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const props = { appearance: { fontFamilies: { text: 'Original' } }, actions: { setFamily, setSize: vi.fn() }, locale: 'en' as const, drafts: {} }
    const view = render(<NativeTypographySettings {...props} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'First' } })
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' })
    view.unmount()
    render(<NativeTypographySettings {...props} />)
    const input = screen.getByRole('textbox')
    fireEvent.blur(input)
    fireEvent.change(input, { target: { value: 'Second' } })
    fireEvent.keyDown(input, { key: 'S', metaKey: true })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.blur(input)
    expect(setFamily).toHaveBeenCalledExactlyOnceWith('text', 'First')
    await act(async () => { first.resolve() })
    expect(setFamily.mock.calls).toEqual([['text', 'First'], ['text', 'Second']])
    await act(async () => { second.resolve() })
    fireEvent.blur(input)
    expect(setFamily).toHaveBeenCalledTimes(2)
    expect(input).toHaveProperty('value', 'Second')
    expect(document.querySelector('[data-prism-font-save]')).toBeNull()
  })

  it.each(['Keep mine', 'Use latest'])('cancels a queued write on an external change and waits for %s', async choice => {
    const pending = Promise.withResolvers<void>()
    const setFamily = vi.fn().mockReturnValueOnce(pending.promise)
    const row = (text: string) => <NativeTypographySettings appearance={{ fontFamilies: { text } }} actions={{ setFamily, setSize: vi.fn() }} locale="en" />
    const view = render(row('Original'))
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'First' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.change(input, { target: { value: 'Second' } })
    fireEvent.keyDown(input, { key: 's', ctrlKey: true })
    view.rerender(row('External'))
    await act(async () => { pending.resolve() })
    view.rerender(row('Latest'))
    fireEvent.blur(input)
    expect(input).toHaveProperty('value', 'Second')
    expect(setFamily).toHaveBeenCalledExactlyOnceWith('text', 'First')
    fireEvent.click(screen.getByRole('button', { name: choice }))
    expect(input).toHaveProperty('value', choice === 'Keep mine' ? 'Second' : 'Latest')
    expect(setFamily.mock.calls).toEqual(choice === 'Keep mine' ? [['text', 'First'], ['text', 'Second']] : [['text', 'First']])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps a conflict visible when an in-flight setter fails', async () => {
    let rejectWrite!: (error: Error) => void
    const setFamily = vi.fn(() => new Promise<void>((_resolve, reject) => { rejectWrite = reject }))
    const actions = { setFamily, setSize: vi.fn() }
    const view = render(<NativeTypographySettings appearance={{ fontFamilies: { text: 'Original', terminal: '' } }} actions={actions} locale="en" />)
    const custom = screen.getByRole('textbox', { name: /Native interface font/ })
    fireEvent.change(custom, { target: { value: 'My choice' } })
    fireEvent.keyDown(custom, { key: 's', ctrlKey: true })
    expect(setFamily).toHaveBeenCalledOnce()
    view.rerender(<NativeTypographySettings appearance={{ fontFamilies: { text: 'External', terminal: '' } }} actions={actions} locale="en" />)
    await act(async () => { rejectWrite(new Error('write failed')) })
    expect(screen.getByText('Font changed elsewhere.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Keep mine' })).toBeTruthy()
    expect(custom).toHaveProperty('value', 'My choice')
  })

  it('discards a conflicted draft without writing and follows clean incoming snapshots', () => {
    const actions = { setFamily: vi.fn(), setSize: vi.fn() }
    const view = render(<NativeTypographySettings appearance={{ fontFamilies: { text: 'Original', terminal: '' } }} actions={actions} locale="en" />)
    const custom = screen.getByRole('textbox', { name: /Native interface font/ })
    fireEvent.change(custom, { target: { value: 'Draft' } })
    view.rerender(<NativeTypographySettings appearance={{ fontFamilies: { text: 'External', terminal: '' } }} actions={actions} locale="en" />)
    fireEvent.click(screen.getByRole('button', { name: 'Use latest' }))
    expect((custom as HTMLInputElement).value).toBe('External')
    expect(actions.setFamily).not.toHaveBeenCalled()
    view.rerender(<NativeTypographySettings appearance={{ fontFamilies: { text: 'Later snapshot', terminal: '' } }} actions={actions} locale="en" />)
    expect((custom as HTMLInputElement).value).toBe('Later snapshot')
  })

  it('avoids unchanged writes and preserves cached drafts through a remount', () => {
    const actions = { setFamily: vi.fn(), setSize: vi.fn() }
    const drafts: NativeTypographyDrafts = {}
    const appearance = { fontFamilies: { text: "'Courier New',  monospace", terminal: '' } }
    const props = { appearance, actions, locale: 'en' as const, drafts }
    const first = render(<NativeTypographySettings {...props} />)
    const custom = screen.getByRole('textbox', { name: /Native interface font/ })
    expect((custom as HTMLInputElement).value).toBe("'Courier New',  monospace")
    fireEvent.change(custom, { target: { value: 'Courier New, monospace' } })
    fireEvent.blur(custom)
    expect(actions.setFamily).not.toHaveBeenCalled()
    expect((custom as HTMLInputElement).value).toBe("'Courier New',  monospace")
    fireEvent.change(custom, { target: { value: 'Saved after tab' } })
    first.unmount()

    render(<NativeTypographySettings {...props} />)
    expect((screen.getByRole('textbox', { name: /Native interface font/ }) as HTMLInputElement).value).toBe('Saved after tab')
  })
})
