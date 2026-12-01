/** Registration fences use real provider lifecycle and its serialized persistence queue. */
import { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { describe, expect, it, vi } from 'vitest'
import { SettingsRegistrationConflictError, settingsNamespace, type SettingsNamespace, type SettingsScope } from '../src/index.ts'
import { MemorySettings } from './memory.ts'

const ns = settingsNamespace('registration-test')
const schema = z.object({ enabled: z.boolean().default(true), label: z.string().default('initial') })
type Value = { enabled: boolean; label: string }
function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((yes) => { resolve = yes })
  return { promise, resolve }
}
class HeldSettings extends MemorySettings {
  readonly entered = deferred()
  readonly release = deferred()
  protected override async persist(namespace: SettingsNamespace, section: Record<string, unknown>): Promise<void> {
    this.entered.resolve()
    await this.release.promise
    await super.persist(namespace, section)
  }
}
async function bench(held = false) {
  const ctx = new Context()
  const service = ctx.plugin(held ? HeldSettings : MemorySettings)
  await service.await()
  let handle!: SettingsScope<Value>
  const install = async () => {
    const owner = ctx.plugin({ inject: ['settings'], apply(child: Context) {
      handle = child.settings.register(ns, schema)
    } })
    await owner.await()
    return { owner, scope: handle, view: ctx.settings.describe().find(row => row.ns === ns)! }
  }
  return { ctx, service, install }
}

describe('namespace registration identity', () => {
  it('is fresh across owner replacement and provider restart, with revision zero usable again', async () => {
    const first = await bench()
    const a = await first.install()
    await a.scope.update({ label: 'before' })
    await a.owner.dispose()
    const b = await first.install()
    expect(b.view.registrationId).not.toBe(a.view.registrationId)
    expect(b.view.revision).toBe(0)
    await first.ctx.settings.update(ns, { label: 'after' }, 0, b.view.registrationId)
    expect(first.ctx.settings.describe()[0]).toMatchObject({ registrationId: b.view.registrationId, revision: 1 })
    await b.owner.dispose()
    await first.service.dispose()
    const second = await bench()
    const c = await second.install()
    expect(c.view.registrationId).not.toBe(a.view.registrationId)
    expect(c.view.registrationId).not.toBe(b.view.registrationId)
    await c.owner.dispose()
    await second.service.dispose()
  })

  it('refuses old owner handles and stale wire origins even when both registrations have revision zero', async () => {
    const { ctx, service, install } = await bench()
    const a = await install()
    await a.owner.dispose()
    const b = await install()
    const provider = ctx.settings as MemorySettings
    await expect(a.scope.update({ enabled: false })).rejects.toBeInstanceOf(SettingsRegistrationConflictError)
    await expect(a.scope.replace({ enabled: false })).rejects.toBeInstanceOf(SettingsRegistrationConflictError)
    await expect(ctx.settings.mutate(ns, [{ op: 'set', path: ['enabled'], value: false }], 0, a.view.registrationId))
      .rejects.toMatchObject({ code: 'SETTINGS_REGISTRATION_CONFLICT', expected: a.view.registrationId, actual: b.view.registrationId })
    expect(provider.persisted).toEqual([])
    expect(b.scope.get().enabled).toBe(true)
    await b.owner.dispose()
    await service.dispose()
  })

  it('does not retarget queued old writes, resyncs unavoidable storage completion to the replacement, then accepts its own queued edit', async () => {
    const { ctx, service, install } = await bench(true)
    const provider = ctx.settings as HeldSettings
    const a = await install()
    const running = a.scope.update({ enabled: false }).catch((error: unknown) => error)
    await provider.entered.promise
    const queued = a.scope.update({ label: 'old-queued' }).catch((error: unknown) => error)
    await a.owner.dispose()
    const b = await install()
    const watcher = vi.fn()
    b.scope.watch(watcher)
    // Owner writes deliberately omit numeric revision: they merge at the queue
    // head, but still carry their captured registration identity.
    const newWrite = b.scope.update({ label: 'replacement-queued' })
    provider.release.resolve()
    expect(await running).toMatchObject({ expected: a.view.registrationId, actual: b.view.registrationId })
    expect(await queued).toBeInstanceOf(SettingsRegistrationConflictError)
    await newWrite
    expect(provider.persisted.map(row => row.section)).toEqual([
      { enabled: false }, { enabled: false, label: 'replacement-queued' },
    ])
    expect(b.scope.get()).toEqual({ enabled: false, label: 'replacement-queued' })
    expect(ctx.settings.describe()[0]).toMatchObject({ registrationId: b.view.registrationId, revision: 2 })
    await vi.waitFor(() => { expect(watcher).toHaveBeenCalledTimes(2) })
    await b.owner.dispose()
    await service.dispose()
  })

  it('announces registration and removal without a raw-section change and contains listener failures', async () => {
    const { ctx, service, install } = await bench()
    const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
    const reached: number[] = []
    ctx.on('settings/registrations-updated', () => { throw new Error('bad listener') })
    // A JS plugin may return a promise despite the synchronous event signature.
    const failedAsync = (): unknown => Promise.reject(new Error('async listener'))
    ctx.on('settings/registrations-updated', failedAsync)
    ctx.on('settings/registrations-updated', () => { reached.push(ctx.settings.describe().length) })
    const document = vi.fn()
    ctx.on('settings/document-updated', document)
    const a = await install()
    await a.owner.dispose()
    await vi.waitFor(() => { expect(warn).toHaveBeenCalled() })
    expect(reached).toEqual([1, 0])
    expect(document).not.toHaveBeenCalled()
    await service.dispose()
  })
})
