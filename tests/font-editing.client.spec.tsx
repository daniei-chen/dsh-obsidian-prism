// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFontPreview, CUSTOM_FONTS_STYLE_ID, queryLocalFontFamilies } from '../src/theme/client/runtime/font-customizer.ts'
import { useCustomFontEditor, type CustomFontSaveStatus } from '../src/theme/client/ui/useCustomFontEditor.ts'
import { CUSTOM_CSS_COPY, CUSTOM_FONT_SAVE_COPY } from '../src/theme/client/ui/custom-assets-copy.ts'
import { FontSaveControl } from '../src/theme/client/ui/FontSaveControl.tsx'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import { FONT_SETTINGS_COPY } from '../src/theme/shared/font-settings-copy.ts'

const initial = { ...DEFAULT_PRISM_SETTINGS, enabled: true, chatFont: 'custom' as const, chatFontCustom: 'Arial',
  codeFont: 'custom' as const, codeFontCustom: 'Mono' }
const style = () => document.getElementById(CUSTOM_FONTS_STYLE_ID)?.textContent
function mount(save = vi.fn(async (_value: string) => {}), field: 'chatFontCustom' | 'codeFontCustom' = 'chatFontCustom') {
  const preview = createFontPreview(document, () => initial)
  preview.sync()
  function Editor({ saved = initial[field], active = true }: { saved?: string; active?: boolean }) {
    const editor = useCustomFontEditor(field, saved, active, save, preview.preview)
    const reset = field === 'chatFontCustom' ? { 'data-prism-clear-chat-font': '' } : { 'data-prism-clear-code-font': '' }
    return <><input {...editor.input} /><button {...reset} onClick={editor.reset}>Reset</button>
      <button onClick={editor.commit}>Save</button>
      <button onClick={editor.restore}>Restore</button>
      <output aria-label="Save status">{editor.status}</output>
      <output aria-label="Dirty">{String(editor.isDirty)}</output>
      {editor.warning && <span role="alert">Filtered</span>}</>
  }
  const view = render(<Editor />)
  const input = view.getByRole('textbox') as HTMLInputElement
  fireEvent.focus(input)
  const status = () => view.getByLabelText('Save status').textContent as CustomFontSaveStatus
  return { ...view, save, input, preview, Editor, status }
}
beforeEach(() => vi.useFakeTimers())
afterEach(() => { cleanup(); document.getElementById(CUSTOM_FONTS_STYLE_ID)?.remove(); vi.useRealTimers() })

