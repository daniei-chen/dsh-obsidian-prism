// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import type { ConnectionHandle } from '@deepseek-ai/dsh-api-remotes/client'
import { useSyncExternalStore } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SettingsDescribeMirror } from '../../ui-settings/src/client/settings-mirror.ts'
import { SettingsScopeController } from '../../ui-settings/src/client/settings-scope.ts'
import { SettingsSchemaService } from '../../ui-settings/src/client/schema.ts'
import { DEFAULT_PRISM_SETTINGS, PRISM_SETTINGS_NAMESPACE, type PrismSettings } from '../src/shared/schema.ts'
import { translatePrism } from '../src/shared/i18n.ts'
import { createPrismStore, PrismSettingsController } from '../src/client/store.ts'
import { PrismGeneralRow, type PrismGeneralRowComponentProps } from '../src/client/ui/PrismGeneralRow.tsx'

type Mutation = Parameters<ConnectionHandle['api']['settings']['mutate']>[0]
type MutationResponse = Awaited<ReturnType<ConnectionHandle['api']['settings']['mutate']>>

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

const disposers: Array<() => Promise<void>> = []
afterEach(async () => {
  cleanup()
  for (const dispose of disposers.splice(0)) await dispose()
  vi.restoreAllMocks()
})

async function nativeFixture() {
  let host = { ...DEFAULT_PRISM_SETTINGS, enabled: true }
  let revision = 3
  let registrationId = 'fixture-registration' as Parameters<typeof mirror.acceptView>[0]['registrationId']
  const view = () => ({ registrationId,
    ns: PRISM_SETTINGS_NAMESPACE, schema: {}, value: host, revision,
    applies: 'live' as const, secrets: [],
  })
  const requests: Array<{ request: Mutation; response: ReturnType<typeof deferred<MutationResponse>> }> = []
  const wire = { settings: {
    describe: vi.fn(async () => ({
      rpcId: 'describe' as never,
      result: { ok: true as const, value: { writable: true, hasDocument: true, namespaces: [view()] } },
    })),
    mutate: vi.fn((request: Mutation): Promise<MutationResponse> => {
      const response = deferred<MutationResponse>()
      requests.push({ request, response })
      return response.promise
    }),
  } }
  const mirror = new SettingsDescribeMirror(wire as never)
  const scope = new SettingsScopeController<PrismSettings>(
    wire as never, { namespace: PRISM_SETTINGS_NAMESPACE, decode: value => value as PrismSettings },
    mirror, 'host', new SettingsSchemaService(new Context()),
  )
  await mirror.load()
  const acceptView = vi.fn((...args: Parameters<typeof mirror.acceptView>) => { mirror.acceptView(...args) })
  const controller = new PrismSettingsController(scope, () => ({ api: wire }) as never, undefined, acceptView)
  const instance = createPrismStore().create()
  const sync = () => { instance.actions.syncSettings(controller.getSettings(), controller.getMode(), controller.getRevision()) }
  const offController = controller.subscribe(sync)
  const offScope = scope.subscribe(() => { controller.adoptFromScope() })
  sync()
  instance.actions.syncEnvironment('en', 'dark')
  disposers.push(async () => { offScope(); offController(); await scope.dispose() })
  const commit = (request: Mutation): MutationResponse => {
    expect(request.expectedRevision).toBe(revision)
    expect(request.expectedRegistrationId).toBe(registrationId)
    for (const op of request.ops) {
      expect(op.op).toBe('set')
      expect(op.path).toHaveLength(1)
      if (op.op === 'set') host = { ...host, [op.path[0]!]: op.value }
    }
    revision++
    return { rpcId: 'mutate' as never, result: { ok: true, value: view() } }
  }
  const refresh = async (patch: Partial<PrismSettings>, nextRevision = revision + 1) => {
    host = { ...host, ...patch }
    if (nextRevision < revision) registrationId = 'replacement-registration' as typeof registrationId
    revision = nextRevision
    await mirror.load()
  }
  const saves: Promise<void>[] = []
  const subscribe = (listener: () => void) => instance.subscribe(listener)
  const getSnapshot = () => instance.getSnapshot()
  const useStore: PrismGeneralRowComponentProps['useStore'] = selector =>
    selector(useSyncExternalStore(subscribe, getSnapshot))
  const mount = () => render(<PrismGeneralRow
    useStore={useStore} actions={instance.actions}
    useSessions={(() => undefined) as never} useWorkspaces={(() => undefined) as never}
    setEnabled={(enabled) => {
      const save = controller.setField('enabled', enabled)
      saves.push(save)
      return save
    }}
    applyPreset={preset => controller.applyScenePreset(preset)}
  />)
  const nextRequest = (index: number) => waitFor(() => {
    expect(requests).toHaveLength(index + 1)
    return requests[index]!
  })
  return { scope, mirror, controller, instance, acceptView, wire, requests, commit, refresh, mount, nextRequest, saves }
}

