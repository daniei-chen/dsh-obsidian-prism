// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OmniSidePane } from '../src/theme/client/ui/OmniSidePane.tsx'

function deferred() {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>((yes) => { resolve = yes })
  return { promise, resolve }
}
function open(target: string) {
  act(() => { window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', { detail: { target } })) })
}
function response(body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status: 200 })
}

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('Omni pane request ownership', () => {
  it.each(['close', 'disable', 'unmount'] as const)('aborts pending metadata on %s and cannot start a late sandbox', async (action) => {
    const pending = deferred()
    const fetch = vi.spyOn(globalThis, 'fetch').mockReturnValue(pending.promise)
    const ui = render(<OmniSidePane enabled localeCode="en" />)
    open('/workspace/old.html')
    const signal = fetch.mock.calls[0]![1]!.signal!
    expect(signal.aborted).toBe(false)
    if (action === 'close') fireEvent.click(screen.getByTestId('prism-omni-close'))
    else if (action === 'disable') ui.rerender(<OmniSidePane enabled={false} localeCode="en" />)
    else ui.unmount()
    expect(signal.aborted).toBe(true)
    await act(async () => { pending.resolve(response({ ok: true, kind: 'html', path: '/workspace/old.html' })) })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('prism-omni-side-pane')).toBeNull()
    expect(screen.queryByTestId('prism-omni-error')).toBeNull()
  })

  it('aborts a pending sandbox on target change, resets the loading state and rejects its late URL', async () => {
    const sandbox = deferred()
    const fetch = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(response({ ok: true, kind: 'html', path: '/workspace/old.html' }))
      .mockReturnValueOnce(sandbox.promise)
    render(<OmniSidePane enabled localeCode="en" />)
    open('/workspace/old.html')
    await waitFor(() => { expect(fetch).toHaveBeenCalledTimes(2) })
    const signal = fetch.mock.calls[1]![1]!.signal!
    expect(signal.aborted).toBe(false)
    expect(screen.getByText('Loading preview...')).toBeTruthy()
    open('https://example.test/new')
    expect(signal.aborted).toBe(true)
    expect(screen.queryByText('Loading preview...')).toBeNull()
    await act(async () => { sandbox.resolve(response({ sandboxUrl: '/old-sandbox.html' })) })
    expect(screen.queryByTestId('prism-omni-sandbox-iframe')).toBeNull()
    expect(screen.getByTestId('prism-omni-side-pane').getAttribute('aria-label')).toBe('https://example.test/new')
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

describe('Omni pane focus and live status lifecycle', () => {
  it('focuses close on open, restores the opener on close and Escape, and announces loading and errors', async () => {
    const trigger = document.createElement('button')
    trigger.textContent = 'Open preview'
    document.body.appendChild(trigger)
    trigger.focus()

    const pending = deferred()
    const fetch = vi.spyOn(globalThis, 'fetch')
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(response({ ok: true, kind: 'text', resolvedPath: '/workspace/note.txt', size: 3, textSlice: 'abc' }))
      .mockResolvedValueOnce(response({ ok: false, error: 'Denied file' }))
    render(<OmniSidePane enabled localeCode="en" />)

    open('/workspace/note.txt')
    const pane = screen.getByTestId('prism-omni-side-pane')
    const close = screen.getByTestId('prism-omni-close')
    expect(pane.getAttribute('aria-busy')).toBe('true')
    expect(screen.getByRole('status').textContent).toContain('Loading preview...')
    expect(document.activeElement).toBe(close)

    await act(async () => {
      pending.resolve(response({ ok: true, kind: 'text', resolvedPath: '/workspace/note.txt', size: 3, textSlice: 'abc' }))
    })
    await waitFor(() => { expect(screen.queryByRole('status')).toBeNull() })
    expect(pane.getAttribute('aria-busy')).toBe('false')

    fireEvent.click(close)
    expect(screen.queryByTestId('prism-omni-side-pane')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    open('/workspace/note.txt')
    expect(document.activeElement).toBe(screen.getByTestId('prism-omni-close'))
    fireEvent.keyDown(screen.getByTestId('prism-omni-close'), { key: 'Escape' })
    expect(screen.queryByTestId('prism-omni-side-pane')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    open('/workspace/denied.txt')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Denied file')
    expect(screen.getByTestId('prism-omni-side-pane').getAttribute('aria-busy')).toBe('false')
    expect(document.activeElement).toBe(screen.getByTestId('prism-omni-close'))
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(screen.queryByTestId('prism-omni-side-pane')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    expect(fetch).toHaveBeenCalledTimes(3)
  })
})

describe('Omni PDF verification boundary', () => {
  it('renders the native PDF stream only for verified resources and sandboxes forged PDF HTML', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : (input instanceof Request ? input.url : input.href)
      if (url.startsWith('/prism-api/omni/sandbox-init')) {
        return response({ ok: true, sandboxUrl: '/prism-api/omni/sandbox/tok/mount/page.html' })
      }
      if (url.startsWith('/prism-api/omni/meta')) {
        const path = new URL(url, 'http://127.0.0.1').searchParams.get('path') ?? ''
        if (path.endsWith('/doc.pdf')) {
          return response({ ok: true, kind: 'pdf', resolvedPath: path, mime: 'application/pdf', size: 12 })
        }
        if (path.endsWith('/no-mime.pdf')) {
          return response({ ok: true, previewKind: 'pdf', path, size: 12 })
        }
        if (path.endsWith('/renamed.bin')) {
          return response({ ok: true, kind: 'pdf', resolvedPath: path, mime: 'application/pdf', size: 12 })
        }
        if (path.endsWith('/page.html')) {
          return response({
            ok: true, kind: 'pdf', resolvedPath: path, mime: 'text/html', size: 20, textSlice: '<h1>Forged</h1>',
          })
        }
        if (path.endsWith('/icon.svg')) {
          return response({ ok: true, kind: 'pdf', resolvedPath: path, mime: 'application/pdf', size: 12 })
        }
        if (path.endsWith('/conflict.pdf')) {
          return response({
            ok: true, kind: 'pdf', resolvedPath: path, mime: 'text/html', size: 20, textSlice: '<h1>Mismatch</h1>',
          })
        }
      }
      return response({ ok: false, error: 'unexpected request' })
    })
    render(<OmniSidePane enabled localeCode="en" />)

    open('/workspace/doc.pdf')
    const pdf = await screen.findByTestId('prism-omni-pdf-iframe')
    expect(pdf.getAttribute('src')).toContain(encodeURIComponent('/workspace/doc.pdf'))
    expect(screen.getByTestId('prism-omni-kind').textContent).toBe('pdf')
    expect(screen.queryByTestId('prism-omni-sandbox-iframe')).toBeNull()

    open('/workspace/no-mime.pdf')
    await waitFor(() => {
      expect(screen.getByTestId('prism-omni-pdf-iframe').getAttribute('src'))
        .toContain(encodeURIComponent('/workspace/no-mime.pdf'))
    })

    open('/workspace/renamed.bin')
    await waitFor(() => {
      expect(screen.getByTestId('prism-omni-pdf-iframe').getAttribute('src'))
        .toContain(encodeURIComponent('/workspace/renamed.bin'))
    })

    open('/workspace/page.html')
    const sandbox = await screen.findByTestId('prism-omni-sandbox-iframe')
    expect(sandbox.getAttribute('sandbox')).toBe('allow-scripts allow-forms allow-modals')
    expect(sandbox.getAttribute('sandbox')).not.toContain('allow-same-origin')
    expect(screen.getByTestId('prism-omni-kind').textContent).toBe('html')
    expect(screen.queryByTestId('prism-omni-pdf-iframe')).toBeNull()
    expect(fetch.mock.calls.some(([url]) => typeof url === 'string'
      && url.startsWith('/prism-api/omni/sandbox-init?path=')
      && decodeURIComponent(url).includes('/workspace/page.html'))).toBe(true)

    open('/workspace/icon.svg')
    await waitFor(() => { expect(screen.getByTestId('prism-omni-kind').textContent).toBe('image') })
    expect(screen.queryByTestId('prism-omni-pdf-iframe')).toBeNull()
    expect(screen.queryByTestId('prism-omni-sandbox-iframe')).toBeNull()

    open('/workspace/conflict.pdf')
    await waitFor(() => { expect(screen.getByTestId('prism-omni-kind').textContent).toBe('text') })
    expect(screen.getByTestId('prism-omni-text-pre').textContent).toContain('<h1>Mismatch</h1>')
    expect(screen.queryByTestId('prism-omni-pdf-iframe')).toBeNull()
  })
})
