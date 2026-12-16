// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HomeStudioPanel } from '../src/theme/client/ui/HomeStudioPanel.tsx'
import type { UsageCollectorSnapshot } from '../src/theme/client/runtime/usage-collector.ts'
import type { SessionDailyModelRollup } from '../src/theme/client/runtime/usage-core.ts'
import { translatePrism, type PrismLocaleCode } from '../src/theme/shared/i18n.ts'
import homeExpand from '../src/theme/client/runtime/upstream-home-expand.cjs'

// Quota windows are checked against the real wall clock in normal renders.
// Keep the shared fixture anchored to the current run so it does not expire
// when the suite is run on a later date.
const NOW = Date.now()
const empty: UsageCollectorSnapshot = { records: [], activeCwd: '', loading: false, quotaLoading: false, quotaSnapshot: null, lastUpdatedAt: 0 }
const live: UsageCollectorSnapshot = { ...empty, quotaSnapshot: { updatedAt: NOW, groups: [
  { id: 'native', name: 'Native pool', fiveHour: { remaining: .35, resetAt: NOW + 3_600_000 }, weekly: { remaining: .15, resetAt: NOW + 2 * 86_400_000 } },
  { id: 'unknown', name: 'Unknown pool', fiveHour: { expired: true, resetAt: NOW - 1 } },
  { id: 'disabled', name: 'Disabled pool', fiveHour: { remaining: .8, available: false } },
  { id: 'bounded', name: 'Boundary pool', fiveHour: { remaining: 1 }, weekly: { remaining: 0, resetAt: NOW - 1 } },
] } }

