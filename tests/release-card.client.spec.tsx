// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { PrismReleaseCard } from '../src/theme/client/ui/PrismPluginTab.tsx'
import { PrismUpdateError } from '../src/theme/shared/prism-update-error.ts'

afterEach(cleanup)

describe('Prism release card on settings and native detail pages', () => {
  it.each([
    { current: 'v0.0.1-rc.7', next: 'v0.0.1' },
    { current: 'v0.0.1', next: 'v0.0.2' },
    { current: 'v0.0.4', next: 'v0.0.5' },
    { current: 'v0.0.5', next: 'v0.0.6' },
    { current: 'v0.0.6', next: 'v0.0.7' },
    { current: 'v0.0.7', next: 'v0.0.8' },
    { current: 'v0.0.8', next: 'v0.0.9' },
    { current: 'v0.0.9', next: 'v0.0.10' },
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

  it.each([
    ['ja', '更新を確認', '新しいバージョンの有効化に失敗しました'],
    ['ko', '업데이트 확인', '새 버전 활성화 실패'],
    ['es', 'Buscar actualizaciones', 'Error al activar la nueva versión'],
    ['fr', 'Rechercher des mises à jour', 'Échec de l’activation de la nouvelle version'],
    ['de', 'Nach Updates suchen', 'Aktivierung der neuen Version fehlgeschlagen'],
    ['tr', 'Güncellemeleri denetle', 'Yeni sürüm etkinleştirilemedi'],
  ] as const)('renders the check action and shared activation failure in %s', (locale, label, title) => {
    const failure = new PrismUpdateError('permission', 'enable', 'EACCES')
    const actions = { check: vi.fn(), install: vi.fn(), getFailure: () => failure }
    const view = render(<PrismReleaseCard locale={locale} releaseActions={actions} />)
    expect(view.getByRole('button', { name: label })).toBeTruthy()
    expect(view.getByRole('alert').textContent).toContain(title)
  })

  it('shows French diagnostics, then offers an explicit install and restart after retry', async () => {
    const candidate = { version: 'v0.0.5', downloadUrl: 'https://example.test/plugin.tgz' }
    const check = vi.fn()
      .mockRejectedValueOnce(new PrismUpdateError('network', 'check', 'offline', 'logs/update.log'))
      .mockResolvedValueOnce({ candidate, pendingVersion: null, managed: true })
    const install = vi.fn(async () => ({ version: candidate.version, restartRequired: true }))
    const view = render(<PrismReleaseCard locale="fr" version="v0.0.4" releaseActions={{ check, install }} autoCheck />)
    const alert = await view.findByRole('alert')
    expect(alert.textContent).toContain('Échec de la recherche de mises à jour')
    expect(alert.textContent).toContain('Impossible de joindre le serveur de mise à jour')
    fireEvent.click(view.getByText('Détails du diagnostic'))
    expect(alert.textContent).toContain('Journal d’installation logs/update.log')
    fireEvent.click(view.getByRole('button', { name: 'Rechercher des mises à jour' }))
    const button = await view.findByRole('button', { name: 'Installer la mise à jour' })
    expect(view.queryByRole('alert')).toBeNull()
    expect(install).not.toHaveBeenCalled()
    fireEvent.click(button)
    await waitFor(() => expect(view.getByRole('status').textContent).toContain('Redémarrez Harness'))
    expect(install).toHaveBeenCalledWith(candidate.version)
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

  it('ignores a late manual failure after the card changes channel and checks again', async () => {
    const manual = Promise.withResolvers<never>()
    const done = { candidate: null, pendingVersion: null, managed: true }
    const check = vi.fn().mockResolvedValueOnce(done).mockReturnValueOnce(manual.promise).mockResolvedValueOnce(done)
    const stable = { check, install: vi.fn(), getChannel: () => 'stable' as const }
    const view = render(<PrismReleaseCard locale="en" releaseActions={stable} autoCheck />)
    await view.findByRole('status')
    fireEvent.click(view.getByRole('button', { name: 'Check for updates' }))
    const preview = { ...stable, getChannel: () => 'beta' as const }
    view.rerender(<PrismReleaseCard locale="en" releaseActions={preview} autoCheck />)
    await waitFor(() => expect(view.getByRole('button', { name: 'Check for updates' })).toBeTruthy())
    await act(async () => { manual.reject(new Error('stale')) })
    expect(view.queryByRole('alert')).toBeNull()
    expect(view.getByRole('status').textContent).toContain('latest version')
    expect(check).toHaveBeenCalledTimes(3)
  })

  it('retains a pending restart when another update entry is opened', async () => {
    const check = vi.fn(async () => ({ candidate: null, pendingVersion: 'v0.0.2', restartRequired: true, managed: true }))
    const view = render(<PrismReleaseCard locale="zh-CN" version="v0.0.1" releaseActions={{ check, install: vi.fn() }} autoCheck />)
    await waitFor(() => { expect(view.getByRole('status').textContent).toContain('重启 Harness') })
    expect(view.queryByRole('button', { name: '安装更新' })).toBeNull()
  })

  it('shows the actual failed installation stage and native log without automatically reinstalling', async () => {
    const check = vi.fn(async () => ({ candidate: { version: 'v0.0.4', downloadUrl: 'https://example.test/plugin.tgz' }, pendingVersion: null, managed: true }))
    const install = vi.fn(async () => { throw new PrismUpdateError('profile-moved', 'install', 'ERR_PNPM_UNEXPECTED_VIRTUAL_STORE', 'D:/profile/logs/pnpm.log') })
    const view = render(<PrismReleaseCard locale="zh-CN" version="v0.0.2" releaseActions={{ check, install }} autoCheck />)
    await waitFor(() => { expect(view.getByRole('button', { name: '安装更新' })).toBeTruthy() })
    fireEvent.click(view.getByRole('button', { name: '安装更新' }))
    await waitFor(() => { expect(view.getByRole('alert').textContent).toContain('数据目录已迁移') })
    expect(view.getByRole('alert').textContent).toContain('安装更新失败')
    expect(view.getByRole('alert').textContent).toContain('D:/profile/logs/pnpm.log')
    expect(install).toHaveBeenCalledOnce()
    expect(view.getByRole('button', { name: '安装更新' }).hasAttribute('disabled')).toBe(false)
  })
})
