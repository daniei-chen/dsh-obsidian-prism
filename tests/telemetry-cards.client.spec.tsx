// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PrismTelemetryView } from '../src/theme/client/ui/PrismTelemetryBar.tsx'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'

vi.mock('../src/theme/client/runtime/context-bottle.ts', () => ({ mountContextBottle: () => ({ wake: vi.fn(), dispose: vi.fn() }) }))

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function fixture(contextWindow?: number, motionLevel: 'off' | 'standard' = 'standard') {
  const projections = {
    contextPressure: { projectedTokens: 99100, sampledContext: { provider: 'deepseek', model: 'flash', contextWindow } },
    tokenUsage: { uncachedInputTokens: 80000, outputTokens: 13200, cacheReadTokens: 1520000, cacheWriteTokens: 0 },
    sessionStats: { turns: 2, steps: 2, llmMs: 18000, toolMs: 0, ttftMs: 2960, ttftSteps: 2, decodeMs: 16000, decodeTokens: 3200 },
  }
  const props = { sessionId: 'fixture', inputActions: { setDraft: vi.fn() }, nodes: [], running: false,
    composerPhase: 'active', emptyComposer: true, illustratedContext: false,
    useProjection: (name: keyof typeof projections) => projections[name],
    useUsage: (selector: (value: unknown) => unknown) => selector({ records: [], quotaSnapshot: null }),
    useStore: (selector: (value: unknown) => unknown) => selector({ settings: { ...DEFAULT_PRISM_SETTINGS, motionLevel }, localeCode: 'zh-CN', colorScheme: 'light', osReducedMotion: false }) }
  return render(<PrismTelemetryView {...props as never} />)
}

describe('native metric cards', () => {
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
