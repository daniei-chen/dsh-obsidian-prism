// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PrismTelemetryView } from '../src/theme/client/ui/PrismTelemetryBar.tsx'
import { DEFAULT_PRISM_SETTINGS, type PrismSettings } from '../src/theme/shared/schema.ts'
import type { TelemetryContextPressure } from '../src/theme/client/runtime/telemetry-core.ts'
import type { UsageFreshness } from '../src/theme/client/runtime/usage-collector.ts'
import type { ConversationNode } from '@deepseek-ai/dsh-client-runtime/client'
import type { SessionDailyModelRollup, UsageQuotaSnapshot } from '../src/theme/client/runtime/usage-core.ts'

const bottle = vi.hoisted(() => ({ read: undefined as undefined | (() => { ratios?: readonly number[] | null; hoveredSlice?: number }) }))
vi.mock('../src/theme/client/runtime/context-bottle.ts', () => ({ mountContextBottle: (_canvas: unknown, read: typeof bottle.read) => {
  bottle.read = read
  return { wake: vi.fn(), dispose: vi.fn() }
} }))

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function fixture(contextWindow?: number, motionLevel: 'off' | 'standard' = 'standard', draft = '', emptyComposer = true, settings: Partial<PrismSettings> = {}, pressure?: TelemetryContextPressure, nodes: readonly ConversationNode[] = [], records: readonly SessionDailyModelRollup[] = []) {
  const projections = {
    contextPressure: pressure ?? { projectedTokens: 99100, contextWindow },
    modelSelection: { lastUsed: { provider: 'deepseek-official', model: 'deepseek-flash' } },
    tokenUsage: { uncachedInputTokens: 80000, outputTokens: 13200, cacheReadTokens: 1520000, cacheWriteTokens: 0 },
    sessionStats: { turns: 2, steps: 2, llmMs: 18000, toolMs: 0, ttftMs: 2960, ttftSteps: 2, decodeMs: 16000, decodeTokens: 3200 },
  }
  const saveTelemetryField = vi.fn(async () => {})
  const usage: {
    records: readonly SessionDailyModelRollup[]
    loading: boolean
    quotaSnapshot: UsageQuotaSnapshot | null
    quotaFreshness?: UsageFreshness | undefined
    quotaError?: string | null | undefined
  } = { records, loading: false, quotaSnapshot: null }
  const props = { sessionId: 'fixture', saveTelemetryField, inputActions: { setDraft: vi.fn() }, nodes, running: false,
    composerPhase: 'active', emptyComposer, illustratedContext: false,
    useProjection: (name: keyof typeof projections) => projections[name],
    useUsage: (selector: (value: unknown) => unknown) => selector(usage),
    useStore: (selector: (value: unknown) => unknown) => selector({ settings: { ...DEFAULT_PRISM_SETTINGS, motionLevel, ...settings }, localeCode: 'zh-CN', colorScheme: 'light', osReducedMotion: false }) }
  const tree = () => <div data-composer-card><div data-composer-input contentEditable suppressContentEditableWarning>{draft}</div><PrismTelemetryView {...props as never} /></div>
  const view = render(tree())
  return { ...view, actions: props.inputActions, projections, props, usage, saveTelemetryField, refresh: () => view.rerender(tree()) }
}

