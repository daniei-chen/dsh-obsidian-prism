// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClientModuleSystem, parseBootManifest, type ClientModuleLoaderTarget } from '../../modules/src/client/index.ts'
import { ConditionalController } from '../src/client/runtime/conditional-controller.ts'
import { DeferredPrismOverlay, type DeferredOverlayProps } from '../src/client/deferred-overlay.tsx'
import { createPrismStore } from '../src/client/store.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/shared/schema.ts'
import { OmniPaneHandoff } from '../src/client/runtime/omni-pane-handoff.ts'
import { OmniController } from '../src/client/runtime/omni-client.ts'
import * as omniPaneModule from '../src/client/deferred/omni-pane.ts'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

const OWNER = '@fixture/prism'
const CHILD = `${OWNER}/deferred/thought`
interface Config { enabled: boolean; label: string }

function nativeFactory() {
  const arrival = deferred<undefined>()
  const instances: Array<{ configure: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }> = []
  const create = vi.fn((_config: Config) => {
    const instance = { configure: vi.fn(), destroy: vi.fn() }
    instances.push(instance)
    return instance
  })
  const transport = vi.fn(async () => {
    await arrival.promise
    target.load({ id: CHILD, factory: () => ({ create }) })
  })
  const target: ClientModuleLoaderTarget = {
    mode: 'queue', pendingQueue: [], load: () => {}, create: () => { throw new Error('unused') },
  }
  const loader = new ClientModuleSystem({
    manifest: parseBootManifest({ rev: '1', entries: [
      { id: OWNER, url: '/owner.js', rev: '1' },
      { id: CHILD, url: '/thought.js', rev: '2', owner: OWNER },
    ] }),
    registrationTarget: target, bootstrapModule: { id: 'modules', exports: {} }, staticModules: {}, loadBundle: transport,
  })
  const errors = vi.fn()
  const control = new ConditionalController<Config, ReturnType<typeof create>>(
    { enabled: false, label: 'initial' },
    { load: async () => (await loader.import(CHILD) as { create: typeof create }).create },
    { onLoadError: errors },
  )
  return { control, arrival, create, instances, transport, errors }
}

describe('deferred controller activation through the native module table', () => {
  it.each(['disable', 'unmount'] as const)('rejects activation when %s precedes factory arrival', async (action) => {
    const f = nativeFactory()
    expect(f.transport).not.toHaveBeenCalled()
    f.control.configure({ enabled: true })
    f.control.configure({ label: 'pending edit' })
    expect(f.transport).toHaveBeenCalledOnce()
    if (action === 'disable') f.control.configure({ enabled: false })
    else f.control.destroy()
    f.arrival.resolve(undefined)
    await vi.waitFor(() => { expect(f.transport).toHaveResolved() })
    expect(f.create).not.toHaveBeenCalled()
    expect(f.control.current).toBeUndefined()
    expect(f.errors).not.toHaveBeenCalled()
    f.control.destroy()
  })

  it('shares a pending download across disable/re-enable, activates latest settings and disposes once', async () => {
    const f = nativeFactory()
    f.control.configure({ enabled: true, label: 'old' })
    f.control.configure({ enabled: false })
    f.control.configure({ enabled: true, label: 'new' })
    f.control.configure({ label: 'latest' })
    f.arrival.resolve(undefined)
    await vi.waitFor(() => { expect(f.create).toHaveBeenCalledOnce() })
    expect(f.create).toHaveBeenCalledWith({ enabled: true, label: 'latest' })
    expect(f.transport).toHaveBeenCalledOnce()
    f.control.configure({ enabled: false })
    f.control.destroy()
    f.control.destroy()
    expect(f.instances[0]!.destroy).toHaveBeenCalledOnce()
  })

  it('reports a failed module arrival and retries on a later explicit enable', async () => {
    const load = vi.fn()
      .mockRejectedValueOnce(new Error('HTTP module unavailable'))
      .mockResolvedValueOnce(vi.fn(() => ({ configure: vi.fn(), destroy: vi.fn() })))
    const errors = vi.fn()
    const initial = { enabled: false }
    const control = new ConditionalController(initial, { load }, { onLoadError: errors })
    control.configure({ enabled: true })
    await vi.waitFor(() => { expect(errors).toHaveBeenCalledOnce() })
    expect(control.current).toBeUndefined()
    control.configure({ enabled: true })
    await vi.waitFor(() => { expect(control.current).toBeDefined() })
    expect(load).toHaveBeenCalledTimes(2)
    control.destroy()
  })

  it('does not download for an ineligible media path or a disabled late hydration response', async () => {
    const load = vi.fn(async () => vi.fn(() => ({ configure: vi.fn(), destroy: vi.fn() })))
    const initial = { enabled: false, path: '' }
    const control = new ConditionalController(initial, { load }, { canActivate: config => config.path !== '' })
    control.configure({ enabled: true })
    expect(load).not.toHaveBeenCalled()
    control.configure({ enabled: false })
    control.destroy()
    const f = nativeFactory()
    const config = deferred<Partial<Config>>()
    const read = f.control.hydrate(() => config.promise)
    f.control.configure({ enabled: false })
    config.resolve({ enabled: true })
    await read
    expect(f.transport).not.toHaveBeenCalled()
    f.control.destroy()
  })
})

