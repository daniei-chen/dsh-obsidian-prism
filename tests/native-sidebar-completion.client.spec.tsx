// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NativeSidebar } from '../src/native-sidebar.tsx'
import {
  COMPLETION_CAUSTIC_MS, completionMotionAllowed, isCompletionReady, subagentSessionId,
} from '../src/native-sidebar-completion.ts'
import type {
  NativeSidebarTabRecord, NativeTabSessions, NativeTabStatuses,
} from '../src/theme/shared/native-sidebar.ts'

type Status = { readonly running?: boolean; readonly completionUnread?: boolean }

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

function child(id: string, title: string, kind = 'subagentchat'): NativeSidebarTabRecord {
  return {
    id: `tab-${id}`, kind, title,
    contentId: `dsh-resource://subagentchat/session/${id}?parent=fixture&mode=continuable`,
  }
}

function terminal(id: string): NativeSidebarTabRecord {
  return { id, kind: 'terminal', contentId: `shell:${id}`, title: `Shell ${id}` }
}

function roster(entries: readonly (readonly [string, string])[]): NativeTabSessions {
  return { byId: Object.fromEntries(entries.map(([id, label]) => [id, {
    origin: 'subagent', parentId: 'fixture', projectionValues: { subagent: { label } },
  }])) }
}

const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia')
function setReducedMotion(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn(() => ({
      matches, media: '(prefers-reduced-motion: reduce)', onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })),
  })
}

function setup(initialStatuses: Iterable<[string, Status]> = [], initialLanguage = 'en') {
  const statuses = observable<NativeTabStatuses | undefined>(new Map(initialStatuses))
  const sessions = observable<NativeTabSessions>(roster([['child-1', 'review'], ['child-2', 'visual']]))
  let tabs: NativeSidebarTabRecord[] = [child('child-1', 'Review task'), child('child-2', 'Visual task'), terminal('term-1')]
  let activeTabId = 'term-1'
  let language = initialLanguage
  const actions = {
    activate: vi.fn(), toggleExpanded: vi.fn(), refresh: vi.fn(),
    sessionStatus: statuses, sessionList: sessions,
  }
  const element = () => <NativeSidebar
    useNativeSidebar={select => select({ sessionId: 'fixture', tabs, activeTabId, expanded: true })}
    useSidebarPreferences={select => select({ sidePanelVerticalTabs: 'on', hiddenDockTabs: '' })}
    useLanguage={select => select(language)}
    actions={actions} />
  const view = render(element())
  return {
    view, actions, statuses, sessions,
    setTabs(next: NativeSidebarTabRecord[]) { tabs = next; view.rerender(element()) },
    setActive(next: string | undefined) { activeTabId = next; view.rerender(element()) },
    setLanguage(next: string) { language = next; view.rerender(element()) },
    open() { fireEvent.click(view.getByRole('button', { name: 'Open sidebar tabs' })) },
    row(childId: string) {
      return view.getByRole('dialog').querySelector<HTMLButtonElement>(`[data-prism-native-tab="tab-${childId}"]`)!
    },
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  document.documentElement.setAttribute('data-ag-cs-motion', 'standard')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.replaceChildren()
  for (const attribute of [
    'data-ag-cs-motion', 'data-ag-cs-perf-mode', 'data-ag-cs-battery-saving',
    'data-prism-motion-occluded', 'data-ag-cs-ignore-rm', 'data-ag-cs-theme', 'data-ag-cs-accent',
  ]) document.documentElement.removeAttribute(attribute)
  if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia)
  else Reflect.deleteProperty(window, 'matchMedia')
})

