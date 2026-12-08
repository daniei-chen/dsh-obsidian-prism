// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSyncExternalStore } from 'react'
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { NativeGuide, guideWebsite, type NativeGuideProps } from '../src/native-guide.tsx'
import type { NativeSidebarPreferences } from '../src/theme/shared/native-sidebar.ts'

function managedGuide(hiddenDockTabs = '', writable = true) {
  const entries = [
    { id: 'new', kind: 'terminal', providerId: '@native/terminal', title: () => 'Terminal' },
    { id: 'new', kind: 'browser', providerId: '@native/browser', title: () => 'Browser' },
    { id: 'new', kind: 'files', providerId: '@native/files', title: () => 'Files' },
  ]
  let preferences: NativeSidebarPreferences = { sidePanelVerticalTabs: 'on', hiddenDockTabs, writable }
  const listeners = new Set<() => void>()
  const publish = (next: string) => {
    preferences = { ...preferences, hiddenDockTabs: next }
    for (const listener of listeners) listener()
  }
  const openTab = vi.fn(), close = vi.fn(), hide = vi.fn()
  const setHiddenDockTabs = vi.fn(async (value: string) => { publish(value) })
  const props: NativeGuideProps = {
    useTabInfo: () => ({ tab: { actions: { openTab, close, hide } } }),
    useGuideEntries: select => select(entries),
    useLanguage: select => select('en'),
    useSidebarPreferences: select => select(useSyncExternalStore(
      listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
      () => preferences,
    )),
    setHiddenDockTabs,
  }
  return { props, publish, openTab, close, hide, setHiddenDockTabs, getStored: () => preferences.hiddenDockTabs }
}

