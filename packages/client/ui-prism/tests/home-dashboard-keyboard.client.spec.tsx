// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { extractUsageFromEvents } from '../src/client/runtime/usage-core.ts'
import type { UsageCollectorSnapshot } from '../src/client/runtime/usage-collector.ts'
import { createPrismStore } from '../src/client/store.ts'
import { HomeStudioPanel } from '../src/client/ui/HomeStudioPanel.tsx'
import { PrismHomeWidget } from '../src/client/ui/PrismHomeWidget.tsx'
import { DEFAULT_PRISM_SETTINGS } from '../src/shared/schema.ts'

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
})

function usage(): UsageCollectorSnapshot {
  const now = Date.now()
  return {
    records: [extractUsageFromEvents('session', '/workspace', now, [{ event: {
      type: 'assistant/message', seq: 1, time: now,
      data: { usage: { inputTokens: 100, outputTokens: 20 }, message: { source: { model: 'deepseek-v4-flash' } } },
    } }])],
    activeCwd: '/workspace', loading: false, quotaLoading: false, quotaSnapshot: null, lastUpdatedAt: now,
  }
}

describe('Home Studio keyboard access', () => {
  it('uses one heatmap tab stop with day/week arrows, column and whole-range Home/End', () => {
    const view = render(<HomeStudioPanel snapshot={usage()} refreshQuotas={async () => {}} localeCode="en" />)
    const heatmap = view.getByRole('group', { name: '26-Week Activity Heatmap' })
    const dates = within(heatmap).getAllByRole('button')
    const latest = dates.length - 1
    expect(dates.length).toBeGreaterThan(180)
    expect(dates.filter(button => button.tabIndex === 0)).toEqual([dates[latest]])
    dates[latest]!.focus()
    const navigate = (key: string, index: number, ctrlKey = false) => {
      fireEvent.keyDown(document.activeElement!, { key, ctrlKey })
      expect(document.activeElement).toBe(dates[index])
      expect(dates.filter(button => button.tabIndex === 0)).toEqual([dates[index]])
      expect(view.getByRole('tooltip').textContent).toContain(dates[index]!.getAttribute('data-date'))
    }
    navigate('ArrowLeft', latest - 7)
    navigate('ArrowDown', latest - 6)
    navigate('ArrowUp', latest - 7)
    navigate('Home', Math.floor((latest - 7) / 7) * 7)
    navigate('End', Math.min(Math.floor((latest - 7) / 7) * 7 + 6, latest))
    navigate('Home', 0, true)
    navigate('ArrowLeft', 0)
    navigate('ArrowUp', 0)
    navigate('ArrowRight', 7)
    navigate('ArrowUp', 7)
    navigate('End', latest, true)
    navigate('ArrowRight', latest)
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' })
    expect(document.activeElement).toBe(dates[latest])
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(view.queryByRole('tooltip')).toBeNull()

    fireEvent.click(view.getByRole('tab', { name: 'Models' }))
    fireEvent.click(view.getByRole('tab', { name: 'Overview' }))
    expect(within(view.getByRole('group', { name: '26-Week Activity Heatmap' })).getAllByRole('button').filter(button => button.tabIndex === 0)).toHaveLength(1)
  })

  it('exposes the selected workspace scope and date range', () => {
    const view = render(<HomeStudioPanel snapshot={usage()} refreshQuotas={async () => {}} localeCode="en" />)
    const scope = within(view.getByRole('group', { name: 'Workspace scope' }))
    const range = within(view.getByRole('group', { name: 'Date range' }))
    expect(scope.getByRole('button', { name: 'All', pressed: true })).toBeTruthy()
    fireEvent.click(scope.getByRole('button', { name: 'Current' }))
    expect(scope.getByRole('button', { name: 'Current', pressed: true })).toBeTruthy()
    expect(scope.getByRole('button', { name: 'All', pressed: false })).toBeTruthy()
    fireEvent.click(range.getByRole('button', { name: '7d' }))
    expect(range.getByRole('button', { name: '7d', pressed: true })).toBeTruthy()
    expect(range.getAllByRole('button', { pressed: true })).toHaveLength(1)
  })

  it.each(['composer', 'successor', 'failure'] as const)('returns focus after confirmed closure while respecting %s', async (outcome) => {
    const root = document.createElement('div')
    root.setAttribute('data-composer-root', '')
    const composer = document.createElement('textarea')
    composer.value = 'Resident draft'
    root.appendChild(composer)
    const successor = document.createElement('button')
    document.body.append(root, successor)
    const instance = createPrismStore().create()
    instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, homeLayout: 'studio' }, 'memory', 1)
    instance.actions.syncEnvironment('en', 'dark')
    const snapshot = usage()
    let settle!: () => void
    let reject!: (error: Error) => void
    const result = new Promise<void>((resolve, fail) => { settle = resolve; reject = fail })
    const closeDashboard = vi.fn(() => result)
    const view = render(<PrismHomeWidget
      useSessions={(() => undefined) as never}
      useWorkspaces={(() => undefined) as never}
      useStore={bindSnapshotSelector(instance.store)} actions={instance.actions}
      useUsage={bindSnapshotSelector({ getSnapshot: () => snapshot, subscribe: () => () => {} })}
      refreshQuotas={async () => {}} closeDashboard={closeDashboard}
    />)
    const close = view.getByRole('button', { name: 'Close dashboard (restore in Settings)' })
    close.focus()
    fireEvent.click(close)
    expect(closeDashboard).toHaveBeenCalledOnce()
    if (outcome === 'failure') {
      await act(async () => { reject(new Error('disk unavailable')); await Promise.resolve() })
      expect(view.getByRole('alert')).toBeTruthy()
      expect(document.activeElement).toBe(close)
      expect(view.getByRole('region', { name: 'Home Studio Dashboard' })).toBeTruthy()
    } else {
      act(() => { instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, homeLayout: 'classic' }, 'memory', 2) })
      if (outcome === 'successor') successor.focus()
      await act(async () => { settle(); await result })
      expect(view.queryByRole('region', { name: 'Home Studio Dashboard' })).toBeNull()
      expect(document.activeElement).toBe(outcome === 'successor' ? successor : composer)
    }
    expect(composer.value).toBe('Resident draft')
  })
})
