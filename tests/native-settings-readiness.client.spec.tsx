// @vitest-environment jsdom
import { useSyncExternalStore } from 'react'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativeSettingsReadiness } from '../src/theme/client/runtime/native-settings-readiness.ts'
import { createPrismStore } from '../src/theme/client/store.ts'
import { PrismGeneralRow } from '../src/theme/client/ui/PrismGeneralRow.tsx'
import { PrismSettingsSection } from '../src/theme/client/ui/PrismSettingsSection.tsx'
import { SettingsReadinessNotice } from '../src/theme/client/ui/SettingsReadinessNotice.tsx'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import { PRISM_LOCALE_CODES, translatePrism } from '../src/theme/shared/i18n.ts'
import { createPrismSettingsMutationLane } from '../src/theme/client/runtime/settings-mutation-lane.ts'

const lanes: ReturnType<typeof createPrismSettingsMutationLane>[] = []
const originalScrollIntoView = HTMLElement.prototype.scrollIntoView

function harnessFixture(options: { load?: boolean } = {}) {
  let formSnapshot: { status: 'loading' | 'ready' | 'unavailable'; value: unknown; writable: boolean } = { status: 'loading', value: undefined, writable: false }
  let mirrorSnapshot: {
    status: 'idle' | 'loading' | 'ready'
    view?: { writable?: boolean; namespaces?: readonly { ns: string; value?: unknown; revision?: number }[] }
    error: string | null
  } = {
    status: 'loading', error: null,
  }
  const formListeners = new Set<() => void>()
  const mirrorListeners = new Set<() => void>()
  const form = {
    getSnapshot: () => formSnapshot,
    subscribe: (listener: () => void) => { formListeners.add(listener); return () => formListeners.delete(listener) },
  }
  const mirror = {
    getSnapshot: () => mirrorSnapshot,
    subscribe: (listener: () => void) => { mirrorListeners.add(listener); return () => mirrorListeners.delete(listener) },
    ensure: vi.fn(async () => {}),
    ...(options.load === false ? {} : { load: vi.fn(async () => {}) }),
  }
  const emit = () => { for (const listener of [...formListeners, ...mirrorListeners]) listener() }
  const confirm = (value: { enabled: boolean; language: string }, revision = 1) => {
    formSnapshot = { status: 'ready', value, writable: true }
    mirrorSnapshot = { status: 'ready', view: { writable: true, namespaces: [{ ns: 'ui-prism', value, revision }] }, error: null }
    emit()
  }
  const setReady = (enabled: boolean) => confirm({ enabled, language: 'auto' })
  const controller = new NativeSettingsReadiness(form, mirror, 'ui-prism')
  return { controller, mirror, form, setReady, confirm, setMirror: (value: typeof mirrorSnapshot) => { mirrorSnapshot = value; emit() },
    getMirror: () => mirrorSnapshot, getForm: () => formSnapshot,
    setUnavailable: () => { formSnapshot = { status: 'unavailable', value: undefined, writable: false }; emit() },
    setFormSnapshot: (value: typeof formSnapshot) => { formSnapshot = value; emit() },
    setInvalid: () => { mirrorSnapshot = { status: 'ready', view: { writable: true, namespaces: [{ ns: 'ui-prism', value: [] }] }, error: null }; emit() } }
}

afterEach(() => {
  cleanup()
  for (const lane of lanes.splice(0)) lane.dispose()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  if (originalScrollIntoView) HTMLElement.prototype.scrollIntoView = originalScrollIntoView
  else delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView
})