describe('custom font edit lifetime', () => {
  it('previews only accepted names, preserves the focused draft, and commits after 180ms of quiet', async () => {
    const { save, input, rerender, Editor, getByRole, status } = mount()
    fireEvent.change(input, { target: { value: 'Maple' } })
    expect(status()).toBe('dirty')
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
    expect(status()).toBe('dirty')
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(save).toHaveBeenCalledWith('Maple Mono')
    expect(status()).toBe('clean')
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
    const button = getByRole('button', { name: 'Reset' })
    fireEvent.blur(input, { relatedTarget: button }); fireEvent.click(button)
    expect(style()).not.toContain('Preview')
    fireEvent.change(input, { target: { value: 'Second' } })
    rerender(<Editor active={false} />)
    await act(() => vi.advanceTimersByTimeAsync(500))
    expect(save).not.toHaveBeenCalled()
    expect(style()).not.toContain('Second')
  })
  it('keeps an invalid name out of persistence and recovers to a valid draft', async () => {
    const { input, save, getByLabelText, getByRole, status } = mount()
    fireEvent.change(input, { target: { value: ';;;' } })
    expect(status()).toBe('invalid')
    expect(getByLabelText('Dirty').textContent).toBe('true')
    expect(getByRole('alert').textContent).toBe('Filtered')
    expect(input.value).toBe(';;;')
    await act(() => vi.advanceTimersByTimeAsync(500))
    expect(save).not.toHaveBeenCalled()

    fireEvent.blur(input)
    expect(status()).toBe('invalid')
    expect(input.value).toBe(';;;')
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'Maple Mono' } })
    expect(status()).toBe('dirty')
    expect(input.value).toBe('Maple Mono')
    await act(() => vi.advanceTimersByTimeAsync(180))
    expect(save).toHaveBeenCalledExactlyOnceWith('Maple Mono')
    expect(status()).toBe('clean')
  })
  it('restores the previous draft, preview and retry state when reset persistence fails', async () => {
    const { input, save, getByRole, status } = mount()
    fireEvent.change(input, { target: { value: 'Maple Mono' } })
    expect(status()).toBe('dirty')
    fireEvent.blur(input, { relatedTarget: getByRole('button', { name: 'Reset' }) })
    fireEvent.click(getByRole('button', { name: 'Reset' }))
    expect(status()).toBe('saving')
    expect(input.value).toBe('')

    fireEvent.click(getByRole('button', { name: 'Restore' }))
    expect(status()).toBe('failed')
    expect(input.value).toBe('Maple Mono')
    expect(style()).toContain('Maple Mono')
    fireEvent.focus(input)
    expect(status()).toBe('saving')
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(save).toHaveBeenCalledExactlyOnceWith('Maple Mono')
    expect(status()).toBe('clean')
  })
  it.each(['chatFontCustom', 'codeFontCustom'] as const)(
    'keeps a failed %s draft and retries it on the next focus or blur', async field => {
      const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
      const { input, status } = mount(save, field)
      fireEvent.change(input, { target: { value: 'Retry Font' } })
      if (field === 'chatFontCustom') await act(() => vi.advanceTimersByTimeAsync(180))
      else fireEvent.blur(input)
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      expect(save).toHaveBeenCalledExactlyOnceWith('Retry Font')
      expect(status()).toBe('failed')
      expect(input.value).toBe('Retry Font')
      expect(style()).toContain('Retry Font')

      if (field === 'chatFontCustom') fireEvent.blur(input)
      else fireEvent.focus(input)
      expect(status()).toBe('saving')
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      expect(save).toHaveBeenCalledTimes(2)
      expect(status()).toBe('clean')
      expect(input.value).toBe('Retry Font')
    },
  )
  it('does not duplicate an identical pending save and supports explicit and Ctrl/Cmd+S commits', async () => {
    const pending = Promise.withResolvers<void>()
    const save = vi.fn().mockImplementationOnce(() => pending.promise).mockResolvedValue(undefined)
    const { input, getByRole, status } = mount(save)
    fireEvent.change(input, { target: { value: 'Manual' } })
    const shortcut = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })
    expect(input.dispatchEvent(shortcut)).toBe(false)
    expect(shortcut.defaultPrevented).toBe(true)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(save).toHaveBeenCalledExactlyOnceWith('Manual')
    expect(status()).toBe('saving')
    fireEvent.change(input, { target: { value: 'Manual, ' } })
    fireEvent.change(input, { target: { value: 'Manual' } })
    expect(status()).toBe('saving')
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.blur(input)
    fireEvent.click(getByRole('button', { name: 'Save' }))
    expect(save).toHaveBeenCalledOnce()
    expect(status()).toBe('saving')
    await act(async () => { pending.resolve(); await pending.promise })
    expect(status()).toBe('clean')

    fireEvent.change(input, { target: { value: 'Button Save' } })
    fireEvent.click(getByRole('button', { name: 'Save' }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(save).toHaveBeenLastCalledWith('Button Save')
    expect(save).toHaveBeenCalledTimes(2)

    fireEvent.change(input, { target: { value: 'Command Save' } })
    const commandShortcut = new KeyboardEvent('keydown', { key: 'S', metaKey: true, bubbles: true, cancelable: true })
    expect(input.dispatchEvent(commandShortcut)).toBe(false)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(save).toHaveBeenLastCalledWith('Command Save')
    expect(save).toHaveBeenCalledTimes(3)
  })
  it('finishes a newer pending value in order when the editor unmounts', async () => {
    const first = Promise.withResolvers<void>()
    const second = Promise.withResolvers<void>()
    const save = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { input, save: saveMock, unmount } = mount(save)
    fireEvent.change(input, { target: { value: 'First' } })
    await act(() => vi.advanceTimersByTimeAsync(180))
    fireEvent.change(input, { target: { value: 'Second' } })
    await act(() => vi.advanceTimersByTimeAsync(180))
    expect(saveMock).toHaveBeenCalledExactlyOnceWith('First')

    unmount()
    await act(async () => { first.resolve(); await first.promise })
    expect(saveMock).toHaveBeenLastCalledWith('Second')
    expect(saveMock).toHaveBeenCalledTimes(2)
    await act(async () => { second.resolve(); await second.promise })
  })
  it('keeps a reset draft clear when a save already in flight acknowledges late', async () => {
    const pending = Promise.withResolvers<void>()
    const save = vi.fn(() => pending.promise)
    const { input, save: saveMock, getByRole, rerender, Editor, status } = mount(save)
    fireEvent.change(input, { target: { value: 'Late Save' } })
    await act(() => vi.advanceTimersByTimeAsync(180))
    expect(saveMock).toHaveBeenCalledExactlyOnceWith('Late Save')

    fireEvent.click(getByRole('button', { name: 'Reset' }))
    expect(status()).toBe('saving')
    expect(input.value).toBe('')
    expect(style()).not.toContain('Late Save')
    await act(async () => { pending.resolve(); await pending.promise })
    rerender(<Editor saved="Late Save" />)
    expect(input.value).toBe('')
    rerender(<Editor saved="" />)
    expect(input.value).toBe('')
  })
  it('ignores IME key code 229 and keeps a newer edit dirty across a stale save acknowledgement', async () => {
    const first = Promise.withResolvers<void>()
    const second = Promise.withResolvers<void>()
    const save = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { input, save: saveMock, rerender, Editor, status } = mount(save)
    fireEvent.change(input, { target: { value: 'First' } })
    const imeSave = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, keyCode: 229, bubbles: true, cancelable: true })
    expect(input.dispatchEvent(imeSave)).toBe(true)
    expect(imeSave.defaultPrevented).toBe(false)
    expect(saveMock).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(180))
    expect(saveMock).toHaveBeenCalledExactlyOnceWith('First')

    fireEvent.change(input, { target: { value: 'Second' } })
    await act(() => vi.advanceTimersByTimeAsync(180))
    expect(status()).toBe('dirty')
    rerender(<Editor saved="First" />)
    expect(input.value).toBe('Second')
    await act(async () => { first.resolve(); await first.promise })
    expect(saveMock).toHaveBeenLastCalledWith('Second')
    expect(status()).toBe('saving')
    expect(input.value).toBe('Second')
    await act(async () => { second.resolve(); await second.promise })
    expect(status()).toBe('clean')
    expect(input.value).toBe('Second')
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

