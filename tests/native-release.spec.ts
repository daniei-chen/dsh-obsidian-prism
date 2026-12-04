import { describe, expect, it, vi } from 'vitest'
import { createNativeReleaseActions } from '../src/native-release.ts'
import { describePrismUpdateError, PrismUpdateError } from '../src/theme/shared/prism-update-error.ts'

const name = 'dsh-obsidian-prism'
function fixture() {
  let diskVersion = '0.0.2'
  const manager = {
    listBundles: vi.fn(async () => ({ ok: true as const, value: [{ name, version: diskVersion, installed: true }] })),
    installBundle: vi.fn(async () => {
      diskVersion = '0.0.4'
      return { ok: true as const, value: { changed: true, application: 'restart-required', bundle: name, version: diskVersion } }
    }),
  }
  const discover = vi.fn(async () => ({ version: 'v0.0.4', downloadUrl: 'https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.4/dsh-obsidian-prism-0.0.4.tgz' }))
  return { manager, discover, setDisk: (version: string) => { diskVersion = version }, actions: createNativeReleaseActions({ currentVersion: 'v0.0.2', manager, discover }) }
}

describe('persistent native upgrade channel', () => {
  it('deduplicates automatic reads and concurrent installs from both pages, retaining expected package validation', async () => {
    const f = fixture()
    await Promise.all([f.actions.check(), f.actions.check()])
    await f.actions.check()
    expect(f.discover).toHaveBeenCalledOnce()
    const first = f.actions.install('v0.0.4'), second = f.actions.install('v0.0.4')
    expect(first).toBe(second)
    expect(f.actions.getOperation()).toBe('installing')
    await expect(first).resolves.toEqual({ version: 'v0.0.4', restartRequired: true })
    expect(f.manager.installBundle).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('/v0.0.4/'), {
      enabled: true, saveExact: true, expected: { name, version: '0.0.4' },
    })
    expect(f.actions.getStatus()).toMatchObject({ pendingVersion: 'v0.0.4', restartRequired: true, candidate: null })
    expect(f.actions.getOperation()).toBeNull()
  })

  it('recovers a pending restart after module recreation, and clears it after loading the new runtime', async () => {
    const f = fixture()
    f.setDisk('0.0.4')
    const reopened = createNativeReleaseActions({ currentVersion: 'v0.0.2', manager: f.manager, discover: f.discover })
    await expect(reopened.check()).resolves.toMatchObject({ pendingVersion: 'v0.0.4', restartRequired: true })
    expect(f.discover).not.toHaveBeenCalled()
    const restarted = createNativeReleaseActions({ currentVersion: 'v0.0.4', manager: f.manager, discover: vi.fn(async () => null) })
    await expect(restarted.check()).resolves.toMatchObject({ pendingVersion: null, candidate: null })
  })

  it('keeps moved-profile diagnostics and the exact native log path, with no mutating retry', async () => {
    const f = fixture()
    f.manager.installBundle.mockResolvedValueOnce({ ok: true, value: {
      changed: false, application: 'failed', stage: 'install',
      packageResult: { output: 'ERR_PNPM_UNEXPECTED_VIRTUAL_STORE', kind: 'unknown', logPath: 'D:/profile/.plugin-manager/logs/pnpm.log' },
    } } as never)
    const error = await f.actions.install('v0.0.4').catch(error => error)
    expect(error).toBeInstanceOf(PrismUpdateError)
    expect(describePrismUpdateError(error, 'zh-CN', 'install')).toMatchObject({
      title: '安装更新失败', code: 'profile-moved', logPath: 'D:/profile/.plugin-manager/logs/pnpm.log',
      reason: expect.stringContaining('数据目录已迁移'),
    })
    expect(f.actions.getStatus()).toBeUndefined()
    expect(f.manager.installBundle).toHaveBeenCalledOnce()
    expect(f.actions.getOperation()).toBeNull()
  })

  it('rejects incomplete native success and preserves retry after a transient read failure', async () => {
    const f = fixture()
    f.manager.listBundles.mockRejectedValueOnce(new Error('offline'))
    await expect(f.actions.check()).rejects.toThrow('offline')
    await expect(f.actions.check()).resolves.toHaveProperty('candidate.version', 'v0.0.4')
    f.manager.installBundle.mockResolvedValueOnce({ ok: true, value: { changed: true, application: 'applied', bundle: name, version: '0.0.1' } })
    await expect(f.actions.install('v0.0.4')).rejects.toMatchObject({ code: 'verification' })
    expect(f.actions.getStatus()?.pendingVersion).toBeNull()
  })
})
