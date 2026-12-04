// @vitest-environment jsdom
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import type { ConversationNode } from '@deepseek-ai/dsh-client-runtime/client'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createPrismStore } from '../src/client/store.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/shared/schema.ts'
import {
  deriveContextComposition,
  computeTelemetryTier,
  deriveSessionTelemetry,
  formatResetEta,
  formatTelemetryTokens,
  formatTpsRate,
  formatTtftSeconds,
} from '../src/client/runtime/telemetry-core.ts'
import { deriveUsageSubagentSplit, UsageCollector } from '../src/client/runtime/usage-collector.ts'
import { PrismTelemetryBar, PrismTelemetryView, CONTEXT_VIEW_STORAGE_KEY } from '../src/client/ui/PrismTelemetryBar.tsx'

afterEach(() => {
  cleanup()
  localStorage.clear()
  document.documentElement.removeAttribute('data-ag-cs-win-blur')
  delete (window as unknown as Record<string, unknown>).__agPulseExternalBridge
  delete (window as unknown as Record<string, unknown>).__agPulseRuntimeBridge
  delete (window as unknown as Record<string, unknown>).__agPulseInlineInstalled
})

describe('Feature #17 telemetry-core & UsageCollector subagent split', () => {
  it('computes collapse tiers, layer ratios, formatters, and live session telemetry', () => {
    expect(computeTelemetryTier(0)).toBe('0')
    expect(computeTelemetryTier(700)).toBe('0')
    expect(computeTelemetryTier(600)).toBe('1')
    expect(computeTelemetryTier(500)).toBe('1 2')
    expect(computeTelemetryTier(430)).toBe('1 2 3')
    expect(computeTelemetryTier(380)).toBe('1 2 3 4')
    expect(computeTelemetryTier(320)).toBe('1 2 3 4 5')

    expect(formatTelemetryTokens(null)).toBe('—')
    expect(formatTelemetryTokens(420)).toBe('420')
    expect(formatTelemetryTokens(12_800)).toBe('12.8k')
    expect(formatTelemetryTokens(1_500_000)).toBe('1.5M')
    expect(formatTtftSeconds(undefined)).toBe('—')
    expect(formatTtftSeconds(0.42)).toBe('0.42s')
    expect(formatTtftSeconds(12.34)).toBe('12.3s')
    expect(formatTpsRate(0)).toBe('—')
    expect(formatTpsRate(48.24)).toBe('48.2 tok/s')
    expect(formatResetEta(-1, 'Refreshing')).toBe('Refreshing')
    expect(formatResetEta(600_000, 'Refreshing')).toBe('10m')
    expect(formatResetEta(7_500_000, 'Refreshing')).toBe('2h5m')
    expect(formatResetEta(90_000_000, 'Refreshing')).toBe('1d1h')

    const breakdown = { systemTokens: 100, messageTokens: 300, toolsTokens: 100 }
    expect(deriveContextComposition(0, breakdown)).toBeNull()
    expect(deriveContextComposition(Number.NaN, breakdown)).toBeNull()
    expect(deriveContextComposition(0.5)).toBeNull()
    expect(deriveContextComposition(0.5, { systemTokens: 0, messageTokens: 0, toolsTokens: 0 })).toBeNull()
    expect(deriveContextComposition(0.5, { systemTokens: -1, messageTokens: 10, toolsTokens: 0 })).toBeNull()
    expect(deriveContextComposition(0.5, { systemTokens: 1e308, messageTokens: 1e308, toolsTokens: 0 })).toBeNull()
    const composition = deriveContextComposition(0.5, breakdown)
    expect(composition?.tokens).toEqual([100, 300, 100])
    expect(composition?.ratios).toEqual([0.1, 0.3, 0.1])

    const nodes = [
      { kind: 'user', id: 'u1' },
      {
        kind: 'assistant',
        id: 'a0',
        turn: 0,
        step: 0,
        requestConfig: { model: 'deepseek-v4-flash' },
      },
      {
        kind: 'assistant',
        id: 'a0b',
        turn: 0,
        step: 1,
        timing: { stepStartTime: null, firstTokenTime: 200, completedTime: 200 },
      },
      {
        kind: 'assistant',
        id: 'a1',
        turn: 1,
        step: 1,
        provenance: { model: 'deepseek-v4-pro' },
        timing: { stepStartTime: 1000, firstTokenTime: 1500, completedTime: 3500 },
        usage: { outputTokens: 100 },
      },
      {
        kind: 'tool-result',
        id: 't0',
        callTime: null,
        time: 4000,
      },
      {
        kind: 'tool-result',
        id: 't1',
        callTime: 4000,
        time: 5000,
      },
    ] as unknown as ConversationNode[]

    const derived = deriveSessionTelemetry({
      nodes,
      running: true,
      contextPressure: sampledPressure(860_000),
      contextBreakdown: { systemTokens: 100_000, messageTokens: 560_000, toolsTokens: 200_000 },
      tokenUsage: {
        uncachedInputTokens: 20_000,
        cacheReadTokens: 80_000,
        cacheWriteTokens: 0,
        outputTokens: 5_000,
      },
      subagentSplit: { subagents: 2, ownTokens: 50_000, delegatedTokens: 12_000 },
      previousWarning: false,
    })

    expect(derived.usedFraction).toBeCloseTo(0.86, 4)
    expect(derived.critical).toBe(true)
    expect(derived.warning).toBe(true)
    expect(derived.ttftSeconds).toBeCloseTo(0.5, 3)
    expect(derived.tps).toBeCloseTo(50, 1)
    expect(derived.cacheHitRate).toBeCloseTo(0.8, 3)
    expect(derived.model).toBe('deepseek-v4-pro')
    expect(derived.subagents).toBe(2)

    const statsFallback = deriveSessionTelemetry({
      nodes: [
        {
          kind: 'assistant',
          id: 'a-nodecode',
          turn: 1,
          step: 1,
          timing: { stepStartTime: 100, firstTokenTime: 300, completedTime: 300 },
          usage: { outputTokens: 10 },
        } as unknown as ConversationNode,
      ],
      running: false,
      contextPressure: sampledPressure(790_000),
      sessionStats: { turns: 4, steps: 5, llmMs: 2000, toolMs: 500, ttftMs: 800, ttftSteps: 2, decodeMs: 1000, decodeTokens: 40 },
      previousWarning: true,
    })
    expect(statsFallback.model).toBe('deepseek-v4-pro')
    expect(statsFallback.warning).toBe(true)
    expect(statsFallback.ttftSeconds).toBeCloseTo(0.2, 3)
    expect(statsFallback.tps).toBeCloseTo(40, 1)

    const nodeTtftOnly = deriveSessionTelemetry({
      nodes: [
        {
          kind: 'assistant',
          id: 'a-ttft-only',
          turn: 1,
          step: 1,
          timing: { stepStartTime: 100, firstTokenTime: 250, completedTime: 400 },
        } as unknown as ConversationNode,
      ],
      running: false,
    })
    expect(nodeTtftOnly.ttftSeconds).toBeCloseTo(0.15, 3)

    // Absent projections return honest null / defaults
    const emptyDerived = deriveSessionTelemetry({ nodes: [], running: false })
    expect(emptyDerived.usedTokens).toBeNull()
    expect(emptyDerived.ttftSeconds).toBeNull()
    expect(emptyDerived.tps).toBeNull()
    expect(emptyDerived.totalTokens).toBeNull()
    expect(emptyDerived.cacheHitRate).toBeNull()
  })

  it('derives own and direct-subagent tokens only from the supplied snapshot records', () => {
    const cache = {
      'sess-main': {
        sessionId: 'sess-main',
        updatedAt: 1000,
        cwd: '/repo',
        subagent: false,
        parentSessionId: '',
        calls: 1,
        hasModelDetail: true,
        days: { '2026-11-27': { calls: 1, input: 1000, output: 500, cacheRead: 0, cacheWrite: 0, total: 1500, hours: [], models: {} } },
      },
      'sess-sub-1': {
        sessionId: 'sess-sub-1',
        updatedAt: 1001,
        cwd: '/repo',
        subagent: true,
        parentSessionId: 'sess-main',
        calls: 1,
        hasModelDetail: true,
        days: { '2026-11-27': { calls: 1, input: 400, output: 200, cacheRead: 0, cacheWrite: 0, total: 600, hours: [], models: {} } },
      },
    }
    const storage = {
      getItem: () => JSON.stringify(cache),
      setItem: vi.fn(),
    }
    const collector = new UsageCollector({
      getConnection: () => undefined,
      getSessions: () => undefined,
      getWorkspaces: () => undefined,
      storage,
    })

    expect(deriveUsageSubagentSplit(collector.getSnapshot().records, '')).toEqual({ subagents: 0, ownTokens: 0, delegatedTokens: 0 })
    expect(deriveUsageSubagentSplit(collector.getSnapshot().records, 'sess-main')).toEqual({
      subagents: 1,
      ownTokens: 1500,
      delegatedTokens: 600,
    })
    const records = collector.getSnapshot().records
    expect(deriveUsageSubagentSplit(records, 'missing')).toEqual({ subagents: 0, ownTokens: 0, delegatedTokens: 0 })
    expect(deriveUsageSubagentSplit(records, 'sess-sub-1')).toEqual({ subagents: 0, ownTokens: 600, delegatedTokens: 0 })
    const serialized = JSON.stringify(records)
    const child = records.find(record => record.sessionId === 'sess-sub-1')!
    const extended = [
      ...records,
      { ...child, sessionId: 'grandchild', parentSessionId: 'sess-sub-1' },
      { ...child, sessionId: 'different-parent', parentSessionId: 'other' },
      { ...child, sessionId: 'not-subagent', subagent: false },
      { ...child, sessionId: 'second-child' },
    ]
    expect(deriveUsageSubagentSplit(extended, 'sess-main')).toEqual({ subagents: 2, ownTokens: 1500, delegatedTokens: 1200 })
    expect(deriveUsageSubagentSplit(records, 'sess-main')).toEqual({ subagents: 1, ownTokens: 1500, delegatedTokens: 600 })
    expect(JSON.stringify(records)).toBe(serialized)
    collector.destroy()
  })
})

