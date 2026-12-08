// @vitest-environment jsdom
import { useSyncExternalStore } from 'react'
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createNativeSidebarBridge, NativeSidebar, type NativeSidebarObservable, type NativeSidebarProps,
} from '../src/native-sidebar.tsx'
import type { NativeSidebarOpenTab, NativeSidebarPreferences, NativeSidebarTabRecord } from '../src/theme/shared/native-sidebar.ts'

function observable<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => value,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    set(next: T) { value = next; for (const listener of [...listeners]) listener() },
    listeners,
  }
}

function useSource<T>(source: NativeSidebarObservable<T>): T {
  return useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot)
}

function setup() {
  const mounted = observable<string | undefined>('s1')
  const records: Record<string, readonly NativeSidebarTabRecord[]> = {
    s1: [
      { id: 'native-1', kind: 'terminal', contentId: 'shell:one', title: 'Terminal one' },
      { id: 'native-2', kind: 'terminal', contentId: 'shell:one', title: 'Terminal two' },
      { id: 'native-3', kind: 'files', contentId: 'files', title: 'Files' },
    ],
    s2: [{ id: 'native-1', kind: 'browser', contentId: 'https://elsewhere.test', title: 'Other session website' }],
  }
  const openTabs = observable<readonly NativeSidebarOpenTab[]>(Object.entries(records).flatMap(([sessionId, tabs]) => tabs.map(tab => ({
    sessionId, tabId: tab.id, kind: tab.kind, contentId: tab.contentId,
  }))))
  let active = 'native-2', expanded = true
  const runtime = {
    mounted, openTabs,
    tabsIn: vi.fn((sessionId: string) => records[sessionId] ?? []),
    active: () => ({ id: active }), isExpanded: () => expanded,
    focus: vi.fn((id: string) => { active = id }),
    toggleExpanded: vi.fn(() => { expanded = !expanded }),
    close: vi.fn(), hide: vi.fn(), openTab: vi.fn(),
  }
  const bridge = createNativeSidebarBridge(runtime)
  const preferences = observable<NativeSidebarPreferences>({ sidePanelVerticalTabs: 'on', hiddenDockTabs: '' })
  const props: NativeSidebarProps = {
    useNativeSidebar: select => select(useSource(bridge.source)),
    useSidebarPreferences: select => select(useSource(preferences)),
    useLanguage: select => select('en'),
    actions: bridge.actions,
  }
  return { bridge, runtime, records, preferences, props, setNativeActive: (id: string) => { active = id } }
}

afterEach(() => { cleanup(); document.body.replaceChildren(); vi.restoreAllMocks() })

