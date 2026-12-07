// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { HomeStudioPanel } from '../src/theme/client/ui/HomeStudioPanel.tsx'
import type { UsageCollectorSnapshot } from '../src/theme/client/runtime/usage-collector.ts'

const snapshot: UsageCollectorSnapshot = { records: [], activeCwd: '', loading: false, quotaLoading: false, quotaSnapshot: null, lastUpdatedAt: 0 }
afterEach(cleanup)

it('explains unavailable quotas without offering a refresh action the native host cannot perform', () => {
  const view = render(<HomeStudioPanel snapshot={snapshot} localeCode="en" />)
  fireEvent.click(view.getByRole('tab', { name: 'Quotas' }))
  expect(view.container.querySelector('[data-prism-home-empty="quotas"]')).not.toBeNull()
  expect(view.queryByRole('button', { name: 'Refresh', exact: true })).toBeNull()
})

it('keeps a real provider refresh action available when an adapter supplies it', () => {
  const refresh = vi.fn(async () => {})
  const view = render(<HomeStudioPanel snapshot={snapshot} localeCode="en" refreshQuotas={refresh} />)
  fireEvent.click(view.getByRole('tab', { name: 'Quotas' }))
  fireEvent.click(view.getByRole('button', { name: 'Refresh', exact: true }))
  expect(refresh).toHaveBeenCalledOnce()
})
