import { Context } from '@deepseek-ai/cordis'
import type { SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import type { SettingsScopeSnapshot } from '@deepseek-ai/dsh-client-runtime/client'
import { SettingsScopeController } from '../../ui-settings/src/client/settings-scope.ts'
import { SettingsDescribeMirror } from '../../ui-settings/src/client/settings-mirror.ts'
import { SettingsSchemaService } from '../../ui-settings/src/client/schema.ts'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_PRISM_SETTINGS, PRISM_SETTINGS_NAMESPACE, type PrismSettings } from '../src/shared/schema.ts'
import { createPrismStore, PrismSettingsController } from '../src/client/store.ts'

describe('ui-prism client store and SettingsScope bridge', () => {
  it('syncs store actions and works in memory mode without a scope', async () => {
    const handle = createPrismStore()
    const instance = handle.create()
    expect(instance.store.getSnapshot().settings.palette).toBe('obsidian')
    expect(instance.store.getSnapshot().settings.enabled).toBe(false)
    instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, palette: 'warm' }, 'host', 2)
    instance.actions.syncEnvironment('zh-CN', 'light', true)
    expect(instance.store.getSnapshot().settings.palette).toBe('warm')
    expect(instance.store.getSnapshot().localeCode).toBe('zh-CN')
    expect(instance.store.getSnapshot().colorScheme).toBe('light')
    expect(instance.store.getSnapshot().osReducedMotion).toBe(true)

    const ctrl = new PrismSettingsController(undefined, undefined, { palette: 'claude' as never })
    expect(ctrl.getMode()).toBe('memory')
    expect(ctrl.getSettings().palette).toBe('warm')
    const events: string[] = []
    const off = ctrl.subscribe((s) => { events.push(s.accentTone) })

    await ctrl.setField('accentTone', 'iris')
    expect(events).toEqual(['iris'])
    expect(ctrl.getRevision()).toBe(1)

    await ctrl.applyPatch({})
    expect(ctrl.getRevision()).toBe(1)

    await ctrl.applyScenePreset('focus')
    expect(ctrl.getSettings().sidebarCompact).toBe(false)

    const badImport = await ctrl.importConfigJson('{bad')
    expect(badImport).toEqual({ ok: false, error: 'invalid-json' })

    const goodImport = await ctrl.importConfigJson(JSON.stringify({ accentTone: 'amber' }))
    expect(goodImport.ok).toBe(true)
    expect(ctrl.getSettings().accentTone).toBe('amber')

    const exported = JSON.parse(ctrl.exportConfigJson()) as { schema: string; settings: { accentTone: string } }
    expect(exported.schema).toBe('obsidian-prism-config-v1')
    expect(exported.settings.accentTone).toBe('amber')

    await ctrl.resetToDefaults()
    expect(ctrl.getSettings().accentTone).toBe('follow')
    expect(ctrl.resolveLocale('zh')).toBe('zh-CN')
    off()
  })

  it('writes only edited fields atomically, even when another caller changes an unrelated field while queued', async () => {
    const fixture = hostFixture()
    const gate = deferred<undefined>()
    fixture.mutate.mockImplementationOnce(async (request) => {
      await gate.promise
      return fixture.commit(request)
    })
    const first = fixture.controller.applyScenePreset('focus')
    await vi.waitFor(() => { expect(fixture.mutate).toHaveBeenCalledOnce() })
    const second = fixture.controller.applyScenePreset('eco')
    gate.resolve(undefined)
    await first
    await second
    expect(fixture.mutate).toHaveBeenCalledTimes(2)
    expect(fixture.mutate.mock.calls[1]?.[0].expectedRevision).toBe(4)
    expect(fixture.mutate.mock.calls.every(([request]) => request.ops.every(op => op.path.length === 1))).toBe(true)

    // The next queued edit was captured before an independent save reached the scope.
    const queued = fixture.controller.applyPatch({ accentTone: 'iris', palette: 'warm' })
    fixture.setSnapshot({ ...fixture.host(), chatFontCustom: 'Independent Font' }, 6)
    await queued
    expect(fixture.host().chatFontCustom).toBe('Independent Font')
    expect(fixture.controller.getSettings().chatFontCustom).toBe('Independent Font')
    expect(fixture.controller.getSettings().accentTone).toBe('iris')
    expect(fixture.mutate.mock.calls.at(-1)?.[0].ops).toEqual([
      { op: 'set', path: ['accentTone'], value: 'iris' },
      { op: 'set', path: ['palette'], value: 'warm' },
    ])
    expect(fixture.scope.set).not.toHaveBeenCalled()
  })

  it('rebases optimistic edits over new host state without losing later edits to the same field', async () => {
    const fixture = hostFixture()
    const firstAck = deferred<undefined>()
    fixture.mutate.mockImplementationOnce(async (request) => {
      await firstAck.promise
      return fixture.commit(request)
    })
    const first = fixture.controller.setField('accentTone', 'iris')
    await vi.waitFor(() => { expect(fixture.mutate).toHaveBeenCalledOnce() })
    const second = fixture.controller.setField('accentTone', 'amber')
    fixture.setSnapshot({ ...fixture.host(), chatFontCustom: 'New Font' }, 3)
    expect(fixture.controller.adoptFromScope()).toBe(true)
    expect(fixture.controller.getSettings()).toMatchObject({ accentTone: 'amber', chatFontCustom: 'New Font' })
    firstAck.resolve(undefined)
    await first
    expect(fixture.controller.getSettings().accentTone).toBe('amber')
    await second
    expect(fixture.host()).toMatchObject({ accentTone: 'amber', chatFontCustom: 'New Font' })
  })

  it.each(['import', 'reset', 'preset'] as const)('rejects a failed %s without retrying the batch as individual fields or publishing success', async (operation) => {
    const fixture = hostFixture({ accentTone: 'iris', palette: 'warm' })
    fixture.mutate.mockResolvedValueOnce(rejected('disk read-only'))
    const task = operation === 'import'
      ? fixture.controller.importConfigJson(JSON.stringify({ accentTone: 'amber' }))
      : operation === 'reset' ? fixture.controller.resetToDefaults() : fixture.controller.applyScenePreset('eco')
    await expect(task).rejects.toThrow('disk read-only')
    expect(fixture.controller.getSettings()).toMatchObject({ accentTone: 'iris', palette: 'warm' })
    expect(fixture.scope.set).not.toHaveBeenCalled()
    expect(fixture.mutate).toHaveBeenCalledOnce()
    expect(fixture.host()).toMatchObject({ accentTone: 'iris', palette: 'warm' })
    await fixture.controller.setField('accentTone', 'cobalt')
    expect(fixture.host().accentTone).toBe('cobalt')
  })

  it('rolls back a lost response without replaying it and preserves a later queued edit', async () => {
    const fixture = hostFixture()
    const failed = deferred<ReturnType<typeof accepted>>()
    fixture.mutate.mockImplementationOnce(() => failed.promise)
    const first = fixture.controller.setField('accentTone', 'iris')
    const rejection = expect(first).rejects.toThrow('response lost')
    await vi.waitFor(() => { expect(fixture.mutate).toHaveBeenCalledOnce() })
    const second = fixture.controller.setField('accentTone', 'amber')
    failed.reject(new Error('response lost'))
    await rejection
    expect(fixture.controller.getSettings().accentTone).toBe('amber')
    await second
    expect(fixture.host().accentTone).toBe('amber')
    expect(fixture.mutate).toHaveBeenCalledTimes(2)
    expect(fixture.scope.set).not.toHaveBeenCalled()
  })

  it.each([null, [], DEFAULT_PRISM_SETTINGS])('rejects a success envelope that does not confirm the imported field (%j)', async (value) => {
    const fixture = hostFixture()
    const response = accepted(fixture.host(), 4)
    fixture.mutate.mockResolvedValueOnce({
      ...response,
      result: { ok: true, value: { ...response.result.value, value } },
    })
    await expect(fixture.controller.importConfigJson(JSON.stringify({ accentTone: 'amber' }))).rejects.toThrow('did not confirm')
    expect(fixture.controller.getSettings().accentTone).toBe('follow')
    expect(fixture.scope.set).not.toHaveBeenCalled()
  })

  it('keeps an acknowledged revision ahead of a stale scope and refuses writes when the host stops accepting them', async () => {
    const fixture = hostFixture({}, false)
    await fixture.controller.setField('accentTone', 'iris')
    expect(fixture.controller.adoptFromScope()).toBe(false)
    expect(fixture.controller.getSettings().accentTone).toBe('iris')
    await fixture.controller.setField('accentTone', 'amber')
    expect(fixture.mutate.mock.calls[1]?.[0].expectedRevision).toBe(4)
    fixture.setSnapshot(fixture.host(), 5, false)
    await expect(fixture.controller.setField('accentTone', 'mono')).rejects.toThrow('not writable')
    expect(fixture.controller.getSettings().accentTone).toBe('amber')
    expect(fixture.mutate).toHaveBeenCalledTimes(2)
  })

  it.each(['import', 'reset'] as const)('detects a swallowed scope-only write failure during %s using the actual native scope and mirror', async (operation) => {
    const initial = { ...DEFAULT_PRISM_SETTINGS, accentTone: 'iris' as const }
    const describe = vi.fn(async () => ({
      rpcId: 'describe' as never,
      result: { ok: true as const, value: { writable: true, hasDocument: true, namespaces: [namespaceView(initial, 3)] } },
    }))
    const mutate = vi.fn(async () => rejected('disk read-only'))
    const wire = { settings: { describe, mutate } }
    const mirror = new SettingsDescribeMirror(wire as never)
    const scope = new SettingsScopeController<PrismSettings>(
      wire as never, { namespace: PRISM_SETTINGS_NAMESPACE, decode: value => value as PrismSettings },
      mirror, 'host', new SettingsSchemaService(new Context()),
    )
    await mirror.load()
    const controller = new PrismSettingsController(scope)
    const off = scope.subscribe(() => { controller.adoptFromScope() })
    try {
      const task = operation === 'import'
        ? controller.importConfigJson(JSON.stringify({ accentTone: 'amber' }))
        : controller.resetToDefaults()
      await expect(task).rejects.toThrow('not saved')
      expect(controller.getSettings().accentTone).toBe('iris')
      expect(scope.getSnapshot().value?.accentTone).toBe('iris')
      expect(describe.mock.calls.length).toBeGreaterThan(1)
    } finally {
      off()
      await scope.dispose()
    }
  })
})