describe('native Harness settings readiness', () => {
  it('publishes Host settings and locale as one snapshot and follows a later Host language change', () => {
    const instance = createPrismStore({ settingsStatus: 'loading', hostLocaleCode: 'zh-CN' }).create()
    const useStore = ((select: (state: ReturnType<typeof instance.store.getSnapshot>) => unknown) =>
      select(useSyncExternalStore(listener => instance.store.subscribe(listener), () => instance.store.getSnapshot()))) as never
    const view = render(<PrismGeneralRow useStore={useStore} setEnabled={vi.fn()} applyPreset={vi.fn()} />)
    expect(view.getByText('正在读取 Prism 设置')).toBeTruthy()
    expect(view.queryByRole('button', { name: '已关闭' })).toBeNull()

    act(() => instance.actions.syncHost({
      settings: { ...DEFAULT_PRISM_SETTINGS, enabled: true, language: 'auto' },
      status: 'ready', writable: true, revision: 4, hostLocaleCode: 'zh-CN', colorScheme: 'light',
      osReducedMotion: false, batterySaving: false,
    }))
    expect(view.getByText('Prism 光学主题套件')).toBeTruthy()
    expect(view.getByRole('button', { name: '已开启' })).toBeTruthy()
    expect(instance.store.getSnapshot()).toMatchObject({ localeCode: 'zh-CN', hostLocaleCode: 'zh-CN', settingsStatus: 'ready', settingsHasConfirmedValue: true })

    act(() => instance.actions.syncHost({
      settings: { ...DEFAULT_PRISM_SETTINGS, enabled: true, language: 'auto' },
      status: 'ready', writable: true, revision: 5, hostLocaleCode: 'en', colorScheme: 'dark',
      osReducedMotion: true, batterySaving: true,
    }))
    expect(view.getByText('Prism Optical Theme Suite')).toBeTruthy()
    expect(view.getByRole('button', { name: 'Enabled' })).toBeTruthy()
    expect(instance.store.getSnapshot()).toMatchObject({ localeCode: 'en', hostLocaleCode: 'en', colorScheme: 'dark', osReducedMotion: true, batterySaving: true })
  })

  it('does not expose the temporary disabled default while the Host snapshot is loading', async () => {
    const fixture = harnessFixture()
    expect(fixture.controller.getSnapshot()).toMatchObject({ status: 'loading', writable: false, hasLastConfirmedValue: false })
    fixture.setReady(true)
    expect(fixture.controller.getSnapshot()).toMatchObject({ status: 'ready', writable: true, hasLastConfirmedValue: true })
    fixture.controller.dispose()
  })

  it('keeps a confirmed user-disabled value and never turns it into an enable instruction', () => {
    const fixture = harnessFixture()
    fixture.setReady(false)
    expect(fixture.controller.getSnapshot()).toMatchObject({ status: 'ready', hasLastConfirmedValue: true })
    fixture.controller.dispose()
  })

  it('retries a failed first describe read and adopts the next Host-confirmed snapshot', async () => {
    vi.useFakeTimers()
    const fixture = harnessFixture({ load: false })
    fixture.mirror.ensure.mockImplementationOnce(async () => {
      fixture.setMirror({ status: 'idle', error: 'temporary transport failure' })
      throw new Error('temporary transport failure')
    }).mockImplementationOnce(async () => {
      fixture.setReady(true)
    })
    fixture.setMirror({ status: 'idle', error: 'temporary transport failure' })
    fixture.controller.retry()
    await vi.waitFor(() => expect(fixture.controller.getSnapshot().status).toBe('error'))
    await vi.advanceTimersByTimeAsync(500)
    await vi.waitFor(() => expect(fixture.controller.getSnapshot()).toMatchObject({ status: 'ready', hasLastConfirmedValue: true }))
    expect(fixture.mirror.ensure).toHaveBeenCalledTimes(2)
    fixture.controller.dispose()
  })

  it('shows loading while an automatic retry is in flight instead of keeping the previous error visible', async () => {
    const fixture = harnessFixture({ load: false })
    let releaseRetry!: () => void
    const retryGate = new Promise<void>(resolve => { releaseRetry = resolve })
    fixture.mirror.ensure.mockImplementationOnce(async () => {
      // SettingsDescribeMirror sets status loading but retains its prior error until the request settles.
      fixture.setMirror({ status: 'loading', error: 'temporary transport failure' })
      await retryGate
      fixture.setReady(true)
    })
    fixture.setMirror({ status: 'idle', error: 'temporary transport failure' })
    fixture.controller.retry()
    expect(fixture.controller.getSnapshot()).toMatchObject({ status: 'loading', writable: false, hasLastConfirmedValue: false })
    releaseRetry()
    await vi.waitFor(() => expect(fixture.controller.getSnapshot()).toMatchObject({ status: 'ready', hasLastConfirmedValue: true }))
    fixture.controller.dispose()
  })

  it('distinguishes an absent settings namespace from a confirmed disabled setting', async () => {
    const fixture = harnessFixture()
    fixture.setMirror({ status: 'ready', view: { namespaces: [] }, error: null })
    fixture.setUnavailable()
    expect(fixture.controller.getSnapshot()).toMatchObject({ status: 'unavailable', writable: false, hasLastConfirmedValue: false })
    fixture.controller.dispose()
  })

  it('surfaces a present but undecodable namespace without normalizing it to disabled', () => {
    const fixture = harnessFixture()
    fixture.setInvalid()
    expect(fixture.controller.getSnapshot()).toMatchObject({ status: 'invalid', writable: false, hasLastConfirmedValue: false })
    fixture.controller.dispose()
  })

  it('rejects a held namespace that omits its own value instead of reusing the form snapshot', () => {
    const fixture = harnessFixture()
    fixture.setReady(true)
    fixture.setMirror({
      status: 'ready',
      view: { writable: true, namespaces: [{ ns: 'ui-prism', revision: 2 }] },
      error: null,
    })
    expect(fixture.controller.getSnapshot()).toMatchObject({
      status: 'invalid', writable: false, hasLastConfirmedValue: true, retryable: true,
    })
    fixture.controller.dispose()
  })

  it.each([undefined, null, [], 'enabled']) ('does not treat a malformed ready value (%s) as a saved setting snapshot', value => {
    const fixture = harnessFixture()
    fixture.setFormSnapshot({ status: 'ready', value, writable: true })
    expect(fixture.controller.getSnapshot()).toMatchObject({ status: 'invalid', writable: false, hasLastConfirmedValue: false })
    fixture.controller.dispose()
  })

  it('rejects a malformed descriptor refresh even when ConfigForm keeps its previous ready value', async () => {
    const fixture = harnessFixture()
    fixture.setReady(true)
    const previousForm = fixture.getForm()
    fixture.setMirror({
      status: 'ready',
      view: { writable: true, namespaces: [{ ns: 'ui-prism', value: { enabled: 'not-a-boolean' }, revision: 2 }] },
      error: null,
    })
    expect(fixture.getForm()).toBe(previousForm)
    expect(fixture.controller.getSnapshot()).toMatchObject({
      status: 'invalid', writable: false, hasLastConfirmedValue: true, retryable: true,
    })
    fixture.mirror.load!.mockImplementationOnce(async () => {
      fixture.confirm({ enabled: false, language: 'auto' }, 3)
    })
    fixture.controller.retry()
    await vi.waitFor(() => expect(fixture.controller.getSnapshot()).toMatchObject({
      status: 'ready', writable: true, hasLastConfirmedValue: true,
    }))
    expect(fixture.mirror.load).toHaveBeenCalledTimes(1)
    fixture.controller.dispose()
  })

  it('pauses editing when a refresh fails over a held view and recovers through load()', async () => {
    const fixture = harnessFixture()
    fixture.setReady(true)
    const heldView = fixture.getMirror().view
    fixture.setMirror({ status: 'ready', view: heldView, error: 'temporary transport failure' })
    expect(fixture.controller.getSnapshot()).toMatchObject({
      status: 'error', writable: false, hasLastConfirmedValue: true, retryable: true,
    })
    fixture.mirror.load!.mockImplementationOnce(async () => { fixture.setReady(false) })
    fixture.controller.retry()
    await vi.waitFor(() => expect(fixture.controller.getSnapshot()).toMatchObject({
      status: 'ready', writable: true, hasLastConfirmedValue: true,
    }))
    expect(fixture.mirror.load).toHaveBeenCalledTimes(1)
    expect(fixture.mirror.ensure).not.toHaveBeenCalled()
    fixture.controller.dispose()
  })

  it('shows loading while a held-view retry is in flight and coalesces repeated clicks', async () => {
    const fixture = harnessFixture()
    fixture.setReady(true)
    fixture.setMirror({ status: 'ready', view: fixture.getMirror().view, error: 'temporary transport failure' })
    expect(fixture.controller.getSnapshot()).toMatchObject({
      status: 'error', writable: false, hasLastConfirmedValue: true, retryable: true,
    })
    let release!: () => void
    const pending = new Promise<void>(resolve => { release = resolve })
    fixture.mirror.load!.mockImplementationOnce(async () => {
      await pending
      fixture.confirm({ enabled: false, language: 'auto' }, 3)
    })
    fixture.controller.retry()
    expect(fixture.controller.getSnapshot()).toMatchObject({
      status: 'loading', writable: false, hasLastConfirmedValue: true, retryable: false,
    })
    fixture.controller.retry()
    expect(fixture.mirror.load).toHaveBeenCalledTimes(1)
    release()
    await vi.waitFor(() => expect(fixture.controller.getSnapshot()).toMatchObject({
      status: 'ready', writable: true, hasLastConfirmedValue: true, retryable: false,
    }))
    fixture.controller.dispose()
  })

  it('does not offer a no-op retry when the describe face cannot force a refresh', () => {
    const fixture = harnessFixture({ load: false })
    fixture.setReady(true)
    fixture.setMirror({ status: 'ready', view: fixture.getMirror().view, error: 'offline' })
    expect(fixture.controller.getSnapshot()).toMatchObject({
      status: 'error', writable: false, hasLastConfirmedValue: true, retryable: false,
    })
    fixture.controller.retry()
    expect(fixture.mirror.ensure).not.toHaveBeenCalled()
    fixture.controller.dispose()
  })

  it('cancels scheduled retries when the plugin owner is disposed', async () => {
    vi.useFakeTimers()
    const fixture = harnessFixture({ load: false })
    fixture.mirror.ensure.mockImplementation(async () => {
      fixture.setMirror({ status: 'idle', error: 'offline' })
      throw new Error('offline')
    })
    fixture.setMirror({ status: 'idle', error: 'offline' })
    fixture.controller.retry()
    await vi.waitFor(() => expect(fixture.controller.getSnapshot().status).toBe('error'))
    fixture.controller.dispose()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(fixture.mirror.ensure).toHaveBeenCalledTimes(1)
  })

  it('caps automatic retries and waits for an explicit retry after repeated transport failures', async () => {
    vi.useFakeTimers()
    const fixture = harnessFixture({ load: false })
    fixture.mirror.ensure.mockImplementation(async () => {
      fixture.setMirror({ status: 'idle', error: 'offline' })
      throw new Error('offline')
    })
    fixture.setMirror({ status: 'idle', error: 'offline' })
    fixture.controller.retry()
    await vi.runAllTimersAsync()
    expect(fixture.mirror.ensure).toHaveBeenCalledTimes(5)
    fixture.controller.dispose()
  })

  it('does not render the quick toggle as Disabled until a Chinese Host snapshot confirms false', () => {
    const instance = createPrismStore({ settingsStatus: 'loading', hostLocaleCode: 'zh-CN' }).create()
    const useStore = ((select: (state: ReturnType<typeof instance.store.getSnapshot>) => unknown) =>
      select(useSyncExternalStore(listener => instance.store.subscribe(listener), () => instance.store.getSnapshot()))) as never
    const enabled = vi.fn()
    const preset = vi.fn()
    const view = render(<PrismGeneralRow useStore={useStore} setEnabled={enabled} applyPreset={preset} />)
    expect(view.container.querySelector('[data-prism-toggle]')).toBeNull()
    expect(view.getByText('正在读取 Prism 设置')).toBeTruthy()
    expect(view.container.querySelector('[data-prism-setting-value="false"]')).toBeNull()
    act(() => {
      instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, language: 'auto', enabled: false }, 'host', 1)
      instance.actions.syncSettingsStatus('ready', true, true)
      instance.actions.syncEnvironment('zh-CN', 'light', false, false, 'zh-CN')
    })
    expect(view.getByRole('button', { name: '已关闭' }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(view.getByRole('button', { name: '已关闭' }))
    expect(enabled).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('keeps confirmed settings visible as a localized read-only notice without quick actions when writes are unavailable', () => {
    const instance = createPrismStore({ settingsStatus: 'ready', hostLocaleCode: 'zh-CN' }).create()
    const saved = { ...DEFAULT_PRISM_SETTINGS, enabled: true, language: 'zh-CN' as const }
    instance.actions.syncSettings(saved, 'host', 4)
    instance.actions.syncSettingsStatus('ready', false, true)
    instance.actions.syncEnvironment('zh-CN', 'light', false, false, 'zh-CN')
    const useStore = ((select: (state: ReturnType<typeof instance.store.getSnapshot>) => unknown) =>
      select(instance.store.getSnapshot())) as never
    const setEnabled = vi.fn()
    const applyPreset = vi.fn()
    const view = render(<PrismGeneralRow useStore={useStore} setEnabled={setEnabled} applyPreset={applyPreset} />)

    expect(view.getByText(translatePrism('zh-CN', 'settingsReadOnly'))).toBeTruthy()
    expect(view.container.querySelector('[data-prism-toggle], [data-prism-preset], [data-prism-open-studio]')).toBeNull()
    expect(instance.store.getSnapshot().settings).toEqual(saved)
    expect(setEnabled).not.toHaveBeenCalled()
    expect(applyPreset).not.toHaveBeenCalled()
  })

  it('offers the localized retry action for an invalid or failed initial read', () => {
    const instance = createPrismStore({ settingsStatus: 'loading', hostLocaleCode: 'zh-CN' }).create()
    instance.actions.syncSettingsStatus('invalid', false, false, true)
    instance.actions.syncEnvironment('zh-CN', 'light', false, false, 'zh-CN')
    const useStore = ((select: (state: ReturnType<typeof instance.store.getSnapshot>) => unknown) =>
      select(instance.store.getSnapshot())) as never
    const retrySettings = vi.fn()
    const view = render(<PrismGeneralRow useStore={useStore} setEnabled={vi.fn()} applyPreset={vi.fn()}
      retrySettings={retrySettings} />)
    expect(view.getByText(translatePrism('zh-CN', 'settingsInvalidTitle'))).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: translatePrism('zh-CN', 'settingsRetry') }))
    expect(retrySettings).toHaveBeenCalledTimes(1)
  })

  it('keeps navigation, search and export usable while locking only write regions', async () => {
    const lane = createPrismSettingsMutationLane()
    lanes.push(lane)
    const instance = createPrismStore({ settingsStatus: 'ready', hostLocaleCode: 'zh-CN' }).create()
    const saved = { ...DEFAULT_PRISM_SETTINGS, enabled: true, language: 'zh-CN' as const }
    instance.actions.syncSettings(saved, 'host', 7)
    instance.actions.syncSettingsStatus('ready', false, true)
    instance.actions.syncEnvironment('zh-CN', 'light', false, false, 'zh-CN')
    const useStore = (<T,>(select: (state: ReturnType<typeof instance.store.getSnapshot>) => T) =>
      select(instance.store.getSnapshot())) as never
    const setField = vi.fn()
    const applyPreset = vi.fn()
    const resetDefaults = vi.fn(async () => {})
    const props = {
      runSettingsOperation: lane.run,
      ...lane.revisions,
      useStore,
      useSessions: (() => undefined) as never,
      useWorkspaces: (() => undefined) as never,
      actions: instance.actions as never,
      close: vi.fn(),
      setField,
      applyPreset,
      exportConfig: vi.fn(() => '{}'),
      importConfig: vi.fn(async () => ({ ok: true as const, settings: {} })),
      resetDefaults,
      loadLocalFonts: vi.fn(async () => []),
      retrySettings: vi.fn(),
      nativeHost: true,
    }
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
    const view = render(<PrismSettingsSection {...props} />)

    expect(view.getByText(translatePrism('zh-CN', 'settingsReadOnly'))).toBeTruthy()
    const settingsRoot = view.container.querySelector<HTMLElement>('[data-prism-settings-section]')!
    const settingsControls = settingsRoot.querySelector<HTMLElement>('[data-prism-settings-controls]')!
    expect(settingsRoot.getAttribute('aria-disabled')).toBeNull()
    expect(settingsRoot.hasAttribute('data-prism-settings-locked')).toBe(true)
    expect(settingsRoot.getAttribute('aria-busy')).toBeNull()
    expect(settingsControls.hasAttribute('inert')).toBe(false)
    const enabled = settingsRoot.querySelector<HTMLElement>('[data-prism-setting="enabled"]')!
    expect(enabled.hasAttribute('inert')).toBe(true)
    expect(settingsRoot.querySelector<HTMLElement>('[data-prism-settings-write]')?.hasAttribute('inert')).toBe(true)
    expect(settingsRoot.querySelector<HTMLElement>('[data-prism-tab="config"]')?.hasAttribute('inert')).toBe(false)
    expect(settingsRoot.querySelector<HTMLElement>('input[type="search"]')?.hasAttribute('inert')).toBe(false)
    expect(instance.store.getSnapshot().settings).toEqual(saved)
    fireEvent.click(enabled)
    expect(setField).not.toHaveBeenCalled()
    expect(applyPreset).not.toHaveBeenCalled()
    expect(resetDefaults).not.toHaveBeenCalled()

    fireEvent.click(settingsRoot.querySelector<HTMLElement>('[data-prism-tab="config"]')!)
    await waitFor(() => expect(settingsRoot.querySelector('[data-prism-export]')).toBeTruthy())
    await waitFor(() => expect(settingsRoot.querySelector<HTMLElement>('[data-prism-import]')?.hasAttribute('inert')).toBe(true))
    expect(settingsRoot.querySelector<HTMLElement>('[data-prism-export]')?.hasAttribute('inert')).toBe(false)
    expect(settingsRoot.querySelector<HTMLElement>('[data-prism-download-json]')?.hasAttribute('inert')).toBe(false)
    expect(settingsRoot.querySelector<HTMLElement>('[data-prism-snapshot-preview]')?.hasAttribute('inert')).toBe(false)
    expect(settingsRoot.querySelector<HTMLElement>('[data-prism-snapshot-create]')?.hasAttribute('inert')).toBe(true)
    expect(settingsRoot.querySelector<HTMLElement>('[data-prism-reset]')?.hasAttribute('inert')).toBe(true)
    fireEvent.click(settingsRoot.querySelector<HTMLElement>('[data-prism-import]')!)
    fireEvent.click(settingsRoot.querySelector<HTMLElement>('[data-prism-reset]')!)
    expect(props.importConfig).not.toHaveBeenCalled()
    expect(resetDefaults).not.toHaveBeenCalled()
    fireEvent.click(settingsRoot.querySelector<HTMLElement>('[data-prism-export]')!)
    expect(props.exportConfig).toHaveBeenCalled()

    act(() => instance.actions.syncSettingsStatus('error', false, true, true))
    view.rerender(<PrismSettingsSection {...props} />)
    expect(view.getByText(translatePrism('zh-CN', 'settingsReadPaused'))).toBeTruthy()
    expect(enabled.hasAttribute('inert')).toBe(true)

    act(() => instance.actions.syncSettingsStatus('invalid', false, true, true))
    view.rerender(<PrismSettingsSection {...props} />)
    expect(view.getByText(translatePrism('zh-CN', 'settingsInvalidTitle'))).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: translatePrism('zh-CN', 'settingsRetry') }))
    expect(props.retrySettings).toHaveBeenCalledTimes(1)

    act(() => instance.actions.syncSettingsStatus('ready', false, true, false))
    view.rerender(<PrismSettingsSection {...props} />)
    expect(view.getByText(translatePrism('zh-CN', 'settingsReadOnly'))).toBeTruthy()

    act(() => instance.actions.syncSettingsStatus('ready', true, true, false))
    view.rerender(<PrismSettingsSection {...props} />)
    expect(settingsControls.hasAttribute('inert')).toBe(false)
    await waitFor(() => expect(enabled.hasAttribute('inert')).toBe(false))
    expect(settingsRoot.querySelector<HTMLElement>('[data-prism-import]')?.hasAttribute('inert')).toBe(false)
    expect(view.container.querySelector('[data-prism-settings-readonly]')).toBeNull()
    expect(instance.store.getSnapshot().settings).toEqual(saved)
  })

  it('returns from the wallpaper HUD when readiness later mounts the settings content', async () => {
    const lane = createPrismSettingsMutationLane()
    lanes.push(lane)
    const instance = createPrismStore({ settingsStatus: 'loading', hostLocaleCode: 'zh-CN' }).create()
    const useStore = (<T,>(select: (state: ReturnType<typeof instance.store.getSnapshot>) => T) =>
      select(instance.store.getSnapshot())) as never
    const wallpaperReturn = vi.fn()
    HTMLElement.prototype.scrollIntoView = vi.fn()
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => { callback(0); return 1 }))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
    const props = {
      runSettingsOperation: lane.run,
      ...lane.revisions,
      useStore,
      useSessions: (() => undefined) as never,
      useWorkspaces: (() => undefined) as never,
      actions: instance.actions as never,
      close: vi.fn(),
      setField: vi.fn(),
      applyPreset: vi.fn(),
      exportConfig: vi.fn(() => '{}'),
      importConfig: vi.fn(async () => ({ ok: true as const, settings: {} })),
      resetDefaults: vi.fn(async () => {}),
      loadLocalFonts: vi.fn(async () => []),
      openWallpaperHud: vi.fn(async () => {}),
      wallpaperReturn,
    }
    const view = render(<PrismSettingsSection {...props} />)
    expect(view.container.querySelector('[data-prism-wallpaper-hud-open]')).toBeNull()
    expect(wallpaperReturn).not.toHaveBeenCalled()

    act(() => instance.actions.syncHost({
      settings: { ...DEFAULT_PRISM_SETTINGS, language: 'zh-CN' },
      status: 'ready', writable: true, retryable: false, revision: 1, hostLocaleCode: 'zh-CN',
      colorScheme: 'light', osReducedMotion: false, batterySaving: false,
    }))
    view.rerender(<PrismSettingsSection {...props} />)
    expect(view.container.querySelector('[data-prism-wallpaper-hud-open]')).toBeTruthy()
    await waitFor(() => expect(wallpaperReturn).toHaveBeenCalledTimes(1))
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled()
  })

  it('provides the read-only settings notice in all nine locales', () => {
    const messages = PRISM_LOCALE_CODES.map(locale => translatePrism(locale, 'settingsReadOnly').trim())
    expect(messages.every(message => message.length > 0)).toBe(true)
    expect(new Set(messages).size).toBe(PRISM_LOCALE_CODES.length)
  })

  it('localizes recoverable read errors and only retries when explicitly offered', () => {
    const retry = vi.fn()
    const view = render(<SettingsReadinessNotice locale="zh-CN" status="error" hasConfirmedValue={false}
      retryable onRetry={retry} />)
    expect(view.getByText('无法读取 Prism 设置')).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: '重试读取' }))
    expect(retry).toHaveBeenCalledTimes(1)
    cleanup()
    const unavailable = render(<SettingsReadinessNotice locale="zh-CN" status="unavailable" hasConfirmedValue={false}
      retryable={false} onRetry={retry} />)
    expect(unavailable.getByText('Harness 未提供 Prism 设置')).toBeTruthy()
    expect(unavailable.queryByRole('button')).toBeNull()
    cleanup()
    const invalid = render(<SettingsReadinessNotice locale="zh-CN" status="invalid" hasConfirmedValue
      retryable onRetry={retry} />)
    expect(invalid.getByText('Prism 设置格式无法识别')).toBeTruthy()
    fireEvent.click(invalid.getByRole('button', { name: '重试读取' }))
    expect(retry).toHaveBeenCalledTimes(2)
  })
})