describe('native metric cards', () => {
  it('keeps scopes distinct without context pressure and updates an open card as real samples arrive', () => {
    const view = fixture(undefined, 'off', '', true, { telemetryMetrics: 'speed,ttft' }, {})
    const speed = screen.getByRole('button', { name: '生成吞吐 200.0 tok/s' })
    const ttft = screen.getByRole('button', { name: '首字延迟 1.48s' })
    fireEvent.click(speed)
    const value = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent
    expect(value('最新速率')).toBe('—')
    expect(value('5 步滑窗速率')).toBe('—')
    expect(value('全程速率')).toBe('200.0 tok/s')
    fireEvent.click(ttft)
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(speed.getAttribute('aria-expanded')).toBe('false')
    expect(ttft.getAttribute('aria-controls')).toBe('speed-card')
    view.props.nodes = [100, 200].map((tokens, step) => ({ kind: 'assistant', turn: 1, step,
      timing: { stepStartTime: 0, firstTokenTime: 0, completedTime: 2000 }, usage: { outputTokens: tokens } })) as unknown as ConversationNode[]
    Object.assign(view.projections.tokenUsage, { cacheReadIncomplete: true })
    view.projections.tokenUsage = { ...view.projections.tokenUsage }
    view.refresh()
    expect(value('首字延迟')).toBe('0.00s')
    expect(value('最新速率')).toBe('100.0 tok/s')
    expect(value('5 步滑窗速率')).toBe('75.0 tok/s')
    expect(value('全程速率')).toBe('200.0 tok/s')
    expect(value('缓存命中率')).toBe('—')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(document.activeElement).toBe(ttft)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('routes TTFT details through the configured card and returns focus to the original context chip', () => {
    const settings = { telemetryMetrics: 'ttft,context,tokens', telemetrySpeedCard: true }
    const view = fixture(200000, 'off', '', true, settings)
    const context = screen.getByRole('button', { name: /^上下文窗口/ })
    fireEvent.click(context)
    const panel = screen.getByRole('dialog')
    expect(panel.textContent).toContain('1.6M')
    fireEvent.click(within(panel).getByRole('button', { name: /^首字延迟/ }))
    expect(context.getAttribute('aria-controls')).toBe('speed-card')
    settings.telemetrySpeedCard = false
    view.refresh()
    expect(context.getAttribute('aria-controls')).toBe('context-card')
    expect(screen.getByRole('dialog').querySelector('[data-card="ttft"]')).toBeNull()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(document.activeElement).toBe(context)
  })

  it('uses provider balances, both warning boundaries and real reset times even across an auto quota switch', () => {
    const settings = { telemetryMetrics: 'auto,five,context' }
    const view = fixture(200000, 'off', '', true, settings)
    const now = 1800000000000
    vi.spyOn(Date, 'now').mockReturnValue(now)
    view.usage.quotaSnapshot = { updatedAt: now, groups: [
      { id: 'hidden', name: 'Hidden', fiveHour: { disabled: true, remaining: 0 }, weekly: { available: false, remaining: 0.9 } },
      { id: 'one', name: 'Pool A', windows: { '5h': { remainingFraction: .35, resetAt: (now + 7200000) / 1000 }, weekly: { expired: true, remaining: .15 } } },
      { id: 'two', name: 'Pool B', fiveHour: { remaining: 0 }, weekly: { remaining: 0 } },
    ] }
    view.refresh()
    const weekly = screen.getByRole('button', { name: 'Pool A · 每周窗口 15%' })
    expect(weekly.getAttribute('data-warn')).toBe('2')
    expect(weekly.getAttribute('title')).toBe(weekly.getAttribute('aria-label'))
    expect(document.querySelector('[data-prism-metric-chip="5h"]')).toBeNull()
    fireEvent.click(weekly)
    expect(weekly.hasAttribute('title')).toBe(false)
    expect(screen.queryByText('Hidden')).toBeNull()
    expect(document.querySelector('[data-window="weekly"]')?.getAttribute('data-warn')).toBe('2')
    settings.telemetryMetrics = 'five,week,context'
    view.refresh()
    expect(screen.getByRole('button', { name: 'Pool A · 5 小时窗口 35% · 2h0m' }).getAttribute('data-warn')).toBe('1')
    expect(document.querySelectorAll('[data-window]')).toHaveLength(2)
    settings.telemetryMetrics = 'auto,context'
    view.refresh()
    fireEvent.click(screen.getByRole('button', { name: 'Pool B' }))
    expect(screen.getByRole('button', { name: 'Pool B · 5 小时窗口 0%' })).toBeTruthy()
    expect(weekly.isConnected).toBe(false)
    view.usage.quotaSnapshot = null
    view.refresh()
    expect(document.querySelector('[data-ag-pulse-quotas]')).toBeNull()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^上下文窗口/ }))
  })

  it('keeps quota chips compatible while exposing retained stale freshness and clears it on recovery', () => {
    const settings = { telemetryMetrics: 'five,week,context' }
    const view = fixture(200000, 'off', '', true, settings)
    const now = 1800000000000
    vi.spyOn(Date, 'now').mockReturnValue(now)
    view.usage.quotaSnapshot = {
      updatedAt: now,
      groups: [{
        id: 'one',
        name: 'Pool A',
        fiveHour: { remainingFraction: .35, resetAt: (now + 7_200_000) / 1000 },
        weekly: { remaining: .15 },
      }],
    }
    view.usage.quotaFreshness = 'stale'
    view.usage.quotaError = 'GetUserStatus offline'
    view.refresh()

    const chip = screen.getByRole('button', { name: 'Pool A · 5 小时窗口 35% · 2h0m' })
    expect(chip.getAttribute('data-warn')).toBe('1')
    const host = document.querySelector('#ag-prism-pulse-bar')!
    expect(host.getAttribute('data-prism-quota-freshness')).toBe('stale')
    expect(host.getAttribute('data-prism-quota-stale')).toBe('1')
    fireEvent.click(chip)
    const section = document.querySelector('[data-ag-pulse-quotas]')!
    expect(section.getAttribute('data-prism-quota-freshness')).toBe('stale')
    expect(section.getAttribute('data-prism-quota-error')).toBe('true')

    view.usage.quotaFreshness = 'live'
    view.usage.quotaError = null
    view.refresh()
    expect(host.getAttribute('data-prism-quota-freshness')).toBe('live')
    expect(host.hasAttribute('data-prism-quota-stale')).toBe(false)
    expect(section.hasAttribute('data-prism-quota-error')).toBe(false)
    expect(screen.getByRole('button', { name: 'Pool A · 5 小时窗口 35% · 2h0m' })).toBeTruthy()
  })

  it('does not carry the previous session warning or dialog into a new session', () => {
    const view = fixture(100000, 'off')
    const host = document.querySelector('#ag-prism-pulse-bar')!
    fireEvent.click(screen.getByRole('button', { name: /^上下文窗口/ }))
    view.projections.contextPressure = { projectedTokens: 79000, contextWindow: 100000 }
    view.refresh()
    expect(host.getAttribute('data-pv-warn')).toBe('1')
    view.props.sessionId = 'next'
    view.refresh()
    expect(host.hasAttribute('data-pv-warn')).toBe(false)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('passes the real system/message/tool composition and keyboard/pointer selection into the water renderer', () => {
    const view = fixture(200000, 'off')
    Object.assign(view.projections, { contextBreakdown: { systemTokens: 10000, messageTokens: 30000, toolsTokens: 10000 } })
    view.refresh()
    fireEvent.click(screen.getByRole('button', { name: /^上下文窗口/ }))
    const panel = screen.getByRole('dialog', { name: '上下文窗口' })
    expect(bottle.read?.().ratios).toEqual([0.09910000000000001, 0.2973, 0.09910000000000001])
    const rows = panel.querySelectorAll('[data-layer-slice]')
    expect(rows).toHaveLength(3)
    fireEvent.pointerEnter(rows[2]!)
    expect(bottle.read?.().hoveredSlice).toBe(2)
    fireEvent.pointerLeave(rows[2]!)
    expect(bottle.read?.().hoveredSlice).toBe(-1)
    fireEvent.focus(rows[0]!)
    expect(bottle.read?.().hoveredSlice).toBe(0)
    fireEvent.blur(rows[0]!)
    expect(bottle.read?.().hoveredSlice).toBe(-1)
  })
  it('shows an unavailable latest rate instead of the aggregate when the latest sample is a short burst', () => {
    const burst = [{ kind: 'assistant', turn: 1, usage: { outputTokens: 900 },
      timing: { stepStartTime: 0, firstTokenTime: 1200, completedTime: 1500 } }] as unknown as ConversationNode[]
    fixture(200000, 'off', '', true, {}, undefined, burst)
    const speedButton = screen.getByRole('button', { name: /^生成吞吐 —/ })
    expect(document.querySelector('#ag-prism-pulse-bar')?.getAttribute('data-prism-rate-quality')).toBe('unreliable')
    expect(speedButton.textContent).not.toContain('1800')
    fireEvent.click(speedButton)
    const speed = screen.getByRole('dialog', { name: '生成吞吐' })
    expect(speed.textContent).toContain('—')
    expect(speed.textContent).toContain('1.20s')
    expect(speed.textContent).toContain('1.6M')
  })

  it('shows the real native occupancy in both the ring and the bottle without legacy sampled metadata', () => {
    fixture(1048576, 'off', '', true, {}, { contextWindow: 1048576, projectedTokens: 174300 })
    const trigger = screen.getByRole('button', { name: '上下文窗口 16.6%' })
    expect(trigger.hasAttribute('data-context-unavailable')).toBe(false)
    expect(trigger.querySelector('[style]')?.getAttribute('style')).toContain('--used-angle: 59.8deg')
    fireEvent.click(trigger)
    const context = screen.getByRole('dialog', { name: '上下文窗口' })
    expect(context.textContent).not.toContain('未提供上下文容量')
    expect(context.textContent).toContain('deepseek-flash')
    expect(context.querySelector('[data-prism-context-bottle]')?.getAttribute('data-level')).toBe(String(174300 / 1048576))
  })

  it('retains the older embedded-host capacity format', () => {
    fixture(undefined, 'off', '', true, {}, { pressureTokens: 50000,
      sampledContext: { provider: 'legacy', model: 'flash', contextWindow: 200000 } })
    expect(screen.getByRole('button', { name: '上下文窗口 25%' }).hasAttribute('data-context-unavailable')).toBe(false)
  })

  it('updates an open ring and bottle when native capacity disappears and returns', () => {
    const view = fixture(200000, 'off')
    fireEvent.click(screen.getByRole('button', { name: '上下文窗口 49.6%' }))
    view.projections.contextPressure = { projectedTokens: 174300 }
    view.refresh()
    expect(screen.getByRole('button', { name: /^上下文窗口/ }).getAttribute('data-context-unavailable')).toBe('1')
    expect(document.querySelector('[data-prism-context-bottle]')?.getAttribute('data-level')).toBe('unknown')
    expect(screen.getByRole('dialog').textContent).toContain('未提供上下文容量')
    view.projections.contextPressure = { contextWindow: 1048576, projectedTokens: 174300 }
    view.refresh()
    expect(screen.getByRole('button', { name: '上下文窗口 16.6%' }).hasAttribute('data-context-unavailable')).toBe(false)
    expect(document.querySelector('[data-prism-context-bottle]')?.getAttribute('data-level')).toBe(String(174300 / 1048576))
    expect(screen.getByRole('dialog').textContent).not.toContain('未提供上下文容量')
  })

  it('renders only selected metrics and directs performance chips into the combined context card when requested', () => {
    fixture(200000, 'off', '', true, { telemetryMetrics: 'ttft,tokens', telemetrySpeedCard: false, telemetryCardOrder: 'perf,ctx,quota' })
    expect([...document.querySelectorAll('[data-prism-metric-chip]')].map(element => element.getAttribute('data-prism-metric-chip'))).toEqual(['ttft', 'tokens'])
    expect(screen.queryByRole('button', { name: /^缓存命中率/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^首字延迟/ }))
    const context = screen.getByRole('dialog', { name: '上下文窗口' })
    expect(context.textContent).not.toContain('生成吞吐')
    expect(context.querySelector('[data-card="cache"]')).not.toBeNull()
    expect(context.textContent).toContain('1.48s')
    expect([...context.querySelectorAll('[data-prism-telemetry-block]')].map(element => element.getAttribute('data-prism-telemetry-block'))).toEqual(['perf', 'ctx'])
    expect(within(context).queryByRole('button', { name: /^生成吞吐/ })).toBeNull()
    fireEvent.click(within(context).getByRole('button', { name: '关闭数据面板' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^首字延迟/ }))
  })

  it('opens the same telemetry preferences, keeps focus on Escape and preserves the old order on rejected reset', async () => {
    const view = fixture(200000, 'standard', '', true, { telemetryCardOrder: 'perf,ctx,quota' })
    fireEvent.click(screen.getByRole('button', { name: /^上下文窗口/ }))
    const gear = screen.getByRole('button', { name: '遥测设置' })
    fireEvent.click(gear)
    const select = screen.getByRole('combobox')
    expect((select as HTMLSelectElement).value).toBe('perf,ctx,quota')
    fireEvent.keyDown(select, { key: 'Escape' })
    expect(document.activeElement).toBe(gear)
    expect(screen.queryByRole('combobox')).toBeNull()
    view.saveTelemetryField.mockRejectedValueOnce(new Error('not writable'))
    await act(async () => { fireEvent.click(gear, { shiftKey: true }) })
    expect(view.saveTelemetryField).toHaveBeenCalledWith('telemetryCardOrder', '', 'perf,ctx,quota')
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(document.querySelector('[data-prism-telemetry-block]')?.getAttribute('data-prism-telemetry-block')).toBe('perf')
    await act(async () => { fireEvent.click(gear, { shiftKey: true }) })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('removes the empty performance tier for context-only metrics and safely replaces a removed opener', () => {
    const settings = { telemetryMetrics: 'context' }
    const view = fixture(200000, 'off', '', true, settings)
    fireEvent.click(screen.getByRole('button', { name: /^上下文窗口/ }))
    expect(document.querySelector('[data-prism-telemetry-block="perf"]')).toBeNull()
    settings.telemetryMetrics = 'tokens'
    view.refresh()
    fireEvent.click(screen.getByRole('button', { name: '关闭数据面板' }))
    expect(document.activeElement).toBe(document.querySelector('[data-prism-metric-chip="tokens"]'))
  })

  it('keeps a selected cache-only trigger independent of speed and does not fabricate unavailable quotas', () => {
    fixture(200000, 'off', '', true, { telemetryMetrics: 'cache,five,week' })
    expect(document.querySelectorAll('[data-prism-metric-chip]').length).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: /^缓存命中率/ }))
    expect(screen.getByRole('dialog', { name: '缓存命中率' }).textContent).toContain('95%')
  })

  it('labels a known subagent whose native usage projection has not loaded yet', () => {
    fixture(200000, 'off', '', true, {}, undefined, [], [
      { sessionId: 'fixture', updatedAt: 1, cwd: '', subagent: false, parentSessionId: '', calls: 0,
        hasModelDetail: false, days: {}, usageObservation: { tokens: 12, complete: true } },
      { sessionId: 'child', updatedAt: 0, cwd: '', subagent: true, parentSessionId: 'fixture', calls: 0,
        hasModelDetail: false, days: {}, usageObservation: { tokens: null, complete: false } },
    ])
    expect(document.querySelector('[data-prism-subagents]')?.textContent).toBe('子代理 1')
    fireEvent.click(screen.getByRole('button', { name: /^上下文窗口/ }))
    const task = document.querySelector('[data-prism-task-state="partial"]')!
    expect(task.getAttribute('data-prism-task-loaded')).toBe('0')
    expect(task.getAttribute('data-prism-task-total')).toBe('1')
    expect(task.getAttribute('data-prism-task-delegated')).toBe('unknown')
    expect(task.textContent).toContain('统计不完整')
    expect(task.textContent).toContain('子代理(0/1) —')
  })

  it('fills the native Lexical composer with compact without submitting or overwriting a draft', () => {
    const view = fixture(100000)
    fireEvent.click(screen.getByRole('button', { name: /^上下文窗口/ }))
    const compact = document.querySelector<HTMLButtonElement>('[data-ag-pulse-compact]')!
    expect(compact.hidden).toBe(false)
    fireEvent.click(compact)
    expect(view.actions.setDraft).toHaveBeenCalledExactlyOnceWith('/compact')
    expect(document.activeElement).toBe(document.querySelector('[data-composer-input]'))
    expect(screen.queryByRole('dialog')).toBeNull()
    cleanup()
    const drafted = fixture(100000, 'standard', 'Keep my draft', false)
    fireEvent.click(screen.getByRole('button', { name: /^上下文窗口/ }))
    fireEvent.click(document.querySelector('[data-ag-pulse-compact]')!)
    expect(drafted.actions.setDraft).not.toHaveBeenCalled()
    expect(document.querySelector('[data-composer-input]')?.textContent).toBe('Keep my draft')
  })
  it('opens each compact card at its own trigger and returns keyboard focus on close', () => {
    const rectangles = { speed: 750, cache: 850, context: 940 }
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const label = this.getAttribute('aria-label') ?? ''
      const left = label.startsWith('生成吞吐') ? rectangles.speed : label.startsWith('缓存命中率') ? rectangles.cache : rectangles.context
      return { left, right: left + 50, top: 650, bottom: 678, width: this.getAttribute('role') === 'dialog' ? 232 : 50, height: 160 } as DOMRect
    })
    fixture(200000)
    const opener = screen.getByRole('button', { name: /^生成吞吐/ })
    fireEvent.click(opener)
    const speed = screen.getByRole('dialog', { name: '生成吞吐' })
    expect(speed.textContent).toContain('200.0')
    expect(speed.style.left).toBe('568px')
    expect(within(speed).queryByRole('navigation')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^缓存命中率/ }))
    const cache = screen.getByRole('dialog', { name: '缓存命中率' })
    expect(cache.textContent).toContain('95%')
    expect(cache.textContent).toContain('1.5M')
    expect(cache.style.left).toBe('668px')
    fireEvent.click(screen.getByRole('button', { name: /^上下文窗口/ }))
    const context = screen.getByRole('dialog', { name: '上下文窗口' })
    expect(context.textContent).toContain('49.6%')
    expect(context.querySelector('[data-prism-context-bottle]')?.getAttribute('data-level')).toBe('0.4955')
    expect(context.querySelector('[data-prism-upstream-water]')).not.toBeNull()
    // Detail links retain the context opener while replacing the mounted panel.
    fireEvent.click(within(context).getByRole('button', { name: /^生成吞吐/ }))
    const detail = screen.getByRole('dialog', { name: '生成吞吐' })
    expect(detail.style.left).toBe(context.style.left)
    fireEvent.click(within(detail).getByRole('button', { name: '关闭数据面板' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^上下文窗口/ }))
    fireEvent.click(opener)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '关闭数据面板' }))
    expect(document.activeElement).toBe(opener)
  })

  it('states unavailable capacity without inventing a context percentage', () => {
    fixture()
    fireEvent.click(screen.getByRole('button', { name: /^上下文窗口/ }))
    const context = screen.getByRole('dialog')
    expect(context.textContent).toContain('未提供上下文容量')
    expect(context.querySelector('[data-context-known]')?.getAttribute('data-context-known')).toBe('false')
    expect(context.querySelector('[data-prism-context-bottle]')?.getAttribute('data-level')).toBe('unknown')
    expect(context.querySelector('[data-prism-context-bottle][data-level="unknown"]')).not.toBeNull()
    fireEvent.keyDown(context, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.querySelector('[data-prism-context-bottle]')).toBeNull()
  })

  it('uses the saved motion preference for bottle motion and removes the illustration on dismissal', () => {
    fixture(200000, 'off')
    fireEvent.click(screen.getByRole('button', { name: /^上下文窗口/ }))
    expect(document.querySelector('[data-prism-context-bottle]')?.getAttribute('data-motion')).toBe('off')
    fireEvent.pointerDown(document.body)
    expect(document.querySelector('[data-prism-context-bottle]')).toBeNull()
  })
})
