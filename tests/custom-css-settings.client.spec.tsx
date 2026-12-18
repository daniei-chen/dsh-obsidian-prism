// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { callPrismApi } from '../src/theme/client/runtime/prism-api.ts'
import { CUSTOM_CSS_COPY } from '../src/theme/client/ui/custom-assets-copy.ts'
import { CustomCssSettings } from '../src/theme/client/ui/CustomCssSettings.tsx'
import {
  HUMAN_ERROR_COPY,
  humanErrorActionLabel,
  humanErrorCloseLabel,
} from '../src/theme/shared/human-error.ts'
import type { PrismLocaleCode } from '../src/theme/shared/i18n.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'

vi.mock('../src/theme/client/runtime/prism-api.ts', () => ({
  callPrismApi: vi.fn(),
}))

const rpc = vi.mocked(callPrismApi)
const settings = { ...DEFAULT_PRISM_SETTINGS, customCss: 'on' as const }

function cssState(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    css: '',
    revision: 'rev-1',
    status: 'active',
    blockedImports: 0,
    blockedRemoteUrls: 0,
    blockedDangerousExprs: 0,
    ...overrides,
  }
}

function mount(locale: PrismLocaleCode = 'en', overrides: Partial<typeof settings> = {}) {
  const setField = vi.fn()
  const view = render(<CustomCssSettings settings={{ ...settings, ...overrides }} locale={locale} setField={setField} />)
  return { ...view, setField }
}

function source(view: ReturnType<typeof mount>) {
  return view.container.querySelector<HTMLTextAreaElement>('[data-prism-custom-css-source]')!
}

function control(view: ReturnType<typeof mount>, selector: string) {
  return view.container.querySelector<HTMLButtonElement>(selector)!
}

afterEach(() => {
  cleanup()
  rpc.mockReset()
  vi.restoreAllMocks()
})