afterEach(cleanup)
describe('native browser start page', () => {
  it('opens actual native tools and a submitted URL in the current guide position', () => {
    const openTab = vi.fn()
    const entries = ['侧边聊天', '终端', '浏览器', '文件'].map((title, index) => ({ id: `${index}`, kind: ['chat', 'terminal', 'browser', 'files'][index]!, providerId: `${index}`, title: () => title }))
    const ui = render(<NativeGuide useTabInfo={() => ({ tab: { actions: { openTab, close: vi.fn() } } })} useGuideEntries={select => select(entries)} useLanguage={select => select('zh-CN')} />)
    fireEvent.click(ui.getByRole('button', { name: '终端' }))
    expect(openTab).toHaveBeenLastCalledWith('terminal', { replaceTab: true })
    const input = ui.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'http://localhost:5189/example' } })
    fireEvent.submit(input.closest('form')!)
    expect(openTab).toHaveBeenLastCalledWith('browser', { params: { url: 'http://localhost:5189/example' }, replaceTab: true })
    fireEvent.change(input, { target: { value: '' } })
    expect(ui.queryByText('最近打开')).toBeNull()
    expect(ui.queryByText('localhost:5189/example')).toBeNull()
  })

  it('validates website schemes without inventing a search destination', () => {
    expect(guideWebsite('javascript:alert(1)')).toBeUndefined()
    expect(guideWebsite('not a website')).toBeUndefined()
    expect(guideWebsite('localhost:5189')).toBe('http://localhost:5189/')
  })

  it('uses the default browser when the host does not provide a browser tab', () => {
    const openTab = vi.fn(), openExternal = vi.fn(), close = vi.fn()
    const ui = render(<NativeGuide useTabInfo={() => ({ tab: { actions: { openTab, close } } })} useGuideEntries={select => select([])} useLanguage={select => select('zh-CN')} canBrowse={() => false} openExternal={openExternal} />)
    fireEvent.change(ui.getByRole('textbox'), { target: { value: 'https://example.test/docs' } })
    fireEvent.click(ui.getByRole('button', { name: /在默认浏览器打开/ }))
    expect(openExternal).toHaveBeenCalledWith('https://example.test/docs')
    expect(openTab).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
  })

  it.each(['entry', 'search', 'website'] as const)('closes only its own guide after the native %s open settles', route => {
    const state = managedGuide()
    const view = render(<NativeGuide {...state.props} />)
    if (route === 'entry') fireEvent.click(view.getByRole('button', { name: 'Files' }))
    else {
      const input = view.getByRole('textbox')
      fireEvent.change(input, { target: { value: route === 'search' ? 'Files' : 'https://example.test' } })
      fireEvent.submit(input.closest('form')!)
    }
    expect(state.close).toHaveBeenCalledTimes(1)
    expect(state.openTab.mock.invocationCallOrder[0]!).toBeLessThan(state.close.mock.invocationCallOrder[0]!)
    expect(state.hide).not.toHaveBeenCalled()
  })

  it('persists exact entry hiding and recovery across remount, without opening or closing existing tabs', async () => {
    const state = managedGuide()
    const body = document.createElement('article')
    document.body.append(body)
    const ui = render(<NativeGuide {...state.props} />)
    const management = ui.container.querySelector('details')!
    fireEvent.click(within(management).getByText('Manage tools'))
    await act(async () => { fireEvent.click(ui.getByRole('checkbox', { name: /Show Terminal/ })) })
    expect(state.getStored()).toBe('["@native/terminal:new"]')
    expect(ui.queryByRole('button', { name: 'Terminal' })).toBeNull()
    expect(ui.getByRole('button', { name: 'Browser' })).not.toBeNull()
    expect(state.openTab).not.toHaveBeenCalled()
    expect(state.close).not.toHaveBeenCalled()
    expect(state.hide).not.toHaveBeenCalled()
    expect(document.body.contains(body)).toBe(true)
    ui.unmount()
    const restored = render(<NativeGuide {...state.props} />)
    expect(restored.queryByRole('button', { name: 'Terminal' })).toBeNull()
    fireEvent.click(restored.getByText('Manage tools'))
    await act(async () => { fireEvent.click(restored.getByRole('checkbox', { name: /Show Terminal/ })) })
    expect(state.getStored()).toBe('')
    expect(restored.getByRole('button', { name: 'Terminal' })).not.toBeNull()
    expect(document.body.contains(body)).toBe(true)
    body.remove()
  })

  it('excludes hidden entries from title-search Enter but retains an explicitly submitted full URL', () => {
    const state = managedGuide('["terminal:new","browser:new"]')
    const ui = render(<NativeGuide {...state.props} />)
    const input = ui.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'Terminal' } })
    fireEvent.submit(input.closest('form')!)
    fireEvent.change(input, { target: { value: 'Browser' } })
    fireEvent.submit(input.closest('form')!)
    expect(state.openTab).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: 'https://example.test/full/path?q=a#part' } })
    expect(ui.getByText('A URL opens directly even when the browser tool entry is hidden.')).not.toBeNull()
    fireEvent.submit(input.closest('form')!)
    expect(state.openTab).toHaveBeenCalledExactlyOnceWith('browser', { params: { url: 'https://example.test/full/path?q=a#part' }, replaceTab: true })
  })

  it('restores both native aliases while preserving absent-provider identities and permits their individual recovery', async () => {
    const state = managedGuide('["terminal:new","@native/terminal:new","@absent/provider:item"]')
    const ui = render(<NativeGuide {...state.props} />)
    fireEvent.click(ui.getByText('Manage tools'))
    await act(async () => { fireEvent.click(ui.getByRole('checkbox', { name: /Show Terminal/ })) })
    expect(state.getStored()).toBe('["@absent/provider:item"]')
    await act(async () => { fireEvent.click(ui.getByRole('button', { name: 'Restore @absent/provider:item' })) })
    expect(state.getStored()).toBe('')
    expect(state.openTab).not.toHaveBeenCalled()
  })

  it('explains incompatible upstream comma IDs and only clears them on an explicit reset', async () => {
    const state = managedGuide('builtinbrowser,terminal')
    const ui = render(<NativeGuide {...state.props} />)
    expect(ui.getByRole('status').textContent).toContain('Upstream comma IDs are incompatible')
    expect(ui.getByRole('button', { name: 'Browser' })).not.toBeNull()
    fireEvent.click(ui.getByText('Manage tools'))
    expect((ui.getByRole('checkbox', { name: /Show Terminal/ }) as HTMLInputElement).disabled).toBe(true)
    expect(state.setHiddenDockTabs).not.toHaveBeenCalled()
    await act(async () => { fireEvent.click(ui.getByRole('button', { name: 'Show all tools / clear hidden entries' })) })
    expect(state.getStored()).toBe('')
    expect(ui.queryByRole('status')).toBeNull()
  })

  it('reports rejected persistence and preserves current entries; readonly forms cannot change preferences', async () => {
    const state = managedGuide()
    state.setHiddenDockTabs.mockRejectedValueOnce(new Error('native form rejected'))
    const ui = render(<NativeGuide {...state.props} />)
    fireEvent.click(ui.getByText('Manage tools'))
    await act(async () => { fireEvent.click(ui.getByRole('checkbox', { name: /Show Terminal/ })) })
    expect(ui.getByRole('alert').textContent).toContain('Could not save')
    expect(ui.getByRole('button', { name: 'Terminal' })).not.toBeNull()
    expect(state.getStored()).toBe('')
    ui.unmount()
    const readonly = managedGuide('["terminal:new"]', false)
    const view = render(<NativeGuide {...readonly.props} />)
    fireEvent.click(view.getByText('Manage tools'))
    expect((view.getByRole('checkbox', { name: /Show Terminal/ }) as HTMLInputElement).disabled).toBe(true)
    fireEvent.click(view.getByRole('button', { name: 'Show all tools / clear hidden entries' }))
    expect(readonly.setHiddenDockTabs).not.toHaveBeenCalled()
  })
})