function overlayFixture() {
  const instance = createPrismStore().create()
  instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, omniModule: 'off', periodicModelPicker: 'off' }, 'memory', 1)
  const loadModule = vi.fn<DeferredOverlayProps['loadModule']>()
  const onModuleError = vi.fn()
  const props: DeferredOverlayProps = {
    useStore: <T,>(selector: (state: ReturnType<typeof instance.store.getSnapshot>) => T) =>
      selector(instance.store.getSnapshot()),
    useSessions: (() => undefined) as never, useWorkspaces: (() => undefined) as never,
    actions: instance.actions, loadModule, onModuleError, onOmniReady: vi.fn(),
  }
  return { instance, props, loadModule, onModuleError }
}

describe('deferred native overlay layers', () => {
  it('delivers the latest first-click target after the real deferred Omni pane starts listening', async () => {
    const f = overlayFixture()
    const pending = deferred<unknown>()
    f.loadModule.mockReturnValue(pending.promise)
    f.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, periodicModelPicker: 'off' }, 'memory', 2)
    const handoff = new OmniPaneHandoff(window)
    handoff.configure(true)
    f.props.onOmniReady = (ready) => { handoff.setReady(ready) }
    const controller = new OmniController({
      enabled: true, linkTarget: 'builtin', localeCode: 'en', getWorkspaceRoot: () => undefined,
      onOpenPane: (detail) => { handoff.open(detail) },
    })
    const { unmount } = render(<><a href="https://first.example/">first</a><a href="https://latest.example/">latest</a><DeferredPrismOverlay {...f.props} /></>)
    try {
      fireEvent.click(screen.getByText('first'))
      fireEvent.click(screen.getByText('latest'))
      expect(screen.queryByTestId('prism-omni-side-pane')).toBeNull()
      await act(async () => { pending.resolve(omniPaneModule) })
      expect(screen.getByTestId('prism-omni-side-pane').getAttribute('aria-label')).toBe('https://latest.example/')
    } finally {
      handoff.destroy()
      controller.destroy()
      unmount()
    }
  })

  it.each(['disable', 'dispose'] as const)('clears queued Omni targets on %s and ignores retired commands', async (action) => {
    const handoff = new OmniPaneHandoff(window)
    const opened = vi.fn()
    window.addEventListener('dsh:prism:omni-open', opened)
    try {
      handoff.configure(true)
      handoff.open({ target: 'https://retired.example/' })
      if (action === 'disable') handoff.configure(false)
      else handoff.destroy()
      handoff.open({ target: 'https://also-retired.example/' })
      handoff.configure(true)
      handoff.setReady(true)
      expect(opened).not.toHaveBeenCalled()
      handoff.open({ target: 'https://current.example/' })
      expect(opened).toHaveBeenCalledTimes(action === 'disable' ? 1 : 0)
    } finally {
      handoff.destroy()
      window.removeEventListener('dsh:prism:omni-open', opened)
    }
  })

  it('preserves the anchor while requesting only the enabled layer and passing current native settings', async () => {
    const f = overlayFixture()
    const pending = deferred<unknown>()
    f.loadModule.mockReturnValue(pending.promise)
    const { container, rerender } = render(<DeferredPrismOverlay {...f.props} />)
    expect(container.querySelector('[data-ag-prism-overlay]')).not.toBeNull()
    expect(f.loadModule).not.toHaveBeenCalled()
    f.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, omniModule: 'off', periodicModelPicker: 'on' }, 'memory', 2)
    rerender(<DeferredPrismOverlay {...f.props} />)
    expect(f.loadModule).toHaveBeenCalledExactlyOnceWith('@deepseek-ai/dsh-client-ui-prism/deferred/periodic-picker')
    f.instance.actions.syncEnvironment('zh-CN', 'dark')
    await act(async () => {
      pending.resolve({ component: ({ localeCode }: { localeCode: string }) => <div data-testid="loaded-picker">{localeCode}</div> })
    })
    expect(screen.getByTestId('loaded-picker').textContent).toBe('zh-CN')
    expect(f.onModuleError).not.toHaveBeenCalled()
  })

  it.each(['disable', 'unmount'] as const)('ignores late presentation factories after %s', async (action) => {
    const f = overlayFixture()
    const pending = deferred<unknown>()
    f.loadModule.mockReturnValue(pending.promise)
    f.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, periodicModelPicker: 'off' }, 'memory', 2)
    const { rerender, unmount } = render(<DeferredPrismOverlay {...f.props} />)
    expect(f.loadModule).toHaveBeenCalledExactlyOnceWith('@deepseek-ai/dsh-client-ui-prism/deferred/omni-pane')
    if (action === 'unmount') unmount()
    else {
      f.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'memory', 3)
      rerender(<DeferredPrismOverlay {...f.props} />)
    }
    const layer = vi.fn(() => <div data-testid="stale-layer" />)
    await act(async () => { pending.resolve({ component: layer }) })
    expect(layer).not.toHaveBeenCalled()
    expect(screen.queryByTestId('stale-layer')).toBeNull()
  })

  it('reports current layer load failures without inserting a partial overlay', async () => {
    const f = overlayFixture()
    const error = new Error('factory download failed')
    f.loadModule.mockRejectedValue(error)
    f.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, periodicModelPicker: 'off' }, 'memory', 2)
    await act(async () => { render(<DeferredPrismOverlay {...f.props} />) })
    expect(f.onModuleError).toHaveBeenCalledExactlyOnceWith(error)
    expect(document.querySelector('[data-ag-prism-overlay]')).not.toBeNull()
  })
})
