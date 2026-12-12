// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HomeStudioPanel } from '../src/theme/client/ui/HomeStudioPanel.tsx'
import type { UsageCollectorSnapshot } from '../src/theme/client/runtime/usage-collector.ts'
import type { PrismLocaleCode } from '../src/theme/shared/i18n.ts'
import homeExpand from '../src/theme/client/runtime/upstream-home-expand.cjs'

const NOW = new Date(2026, 11, 12, 12).getTime()
const empty: UsageCollectorSnapshot = { records: [], activeCwd: '', loading: false, quotaLoading: false, quotaSnapshot: null, lastUpdatedAt: 0 }
const live: UsageCollectorSnapshot = { ...empty, quotaSnapshot: { updatedAt: NOW, groups: [
  { id: 'native', name: 'Native pool', fiveHour: { remaining: .35, resetAt: NOW + 3_600_000 }, weekly: { remaining: .15, resetAt: NOW + 2 * 86_400_000 } },
  { id: 'unknown', name: 'Unknown pool', fiveHour: { expired: true, resetAt: NOW - 1 } },
  { id: 'disabled', name: 'Disabled pool', fiveHour: { remaining: .8, available: false } },
  { id: 'clamped', name: 'Clamped pool', fiveHour: { remaining: 2 }, weekly: { remaining: -1, resetAt: NOW - 1 } },
] } }

afterEach(() => {
  cleanup(); window.localStorage.clear(); window.sessionStorage.clear()
  for (const attr of ['data-ag-cs-motion', 'data-ag-cs-perf-mode', 'data-ag-cs-battery-saving', 'data-ag-cs-ignore-rm']) document.documentElement.removeAttribute(attr)
  vi.restoreAllMocks(); vi.useRealTimers()
})
function expanded(snapshot = live, refreshQuotas?: () => Promise<void>, localeCode: PrismLocaleCode = 'en') {
  window.localStorage.setItem(homeExpand.EXPAND_STORAGE_KEY, '1')
  return render(<HomeStudioPanel snapshot={snapshot} localeCode={localeCode} motionLevel="off" refreshQuotas={refreshQuotas} />)
}
function animationGeometry(panel: Element) {
  vi.spyOn(panel, 'getBoundingClientRect').mockImplementation(() => ({
    left: 0, top: 0, width: panel.hasAttribute('data-expanded') ? 820 : 520, height: 300,
  }) as DOMRect)
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(fn => window.setTimeout(() => fn(16), 16))
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => window.clearTimeout(id))
}

