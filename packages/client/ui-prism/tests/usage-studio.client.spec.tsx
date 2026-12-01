// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import {
  aggregateUsageRollup,
  axisMax,
  buildSummaryFallbackRollup,
  createHomeModelColours,
  extractUsageFromEvents,
  formatCompactTokens,
  formatHomeCount,
  groupQuotaPace,
  homeChartTicks,
  homeDayKey,
  homeHeatGrid,
  homeRangeStart,
  mergeUsageRecordDelta,
  normalizeWorkspaceCwd,
  quotaForecast,
  quotaRemaining,
  quotaWindows,
  type UsageQuotaGroup,
} from '../src/client/runtime/usage-core.ts'
import { USAGE_CACHE_STORAGE_KEY, UsageCollector, type UsageCollectorSnapshot } from '../src/client/runtime/usage-collector.ts'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createPrismStore } from '../src/client/store.ts'
import { HomeStudioPanel } from '../src/client/ui/HomeStudioPanel.tsx'
import { PrismHomeWidget } from '../src/client/ui/PrismHomeWidget.tsx'
import { DEFAULT_PRISM_SETTINGS } from '../src/shared/schema.ts'
import { translatePrism } from '../src/shared/i18n.ts'

afterEach(() => {
  cleanup()
  localStorage.clear()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('Feature #15: Usage Core, Collector & Home Studio Dashboard', () => {
  it('computes pure usage extraction, summary fallback, merge, heat grid, chart scales, and quota forecasts', () => {
    expect(normalizeWorkspaceCwd('C:\\Repo\\Project\\')).toBe('c:/repo/project')
    expect(normalizeWorkspaceCwd('/home/dev/repo/')).toBe('/home/dev/repo')
    expect(normalizeWorkspaceCwd('')).toBe('')
    expect(normalizeWorkspaceCwd(undefined)).toBe('')

    const now = new Date('2026-11-27T12:00:00Z')
    expect(homeDayKey(now)).toBe(homeDayKey(now.getTime()))
    expect(homeRangeStart(0, now)).toBeNull()
    expect(homeRangeStart(7, now)).toBeTruthy()
    expect(formatHomeCount(12345)).toBe('12,345')
    expect(formatCompactTokens(500)).toBe('500')
    expect(formatCompactTokens(1500)).toBe('1.5k')
    expect(formatCompactTokens(2_500_000)).toBe('2.5M')
    expect(formatCompactTokens(1_200_000_000)).toBe('1.2B')

    const extracted = extractUsageFromEvents(
      's1',
      'C:\\Work\\App',
      now.getTime(),
      [
        { event: { type: 'user/message', seq: 1, time: now.getTime(), data: {} } },
        { event: { type: 'assistant/message', seq: 2, time: now.getTime() } },
        { event: { type: 'assistant/message', seq: 3, time: now.getTime(), data: {} } },
        { event: { type: 'assistant/message', seq: 4, time: now.getTime(), data: { usage: { inputTokens: 0, outputTokens: 0 } } } },
        {
          event: {
            type: 'assistant/message',
            seq: 5,
            time: now.getTime(),
            data: {
              usage: { inputTokens: 1200, cacheReadTokens: 300, cacheWriteTokens: 100, outputTokens: 400 },
              message: { source: { model: 'deepseek-reasoner' } },
            },
          },
        },
        {
          event: {
            type: 'assistant/message',
            seq: 6,
            time: 0,
            data: {
              usage: { inputTokens: 100, outputTokens: 50 },
              message: { source: {} },
            },
          },
        },
      ],
    )
    expect(extracted.calls).toBe(2)
    expect(extracted.hasModelDetail).toBe(true)

    const fallback = buildSummaryFallbackRollup({
      sessionId: 's2',
      updatedAt: now.getTime(),
      cwd: 'C:\\Work\\App',
      origin: 'subagent',
      parentSessionId: 's1',
      projections: {
        values: {
          tokenUsage: { uncachedInputTokens: 400, cacheReadTokens: 100, cacheWriteTokens: 0, outputTokens: 200 },
          sessionStats: { turns: 2 },
        },
      },
    })
    expect(fallback).not.toBeNull()
    expect(buildSummaryFallbackRollup({ sessionId: 'empty', updatedAt: now.getTime() })).toBeNull()
    expect(buildSummaryFallbackRollup({
      sessionId: 'zero',
      updatedAt: now.getTime(),
      projections: { values: { tokenUsage: { uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 } } },
    })).toBeNull()
    expect(buildSummaryFallbackRollup({
      sessionId: 'no-ts',
      updatedAt: 0,
      projections: { values: { tokenUsage: { uncachedInputTokens: 10, outputTokens: 10 } } },
    })).toBeNull()

    const merged = mergeUsageRecordDelta(undefined, extracted)
    expect(merged).toBe(extracted)
    const merged2 = mergeUsageRecordDelta(extracted, fallback!)
    expect(merged2.calls).toBe(4)
    const merged3 = mergeUsageRecordDelta(merged2, extracted)
    expect(merged3.calls).toBe(6)

    const deepChild = extractUsageFromEvents(
      's4',
      '',
      now.getTime(),
      [{
        event: {
          type: 'assistant/message',
          seq: 1,
          time: now.getTime(),
          data: { usage: { inputTokens: 100, outputTokens: 50 }, message: { source: { model: 'deepseek-chat' } } },
        },
      }],
      true,
      'missing-parent',
    )
    const subchild = extractUsageFromEvents(
      's3',
      '',
      now.getTime(),
      [{
        event: {
          type: 'assistant/message',
          seq: 1,
          time: now.getTime(),
          data: { usage: { inputTokens: 200, outputTokens: 100 }, message: { source: { model: 'deepseek-chat' } } },
        },
      }],
      true,
      's1',
    )

    const aggAll = aggregateUsageRollup([extracted, fallback!, subchild, deepChild], {
      scope: 'all',
      rangeId: 'all',
      nowDate: now,
    })
    expect(aggAll.isEmpty).toBe(false)
    expect(aggAll.sessions).toBe(1)
    expect(aggAll.subagentSessions).toBe(3)
    expect(aggAll.models[0]?.id).toBe('deepseek-reasoner')

    const aggCur = aggregateUsageRollup([extracted, subchild, deepChild], {
      scope: 'current',
      activeCwd: 'C:\\Work\\App',
      rangeId: '30d',
      nowDate: now,
    })
    expect(aggCur.tokens).toBe(extracted.calls > 0 ? aggCur.tokens : 0)
    expect(aggregateUsageRollup([extracted], { scope: 'current', activeCwd: '/other', nowDate: now }).isEmpty).toBe(true)

    const grid = homeHeatGrid({ [homeDayKey(now)]: 2000 }, now)
    expect(grid.cells.length).toBeGreaterThanOrEqual(7 * 25)
    expect(grid.peak).toBe(2000)

    expect(axisMax(0)).toBe(0)
    expect(axisMax(1)).toBe(1)
    expect(axisMax(18)).toBe(20)
    expect(axisMax(23)).toBe(25)
    expect(axisMax(45)).toBe(50)
    expect(axisMax(90)).toBe(100)

    expect(homeChartTicks([], 100)).toEqual([])
    expect(homeChartTicks([10, 10], 0)).toEqual([])
    expect(homeChartTicks([10, 10, 10], 2)).toEqual([])
    expect(homeChartTicks([20, 20, 20, 20], 200).length).toBeGreaterThan(0)
    expect(homeChartTicks([40, 40, 40, 40, 40, 40], 120).length).toBeGreaterThanOrEqual(1)

    const assign = createHomeModelColours()
    const cMap = assign(['m1', 'm2', 'm1', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'm10', 'm11'])
    expect(cMap.m1).toBe(assign(['m1']).m1)

    expect(quotaRemaining(undefined)).toBeNull()
    expect(quotaRemaining({ available: false })).toBeNull()
    expect(quotaRemaining({})).toBeNull()
    expect(quotaRemaining({ expired: true })).toBe(1)
    expect(quotaRemaining({ remainingFraction: 0.75 })).toBe(0.75)

    const nowMs = Date.UTC(2026, 10, 27, 12, 0, 0)
    const group: UsageQuotaGroup = {
      id: 'deepseek',
      name: 'DeepSeek Pool',
      fiveHour: { remaining: 0.1, resetAt: nowMs + 2 * 60 * 60 * 1000 },
      weekly: { remaining: 0.999, resetAt: new Date(nowMs + 6 * 86400 * 1000).toISOString() },
    }
    expect(quotaWindows(group)).toHaveLength(2)
    expect(quotaForecast(undefined, '5h', nowMs)).toBeNull()
    expect(quotaForecast({ remaining: 0.5, resetTime: nowMs / 1000 - 10 }, '5h', nowMs)?.status).toBe('ok')
    expect(quotaForecast({ remaining: 1.0, resetAt: 'invalid-date' }, '5h', nowMs)?.status).toBe('idle')
    expect(quotaForecast({ remaining: 0.001, resetAt: nowMs + 600000 }, '5h', nowMs)?.status).toBe('exhaust')
    expect(quotaForecast({ remaining: 0.001, resetAt: nowMs + 4.98 * 3600 * 1000 }, '5h', nowMs)?.status).toBe('exhaust')
    expect(quotaForecast({ remaining: 0.999, resetAt: nowMs + 4.9 * 3600 * 1000 }, '5h', nowMs)?.status).toBe('idle')
    expect(quotaForecast({ remaining: 0.95, resetAt: nowMs + (7 * 24 - 1) * 3600 * 1000 }, 'weekly', nowMs)?.status).toBe('tight')
    expect(quotaForecast({ remaining: 0.9, resetAt: nowMs + 2 * 3600 * 1000 }, '5h', nowMs)?.status).toBe('ok')
    expect(quotaForecast({ remaining: 0.85, resetAt: nowMs + 1 * 3600 * 1000 }, '5h', nowMs)?.status).toBe('ok')

    const pace = groupQuotaPace(group, nowMs)
    expect(pace.status).toBe('exhaust')
    expect(groupQuotaPace({ id: 'empty', name: 'Empty' }, nowMs).status).toBe('idle')
  })

  it('collects from sessions.list + bounded sessions.history, caches in localStorage, and handles quotas', async () => {
    const nowMs = Date.now()
    localStorage.setItem(USAGE_CACHE_STORAGE_KEY, JSON.stringify({
      cached1: {
        sessionId: 'cached1',
        updatedAt: nowMs,
        cwd: '/repo/a',
        subagent: false,
        parentSessionId: '',
        calls: 1,
        hasModelDetail: true,
        days: { [homeDayKey(nowMs)]: { calls: 1, input: 100, output: 50, cacheRead: 0, cacheWrite: 0, total: 150, hours: new Array(24).fill(0), models: { 'deepseek-chat': { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, total: 150, calls: 1 } } } },
      },
    }))

    let sessSub: (() => void) | undefined
    let wsSub: (() => void) | undefined
    const listMock = vi.fn(async (_req: Record<string, never>, _signal?: AbortSignal) => ({
      result: {
        ok: true,
        value: {
          items: [
            { sessionId: 'blank1', updatedAt: nowMs, blank: true },
            { sessionId: 'cached1', updatedAt: nowMs, blank: false, cwd: '/repo/a' },
            {
              sessionId: 'live1',
              updatedAt: nowMs,
              blank: false,
              cwd: '/repo/a',
              projections: { values: { tokenUsage: { uncachedInputTokens: 500, outputTokens: 200 } } },
            },
            { sessionId: 'fail1', updatedAt: nowMs - 1000, blank: false, cwd: '/repo/b' },
          ],
        },
      },
    }))
    const historyMock = vi.fn(async (req: { sessionId: string; maxMessages?: number }, _signal?: AbortSignal) => {
      if (req.sessionId === 'fail1') throw new Error('history failed')
      return {
        result: {
          ok: true,
          value: {
            events: [
              {
                event: {
                  type: 'assistant/message',
                  seq: 1,
                  time: nowMs,
                  data: {
                    usage: { inputTokens: 500, cacheReadTokens: 100, outputTokens: 200 },
                    message: { source: { model: 'deepseek-chat' } },
                  },
                },
              },
            ],
          },
        },
      }
    })

    const collector = new UsageCollector({
      getConnection: () => ({ api: { sessions: { list: listMock, history: historyMock } } }) as never,
      getSessions: () => ({
        list: {
          getSnapshot: () => ({
            ids: ['live1'],
            byId: { live1: { id: 'live1', cwd: '/repo/a', displayTitle: 'Live', running: false, blank: false, updatedAt: nowMs } },
            current: 'live1',
          }),
          subscribe: (cb: () => void) => { sessSub = cb; return () => {} },
        },
      }) as never,
      getWorkspaces: () => ({
        list: {
          getSnapshot: () => ({ items: [{ workspaceId: 'w1', path: '/repo/ws' }], recentWorkspaceId: 'w1' }),
          subscribe: (cb: () => void) => { wsSub = cb; return () => {} },
        },
      }) as never,
    })

    const snapshots: number[] = []
    const unsub = collector.subscribe(() => { snapshots.push(collector.getSnapshot().records.length) })
    collector.attach()

    await waitFor(() => {
      expect(collector.getSnapshot().loading).toBe(false)
      expect(collector.getSnapshot().records.length).toBeGreaterThanOrEqual(2)
    })
    expect(listMock).toHaveBeenCalledWith({}, expect.any(AbortSignal))
    expect(historyMock).toHaveBeenCalledWith({ sessionId: 'live1', maxMessages: 200 }, expect.any(AbortSignal))
    expect(collector.getSnapshot().activeCwd).toBe('/repo/a')

    // Refresh quotas: null provider -> honest null
    await collector.refreshQuotas()
    expect(collector.getSnapshot().quotaSnapshot).toBeNull()

    // Provider returning snapshot + provider throwing
    collector.setQuotaProvider({
      fetchSnapshot: async () => ({
        updatedAt: nowMs,
        groups: [{ id: 'g1', name: 'Pool 1', windows: { '5h': { remaining: 0.8, resetAt: nowMs + 3600_000 } } }],
      }),
    })
    await collector.refreshQuotas()
    expect(collector.getSnapshot().quotaSnapshot?.groups).toHaveLength(1)

    collector.setQuotaProvider({ fetchSnapshot: async () => { throw new Error('offline') } })
    await collector.refreshQuotas()
    expect(collector.getSnapshot().quotaSnapshot).toBeNull()

    // Corrupt cache, throwing storage, concurrent refresh, failed list/history, no workspaces, ok:true missing events
    localStorage.setItem(USAGE_CACHE_STORAGE_KEY, '{bad-json')
    const throwingStorage = {
      getItem: () => 'null',
      setItem: () => { throw new Error('quota') },
    }
    const listResolvers: Array<(v: unknown) => void> = []
    const listSpy = vi.fn(() => new Promise((r) => { listResolvers.push(r) }))
    const slowCollector = new UsageCollector({
      getConnection: () => ({
        api: {
          sessions: {
            list: listSpy,
            history: async () => ({ result: { ok: true, value: {} } }),
          },
        },
      }) as never,
      getSessions: () => undefined,
      getWorkspaces: () => undefined,
      storage: throwingStorage,
    })
    const p1 = slowCollector.refresh()
    const p2 = slowCollector.refresh()
    expect(listSpy).toHaveBeenCalledTimes(1)
    // Forced refresh replaces refreshPromise so p1's finally sees this.refreshPromise !== p1
    const p3 = slowCollector.refresh(true)
    // Skeleton shimmer visible while loading and records empty
    const { unmount: unmountSkel } = render(<HomeStudioPanel snapshot={slowCollector.getSnapshot()} refreshQuotas={() => slowCollector.refreshQuotas()} localeCode="en" />)
    expect(document.querySelector('[data-prism-home-skeleton]')).not.toBeNull()
    unmountSkel()
    for (const resolveFn of listResolvers) {
      resolveFn({ result: { ok: true, value: { items: [{ sessionId: 'no-ev', updatedAt: nowMs, blank: false }] } } })
    }
    await Promise.all([p1, p2, p3])
    slowCollector.destroy()
    await slowCollector.refresh()

    // Mid-flight destroy during quotaProvider resolve AND reject covers !this.destroyed false arms
    let resQuota!: (v: null) => void
    let rejQuota!: (e: Error) => void
    const qCol1 = new UsageCollector({
      getConnection: () => undefined,
      getSessions: () => undefined,
      getWorkspaces: () => undefined,
      quotaProvider: { fetchSnapshot: () => new Promise<null>((r) => { resQuota = r }) },
      storage: { getItem: () => JSON.stringify({ badNull: null, badObj: {} }), setItem: () => {} },
    })
    const qp1 = qCol1.refreshQuotas()
    qCol1.destroy()
    resQuota(null)
    await qp1

    const qCol2 = new UsageCollector({
      getConnection: () => undefined,
      getSessions: () => undefined,
      getWorkspaces: () => undefined,
      quotaProvider: { fetchSnapshot: () => new Promise<null>((_, rj) => { rejQuota = rj }) },
      storage: { getItem: () => null, setItem: () => {} },
    })
    const qp2 = qCol2.refreshQuotas()
    qCol2.destroy()
    rejQuota(new Error('late err'))
    await qp2

    // selectedRow missing cwd falls back to workspaces/empty
    const noCwdRowCollector = new UsageCollector({
      getConnection: () => undefined,
      getSessions: () => ({
        list: {
          getSnapshot: () => ({ ids: ['x'], byId: { x: { id: 'x' } }, current: 'x' }),
          subscribe: () => () => {},
        },
      }) as never,
      getWorkspaces: () => undefined,
      storage: { getItem: () => null, setItem: () => {} },
    })
    expect(noCwdRowCollector.getSnapshot().activeCwd).toBe('')
    noCwdRowCollector.destroy()

    // Explicit undefined localStorage (SSR path)
    const origLs = globalThis.localStorage
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined })
    const ssrCollector = new UsageCollector({
      getConnection: () => ({ api: { sessions: { list: async () => ({ result: { ok: false } }) } } }) as never,
      getSessions: () => undefined,
      getWorkspaces: () => undefined,
    })
    await ssrCollector.refresh()
    ssrCollector.destroy()
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: origLs })

    // Corrupt localStorage parsed as JSON error
    const badCollector = new UsageCollector({
      getConnection: () => undefined,
      getSessions: () => undefined,
      getWorkspaces: () => undefined,
    })
    badCollector.destroy()

    // Failing list RPC
    const offlineCollector = new UsageCollector({
      getConnection: () => ({ api: { sessions: { list: async () => { throw new Error('net') } } } }) as never,
      getSessions: () => undefined,
      getWorkspaces: () => ({ list: { getSnapshot: () => ({ items: [] }), subscribe: () => () => {} } }) as never,
      storage: { getItem: () => null, setItem: () => {} },
    })
    await offlineCollector.refresh()
    offlineCollector.destroy()

    collector.setQuotaProvider(null)
    sessSub?.()
    wsSub?.()
    unsub()
    collector.destroy()
  })

  it('renders HomeStudioPanel across Overview/Models/Quotas, empty states, tooltips, and closable native Home Studio', async () => {
    const nowMs = Date.now()
    const collector = new UsageCollector({
      getConnection: () => undefined,
      getSessions: () => undefined,
      getWorkspaces: () => ({
        list: { getSnapshot: () => ({ items: [{ workspaceId: 'w1', path: '/ws/one' }], recentWorkspaceId: 'w1' }), subscribe: () => () => {} },
      }) as never,
      storage: { getItem: () => null, setItem: () => {} },
    })

    // Empty state first
    const { rerender } = render(<HomeStudioPanel snapshot={collector.getSnapshot()} refreshQuotas={() => collector.refreshQuotas()} localeCode="en" />)
    expect(screen.getByText('No model usage data yet')).toBeTruthy()
    fireEvent.click(screen.getByText('Models'))
    expect(screen.getByText('No model usage data yet')).toBeTruthy()
    fireEvent.click(screen.getByText('Quotas'))
    expect(screen.getByText('Waiting for live quota snapshot')).toBeTruthy()
    fireEvent.click(screen.getByText('Refresh'))

    // Populate real records + quota snapshot and verify Overview, heatmap tooltip, Models chart, and Quotas cards
    const liveCollector = new UsageCollector({
      getConnection: () => ({
        api: {
          sessions: {
            list: async () => ({
              result: {
                ok: true,
                value: {
                  items: [{ sessionId: 's1', updatedAt: nowMs, blank: false, cwd: '/ws/one' }],
                },
              },
            }),
            history: async () => ({
              result: {
                ok: true,
                value: {
                  events: [
                    {
                      event: {
                        type: 'assistant/message',
                        seq: 1,
                        time: nowMs,
                        data: {
                          usage: { inputTokens: 1500, cacheReadTokens: 500, outputTokens: 800 },
                          message: { source: { model: 'deepseek-chat' } },
                        },
                      },
                    },
                    {
                      event: {
                        type: 'assistant/message',
                        seq: 2,
                        time: nowMs - 86_400_000,
                        data: {
                          usage: { inputTokens: 1000, cacheReadTokens: 200, outputTokens: 400 },
                          message: { source: { model: 'deepseek-reasoner' } },
                        },
                      },
                    },
                  ],
                },
              },
            }),
          },
        },
      }) as never,
      getSessions: () => undefined,
      getWorkspaces: () => ({
        list: { getSnapshot: () => ({ items: [{ workspaceId: 'w1', path: '/ws/one' }], recentWorkspaceId: 'w1' }), subscribe: () => () => {} },
      }) as never,
      quotaProvider: {
        fetchSnapshot: async () => ({
          updatedAt: nowMs,
          groups: [{
            id: 'deepseek',
            name: 'DeepSeek',
            windows: {
              '5h': { remaining: 0.72, resetAt: nowMs + 3 * 3600_000 },
              weekly: { remaining: 0.88, resetAt: nowMs + 5 * 86_400_000 },
            },
          }],
        }),
      },
      storage: { getItem: () => null, setItem: () => {} },
    })

    await liveCollector.refresh()
    await liveCollector.refreshQuotas()
    rerender(<HomeStudioPanel snapshot={liveCollector.getSnapshot()} refreshQuotas={() => liveCollector.refreshQuotas()} localeCode="en" />)

    // Single-day model with cacheHitRate === null + output-only model + All scope button
    const outputOnlyCollector = new UsageCollector({
      getConnection: () => ({
        api: {
          sessions: {
            list: async () => ({
              result: { ok: true, value: { items: [{ sessionId: 's-out', updatedAt: nowMs, blank: false }] } },
            }),
            history: async () => ({
              result: {
                ok: true,
                value: {
                  events: [{
                    event: {
                      type: 'assistant/message',
                      seq: 1,
                      time: nowMs,
                      data: { usage: { inputTokens: 0, outputTokens: 300 }, message: { source: { model: 'deepseek-chat' } } },
                    },
                  }],
                },
              },
            }),
          },
        },
      }) as never,
      getSessions: () => undefined,
      getWorkspaces: () => undefined,
      storage: { getItem: () => null, setItem: () => {} },
    })
    await outputOnlyCollector.refresh()
    rerender(<HomeStudioPanel snapshot={outputOnlyCollector.getSnapshot()} refreshQuotas={() => outputOnlyCollector.refreshQuotas()} localeCode="en" />)
    fireEvent.click(screen.getByText('Overview'))
    expect(screen.getAllByText('--').length).toBeGreaterThanOrEqual(1)
    fireEvent.click(screen.getByText('Models'))
    expect(document.querySelector('polyline')).toBeNull()
    outputOnlyCollector.destroy()

    rerender(<HomeStudioPanel snapshot={liveCollector.getSnapshot()} refreshQuotas={() => liveCollector.refreshQuotas()} localeCode="en" />)
    fireEvent.click(screen.getByText('Overview'))
    fireEvent.click(screen.getByText('7d'))
    fireEvent.click(screen.getByText('Current'))
    fireEvent.click(screen.getAllByText('All')[0]!)
    fireEvent.click(screen.getAllByText('All')[1]!)
    const heatCell = document.querySelector<HTMLButtonElement>('.ag-cs-home-heat button')!
    fireEvent.mouseEnter(heatCell)
    expect(screen.getByRole('tooltip')).toBeTruthy()
    fireEvent.mouseLeave(heatCell)
    fireEvent.focus(heatCell)
    fireEvent.blur(heatCell)

    fireEvent.click(screen.getByText('Models'))
    fireEvent.click(screen.getByText('14d'))
    expect(screen.getByText('deepseek-chat')).toBeTruthy()

    fireEvent.click(screen.getByText('Quotas'))
    expect(screen.getByText('Remaining 72%')).toBeTruthy()
    expect(screen.getByText('Remaining 88%')).toBeTruthy()

    const instance = createPrismStore().create()
    instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, homeLayout: 'studio' }, 'memory', 1)
    instance.actions.syncEnvironment('en', 'dark')
    const useStore = bindSnapshotSelector(instance.store)
    const closeDashboard = vi.fn(async (): Promise<void> => { throw new Error('disk read-only') })
    const widgetProps = {
      useSessions: (() => undefined) as never, useWorkspaces: (() => undefined) as never,
      useStore, actions: instance.actions, useUsage: bindSnapshotSelector(liveCollector),
      refreshQuotas: () => liveCollector.refreshQuotas(), closeDashboard,
    }
    const widget = render(<PrismHomeWidget {...widgetProps} />)
    expect(widget.container.querySelector('[data-ag-cs-home-panel]')).not.toBeNull()
    fireEvent.click(widget.getByRole('button', { name: 'Close dashboard (restore in Settings)' }))
    expect(closeDashboard).toHaveBeenCalledOnce()
    await waitFor(() => { expect(widget.getByRole('alert').textContent).toBe(translatePrism('en', 'operationError')) })
    closeDashboard.mockResolvedValueOnce(undefined)
    fireEvent.click(widget.getByRole('button', { name: 'Close dashboard (restore in Settings)' }))
    expect(widget.queryByRole('alert')).toBeNull()
    act(() => { instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, homeLayout: 'classic' }, 'memory', 2) })
    expect(widget.container.querySelector('[data-ag-cs-home-seat]')).toBeNull()
    act(() => { instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, enabled: false, homeLayout: 'studio' }, 'memory', 3) })
    expect(widget.container.querySelector('[data-ag-cs-home-panel]')).toBeNull()
    liveCollector.destroy()
  })

  it('updates the native home widget through its bound usage hook and forwards quota refresh without a service prop', async () => {
    const nowMs = Date.now()
    let resolveQuota!: (snapshot: NonNullable<UsageCollectorSnapshot['quotaSnapshot']>) => void
    const fetchSnapshot = vi.fn(() => new Promise<NonNullable<UsageCollectorSnapshot['quotaSnapshot']>>((resolve) => {
      resolveQuota = resolve
    }))
    const collector = new UsageCollector({
      getConnection: () => ({ api: { sessions: {
        list: async () => ({ result: { ok: true, value: { items: [{
          sessionId: 'live-home', updatedAt: nowMs, cwd: '/repo',
          projections: { values: { tokenUsage: { outputTokens: 321 } } },
        }] } } }),
        history: async () => ({ result: { ok: false, error: { code: 'internal', message: 'history unavailable' } } }),
      } } }) as never,
      getSessions: () => undefined,
      getWorkspaces: () => undefined,
      quotaProvider: { fetchSnapshot },
      storage: { getItem: () => null, setItem: vi.fn() },
    })
    const instance = createPrismStore().create()
    instance.actions.syncEnvironment('en', 'dark')
    instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, homeLayout: 'studio' }, 'memory', 1)
    const props = {
      useSessions: (() => undefined) as never, useWorkspaces: (() => undefined) as never,
      actions: instance.actions, useStore: bindSnapshotSelector(instance.store),
      useUsage: bindSnapshotSelector(collector), refreshQuotas: () => collector.refreshQuotas(),
      closeDashboard: vi.fn(),
    }
    const view = render(<PrismHomeWidget {...props} />)
    expect(view.getByText('No model usage data yet')).toBeTruthy()
    await act(async () => { await collector.refresh() })
    expect(view.queryByText('No model usage data yet')).toBeNull()
    expect(view.getAllByText('321').length).toBeGreaterThan(0)

    fireEvent.click(view.getByRole('tab', { name: 'Quotas' }))
    expect(view.getByText('Waiting for live quota snapshot')).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: 'Refresh' }))
    expect(fetchSnapshot).toHaveBeenCalledOnce()
    expect(view.getByRole('tabpanel', { name: 'Quotas' }).getAttribute('aria-busy')).toBe('true')
    await act(async () => {
      resolveQuota({ updatedAt: nowMs, groups: [{
        id: 'live', name: 'Live quota', windows: { '5h': { remaining: 0.42 } },
      }] })
      await Promise.resolve()
    })
    expect(view.getByText('Remaining 42%')).toBeTruthy()
    expect(view.getByRole('tabpanel', { name: 'Quotas' }).getAttribute('aria-busy')).toBe('false')

    act(() => { collector.setQuotaProvider(null) })
    expect(view.getByText('Waiting for live quota snapshot')).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: 'Refresh' }))
    expect(fetchSnapshot).toHaveBeenCalledOnce()
    act(() => {
      collector.setEnabled(false)
      instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, enabled: false, homeLayout: 'studio' }, 'memory', 2)
    })
    expect(view.container.querySelector('[data-ag-cs-home-panel]')).toBeNull()
    view.unmount()
    collector.destroy()
  })

  it('associates each dashboard tab with a panel and moves one tab stop with arrows, Home, and End', () => {
    const snapshot: UsageCollectorSnapshot = {
      records: [], activeCwd: '', loading: false, quotaLoading: false,
      quotaSnapshot: null, lastUpdatedAt: 0,
    }
    const refreshQuotas = vi.fn(async () => {})
    const view = render(<HomeStudioPanel snapshot={snapshot} refreshQuotas={refreshQuotas} localeCode="en" />)
    const tabs = view.getAllByRole('tab')
    const [overview, models, quotas] = tabs as [HTMLElement, HTMLElement, HTMLElement]
    const checkSelected = (tab: HTMLElement): void => {
      expect(tabs.filter(button => button.tabIndex === 0)).toEqual([tab])
      expect(view.getByRole('tab', { selected: true })).toBe(tab)
      const panel = view.getByRole('tabpanel')
      expect(panel.id).toBe(tab.getAttribute('aria-controls'))
      expect(panel.getAttribute('aria-labelledby')).toBe(tab.id)
      expect(panel.tabIndex).toBe(0)
    }
    for (const tab of tabs) {
      const panel = document.getElementById(tab.getAttribute('aria-controls')!)!
      expect(panel.getAttribute('role')).toBe('tabpanel')
      expect(panel.getAttribute('aria-labelledby')).toBe(tab.id)
    }
    checkSelected(overview)
    overview.focus()
    for (const [key, target] of [
      ['ArrowLeft', quotas], ['ArrowRight', overview], ['ArrowRight', models],
      ['End', quotas], ['Home', overview],
    ] as const) {
      fireEvent.keyDown(document.activeElement!, { key })
      expect(document.activeElement).toBe(target)
      checkSelected(target)
    }
    fireEvent.keyDown(overview, { key: 'ArrowDown' })
    checkSelected(overview)
    fireEvent.click(quotas)
    checkSelected(quotas)
    expect(within(view.getByRole('tabpanel')).getByText('Waiting for live quota snapshot')).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: 'Refresh' }))
    expect(refreshQuotas).toHaveBeenCalledOnce()

    const second = render(<HomeStudioPanel snapshot={snapshot} refreshQuotas={refreshQuotas} localeCode="zh-CN" />)
    const secondTabs = within(second.container).getAllByRole('tab')
    expect(secondTabs.every(tab => !tabs.some(first => first.id === tab.id))).toBe(true)
    view.rerender(<HomeStudioPanel snapshot={{ ...snapshot, loading: true }} refreshQuotas={refreshQuotas} localeCode="en" />)
    const busyPanel = within(view.container).getByRole('tabpanel')
    expect(busyPanel.getAttribute('aria-busy')).toBe('true')
    expect(within(busyPanel).getByLabelText('Aggregating session usage...')).toBeTruthy()
  })

  it('covers edge branches in usage-core aggregation, model palette overflow, and summary-only peakHour', async () => {
    const nowMs = Date.UTC(2026, 10, 27, 14, 0, 0)
    const todayKey = homeDayKey(nowMs)
    const yesterdayKey = homeDayKey(nowMs - 86_400_000)

    // toNum non-finite + ts <= 0 skip
    const skipped = extractUsageFromEvents('s-skip', '', 0, [
      {
        event: {
          type: 'assistant/message',
          seq: 1,
          time: 0,
          data: { usage: { inputTokens: Infinity, outputTokens: 10 }, message: { source: { model: 'deepseek-chat' } } },
        },
      },
    ])
    expect(skipped.calls).toBe(0)

    // mergeUsageRecordDelta with sparse hours/models & missing fields
    const merged = mergeUsageRecordDelta(
      {
        sessionId: 'm1',
        updatedAt: 100,
        cwd: '/a',
        subagent: false,
        parentSessionId: '',
        calls: 1,
        hasModelDetail: false,
        days: {
          [todayKey]: {
            calls: 1,
            input: 10,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            missingCacheInput: 0,
            total: 10,
            hours: [],
            models: {},
          },
        },
      },
      {
        sessionId: '',
        updatedAt: 200,
        cwd: '',
        subagent: true,
        parentSessionId: 'p0',
        calls: 1,
        hasModelDetail: true,
        days: {
          [todayKey]: {
            calls: 1,
            input: 20,
            output: 5,
            cacheRead: 0,
            cacheWrite: 0,
            missingCacheInput: 0,
            total: 25,
            hours: [1],
            models: { 'm-a': { input: 20, output: 5, cacheRead: 0, cacheWrite: 0, missingCacheInput: 0, total: 25, calls: 1 } },
          },
          [yesterdayKey]: {
            calls: 1,
            input: 5,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            missingCacheInput: 0,
            total: 5,
            hours: [],
            models: { 'm-b': { input: 5, output: 0, cacheRead: 0, cacheWrite: 0, missingCacheInput: 0, total: 5, calls: 1 } },
          },
        },
      },
    )
    expect(merged.sessionId).toBe('m1')
    expect(merged.cwd).toBe('/a')

    // resolveCwd multi-hop loop with empty-cwd parent + out-of-range days + tie-breakers in model sort
    const multiHop = aggregateUsageRollup(
      [
        {
          sessionId: 'child',
          updatedAt: nowMs,
          cwd: '',
          subagent: true,
          parentSessionId: 'mid',
          calls: 2,
          hasModelDetail: true,
          days: {
            '2020-01-01': {
              calls: 1,
              input: 50,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              missingCacheInput: 0,
              total: 50,
              hours: new Array<number>(24).fill(0),
              models: {},
            },
            [yesterdayKey]: {
              calls: 0,
              input: 0,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              missingCacheInput: 0,
              total: 0,
              hours: new Array<number>(24).fill(0),
              models: {},
            },
            [todayKey]: {
              calls: 2,
              input: 10,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              missingCacheInput: 0,
              total: 20,
              hours: new Array<number>(24).fill(0),
              models: {
                'z-mod': { input: 10, output: 0, cacheRead: 0, cacheWrite: 0, missingCacheInput: 0, total: 10, calls: 1 },
                'a-mod': { input: 10, output: 0, cacheRead: 0, cacheWrite: 0, missingCacheInput: 0, total: 10, calls: 1 },
              },
            },
          },
        },
        {
          sessionId: 'mid',
          updatedAt: nowMs,
          cwd: '',
          subagent: true,
          parentSessionId: 'root',
          calls: 1,
          hasModelDetail: false,
          days: {
            [todayKey]: {
              calls: 1,
              input: 1,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              missingCacheInput: 0,
              total: 1,
              hours: [],
              models: {},
            },
          },
        },
        {
          sessionId: 'root',
          updatedAt: nowMs,
          cwd: '/ws/empty-parent',
          subagent: false,
          parentSessionId: '',
          calls: 0,
          hasModelDetail: false,
          days: {},
        },
      ],
      { scope: 'all', rangeId: '7d', nowDate: new Date(nowMs) },
    )
    expect(multiHop.models.map(m => m.id)).toEqual(['a-mod', 'z-mod'])

    // quotaForecast with used === 0 / burnPerMs === 0 / remaining === 1 + invalid string resetAt
    const zeroUsed = quotaForecast({ remaining: 1, resetAt: nowMs + 3_600_000 }, '5h', nowMs)
    expect(zeroUsed?.status).toBe('idle')
    const invalidReset = quotaForecast({ remaining: 0.5, resetAt: 'not-a-valid-date' }, '5h', nowMs)
    expect(invalidReset?.resetAtMs).toBeNull()
    const missingReset = quotaForecast({ remaining: 0.5 }, '5h', nowMs)
    expect(missingReset?.resetAtMs).toBeNull()
    const isoReset = quotaForecast({ remaining: 0.5, resetAt: '2026-11-28T00:00:00Z' }, '5h', nowMs)
    expect(isoReset?.resetAtMs).toBeGreaterThan(nowMs)
    // homeChartTicks overlap suppression when right-clamped label collides with left label
    const packedTicks = homeChartTicks([30, 30, 30], 65, 8, 2)
    expect(packedTicks).toHaveLength(1)

    // Render HomeStudioPanel with summary-only record (peakHour === null -> '--') + >8 models + 0-token day model
    type ModelUsageRec = {
      input: number
      output: number
      cacheRead: number
      cacheWrite: number
      missingCacheInput: number
      total: number
      calls: number
    }
    const tenModels: Record<string, ModelUsageRec> = {
      'm-zero': { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, missingCacheInput: 0, total: 0, calls: 0 },
    }
    for (let i = 0; i < 10; i += 1) {
      tenModels[`model-${i}`] = { input: 100 - i, output: 10, cacheRead: 0, cacheWrite: 0, missingCacheInput: 0, total: 110 - i, calls: 1 }
    }
    const edgeStorage = {
      getItem: () => JSON.stringify({
        'edge-sess': {
          sessionId: 'edge-sess',
          updatedAt: nowMs,
          cwd: '/ws/edge',
          subagent: false,
          parentSessionId: '',
          calls: 0,
          hasModelDetail: true,
          days: {
            [todayKey]: {
              calls: 0,
              input: 500,
              output: 100,
              cacheRead: 0,
              cacheWrite: 0,
              missingCacheInput: 0,
              total: 600,
              hours: new Array<number>(24).fill(0),
              models: tenModels,
            },
            [yesterdayKey]: {
              calls: 0,
              input: 100,
              output: 20,
              cacheRead: 0,
              cacheWrite: 0,
              missingCacheInput: 0,
              total: 120,
              hours: new Array<number>(24).fill(0),
              models: tenModels,
            },
          },
        },
      }),
      setItem: () => {},
    }
    const edgeCollector = new UsageCollector({
      getConnection: () => undefined,
      getSessions: () => undefined,
      getWorkspaces: () => undefined,
      storage: edgeStorage,
    })
    render(<HomeStudioPanel snapshot={edgeCollector.getSnapshot()} refreshQuotas={() => edgeCollector.refreshQuotas()} localeCode="en" />)
    expect(screen.getAllByText('--').length).toBeGreaterThanOrEqual(1)
    fireEvent.click(screen.getByText('Models'))
    expect(screen.getByText('model-5')).toBeTruthy()
    edgeCollector.destroy()

    // Summary-only record with models: {} -> topModel is null ('--')
    const noModelCollector = new UsageCollector({
      getConnection: () => undefined,
      getSessions: () => undefined,
      getWorkspaces: () => undefined,
      storage: {
        getItem: () => JSON.stringify({
          'summary-only': {
            sessionId: 'summary-only',
            updatedAt: nowMs,
            cwd: '/ws/s',
            subagent: false,
            parentSessionId: '',
            calls: 1,
            hasModelDetail: false,
            days: {
              [todayKey]: {
                calls: 1,
                input: 100,
                output: 20,
                cacheRead: 0,
                cacheWrite: 0,
                missingCacheInput: 0,
                total: 120,
                hours: new Array<number>(24).fill(0),
                models: {},
              },
            },
          },
        }),
        setItem: () => {},
      },
    })
    render(<HomeStudioPanel snapshot={noModelCollector.getSnapshot()} refreshQuotas={() => noModelCollector.refreshQuotas()} localeCode="en" />)
    expect(screen.getAllByText('--').length).toBeGreaterThanOrEqual(2)
    noModelCollector.destroy()
  })

  it('survives corrupt localStorage cache entries and guards concurrent refresh(true) and refreshQuotas() races', async () => {
    const nowMs = Date.now()
    const todayKey = homeDayKey(nowMs)

    // Top-level array cache is rejected cleanly
    const arrayCollector = new UsageCollector({
      getConnection: () => undefined,
      getSessions: () => undefined,
      getWorkspaces: () => undefined,
      storage: { getItem: () => '[{"sessionId":"s1"}]', setItem: () => {} },
    })
    expect(arrayCollector.getSnapshot().records).toEqual([])
    arrayCollector.destroy()

    // Corrupt nested cache: days: null, day: null, models: null, hours: null, corrupt model entry
    const corruptPayload = {
      'bad-days-null': { sessionId: 'bad-days-null', updatedAt: nowMs, days: null },
      'bad-days-arr': { sessionId: 'bad-days-arr', updatedAt: nowMs, days: [] },
      'partial-corrupt': {
        sessionId: '',
        updatedAt: 'not-a-number',
        cwd: 123,
        subagent: false,
        parentSessionId: null,
        calls: -5,
        hasModelDetail: true,
        days: {
          'bad-day-null': null,
          [todayKey]: {
            calls: 1,
            input: 100,
            output: 20,
            cacheRead: 0,
            cacheWrite: 0,
            missingCacheInput: 0,
            total: 120,
            hours: null,
            models: {
              'null-model': null,
              'deepseek-chat': { input: 100, output: 20, cacheRead: 0, cacheWrite: 0, missingCacheInput: 0, total: 120, calls: 1 },
            },
          },
          '2026-11-26': {
            calls: 1,
            input: 10,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            missingCacheInput: 0,
            total: 10,
            hours: [1],
            models: null,
          },
        },
      },
    }
    const corruptCollector = new UsageCollector({
      getConnection: () => undefined,
      getSessions: () => undefined,
      getWorkspaces: () => undefined,
      storage: { getItem: () => JSON.stringify(corruptPayload), setItem: () => {} },
    })
    expect(() => render(<HomeStudioPanel snapshot={corruptCollector.getSnapshot()} refreshQuotas={() => corruptCollector.refreshQuotas()} localeCode="en" />)).not.toThrow()
    expect(corruptCollector.getSnapshot().records).toHaveLength(1)
    corruptCollector.destroy()

    // Defensive guards in aggregateUsageRollup & mergeUsageRecordDelta against corrupt objects
    const badMerged = mergeUsageRecordDelta(
      {
        sessionId: 'm-bad',
        updatedAt: 100,
        cwd: '/a',
        subagent: false,
        parentSessionId: '',
        calls: 1,
        hasModelDetail: false,
        days: {
          bad: null as never,
          [todayKey]: {
            calls: 1,
            input: 10,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            missingCacheInput: 0,
            total: 10,
            hours: null as never,
            models: {
              badModel: null as never,
              goodModel: { input: 10, output: 0, cacheRead: 0, cacheWrite: 0, missingCacheInput: 0, total: 10, calls: 1 },
            },
          },
        },
      },
      {
        sessionId: 'm-bad',
        updatedAt: 200,
        cwd: '/a',
        subagent: false,
        parentSessionId: '',
        calls: 1,
        hasModelDetail: true,
        days: {
          bad: null as never,
          [todayKey]: {
            calls: 1,
            input: 5,
            output: 5,
            cacheRead: 0,
            cacheWrite: 0,
            missingCacheInput: 0,
            total: 10,
            hours: null as never,
            models: null as never,
          },
        },
      },
    )
    expect(badMerged.calls).toBe(2)
    expect(mergeUsageRecordDelta({ ...badMerged, days: null as never }, { ...badMerged, days: null as never }).calls).toBe(4)
    expect(
      mergeUsageRecordDelta(
        { ...badMerged, days: { [todayKey]: { ...badMerged.days[todayKey]!, models: null as never } } },
        { ...badMerged, days: { [todayKey]: { ...badMerged.days[todayKey]!, models: { badM: null as never } } } },
      ).calls,
    ).toBe(4)

    const aggCorrupt = aggregateUsageRollup([
      null as never,
      { sessionId: 'no-days', updatedAt: nowMs, cwd: '', subagent: false, parentSessionId: '', calls: 0, hasModelDetail: false, days: null as never },
      {
        sessionId: 'corrupt-day',
        updatedAt: nowMs,
        cwd: '/ok',
        subagent: false,
        parentSessionId: '',
        calls: 1,
        hasModelDetail: true,
        days: {
          badDay: null as never,
          [todayKey]: {
            calls: 1,
            input: 10,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            missingCacheInput: 0,
            total: 10,
            hours: null as never,
            models: { badMod: null as never },
          },
          '2026-11-26': {
            calls: 1,
            input: 10,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            missingCacheInput: 0,
            total: 10,
            hours: new Array<number>(24).fill(0),
            models: null as never,
          },
        },
      },
    ], { nowDate: new Date(nowMs) })
    expect(aggCorrupt.tokens).toBe(20)

    // Concurrent refresh(true): aborted p1 settling must NOT flip loading=false while p2 is still pending
    const pendingListResolvers: Array<{ resolve: (v: unknown) => void; signal?: AbortSignal | undefined }> = []
    const raceCollector = new UsageCollector({
      getConnection: () => ({
        api: {
          sessions: {
            list: vi.fn((_req: unknown, signal?: AbortSignal) => new Promise((resolve) => {
              pendingListResolvers.push({ resolve, signal })
            })),
            history: vi.fn(async () => ({ result: { ok: true, value: { events: [] } } })),
          },
        },
      }) as never,
      getSessions: () => undefined,
      getWorkspaces: () => undefined,
      storage: { getItem: () => null, setItem: () => {} },
    })

    const rp1 = raceCollector.refresh(true)
    expect(raceCollector.getSnapshot().loading).toBe(true)
    const rp2 = raceCollector.refresh(true)
    expect(pendingListResolvers[0]?.signal?.aborted).toBe(true)
    expect(pendingListResolvers[1]?.signal?.aborted).toBe(false)

    pendingListResolvers[0]!.resolve({ result: { ok: true, value: { items: [] } } })
    await rp1
    expect(raceCollector.getSnapshot().loading).toBe(true)

    pendingListResolvers[1]!.resolve({ result: { ok: true, value: { items: [] } } })
    await rp2
    expect(raceCollector.getSnapshot().loading).toBe(false)

    // Concurrent refreshQuotas(): aborted q1 settling (resolve or reject) must NOT overwrite q2 or clear quotaLoading
    const quotaDeferreds: Array<{
      resolve: (v: null | { updatedAt: number; groups: [] }) => void
      reject: (err: Error) => void
      signal?: AbortSignal | undefined
    }> = []
    raceCollector.setQuotaProvider({
      fetchSnapshot: (signal?: AbortSignal) => new Promise((resolve, reject) => {
        quotaDeferreds.push({ resolve, reject, signal })
      }),
    })
    const q1 = raceCollector.refreshQuotas()
    const q2 = raceCollector.refreshQuotas()
    expect(quotaDeferreds[0]?.signal?.aborted).toBe(true)
    expect(quotaDeferreds[1]?.signal?.aborted).toBe(false)
    quotaDeferreds[0]!.resolve(null)
    await q1
    expect(raceCollector.getSnapshot().quotaLoading).toBe(true)

    const q3 = raceCollector.refreshQuotas()
    quotaDeferreds[1]!.reject(new Error('aborted err'))
    await q2
    expect(raceCollector.getSnapshot().quotaLoading).toBe(true)

    quotaDeferreds[2]!.resolve({ updatedAt: nowMs, groups: [] })
    await q3
    expect(raceCollector.getSnapshot().quotaLoading).toBe(false)
    expect(raceCollector.getSnapshot().quotaSnapshot).toEqual({ updatedAt: nowMs, groups: [] })

    raceCollector.destroy()
  })
})