describe('CustomCssSettings human error integration', () => {
  it('shows the upstream disabled state without implying that the local file is missing', async () => {
    rpc.mockResolvedValueOnce(cssState({ css: 'body { color: red; }' }) as never)
    const view = mount('en', { customCss: 'off' })
    const fileStatus = view.container.querySelector('[data-prism-custom-css-file-status]')!
    await waitFor(() => expect(fileStatus.getAttribute('data-prism-custom-css-file-status')).toBe('active'))
    expect(fileStatus.textContent).toBe(CUSTOM_CSS_COPY.en.disabled)
    expect(fileStatus.textContent).not.toBe(CUSTOM_CSS_COPY.en.missing)
  })

  it('projects a load failure into a sanitized alert and retries the read', async () => {
    rpc.mockRejectedValueOnce(new Error(
      'HTTP 502 Bearer abc.def token=topsecret sk-secret123456 C:\\Users\\a\\secret.txt at run (C:\\app\\server.mjs:1:2)',
    ))
    const view = mount('en')
    const alert = await screen.findByRole('alert')
    expect(alert.hasAttribute('data-prism-custom-css-status')).toBe(true)
    expect(alert.getAttribute('data-error-code')).toBe('http_error')
    expect(alert.textContent).toContain(HUMAN_ERROR_COPY.en.net.w)
    expect(alert.textContent).not.toMatch(/Bearer|abc\.def|topsecret|sk-secret123456|C:\\Users|server\.mjs/)
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc.mock.calls[0]?.[0]).toBe('/prism-api/custom-css')
    expect(rpc.mock.calls[0]?.[1]).toMatchObject({ method: 'GET' })

    rpc.mockResolvedValueOnce(cssState({ css: 'body { color: red; }' }) as never)
    fireEvent.click(within(alert).getByRole('button', { name: humanErrorActionLabel('en', 'retry') }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    const editor = source(view)
    expect(editor.disabled).toBe(false)
    expect(editor.value).toBe('body { color: red; }')
    expect(rpc).toHaveBeenCalledTimes(2)
  })

  it('localizes an invalid response and exposes accessible close and retry actions', async () => {
    rpc.mockResolvedValueOnce({ ok: false, code: 'invalid_response' } as never)
    mount('zh-CN')
    const alert = await screen.findByRole('alert')
    expect(alert.getAttribute('data-error-code')).toBe('invalid_response')
    expect(alert.textContent).toContain(HUMAN_ERROR_COPY['zh-CN'].gen.w)
    expect(within(alert).getByRole('button', { name: humanErrorCloseLabel('zh-CN') })).toBeTruthy()
    expect(within(alert).getByRole('button', { name: humanErrorActionLabel('zh-CN', 'retry') })).toBeTruthy()
  })

  it('keeps the draft after a save failure, sanitizes unknown text and retries the save', async () => {
    rpc.mockResolvedValueOnce(cssState({ css: 'a{}', revision: 'rev-1' }) as never)
    const view = mount('en')
    const editor = source(view)
    await waitFor(() => expect(editor.disabled).toBe(false))
    fireEvent.change(editor, { target: { value: 'b{}' } })
    const dispatch = vi.spyOn(window, 'dispatchEvent')
    rpc.mockResolvedValueOnce({
      ok: false,
      code: 'unexpected-save',
      error: 'Save blocked Bearer abc.def sk-secret123456 token=topsecret C:\\Users\\a\\secret.txt at write (C:\\app\\css.mjs:3:4)',
    } as never)
    fireEvent.click(control(view, '[data-prism-custom-css-save]'))
    const alert = await screen.findByRole('alert')
    expect(alert.getAttribute('data-error-code')).toBe('unknown_error')
    expect(alert.textContent).toContain('Save blocked')
    expect(alert.textContent).not.toMatch(/Bearer|abc\.def|sk-secret123456|topsecret|C:\\Users|css\.mjs/)
    expect(editor.value).toBe('b{}')
    expect(rpc.mock.calls[1]?.[1]?.body).toEqual({ css: 'b{}', revision: 'rev-1' })
    expect(dispatch.mock.calls.some(([event]) => event instanceof CustomEvent && event.type === 'dsh:prism:custom-css-changed')).toBe(false)

    rpc.mockResolvedValueOnce(cssState({
      css: 'b{}', revision: 'rev-2',
      blockedImports: 1, blockedRemoteUrls: 2, blockedDangerousExprs: 3,
    }) as never)
    fireEvent.click(within(alert).getByRole('button', { name: humanErrorActionLabel('en', 'retry') }))
    const status = await screen.findByRole('status')
    expect(status.hasAttribute('data-prism-custom-css-status')).toBe(true)
    expect(status.textContent).toBe('Local styles saved · 6')
    expect(editor.value).toBe('b{}')
    expect(rpc.mock.calls[2]?.[1]?.body).toEqual({ css: 'b{}', revision: 'rev-1' })
    expect(dispatch.mock.calls.some(([event]) => event instanceof CustomEvent && event.type === 'dsh:prism:custom-css-changed')).toBe(true)
  })

  it('dismisses a save failure without discarding the draft or issuing another request', async () => {
    rpc.mockResolvedValueOnce(cssState({ css: 'a{}', revision: 'rev-1' }) as never)
    const view = mount('en')
    const editor = source(view)
    await waitFor(() => expect(editor.disabled).toBe(false))
    fireEvent.change(editor, { target: { value: 'draft{}' } })
    rpc.mockRejectedValueOnce(new Error('HTTP 500'))
    fireEvent.click(control(view, '[data-prism-custom-css-save]'))
    const alert = await screen.findByRole('alert')
    expect(alert.getAttribute('data-error-code')).toBe('http_error')
    fireEvent.click(within(alert).getByRole('button', { name: humanErrorCloseLabel('en') }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(editor.value).toBe('draft{}')
    expect(rpc).toHaveBeenCalledTimes(2)
  })

  it('preserves the confirm-discard reload flow for unsaved text', async () => {
    rpc.mockResolvedValueOnce(cssState({ css: 'saved{}', revision: 'rev-1' }) as never)
    const view = mount('en')
    const editor = source(view)
    await waitFor(() => expect(editor.disabled).toBe(false))
    fireEvent.change(editor, { target: { value: 'draft{}' } })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    rpc.mockResolvedValueOnce(cssState({ css: 'remote{}', revision: 'rev-2' }) as never)
    const reload = control(view, '[data-prism-custom-css-reload]')
    fireEvent.click(reload)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(editor.value).toBe('draft{}')
    expect(rpc).toHaveBeenCalledTimes(1)
    fireEvent.click(reload)
    expect(confirm).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(editor.value).toBe('remote{}'))
    expect(rpc).toHaveBeenCalledTimes(2)
  })

  it('tracks the saved snapshot and enables Save only for a meaningful draft change', async () => {
    rpc.mockResolvedValueOnce(cssState({ css: 'a{}', revision: 'rev-1' }) as never)
    const view = mount('en')
    const editor = source(view)
    await waitFor(() => expect(editor.disabled).toBe(false))
    const fieldset = view.container.querySelector<HTMLElement>('[data-prism-custom-css-editor]')!
    const save = control(view, '[data-prism-custom-css-save]')
    expect(fieldset.getAttribute('data-prism-custom-css-dirty')).toBe('0')
    expect(save.disabled).toBe(true)
    expect(view.container.querySelector('[data-prism-custom-css-file-status]')?.getAttribute('data-prism-custom-css-file-status')).toBe('active')

    fireEvent.change(editor, { target: { value: 'b{}' } })
    expect(fieldset.getAttribute('data-prism-custom-css-dirty')).toBe('1')
    expect(save.disabled).toBe(false)
    expect(view.getByText(CUSTOM_CSS_COPY.en.unsaved)).toBeTruthy()

    fireEvent.change(editor, { target: { value: 'a{}' } })
    expect(fieldset.getAttribute('data-prism-custom-css-dirty')).toBe('0')
    expect(save.disabled).toBe(true)
    expect(view.container.querySelector('[data-prism-custom-css-draft-state]')).toBeNull()
  })

  it.each([
    ['rejected-too-large', CUSTOM_CSS_COPY.en.rejectedTooLarge],
    ['rejected-symlink', CUSTOM_CSS_COPY.en.rejectedSymlink],
    ['rejected-non-file', CUSTOM_CSS_COPY.en.rejectedNonFile],
    ['error', CUSTOM_CSS_COPY.en.error],
  ])('locks editing and explains how to recover from a %s file state', async (status, message) => {
    rpc.mockResolvedValueOnce(cssState({ status, css: '', revision: `rev-${status}` }) as never)
    const view = mount('en')
    const fileStatus = view.container.querySelector('[data-prism-custom-css-file-status]')!
    await waitFor(() => expect(fileStatus.getAttribute('data-prism-custom-css-file-status')).toBe(status))
    expect(fileStatus.textContent).toBe(message)
    expect(source(view).disabled).toBe(true)
    expect(control(view, '[data-prism-custom-css-save]').disabled).toBe(true)
    expect(control(view, '[data-prism-custom-css-reload]').disabled).toBe(false)
  })

  it('recovers a stale save by reading the latest revision before retrying the retained draft', async () => {
    rpc.mockResolvedValueOnce(cssState({ css: 'a{}', revision: 'rev-1' }) as never)
    const view = mount('en')
    const editor = source(view)
    await waitFor(() => expect(editor.disabled).toBe(false))
    fireEvent.change(editor, { target: { value: 'b{}' } })

    rpc.mockRejectedValueOnce(new Error('HTTP 409'))
    fireEvent.click(control(view, '[data-prism-custom-css-save]'))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(CUSTOM_CSS_COPY.en.conflictWhat)
    expect(alert.textContent).toContain(CUSTOM_CSS_COPY.en.conflictWhy)
    expect(editor.value).toBe('b{}')

    rpc.mockResolvedValueOnce(cssState({ css: 'peer{}', revision: 'rev-2' }) as never)
    rpc.mockResolvedValueOnce(cssState({ css: 'b{}', revision: 'rev-3' }) as never)
    fireEvent.click(within(alert).getByRole('button', { name: humanErrorActionLabel('en', 'retry') }))
    const status = await screen.findByRole('status')
    expect(status.hasAttribute('data-prism-custom-css-status')).toBe(true)
    expect(rpc.mock.calls[2]?.[1]).toMatchObject({ method: 'GET' })
    expect(rpc.mock.calls[3]?.[1]?.body).toEqual({ css: 'b{}', revision: 'rev-2' })
    expect(editor.value).toBe('b{}')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('aborts the initial read and an in-flight save on unmount', async () => {
    const first = Promise.withResolvers<unknown>()
    rpc.mockReturnValueOnce(first.promise as never)
    const firstView = mount('en')
    const readSignal = rpc.mock.calls[0]?.[1]?.signal
    expect(readSignal?.aborted).toBe(false)
    firstView.unmount()
    expect(readSignal?.aborted).toBe(true)
    await act(async () => { first.resolve(cssState()) })

    rpc.mockResolvedValueOnce(cssState({ css: 'a{}', revision: 'rev-1' }) as never)
    const secondView = mount('en')
    const editor = source(secondView)
    await waitFor(() => expect(editor.disabled).toBe(false))
    fireEvent.change(editor, { target: { value: 'b{}' } })
    const pending = Promise.withResolvers<unknown>()
    rpc.mockReturnValueOnce(pending.promise as never)
    fireEvent.click(control(secondView, '[data-prism-custom-css-save]'))
    const saveSignal = rpc.mock.calls.at(-1)?.[1]?.signal
    expect(saveSignal?.aborted).toBe(false)
    secondView.unmount()
    expect(saveSignal?.aborted).toBe(true)
    await act(async () => { pending.resolve({ ok: false, code: 'invalid_response' }) })
  })
})