describe('native subagent completion lifecycle', () => {
  it('sweeps once on running -> completed, marks inactive tabs ready, and clears on activation or read', () => {
    const state = setup([
      ['child-1', { running: true, completionUnread: false }],
      ['child-2', { running: false, completionUnread: false }],
    ])
    state.open()
    const row = state.row('child-1')
    expect(row.querySelector('[data-prism-tab-running]')).not.toBeNull()
    expect(row.querySelector('[data-prism-tab-ready]')).toBeNull()
    expect(row.hasAttribute('data-prism-tab-caustic')).toBe(false)

    act(() => state.statuses.set(new Map([
      ['child-1', { running: false, completionUnread: true }],
      ['child-2', { running: false, completionUnread: false }],
    ])))
    expect(row.querySelector('[data-prism-tab-running]')).toBeNull()
    expect(row.hasAttribute('data-prism-tab-caustic')).toBe(true)
    expect(row.querySelector('[data-prism-tab-ready]')).toBeNull()
    expect(row.getAttribute('aria-description')).toBe('Unread')
    row.focus()

    act(() => { vi.advanceTimersByTime(COMPLETION_CAUSTIC_MS - 1) })
    expect(row.hasAttribute('data-prism-tab-caustic')).toBe(true)
    expect(row.querySelector('[data-prism-tab-ready]')).toBeNull()
    expect(document.activeElement).toBe(row)

    act(() => { vi.advanceTimersByTime(1) })
    expect(row.hasAttribute('data-prism-tab-caustic')).toBe(false)
    expect(row.querySelector('[data-prism-tab-ready]')).not.toBeNull()
    expect(row.querySelector('[data-prism-tab-ready]')?.getAttribute('title')).toBe('Unread')
    expect(row.getAttribute('aria-description')).toBe('Unread')
    expect(document.activeElement).toBe(row)
    expect(vi.getTimerCount()).toBe(0)

    act(() => state.setLanguage('zh-CN'))
    expect(state.row('child-1').getAttribute('aria-description')).toBe('未读')
    act(() => state.setLanguage('en'))

    fireEvent.click(row)
    expect(state.actions.activate).toHaveBeenCalledWith('fixture', 'tab-child-1', expect.objectContaining({ id: 'tab-child-1' }))
    expect(state.view.queryByRole('dialog')).toBeNull()

    // Reopening with unread still true shows ready immediately without replaying the sweep.
    state.open()
    const reopened = state.row('child-1')
    expect(reopened.querySelector('[data-prism-tab-ready]')).not.toBeNull()
    expect(reopened.hasAttribute('data-prism-tab-caustic')).toBe(false)

    // Native activation clears ready even while completionUnread remains true.
    act(() => state.setActive('tab-child-1'))
    expect(state.row('child-1').querySelector('[data-prism-tab-ready]')).toBeNull()
    expect(state.row('child-1').getAttribute('aria-description')).toBeNull()

    // Leaving the active tab restores the authoritative unread reminder without a sweep.
    act(() => state.setActive('term-1'))
    expect(state.row('child-1').querySelector('[data-prism-tab-ready]')).not.toBeNull()
    expect(state.row('child-1').hasAttribute('data-prism-tab-caustic')).toBe(false)

    act(() => state.statuses.set(new Map([['child-1', { running: false, completionUnread: false }]])))
    expect(state.row('child-1').querySelector('[data-prism-tab-ready]')).toBeNull()
    expect(state.row('child-1').getAttribute('aria-description')).toBeNull()
    expect(state.view.getByRole('dialog').querySelector('[data-prism-native-tab="term-1"] [data-prism-tab-ready], [data-prism-native-tab="term-1"][data-prism-tab-caustic]')).toBeNull()

    // Unread becoming true without a running -> completed transition marks ready only, without a sweep.
    act(() => state.statuses.set(new Map([['child-2', { running: false, completionUnread: true }]])))
    expect(state.row('child-2').querySelector('[data-prism-tab-ready]')).not.toBeNull()
    expect(state.row('child-2').hasAttribute('data-prism-tab-caustic')).toBe(false)
  })

  it('skips the sweep when motion, performance, battery, occlusion or reduced-motion policy disallows it', () => {
    const state = setup([['child-1', { running: true, completionUnread: false }]])
    state.open()
    const running = () => act(() => state.statuses.set(new Map([['child-1', { running: true, completionUnread: false }]])))
    const complete = () => act(() => state.statuses.set(new Map([['child-1', { running: false, completionUnread: true }]])))

    for (const disable of [
      () => document.documentElement.setAttribute('data-ag-cs-motion', 'off'),
      () => document.documentElement.setAttribute('data-ag-cs-motion', 'subtle'),
      () => document.documentElement.setAttribute('data-ag-cs-perf-mode', 'performance'),
      () => document.documentElement.setAttribute('data-ag-cs-battery-saving', '1'),
      () => document.documentElement.setAttribute('data-prism-motion-occluded', '1'),
    ]) {
      running()
      disable()
      complete()
      const row = state.row('child-1')
      expect(row.hasAttribute('data-prism-tab-caustic')).toBe(false)
      expect(row.querySelector('[data-prism-tab-ready]')).not.toBeNull()
      document.documentElement.setAttribute('data-ag-cs-motion', 'standard')
      document.documentElement.removeAttribute('data-ag-cs-perf-mode')
      document.documentElement.removeAttribute('data-ag-cs-battery-saving')
      document.documentElement.removeAttribute('data-prism-motion-occluded')
    }

    running()
    setReducedMotion(true)
    complete()
    expect(state.row('child-1').hasAttribute('data-prism-tab-caustic')).toBe(false)
    expect(state.row('child-1').querySelector('[data-prism-tab-ready]')).not.toBeNull()

    running()
    document.documentElement.setAttribute('data-ag-cs-ignore-rm', '1')
    complete()
    expect(state.row('child-1').hasAttribute('data-prism-tab-caustic')).toBe(true)
    document.documentElement.removeAttribute('data-ag-cs-ignore-rm')
    setReducedMotion(false)
    running()

    // Active completion never shows ready or caustic.
    act(() => state.setActive('tab-child-1'))
    complete()
    expect(state.row('child-1').hasAttribute('data-prism-tab-caustic')).toBe(false)
    expect(state.row('child-1').querySelector('[data-prism-tab-ready]')).toBeNull()
    expect(state.row('child-1').getAttribute('aria-description')).toBeNull()
  })

  it('cleans timers and state on close, status detach, identity change, removal, policy change and unmount', async () => {
    const state = setup([['child-1', { running: true, completionUnread: false }]])
    state.open()
    const flushZeroTimers = () => act(() => { vi.advanceTimersByTime(0) })
    flushZeroTimers()
    const running = () => act(() => state.statuses.set(new Map([['child-1', { running: true, completionUnread: false }]])))
    const complete = () => act(() => state.statuses.set(new Map([['child-1', { running: false, completionUnread: true }]])))

    complete()
    expect(state.row('child-1').hasAttribute('data-prism-tab-caustic')).toBe(true)
    flushZeroTimers()
    expect(vi.getTimerCount()).toBe(1)
    fireEvent.keyDown(state.row('child-1'), { key: 'Escape' })
    expect(state.view.queryByRole('dialog')).toBeNull()
    flushZeroTimers()
    expect(vi.getTimerCount()).toBe(0)

    state.open()
    running()
    complete()
    expect(state.row('child-1').hasAttribute('data-prism-tab-caustic')).toBe(true)
    act(() => state.statuses.set(undefined))
    expect(state.row('child-1').hasAttribute('data-prism-tab-caustic')).toBe(false)
    expect(state.row('child-1').querySelector('[data-prism-tab-ready]')).toBeNull()
    flushZeroTimers()
    expect(vi.getTimerCount()).toBe(0)

    act(() => state.statuses.set(new Map([['child-1', { running: true, completionUnread: false }]])))
    complete()
    expect(state.row('child-1').hasAttribute('data-prism-tab-caustic')).toBe(true)
    state.setTabs([
      { ...child('child-1', 'Review task'), contentId: 'dsh-resource://subagentchat/session/child-2?parent=fixture&mode=continuable' },
      terminal('term-1'),
    ])
    expect(state.row('child-1').hasAttribute('data-prism-tab-caustic')).toBe(false)
    flushZeroTimers()
    expect(vi.getTimerCount()).toBe(0)

    state.setTabs([child('child-1', 'Review task'), terminal('term-1')])
    running()
    complete()
    expect(state.row('child-1').hasAttribute('data-prism-tab-caustic')).toBe(true)
    state.setTabs([terminal('term-1')])
    flushZeroTimers()
    expect(vi.getTimerCount()).toBe(0)

    state.setTabs([child('child-1', 'Review task'), terminal('term-1')])
    running()
    complete()
    expect(state.row('child-1').hasAttribute('data-prism-tab-caustic')).toBe(true)
    await act(async () => {
      document.documentElement.setAttribute('data-ag-cs-motion', 'off')
      await Promise.resolve()
    })
    expect(state.row('child-1').hasAttribute('data-prism-tab-caustic')).toBe(false)
    flushZeroTimers()
    expect(vi.getTimerCount()).toBe(0)
    document.documentElement.setAttribute('data-ag-cs-motion', 'standard')

    running()
    complete()
    flushZeroTimers()
    expect(vi.getTimerCount()).toBe(1)
    state.view.unmount()
    expect(vi.getTimerCount()).toBe(0)
    act(() => { vi.advanceTimersByTime(COMPLETION_CAUSTIC_MS * 2) })
  })

  it('validates child addresses, gates motion, and leaves host-owned native tab DOM untouched', () => {
    const valid = { kind: 'subagentchat', contentId: 'dsh-resource://subagentchat/session/child-1?parent=fixture&mode=continuable' }
    expect(subagentSessionId(valid, true)).toBe('child-1')
    expect(subagentSessionId(valid, false)).toBeUndefined()
    for (const contentId of [
      'https://example.test/session/child-1',
      'dsh-resource://user@subagentchat/session/child-1?parent=fixture&mode=continuable',
      'dsh-resource://subagentchat/session/child-1#fragment',
      'dsh-resource://subagentchat/other/child-1',
      'dsh-resource://subagentchat/session/%zz',
    ]) expect(subagentSessionId({ ...valid, contentId }, true)).toBeUndefined()
    expect(subagentSessionId({ ...valid, kind: 'browser' }, true)).toBeUndefined()

    expect(isCompletionReady(false, false, { completionUnread: true })).toBe(true)
    expect(isCompletionReady(true, false, { completionUnread: true })).toBe(false)
    expect(isCompletionReady(false, true, { completionUnread: true })).toBe(false)
    expect(isCompletionReady(false, false, { completionUnread: false })).toBe(false)
    expect(isCompletionReady(false, false, undefined)).toBe(false)

    expect(completionMotionAllowed(document)).toBe(true)
    document.documentElement.setAttribute('data-ag-cs-motion', 'ultra')
    expect(completionMotionAllowed(document)).toBe(true)
    document.documentElement.setAttribute('data-ag-cs-motion', 'subtle')
    expect(completionMotionAllowed(document)).toBe(false)
    document.documentElement.setAttribute('data-ag-cs-motion', 'standard')
    document.documentElement.setAttribute('data-ag-cs-perf-mode', 'performance')
    expect(completionMotionAllowed(document)).toBe(false)
    document.documentElement.removeAttribute('data-ag-cs-perf-mode')
    document.documentElement.setAttribute('data-ag-cs-battery-saving', '1')
    expect(completionMotionAllowed(document)).toBe(false)
    document.documentElement.removeAttribute('data-ag-cs-battery-saving')
    document.documentElement.setAttribute('data-prism-motion-occluded', '1')
    expect(completionMotionAllowed(document)).toBe(false)
    document.documentElement.removeAttribute('data-prism-motion-occluded')
    setReducedMotion(true)
    expect(completionMotionAllowed(document)).toBe(false)
    document.documentElement.setAttribute('data-ag-cs-ignore-rm', '1')
    expect(completionMotionAllowed(document)).toBe(true)
    document.documentElement.removeAttribute('data-ag-cs-ignore-rm')
    setReducedMotion(false)
    expect(completionMotionAllowed(document)).toBe(true)

    const native = document.createElement('button')
    native.setAttribute('data-sidebar-right-tab', 'tab-child-1')
    native.setAttribute('aria-selected', 'false')
    native.textContent = 'Native tab'
    document.body.append(native)
    const before = native.outerHTML

    const state = setup([['child-1', { running: true, completionUnread: false }]])
    state.open()
    act(() => state.statuses.set(new Map([['child-1', { running: false, completionUnread: true }]])))
    act(() => { vi.advanceTimersByTime(COMPLETION_CAUSTIC_MS) })
    expect(state.row('child-1').querySelector('[data-prism-tab-ready]')).not.toBeNull()
    expect(native.outerHTML).toBe(before)
  })
})
