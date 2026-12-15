// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UsageCollectorSnapshot } from '../src/theme/client/runtime/usage-collector.ts'
import type { SessionDailyModelRollup } from '../src/theme/client/runtime/usage-core.ts'
import { HomeStudioPanel } from '../src/theme/client/ui/HomeStudioPanel.tsx'

const today = '2026-12-15'
function record(id: string, total: number, cwd = 'D:/one', date = today): SessionDailyModelRollup {
  const model = { total, input: total - 10, cacheRead: 2, cacheWrite: 3, output: 5, missingCacheInput: 0, calls: 1 }
  return {
    sessionId: `${id}-${date}`, cwd, updatedAt: Date.now(), subagent: false, parentSessionId: '', calls: 1, hasModelDetail: true,
    days: { [date]: { ...model, hours: [], models: { [id]: model } } },
  }
}

const records = [record('alpha', 147), record('beta', 200, 'D:/two')]
function panel(snapshot: Partial<UsageCollectorSnapshot> = {}) {
  return <HomeStudioPanel localeCode="en" motionLevel="off" snapshot={{ records, activeCwd: 'D:\\ONE\\', loading: false,
    quotaLoading: false, quotaSnapshot: null, lastUpdatedAt: 0, ...snapshot }} />
}

beforeEach(() => { vi.setSystemTime(new Date(`${today}T12:00:00`)) })
afterEach(() => {
  cleanup()
  window.localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Home Studio workspace and actions', () => {
  it('falls back from Current with an explanation and fresh All data, without reapplying a stale choice', () => {
    const view = render(panel())
    const group = within(view.getByRole('group', { name: 'Workspace scope' }))
    const all = group.getByRole('button', { name: 'All' })
    const current = group.getByRole('button', { name: 'Current' }) as HTMLButtonElement
    fireEvent.keyDown(all, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(current)
    expect(current.getAttribute('aria-pressed')).toBe('true')
    expect(view.getByRole('tabpanel').textContent).toContain('147')
    view.rerender(panel({ activeCwd: '' }))
    expect(current.disabled).toBe(true)
    expect(current.getAttribute('aria-pressed')).toBe('false')
    expect(all.getAttribute('aria-pressed')).toBe('true')
    expect(document.activeElement).toBe(all)
    expect(view.getByRole('status').id).toBe(current.getAttribute('aria-describedby'))
    expect(view.getByRole('status').textContent).toMatch(/directory unavailable/i)
    expect(view.getByRole('tabpanel').textContent).toContain('347')
    expect(view.container.querySelector(`[data-date="${today}"]`)?.getAttribute('aria-label')).toBe(`${today}: 347`)
    fireEvent.keyDown(all, { key: 'End' })
    expect(document.activeElement).toBe(all)
    view.rerender(panel({ activeCwd: 'D:/two' }))
    expect(all.getAttribute('aria-pressed')).toBe('true')
    expect(view.queryByRole('status')).toBeNull()
    fireEvent.click(current)
    expect(view.getByRole('tabpanel').textContent).toContain('200')
    view.rerender(panel({ activeCwd: 'D:/empty' }))
    expect(current.getAttribute('aria-pressed')).toBe('true')
    expect(view.container.querySelector('[data-prism-home-empty="overview"]')).not.toBeNull()
    expect(view.container.querySelector('[data-ag-cs-home-heat]')).toBeNull()
  })

  it('updates Models too, including changed records when the directory becomes whitespace', () => {
    const view = render(panel())
    fireEvent.click(view.getByRole('tab', { name: 'Models' }))
    fireEvent.click(view.getByRole('button', { name: 'Current' }))
    expect(view.getByRole('rowheader').textContent).toBe('alpha')
    const range = view.getByRole('button', { name: '30d' })
    range.focus()
    view.rerender(panel({ activeCwd: '  ', records: [record('new', 245, 'D:/other')] }))
    expect(document.activeElement).toBe(range)
    expect(view.getByRole('rowheader').textContent).toBe('new')
    expect(view.getByRole('img', { name: 'Daily Model Usage' }).querySelector('g[data-date] title')?.textContent).toContain('245')
    view.rerender(panel({ records: [] }))
    expect(view.queryByRole('table')).toBeNull()
    expect(view.container.querySelector('[data-prism-home-empty="models"]')).not.toBeNull()
  })

  it('keeps Inspect without a provider, transfers focus to Quotas and separates quota loading from usage', () => {
    const view = render(panel({ loading: true, records: [] }))
    fireEvent.click(view.container.querySelector('[data-ag-hs-expand]')!)
    const side = view.getByRole('region', { name: 'Quotas' })
    expect(side.querySelector('[data-ag-hs-sync]')).toBeNull()
    const inspect = within(side).getByRole('button', { name: 'Inspect' })
    fireEvent.click(inspect)
    expect(view.getByRole('tabpanel').id).toBe(inspect.getAttribute('aria-controls'))
    expect(view.getByRole('tabpanel').getAttribute('aria-busy')).toBe('false')
    expect(document.activeElement).toBe(view.getByRole('tab', { name: 'Quotas', selected: true }))
    expect(view.queryByRole('group')).toBeNull()
    expect(view.queryByRole('meter')).toBeNull()
    expect(view.queryByRole('button', { name: 'Refresh' })).toBeNull()
    expect(view.getByText('Waiting for live quota snapshot')).toBeTruthy()
    expect(view.queryByText('Aggregating session usage...')).toBeNull()
    const updatedAt = Date.now() - 5000
    view.rerender(panel({ lastUpdatedAt: Date.now(), quotaSnapshot: { updatedAt, groups: [] } }))
    expect(view.container.querySelector('time')?.dateTime).toBe(new Date(updatedAt).toISOString())
  })

  it('wraps enabled tabs and range choices without swallowing modified keys or losing per-tab ranges', () => {
    const view = render(panel({ records: [] }))
    const overview = view.getByRole('tab', { name: 'Overview' })
    const models = view.getByRole('tab', { name: 'Models' })
    const quotas = view.getByRole('tab', { name: 'Quotas' })
    const range = () => within(view.getByRole('group', { name: 'Date range' }))
    fireEvent.keyDown(range().getByRole('button', { name: 'All' }), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(range().getByRole('button', { name: '7d', pressed: true }))
    fireEvent.keyDown(overview, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(quotas)
    fireEvent.keyDown(quotas, { key: 'Home' })
    fireEvent.keyDown(overview, { key: 'ArrowRight', isComposing: true })
    fireEvent.keyDown(overview, { key: 'End', ctrlKey: true })
    expect(document.activeElement).toBe(overview)
    fireEvent.keyDown(overview, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(models)
    expect(models.tabIndex).toBe(0)
    expect(overview.tabIndex).toBe(-1)
    fireEvent.keyDown(range().getByRole('button', { name: '30d', pressed: true }), { key: 'End' })
    expect(document.activeElement).toBe(range().getByRole('button', { name: '90d', pressed: true }))
    fireEvent.keyDown(models, { key: 'Home' })
    expect(range().getByRole('button', { name: '7d', pressed: true })).toBeTruthy()
  })
})

describe('Home Studio model detail', () => {
  const usage = Array.from({ length: 8 }, (_, i) => record(`model-${i}`, (i + 1) * 100))

  it('exposes every plotted model with matching colours and shares, including rows beyond the cap', () => {
    const view = render(panel({ records: [...usage, record('model-7', 400, 'D:/one', '2026-12-14')] }))
    fireEvent.click(view.getByRole('tab', { name: 'Models' }))
    const table = view.getByRole('table')
    const chart = view.getByRole('img', { name: 'Daily Model Usage' })
    const bars = Array.from(chart.querySelectorAll(`g[data-date="${today}"] rect`))
    expect(bars.map(bar => bar.getAttribute('data-model-id'))).toEqual(usage.map(r => r.sessionId.split('-2026')[0]).reverse())
    expect(chart.querySelector(`g[data-date="${today}"] title`)?.textContent).toBe(`${today} · 3,600`)
    expect(within(table).getAllByRole('rowheader')).toHaveLength(6)
    const leading = within(table).getByRole('row', { name: /model-7/ })
    expect(leading.title).toContain('Sessions: 2')
    expect(within(leading).getAllByRole('cell').map(cell => cell.title)).toEqual(['1,190', '4', '10', '1,200'])
    expect(leading.textContent).toContain('30.0%')
    const more = view.getByRole('button', { name: 'Show more (2)', expanded: false })
    expect(more.getAttribute('aria-controls')).toBe(table.id)
    more.focus()
    fireEvent.click(more)
    expect(view.getByRole('button', { name: 'Show less', expanded: true })).toBe(document.activeElement)
    const headers = within(table).getAllByRole('rowheader')
    expect(headers.map(header => header.textContent)).toEqual(bars.map(bar => bar.getAttribute('data-model-id')))
    headers.forEach((header, i) => {
      expect(header.closest('[role="row"]')?.getAttribute('data-model-id')).toBe(header.textContent)
      expect(header.firstElementChild?.getAttribute('style')).toContain(bars[i].getAttribute('fill'))
    })
    fireEvent.click(more)
    expect(within(table).queryByRole('rowheader', { name: 'model-0' })).toBeNull()
  })

  it('keeps legible date ticks ending today as the panel narrows, and disposes the observer on tab change', () => {
    let resize!: () => void
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback }
      observe() {}
      disconnect = disconnect
    })
    const days = Array.from({ length: 10 }, (_, i) => record('alpha', (i + 1) * 100, 'D:/one', `2026-12-${String(i + 6).padStart(2, '0')}`))
    const view = render(panel({ records: days }))
    fireEvent.click(view.getByRole('tab', { name: 'Models' }))
    const chart = view.getByRole('img', { name: 'Daily Model Usage' })
    const labels = () => Array.from(chart.querySelectorAll('text[data-date]'))
    let width = 660
    Object.defineProperty(chart, 'clientWidth', { get: () => width })
    act(resize)
    expect(labels()).toHaveLength(10)
    expect(labels()[0].textContent).toBe('12/6')
    expect(chart.querySelectorAll('text:not([data-date])')).toHaveLength(5)
    expect(chart.querySelector('circle')).not.toBeNull()
    width = 226
    act(resize)
    const narrow = labels()
    expect(narrow.length).toBeLessThan(10)
    expect(narrow.length).toBeGreaterThan(1)
    expect(narrow.at(-1)?.textContent).toBe('12/15')
    const centres = narrow.map(label => Number(label.getAttribute('x')))
    expect(centres[0]).toBeGreaterThanOrEqual(16)
    expect(centres.at(-1)).toBeLessThanOrEqual(164)
    centres.slice(1).forEach((x, i) => expect(x - centres[i]).toBeGreaterThanOrEqual(40))
    fireEvent.click(view.getByRole('tab', { name: 'Quotas' }))
    expect(disconnect).toHaveBeenCalledOnce()
  })
})

describe('Home Studio heatmap', () => {
  it('flips and clamps a pointer tip using measured bounds, follows scrolling and dismisses on leave or Escape', () => {
    const view = render(panel())
    const anchor = view.container.querySelector<HTMLButtonElement>(`[data-date="${today}"]`)!
    let bounds = new DOMRect(1, 2, 10, 10)
    vi.spyOn(anchor, 'getBoundingClientRect').mockImplementation(() => bounds)
    vi.spyOn(HTMLDivElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'tooltip' ? new DOMRect(0, 0, 116, 28) : new DOMRect()
    })
    fireEvent.pointerEnter(anchor)
    const tip = view.getByRole('tooltip')
    expect(anchor.getAttribute('aria-describedby')).toBe(tip.id)
    expect(tip.style.left).toBe('6px')
    expect(tip.style.top).toBe('18px')
    bounds = new DOMRect(window.innerWidth - 12, window.innerHeight - 11, 10, 10)
    fireEvent.scroll(view.container.querySelector('[data-ag-cs-home-panel]')!)
    expect(tip.style.left).toBe(`${window.innerWidth - 122}px`)
    expect(tip.style.top).toBe(`${window.innerHeight - 45}px`)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(view.queryByRole('tooltip')).toBeNull()
    fireEvent.pointerEnter(anchor)
    fireEvent.pointerLeave(anchor)
    expect(view.queryByRole('tooltip')).toBeNull()
    fireEvent.mouseEnter(anchor)
    bounds = new DOMRect(10, -20, 10, 10)
    fireEvent.resize(window)
    expect(view.queryByRole('tooltip')).toBeNull()
    expect(anchor.hasAttribute('aria-describedby')).toBe(false)
    const studio = view.container.querySelector('[data-ag-cs-home-panel]')!
    vi.spyOn(studio, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 120, 520, 300))
    bounds = new DOMRect(100, 150, 10, 10)
    fireEvent.mouseEnter(anchor)
    expect(view.getByRole('tooltip')).toBeTruthy()
    bounds = new DOMRect(100, 90, 10, 10)
    fireEvent.scroll(studio)
    expect(view.queryByRole('tooltip')).toBeNull()
  })

  it('navigates a single tab stop, updates live values and removes a keyboard tooltip on blur and tab change', () => {
    const view = render(panel())
    const grid = view.getByRole('group', { name: /Heatmap/ })
    const cells = Array.from(grid.querySelectorAll('button'))
    const last = cells.at(-1)!
    expect(cells.filter(cell => cell.tabIndex === 0)).toEqual([last])
    vi.spyOn(last, 'getBoundingClientRect').mockReturnValue(new DOMRect(window.innerWidth - 10, 0, 10, 10))
    act(() => { last.focus() })
    expect(view.getByRole('tooltip').textContent).toBe(`${today} · 347`)
    expect(parseFloat(view.getByRole('tooltip').style.top)).toBeGreaterThan(10)
    view.rerender(panel({ records: [record('alpha', 515)] }))
    expect(view.getByRole('tooltip').textContent).toBe(`${today} · 515`)
    fireEvent.keyDown(last, { key: 'ArrowLeft', isComposing: true })
    expect(document.activeElement).toBe(last)
    fireEvent.keyDown(last, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(cells.at(-8))
    fireEvent.keyDown(document.activeElement!, { key: 'Home', ctrlKey: true })
    expect(document.activeElement).toBe(cells[0])
    fireEvent.keyDown(cells[0], { key: 'End' })
    fireEvent.keyDown(cells[6], { key: 'ArrowDown' })
    expect(document.activeElement).toBe(cells[6])
    fireEvent.keyDown(cells[6], { key: 'ArrowUp' })
    expect(cells.filter(cell => cell.tabIndex === 0)).toEqual([cells[5]])
    fireEvent.keyDown(cells[5], { key: 'End', metaKey: true })
    expect(document.activeElement).toBe(last)
    fireEvent.keyDown(last, { key: 'Escape' })
    expect(view.queryByRole('tooltip')).toBeNull()
    fireEvent.click(last)
    expect(view.getByRole('tooltip')).toBeTruthy()
    act(() => { last.blur() })
    expect(view.queryByRole('tooltip')).toBeNull()
    act(() => { last.focus() })
    fireEvent.click(view.getByRole('tab', { name: 'Models' }))
    expect(view.queryByRole('tooltip')).toBeNull()
  })
})
