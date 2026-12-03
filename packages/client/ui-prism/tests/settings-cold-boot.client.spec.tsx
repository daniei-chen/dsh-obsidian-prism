// @vitest-environment jsdom
import { useSyncExternalStore } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import type { ClientModuleLoader } from '@deepseek-ai/dsh-client-modules/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { apply as settingsApply, inject as settingsInject } from '@deepseek-ai/dsh-client-ui-settings/client'
import { apply as themeApply, inject as themeInject } from '@deepseek-ai/dsh-client-ui-theme/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, inject } from '../src/client/index.ts'
import { DeferredPrismOverlay, type DeferredOverlayProps } from '../src/client/deferred-overlay.tsx'
import { createPrismStore } from '../src/client/store.ts'
import {
  DEFAULT_PRISM_SETTINGS, encodePrismMascotRoster, PRISM_SETTINGS_NAMESPACE, PrismSettingsSchema,
  type PrismSettings,
} from '../src/shared/schema.ts'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

async function boot(enabled: boolean) {
  const ctx = new Context()
  let settings = {
    ...DEFAULT_PRISM_SETTINGS, enabled, contextMenu: false, inlineDiff: false,
    omniModule: 'off' as const, thoughtTranslate: 'off' as const,
  }
  const view = () => ({ registrationId: 'fixture-registration' as never,
    ns: PRISM_SETTINGS_NAMESPACE, schema: PrismSettingsSchema.toJSON(), value: settings,
    applies: 'live' as const, secrets: [], revision: 1,
  })
  let release!: (present: boolean) => void
  const response = new Promise<boolean>((resolve) => { release = resolve })
  const describeSettings = vi.fn(async () => ({
    rpcId: 'describe', result: {
      ok: true, value: { writable: true, hasDocument: true, namespaces: await response ? [view()] : [] },
    },
  }))
  const loadModule = vi.fn<ClientModuleLoader['import']>(() => new Promise(() => {}))
  const listSessions = vi.fn(async () => ({ rpcId: 'sessions', result: { ok: true, value: { items: [] } } }))
  ctx.provide('modules', { import: loadModule } as never)
  ctx.provide('connection', {
    isLoopback: true,
    api: {
      settings: {
        describe: describeSettings,
        mutate: vi.fn(async (req: { ops: Array<{ path: string[]; value: unknown }> }) => {
          for (const op of req.ops) {
            settings = op.path.length === 0
              ? { ...settings, ...op.value as typeof settings }
              : { ...settings, [op.path[0]!]: op.value }
          }
          return { rpcId: 'mutate', result: { ok: true, value: view() } }
        }),
      },
      sessions: { list: listSessions },
    },
  } as never)
  ctx.provide('sessions', {
    list: { getSnapshot: () => ({ ids: [], byId: {}, current: undefined }), subscribe: () => () => {} },
    currentProvideInfo: {
      getSnapshot: () => ({ sessionId: undefined, hooks: { session: undefined }, props: {} }), subscribe: () => () => {},
    },
    scope: () => undefined, sessionOf: () => undefined,
  } as never)
  ctx.provide('workspaces', {
    list: {
      getSnapshot: () => ({ items: [], state: 'idle', phase: 'pending', error: null, baselinesReady: false }),
      subscribe: () => () => {},
    },
  } as never)
  await ctx.plugin(SlotRegistry).await()
  ctx.provide('locale', new LocaleRuntime(ctx))
  new TestRemote(ctx)
  const settingsFiber = ctx.plugin({ inject: [...settingsInject], apply: settingsApply })
  await settingsFiber.await()
  const themeFiber = ctx.plugin({ inject: [...themeInject], apply: themeApply })
  await themeFiber.await()
  ctx.slots.register({ name: 'root', children: {
    'sidebar.brand.mark': { kind: 'single', scope: 'root' },
    'conversation.hero.brand.mark': { kind: 'single', scope: 'root' },
    'conversation.hero.widget': { kind: 'list', scope: 'root' },
    'settings.section': { kind: 'list', scope: 'root' },
    'settings.general.item': { kind: 'list', scope: 'root' },
    'shell.overlay': { kind: 'list', scope: 'root' },
    'conversation.input.context': { kind: 'single', scope: 'session' },
  } } as never, () => null)
  const prismFiber = ctx.plugin({ inject: [...inject], apply })
  await prismFiber.await()
  const entry = ctx.slots.entries('shell.overlay').find(item => item.options.id === 'prism-overlay')!
  const instance = (entry.store as ReturnType<typeof createPrismStore>).create()
  const face = (entry.inject as (actions: typeof instance.actions) => Pick<DeferredOverlayProps,
    'loadModule' | 'onModuleError' | 'onOmniReady'>)(instance.actions)
  const subscribe = (listener: () => void) => instance.store.subscribe(listener)
  const getSnapshot = () => instance.store.getSnapshot()
  function Overlay() {
    const snapshot = useSyncExternalStore(subscribe, getSnapshot)
    return <DeferredPrismOverlay {...face} actions={instance.actions}
      useStore={selector => selector(snapshot)} useSessions={(() => undefined) as never}
      useWorkspaces={(() => undefined) as never} />
  }
  render(<Overlay />)
  const dispose = async () => {
    await prismFiber.dispose()
    await themeFiber.dispose()
    await settingsFiber.dispose()
  }
  return { ctx, loadModule, listSessions, release, instance, dispose }
}