describe('native open-tab metadata bridge', () => {
  it('returns the cached snapshot without rescanning native tabs on every React snapshot read', () => {
    const state = setup()
    const off = state.bridge.source.subscribe(vi.fn())
    const current = state.bridge.source.getSnapshot()
    state.runtime.tabsIn.mockClear()
    for (let index = 0; index < 20; index++) expect(state.bridge.source.getSnapshot()).toBe(current)
    expect(state.runtime.tabsIn).not.toHaveBeenCalled()
    state.bridge.actions.refresh()
    expect(state.runtime.tabsIn).toHaveBeenCalledTimes(1)
    expect(state.bridge.source.getSnapshot()).toBe(current)
    off(); state.bridge.dispose()
  })

  it('subscribes only while read, shares subscriptions, and fences stale session/tab commands', () => {
    const state = setup()
    const listener = vi.fn()
    const off = state.bridge.source.subscribe(listener)
    const off2 = state.bridge.source.subscribe(vi.fn())
    expect(state.runtime.openTabs.listeners.size).toBe(1)
    expect(state.runtime.mounted.listeners.size).toBe(1)
    const first = state.bridge.source.getSnapshot()
    expect(state.bridge.source.getSnapshot()).toBe(first)
    expect(first.tabs.map(tab => tab.id)).toEqual(['native-1', 'native-2', 'native-3'])
    state.bridge.actions.activate('s2', 'native-1')
    state.bridge.actions.activate('s1', 'missing')
    expect(state.runtime.focus).not.toHaveBeenCalled()
    state.bridge.actions.activate('s1', 'native-1')
    expect(state.runtime.focus).toHaveBeenCalledWith('native-1')
    expect(state.bridge.source.getSnapshot().activeTabId).toBe('native-1')
    state.runtime.mounted.set('s2')
    state.bridge.actions.activate('s1', 'native-1')
    state.bridge.actions.toggleExpanded('s1')
    expect(state.runtime.focus).toHaveBeenCalledTimes(1)
    expect(state.runtime.toggleExpanded).not.toHaveBeenCalled()
    expect(state.bridge.source.getSnapshot().tabs.map(tab => tab.title)).toEqual(['Other session website'])
    expect(listener).toHaveBeenCalled()
    off()
    expect(state.runtime.openTabs.listeners.size).toBe(1)
    off2()
    expect(state.runtime.openTabs.listeners.size).toBe(0)
    expect(state.runtime.mounted.listeners.size).toBe(0)
    state.bridge.dispose()
    state.bridge.actions.activate('s2', 'native-1')
    expect(state.runtime.focus).toHaveBeenCalledTimes(1)
  })

  it('resamples when a reader returns after native changes made with no subscribers', () => {
    const state = setup()
    const off = state.bridge.source.subscribe(vi.fn())
    expect(state.bridge.source.getSnapshot().sessionId).toBe('s1')
    off()
    state.runtime.mounted.set('s2')
    state.setNativeActive('native-1')
    const listener = vi.fn()
    const returned = state.bridge.source.subscribe(listener)
    expect(state.bridge.source.getSnapshot()).toMatchObject({ sessionId: 's2', activeTabId: 'native-1' })
    expect(state.bridge.source.getSnapshot().tabs.map(tab => tab.title)).toEqual(['Other session website'])
    expect(listener).toHaveBeenCalledTimes(1)
    returned(); state.bridge.dispose()
  })

  it('samples native focus/title-only changes on refresh without polling or inventing an inventory notification', () => {
    const state = setup()
    state.bridge.source.getSnapshot()
    const listener = vi.fn()
    const off = state.bridge.source.subscribe(listener)
    listener.mockClear()
    state.setNativeActive('native-3')
    state.records.s1 = state.records.s1!.map(tab => tab.id === 'native-3' ? { ...tab, title: 'Updated native title' } : tab)
    expect(listener).not.toHaveBeenCalled()
    state.bridge.actions.refresh()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(state.bridge.source.getSnapshot()).toMatchObject({ activeTabId: 'native-3', tabs: expect.arrayContaining([expect.objectContaining({ title: 'Updated native title' })]) })
    off()
    state.bridge.dispose()
  })

  it('reveals a collapsed sidebar before activating its native tab without hide/close calls', () => {
    const state = setup()
    state.bridge.actions.toggleExpanded('s1')
    expect(state.bridge.source.getSnapshot().expanded).toBe(false)
    state.runtime.toggleExpanded.mockClear()
    state.bridge.actions.activate('s1', 'native-1')
    expect(state.runtime.toggleExpanded).toHaveBeenCalledTimes(1)
    expect(state.runtime.focus).toHaveBeenCalledWith('native-1')
    expect(state.runtime.toggleExpanded.mock.invocationCallOrder[0]!).toBeLessThan(state.runtime.focus.mock.invocationCallOrder[0]!)
    expect(state.bridge.source.getSnapshot().expanded).toBe(true)
    expect(state.runtime.hide).not.toHaveBeenCalled()
    expect(state.runtime.close).not.toHaveBeenCalled()
    state.bridge.dispose()
  })
})

