// @vitest-environment jsdom
import { useSyncExternalStore } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNativeSidebarBridge, NativeSidebar, type NativeTerminalTitleSource } from '../src/native-sidebar.tsx'
import type { NativeSidebarOpenTab, NativeSidebarPreferences, NativeSidebarTabRecord } from '../src/theme/shared/native-sidebar.ts'

function observable<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => value,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    set(next: T) { value = next; for (const listener of [...listeners]) listener() },
    listeners,
  }
}

function setup(withSource = true) {
  const mounted = observable<string | undefined>('s1')
  const generation = observable<{ id: number } | undefined>({ id: 1 })
  const records: Record<string, readonly NativeSidebarTabRecord[]> = {
    s1: [
      { id: 'tab-1', kind: 'terminal', contentId: 'content-1', title: 'Adopted one' },
      { id: 'tab-2', kind: 'terminal', contentId: 'content-2', title: 'Adopted two' },
      { id: 'tab-unbound', kind: 'terminal', contentId: 'unbound', title: 'Adopted unbound' },
      { id: 'browser', kind: 'browser', contentId: 'content-1', title: 'Adopted browser' },
    ],
    s2: [{ id: 'tab-1', kind: 'terminal', contentId: 'content-1', title: 'Adopted other session' }],
  }
  const openTabs = observable<readonly NativeSidebarOpenTab[]>(Object.entries(records).flatMap(([sessionId, tabs]) => tabs.map(tab => ({
    sessionId, tabId: tab.id, kind: tab.kind, contentId: tab.contentId,
  }))))
  const watches: Array<{ sessionId: string; listener: (terminals: readonly { id: string; title: string }[]) => void; release: ReturnType<typeof vi.fn> }> = []
  const bindings = new Map([['s1:content-1', 'host-1'], ['s1:content-2', 'host-2'], ['s2:content-1', 'host-other']])
  const webTerminals = {
    watch: vi.fn((sessionId: string, listener: (terminals: readonly { id: string; title: string }[]) => void) => {
      const release = vi.fn()
      watches.push({ sessionId, listener, release })
      return release
    }),
    boundTerminal: vi.fn((sessionId: string, contentId: string) => bindings.get(`${sessionId}:${contentId}`)),
    view: vi.fn(() => { throw new Error('must not allocate a view') }),
    recover: vi.fn(() => { throw new Error('must not recover terminals') }),
  }
  const runtime = {
    mounted, openTabs,
    tabsIn: vi.fn((sessionId: string) => records[sessionId] ?? []),
    active: () => ({ id: 'tab-1' }), isExpanded: () => true,
    focus: vi.fn(), toggleExpanded: vi.fn(),
  }
  const source: NativeTerminalTitleSource<string> = { webTerminals, generation }
  const bridge = createNativeSidebarBridge(runtime, withSource ? source : undefined)
  const titles = () => bridge.source.getSnapshot().tabs.map(tab => tab.title)
  return { mounted, generation, records, openTabs, runtime, webTerminals, watches, bindings, source, bridge, titles }
}

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('optional native terminal roster titles', () => {
  it('attaches and detaches the optional source without replacing the bridge or resubscribing an unchanged source', () => {
    const state = setup(false)
    const listener = vi.fn()
    const off = state.bridge.source.subscribe(listener)
    expect(state.webTerminals.watch).not.toHaveBeenCalled()
    state.bridge.setTerminalSource(state.source)
    expect(state.webTerminals.watch).toHaveBeenCalledTimes(1)
    state.watches[0]!.listener([{ id: 'host-1', title: 'Live shell' }])
    expect(state.titles()[0]).toBe('Live shell')
    state.bridge.setTerminalSource(state.source)
    expect(state.webTerminals.watch).toHaveBeenCalledTimes(1)
    state.bridge.setTerminalSource(undefined)
    expect(state.watches[0]!.release).toHaveBeenCalledTimes(1)
    expect(state.titles()[0]).toBe('Adopted one')
    expect(state.generation.listeners.size).toBe(0)

    state.webTerminals.watch.mockImplementationOnce((sessionId, publish) => {
      publish([{ id: 'host-1', title: 'Reattached shell' }])
      const release = vi.fn()
      state.watches.push({ sessionId, listener: publish, release })
      return release
    })
    state.bridge.setTerminalSource(state.source)
    expect(state.titles()[0]).toBe('Reattached shell')
    expect(state.webTerminals.watch).toHaveBeenCalledTimes(2)
    off()
    state.bridge.dispose()
    expect(state.watches[1]!.release).toHaveBeenCalledTimes(1)
  })

  it('watches only for a mounted session with readers and shares the watch until the last reader leaves', () => {
    const state = setup()
    expect(state.titles()).toEqual(['Adopted one', 'Adopted two', 'Adopted unbound', 'Adopted browser'])
    state.bridge.actions.refresh()
    expect(state.webTerminals.watch).not.toHaveBeenCalled()
    state.mounted.set(undefined)
    const off = state.bridge.source.subscribe(vi.fn())
    const off2 = state.bridge.source.subscribe(vi.fn())
    expect(state.webTerminals.watch).not.toHaveBeenCalled()
    expect(state.titles()).toEqual([])
    state.mounted.set('s1')
    expect(state.webTerminals.watch).toHaveBeenCalledTimes(1)
    expect(state.watches[0]!.sessionId).toBe('s1')
    expect(state.generation.listeners.size).toBe(1)
    state.watches[0]!.listener([{ id: 'host-1', title: 'Real shell' }])
    off()
    expect(state.watches[0]!.release).not.toHaveBeenCalled()
    off2()
    expect(state.watches[0]!.release).toHaveBeenCalledTimes(1)
    expect(state.generation.listeners.size).toBe(0)
    expect(state.mounted.listeners.size).toBe(0)
    expect(state.titles()[0]).toBe('Adopted one')
    state.watches[0]!.listener([{ id: 'host-1', title: 'Late released title' }])
    expect(state.titles()[0]).toBe('Adopted one')
    const returned = state.bridge.source.subscribe(vi.fn())
    expect(state.webTerminals.watch).toHaveBeenCalledTimes(2)
    expect(state.titles()[0]).toBe('Adopted one')
    returned(); state.bridge.dispose()
    expect(state.webTerminals.view).not.toHaveBeenCalled()
    expect(state.webTerminals.recover).not.toHaveBeenCalled()
  })

  it('maps content bindings to terminal ids, streams title changes, and falls back for missing or empty titles', () => {
    const state = setup()
    const listener = vi.fn()
    const off = state.bridge.source.subscribe(listener)
    const publish = state.watches[0]!.listener
    publish([{ id: 'host-1', title: 'PowerShell' }, { id: 'host-2', title: 'Build shell' }, { id: 'tab-unbound', title: 'Wrong identity' }])
    expect(state.titles()).toEqual(['PowerShell', 'Build shell', 'Adopted unbound', 'Adopted browser'])
    expect(state.webTerminals.boundTerminal).toHaveBeenCalledWith('s1', 'content-1')
    expect(state.records.s1![0]!.title).toBe('Adopted one')
    expect(state.records.s1![3]!.title).toBe('Adopted browser')
    listener.mockClear()
    publish([{ id: 'host-1', title: 'Renamed shell' }, { id: 'host-2', title: '  ' }])
    expect(state.titles()).toEqual(['Renamed shell', 'Adopted two', 'Adopted unbound', 'Adopted browser'])
    expect(listener).toHaveBeenCalledTimes(1)
    listener.mockClear()
    const current = state.bridge.source.getSnapshot()
    expect(Object.isFrozen(current)).toBe(true)
    expect(Object.isFrozen(current.tabs)).toBe(true)
    expect(Object.isFrozen(current.tabs[0])).toBe(true)
    state.runtime.tabsIn.mockClear()
    state.webTerminals.boundTerminal.mockClear()
    for (let i = 0; i < 20; i++) expect(state.bridge.source.getSnapshot()).toBe(current)
    expect(state.runtime.tabsIn).not.toHaveBeenCalled()
    expect(state.webTerminals.boundTerminal).not.toHaveBeenCalled()
    publish([{ id: 'host-1', title: 'Renamed shell' }, { id: 'host-2', title: '  ' }])
    expect(listener).not.toHaveBeenCalled()
    state.bindings.delete('s1:content-1')
    state.bridge.actions.refresh()
    expect(state.titles()[0]).toBe('Adopted one')
    publish([])
    expect(state.titles()).toEqual(['Adopted one', 'Adopted two', 'Adopted unbound', 'Adopted browser'])
    off(); state.bridge.dispose()
  })

  it('releases on session changes before rewatching and fences late callbacks across reused native tab ids', () => {
    const state = setup()
    const off = state.bridge.source.subscribe(vi.fn())
    const first = state.watches[0]!
    first.listener([{ id: 'host-1', title: 'Old session title' }])
    state.webTerminals.watch.mockImplementationOnce((sessionId, listener) => {
      expect(first.release).toHaveBeenCalledTimes(1)
      const release = vi.fn()
      state.watches.push({ sessionId, listener, release })
      return release
    })
    state.mounted.set('s2')
    expect(state.titles()).toEqual(['Adopted other session'])
    first.listener([{ id: 'host-other', title: 'Stale callback' }])
    expect(state.titles()).toEqual(['Adopted other session'])
    const second = state.watches[1]!
    second.listener([{ id: 'host-other', title: 'Current session title' }])
    expect(state.titles()).toEqual(['Current session title'])
    state.mounted.set(undefined)
    expect(second.release).toHaveBeenCalledTimes(1)
    expect(state.titles()).toEqual([])
    second.listener([{ id: 'host-other', title: 'Hidden session title' }])
    expect(state.titles()).toEqual([])
    expect(state.webTerminals.watch).toHaveBeenCalledTimes(2)
    off(); state.bridge.dispose()
  })

  it('drops titles and the watch immediately on disconnect, ignores old replay, and resumes only from a fresh roster', () => {
    const state = setup()
    const off = state.bridge.source.subscribe(vi.fn())
    const first = state.watches[0]!
    first.listener([{ id: 'host-1', title: 'Before disconnect' }])
    state.generation.set(undefined)
    expect(first.release).toHaveBeenCalledTimes(1)
    expect(state.titles()[0]).toBe('Adopted one')
    first.listener([{ id: 'host-1', title: 'Disconnected callback' }])
    state.bridge.actions.refresh()
    expect(state.titles()[0]).toBe('Adopted one')
    expect(state.webTerminals.watch).toHaveBeenCalledTimes(1)
    state.webTerminals.watch.mockImplementationOnce((sessionId, listener) => {
      listener([{ id: 'host-1', title: 'Native cached old generation' }])
      const release = vi.fn()
      state.watches.push({ sessionId, listener, release })
      return release
    })
    state.generation.set({ id: 2 })
    expect(state.titles()[0]).toBe('Adopted one')
    state.watches[1]!.listener([{ id: 'host-1', title: 'Fresh generation title' }])
    expect(state.titles()[0]).toBe('Fresh generation title')
    state.webTerminals.watch.mockImplementationOnce((sessionId, listener) => {
      listener([{ id: 'host-other', title: 'Other session cached from the old carrier' }])
      const release = vi.fn()
      state.watches.push({ sessionId, listener, release })
      return release
    })
    state.mounted.set('s2')
    expect(state.titles()).toEqual(['Adopted other session'])
    state.watches[2]!.listener([{ id: 'host-other', title: 'Fresh other session' }])
    expect(state.titles()).toEqual(['Fresh other session'])
    state.generation.set({ id: 3 })
    expect(state.watches[2]!.release).toHaveBeenCalledTimes(1)
    expect(state.titles()[0]).toBe('Adopted other session')
    state.watches[2]!.listener([{ id: 'host-other', title: 'Replaced generation' }])
    expect(state.titles()[0]).toBe('Adopted other session')
    off(); state.bridge.dispose()
  })

  it('does not watch while initially disconnected and accepts a synchronous current-generation baseline', () => {
    const state = setup()
    state.generation.set(undefined)
    const off = state.bridge.source.subscribe(vi.fn())
    expect(state.webTerminals.watch).not.toHaveBeenCalled()
    state.generation.set({ id: 1 })
    expect(state.webTerminals.watch).toHaveBeenCalledTimes(1)
    off()
    state.webTerminals.watch.mockImplementationOnce((sessionId, listener) => {
      listener([{ id: 'host-1', title: 'Shared current-generation title' }])
      const release = vi.fn()
      state.watches.push({ sessionId, listener, release })
      return release
    })
    const returned = state.bridge.source.subscribe(vi.fn())
    expect(state.titles()[0]).toBe('Shared current-generation title')
    returned(); state.bridge.dispose()
  })

  it('keeps adopted titles when native watch fails and releases everything on bridge disposal', () => {
    const state = setup()
    state.webTerminals.watch.mockImplementationOnce(() => { throw new Error('service unavailable') })
    const off = state.bridge.source.subscribe(vi.fn())
    expect(state.titles()[0]).toBe('Adopted one')
    state.bridge.actions.refresh()
    expect(state.webTerminals.watch).toHaveBeenCalledTimes(1)
    state.generation.set({ id: 2 })
    state.watches[0]!.listener([{ id: 'host-1', title: 'Recovered service' }])
    expect(state.titles()[0]).toBe('Recovered service')
    state.bridge.dispose()
    expect(state.watches[0]!.release).toHaveBeenCalledTimes(1)
    expect(state.generation.listeners.size).toBe(0)
    expect(state.openTabs.listeners.size).toBe(0)
    expect(state.mounted.listeners.size).toBe(0)
    expect(state.titles()[0]).toBe('Adopted one')
    state.watches[0]!.listener([{ id: 'host-1', title: 'After disposal' }])
    expect(state.titles()[0]).toBe('Adopted one')
    off()
    expect(state.watches[0]!.release).toHaveBeenCalledTimes(1)
    expect(state.titles()[0]).toBe('Adopted one')
  })

  it('counts readers independently even when they share the same callback', () => {
    const state = setup()
    const listener = vi.fn()
    const off = state.bridge.source.subscribe(listener)
    const off2 = state.bridge.source.subscribe(listener)
    expect(state.webTerminals.watch).toHaveBeenCalledTimes(1)
    expect(state.openTabs.listeners.size).toBe(1)
    off(); off()
    expect(state.watches[0]!.release).not.toHaveBeenCalled()
    state.watches[0]!.listener([{ id: 'host-1', title: 'Remaining reader' }])
    expect(state.titles()[0]).toBe('Remaining reader')
    off2()
    expect(state.watches[0]!.release).toHaveBeenCalledTimes(1)
    expect(state.openTabs.listeners.size).toBe(0)
    state.bridge.dispose()
  })

  it('does not restart the roster or publish when the same connection generation is announced again', () => {
    const state = setup()
    const listener = vi.fn()
    const off = state.bridge.source.subscribe(listener)
    state.watches[0]!.listener([{ id: 'host-1', title: 'Stable shell' }])
    listener.mockClear()
    const snapshot = state.bridge.source.getSnapshot()
    state.generation.set({ id: 1 })
    expect(state.webTerminals.watch).toHaveBeenCalledTimes(1)
    expect(state.watches[0]!.release).not.toHaveBeenCalled()
    expect(state.bridge.source.getSnapshot()).toBe(snapshot)
    expect(listener).not.toHaveBeenCalled()
    off(); state.bridge.dispose()
  })

  it('cleans up even if native synchronous replay switches the session before watch returns its disposer', () => {
    const state = setup()
    let replayRelease: ReturnType<typeof vi.fn> | undefined
    state.webTerminals.watch.mockImplementationOnce((sessionId, listener) => {
      const release = vi.fn()
      replayRelease = release
      state.watches.push({ sessionId, listener, release })
      listener([{ id: 'host-1', title: 'Synchronous title' }])
      state.mounted.set('s2')
      return release
    })
    const off = state.bridge.source.subscribe(vi.fn())
    expect(replayRelease).toHaveBeenCalledTimes(1)
    expect(state.watches[1]!.sessionId).toBe('s2')
    expect(state.titles()).toEqual(['Adopted other session'])
    off(); state.bridge.dispose()
  })

  it('releases its native metadata watch when the navigator is disabled or unmounted', () => {
    const state = setup()
    const preferences = observable<NativeSidebarPreferences>({ sidePanelVerticalTabs: 'on', hiddenDockTabs: '' })
    const view = render(<NativeSidebar
      useNativeSidebar={select => select(useSyncExternalStore(state.bridge.source.subscribe, state.bridge.source.getSnapshot))}
      useSidebarPreferences={select => select(useSyncExternalStore(preferences.subscribe, preferences.getSnapshot))}
      useLanguage={select => select('en')} actions={state.bridge.actions} />)
    expect(state.webTerminals.watch).toHaveBeenCalledTimes(1)
    act(() => preferences.set({ sidePanelVerticalTabs: 'off', hiddenDockTabs: '' }))
    expect(state.watches[0]!.release).toHaveBeenCalledTimes(1)
    expect(state.generation.listeners.size).toBe(0)
    act(() => preferences.set({ sidePanelVerticalTabs: 'on', hiddenDockTabs: '' }))
    expect(state.webTerminals.watch).toHaveBeenCalledTimes(2)
    view.unmount()
    expect(state.watches[1]!.release).toHaveBeenCalledTimes(1)
    expect(state.generation.listeners.size).toBe(0)
    state.bridge.dispose()
  })
})
