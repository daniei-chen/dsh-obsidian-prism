// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { PrismReleaseCard } from '../src/theme/client/ui/PrismPluginTab.tsx'
import { describeReleaseCardError } from '../src/theme/client/ui/release-card-copy.ts'
import { PRISM_LOCALE_CODES } from '../src/theme/shared/i18n.ts'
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

  it('shows localized French recovery guidance without diagnostics, then offers an explicit install and restart after retry', async () => {
    const candidate = { version: 'v0.0.5', downloadUrl: 'https://example.test/plugin.tgz' }
    const check = vi.fn()
      .mockRejectedValueOnce(new PrismUpdateError('network', 'check', 'offline Bearer secret D:/private/logs/update.log', 'logs/update.log'))
      .mockResolvedValueOnce({ candidate, pendingVersion: null, managed: true })
    const install = vi.fn(async () => ({ version: candidate.version, restartRequired: true }))
    const view = render(<PrismReleaseCard locale="fr" version="v0.0.4" releaseActions={{ check, install }} autoCheck />)
    const alert = await view.findByRole('alert')
    expect(alert.getAttribute('data-error-code')).toBe('network_unreachable')
    expect(alert.textContent).toContain('Échec de la recherche de mises à jour')
    expect(alert.textContent).toContain('Impossible de joindre le serveur de mise à jour')
    expect(alert.textContent).not.toContain('Détails du diagnostic')
    expect(alert.textContent).not.toContain('Journal d’installation')
    expect(alert.textContent).not.toContain('logs/update.log')
    expect(alert.textContent).not.toContain('Bearer')
    expect(alert.textContent).not.toContain('secret')
    expect(view.container.querySelector('details')).toBeNull()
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

  it('shows the localized failed installation stage without leaking diagnostics or log paths and never auto-reinstalls', async () => {
    const check = vi.fn(async () => ({ candidate: { version: 'v0.0.4', downloadUrl: 'https://example.test/plugin.tgz' }, pendingVersion: null, managed: true }))
    const install = vi.fn(async () => {
      throw new PrismUpdateError(
        'profile-moved',
        'install',
        'ERR_PNPM_UNEXPECTED_VIRTUAL_STORE Bearer abc.def sk-secret123456 C:\\Users\\a\\secret.txt',
        'D:/profile/logs/pnpm.log',
      )
    })
    const view = render(<PrismReleaseCard locale="zh-CN" version="v0.0.2" releaseActions={{ check, install }} autoCheck />)
    await waitFor(() => { expect(view.getByRole('button', { name: '安装更新' })).toBeTruthy() })
    fireEvent.click(view.getByRole('button', { name: '安装更新' }))
    await waitFor(() => { expect(view.getByRole('alert').textContent).toContain('数据目录已迁移') })
    const alert = view.getByRole('alert')
    expect(alert.getAttribute('data-error-code')).toBe('unknown_error')
    expect(alert.textContent).toContain('安装更新失败')
    expect(alert.textContent).not.toContain('D:/profile/logs/pnpm.log')
    expect(alert.textContent).not.toContain('ERR_PNPM_UNEXPECTED_VIRTUAL_STORE')
    expect(alert.textContent).not.toContain('Bearer')
    expect(alert.textContent).not.toContain('sk-secret123456')
    expect(alert.textContent).not.toContain('C:\\Users')
    expect(alert.textContent).not.toContain('诊断信息')
    expect(install).toHaveBeenCalledOnce()
    expect(view.getByRole('button', { name: '安装更新' }).hasAttribute('disabled')).toBe(false)
  })

  it.each(PRISM_LOCALE_CODES)('renders localized failure copy in %s without raw diagnostics, paths, secrets or stacks', (locale) => {
    const failure = new PrismUpdateError(
      'permission',
      'install',
      'EACCES Bearer abc.def token=topsecret sk-secret123456 C:\\Users\\a\\secret.txt at run (C:\\app\\server.mjs:1:2)',
      'D:/profile/logs/pnpm.log',
    )
    const expected = describeReleaseCardError(failure, locale, 'check')
    const view = render(<PrismReleaseCard locale={locale} releaseActions={{ check: vi.fn(), install: vi.fn(), getFailure: () => failure }} />)
    const alert = view.getByRole('alert')
    expect(alert.getAttribute('data-error-code')).toBe('config_write_failed')
    expect(alert.textContent).toContain(expected.title)
    expect(alert.textContent).toContain(expected.reason)
    expect(alert.textContent).not.toContain('D:/profile/logs/pnpm.log')
    expect(alert.textContent).not.toContain('Bearer')
    expect(alert.textContent).not.toContain('topsecret')
    expect(alert.textContent).not.toContain('sk-secret123456')
    expect(alert.textContent).not.toContain('C:\\Users')
    expect(alert.textContent).not.toContain('server.mjs')
    expect(view.container.querySelector('details')).toBeNull()
  })

  it('maps update failure codes to stable human error codes', () => {
    const cases = [
      ['network', 'network_unreachable'],
      ['timeout', 'timeout'],
      ['rate-limit', 'rate_limited'],
      ['disk-full', 'config_write_failed'],
      ['permission', 'config_write_failed'],
      ['integrity', 'unknown_error'],
    ] as const
    for (const [code, expected] of cases) {
      const failure = new PrismUpdateError(code, 'check', 'raw')
      const view = render(<PrismReleaseCard locale="en" releaseActions={{ check: vi.fn(), install: vi.fn(), getFailure: () => failure }} />)
      expect(view.getByRole('alert').getAttribute('data-error-code')).toBe(expected)
      view.unmount()
    }
  })
})