describe('native vertical tab navigation', () => {
  it('leaves the final focus with the native resource when choosing a tab', () => {
    const state = setup()
    const terminal = document.createElement('textarea')
    document.body.append(terminal)
    state.runtime.focus.mockImplementation(() => { terminal.focus() })
    const view = render(<NativeSidebar {...state.props} />)
    fireEvent.click(view.getByRole('button', { name: 'Open sidebar tabs' }))
    fireEvent.click(view.getByRole('button', { name: 'Terminal one terminal' }))
    expect(view.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(terminal)
    state.bridge.dispose()
  })

  it('preserves a handled Escape and only returns focus for an unhandled dismissal from its own panel', () => {
    const state = setup()
    const view = render(<NativeSidebar {...state.props} />)
    const trigger = view.getByRole('button', { name: 'Open sidebar tabs' })
    fireEvent.click(trigger)
    const row = view.getByRole('button', { name: 'Terminal one terminal' })
    const handled = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    handled.preventDefault()
    fireEvent(row, handled)
    expect(view.queryByRole('dialog')).not.toBeNull()
    fireEvent.keyDown(row, { key: 'Escape', isComposing: true })
    expect(view.queryByRole('dialog')).not.toBeNull()
    fireEvent.keyDown(row, { key: 'Escape', keyCode: 229 })
    expect(view.queryByRole('dialog')).not.toBeNull()
    fireEvent.keyDown(row, { key: 'Escape' })
    expect(view.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    state.bridge.dispose()
  })

  it('leaves handled, composing and modified navigation keys to their existing owners', () => {
    const state = setup()
    const view = render(<NativeSidebar {...state.props} />)
    fireEvent.click(view.getByRole('button', { name: 'Open sidebar tabs' }))
    const row = document.activeElement!
    const handled = new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true })
    handled.preventDefault()
    fireEvent(row, handled)
    expect(document.activeElement).toBe(row)
    for (const init of [
      { key: 'ArrowDown', isComposing: true }, { key: 'ArrowDown', keyCode: 229 },
      { key: 'Home', ctrlKey: true }, { key: 'End', metaKey: true },
      { key: 'ArrowUp', altKey: true }, { key: 'ArrowDown', shiftKey: true },
    ]) {
      const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true })
      fireEvent(row, event)
      expect(document.activeElement).toBe(row)
      expect(event.defaultPrevented).toBe(false)
    }
    expect(state.runtime.focus).not.toHaveBeenCalled()
    state.bridge.dispose()
  })

  it('restores its trigger on collapse and lets native expansion take the final focus', () => {
    const state = setup()
    const terminal = document.createElement('textarea')
    document.body.append(terminal)
    const view = render(<NativeSidebar {...state.props} />)
    const trigger = view.getByRole('button', { name: 'Open sidebar tabs' })
    fireEvent.click(trigger)
    fireEvent.click(view.getByRole('button', { name: 'Collapse native sidebar' }))
    expect(view.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    state.runtime.toggleExpanded.mockImplementation(() => { terminal.focus() })
    fireEvent.click(trigger)
    fireEvent.click(view.getByRole('button', { name: 'Expand native sidebar' }))
    expect(view.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(terminal)
    state.bridge.dispose()
  })

  it('keeps keyboard navigation usable after the focused native tab closes', () => {
    const state = setup()
    const view = render(<NativeSidebar {...state.props} />)
    fireEvent.click(view.getByRole('button', { name: 'Open sidebar tabs' }))
    expect(document.activeElement).toBe(view.getByRole('button', { name: 'Terminal two terminal' }))
    act(() => state.runtime.openTabs.set(state.runtime.openTabs.getSnapshot().filter(tab => tab.tabId !== 'native-2')))
    expect(document.activeElement).toBe(view.getByRole('button', { name: 'Terminal one terminal' }))
    expect(view.getByRole('dialog').querySelectorAll('[data-prism-native-tab][tabindex="0"]')).toHaveLength(1)
    state.bridge.dispose()
  })

  it('keeps an empty navigator reachable when the last native tab closes with its row focused', () => {
    const state = setup()
    const view = render(<NativeSidebar {...state.props} />)
    const trigger = view.getByRole('button', { name: 'Open sidebar tabs' })
    fireEvent.click(trigger)
    act(() => state.runtime.openTabs.set([]))
    expect(document.activeElement).toBe(view.getByRole('dialog'))
    expect(view.getByRole('status').textContent).toBe('No open tabs in this session.')
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(view.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    state.bridge.dispose()
  })

  it('shows only current-session records, navigates with native ids, and leaves existing content lifetimes alone', () => {
    const state = setup()
    const body = document.createElement('article')
    body.dataset.nativeOwnedBody = 'terminal'
    document.body.append(body)
    const view = render(<NativeSidebar {...state.props} />)
    const trigger = view.getByRole('button', { name: 'Open sidebar tabs' })
    expect(trigger.querySelector('svg')).not.toBeNull()
    fireEvent.click(trigger)
    const dialog = view.getByRole('dialog', { name: 'Open sidebar tabs' })
    expect(view.container.contains(dialog)).toBe(false)
    expect(within(dialog).queryByText('Other session website')).toBeNull()
    const selected = within(dialog).getByRole('button', { name: 'Terminal two terminal' })
    expect(selected.getAttribute('aria-current')).toBe('page')
    expect(document.activeElement).toBe(selected)
    expect(dialog.querySelectorAll('[data-prism-native-tab][tabindex="0"]')).toHaveLength(1)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Terminal one terminal' }))
    expect(state.runtime.focus).toHaveBeenCalledWith('native-1')
    expect(view.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).not.toBe(trigger)
    expect(document.querySelector('[data-native-owned-body]')).toBe(body)
    expect(state.runtime.close).not.toHaveBeenCalled()
    expect(state.runtime.hide).not.toHaveBeenCalled()
    expect(state.runtime.openTab).not.toHaveBeenCalled()
    view.unmount()
    expect(state.runtime.openTabs.listeners.size).toBe(0)
    state.bridge.dispose()
  })

  it('supports vertical roving focus, wrapping, Home/End, Escape and native expand/collapse', () => {
    const state = setup()
    const view = render(<NativeSidebar {...state.props} />)
    const trigger = view.getByRole('button', { name: 'Open sidebar tabs' })
    fireEvent.click(trigger)
    let dialog = view.getByRole('dialog')
    const first = within(dialog).getByRole('button', { name: 'Terminal one terminal' })
    const last = within(dialog).getByRole('button', { name: 'Files files' })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(last)
    fireEvent.keyDown(last, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'End' })
    expect(document.activeElement).toBe(last)
    fireEvent.keyDown(last, { key: 'Home' })
    expect(document.activeElement).toBe(first)
    expect(state.runtime.focus).not.toHaveBeenCalled()
    fireEvent.keyDown(first, { key: 'Escape' })
    expect(view.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    fireEvent.click(trigger)
    dialog = view.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Collapse native sidebar' }))
    expect(state.runtime.toggleExpanded).toHaveBeenCalledTimes(1)
    fireEvent.click(trigger)
    fireEvent.click(view.getByRole('button', { name: 'Expand native sidebar' }))
    expect(state.runtime.toggleExpanded).toHaveBeenCalledTimes(2)
    expect(state.runtime.close).not.toHaveBeenCalled()
    expect(state.runtime.hide).not.toHaveBeenCalled()
    state.bridge.dispose()
  })

  it('follows inventory changes and cleans portal, event listeners and subscriptions when disabled or unmounted', () => {
    const state = setup()
    const removeDocument = vi.spyOn(document, 'removeEventListener')
    const removeWindow = vi.spyOn(window, 'removeEventListener')
    const view = render(<NativeSidebar {...state.props} />)
    fireEvent.click(view.getByRole('button', { name: 'Open sidebar tabs' }))
    act(() => state.runtime.openTabs.set(state.runtime.openTabs.getSnapshot().filter(tab => tab.sessionId !== 's1' || tab.tabId !== 'native-1')))
    expect(view.queryByRole('button', { name: 'Terminal one terminal' })).toBeNull()
    act(() => state.preferences.set({ sidePanelVerticalTabs: 'off', hiddenDockTabs: '[]' }))
    expect(view.queryByRole('dialog')).toBeNull()
    expect(view.queryByRole('button')).toBeNull()
    expect(state.runtime.openTabs.listeners.size).toBe(0)
    expect(state.runtime.mounted.listeners.size).toBe(0)
    expect(removeDocument.mock.calls.some(([type]) => type === 'pointerdown')).toBe(true)
    expect(removeDocument.mock.calls.some(([type]) => type === 'keydown')).toBe(true)
    expect(removeWindow.mock.calls.some(([type]) => type === 'resize')).toBe(true)
    act(() => state.preferences.set({ sidePanelVerticalTabs: 'on', hiddenDockTabs: '["@native/terminal:new"]' }))
    fireEvent.click(view.getByRole('button', { name: 'Open sidebar tabs' }))
    expect(view.getByRole('button', { name: 'Terminal two terminal' })).not.toBeNull()
    act(() => state.runtime.mounted.set('s2'))
    expect(view.queryByRole('dialog')).toBeNull()
    fireEvent.click(view.getByRole('button', { name: 'Open sidebar tabs' }))
    expect(view.getByRole('button', { name: 'Other session website browser' })).not.toBeNull()
    expect(view.queryByRole('button', { name: 'Terminal two terminal' })).toBeNull()
    view.unmount()
    expect(document.querySelector('[data-prism-native-sidebar]')).toBeNull()
    expect(state.runtime.openTabs.listeners.size).toBe(0)
    state.bridge.dispose()
  })

  it('closes on outside pointer, focus departure or resize, and does not render without an on-screen session', () => {
    const state = setup()
    const outside = document.createElement('button')
    outside.textContent = 'Outside'
    document.body.append(outside)
    const view = render(<NativeSidebar {...state.props} />)
    const trigger = view.getByRole('button', { name: 'Open sidebar tabs' })
    fireEvent.click(trigger)
    fireEvent.pointerDown(outside)
    expect(view.queryByRole('dialog')).toBeNull()
    fireEvent.click(trigger)
    fireEvent.blur(document.activeElement!, { relatedTarget: outside })
    expect(view.queryByRole('dialog')).toBeNull()
    fireEvent.click(trigger)
    fireEvent(window, new Event('resize'))
    expect(view.queryByRole('dialog')).toBeNull()
    act(() => state.runtime.mounted.set(undefined))
    expect(view.queryByRole('button', { name: 'Open sidebar tabs' })).toBeNull()
    state.bridge.dispose()
  })
})