type Mutation = { ns: string; expectedRevision?: number; ops: Array<{ op: 'set' | 'unset'; path: string[]; value?: unknown }> }

function namespaceView(value: PrismSettings, revision: number): SettingsNamespaceView {
  return { registrationId: 'fixture-registration' as never, ns: PRISM_SETTINGS_NAMESPACE, schema: {}, value, revision, applies: 'live', secrets: [] }
}
function accepted(value: PrismSettings, revision: number) {
  return { rpcId: 'mutate' as never, result: { ok: true as const, value: namespaceView(value, revision) } }
}
function rejected(message: string) {
  return { rpcId: 'mutate' as never, result: { ok: false as const, error: { code: 'settings-rejected', message } } }
}
function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
function hostFixture(initial: Partial<PrismSettings> = {}, publish = true) {
  let host = { ...DEFAULT_PRISM_SETTINGS, ...initial }
  let revision = 3
  let snapshot: SettingsScopeSnapshot<PrismSettings> = { registrationId: 'fixture-registration' as never,
    status: 'ready', value: host, base: {}, user: {}, revision, writable: true, mode: 'host',
  }
  const scope = { getSnapshot: () => snapshot, subscribe: () => () => {}, set: vi.fn(async () => {}), unset: vi.fn(async () => {}) }
  const commit = (request: Mutation) => {
    expect(request.ns).toBe(PRISM_SETTINGS_NAMESPACE)
    expect(request.expectedRevision).toBe(revision)
    const update: Record<string, unknown> = { ...host }
    for (const op of request.ops) {
      expect(op.path).toHaveLength(1)
      update[op.path[0]!] = op.value
    }
    host = update as unknown as PrismSettings
    revision++
    if (publish) snapshot = { ...snapshot, value: host, revision }
    return accepted(host, revision)
  }
  const mutate = vi.fn(async (request: Mutation): Promise<ReturnType<typeof accepted> | ReturnType<typeof rejected>> => commit(request))
  const controller = new PrismSettingsController(scope, () => ({ api: { settings: { mutate } } }) as never)
  return {
    controller, scope, mutate, commit, host: () => host,
    setSnapshot(value: PrismSettings, nextRevision: number, writable = true) {
      host = value
      revision = nextRevision
      snapshot = { ...snapshot, value, revision, writable }
    },
  }
}