afterEach(() => {
  cleanup(); window.localStorage.clear(); window.sessionStorage.clear()
  for (const attr of ['data-ag-cs-motion', 'data-ag-cs-perf-mode', 'data-ag-cs-battery-saving', 'data-ag-cs-ignore-rm']) document.documentElement.removeAttribute(attr)
  vi.restoreAllMocks(); vi.useRealTimers()
})
function expanded(snapshot = live, refreshQuotas?: (force?: boolean) => Promise<void>, localeCode: PrismLocaleCode = 'en') {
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
    expect(view.container.querySelector('[data-prism-quota-card="bounded"] [data-win="weekly"]')?.getAttribute('data-warn')).toBe('2')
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

  it('retains stale quota cards and timestamp, exposes retry errors, and keeps Quotas isolated from usage freshness', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    const firstAttempt = Promise.withResolvers<void>()
    let attempts = 0
    const refresh = vi.fn((_force?: boolean) => {
      attempts += 1
      return attempts === 1 ? firstAttempt.promise : Promise.resolve()
    })
    const stale: UsageCollectorSnapshot = {
      ...empty,
      freshness: 'offline',
      error: 'RPC offline',
      persistenceError: 'storage denied',
      quotaFreshness: 'stale',
      quotaError: 'GetUserStatus timeout',
      quotaSnapshot: live.quotaSnapshot,
    }
    const view = expanded(stale, refresh)
    const region = view.getByRole('region', { name: 'Quotas' })
    const quota = region.querySelector<HTMLElement>('[data-prism-home-quota-freshness="stale"]')!
    expect(quota.getAttribute('data-prism-quota-stale')).toBe('1')
    expect(quota.getAttribute('data-prism-home-quota-updated-at')).toBe(String(NOW))
    expect(quota.querySelectorAll('[data-prism-quota-card]')).toHaveLength(2)
    expect(within(region).getByRole('alert').textContent).toContain('GetUserStatus timeout')
    const retry = within(region).getByRole('button', { name: 'Refresh', exact: true }) as HTMLButtonElement
    expect(retry.hasAttribute('data-prism-home-quota-retry')).toBe(true)
    expect(refresh).not.toHaveBeenCalled()

    fireEvent.click(retry)
    expect(retry.disabled).toBe(true)
    await act(async () => { firstAttempt.reject(new Error('still offline')); await Promise.resolve() })
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(retry.disabled).toBe(false)
    expect(within(region).getByRole('alert').textContent).toContain('GetUserStatus timeout')

    fireEvent.click(retry)
    await act(async () => { await Promise.resolve() })
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(view.container.querySelector('[data-prism-home-freshness="offline"]')).not.toBeNull()
    expect(view.container.querySelector('[data-prism-home-persistence="failed"]')).not.toBeNull()
    expect(view.container.querySelector('[data-prism-home-quota-side] [data-prism-home-quota-freshness="stale"]')).not.toBeNull()

    const recovered = { ...stale, quotaFreshness: 'live' as const, quotaError: null }
    view.rerender(<HomeStudioPanel snapshot={recovered} localeCode="en" motionLevel="off" refreshQuotas={refresh} />)
    expect(view.container.querySelector('[data-prism-home-quota-freshness="live"]')).not.toBeNull()
    expect(view.queryByRole('alert')).toBeNull()
    expect(view.container.querySelector('[data-prism-home-quota-retry]')).toBeNull()
    fireEvent.click(view.getByRole('tab', { name: 'Quotas' }))
    await act(async () => { await Promise.resolve() })
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(view.container.querySelector('[data-prism-home-freshness]')).toBeNull()
    expect(view.container.querySelector('[data-prism-home-persistence]')).toBeNull()
    expect(view.container.querySelectorAll('[data-prism-quota-card]')).toHaveLength(2)
  })

  it('warms stale quotas only on quota demand and respects the 20 second demand cooldown', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    const refresh = vi.fn(async (_force?: boolean) => {})
    const stale = { ...live, quotaFreshness: 'stale' as const, quotaError: 'offline' }
    const view = expanded(stale, refresh)
    expect(refresh).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(view.getByRole('tab', { name: 'Quotas' }))
      await Promise.resolve()
    })
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(refresh.mock.calls[0]?.[0]).toBe(false)

    await act(async () => {
      fireEvent.click(view.getByRole('tab', { name: 'Overview' }))
      fireEvent.click(view.getByRole('tab', { name: 'Quotas' }))
      await Promise.resolve()
    })
    expect(refresh).toHaveBeenCalledTimes(1)

    act(() => { vi.advanceTimersByTime(20_000) })
    await act(async () => {
      fireEvent.click(view.getByRole('tab', { name: 'Overview' }))
      fireEvent.click(view.getByRole('tab', { name: 'Quotas' }))
      await Promise.resolve()
    })
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('recomputes the reset ETA with a fake clock without inventing remaining quota', () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    const refresh = vi.fn(async (_force?: boolean) => {})
    const resetSoon: UsageCollectorSnapshot = {
      ...empty,
      quotaFreshness: 'live',
      quotaSnapshot: {
        updatedAt: NOW,
        groups: [{
          id: 'native',
          name: 'Native',
          fiveHour: { remaining: .35, resetAt: NOW + 1_000 },
          weekly: { remaining: .15, resetAt: NOW + 2 * 86_400_000 },
        }],
      },
    }
    const view = expanded(resetSoon, refresh)
    const side = () => view.container.querySelector<HTMLElement>('[data-prism-home-quota-side]')!
    const fiveHour = () => side().querySelector<HTMLElement>('[data-win="5h"]')!
    const weekly = () => side().querySelector<HTMLElement>('[data-win="weekly"]')!
    expect(fiveHour().querySelector('[data-prism-quota-reset]')).not.toBeNull()
    expect(fiveHour().querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('35')
    expect(fiveHour().textContent).toContain('Remaining 35%')
    expect(weekly().querySelector('[data-prism-quota-reset]')).not.toBeNull()

    act(() => { vi.advanceTimersByTime(1_001) })
    expect(fiveHour().querySelector('[data-prism-quota-reset]')).toBeNull()
    expect(fiveHour().querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('35')
    expect(fiveHour().textContent).toContain('Remaining 35%')
    expect(weekly().querySelector('[data-prism-quota-reset]')).not.toBeNull()
    expect(refresh).not.toHaveBeenCalled()

    const refreshed: UsageCollectorSnapshot = {
      ...resetSoon,
      quotaSnapshot: {
        updatedAt: NOW + 30_000,
        groups: [{
          id: 'native',
          name: 'Native',
          fiveHour: { remaining: .6, resetAt: NOW + 5 * 3_600_000 },
          weekly: { remaining: .15, resetAt: NOW + 2 * 86_400_000 },
        }],
      },
    }
    view.rerender(<HomeStudioPanel snapshot={refreshed} localeCode="en" motionLevel="off" refreshQuotas={refresh} />)
    expect(fiveHour().querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('60')
    expect(fiveHour().textContent).toContain('Remaining 60%')
    expect(fiveHour().querySelector('[data-prism-quota-reset]')).not.toBeNull()
    expect(refresh).not.toHaveBeenCalled()
  })

  it.each([
    ['zh-CN', '上次已知配额', '配额连接离线'],
    ['zh-TW', '上次已知配額', '配額連線離線'],
    ['en', 'last known quota', 'Quota connection offline'],
    ['ja', '最後に確認できたクォータ', 'クォータ接続がオフライン'],
    ['ko', '마지막으로 확인된 할당량', '할당량 연결이 오프라인'],
    ['es', 'última cuota conocida', 'Conexión de cuotas sin conexión'],
    ['fr', 'Dernier quota connu', 'Connexion des quotas hors ligne'],
    ['de', 'Zuletzt bekanntes Kontingent', 'Kontingentverbindung offline'],
    ['tr', 'Bilinen son kota', 'Kota bağlantısı çevrimdışı'],
  ] as const)('renders retained stale and offline quota states with localized retry UI in %s', (locale, staleText, offlineText) => {
    const refresh = vi.fn(async (_force?: boolean) => {})
    const offline: UsageCollectorSnapshot = {
      ...empty, quotaFreshness: 'offline', quotaError: 'quota service unavailable',
    }
    const view = expanded(offline, refresh, locale as PrismLocaleCode)
    const offlineSide = view.container.querySelector<HTMLElement>('[data-prism-home-quota-side]')!
    expect(offlineSide.querySelector('[data-prism-home-quota-freshness="offline"]')).not.toBeNull()
    expect(offlineSide.querySelector('[data-prism-home-quota-error="true"]')?.textContent).toContain(offlineText)
    expect(within(offlineSide).getByRole('alert').textContent).toContain('quota service unavailable')
    const retry = offlineSide.querySelector<HTMLButtonElement>('[data-ag-hs-sync]')!
    expect(retry.textContent).toBe(translatePrism(locale as PrismLocaleCode, 'homeQuotaRefresh'))
    expect(retry.hasAttribute('data-prism-home-quota-retry')).toBe(true)
    expect(refresh).not.toHaveBeenCalled()

    const stale: UsageCollectorSnapshot = {
      ...live, quotaFreshness: 'stale', quotaError: 'quota timeout',
    }
    view.rerender(<HomeStudioPanel snapshot={stale} localeCode={locale as PrismLocaleCode} motionLevel="off" refreshQuotas={refresh} />)
    const staleSide = view.container.querySelector<HTMLElement>('[data-prism-home-quota-side]')!
    const staleStatus = staleSide.querySelector<HTMLElement>('[data-prism-home-quota-freshness="stale"]')!
    expect(staleStatus.querySelector('[data-prism-home-quota-error="true"]')?.textContent).toContain(staleText)
    expect(within(staleStatus).getByRole('alert').textContent).toContain('quota timeout')
    expect(staleStatus.querySelectorAll('[data-prism-quota-card]').length).toBeGreaterThan(0)
    expect(within(staleSide).getByRole('button', { name: translatePrism(locale as PrismLocaleCode, 'homeQuotaRefresh'), exact: true })).toBeTruthy()
    expect(refresh).not.toHaveBeenCalled()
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

  it('shows partial and undated usage notices on usage tabs in all locales and keeps Quotas isolated', () => {
    const partialRecord: SessionDailyModelRollup = {
      sessionId: 'native', updatedAt: NOW, cwd: 'C:/Native', subagent: false, parentSessionId: '',
      calls: 1, hasModelDetail: true, historySeq: 1, historyVersion: 3,
      days: { '2026-12-12': {
        input: 60, output: 10, cacheRead: 40, cacheWrite: 0, missingCacheInput: 0,
        partial: 1, total: 110, calls: 1, hours: new Array(24).fill(0),
        models: { native: { input: 60, output: 10, cacheRead: 40, cacheWrite: 0,
          missingCacheInput: 0, total: 110, calls: 1 } },
      } },
    }
    const undated: SessionDailyModelRollup = {
      sessionId: 'undated', updatedAt: 0, cwd: '', subagent: false, parentSessionId: '',
      calls: 0, hasModelDetail: false, days: {}, usageObservation: { tokens: 12, complete: true },
    }
    const snapshot: UsageCollectorSnapshot = { ...live, records: [partialRecord, undated] }
    const view = expanded(snapshot)
    const partial = view.container.querySelector('[data-prism-home-usage-partial="true"]')!
    expect(partial.getAttribute('data-prism-home-partial-sessions')).toBe('1')
    expect(partial.textContent).toContain('Some usage is incomplete')
    const unknown = view.container.querySelector('[data-prism-home-usage-unknown="true"]')!
    expect(unknown.getAttribute('data-prism-home-unknown-tokens')).toBe('12')
    expect(unknown.textContent).toContain('no usable date')
    expect(view.container.textContent).toContain('122')

    view.rerender(<HomeStudioPanel snapshot={snapshot} localeCode="zh-CN" motionLevel="off" />)
    expect(view.container.querySelector('[data-prism-home-usage-partial]')?.textContent).toContain('部分用量统计不完整')
    expect(view.container.querySelector('[data-prism-home-usage-unknown]')?.textContent).toContain('没有可用日期')

    fireEvent.click(view.getByRole('tab', { name: '配额' }))
    expect(view.container.querySelector('[data-prism-home-usage-partial]')).toBeNull()
    expect(view.container.querySelector('[data-prism-home-usage-unknown]')).toBeNull()
    expect(view.container.querySelectorAll('[data-prism-quota-card]')).toHaveLength(2)
  })

  it('sanitizes usage, persistence and quota errors before showing them as text or titles', () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    const secret = 'sk-live-secret-1234567890'
    const stack = 'Error: upstream denied at handler (C:\\Users\\private\\secret.ts:42:7)'
    const snapshot: UsageCollectorSnapshot = {
      ...live,
      freshness: 'offline',
      error: `Bearer abc.def.ghi failed with ${secret}\n${stack}`,
      persistenceError: `write failed sk-cache-secret-123456 ${secret}`,
      quotaFreshness: 'stale',
      quotaError: `quota rejected Bearer quota-token ${secret}`,
    }
    const view = expanded(snapshot)
    const markup = view.container.innerHTML
    expect(markup).not.toContain(secret)
    expect(markup).not.toContain('abc.def.ghi')
    expect(markup).not.toContain('quota-token')
    expect(markup).not.toContain('C:\\Users\\private')
    expect(markup).not.toContain('secret.ts:42')
    const freshness = view.container.querySelector<HTMLElement>('[data-prism-home-freshness="offline"]')!
    expect(freshness.title).toContain('***')
    expect(freshness.textContent).toContain('Offline')
    const persistence = view.container.querySelector<HTMLElement>('[data-prism-home-persistence="failed"]')!
    expect(persistence.title).toContain('***')
    fireEvent.click(view.getByRole('tab', { name: 'Quotas' }))
    const quota = view.container.querySelector<HTMLElement>('[data-prism-home-quota-error="true"]')!
    expect(quota.title).toContain('***')
    expect(quota.textContent).toContain('Showing last known quota')
    expect(quota.textContent).toContain('***')
    expect(quota.textContent).not.toContain(secret)
  })
})