describe('Prism cold boot with the native asynchronous settings services', () => {
  it.each([false, true])('does not activate defaults while saved enabled=%s is loading', async (enabled) => {
    const f = await boot(enabled)
    try {
      expect(f.loadModule).not.toHaveBeenCalled()
      expect(f.listSessions).not.toHaveBeenCalled()
      expect(f.ctx.slots.entries('conversation.input.context')).toHaveLength(0)
      expect(f.instance.store.getSnapshot().settings.enabled).toBe(false)
      await act(async () => { f.release(true) })
      await vi.waitFor(() => {
        expect(f.instance.store.getSnapshot().revision).toBeGreaterThan(0)
      })
      expect(f.instance.store.getSnapshot().settings.enabled).toBe(enabled)
      expect(f.loadModule).not.toHaveBeenCalled()
      expect(f.ctx.slots.entries('conversation.input.context')).toHaveLength(enabled ? 1 : 0)
      const scope = f.ctx.settingsScope.bind({ namespace: PRISM_SETTINGS_NAMESPACE })
      await act(async () => {
        if (!enabled) await scope.set('enabled', true)
        await scope.set('omniModule', 'on')
      })
      await vi.waitFor(() => {
        expect(f.loadModule.mock.calls.map(([id]) => id.split('/').at(-1)).sort()).toEqual(['omni', 'omni-pane'])
      })
    } finally {
      cleanup()
      await f.dispose()
    }
  })

  it('keeps Prism active with the host palette while all 32 rosters round-trip through native settings', async () => {
    const f = await boot(true)
    try {
      await act(async () => { f.release(true) })
      await vi.waitFor(() => { expect(f.instance.store.getSnapshot().revision).toBeGreaterThan(0) })
      const scope = f.ctx.settingsScope.bind<PrismSettings>({ namespace: PRISM_SETTINGS_NAMESPACE })
      for (let mask = 0; mask < 32; mask++) {
        const mascot = encodePrismMascotRoster({
          c: mask & 1,
          k: (mask >> 1) & 1,
          d: (mask >> 2) & 1,
          w: (mask >> 3) & 1,
          minis: Boolean(mask & 16),
        })
        await act(async () => { await scope.set('mascot', mascot) })
        expect(scope.getSnapshot()).toMatchObject({
          status: 'ready', mode: 'host', value: { enabled: true, palette: 'host', mascot },
        })
        expect(f.instance.store.getSnapshot().settings).toMatchObject({ enabled: true, palette: 'host', mascot })
        expect(document.documentElement.getAttribute('data-ag-cs-style')).toBe('1')
        expect(document.documentElement.getAttribute('data-ag-cs-palette')).toBe('host')
      }
    } finally {
      cleanup()
      await f.dispose()
    }
  })

  it('starts local defaults when the Host explicitly reports the namespace unavailable', async () => {
    const f = await boot(true)
    try {
      expect(f.loadModule).not.toHaveBeenCalled()
      await act(async () => { f.release(false) })
      await vi.waitFor(() => { expect(f.instance.store.getSnapshot().settings.enabled).toBe(true) })
      expect(f.ctx.slots.entries('conversation.input.context')).toHaveLength(1)
      expect(f.loadModule.mock.calls.map(([id]) => id.split('/').at(-1)).sort()).toEqual([
        'context-menu', 'inline-diff', 'omni', 'omni-pane',
      ])
    } finally {
      cleanup()
      await f.dispose()
    }
  })
})
