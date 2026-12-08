// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NativeStorageSettings } from '../src/theme/client/ui/NativeStorageSettings.tsx'
import { PRISM_LOCALE_CODES, type PrismLocaleCode } from '../src/theme/shared/i18n.ts'
import { NATIVE_STORAGE_SCOPE, summarizeNativeStorage, type NativeStorageResult, type NativeStorageSession } from '../src/theme/shared/native-storage.ts'

const token = 'a'.repeat(64)

function payload(sessions: readonly NativeStorageSession[] = [{ id: 'known', bytes: 1024 }, { id: 'pending', bytes: null }]): NativeStorageResult {
  return { ok: true, cached: false, snapshot: {
    scope: NATIVE_STORAGE_SCOPE, sampledAt: 1_700_000_000_000, expiresAt: 1_700_000_030_000,
    sessions, ...summarizeNativeStorage(sessions), listedCount: sessions.length, scannedCount: sessions.length,
    duplicateCount: 0, invalidCount: 0, statCount: 0, truncated: false,
  } }
}

function response(value: unknown, status = 200) { return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } }) }

function setup(value: unknown = payload()) {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response(value))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const props = { storageGuard: 'on' as const, visible: true, locale: 'en' as const }

beforeEach(() => {
  const meta = document.createElement('meta')
  meta.name = 'dsh-prism-api-token'; meta.content = token
  document.head.append(meta)
})
afterEach(() => {
  cleanup()
  document.head.querySelectorAll('meta[name="dsh-prism-api-token"]').forEach(element => element.remove())
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers()
})