function sampledPressure(projectedTokens: number | undefined, contextWindow = 1_000_000) {
  return { projectedTokens, sampledContext: { provider: 'fixture', model: 'deepseek-v4-pro', contextWindow } }
}

describe('Feature #17 PrismTelemetryBar component', () => {
  it('keeps usage attached to the sampled model and its capacity during a route change', () => {
    const telemetry = deriveSessionTelemetry({
      nodes: [], running: true,
      contextPressure: { pressureTokens: 50_000, projectedTokens: 55_000, contextWindow: 256_000,
        sampledContext: { provider: 'original-provider', model: 'sampled-model', contextWindow: 64_000 } },
    })
    expect(telemetry.model).toBe('sampled-model')
    expect(telemetry.maxTokens).toBe(64_000)
    expect(telemetry.usedFraction).toBe(55_000 / 64_000)
  })

  function makeBarProps(overrides: {
    composerPhase?: 'blank' | 'draft' | 'active'
    pressure?: { projectedTokens: number; contextWindow: number }
    breakdown?: { systemTokens: number; messageTokens: number; toolsTokens: number }
  } = {}) {
    const handle = createPrismStore()
    const instance = handle.create()
    instance.actions.syncSettings(DEFAULT_PRISM_SETTINGS, 'memory', 1)
    instance.actions.syncEnvironment('en', 'dark')
    const useStore = (<T,>(selector: (s: ReturnType<typeof instance.store.getSnapshot>) => T) =>
      selector(instance.store.getSnapshot())) as never

    const setDraft = vi.fn()
    const projData: Record<string, unknown> = {
      contextPressure: sampledPressure(overrides.pressure?.projectedTokens ?? 860_000, overrides.pressure?.contextWindow),
      contextBreakdown: overrides.breakdown ?? { systemTokens: 100_000, messageTokens: 560_000, toolsTokens: 200_000 },
      tokenUsage: { uncachedInputTokens: 20_000, cacheReadTokens: 80_000, cacheWriteTokens: 0, outputTokens: 5_000 },
      sessionStats: { turns: 3, steps: 4, llmMs: 4000, toolMs: 1000, ttftMs: 1200, ttftSteps: 3, decodeMs: 2000, decodeTokens: 100 },
    }

    const collector = new UsageCollector({
      getConnection: () => undefined,
      getSessions: () => undefined,
      getWorkspaces: () => undefined,
      storage: { getItem: () => null, setItem: vi.fn() },
    })

    return {
      instance,
      projData,
      setDraft,
      collector,
      props: {
        sessionId: 's1',
        useSession: (fn: (s: unknown) => unknown) => fn({ composerPhase: overrides.composerPhase ?? 'active', running: false, chat: { legacy: { nodes: [] } } }),
        useProjection: (k: string) => projData[k],
        useInput: (select: (input: unknown) => unknown) => select({ phase: 'plain', draft: '', imageIds: [] }),
        inputActions: { setDraft },
        useSessions: () => undefined,
        useWorkspaces: () => undefined,
        useStore,
        actions: instance.actions,
        useUsage: bindSnapshotSelector(collector),
      } as unknown as ComponentProps<typeof PrismTelemetryBar>,
    }
  }

  it('shows native cache details independently and keeps the context illustration and toggle removed', () => {
    localStorage.setItem(CONTEXT_VIEW_STORAGE_KEY, 'ocean')
    const bar = makeBarProps()
    const view = render(<PrismTelemetryView {...bar.props} nodes={[]} running={false} composerPhase="active" emptyComposer illustratedContext={false} />)
    try {
      fireEvent.click(view.getByRole('button', { name: 'Cache Hit 80%' }))
      const cache = view.getByRole('dialog')
      expect(cache.textContent).toContain('80%')
      expect(cache.textContent).toContain('80k')
      expect(cache.textContent).toContain('100k')
      expect(cache.textContent).toContain('5k')
      fireEvent.keyDown(document, { key: 'Escape' })
      fireEvent.click(view.getByRole('button', { name: 'Context Window 86%' }))
      const context = view.getByRole('dialog')
      expect(context.querySelector('[data-prism-context-ocean]')).toBeNull()
      expect(context.querySelector('[data-prism-context-whale]')).toBeNull()
      expect(context.querySelector('[data-mode]')).toBeNull()
      expect(context.getAttribute('data-prism-context-view')).toBe('bar')
    } finally { view.unmount(); bar.collector.destroy() }
  })

  it('does not apply a later route’s capacity or selected model to an unattributed sample', () => {
    const bar = makeBarProps()
    bar.projData['contextPressure'] = { projectedTokens: 900_000, contextWindow: 1_000_000 }
    const view = render(<>
      <div data-model-selector-root><span data-model-label>Newly selected model</span></div>
      <PrismTelemetryBar {...bar.props} />
    </>)
    fireEvent.click(view.getByRole('button', { name: 'Context Window Context capacity unavailable' }))
    const card = view.getByRole('dialog')
    expect(card.textContent).toContain('900k tok · used')
    expect(card.textContent).not.toContain('Newly selected model')
    expect(card.querySelector('[data-prism-context-ocean]')).toBeNull()
    expect(card.querySelector('[data-ag-pulse-compact]')).toBeNull()
    view.unmount()
    bar.collector.destroy()
  })

  it('portals both cards above a clipped 390px composer and preserves inside-pointer interactions and Escape focus', () => {
    localStorage.setItem(CONTEXT_VIEW_STORAGE_KEY, 'bar')
    const measure = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const width = this.id === 'context-card' ? 366 : this.id === 'speed-card' ? 224 : 28
      const height = this.id === 'context-card' ? 300 : this.id === 'speed-card' ? 130 : 28
      if (this.id === 'context-card' || this.id === 'speed-card') return { left: 0, top: 0, x: 0, y: 0, right: width, bottom: height, width, height, toJSON: () => ({}) }
      if (this.matches('[data-card="context"]')) return { left: 283, top: 620, x: 283, y: 620, right: 311, bottom: 648, width, height, toJSON: () => ({}) }
      return new DOMRect()
    })
    vi.stubGlobal('innerWidth', 390)
    vi.stubGlobal('innerHeight', 700)
    const bar = makeBarProps()
    const view = render(<PrismTelemetryBar {...bar.props} />)
    view.container.style.overflow = 'hidden'
    const trigger = view.container.querySelector('[data-card="context"]') as HTMLButtonElement
    try {
      fireEvent.click(trigger)
      const context = view.baseElement.querySelector('#context-card') as HTMLElement
      expect(context.parentElement).toBe(document.body)
      expect(view.container.contains(context)).toBe(false)
      expect(context.style.position).toBe('fixed')
      expect(context.style.left).toBe('12px')
      expect(context.style.top).toBe('310px')
      expect(context.style.maxWidth).toBe('366px')
      expect(view.container.querySelectorAll('button')).toHaveLength(2)
      const speedButton = context.querySelector('[data-card="speed"]')!
      fireEvent.pointerDown(speedButton)
      expect(context.isConnected).toBe(true)
      fireEvent.click(speedButton)
      const speed = view.baseElement.querySelector('#speed-card') as HTMLElement
      expect(speed.parentElement).toBe(document.body)
      expect(context.isConnected).toBe(false)
      expect(speed.style.left).toBe('87px')
      expect(speed.style.top).toBe('480px')
      fireEvent.pointerDown(speed.querySelector('button')!)
      expect(speed.isConnected).toBe(true)
      expect(trigger.getAttribute('aria-expanded')).toBe('false')
      expect(speed.textContent).toContain('80%')
      fireEvent.click(trigger)
      expect(trigger.getAttribute('aria-expanded')).toBe('true')
      expect(view.baseElement.querySelector('#context-card')).not.toBeNull()
      fireEvent.pointerDown(trigger)
      expect(view.baseElement.querySelector('#context-card')).not.toBeNull()
      fireEvent.keyDown(view.getByRole('dialog'), { key: 'Escape' })
      expect(view.baseElement.querySelector('[role="dialog"]')).toBeNull()
      expect(document.activeElement).toBe(trigger)
      fireEvent.click(trigger)
      fireEvent.pointerDown(document.body)
      expect(view.baseElement.querySelector('[role="dialog"]')).toBeNull()
    } finally {
      view.unmount()
      bar.collector.destroy()
      measure.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  it.each([
    ['context', 'enabled'], ['context', 'telemetryModule'], ['context', 'unmount'],
    ['speed', 'enabled'], ['speed', 'telemetryModule'], ['speed', 'unmount'],
  ] as const)('removes the %s body portal on %s and leaves no reopened card', (card, reason) => {
    localStorage.setItem(CONTEXT_VIEW_STORAGE_KEY, 'bar')
    const bar = makeBarProps()
    const view = render(<PrismTelemetryBar {...bar.props} />)
    fireEvent.click(view.container.querySelector('[data-card="context"]')!)
    if (card === 'speed') fireEvent.click(view.baseElement.querySelector('[data-card="speed"]')!)
    const panel = view.baseElement.querySelector(`#${card}-card`)!
    expect(panel.parentElement).toBe(document.body)
    if (reason === 'unmount') view.unmount()
    else {
      bar.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, ...(reason === 'enabled' ? { enabled: false } : { telemetryModule: 'off' }) }, 'memory', 2)
      view.rerender(<PrismTelemetryBar {...bar.props} />)
      expect(view.container.querySelector('#ag-prism-pulse-bar')).toBeNull()
      bar.instance.actions.syncSettings(DEFAULT_PRISM_SETTINGS, 'memory', 3)
      view.rerender(<PrismTelemetryBar {...bar.props} />)
      expect(view.container.querySelector('[data-card="context"]')?.getAttribute('aria-expanded')).toBe('false')
    }
    expect(panel.isConnected).toBe(false)
    expect(document.body.querySelector('#context-card, #speed-card')).toBeNull()
    view.unmount()
    bar.collector.destroy()
  })

  it('shows the recorded composition estimates and uses a plain fill while the estimates are missing', () => {
    localStorage.setItem(CONTEXT_VIEW_STORAGE_KEY, 'ocean')
    const bar = makeBarProps({ breakdown: { systemTokens: 100, messageTokens: 300, toolsTokens: 0 } })
    const view = render(<PrismTelemetryBar {...bar.props} />)
    const trigger = view.getByRole('button', { name: 'Context Window 86%' })
    fireEvent.click(trigger)
    const card = view.getByRole('dialog')
    const system = view.getByRole('button', { name: 'System & Rules · ~100 tok' })
    fireEvent.focus(system)
    expect(card.textContent).toContain('System & Rules · ~100 tok')
    expect(view.queryByRole('button', { name: /^Tool schemas/ })).toBeNull()
    expect(card.querySelectorAll('[data-layer-slice]')).toHaveLength(2)

    delete bar.projData['contextBreakdown']
    view.rerender(<PrismTelemetryBar {...bar.props} />)
    expect(card.querySelectorAll('[data-layer-slice]')).toHaveLength(0)
    expect(card.querySelector<HTMLElement>('[data-prism-context-used]')?.style.width).toBe('86%')
    expect(card.textContent).toContain('86% used')
    expect(card.querySelector('[data-prism-context-ocean]')).not.toBeNull()
    view.unmount()
    bar.collector.destroy()
  })

  it('keeps cache misses visible when a cache hit rate rounds to a whole hundred', () => {
    localStorage.setItem(CONTEXT_VIEW_STORAGE_KEY, 'bar')
    const bar = makeBarProps()
    bar.projData['tokenUsage'] = { uncachedInputTokens: 1, cacheReadTokens: 9999, cacheWriteTokens: 0, outputTokens: 0 }
    const view = render(<PrismTelemetryBar {...bar.props} />)
    fireEvent.click(view.container.querySelector('[data-card="context"]')!)
    expect(view.baseElement.querySelector('[data-card="cache"]')?.lastElementChild?.textContent).toBe('<100%')
    view.unmount()
    bar.collector.destroy()
  })

  it('uses the sampled route instead of a newly selected model capacity and keeps the card usable', () => {
    localStorage.setItem(CONTEXT_VIEW_STORAGE_KEY, 'ocean')
    const bar = makeBarProps()
    bar.projData['contextPressure'] = { projectedTokens: 0, contextWindow: 1_000_000,
      sampledContext: { provider: 'legacy', model: 'sampled-without-capacity' } }
    const view = render(<PrismTelemetryBar {...bar.props} />)
    const trigger = view.getByRole('button', { name: 'Context Window Context capacity unavailable' })
    fireEvent.click(trigger)
    const card = view.getByRole('dialog')
    expect(card.textContent).toContain('0 tok · used')
    expect(card.textContent).toContain('sampled-without-capacity')
    expect(card.querySelector('[data-prism-context-ocean]')).toBeNull()
    expect(card.querySelector('[data-layer-slice], [data-ag-pulse-compact]')).toBeNull()
    expect(trigger.textContent).not.toContain('%')

    bar.projData['contextPressure'] = { contextWindow: 1_000_000,
      sampledContext: { provider: 'next', model: 'next-model', contextWindow: 1_000_000 } }
    view.rerender(<PrismTelemetryBar {...bar.props} />)
    expect(card.textContent).toContain('Context usage unavailable')
    expect(card.textContent).not.toContain('0 tok · used')

    bar.projData['contextPressure'] = { projectedTokens: 500_000, contextWindow: 1_000_000,
      sampledContext: { provider: 'next', model: 'next-model', contextWindow: 1_000_000 } }
    view.rerender(<PrismTelemetryBar {...bar.props} />)
    expect(card.textContent).toContain('50% used · 50% free')
    expect(card.querySelector('[data-prism-context-ocean]')).not.toBeNull()
    view.unmount()
    bar.collector.destroy()
  })

  it.each([
    [0, '0%', '100%'],
    [1, '<0.1%', '>99.9%'],
    [2700, '0.3%', '99.7%'],
    [470_000, '47%', '53%'],
    [470_500, '47.1%', '52.9%'],
    [999_999, '>99.9%', '<0.1%'],
    [1_000_000, '100%', '0%'],
  ])('reports nonzero and incomplete context occupancy without rounding to empty or full: %i', (tokens, used, free) => {
    localStorage.setItem(CONTEXT_VIEW_STORAGE_KEY, 'bar')
    const bar = makeBarProps({ pressure: { projectedTokens: tokens, contextWindow: 1_000_000 } })
    const view = render(<PrismTelemetryBar {...bar.props} />)
    const trigger = view.getByRole('button', { name: `Context Window ${used}` })
    fireEvent.click(trigger)
    expect(view.getByRole('dialog').textContent).toContain(`${used} used · ${free} free`)
    expect(view.getByRole('dialog').textContent).toContain(`${formatTelemetryTokens(tokens)} / 1M`)
    view.unmount()
    bar.collector.destroy()
  })

  it('returns focus to the native context trigger on Escape and clears stale dialogs', () => {
    const { props, collector } = makeBarProps()
    const view = render(<PrismTelemetryBar {...props} />)
    const trigger = view.getByRole('button', { name: /Context Window/ })
    expect(view.getAllByRole('button')).toEqual([view.container.querySelector('[data-ag-prism-inline-telemetry]'), trigger])
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog')
    fireEvent.click(trigger)
    expect(view.getByRole('dialog').contains(document.activeElement)).toBe(true)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    const dialog = view.getByRole('dialog')
    fireEvent.keyDown(dialog, { key: 'Escape', isComposing: true })
    expect(dialog.isConnected).toBe(true)
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(view.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    for (const projectedTokens of [undefined, Number.NaN, -1, Infinity]) {
      const unavailable = {
        ...props,
        useProjection: (() => ({ projectedTokens, contextWindow: 1_000_000 })) as typeof props.useProjection,
      }
      view.rerender(<PrismTelemetryBar {...unavailable} />)
      expect(view.queryByRole('button')).toBeNull()
    }
    view.rerender(<PrismTelemetryBar {...props} />)
    expect(view.queryByRole('dialog')).toBeNull()
    view.unmount()
    collector.destroy()
    vi.restoreAllMocks()
  })

  it('reacts to published usage records and derives the selected session split without a collector prop', async () => {
    localStorage.setItem(CONTEXT_VIEW_STORAGE_KEY, 'bar')
    const nowMs = Date.now()
    const collector = new UsageCollector({
      getConnection: () => ({ api: { sessions: {
        list: async () => ({ result: { ok: true, value: { items: [
          { sessionId: 's1', updatedAt: nowMs, projections: { values: { tokenUsage: { outputTokens: 1500 } } } },
          { sessionId: 'child', origin: 'subagent', parentSessionId: 's1', updatedAt: nowMs,
            projections: { values: { tokenUsage: { outputTokens: 600 } } } },
        ] } } }),
        history: async () => ({ result: { ok: false, error: { code: 'internal', message: 'history unavailable' } } }),
      } } }) as never,
      getSessions: () => undefined, getWorkspaces: () => undefined,
      storage: { getItem: () => null, setItem: vi.fn() },
    })
    const bar = makeBarProps()
    bar.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, motionLevel: 'off' }, 'memory', 1)
    const props = { ...bar.props, useUsage: bindSnapshotSelector(collector), useStore: bindSnapshotSelector(bar.instance.store) }
    const view = render(<PrismTelemetryBar {...props} />)
    fireEvent.click(view.container.querySelector('[data-card="context"]')!)
    expect(view.baseElement.querySelector('[data-ag-pulse-quotas]')).toBeNull()

    await act(async () => { await collector.refresh() })
    expect(view.baseElement.querySelector('[data-ag-pulse-quotas]')?.textContent).toBe('Main 1.5k · Sub(1) 600')
    expect(collector.getSnapshot().quotaSnapshot).toBeNull()

    view.rerender(<PrismTelemetryBar {...props} sessionId={'child' as never} />)
    expect(view.baseElement.querySelector('[data-ag-pulse-quotas]')).toBeNull()
    act(() => { bar.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'memory', 2) })
    expect(view.container.querySelector('#ag-prism-pulse-bar')).toBeNull()
    view.unmount()
    collector.destroy()
    bar.collector.destroy()
  })

  it('hides on blank hero or off mode; keeps its native seat despite Antigravity markers and renders details', async () => {
    const { instance, props } = makeBarProps({ composerPhase: 'blank' })
    const { container, baseElement, rerender } = render(<PrismTelemetryBar {...props} />)
    expect(container.querySelector('#ag-prism-pulse-bar')).toBeNull()

    // Active conversation renders bar
    const active = makeBarProps({ composerPhase: 'active' })
    rerender(<PrismTelemetryBar {...active.props} />)
    const bar = container.querySelector('#ag-prism-pulse-bar')
    expect(bar).not.toBeNull()
    expect(bar?.getAttribute('data-ag-prism-pulse-bar')).toBe('true')

    // Details use the existing context seat; throughput remains inside its popover.
    fireEvent.click(container.querySelector('[data-card="context"]')!)
    const speedBtn = baseElement.querySelector('[data-card="speed"]')!
    fireEvent.click(speedBtn)
    expect(baseElement.querySelector('#speed-card')).not.toBeNull()

    // Return to context details without changing the native trigger footprint.
    fireEvent.click(baseElement.querySelector('#speed-card button')!)
    const card = baseElement.querySelector('#context-card')!
    expect(card.getAttribute('data-prism-context-view')).toBe('ocean')
    expect(card.querySelector('[data-prism-context-ocean]')).not.toBeNull()

    // Hover + Focus/Blur layer slice updates readout
    const slice0 = card.querySelector('[data-layer-slice="0"]')!
    fireEvent.pointerEnter(slice0)
    expect(card.querySelector('[data-ag-pulse-telemetry-left]')?.textContent).toContain('System & Rules')
    fireEvent.pointerLeave(slice0)
    expect(card.querySelector('[data-ag-pulse-telemetry-left]')?.textContent).toContain('TTFT')
    fireEvent.focus(slice0)
    expect(card.querySelector('[data-ag-pulse-telemetry-left]')?.textContent).toContain('System & Rules')
    fireEvent.blur(slice0)
    expect(card.querySelector('[data-ag-pulse-telemetry-left]')?.textContent).toContain('TTFT')

    // Hide the illustration while keeping the same readout.
    const modeBtn = card.querySelector('[data-mode]')!
    fireEvent.click(modeBtn)
    expect(localStorage.getItem(CONTEXT_VIEW_STORAGE_KEY)).toBe('bar')
    expect(card.getAttribute('data-prism-context-view')).toBe('bar')
    expect(card.querySelector('[data-prism-context-ocean]')).toBeNull()

    // Quota groups render when QuotaSnapshotProvider returns live groups; test quota tabs + pace tiers + both mode
    vi.useFakeTimers()
    active.collector.setQuotaProvider({
      fetchSnapshot: async () => ({
        updatedAt: Date.now(),
        groups: [
          {
            id: 'deepseek',
            name: 'DeepSeek',
            fiveHour: { remaining: 0.10, resetAt: new Date(Date.now() + 3600_000).toISOString(), available: true },
            weekly: { remaining: 0.75, resetAt: new Date(Date.now() + 86400_000).toISOString(), available: true },
          },
          {
            id: 'extra',
            name: 'Extra',
            windows: {
              '5h': { remaining: 0.30, resetTime: Date.now() + 1800_000, available: true },
              weekly: { remaining: 0.85, resetTime: Date.now() + 86400_000, available: true },
            },
          },
          {
            id: 'okgroup',
            name: 'Healthy',
            fiveHour: { remaining: 0.90, expired: true, available: true },
            weekly: { remaining: 0.5, available: false },
          },
          {
            id: 'bad-rem',
            name: 'InvalidRem',
            fiveHour: { remaining: Number.NaN, available: true },
            weekly: { remaining: 0.6, available: true },
          },
          {
            id: 'unnamed-id',
            name: '',
            fiveHour: { remaining: 0.6, resetTime: Date.now() + 300_000, available: true },
          },
          {
            id: '',
            name: '',
            fiveHour: { remaining: 0.7, available: true },
          },
        ],
      }),
    })
    await act(async () => {
      await active.collector.refreshQuotas()
    })
    active.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, telemetryQuotaMode: 'both' }, 'memory', 2)
    rerender(<PrismTelemetryBar {...active.props} />)
    expect(baseElement.querySelector('[data-ag-pulse-quotas]')).not.toBeNull()

    // Switch quota tabs: DeepSeek (low pace / warnTier 2) -> Extra (tight) -> Healthy (ok) -> unnamed-id -> '' (fallback title)
    const tabs = Array.from(baseElement.querySelectorAll('[data-ag-pulse-quotas] button'))
    fireEvent.click(tabs[0]!)
    expect(baseElement.querySelector('[data-pace="low"]')).not.toBeNull()
    fireEvent.click(tabs[1]!)
    expect(baseElement.querySelector('[data-pace="tight"]')).not.toBeNull()
    fireEvent.click(tabs[2]!)
    expect(baseElement.querySelector('[data-pace="ok"]')).not.toBeNull()
    fireEvent.click(tabs[4]!)
    expect(baseElement.querySelector('[data-ag-pulse-quotas]')?.textContent).toContain('unnamed-id')
    fireEvent.click(tabs[5]!)
    expect(baseElement.querySelector('[data-ag-pulse-quotas]')?.textContent).toContain('Model Quota')

    // Click cache chip -> opens speed card; pointerdown outside closes it
    fireEvent.click(baseElement.querySelector('[data-card="cache"]')!)
    expect(baseElement.querySelector('#speed-card')).not.toBeNull()
    fireEvent.pointerDown(document.body)
    expect(baseElement.querySelector('#speed-card')).toBeNull()

    // Light mode + mono/iris/amber + sub-80% critical=false + absent projections
    const nonCrit = makeBarProps({
      composerPhase: 'active',
      pressure: undefined as never,
    })
    nonCrit.instance.actions.syncEnvironment('en', 'light')
    nonCrit.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, accentTone: 'iris', telemetryModule: 'on', targetFps: 'native' }, 'memory', 3)
    const emptyProjProps = {
      ...nonCrit.props,
      useProjection: (() => undefined) as never,
    }
    rerender(<PrismTelemetryBar {...emptyProjProps} />)
    expect(container.querySelector('#ag-prism-pulse-bar')).toBeNull()
    nonCrit.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, accentTone: 'mono', targetFps: '120' }, 'memory', 4)
    rerender(<PrismTelemetryBar {...emptyProjProps} />)
    nonCrit.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, palette: 'warm', accentTone: 'cobalt', targetFps: '120' }, 'memory', 5)
    rerender(<PrismTelemetryBar {...emptyProjProps} />)
    nonCrit.instance.actions.syncEnvironment('en', 'dark')
    nonCrit.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, accentTone: 'mono', targetFps: '120' }, 'memory', 6)
    rerender(<PrismTelemetryBar {...emptyProjProps} />)
    nonCrit.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, accentTone: 'amber', targetFps: '180' }, 'memory', 7)
    rerender(<PrismTelemetryBar {...emptyProjProps} />)

    // Antigravity plugins have no ownership of the Harness context seat.
    ;(window as unknown as Record<string, unknown>).__agPulseRuntimeBridge = {}
    rerender(<PrismTelemetryBar {...active.props} />)
    expect(container.querySelector('[data-card="context"]')).not.toBeNull()
    delete (window as unknown as Record<string, unknown>).__agPulseRuntimeBridge

    const ext = document.createElement('div')
    ext.id = 'ag-pulse-status-bar'
    document.body.appendChild(ext)
    rerender(<PrismTelemetryBar {...active.props} />)
    expect(container.querySelector('[data-card="context"]')).not.toBeNull()
    ext.remove()

    // telemetryModule === 'off' hides bar
    active.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, telemetryModule: 'off' }, 'memory', 6)
    rerender(<PrismTelemetryBar {...active.props} />)
    expect(container.querySelector('#ag-prism-pulse-bar')).toBeNull()

    vi.useRealTimers()
    void instance
  })

  it('keeps invalid telemetry values out of the context calculation', () => {
    const badWin = deriveSessionTelemetry({
      nodes: [{ kind: 'assistant', id: 'a1', turn: 1 } as unknown as ConversationNode],
      running: false,
      contextPressure: sampledPressure(128_000, Infinity),
      contextBreakdown: { systemTokens: Infinity, messageTokens: Number.NaN, toolsTokens: 10_000 },
      sessionStats: {
        turns: Number.NaN,
        steps: 1,
        llmMs: 1000,
        toolMs: 500,
        ttftMs: 100,
        ttftSteps: 1,
        decodeMs: 500,
        decodeTokens: 20,
      },
    })
    expect(badWin.maxTokens).toBeNull()
    expect(Number.isFinite(badWin.usedFraction)).toBe(true)
    expect(badWin.composition).toBeNull()
    expect(badWin.rounds).toBe(1)
  })

  it('covers subagent badges, critLight, latestTps===null, ResizeObserver parentElement fallback, localStorage throw, and non-Escape keydown', () => {
    const origRo = globalThis.ResizeObserver
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage disabled')
    })
    try {
      const roCallbacks: ResizeObserverCallback[] = []
      globalThis.ResizeObserver = class MockRO2 {
        constructor(cb: ResizeObserverCallback) { roCallbacks.push(cb) }
        observe = vi.fn()
        unobserve = vi.fn()
        disconnect = vi.fn()
      }

      // Detached container -> toolbar === null early return inside ResizeObserver effect
      const detached = document.createElement('div')
      const detachedBar = makeBarProps({ composerPhase: 'active' })
      const detachedRender = render(<PrismTelemetryBar {...detachedBar.props} />, { container: detached })
      detachedRender.unmount()

      getItemSpy.mockRestore()
      localStorage.setItem(CONTEXT_VIEW_STORAGE_KEY, 'bar')

      // Parent div without [data-composer-toolbar], clientWidth===0, getBoundingClientRect().width 0 then 500
      const plainHostParent = document.createElement('div')
      let rectW = 0
      Object.defineProperty(plainHostParent, 'clientWidth', { configurable: true, value: 0 })
      plainHostParent.getBoundingClientRect = () => ({
        left: 0, top: 0, width: rectW, height: 40, right: rectW, bottom: 40, x: 0, y: 0, toJSON: () => ({}),
      })
      document.body.appendChild(plainHostParent)

      const bar = makeBarProps({
        composerPhase: 'active',
        pressure: { projectedTokens: 900_000, contextWindow: 1_000_000 },
        breakdown: { systemTokens: 100_000, messageTokens: 800_000, toolsTokens: 0 },
      })
      bar.instance.actions.syncEnvironment('en', 'light') // critLight!

      // Collector with child subagent session -> telemetry.subagents > 0 without quotaGroups
      const subCollector = new UsageCollector({
        getConnection: () => undefined,
        getSessions: () => undefined,
        getWorkspaces: () => undefined,
        storage: {
          getItem: () => JSON.stringify({
            s1: {
              sessionId: 's1',
              updatedAt: 1000,
              cwd: '/repo',
              subagent: false,
              parentSessionId: '',
              calls: 1,
              hasModelDetail: false,
              days: { '2026-11-27': { calls: 1, input: 800, output: 200, cacheRead: 0, cacheWrite: 0, total: 1000, hours: [], models: {} } },
            },
            's-sub': {
              sessionId: 's-sub',
              updatedAt: 1001,
              cwd: '/repo',
              subagent: true,
              parentSessionId: 's1',
              calls: 1,
              hasModelDetail: false,
              days: { '2026-11-27': { calls: 1, input: 3000, output: 1000, cacheRead: 0, cacheWrite: 0, total: 4000, hours: [], models: {} } },
            },
          }),
          setItem: vi.fn(),
        },
      })
      subCollector.attach()

      // Override sessionStats so latestTps === null while tps > 0 (decodeMs: 0, decodeTokens: 0, totalTokens > 0, llmMs > 0)
      const propsWithSub = {
        ...bar.props,
        useUsage: bindSnapshotSelector(subCollector),
        useProjection: (k: string) => {
          if (k === 'contextPressure') return sampledPressure(900_000)
          if (k === 'contextBreakdown') return { systemTokens: 100_000, messageTokens: 800_000, toolsTokens: 0 }
          if (k === 'tokenUsage') return { uncachedInputTokens: 20_000, cacheReadTokens: 80_000, cacheWriteTokens: 0, outputTokens: 5_000 }
          if (k === 'sessionStats') return { turns: 2, steps: 2, llmMs: 2000, toolMs: 500, ttftMs: 500, ttftSteps: 1, decodeMs: 0, decodeTokens: 0 }
          return undefined
        },
      } as unknown as ComponentProps<typeof PrismTelemetryBar>

      const { container, baseElement, unmount } = render(<PrismTelemetryBar {...propsWithSub} />,
        { container: plainHostParent, baseElement: document.body })
      rectW = 500
      act(() => {
        roCallbacks[roCallbacks.length - 1]?.([], {} as ResizeObserver)
      })

      fireEvent.click(container.querySelector('[data-card="context"]')!)
      expect(baseElement.querySelector('[data-ag-pulse-quotas]')?.textContent).toBe('Main 1k · Sub(1) 4k')
      fireEvent.click(baseElement.querySelector('[data-mode]')!)
      expect(baseElement.querySelector('[data-prism-context-ocean]')).not.toBeNull()
      expect(baseElement.querySelector('[data-layer-slice="2"]')).toBeNull()
      expect(baseElement.querySelector('[data-ag-pulse-quotas]')?.textContent).toContain('Sub(1)')

      // Non-Escape keydown leaves card open
      fireEvent.keyDown(document, { key: 'Enter' })
      expect(baseElement.querySelector('#context-card')).not.toBeNull()

      subCollector.destroy()
      unmount()
      plainHostParent.remove()
    } finally {
      getItemSpy.mockRestore()
      globalThis.ResizeObserver = origRo
    }
  })
})
