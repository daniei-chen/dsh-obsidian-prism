// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NativeGuide, type NativeGuideProps } from '../src/native-guide.tsx'

const entry = { providerId: '@deepseek-ai/dsh-client-ui-sidebar-terminal', kind: 'terminal', id: 'new', title: () => 'Terminal' }
const pwsh = { name: 'PowerShell', path: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe' }
const bash = { name: 'Bash', path: '/bin/bash' }
const choices = { shells: [pwsh, bash], selectedShell: bash.path }
const trigger = () => screen.getByRole('button', { name: '选择 Shell' })

function guide() {
  const occurrence = new AbortController()
  const actions = { openTab: vi.fn(), close: vi.fn() }
  const tab = { id: 'guide-1', visible: true, signal: occurrence.signal, actions }
  const launchShells = vi.fn(async (_session: string, _signal: AbortSignal) => choices)
  const selectShell = vi.fn()
  const getWebTerminals = vi.fn(() => ({ launchShells, selectShell }))
  const props: NativeGuideProps = {
    sessionId: 'session-1', getWebTerminals,
    useTabInfo: () => ({ tab }), useGuideEntries: select => select([entry]), useLanguage: select => select('en'),
    t: (key, params) => ({ shell: '选择 Shell', shellLoading: '正在读取 Shell…', shellEmpty: '没有可用的 Shell',
      failed: `终端错误：${params?.message}`, retry: '重试' })[key],
  }
  return { props, tab, occurrence, launchShells, selectShell, getWebTerminals, ...actions }
}

afterEach(cleanup)
describe('native terminal guide shell picker', () => {
  it('keeps the main button and title search on the default terminal path without discovery', () => {
    const state = guide()
    render(<NativeGuide {...state.props} />)
    const launch = screen.getByRole('button', { name: 'Terminal' })
    expect(launch.nextElementSibling).toBe(trigger())
    fireEvent.click(launch)
    const search = screen.getByRole('textbox')
    fireEvent.change(search, { target: { value: 'Term' } })
    fireEvent.submit(search.closest('form')!)
    expect(state.openTab.mock.calls).toEqual([['terminal', { replaceTab: true }], ['terminal', { replaceTab: true }]])
    expect(state.close).toHaveBeenCalledTimes(2)
    expect(state.launchShells).not.toHaveBeenCalled()
    expect(state.selectShell).not.toHaveBeenCalled()
  })

  it('leaves other providers, entries, and hosts without both methods on the original launcher', () => {
    const state = guide()
    const ui = render(<NativeGuide {...state.props} useGuideEntries={select => select([
      { ...entry, providerId: '@other/terminal' }, { ...entry, id: 'other' },
    ])} />)
    expect(screen.queryByRole('button', { name: '选择 Shell' })).toBeNull()
    expect(state.getWebTerminals).not.toHaveBeenCalled()
    for (const service of [undefined, { launchShells: state.launchShells }, { selectShell: state.selectShell }]) {
      ui.rerender(<NativeGuide {...state.props} getWebTerminals={() => service} />)
      expect(screen.queryByRole('button', { name: '选择 Shell' })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Terminal' }))
      expect(state.openTab).toHaveBeenLastCalledWith('terminal', { replaceTab: true })
    }
    expect(state.launchShells).not.toHaveBeenCalled()
  })

  it('marks the native preference and remembers the exact discovered path before replacing only this occurrence', async () => {
    const state = guide(), other = guide()
    render(<><NativeGuide {...other.props} /><NativeGuide {...state.props} sessionId="session-2" /></>)
    const picker = screen.getAllByRole('button', { name: '选择 Shell' })[1]!
    fireEvent.click(picker)
    expect(state.launchShells).toHaveBeenCalledExactlyOnceWith('session-2', expect.any(AbortSignal))
    expect(screen.getByRole('status').textContent).toBe('正在读取 Shell…')
    const remembered = await screen.findByRole('menuitemradio', { checked: true })
    expect(remembered.textContent).toBe('Bash')
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'PowerShell', checked: false }))
    expect(state.selectShell).toHaveBeenCalledExactlyOnceWith(pwsh.path)
    expect(state.openTab).toHaveBeenCalledExactlyOnceWith('terminal', { replaceTab: true, params: { shellPath: pwsh.path } })
    expect(state.selectShell.mock.invocationCallOrder[0]!).toBeLessThan(state.openTab.mock.invocationCallOrder[0]!)
    expect(other.openTab).not.toHaveBeenCalled()
    expect(other.launchShells).not.toHaveBeenCalled()
    expect(state.close).not.toHaveBeenCalled()
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('walks choices with the keyboard and returns focus on Escape without changing the preference', async () => {
    const state = guide()
    render(<NativeGuide {...state.props} />)
    const key = (key: string) => fireEvent.keyDown(document.activeElement!, { key })
    trigger().focus()
    key('ArrowDown')
    const first = await screen.findByRole('menuitemradio', { name: 'PowerShell' })
    const last = screen.getByRole('menuitemradio', { name: 'Bash' })
    expect(document.activeElement).toBe(first)
    key('ArrowUp')
    expect(document.activeElement).toBe(last)
    key('ArrowDown')
    expect(document.activeElement).toBe(first)
    key('End')
    expect(document.activeElement).toBe(last)
    key('Home')
    expect(document.activeElement).toBe(first)
    key('Escape')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger())
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    expect(state.selectShell).not.toHaveBeenCalled()
    expect(state.openTab).not.toHaveBeenCalled()
  })

  it('localizes discovery errors, retry and empty results using the provider seat', async () => {
    const state = guide()
    state.launchShells.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ shells: [], selectedShell: '' })
    render(<NativeGuide {...state.props} />)
    fireEvent.click(trigger())
    expect((await screen.findByRole('alert')).textContent).toBe('终端错误：offline')
    const retry = screen.getByRole('menuitem', { name: '重试' })
    expect(document.activeElement).toBe(retry)
    fireEvent.click(retry)
    expect(state.launchShells.mock.calls[0]![1].aborted).toBe(true)
    expect(await screen.findByText('没有可用的 Shell')).toBeTruthy()
    expect(screen.queryByRole('menuitemradio')).toBeNull()
    expect(state.selectShell).not.toHaveBeenCalled()
    expect(state.openTab).not.toHaveBeenCalled()
  })

  it.each(['Escape', 'outside', 'session', 'hidden', 'occurrence', 'abort', 'unmount'])('cancels pending discovery on %s and ignores late replies', async reason => {
    const state = guide()
    const stale = Promise.withResolvers<typeof choices>()
    state.launchShells.mockReturnValueOnce(stale.promise)
    const ui = render(<NativeGuide {...state.props} />)
    fireEvent.click(trigger())
    const signal = state.launchShells.mock.calls[0]![1]
    expect(signal.aborted).toBe(false)
    if (reason === 'Escape') fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    if (reason === 'outside') fireEvent.pointerDown(screen.getByRole('textbox'))
    if (reason === 'session') ui.rerender(<NativeGuide {...state.props} sessionId="session-2" />)
    if (reason === 'hidden') ui.rerender(<NativeGuide {...state.props} useTabInfo={() => ({ tab: { ...state.tab, visible: false } })} />)
    if (reason === 'occurrence') ui.rerender(<NativeGuide {...state.props} useTabInfo={() => ({ tab: { ...state.tab, id: 'guide-2' } })} />)
    if (reason === 'abort') act(() => state.occurrence.abort())
    if (reason === 'unmount') ui.unmount()
    expect(signal.aborted).toBe(true)
    expect(screen.queryByRole('menu')).toBeNull()
    if (reason === 'outside') {
      fireEvent.click(trigger())
      await screen.findByRole('menuitemradio', { name: 'Bash' })
    }
    await act(async () => { stale.resolve({ shells: [{ name: 'Stale', path: 'old' }], selectedShell: 'old' }) })
    expect(screen.queryByText('Stale')).toBeNull()
    expect(state.selectShell).not.toHaveBeenCalled()
    expect(state.openTab).not.toHaveBeenCalled()
  })
})