describe('visible, opted-in native storage settings', () => {
  it('does not probe when disabled/hidden and uses the existing authenticated GET transport when mounted', async () => {
    const fetchMock = setup()
    const view = render(<NativeStorageSettings {...props} storageGuard="off" />)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(view.container.textContent).toBe('')
    view.rerender(<NativeStorageSettings {...props} visible={false} />)
    expect(fetchMock).not.toHaveBeenCalled()
    view.rerender(<NativeStorageSettings {...props} />)
    await screen.findAllByText('1 KiB')
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/prism-api/storage', expect.objectContaining({
      method: 'GET', headers: { 'X-Prism-Token': token }, credentials: 'same-origin', signal: expect.any(AbortSignal),
    }))
    expect(fetchMock.mock.calls[0]![1]?.body).toBeUndefined()
    expect(view.container.querySelector('[data-prism-storage-known]')?.textContent).toBe('1')
    expect(view.container.querySelector('[data-prism-storage-unknown]')?.textContent).toBe('1')
    expect(screen.getByText(/known sum is a lower bound/)).toBeTruthy()
    view.rerender(<NativeStorageSettings {...props} locale="zh-CN" />)
    expect(screen.getByText('会话日志大小')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('only refreshes manually, disables repeated clicks during a request, and never polls', async () => {
    const fetchMock = setup()
    const view = render(<NativeStorageSettings {...props} />)
    const button = screen.getByRole('button', { name: 'Refresh sizes' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    await waitFor(() => expect(button.disabled).toBe(false))
    fetchMock.mockResolvedValueOnce(response(payload([{ id: 'grown', bytes: 2048 }])))
    fireEvent.click(button)
    fireEvent.click(button)
    await screen.findAllByText('2 KiB')
    await waitFor(() => expect(button.disabled).toBe(false))
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1]).toEqual(['/prism-api/storage?refresh=1', expect.objectContaining({ method: 'GET', signal: expect.any(AbortSignal) })])
    expect(view.container.querySelector('[data-prism-storage-bytes]')?.textContent).toBe('2 KiB')
    vi.useFakeTimers()
    await act(async () => { vi.advanceTimersByTime(300_000) })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps the last successful values and timestamp visible during slow refresh, then updates them together', async () => {
    const fetchMock = setup()
    const view = render(<NativeStorageSettings {...props} />)
    await screen.findAllByText('1 KiB')
    const timestamp = view.container.querySelector('time')!.dateTime
    let finish!: (value: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const button = screen.getByRole('button', { name: 'Refresh sizes' }) as HTMLButtonElement
    fireEvent.click(button)
    expect(button.disabled).toBe(true)
    expect(view.container.querySelector('[data-prism-storage-bytes]')?.textContent).toBe('1 KiB')
    expect(view.container.querySelector('time')!.dateTime).toBe(timestamp)
    expect(screen.getByText('Showing the last successful sample until a refresh succeeds.')).toBeTruthy()
    const next = payload([{ id: 'grown', bytes: 4096 }])
    if (!next.ok) throw new Error('fixture')
    await act(async () => { finish(response({ ...next, snapshot: { ...next.snapshot, sampledAt: next.snapshot.sampledAt + 2000 } })) })
    expect(view.container.querySelector('[data-prism-storage-bytes]')?.textContent).toBe('4 KiB')
    expect(view.container.querySelector('time')!.dateTime).not.toBe(timestamp)
    expect(view.container.querySelector('[data-prism-storage-retained]')).toBeNull()
    expect(button.disabled).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each(['http', 'payload', 'unavailable'] as const)('keeps explicitly marked last-good values after a refresh %s failure and recovers on retry', async kind => {
    const fetchMock = setup()
    const view = render(<NativeStorageSettings {...props} />)
    await screen.findAllByText('1 KiB')
    const timestamp = view.container.querySelector('time')!.dateTime
    if (kind === 'http') fetchMock.mockResolvedValueOnce(response({ error: 'private-path' }, 503))
    else if (kind === 'payload') fetchMock.mockResolvedValueOnce(response({ ok: true, snapshot: { private: 'private-path' } }))
    else fetchMock.mockResolvedValueOnce(response({ ok: false, reason: 'unavailable' }))
    fireEvent.click(screen.getByRole('button'))
    await screen.findByRole('alert')
    expect(view.container.querySelector('[data-prism-storage-bytes]')?.textContent).toBe('1 KiB')
    expect(view.container.querySelector('time')!.dateTime).toBe(timestamp)
    expect(view.container.querySelector('[data-prism-storage-retained]')).not.toBeNull()
    expect(view.container.textContent).not.toContain('private-path')
    await waitFor(() => expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(false))
    fetchMock.mockResolvedValueOnce(response(payload([{ id: 'new', bytes: 42 }])))
    fireEvent.click(screen.getByRole('button'))
    await screen.findAllByText('42 B')
    expect(view.container.querySelector('[data-prism-storage-retained]')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(3)
    view.rerender(<NativeStorageSettings {...props} visible={false} />)
    expect(view.container.textContent).toBe('')
  })

  it.each(['disable', 'hide', 'unmount'] as const)('cancels the request on %s and ignores a late response', async kind => {
    let finish!: (response: Response) => void
    const fetchMock = setup()
    fetchMock.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve }))
    const view = render(<NativeStorageSettings {...props} />)
    const signal = fetchMock.mock.calls[0]![1]!.signal!
    expect(signal.aborted).toBe(false)
    if (kind === 'disable') view.rerender(<NativeStorageSettings {...props} storageGuard="off" />)
    else if (kind === 'hide') view.rerender(<NativeStorageSettings {...props} visible={false} />)
    else view.unmount()
    expect(signal.aborted).toBe(true)
    await act(async () => { finish(response(payload([{ id: 'late', bytes: 999999 }]))) })
    expect(screen.queryByText('Session log sizes')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('keeps a response from a prior mount out of a newly visible panel', async () => {
    let finish!: (response: Response) => void
    const fetchMock = setup(payload([{ id: 'new', bytes: 42 }]))
    fetchMock.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve }))
    const view = render(<NativeStorageSettings {...props} />)
    view.rerender(<NativeStorageSettings {...props} visible={false} />)
    view.rerender(<NativeStorageSettings {...props} />)
    await screen.findAllByText('42 B')
    await act(async () => { finish(response(payload([{ id: 'stale', bytes: 1024 ** 3 }]))) })
    expect(view.container.querySelector('[data-prism-storage-bytes]')?.textContent).toBe('42 B')
    expect(view.container.querySelector('[data-prism-storage-warning]')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not read in a hidden document and cancels when the document becomes hidden', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    const fetchMock = setup()
    fetchMock.mockImplementation(() => new Promise(() => {}))
    const view = render(<NativeStorageSettings {...props} />)
    expect(fetchMock).not.toHaveBeenCalled()
    visibility.mockReturnValue('visible')
    fireEvent(document, new Event('visibilitychange'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const signal = fetchMock.mock.calls[0]![1]!.signal!
    visibility.mockReturnValue('hidden')
    fireEvent(document, new Event('visibilitychange'))
    expect(signal.aborted).toBe(true)
    expect(view.container.textContent).toBe('')
  })

  it('shows unknown for all-unknown sizes, while a genuinely empty list has a zero total', async () => {
    const fetchMock = setup(payload([{ id: 'pending', bytes: null }]))
    const view = render(<NativeStorageSettings {...props} />)
    await screen.findAllByText('Unknown')
    expect(view.container.querySelector('[data-prism-storage-bytes]')?.textContent).toBe('Unknown')
    expect(view.container.querySelector('[data-prism-storage-max]')?.textContent).toBe('Unknown')
    expect(view.container.querySelector('[data-prism-storage-unknown]')?.textContent).toBe('1')
    expect(screen.queryByText('0 B')).toBeNull()
    fetchMock.mockResolvedValueOnce(response(payload([])))
    await waitFor(() => expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button'))
    await screen.findByText('0 B')
    expect(screen.getByText('No session files were listed.')).toBeTruthy()
  })

  it('shows partial/cached metadata, advisory warnings and exact scope without exposing session IDs', async () => {
    const result = payload([{ id: 'sensitive-session-id', bytes: 1024 ** 3 }, { id: 'pending', bytes: null }])
    if (!result.ok) throw new Error('fixture')
    const value = { ...result, cached: true, snapshot: { ...result.snapshot, listedCount: 30, truncated: true } }
    setup(value)
    const view = render(<NativeStorageSettings {...props} />)
    await screen.findByText('Log sizes have reached an advisory threshold.')
    expect(view.container.querySelector('[data-prism-storage-limited]')?.textContent).toContain('(2/30)')
    expect(screen.getByText(/From on-demand cache/)).toBeTruthy()
    expect(screen.getByText(/Excludes attachments, older generations and whole-profile disk usage/)).toBeTruthy()
    expect(screen.getByText(/archiving does not imply freed disk space/)).toBeTruthy()
    expect(view.container.textContent).not.toContain('sensitive-session-id')
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })

  it('shows an overflow as unknown total with a warning instead of rounded or wrapped bytes', async () => {
    setup(payload([{ id: 'huge', bytes: Number.MAX_SAFE_INTEGER }, { id: 'one', bytes: 1 }]))
    const view = render(<NativeStorageSettings {...props} />)
    await screen.findByText(/sum exceeds the safe integer range/)
    expect(view.container.querySelector('[data-prism-storage-bytes]')?.textContent).toBe('Unknown')
    expect(view.container.querySelector('[data-prism-storage-warning]')).toBeTruthy()
  })

  it.each(['http', 'payload', 'unavailable'] as const)('shows a generic %s error, preserves privacy and allows a manual retry', async kind => {
    const fetchMock = setup()
    if (kind === 'http') fetchMock.mockResolvedValueOnce(response({ error: 'D:\\private\\cwd-secret.jsonl' }, 500))
    else if (kind === 'payload') fetchMock.mockResolvedValueOnce(response({ ok: true, snapshot: { location: 'private-path', knownBytes: -1 } }))
    else fetchMock.mockResolvedValueOnce(response({ ok: false, reason: 'unavailable' }))
    const view = render(<NativeStorageSettings {...props} />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(kind === 'unavailable' ? 'Native log sizes are currently unavailable.' : 'Read failed. Retry manually.')
    expect(view.container.textContent).not.toMatch(/private|cwd-secret|jsonl/)
    expect(view.container.querySelector('[data-prism-storage-bytes]')).toBeNull()
    await waitFor(() => expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button'))
    await screen.findAllByText('1 KiB')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each(PRISM_LOCALE_CODES)('renders the local %s copy without triggering extra reads', async (locale: PrismLocaleCode) => {
    const fetchMock = setup(payload([]))
    const view = render(<NativeStorageSettings {...props} locale={locale} />)
    await screen.findByText('0 B')
    expect(view.container.querySelector('legend')?.textContent?.length).toBeGreaterThan(0)
    expect(screen.getByRole('button').textContent?.length).toBeGreaterThan(0)
    expect(view.container.textContent).not.toMatch(/undefined/)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
