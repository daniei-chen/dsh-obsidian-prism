// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { HomeStudioPanel } from '../src/theme/client/ui/HomeStudioPanel.tsx'
import homeExpand from '../src/theme/client/runtime/upstream-home-expand.cjs'
import type { UsageCollectorSnapshot } from '../src/theme/client/runtime/usage-collector.ts'

const snapshot: UsageCollectorSnapshot = { records: [], activeCwd: '', loading: false, quotaLoading: false, quotaSnapshot: null, lastUpdatedAt: 0 }
afterEach(() => { cleanup(); window.localStorage.clear(); vi.restoreAllMocks() })
it('remembers expansion across remounts, syncs other windows, keeps tab semantics and shows no fictional quota', () => {
  const first = render(<HomeStudioPanel snapshot={snapshot} localeCode="en" motionLevel="off" />)
  expect(first.queryByRole('region', { name: 'Quotas' })).toBeNull()
  fireEvent.click(first.getByRole('button', { name: 'Expand two-column view' }))
  expect(first.getByRole('button', { name: 'Collapse to compact view' }).getAttribute('aria-expanded')).toBe('true')
  expect(first.getByRole('region', { name: 'Quotas' }).querySelector('[data-prism-home-empty="quotas"]')).not.toBeNull()
  expect(first.queryByRole('button', { name: 'Refresh' })).toBeNull()
  expect(window.localStorage.getItem(homeExpand.EXPAND_STORAGE_KEY)).toBe('1')
  fireEvent.click(first.getByRole('tab', { name: 'Models' }))
  expect(first.queryByRole('region', { name: 'Quotas' })).toBeNull()
  expect(first.getAllByRole('tabpanel')).toHaveLength(1)
  first.unmount()
  const second = render(<HomeStudioPanel snapshot={snapshot} localeCode="en" />)
  expect(second.getByRole('button', { name: 'Collapse to compact view' }).getAttribute('aria-expanded')).toBe('true')
  act(() => {
    window.localStorage.setItem(homeExpand.EXPAND_STORAGE_KEY, '0')
    window.dispatchEvent(new StorageEvent('storage', { key: homeExpand.EXPAND_STORAGE_KEY, newValue: '0' }))
  })
  expect(second.queryByRole('region', { name: 'Quotas' })).toBeNull()
  expect(second.getByRole('button', { name: 'Expand two-column view' }).getAttribute('aria-expanded')).toBe('false')
})
it('continues to expand when browser storage is unavailable', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
  const view = render(<HomeStudioPanel snapshot={snapshot} localeCode="en" />)
  fireEvent.click(view.getByRole('button', { name: 'Expand two-column view' }))
  expect(view.getByRole('button', { name: 'Collapse to compact view' }).getAttribute('aria-expanded')).toBe('true')
})