function toggle() {
  return document.querySelector<HTMLButtonElement>('[data-prism-toggle]')!
}

describe('Prism mutation responses against the current native settings scope', () => {
  it('retires an optimistic old master-toggle draft as soon as the replacement registration is observed', async () => {
    const f = await nativeFixture()
    f.mount()
    fireEvent.click(toggle())
    const first = await f.nextRequest(0)
    const oldAnswer = f.commit(first.request)
    expect(toggle().getAttribute('aria-pressed')).toBe('false')
    await act(async () => { await f.refresh({ enabled: true }, 0) })
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
    await act(async () => { first.response.resolve(oldAnswer); await f.saves[0] })
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
    expect(f.acceptView).not.toHaveBeenCalled()
    expect(f.scope.getSnapshot()).toMatchObject({ registrationId: 'replacement-registration', revision: 0, value: { enabled: true } })
  })

  it('keeps the General row off when an old higher-revision acknowledgement crosses a real Scope registration change', async () => {
    const f = await nativeFixture()
    f.mount()
    let saving!: Promise<void>
    act(() => { saving = f.controller.setField('accentTone', 'iris') })
    const first = await f.nextRequest(0)
    const oldAnswer = f.commit(first.request)
    await act(async () => { await f.refresh({ enabled: false, palette: 'warm' }, 0) })
    await act(async () => { first.response.resolve(oldAnswer); await saving })
    expect(f.acceptView).not.toHaveBeenCalled()
    expect(f.scope.getSnapshot()).toMatchObject({ registrationId: 'replacement-registration', revision: 0, value: { enabled: false } })
    expect(f.instance.store.getSnapshot().settings.enabled).toBe(false)
    expect(toggle().getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps a newer master-off snapshot when an older unrelated save succeeds, including the reactive General row', async () => {
    const f = await nativeFixture()
    f.mount()
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
    let saving!: Promise<void>
    act(() => { saving = f.controller.setField('accentTone', 'iris') })
    const first = await f.nextRequest(0)
    const oldAnswer = f.commit(first.request)
    await act(async () => { await f.refresh({ enabled: false, accentTone: 'amber' }) })
    expect(f.scope.getSnapshot()).toMatchObject({ revision: 5, value: { enabled: false, accentTone: 'amber' } })
    expect(toggle().getAttribute('aria-pressed')).toBe('false')
    const publications: Array<{ enabled: boolean; scopeRevision: number | undefined }> = []
    const off = f.controller.subscribe((settings) => {
      publications.push({ enabled: settings.enabled, scopeRevision: f.scope.getSnapshot().revision })
    })
    try {
      await act(async () => { first.response.resolve(oldAnswer); await saving })
      expect(f.acceptView).not.toHaveBeenCalled()
      expect(f.scope.getSnapshot()).toMatchObject({ revision: 5, value: { enabled: false, accentTone: 'amber' } })
      expect(f.controller.getSettings()).toMatchObject({ enabled: false, accentTone: 'amber' })
      expect(f.instance.store.getSnapshot().settings).toMatchObject({ enabled: false, accentTone: 'amber' })
      expect(publications.length).toBeGreaterThan(0)
      expect(publications.every(value => !value.enabled && value.scopeRevision === 5)).toBe(true)
      expect(toggle().getAttribute('aria-pressed')).toBe('false')
      expect(screen.queryByRole('alert')).toBeNull()
      expect(f.wire.settings.mutate).toHaveBeenCalledOnce()
    } finally { off() }
  })

  it('preserves a later toggle while declining the old acknowledgement and fences its queued write with the newer scope revision', async () => {
    const f = await nativeFixture()
    f.mount()
    fireEvent.click(toggle())
    expect(toggle().getAttribute('aria-pressed')).toBe('false')
    const first = await f.nextRequest(0)
    const oldAnswer = f.commit(first.request)
    fireEvent.click(toggle())
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
    await act(async () => { await f.refresh({ palette: 'warm' }) })
    expect(f.requests).toHaveLength(1)
    await act(async () => { first.response.resolve(oldAnswer); await f.saves[0] })
    const second = await f.nextRequest(1)
    expect(f.acceptView).not.toHaveBeenCalled()
    expect(second.request).toMatchObject({
      expectedRevision: 5, ops: [{ op: 'set', path: ['enabled'], value: true }],
    })
    expect(f.scope.getSnapshot()).toMatchObject({ revision: 5, value: { enabled: false, palette: 'warm' } })
    expect(f.controller.getSettings()).toMatchObject({ enabled: true, palette: 'warm' })
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
    await act(async () => { second.response.resolve(f.commit(second.request)); await f.saves[1] })
    expect(f.acceptView).toHaveBeenCalledOnce()
    expect(f.scope.getSnapshot()).toMatchObject({ revision: 6, value: { enabled: true, palette: 'warm' } })
    expect(f.instance.store.getSnapshot().settings).toMatchObject({ enabled: true, palette: 'warm' })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each(['unconfirmed', 'rejected', 'transport'] as const)('still reports %s save failures when a newer snapshot already arrived', async (failure) => {
    const f = await nativeFixture()
    f.mount()
    fireEvent.click(toggle())
    const first = await f.nextRequest(0)
    const oldAnswer = f.commit(first.request)
    await act(async () => { await f.refresh({ enabled: true }) })
    const rejection = expect(f.saves[0]).rejects.toThrow(failure === 'unconfirmed' ? 'did not confirm' : 'save failed')
    await act(async () => {
      if (failure === 'transport') first.response.reject(new Error('save failed'))
      else if (failure === 'rejected') first.response.resolve({
        rpcId: 'mutate' as never,
        result: { ok: false, error: { code: 'settings-rejected', message: 'save failed', details: { ns: PRISM_SETTINGS_NAMESPACE } } },
      })
      else {
        if (!oldAnswer.result.ok) throw new Error('Expected the held success response')
        first.response.resolve({ ...oldAnswer, result: {
          ok: true, value: { ...oldAnswer.result.value, value: { ...DEFAULT_PRISM_SETTINGS, enabled: true } },
        } })
      }
      await rejection
    })
    expect(screen.getByRole('alert').textContent).toBe(translatePrism('en', 'operationError'))
    expect(f.acceptView).not.toHaveBeenCalled()
    expect(f.scope.getSnapshot()).toMatchObject({ revision: 5, value: { enabled: true } })
    expect(f.controller.getSettings().enabled).toBe(true)
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
  })

  it('accepts a refreshed lower revision after native namespace re-registration and saves against it', async () => {
    const f = await nativeFixture()
    f.mount()
    fireEvent.click(toggle())
    const first = await f.nextRequest(0)
    await act(async () => { first.response.resolve(f.commit(first.request)); await f.saves[0] })
    expect(f.scope.getSnapshot().revision).toBe(4)
    await act(async () => { await f.refresh({ enabled: true, palette: 'host' }, 0) })
    expect(f.scope.getSnapshot()).toMatchObject({ revision: 0, value: { enabled: true, palette: 'host' } })
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(toggle())
    const second = await f.nextRequest(1)
    expect(second.request.expectedRevision).toBe(0)
    await act(async () => { second.response.resolve(f.commit(second.request)); await f.saves[1] })
    expect(f.scope.getSnapshot()).toMatchObject({ revision: 1, value: { enabled: false, palette: 'host' } })
    expect(f.instance.store.getSnapshot().settings).toMatchObject({ enabled: false, palette: 'host' })
    expect(f.acceptView).toHaveBeenCalledTimes(2)
    expect(toggle().getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