describe('beta.10 Home Studio native expansion and quotas', () => {
  it('renders an accessible region outside the rim sidebar selector and Inspect uses the existing native tab', () => {
    const view = expanded()
    const region = view.getByRole('region', { name: 'Quotas' })
    expect(region.tagName).toBe('DIV')
    expect(region.closest('aside')).toBeNull()
    fireEvent.click(within(region).getByRole('button', { name: 'Inspect' }))
    expect(view.getByRole('tab', { name: 'Quotas' }).getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(view.getByRole('tab', { name: 'Quotas' }))
    expect(view.queryByRole('region', { name: 'Quotas' })).toBeNull()
    expect(view.getByRole('button', { name: 'Collapse to compact view' }).getAttribute('aria-expanded')).toBe('true')
  })

  it('shows only real windows, clamps tracks, marks exact warning thresholds and preserves provider exhaustion after reset', () => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW)
    const view = expanded()
    expect(view.container.querySelectorAll('[data-prism-quota-card]')).toHaveLength(2)
    expect(view.getAllByRole('meter').map(node => node.getAttribute('aria-valuenow'))).toEqual(['35', '15', '100', '0'])
    const pool = view.container.querySelector('[data-prism-quota-card="native"]')!
    expect(pool.querySelector('[data-win="5h"]')?.getAttribute('data-warn')).toBe('1')
    expect(pool.querySelector('[data-win="weekly"]')?.getAttribute('data-warn')).toBe('2')
    expect(pool.querySelector('[data-prism-quota-reset]')?.getAttribute('datetime')).toBe(new Date(NOW + 3_600_000).toISOString())
    expect(pool.textContent).toContain('in 1h')
    expect(view.container.querySelector('[data-prism-home-pool-count]')?.textContent).toBe('2 pools')
    expect(view.queryByText('Unknown pool')).toBeNull()
    expect(view.queryByText('Disabled pool')).toBeNull()
    expect(view.container.querySelector('[data-prism-quota-card="clamped"] [data-win="weekly"]')?.getAttribute('data-warn')).toBe('2')
  })

  it('refreshes existing pools once, disables duplicate requests and reports a real adapter failure', async () => {
    let fail!: (error: Error) => void
    const refresh = vi.fn(() => new Promise<void>((_resolve, reject) => { fail = reject }))
    const view = expanded(live, refresh)
    const button = view.getByRole('button', { name: 'Refresh', exact: true }) as HTMLButtonElement
    fireEvent.click(button); fireEvent.click(button)
    expect(refresh).toHaveBeenCalledOnce()
    expect(button.disabled).toBe(true)
    await act(async () => { fail(new Error('offline')); await Promise.resolve() })
    expect(view.getByRole('alert')).toBeTruthy()
    expect(button.disabled).toBe(false)
  })

  it('ignores retired provider failures and late results after unmount', async () => {
    let fail!: (error: Error) => void
    const refresh = () => new Promise<void>((_resolve, reject) => { fail = reject })
    const view = expanded(live, refresh)
    fireEvent.click(view.getByRole('button', { name: 'Refresh', exact: true }))
    const next = vi.fn(async () => {})
    view.rerender(<HomeStudioPanel snapshot={live} localeCode="en" motionLevel="off" refreshQuotas={next} />)
    await act(async () => { fail(new Error('retired')); await Promise.resolve() })
    expect(view.queryByRole('alert')).toBeNull()
    fireEvent.click(view.getByRole('button', { name: 'Refresh', exact: true }))
    expect(next).toHaveBeenCalledOnce()
    view.unmount()
    await act(async () => { await Promise.resolve() })
  })

  it('distinguishes pending and empty connected providers from absent capability without invented pools', () => {
    const refresh = vi.fn(async () => {})
    const view = expanded({ ...empty, quotaLoading: true }, refresh)
    expect(view.getByText('Waiting for live quota snapshot…')).toBeTruthy()
    expect((view.getByRole('button', { name: 'Refresh', exact: true }) as HTMLButtonElement).disabled).toBe(true)
    expect(view.queryAllByRole('meter')).toHaveLength(0)
    view.rerender(<HomeStudioPanel snapshot={empty} localeCode="en" refreshQuotas={refresh} />)
    expect(view.getByText('No active quota pools')).toBeTruthy()
    expect(view.queryByText('Host 5h / weekly quota telemetry is not connected.')).toBeNull()
    view.rerender(<HomeStudioPanel snapshot={empty} localeCode="en" />)
    expect(view.queryByRole('button', { name: 'Refresh', exact: true })).toBeNull()
    expect(view.getByText('Host 5h / weekly quota telemetry is not connected.')).toBeTruthy()
  })

  it.each(['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr'] as const)('uses the retained %s expand/inspect and pool-count dictionaries', locale => {
    const view = expanded(live, undefined, locale)
    const strings = homeExpand.getExpandStrings(locale)
    expect(view.getByRole('button', { name: strings.collapse })).toBeTruthy()
    expect(view.getByRole('button', { name: strings.inspect })).toBeTruthy()
    expect(view.container.querySelector('[data-prism-home-pool-count]')?.textContent).toBe(strings.poolCount.replace('{n}', '2'))
  })

  it('honors the latest target during rapid collapse/re-expand and removes retired animation work', () => {
    vi.useFakeTimers()
    const view = expanded(empty)
    view.rerender(<HomeStudioPanel snapshot={empty} localeCode="en" />)
    const panel = view.container.querySelector('section')!
    animationGeometry(panel)
    const button = view.getByRole('button', { name: 'Collapse to compact view' })
    fireEvent.click(button)
    expect(panel.getAttribute('data-ag-hs-anim')).toBe('collapse-out')
    fireEvent.click(button)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(panel.getAttribute('data-expanded')).toBe('1')
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(window.localStorage.getItem(homeExpand.EXPAND_STORAGE_KEY)).toBe('1')
    expect((panel as HTMLElement).style.clipPath).toBe('')
    expect(panel.hasAttribute('data-ag-hs-anim')).toBe(false)
  })

  it('finishes a pending collapse immediately when motion turns off and ignores foreign sessionStorage events', () => {
    vi.useFakeTimers()
    const view = expanded(empty)
    view.rerender(<HomeStudioPanel snapshot={empty} localeCode="en" />)
    const panel = view.container.querySelector('section')!
    animationGeometry(panel)
    fireEvent.click(view.getByRole('button', { name: 'Collapse to compact view' }))
    view.rerender(<HomeStudioPanel snapshot={empty} localeCode="en" motionLevel="off" />)
    expect(panel.hasAttribute('data-expanded')).toBe(false)
    expect(panel.hasAttribute('data-ag-hs-anim')).toBe(false)
    window.localStorage.setItem(homeExpand.EXPAND_STORAGE_KEY, '1')
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: homeExpand.EXPAND_STORAGE_KEY, storageArea: window.sessionStorage })) })
    expect(panel.hasAttribute('data-expanded')).toBe(false)
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: null, storageArea: window.localStorage })) })
    expect(panel.getAttribute('data-expanded')).toBe('1')
    view.unmount()
    act(() => { vi.advanceTimersByTime(1000) })
    expect((panel as HTMLElement).style.willChange).toBe('')
  })
})
