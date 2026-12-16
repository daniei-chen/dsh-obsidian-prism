// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OmniSidePane } from '../src/theme/client/ui/OmniSidePane.tsx'
import { HUMAN_ERROR_COPY } from '../src/theme/shared/human-error.ts'
import { PRISM_LOCALE_CODES } from '../src/theme/shared/i18n.ts'

function response(body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status: 200 })
}

function open(target: string): void {
  act(() => {
    window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', { detail: { target } }))
  })
}

function deferred() {
  let resolve!: (value: Response) => void
  const promise = new Promise<Response>((done) => { resolve = done })
  return { promise, resolve }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('OmniSidePane human error projection', () => {
  it('sanitizes unknown response text, keeps the error test hook, and renders HTML as text', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response({
      ok: false,
      error: '<img src=x onerror="globalThis.__omniPwned=1"> Denied file Bearer abc.def token=topsecret sk-secret123456 /home/alice/secret.txt C:\\Users\\alice\\secret.txt at handler (C:\\app\\server.mjs:10:2)',
    }))
    const view = render(<OmniSidePane enabled localeCode="en" />)
    open('/workspace/private.txt')

    const alert = await screen.findByRole('alert')
    expect(alert.getAttribute('data-testid')).toBe('prism-omni-error')
    expect(alert.getAttribute('data-error-code')).toBe('unknown_error')
    expect(alert.hasAttribute('data-prism-human-error')).toBe(true)
    expect(alert.textContent).toContain('Denied file')
    expect(alert.textContent).not.toMatch(/Bearer|abc\.def|topsecret|sk-secret123456|\/home\/|C:\\Users|server\.mjs/)
    expect(view.container.querySelector('img')).toBeNull()
    expect((globalThis as { __omniPwned?: number }).__omniPwned).toBeUndefined()
  })

  it('projects thrown transport errors into stable localized codes without exposing secrets', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('HTTP 429 token=secret Bearer abc.def'))
    render(<OmniSidePane enabled localeCode="en" />)
    open('/workspace/limited.txt')

    const alert = await screen.findByRole('alert')
    expect(alert.getAttribute('data-error-code')).toBe('rate_limited')
    expect(alert.textContent).toContain(HUMAN_ERROR_COPY.en.net.w)
    expect(alert.textContent).not.toContain('secret')
    expect(alert.textContent).not.toContain('Bearer')
  })

  it.each(PRISM_LOCALE_CODES)('localizes metadata failures without detail in %s', async (locale) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response({ ok: false }))
    render(<OmniSidePane enabled localeCode={locale} />)
    open('/workspace/empty.txt')

    const alert = await screen.findByRole('alert')
    const copy = HUMAN_ERROR_COPY[locale].gen
    expect(alert.getAttribute('data-error-code')).toBe('unknown_error')
    expect(alert.textContent).toContain(copy.w)
    expect(alert.textContent).toContain(copy.y)
    expect(alert.textContent).toContain(copy.a)
    expect(alert.textContent).not.toContain('Unable to preview resource')
  })

  it('retries the same metadata request and aborts a pending retry when the pane closes', async () => {
    const retry = deferred()
    const fetch = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(response({ ok: false, error: 'Denied file' }))
      .mockReturnValueOnce(retry.promise)
    render(<OmniSidePane enabled localeCode="en" />)
    open('/workspace/note.txt')

    const alert = await screen.findByRole('alert')
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }))
    await waitFor(() => { expect(fetch).toHaveBeenCalledTimes(2) })
    expect(fetch.mock.calls[1]?.[0]).toBe(fetch.mock.calls[0]?.[0])
    expect(screen.getByRole('status').textContent).toContain('Loading preview...')
    expect(screen.queryByTestId('prism-omni-error')).toBeNull()

    const signal = fetch.mock.calls[1]?.[1]?.signal
    expect(signal?.aborted).toBe(false)
    fireEvent.click(screen.getByTestId('prism-omni-close'))
    expect(signal?.aborted).toBe(true)
    await act(async () => {
      retry.resolve(response({ ok: true, kind: 'text', resolvedPath: '/workspace/note.txt', size: 3, textSlice: 'abc' }))
    })
    expect(screen.queryByTestId('prism-omni-side-pane')).toBeNull()
    expect(screen.queryByTestId('prism-omni-text-pre')).toBeNull()
  })

  it('dismisses only the error card while keeping the preview pane and its close control available', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response({ ok: false, error: 'Denied file' }))
    render(<OmniSidePane enabled localeCode="en" />)
    open('/workspace/denied.txt')

    const alert = await screen.findByRole('alert')
    const closeCard = within(alert).getByRole('button', { name: 'Close' })
    closeCard.focus()
    expect(document.activeElement).toBe(closeCard)
    fireEvent.click(closeCard)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByTestId('prism-omni-side-pane')).toBeTruthy()
    expect(screen.getByTestId('prism-omni-close')).toBeTruthy()
  })
})
