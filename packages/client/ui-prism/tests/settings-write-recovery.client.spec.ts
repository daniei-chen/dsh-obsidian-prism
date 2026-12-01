/** Direct atomic saves recover through the native shared mirror before queued edits resume. */
import { Context } from '@deepseek-ai/cordis'
import type { ConnectionHandle, SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import type { SettingsScope } from '@deepseek-ai/dsh-client-runtime/client'
import { describe, expect, it, vi } from 'vitest'
import { SettingsDescribeMirror } from '../../ui-settings/src/client/settings-mirror.ts'
import { SettingsScopeBinder } from '../../ui-settings/src/client/settings-scope.ts'
import { SettingsSchemaService } from '../../ui-settings/src/client/schema.ts'
import { PrismSettingsController } from '../src/client/store.ts'
import { DEFAULT_PRISM_SETTINGS, PRISM_SETTINGS_NAMESPACE, type PrismSettings } from '../src/shared/schema.ts'

type Mutation = Parameters<ConnectionHandle['api']['settings']['mutate']>[0]
type MutationResponse = Awaited<ReturnType<ConnectionHandle['api']['settings']['mutate']>>

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((yes) => { resolve = yes })
  return { promise, resolve }
}

async function fixture() {
  let settings = { ...DEFAULT_PRISM_SETTINGS }
  let revision = 3
  const registrationId = 'recovery-registration' as SettingsNamespaceView['registrationId']
  const view = (): SettingsNamespaceView => ({
    ns: PRISM_SETTINGS_NAMESPACE, registrationId, revision, value: settings,
    schema: {}, applies: 'live', secrets: [],
  })
  const accepted = (): MutationResponse => ({ rpcId: 'save' as never, result: { ok: true, value: view() } })
  const rejected = (message: string): MutationResponse => ({
    rpcId: 'save' as never, result: { ok: false, error: { code: 'settings-rejected', message, details: { ns: PRISM_SETTINGS_NAMESPACE } } },
  })
  const commit = (request: Mutation): MutationResponse => {
    if (request.expectedRevision !== revision) return rejected('revision conflict')
    expect(request.expectedRegistrationId).toBe(registrationId)
    for (const op of request.ops) {
      expect(op.op).toBe('set')
      if (op.op === 'set') settings = { ...settings, [op.path[0]!]: op.value }
    }
    revision++
    return accepted()
  }
  const wire = { settings: {
    describe: vi.fn(async () => ({
      rpcId: 'read' as never,
      result: { ok: true as const, value: { writable: true, hasDocument: true, namespaces: [view()] } },
    })),
    mutate: vi.fn(async (request: Mutation) => commit(request)),
  } }
  const mirror = new SettingsDescribeMirror(wire as never)
  await mirror.load()
  const ctx = new Context()
  ctx.provide('connection', { api: wire, isLoopback: true } as never)
  const binder = ctx.plugin(SettingsScopeBinder, { mirror, schema: new SettingsSchemaService(ctx) })
  await binder.await()
  let scope!: SettingsScope<PrismSettings>
  const owner = ctx.plugin({
    inject: ['connection', 'settingsScope'],
    apply(plugin: Context) {
      scope = plugin.settingsScope.bind<PrismSettings>({ namespace: PRISM_SETTINGS_NAMESPACE, decode: value => value as PrismSettings })
    },
  })
  await owner.await()
  const controller = new PrismSettingsController(
    scope, () => ({ api: wire }) as never, undefined,
    (value, origin) => { mirror.acceptView(value, origin) },
    () => ctx.settingsScope.refresh(),
  )
  const off = scope.subscribe(() => { controller.adoptFromScope() })
  return {
    wire, scope, controller, commit, accepted, rejected,
    external(patch: Partial<PrismSettings>) { settings = { ...settings, ...patch }; revision++ },
    host: () => ({ settings, revision }),
    async dispose() { off(); await owner.dispose(); await binder.dispose() },
  }
}

describe('Prism atomic save recovery without a settings invalidation', () => {
  it.each(['transport', 'conflict', 'unconfirmed'] as const)(
    'refreshes a %s outcome before starting the next queued edit and never replays the failed save', async (failure) => {
      const f = await fixture()
      const release = deferred()
      f.wire.settings.mutate.mockImplementationOnce(async (request) => {
        await release.promise
        f.external({ chatFontCustom: 'Independent Font' })
        if (failure === 'conflict') return f.rejected('revision conflict')
        const response = f.commit({ ...request, expectedRevision: f.host().revision })
        if (failure === 'transport') throw new Error('acknowledgement lost')
        if (!response.result.ok) throw new Error('Expected a committed save')
        return { ...response, result: { ok: true, value: { ...response.result.value, value: null } } }
      })
      try {
        const first = f.controller.setField('accentTone', 'iris')
        const failed = expect(first).rejects.toThrow(failure === 'transport' ? 'acknowledgement lost' : failure === 'conflict' ? 'revision conflict' : 'did not confirm')
        await vi.waitFor(() => { expect(f.wire.settings.mutate).toHaveBeenCalledOnce() })
        const second = f.controller.setField('palette', 'warm')
        const settled = Promise.allSettled([first, second])
        release.resolve()
        await failed
        const outcomes = await settled
        expect(outcomes[1]?.status).toBe('fulfilled')
        expect(f.wire.settings.describe).toHaveBeenCalledTimes(2)
        expect(f.wire.settings.mutate).toHaveBeenCalledTimes(2)
        expect(f.wire.settings.mutate.mock.calls[1]?.[0].expectedRevision).toBe(failure === 'conflict' ? 4 : 5)
        expect(f.wire.settings.mutate.mock.calls[1]?.[0].ops).toEqual([{ op: 'set', path: ['palette'], value: 'warm' }])
        expect(f.host().settings).toMatchObject({
          accentTone: failure === 'conflict' ? 'follow' : 'iris', palette: 'warm', chatFontCustom: 'Independent Font',
        })
        expect(f.controller.getSettings()).toEqual(f.host().settings)
        expect(f.scope.getSnapshot().revision).toBe(f.host().revision)
      } finally { release.resolve(); await f.dispose() }
    },
  )

  it('keeps the original save error when recovery is unavailable and permits a later explicit retry after refresh', async () => {
    const f = await fixture()
    f.wire.settings.mutate.mockImplementationOnce(async (request) => {
      f.commit(request)
      throw new Error('acknowledgement lost')
    })
    f.wire.settings.describe.mockRejectedValueOnce(new Error('recovery offline'))
    try {
      await expect(f.controller.setField('accentTone', 'iris')).rejects.toThrow('acknowledgement lost')
      expect(f.wire.settings.mutate).toHaveBeenCalledOnce()
      await expect(f.controller.setField('palette', 'warm')).rejects.toThrow('revision conflict')
      expect(f.controller.getSettings().accentTone).toBe('iris')
      expect(f.controller.getSettings().palette).toBe('obsidian')
      await f.controller.setField('palette', 'warm')
      expect(f.host().settings).toMatchObject({ accentTone: 'iris', palette: 'warm' })
      expect(f.wire.settings.mutate).toHaveBeenCalledTimes(3)
      expect(f.wire.settings.describe).toHaveBeenCalledTimes(3)
    } finally { await f.dispose() }
  })
})
