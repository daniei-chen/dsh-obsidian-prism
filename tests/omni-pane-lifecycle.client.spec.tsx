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