it('ships complete nine-locale custom-assets copy and exposes font conflict recovery actions', () => {
  const locales = ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr']
  expect(Object.keys(CUSTOM_FONT_SAVE_COPY).sort()).toEqual([...locales].sort())
  expect(Object.keys(CUSTOM_CSS_COPY).sort()).toEqual([...locales].sort())
  for (const copy of Object.values(CUSTOM_FONT_SAVE_COPY)) {
    expect(new Set([copy.dirty, copy.saving, copy.failed, copy.invalid, copy.conflict,
      copy.retry, copy.keep, copy.latest]).size).toBe(8)
  }
  for (const copy of Object.values(CUSTOM_CSS_COPY)) {
    expect(new Set([copy.title, copy.description, copy.save, copy.reload, copy.saved, copy.loading,
      copy.unsaved, copy.missing, copy.empty, copy.disabled, copy.rejectedTooLarge, copy.rejectedSymlink,
      copy.rejectedNonFile, copy.error, copy.conflictWhat, copy.conflictWhy, copy.conflictAction]).size).toBe(17)
    expect(copy.active(2)).toContain('2')
    expect(copy.blocked(3)).toContain('3')
  }

  const commit = vi.fn()
  const discard = vi.fn()
  const view = render(<FontSaveControl locale="de" status="conflict" commit={commit} discard={discard} />)
  expect(view.getByRole('alert').textContent).toBe(CUSTOM_FONT_SAVE_COPY.de.conflict)
  fireEvent.click(view.getByRole('button', { name: CUSTOM_FONT_SAVE_COPY.de.keep }))
  fireEvent.click(view.getByRole('button', { name: CUSTOM_FONT_SAVE_COPY.de.latest }))
  expect(commit).toHaveBeenCalledOnce()
  expect(discard).toHaveBeenCalledOnce()
})
