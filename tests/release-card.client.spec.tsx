// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { PrismReleaseCard } from '../src/theme/client/ui/PrismPluginTab.tsx'

afterEach(cleanup)

describe('Prism release card on settings and native detail pages', () => {
  it.each([
    { current: 'v0.0.1-rc.7', next: 'v0.0.1' },
    { current: 'v0.0.1', next: 'v0.0.2' },
  ])('checks $current on entry and installs $next only on explicit selection', async ({ current, next }) => {
    const check = vi.fn(async () => ({ candidate: { version: next, downloadUrl: 'https://example.test/release.tgz' }, pendingVersion: null, managed: true }))
    const install = vi.fn(async () => ({ version: next, restartRequired: true }))
    const view = render(<PrismReleaseCard locale="zh-CN" version={current} releaseActions={{ check, install }} autoCheck />)
    await waitFor(() => { expect(view.getByRole('button', { name: '安装更新' })).toBeTruthy() })
    expect(check).toHaveBeenCalledWith(current)
    expect(install).not.toHaveBeenCalled()
    fireEvent.click(view.getByRole('button', { name: '安装更新' }))
    await waitFor(() => { expect(view.getByRole('status').textContent).toContain('重启 Harness') })
    expect(install).toHaveBeenCalledWith(next)
  })

  it('shows stable status and keeps checking available after a failed automatic read', async () => {
    const check = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ candidate: null, pendingVersion: null, managed: true })
    const view = render(<PrismReleaseCard locale="en" version="v0.0.1" releaseActions={{ check, install: vi.fn() }} autoCheck />)
    await waitFor(() => { expect(view.getByRole('alert')).toBeTruthy() })
    expect(view.getByText('Stable')).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: 'Check for updates' }))
    await waitFor(() => { expect(view.getByRole('status').textContent).toContain('latest version') })
    expect(check).toHaveBeenCalledTimes(2)
  })

  it('retains a pending restart when another update entry is opened', async () => {
    const check = vi.fn(async () => ({ candidate: null, pendingVersion: 'v0.0.2', restartRequired: true, managed: true }))
    const view = render(<PrismReleaseCard locale="zh-CN" version="v0.0.1" releaseActions={{ check, install: vi.fn() }} autoCheck />)
    await waitFor(() => { expect(view.getByRole('status').textContent).toContain('重启 Harness') })
    expect(view.queryByRole('button', { name: '安装更新' })).toBeNull()
  })
})
