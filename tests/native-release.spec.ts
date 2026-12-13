import { describe, expect, it, vi } from 'vitest'
import { createNativeReleaseActions } from '../src/native-release.ts'
import { describePrismUpdateError, nativeUpdateFailure, PrismUpdateError } from '../src/theme/shared/prism-update-error.ts'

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
  it('queries the current host by package, including when the on-disk version already needs a restart', async () => {
    const f = fixture()
    f.setDisk('0.0.3')
    expect(await f.actions.check()).toMatchObject({ pendingVersion: 'v0.0.3', restartRequired: true })
    expect(f.manager.listBundles.mock.calls).toEqual([[{ names: [name] }]])
    expect(f.discover).not.toHaveBeenCalled()
  })

  it('negotiates a strict zero-argument 0.2 host once, without retrying transport failures', async () => {
    const f = fixture()
    f.manager.listBundles.mockRejectedValueOnce(new Error('client api: pluginManager/listBundles expected 0 argument(s), got 1'))
    expect((await f.actions.check()).candidate?.version).toBe('v0.0.4')
    await f.actions.check(undefined, true)
    expect(f.manager.listBundles.mock.calls).toEqual([[{ names: [name] }], [], []])
    const offline = fixture()
    offline.manager.listBundles.mockRejectedValueOnce(new Error('offline'))
    await expect(offline.actions.check()).rejects.toThrow('offline')
    expect(offline.manager.listBundles).toHaveBeenCalledOnce()
    expect(offline.manager.installBundle).not.toHaveBeenCalled()
  })

  it.each(['lib/index.js', 'locale', 'lib/client.adaptation.js'])('identifies missing %s without masking it as pending restart', async file => {
    const f = fixture()
    f.manager.installBundle.mockResolvedValueOnce({ ok: true, value: {
      changed: true, application: 'failed', stage: 'enable', bundle: name, version: '0.0.4',
      error: { code: 'operation-error', diagnostic: `ENOENT: no such file or directory, open 'C:\\prism-install\\package\\package\\${file.replaceAll('/', '\\')}'` },
    } } as never)
    const failure = await f.actions.install('v0.0.4').catch(error => error)
    expect(failure).toMatchObject({ code: 'package-files-missing', stage: 'enable' })
    expect(describePrismUpdateError(failure, 'zh-CN', 'install').reason).toContain('完全退出并重新打开')
    expect(describePrismUpdateError(failure, 'en', 'install').reason).toContain('official Release .tgz URL')
    expect(f.actions.getStatus()).toBeUndefined()
  })

  it('retains the package log when it is the only missing-file diagnostic, without confusing arbitrary local files', () => {
    const failure = nativeUpdateFailure({ packageResult: { output: "ENOENT: no such file, scandir 'C:\\prism-install\\package\\package\\locale'", logPath: 'C:/logs/install.log' } })
    expect(failure).toMatchObject({ code: 'package-files-missing', logPath: 'C:/logs/install.log' })
    expect(failure.message).toContain('scandir')
    expect(nativeUpdateFailure({ error: { code: 'operation-error', diagnostic: "ENOENT: open 'C:\\notes\\notes.txt'" } }).code).toBe('operation-error')
  })
  it.each(['resolved', 'rejected'] as const)('isolates a %s stale catalog from the new channel and its busy state', async outcome => {
    const f = fixture()
    const old = Promise.withResolvers<Awaited<ReturnType<typeof f.discover>>>()
    const latest = Promise.withResolvers<Awaited<ReturnType<typeof f.discover>>>()
    f.discover.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise)
    const original = f.actions.check().catch(error => error)
    await vi.waitFor(() => expect(f.discover).toHaveBeenCalledOnce())
    f.actions.configure({ channel: 'beta' })
    const current = f.actions.check()
    const joined = f.actions.check()
    expect(joined).toBe(current)
    await vi.waitFor(() => expect(f.discover).toHaveBeenLastCalledWith('v0.0.2', undefined, 'beta'))
    if (outcome === 'resolved') old.resolve({ version:'v0.0.4', downloadUrl:'old' })
    else old.reject(new Error('old request timed out'))
    expect(await original).toMatchObject({ code: 'release-changed' })
    expect(f.actions.getFailure()).toBeUndefined()
    expect(f.actions.getOperation()).toBe('checking')
    expect(f.actions.check()).toBe(current)
    latest.resolve({ version: 'v0.0.5-beta.1', downloadUrl: 'preview' })
    expect((await current).candidate?.version).toBe('v0.0.5-beta.1')
    expect(f.actions.getStatus()).toEqual(await current)
    expect(f.actions.getOperation()).toBeNull()
    expect(f.manager.installBundle).not.toHaveBeenCalled()
  })

  it('does not discard the final stable result when an older stable request finishes last', async () => {
    const f = fixture()
    const old = Promise.withResolvers<Awaited<ReturnType<typeof f.discover>>>()
    f.discover.mockReturnValueOnce(old.promise)
    const original = f.actions.check().catch(error => error)
    await vi.waitFor(() => expect(f.discover).toHaveBeenCalledOnce())
    f.actions.configure({ channel: 'beta' })
    f.actions.configure({ channel: 'stable' })
    const latest = f.actions.check()
    await vi.waitFor(() => expect(f.discover).toHaveBeenCalledTimes(2))
    const saved = await latest
    old.reject(new Error('late connection failure'))
    expect(await original).toMatchObject({ code: 'release-changed' })
    expect(f.actions.getStatus()).toBe(saved)
    expect(f.actions.getFailure()).toBeUndefined()
    expect(await f.actions.check()).toBe(saved)
    expect(f.discover).toHaveBeenCalledTimes(2)
  })

  it('invalidates discovery when the chosen channel changes and refuses a stale install', async () => {
    const f = fixture()
    await f.actions.check()
    expect(f.actions.getChannel()).toBe('stable')
    f.actions.configure({ channel: 'beta' })
    expect(f.actions.getStatus()).toBeUndefined()
    await f.actions.check()
    expect(f.discover).toHaveBeenLastCalledWith('v0.0.2', undefined, 'beta')
    f.discover.mockImplementationOnce(async () => { f.actions.configure({ channel: 'stable' }); return { version: 'v0.0.4', downloadUrl: '' } })
    await expect(f.actions.install('v0.0.4')).rejects.toMatchObject({ code: 'release-changed' })
    expect(f.manager.installBundle).not.toHaveBeenCalled()
    expect(f.actions.getFailure()).toBeDefined()
  })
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
    expect(f.actions.getStatus()).toBeUndefined()
    await expect(f.actions.check()).resolves.toHaveProperty('candidate.version', 'v0.0.4')
  })

  it('rechecks after an installation rejects a stale release instead of reusing the old candidate', async () => {
    const f = fixture()
    await f.actions.check()
    f.discover.mockResolvedValue({ version: 'v0.0.5', downloadUrl: 'https://example.test/0.0.5.tgz' })
    await expect(f.actions.install('v0.0.4')).rejects.toMatchObject({ code: 'release-changed' })
    await expect(f.actions.check()).resolves.toHaveProperty('candidate.version', 'v0.0.5')
    expect(f.manager.installBundle).not.toHaveBeenCalled()
  })

  it('does not serve a successful cached result after a forced check failed', async () => {
    const f = fixture()
    await f.actions.check()
    f.discover.mockRejectedValueOnce(new PrismUpdateError('network', 'check', 'offline'))
    await expect(f.actions.check(undefined, true)).rejects.toMatchObject({ code: 'network' })
    f.discover.mockResolvedValueOnce({ version: 'v0.0.5', downloadUrl: 'https://example.test/0.0.5.tgz' })
    await expect(f.actions.check()).resolves.toHaveProperty('candidate.version', 'v0.0.5')
  })

  it('reports a confirmed on-disk install with a hot-enable failure as pending restart, not a failed update', async () => {
    const f = fixture()
    f.manager.listBundles.mockRejectedValueOnce(new Error('client api: pluginManager/listBundles expected 0 argument(s), got 1'))
    f.manager.installBundle.mockImplementationOnce(async () => {
      f.setDisk('0.0.4')
      return { ok: true, value: {
        changed: true, application: 'failed', stage: 'enable', bundle: name, version: '0.0.4',
        error: { code: 'operation-error' },
      } } as never
    })
    await expect(f.actions.install('v0.0.4')).resolves.toEqual({ version: 'v0.0.4', restartRequired: true })
    await expect(f.actions.check(undefined, true)).resolves.toMatchObject({
      candidate: null, pendingVersion: 'v0.0.4', restartRequired: true,
    })
    expect(f.actions.getFailure()).toBeUndefined()
    expect(f.manager.installBundle).toHaveBeenCalledOnce()
    expect(f.discover).toHaveBeenCalledOnce()
  })

  it('does not mask a new-host enable failure or misclassify a disconnected install as a check', async () => {
    const f = fixture()
    f.manager.installBundle.mockResolvedValueOnce({ ok: true, value: {
      changed: true, application: 'failed', stage: 'enable', bundle: name, version: '0.0.4',
      error: { code: 'unsupported-platform' },
    } } as never)
    await expect(f.actions.install('v0.0.4')).rejects.toMatchObject({ stage: 'enable', code: 'unsupported-platform' })
    expect(f.actions.getStatus()).toBeUndefined()
    f.manager.installBundle.mockRejectedValueOnce(new Error('has no active Connection'))
    await expect(f.actions.install('v0.0.4')).rejects.toMatchObject({ stage: 'install' })
  })

  it.each(['removed', 'disabled'])('does not reinstall a plugin %s after the earlier check', async state => {
    const f = fixture()
    await f.actions.check()
    f.manager.listBundles.mockResolvedValueOnce({ ok: true, value: state === 'removed' ? [] : [
      { name, version: '0.0.2', installed: true, enabled: false },
    ] } as never)
    await expect(f.actions.install('v0.0.4')).rejects.toMatchObject({ code: 'cancelled' })
    expect(f.manager.installBundle).not.toHaveBeenCalled()
  })

  it('keeps a real failed activation when the native transaction did not change the package', async () => {
    const f = fixture()
    f.manager.installBundle.mockResolvedValueOnce({ ok: true, value: {
      changed: false, application: 'failed', stage: 'enable', bundle: name, version: '0.0.4',
      error: { code: 'operation-error' },
    } } as never)
    await expect(f.actions.install('v0.0.4')).rejects.toMatchObject({ stage: 'enable' })
    expect(f.actions.getFailure()).toBeDefined()
  })

  it.each(['0.0.4', '0.0.5'])('does not reinstall or downgrade a version installed by another entry (%s)', async (diskVersion) => {
    const f = fixture()
    await f.actions.check()
    f.setDisk(diskVersion)
    await expect(f.actions.install('v0.0.4')).rejects.toMatchObject({ code: 'release-changed' })
    expect(f.manager.installBundle).not.toHaveBeenCalled()
    await expect(f.actions.check()).resolves.toMatchObject({ pendingVersion: `v${diskVersion}`, restartRequired: true })
  })

  it('preserves the native applied outcome when a later manual check reads the same newer manifest', async () => {
    const f = fixture()
    f.manager.installBundle.mockImplementationOnce(async () => {
      f.setDisk('0.0.4')
      return { ok: true, value: { changed: true, application: 'applied', bundle: name, version: '0.0.4' } }
    })
    await expect(f.actions.install('v0.0.4')).resolves.toEqual({ version: 'v0.0.4', restartRequired: false })
    await expect(f.actions.check(undefined, true)).resolves.toMatchObject({ pendingVersion: 'v0.0.4', restartRequired: false })
  })

  it('does not report latest when the installed native bundle cannot load', async () => {
    const f = fixture()
    f.discover.mockResolvedValueOnce(null as never)
    f.manager.listBundles.mockResolvedValueOnce({ ok: true, value: [{ name, version: '0.0.4', installed: true,
      error: { code: 'incompatible-version', diagnostic: 'Host engine requirement is unmet.' },
    }] } as never)
    await expect(f.actions.check()).rejects.toMatchObject({ stage: 'check', code: 'incompatible-version' })
  })

  it('still offers a newer release that can repair an older broken installation', async () => {
    const f = fixture()
    f.manager.listBundles.mockResolvedValueOnce({ ok: true, value: [{ name, version: '0.0.2', installed: true,
      error: { code: 'operation-error', diagnostic: 'The old bundle could not load.' },
    }] } as never)
    await expect(f.actions.check()).resolves.toHaveProperty('candidate.version', 'v0.0.4')
  })

  it('joins an in-flight check and keeps concurrent callers on the final installation outcome', async () => {
    const f = fixture()
    const discovery = Promise.withResolvers<Awaited<ReturnType<typeof f.discover>>>()
    f.discover.mockReturnValueOnce(discovery.promise)
    const check = f.actions.check()
    await vi.waitFor(() => { expect(f.discover).toHaveBeenCalledOnce() })
    const install = f.actions.install('v0.0.4')
    const secondCheck = f.actions.check(undefined, true)
    expect(f.actions.getOperation()).toBe('installing')
    discovery.resolve({ version: 'v0.0.4', downloadUrl: 'https://example.test/0.0.4.tgz' })
    await check
    await expect(install).resolves.toMatchObject({ version: 'v0.0.4', restartRequired: true })
    await expect(secondCheck).resolves.toEqual(f.actions.getStatus())
    expect(f.manager.installBundle).toHaveBeenCalledOnce()
    expect(f.actions.getOperation()).toBeNull()
  })

  it('sets the shared install lock before notifying subscribers', async () => {
    const f = fixture()
    let requested = false
    let joined: ReturnType<typeof f.actions.install> | undefined
    f.actions.subscribe(() => {
      if (f.actions.getOperation() !== 'installing' || requested) return
      requested = true
      joined = f.actions.install('v0.0.4')
    })
    const install = f.actions.install('v0.0.4')
    await Promise.all([install, joined])
    expect(joined).toBe(install)
    expect(f.manager.installBundle).toHaveBeenCalledOnce()
  })

  it('deduplicates checks initiated by an operation subscriber', async () => {
    const f = fixture()
    let requested = false
    let joined: ReturnType<typeof f.actions.check> | undefined
    f.actions.subscribe(() => {
      if (f.actions.getOperation() !== 'checking' || requested) return
      requested = true
      joined = f.actions.check()
    })
    const check = f.actions.check()
    await Promise.all([check, joined])
    expect(joined).toBe(check)
    expect(f.manager.listBundles).toHaveBeenCalledOnce()
    expect(f.discover).toHaveBeenCalledOnce()
  })

  it.each(['unexpected-package', 'not-bundle'])('gives verification guidance for a native %s refusal', (unmet) => {
    const error = nativeUpdateFailure({ stage: 'install', error: { code: unmet }, packageResult: { unmet, kind: 'unknown', logPath: 'D:/profile/install.log' } })
    expect(describePrismUpdateError(error, 'zh-CN', 'install')).toMatchObject({
      code: 'verification', logPath: 'D:/profile/install.log', reason: expect.stringContaining('核实安装结果'),
    })
  })

  it('keeps a native activation compatibility failure ahead of an unknown package classification', () => {
    const error = nativeUpdateFailure({ stage: 'enable', error: { code: 'incompatible-version' }, packageResult: { kind: 'unknown' } })
    expect(describePrismUpdateError(error, 'zh-CN', 'install')).toMatchObject({
      title: '启用新版失败', code: 'incompatible-version', reason: expect.stringContaining('不兼容'),
    })
  })
})
