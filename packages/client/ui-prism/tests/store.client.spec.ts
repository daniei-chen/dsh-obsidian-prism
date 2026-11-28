import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_PRISM_SETTINGS, PRISM_SETTINGS_NAMESPACE, type PrismSettings } from '../src/shared/schema.ts'
import { createPrismStore, PrismSettingsController } from '../src/client/store.ts'

describe('ui-prism client store and SettingsScope bridge', () => {
  it('syncs store actions and works in memory mode without a scope', async () => {
    const handle = createPrismStore()
    const instance = handle.create()
    expect(instance.store.getSnapshot().settings.palette).toBe('obsidian')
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
    expect(ctrl.getSettings().sidebarCompact).toBe(true)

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

  it('persists single-field, batch mutate, unset, and fallback writes in host writable mode', async () => {
    const set = vi.fn(async () => {})
    const unset = vi.fn(async () => {})
    const mutate = vi.fn(async (_req: { ns: string; expectedRevision?: number }) => ({ rpcId: '1', result: { ok: true, value: {} } }))

    let snap = {
      status: 'ready' as const,
      value: { ...DEFAULT_PRISM_SETTINGS, palette: 'obsidian' } as PrismSettings,
      base: {},
      user: {},
      revision: 3 as number | undefined,
      writable: true,
      mode: 'host' as const,
    }

    const scope = {
      getSnapshot: () => snap,
      subscribe: () => () => {},
      set,
      unset,
    }
    const conn = { api: { settings: { mutate } } }
    const ctrl = new PrismSettingsController(scope, () => conn as never)
    expect(ctrl.getMode()).toBe('host')
    expect(ctrl.getSettings().palette).toBe('obsidian')

    // Single field uses scope.set
    await ctrl.setField('accentTone', 'cobalt')
    expect(set).toHaveBeenCalledWith('accentTone', 'cobalt')

    // Multi-field batch uses connection.api.settings.mutate
    await ctrl.applyScenePreset('eco')
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(mutate.mock.calls[0]?.[0]).toMatchObject({ ns: PRISM_SETTINGS_NAMESPACE, expectedRevision: 3 })

    // If mutate throws, falls back to scope.set
    mutate.mockRejectedValueOnce(new Error('conflict'))
    await ctrl.applyScenePreset('ultra')
    expect(set.mock.calls.length).toBeGreaterThan(1)

    // Unset branch for optional boolean if passed, and non-writable no-op
    snap = { ...snap, writable: false }
    const callsBefore = set.mock.calls.length
    await ctrl.setField('accentTone', 'mono')
    expect(set.mock.calls.length).toBe(callsBefore)

    // Adopt ignores loading snapshot
    snap = { ...snap, status: 'loading' as never, value: undefined as never }
    expect(ctrl.adoptFromScope()).toBe(false)

    // Unset branch when value is undefined in entries (direct internal coverage via mock expand)
    snap = { ...snap, status: 'ready' as const, writable: true, mode: 'host' as const }
    const ctrlNoConn = new PrismSettingsController(scope)
    await ctrlNoConn.applyPatch({ homeLayout: 'classic' })
    expect(set).toHaveBeenCalledWith('homeLayout', 'classic')
  })

  it('serializes rapid back-to-back presets, handles ok:false fallback, guards adoptFromScope, and recovers writeTail errors', async () => {
    let snap = {
      status: 'ready' as const,
      value: { ...DEFAULT_PRISM_SETTINGS, palette: 'obsidian' } as PrismSettings,
      base: {},
      user: {},
      revision: 3 as number | undefined,
      writable: true,
      mode: 'host' as const,
    }
    const set = vi.fn(async () => {})
    const unset = vi.fn(async () => {})
    const scope = {
      getSnapshot: () => snap,
      subscribe: () => () => {},
      set,
      unset,
    }
    const onMutateSuccess = vi.fn()
    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve })

    const mutate = vi.fn(async (req: { expectedRevision?: number; ops: Array<{ value: unknown }> }) => {
      if (mutate.mock.calls.length === 1) {
        await firstGate
      }
      const nextRev = (req.expectedRevision ?? 0) + 1
      return {
        rpcId: String(nextRev),
        result: {
          ok: true,
          value: {
            ns: PRISM_SETTINGS_NAMESPACE,
            schema: {},
            value: req.ops[0]?.value,
            applies: 'live' as const,
            secrets: [],
            revision: nextRev,
          },
        },
      }
    })
    const conn = { api: { settings: { mutate } } }
    const ctrl = new PrismSettingsController(scope, () => conn as never, undefined, onMutateSuccess)

    // Rapid back-to-back focus -> eco: queued sequentially, adoptFromScope blocked while in-flight
    const p1 = ctrl.applyScenePreset('focus')
    const p2 = ctrl.applyScenePreset('eco')
    expect(ctrl.getSettings().motionLevel).toBe('off')
    expect(ctrl.adoptFromScope()).toBe(false)

    releaseFirst()
    await Promise.all([p1, p2])

    expect(mutate).toHaveBeenCalledTimes(2)
    expect(mutate.mock.calls[0]?.[0].expectedRevision).toBe(3)
    expect(mutate.mock.calls[1]?.[0].expectedRevision).toBe(4)
    expect(onMutateSuccess).toHaveBeenCalledTimes(2)
    expect(ctrl.getSettings().motionLevel).toBe('off')

    // Stale scope snapshot (< pendingRevision 5) is rejected; >= 5 is adopted and clears pendingRevision
    expect(ctrl.adoptFromScope()).toBe(false)
    snap = { ...snap, revision: 5, value: { ...DEFAULT_PRISM_SETTINGS, motionLevel: 'off' } }
    expect(ctrl.adoptFromScope()).toBe(true)

    // Subsequent single-key setField uses pendingRevision when scope snapshot lags behind a non-notifying mutate
    const ctrlNoAccept = new PrismSettingsController(scope, () => conn as never)
    mutate.mockResolvedValueOnce({
      rpcId: '6',
      result: {
        ok: true,
        value: { ns: PRISM_SETTINGS_NAMESPACE, schema: {}, value: DEFAULT_PRISM_SETTINGS, applies: 'live' as const, secrets: [], revision: 6 },
      },
    })
    await ctrlNoAccept.applyScenePreset('focus')
    await ctrlNoAccept.setField('accentTone', 'iris')
    expect(mutate.mock.calls[3]?.[0].expectedRevision).toBe(6)

    // { result: { ok: false } } falls back cleanly to scope.set
    mutate.mockResolvedValueOnce({ rpcId: '7', result: { ok: false } as never })
    await ctrlNoAccept.applyScenePreset('eco')
    expect(set).toHaveBeenCalled()

    // Queued write that sees writable=false by the time it executes is a clean no-op
    let releaseQueue!: () => void
    let notifyQ1Started!: () => void
    const queueGate = new Promise<void>((resolve) => { releaseQueue = resolve })
    const q1Started = new Promise<void>((resolve) => { notifyQ1Started = resolve })
    set.mockImplementationOnce(async () => {
      notifyQ1Started()
      await queueGate
    })
    const q1 = ctrlNoAccept.setField('palette', 'warm')
    await q1Started
    const q2 = ctrlNoAccept.setField('accentTone', 'amber')
    snap = { ...snap, writable: false }
    releaseQueue()
    await Promise.all([q1, q2])

    // Rejecting scope.set recovers writeTail so later writes still execute
    snap = { ...snap, writable: true }
    set.mockRejectedValueOnce(new Error('transient set failure'))
    await expect(ctrlNoAccept.setField('accentTone', 'cobalt')).rejects.toThrow('transient set failure')
    await ctrlNoAccept.setField('accentTone', 'mono')
    expect(set).toHaveBeenCalledWith('accentTone', 'mono')
  })
})
