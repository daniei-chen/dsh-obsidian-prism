// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFontPreview, CUSTOM_FONTS_STYLE_ID, queryLocalFontFamilies } from '../src/theme/client/runtime/font-customizer.ts'
import { useCustomFontEditor } from '../src/theme/client/ui/useCustomFontEditor.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import { FONT_SETTINGS_COPY } from '../src/theme/shared/font-settings-copy.ts'

const initial = { ...DEFAULT_PRISM_SETTINGS, enabled: true, chatFont: 'custom' as const, chatFontCustom: 'Arial',
  codeFont: 'custom' as const, codeFontCustom: 'Mono' }
const style = () => document.getElementById(CUSTOM_FONTS_STYLE_ID)?.textContent
function mount(save = vi.fn(async (_value: string) => {})) {
  const preview = createFontPreview(document, () => initial)
  preview.sync()
  function Editor({ saved = initial.chatFontCustom, active = true }) {
    const editor = useCustomFontEditor('chatFontCustom', saved, active, save, preview.preview)
    return <><input {...editor.input} /><button data-prism-clear-chat-font="" onClick={editor.reset}>Reset</button>
      {editor.warning && <span role="alert">Filtered</span>}</>
  }
  const view = render(<Editor />)
  const input = view.getByRole('textbox') as HTMLInputElement
  fireEvent.focus(input)
  return { ...view, save, input, preview, Editor }
}
beforeEach(() => vi.useFakeTimers())
afterEach(() => { cleanup(); document.getElementById(CUSTOM_FONTS_STYLE_ID)?.remove(); vi.useRealTimers() })

describe('custom font edit lifetime', () => {
  it('previews only accepted names, preserves the focused draft, and commits after 180ms of quiet', async () => {
    const { save, input, rerender, Editor, getByRole } = mount()
    fireEvent.change(input, { target: { value: 'Maple' } })
    expect(style()).toContain('Maple')
    await act(() => vi.advanceTimersByTimeAsync(150))
    fireEvent.change(input, { target: { value: 'Maple Mono, bad; color:red,' } })
    expect(style()).toContain('Maple Mono')
    expect(style()).not.toContain('color:red')
    expect(getByRole('alert')).toBeTruthy()
    rerender(<Editor saved="External" />)
    expect(input.value).toBe('Maple Mono, bad; color:red,')
    await act(() => vi.advanceTimersByTimeAsync(179))
    expect(save).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(save).toHaveBeenCalledWith('Maple Mono')
    fireEvent.keyDown(input, { key: 'Enter' }); fireEvent.blur(input)
    expect(save).toHaveBeenCalledOnce()
    expect(input.value).toBe('Maple Mono')
  })
  it('waits for composition end and flushes the committed family when settings close', async () => {
    const { input, save, unmount } = mount()
    fireEvent.compositionStart(input)
    fireEvent.change(input, { target: { value: 'xia' } })
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    await act(() => vi.advanceTimersByTimeAsync(500))
    expect(save).not.toHaveBeenCalled()
    expect(style()).not.toContain('xia')
    fireEvent.change(input, { target: { value: '霞鹜文楷' } })
    fireEvent.compositionEnd(input)
    expect(style()).toContain('霞鹜文楷')
    unmount()
    await vi.advanceTimersByTimeAsync(500)
    expect(save).toHaveBeenCalledExactlyOnceWith('霞鹜文楷')
  })
  it('cancels pending writes on reset or external preset change', async () => {
    const { input, save, getByRole, rerender, Editor } = mount()
    fireEvent.change(input, { target: { value: 'Preview' } })
    const button = getByRole('button')
    fireEvent.blur(input, { relatedTarget: button }); fireEvent.click(button)
    expect(style()).not.toContain('Preview')
    fireEvent.change(input, { target: { value: 'Second' } })
    rerender(<Editor active={false} />)
    await act(() => vi.advanceTimersByTimeAsync(500))
    expect(save).not.toHaveBeenCalled()
    expect(style()).not.toContain('Second')
  })
  it('releases only the corresponding preview when a slow acknowledgement arrives', () => {
    const preview = createFontPreview(document, () => initial)
    const retireFirst = preview.preview('chatFontCustom', 'First')
    const retireCode = preview.preview('codeFontCustom', 'Maple')
    const retireNext = preview.preview('chatFontCustom', 'Second')
    retireFirst()
    expect(style()).toContain('Second')
    expect(style()).toContain('Maple')
    retireCode()
    expect(style()).toContain('Second')
    expect(style()).not.toContain('Maple')
    preview.sync({ ...initial, enabled: false })
    retireNext()
    expect(style()).toBeUndefined()
    preview.destroy(); preview.preview('chatFontCustom', 'Late')
    expect(style()).toBeUndefined()
  })
})

it('distinguishes API availability, permission, empty metadata and errors with localized recovery text', async () => {
  expect((await queryLocalFontFamilies(undefined)).status).toBe('unsupported')
  expect((await queryLocalFontFamilies({ queryLocalFonts: async () => [{ family: 'unsafe;' }] })).status).toBe('empty')
  for (const [name, status] of [['SecurityError', 'denied'], ['NotAllowedError', 'denied'], ['AbortError', 'error']]) {
    expect(await queryLocalFontFamilies({ queryLocalFonts: async () => { throw new DOMException('fixture', name) } }))
      .toEqual({ status, families: [] })
  }
  expect(Object.keys(FONT_SETTINGS_COPY)).toHaveLength(9)
  for (const copy of Object.values(FONT_SETTINGS_COPY)) {
    expect(new Set([copy.unsupported, copy.empty, copy.denied, copy.error, copy.loading]).size).toBe(5)
    expect(copy.success(12)).toContain('12')
  }
})
