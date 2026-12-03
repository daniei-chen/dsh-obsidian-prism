// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { apply as settingsApply, inject as settingsInject } from '@deepseek-ai/dsh-client-ui-settings/client'
import { apply as themeApply, inject as themeInject, type ThemeRuntime } from '@deepseek-ai/dsh-client-ui-theme/client'
import { apply, inject } from '../src/client/index.ts'
import {
  applyDraftToComposer,
  buildPrismApiUrl,
  callPrismApi,
  getPrismBootFlags,
} from '../src/client/runtime/prism-api.ts'
import { DEFAULT_PRISM_SETTINGS, PRISM_SETTINGS_NAMESPACE, PrismSettingsSchema } from '../src/shared/schema.ts'
import type { PrismHomeInjected } from '../src/client/ui/PrismHomeWidget.tsx'
import type { PrismTelemetryInjected } from '../src/client/ui/PrismTelemetryBar.tsx'
import type { ClientModuleLoader } from '@deepseek-ai/dsh-client-modules/client'
import type { RunPrismSettingsOperation } from '../src/client/runtime/settings-mutation-lane.ts'

const factories: Record<string, () => Promise<unknown>> = {
  'context-menu': () => import('../src/client/deferred/context-menu.ts'),
  'inline-diff': () => import('../src/client/deferred/inline-diff.ts'),
  omni: () => import('../src/client/deferred/omni.ts'),
  thought: () => import('../src/client/deferred/thought.ts'),
  suggester: () => import('../src/client/deferred/suggester.ts'),
  wallpaper: () => import('../src/client/deferred/wallpaper.ts'),
}

async function importDeferred(id: string): Promise<unknown> {
  const load = factories[id.slice(id.lastIndexOf('/') + 1)]
  if (!load) throw new Error(`Unexpected deferred module ${id}`)
  return load()
}

describe('ui-prism client plugin lifecycle & Cordis integration', () => {
  it('syncs native UI slots, persists dashboard close, and releases observers when disabled or disposed', async () => {
    expect(inject).toEqual([
      'slots', 'theme', 'locale', 'connection', 'remote', 'settingsScope', 'sessions', 'workspaces', 'modules',
    ])

    const ctx = new Context()
    ctx.provide('modules', {
      version: 'client',
      manifest: { rev: 'fixture', modules: [], plugins: [] },
      loadCache: new Map(),
      import: importDeferred,
      prefetch: vi.fn(async () => {}),
      invalidate: vi.fn(),
    } satisfies ClientModuleLoader)
    let reducedMatches = false
    let reducedListener: (() => void) | undefined
    const origMatchMedia = globalThis.matchMedia
    globalThis.matchMedia = vi.fn(() => ({
      get matches() { return reducedMatches },
      addEventListener: (_ev: string, fn: () => void) => { reducedListener = fn },
      removeEventListener: vi.fn(),
    })) as never
    await ctx.plugin(SlotRegistry).await()
    const locale = new LocaleRuntime(ctx)
    locale.setLocale('en')
    ctx.provide('locale', locale)

    let prismConfig = { ...DEFAULT_PRISM_SETTINGS, palette: 'obsidian' as const }
    const describeRpc = vi.fn(async () => ({
      rpcId: 'desc-1' as never,
      result: {
        ok: true as const,
        value: {
          writable: true,
          hasDocument: true,
          namespaces: [
            { registrationId: 'fixture-registration' as never,
              ns: 'ui-theme',
              schema: {},
              value: { preference: 'dark' },
              applies: 'live' as const,
              secrets: [],
              revision: 0,
            },
            { registrationId: 'fixture-registration' as never,
              ns: PRISM_SETTINGS_NAMESPACE,
              schema: PrismSettingsSchema.toJSON(),
              value: prismConfig,
              applies: 'live' as const,
              secrets: [],
              revision: 1,
            },
          ],
        },
      },
    }))
    const mutateRpc = vi.fn(async (req: { ops: { path: string[]; value: unknown }[] }) => {
      for (const op of req.ops) {
        if (op.path.length === 0 && typeof op.value === 'object' && op.value !== null) {
          prismConfig = { ...prismConfig, ...(op.value as typeof prismConfig) }
        } else if (op.path[0]) {
          prismConfig = { ...prismConfig, [op.path[0]]: op.value }
        }
      }
      return {
        rpcId: 'mut-1' as never,
        result: {
          ok: true as const,
          value: { registrationId: 'fixture-registration' as never,
            ns: PRISM_SETTINGS_NAMESPACE,
            schema: PrismSettingsSchema.toJSON(),
            value: prismConfig,
            applies: 'live' as const,
            secrets: [],
            revision: 2,
          },
        },
      }
    })

    ctx.provide('connection', {
      api: {
        settings: { describe: describeRpc, mutate: mutateRpc },
        sessions: { list: vi.fn(async () => ({ rpcId: 's1', result: { ok: true, value: { items: [] } } })) },
      },
      isLoopback: true,
    } as never)
    ctx.provide('sessions', {
      list: { getSnapshot: () => ({ ids: [], byId: {}, current: undefined }), subscribe: () => () => {} },
      currentProvideInfo: {
        getSnapshot: () => ({ sessionId: undefined, hooks: { session: undefined }, props: {} }),
        subscribe: () => () => {},
      },
      scope: () => undefined,
      sessionOf: () => undefined,
    } as never)
    ctx.provide('workspaces', {
      list: { getSnapshot: () => ({ items: [], archivedSessionIds: [], state: 'idle', phase: 'pending', error: null, baselinesReady: false, recentWorkspaceId: undefined }), subscribe: () => () => {} },
    } as never)
    new TestRemote(ctx)
    await ctx.plugin({ inject: [...settingsInject], apply: settingsApply }).await()
    await ctx.plugin({ inject: [...themeInject], apply: themeApply }).await()

    const slots = ctx.get('slots') as SlotRegistry
    const theme = ctx.get('theme') as ThemeRuntime
    slots.register(
      {
        name: 'root',
        children: {
          'sidebar.brand.mark': { kind: 'single', scope: 'root' },
          'conversation.hero.brand.mark': { kind: 'single', scope: 'root' },
          'conversation.hero.widget': { kind: 'list', scope: 'root' },
          'settings.section': { kind: 'list', scope: 'root' },
          'settings.general.item': { kind: 'list', scope: 'root' },
          'sidebar.footer.action': { kind: 'list', scope: 'root' },
          'shell.overlay': { kind: 'list', scope: 'root' },
          'conversation.input.context': { kind: 'single', scope: 'session' },
        },
      } as never,
      () => null,
    )

    const activeObservers = new Set<MutationObserver>()
    // oxlint-disable-next-line typescript/unbound-method -- apply below supplies the original observer receiver.
    const nativeObserve = MutationObserver.prototype.observe
    // oxlint-disable-next-line typescript/unbound-method -- call below supplies the original observer receiver.
    const nativeDisconnect = MutationObserver.prototype.disconnect
    const observeSpy = vi.spyOn(MutationObserver.prototype, 'observe').mockImplementation(function (this: MutationObserver, ...args) {
      activeObservers.add(this)
      nativeObserve.apply(this, args)
    })
    const disconnectSpy = vi.spyOn(MutationObserver.prototype, 'disconnect').mockImplementation(function (this: MutationObserver) {
      activeObservers.delete(this)
      nativeDisconnect.call(this)
    })
    const fiber = ctx.plugin({ inject: [...inject], apply })
    await fiber.await()

    // Stylesheet mounted + root attributes stamped + theme token overrides applied
    expect(document.head.querySelector('style[data-plugin="@deepseek-ai/dsh-client-ui-prism"]')).not.toBeNull()
    expect(document.documentElement.getAttribute('data-ag-cs-style')).toBe('1')
    expect(document.documentElement.getAttribute('data-ag-cs-palette')).toBe('obsidian')
    expect(theme.getTheme().active.tokens['--dsw-alias-bg-base']).toBe('#F4F7FB')
    theme.setTheme('dark')
    expect(theme.getTheme().active.tokens['--dsw-alias-bg-base']).toBe('#0B0B0E')

    // Native slots and brand mark single slots at priority -10.
    const sidebarBrand = slots.entries('sidebar.brand.mark')
    const heroBrand = slots.entries('conversation.hero.brand.mark')
    expect(sidebarBrand.some(e => e.options.priority === -10)).toBe(true)
    expect(heroBrand.some(e => e.options.priority === -10)).toBe(true)
    const sectionEntry = slots.entries('settings.section').find(e => e.options.id === 'prism')
    const generalEntry = slots.entries('settings.general.item').find(e => e.options.id === 'prism-quick')
    const footerEntry = slots.entries('sidebar.footer.action').find(e => e.options.id === 'prism-switcher')
    const overlayEntry = slots.entries('shell.overlay').find(e => e.options.id === 'prism-overlay')
    expect(sectionEntry).toBeDefined()
    expect(generalEntry).toBeDefined()
    expect(footerEntry).toBeUndefined()
    expect(overlayEntry).toBeDefined()
    const homeEntry = slots.entries('conversation.hero.widget').find(e => e.options.id === 'prism-home')
    expect(homeEntry).toBeDefined()

    // Invoke slot inject faces cleanly
    const secStore = (sectionEntry!.store as { create: () => { actions: unknown } }).create()
    const secFace = (sectionEntry!.inject as (a: unknown) => {
      runSettingsOperation: RunPrismSettingsOperation
      setField: (k: 'palette' | 'performanceMode' | 'motionLevel' | 'homeLayout', v: string) => void
      applyPreset: (p: 'eco' | 'ultra') => void
      exportConfig: () => string
      importConfig: (s: string) => Promise<unknown>
      resetDefaults: () => Promise<void>
      loadLocalFonts: () => Promise<string[]>
    })(secStore.actions)
    secFace.setField('homeLayout', 'studio')
    await vi.waitFor(() => { expect(prismConfig.homeLayout).toBe('studio') })
    const injectHome = homeEntry!.inject as unknown as (actions: unknown) => PrismHomeInjected
    const homeFace = injectHome(secStore.actions)
    expect(Object.keys(homeFace).sort()).toEqual(['closeDashboard', 'hooks', 'refreshQuotas'])
    expect(Object.keys(homeFace.hooks.usage).sort()).toEqual(['getSnapshot', 'subscribe'])
    expect(injectHome(secStore.actions).hooks.usage).toBe(homeFace.hooks.usage)
    expect(homeFace.hooks.usage.getSnapshot()).toBe(homeFace.hooks.usage.getSnapshot())
    await homeFace.refreshQuotas()
    expect(homeFace.hooks.usage.getSnapshot().quotaSnapshot).toBeNull()
    await homeFace.closeDashboard()
    expect(document.documentElement.getAttribute('data-ag-cs-home')).toBe('classic')
    await vi.waitFor(() => { expect(prismConfig.homeLayout).toBe('classic') })
    expect((sectionEntry!.options.label as () => string)()).toBe('Prism Theme')
    secFace.setField('palette', 'host')
    expect(document.documentElement.getAttribute('data-ag-cs-palette')).toBe('host')
    expect(theme.getTheme().active.tokens['--dsw-alias-bg-base']).toBeUndefined()
    expect(JSON.parse(secFace.exportConfig())).toHaveProperty('schema', 'obsidian-prism-config-v1')
    secFace.applyPreset('eco')
    await secFace.importConfig(JSON.stringify({ accentTone: 'cobalt' }))
    await secFace.resetDefaults()
    expect(await secFace.loadLocalFonts()).toEqual([])

    // Exercise M3C controller callbacks wired in src/client/index.ts + prism-api edge branches
    const sidebar = document.createElement('aside')
    sidebar.setAttribute('data-sidebar-root', '')
    const sbHeader = document.createElement('div')
    sbHeader.setAttribute('data-sidebar-header', '')
    const sbToggleBtn = document.createElement('button')
    let toggleClicks = 0
    sbToggleBtn.addEventListener('click', () => { toggleClicks += 1 })
    sbHeader.appendChild(sbToggleBtn)
    sidebar.appendChild(sbHeader)
    const newChatBtn = document.createElement('button')
    newChatBtn.setAttribute('data-sidebar-new-session', '')
    newChatBtn.setAttribute('data-testid', 'new-session-button')
    let newChatClicks = 0
    newChatBtn.addEventListener('click', () => { newChatClicks += 1 })
    const msgNode = document.createElement('div')
    msgNode.setAttribute('data-message-id', 'm-live')
    msgNode.textContent = 'Live session message'
    const stopBtn = document.createElement('button')
    stopBtn.setAttribute('data-testid', 'stop-button')
    document.body.append(sidebar, newChatBtn, msgNode, stopBtn)
    await secFace.importConfig(JSON.stringify({
      contextMenu: true,
      inlineDiff: true,
      sidebarStudio: 'on',
    }))
    await vi.dynamicImportSettled()
    // Right-click fires ContextMenuBtwController and clicking an action hits hasActiveSession()
    msgNode.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="compact"]')?.click()

    // InlineDiff click exercises getWorkspaceRoot() callback
    const diffRow = document.createElement('div')
    diffRow.setAttribute('data-variant', 'edit')
    diffRow.setAttribute('data-file-path', 'src/a.ts')
    const diffBtn = document.createElement('button')
    diffBtn.setAttribute('data-testid', 'diff-line-count')
    diffBtn.textContent = '+1'
    diffRow.appendChild(diffBtn)
    document.body.appendChild(diffRow)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (typeof url !== 'string') throw new Error('Expected a Prism route string')
      switch (url) {
        case '/prism-api/inline-diff': return Response.json({ ok: false })
        case '/prism-api/post-no-body':
        case '/prism-api/post-with-body': return Response.json({})
        case '/prism-api/fail-json': return Response.json({ error: 'Denied' }, { status: 403 })
        case '/prism-api/fail-text': return new Response('not-json', { status: 500 })
        default: throw new Error(`Unexpected Prism request: ${url}`)
      }
    })
    diffBtn.click()
    expect(fetchSpy).toHaveBeenCalledWith('/prism-api/inline-diff', expect.objectContaining({ method: 'POST' }))
    await Promise.resolve()
    diffRow.remove()

    // GhostSuggester settle exercises getSessionId() + isStreamingActive()
    vi.useFakeTimers()
    stopBtn.remove()
    const comp = document.createElement('textarea')
    comp.setAttribute('data-testid', 'composer-input')
    document.body.appendChild(comp)
    window.dispatchEvent(new CustomEvent('dsh:prism:suggester-config', { detail: { enabled: true } }))
    await vi.advanceTimersByTimeAsync(770)
    window.dispatchEvent(new CustomEvent('dsh:prism:suggester-config', { detail: { enabled: false } }))
    comp.remove()
    vi.useRealTimers()

    expect(document.querySelector('.ag-prism-mode-dock, .ag-prism-chat-landing')).toBeNull()
    expect(document.documentElement.hasAttribute('data-ag-prism-chat-policy')).toBe(false)
    expect(newChatClicks).toBe(0)
    expect(toggleClicks).toBe(0)

    // Test buildPrismApiUrl without query '?' + callPrismApi explicit method + implicit POST
    const tokMeta0 = document.createElement('meta')
    tokMeta0.name = 'dsh-prism-api-token'
    tokMeta0.content = 't0'
    document.head.appendChild(tokMeta0)
    expect(buildPrismApiUrl('/prism-api/plain', true, document)).toBe('/prism-api/plain?token=t0')
    tokMeta0.remove()
    await expect(callPrismApi('/prism-api/post-no-body', { method: 'POST', doc: document })).resolves.toEqual({})
    await expect(callPrismApi('/prism-api/post-with-body', { body: { a: 1 }, doc: document })).resolves.toEqual({})

    // Verify applyDraftToComposer skips setter when dsh:prism:apply-draft handles value + focus:false branch
    const ta = document.createElement('textarea')
    ta.setAttribute('data-testid', 'composer-input')
    ta.addEventListener('dsh:prism:apply-draft', (ev: Event) => {
      ta.value = (ev as CustomEvent<{ text: string }>).detail.text
    })
    document.body.appendChild(ta)
    expect(applyDraftToComposer('synced', document, false)).toBe(true)
    ta.remove()

    // prism-api helpers: malformed boot flags, URL token query formatting, callPrismApi error handling, missing composer
    const badFlags = document.createElement('meta')
    badFlags.name = 'dsh-prism-boot-flags'
    badFlags.content = '{broken'
    document.head.appendChild(badFlags)
    expect(getPrismBootFlags(document)).toEqual({ suggesterEnabled: false, wallpaperEnabled: false })
    badFlags.remove()

    expect(buildPrismApiUrl('prism-api/test', true, document)).toBe('/prism-api/test')
    const tokMeta = document.createElement('meta')
    tokMeta.name = 'dsh-prism-api-token'
    tokMeta.content = 't123'
    document.head.appendChild(tokMeta)
    expect(buildPrismApiUrl('/prism-api/test?a=1', true, document)).toBe('/prism-api/test?a=1&token=t123')
    tokMeta.remove()

    const ac = new AbortController()
    await expect(callPrismApi('/prism-api/fail-json', { signal: ac.signal, doc: document })).rejects.toThrow('Denied')
    await expect(callPrismApi('/prism-api/fail-text', { doc: document })).rejects.toThrow('HTTP 500')
    expect(applyDraftToComposer('abc', document, false)).toBe(false)
    sidebar.remove()
    newChatBtn.remove()
    msgNode.remove()
    stopBtn.remove()

    // Exercise locale change, reduced-motion change, and settings/document-updated mirror adopt
    locale.setLocale('zh')
    expect((sectionEntry!.options.label as () => string)()).toBe('Prism 主题')
    reducedMatches = true
    reducedListener?.()
    expect(document.documentElement.getAttribute('data-ag-cs-motion')).toBe('off')
    reducedMatches = false
    reducedListener?.()

    secFace.setField('motionLevel', 'standard')
    secFace.setField('performanceMode', 'performance')
    expect(document.documentElement.getAttribute('data-ag-cs-motion')).toBe('standard')
    expect(document.documentElement.getAttribute('data-ag-cs-perf')).toBe('performance')

    const genStore = (generalEntry!.store as { create: () => { actions: unknown } }).create()
    const genFace = (generalEntry!.inject as (a: unknown) => { setEnabled: (b: boolean) => void; applyPreset: (p: 'focus') => void })(genStore.actions)
    genFace.setEnabled(false)
    expect(slots.entries('conversation.input.context')).toHaveLength(0)
    expect(document.documentElement.hasAttribute('data-ag-cs-style')).toBe(false)
    expect(document.documentElement.style.getPropertyValue('--ag-spring-snappy')).toBe('')
    expect(activeObservers.size).toBe(0)
    window.dispatchEvent(new CustomEvent('dsh:prism:suggester-config', { detail: { enabled: true } }))
    window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', { detail: { enabled: true } }))
    genFace.setEnabled(true)
    expect(slots.entries('conversation.input.context')).toHaveLength(1)
    genFace.applyPreset('focus')

    const ovStore = (overlayEntry!.store as { create: () => { actions: unknown } }).create()
    const ovFace = (overlayEntry!.inject as (a: unknown) => object)(ovStore.actions)
    expect(Object.keys(ovFace).sort()).toEqual(['loadModule', 'onModuleError', 'onOmniReady'])

    const telemetryEntry = slots.entries('conversation.input.context')[0]
    expect(telemetryEntry).toBeDefined()
    const telStore = (telemetryEntry!.store as { create: () => { actions: unknown } }).create()
    const injectTelemetry = telemetryEntry!.inject as unknown as (sid: string, a: unknown) => PrismTelemetryInjected
    const telFace = injectTelemetry('s1', telStore.actions)
    expect(Object.keys(telFace)).toEqual(['hooks'])
    expect(telFace.hooks.usage).toBe(homeFace.hooks.usage)
    expect(injectTelemetry('another-session', telStore.actions).hooks.usage).toBe(telFace.hooks.usage)

    const remountedFace = (sectionEntry!.inject as (a: unknown) => { runSettingsOperation: RunPrismSettingsOperation })(secStore.actions)
    expect(remountedFace.runSettingsOperation).toBe(secFace.runSettingsOperation)
    let operationSignal: AbortSignal | undefined
    let releaseOperation!: () => void
    const held = new Promise<void>((resolve) => { releaseOperation = resolve })
    const pendingOperation = secFace.runSettingsOperation(async (signal) => {
      operationSignal = signal
      await held
    })
    await Promise.resolve()
    expect(operationSignal?.aborted).toBe(false)
    const queuedOperation = vi.fn()
    const queued = remountedFace.runSettingsOperation(queuedOperation)

    // Disposing plugin clears token overrides, root attributes, style tag and settings work.
    await fiber.dispose()
    expect(operationSignal?.aborted).toBe(true)
    releaseOperation()
    await Promise.all([pendingOperation, queued])
    await remountedFace.runSettingsOperation(queuedOperation)
    expect(queuedOperation).not.toHaveBeenCalled()
    globalThis.matchMedia = origMatchMedia
    expect(theme.getTheme().active.tokens['--dsw-alias-bg-base']).toBeUndefined()
    expect(document.documentElement.hasAttribute('data-ag-cs-style')).toBe(false)
    expect(document.head.querySelector('style[data-plugin="@deepseek-ai/dsh-client-ui-prism"]')).toBeNull()
    expect(activeObservers.size).toBe(0)
    fetchSpy.mockRestore()
    observeSpy.mockRestore()
    disconnectSpy.mockRestore()
  })

  it('guards against re-entrant theme/locale callbacks and inactive Cordis contexts', async () => {
    const themeChangeHandlers: (() => void)[] = []
    const localeChangeHandlers: (() => void)[] = []
    const scopeChangeHandlers: (() => void)[] = []
    let disposed = false
    const fiberState: { uid: number | null; store: unknown } = { uid: 1, store: { theme: {} } }
    let activeLocale = 'en'

    const themeApi = {
      getTheme: vi.fn(() => ({ active: { id: 'dark', colorScheme: 'dark' as const, tokens: {} } })),
      overrideTokens: vi.fn(() => {
        for (const fn of themeChangeHandlers) fn()
        for (const fn of localeChangeHandlers) fn()
        return () => {}
      }),
      clearTokenOverrides: vi.fn(() => true),
    }
    const localeApi = {
      getSnapshot: vi.fn(() => ({ active: activeLocale })),
      subscribe: vi.fn((fn: () => void) => {
        localeChangeHandlers.push(fn)
        return () => {}
      }),
    }
    const scopeApi = {
      getSnapshot: vi.fn(() => ({
        mode: 'host', status: 'ready', revision: 1,
        value: { ...DEFAULT_PRISM_SETTINGS, palette: 'obsidian' as const },
      })),
      subscribe: vi.fn((fn: () => void) => {
        scopeChangeHandlers.push(fn)
        return () => {}
      }),
      set: vi.fn(),
    }

    const fakeCtx = {
      modules: { import: importDeferred },
      logger: { error: vi.fn() },
      fiber: fiberState,
      get theme() {
        if (fiberState.store === undefined) {
          throw new Error('cannot get required service "theme" in inactive context')
        }
        return themeApi
      },
      get locale() {
        if (fiberState.store === undefined) {
          throw new Error('cannot get required service "locale" in inactive context')
        }
        return localeApi
      },
      settingsScope: { bind: () => scopeApi },
      slots: { inject: vi.fn(), register: vi.fn(() => () => {}) },
      get: (name: string) => {
        if (fiberState.store === undefined) return undefined
        if (name === 'theme') return themeApi
        if (name === 'locale') return localeApi
        return undefined
      },
      on: (_ev: string, fn: () => void) => {
        themeChangeHandlers.push(fn)
        return () => {}
      },
      effect: (fn: () => () => void) => {
        const teardown = fn()
        return () => {
          disposed = true
          teardown()
        }
      },
      reflect: { provide: vi.fn() },
    }

    const disposeEffect = { fn: undefined as (() => void) | undefined }
    fakeCtx.effect = (fn: () => () => void) => {
      const teardown = fn()
      disposeEffect.fn = () => {
        disposed = true
        teardown()
      }
      return disposeEffect.fn
    }

    apply(fakeCtx as never)
    expect(themeApi.overrideTokens).toHaveBeenCalledTimes(1)

    // Exercise M3C live config event bridges while active (and empty partial objects)
    window.dispatchEvent(new CustomEvent('dsh:prism:thought-config', {
      detail: { translateToolSummaries: true, translateTitles: true, clearCache: true },
    }))
    window.dispatchEvent(new CustomEvent('dsh:prism:thought-config', { detail: {} }))
    window.dispatchEvent(new CustomEvent('dsh:prism:suggester-config', {
      detail: { enabled: true, ttlMinutes: 20, clearCache: true },
    }))
    window.dispatchEvent(new CustomEvent('dsh:prism:suggester-config', { detail: {} }))
    window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', {
      detail: { enabled: false },
    }))
    // Empty detail guards
    window.dispatchEvent(new CustomEvent('dsh:prism:thought-config'))
    window.dispatchEvent(new CustomEvent('dsh:prism:suggester-config'))
    window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config'))

    // Exercise disabled-prism guards inside event bridges (when settings.enabled === false)
    scopeApi.getSnapshot = (() => ({ mode: 'host', status: 'ready', revision: 1, value: { ...DEFAULT_PRISM_SETTINGS, enabled: false } })) as unknown as typeof scopeApi.getSnapshot
    for (const fn of scopeChangeHandlers) fn()
    window.dispatchEvent(new CustomEvent('dsh:prism:suggester-config', { detail: { enabled: true } }))
    window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-config', { detail: { enabled: true } }))

    // Subsequent identical theme/change events do not call overrideTokens again
    for (const fn of themeChangeHandlers) fn()
    expect(themeApi.overrideTokens).toHaveBeenCalledTimes(1)

    // Locale change while active triggers iterative sync without re-applying identical overrides
    activeLocale = 'zh'
    for (const fn of localeChangeHandlers) fn()
    expect(themeApi.overrideTokens).toHaveBeenCalledTimes(1)

    // Second apply() while settings.enabled === false covers boot-sync false branch cleanly
    apply(fakeCtx as never)

    // Inactive context (e.g. unloaded fiber) safely ignores late callbacks
    fiberState.uid = null
    fiberState.store = undefined
    expect(() => {
      for (const fn of themeChangeHandlers) fn()
      for (const fn of localeChangeHandlers) fn()
      for (const fn of scopeChangeHandlers) fn()
    }).not.toThrow()

    disposeEffect.fn?.()
    expect(disposed).toBe(true)
    // Post-dispose callback hits `if (disposed) return false` safely
    expect(() => {
      for (const fn of themeChangeHandlers) fn()
    }).not.toThrow()
  })

  it('M3C polish #7: hydrates translateToolSummaries and translateTitles on startup via get-config and wires native settings/export callbacks', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({
        ok: true,
        translateToolSummaries: true,
        translateTitles: true,
      }), { status: 200 }),
    )

    const slotsRegistered: Record<string, { inject: (...args: unknown[]) => unknown; store: { create: () => { actions: unknown } } }> = {}
    let activeEnabled = true
    let activeThoughtMode: 'off' | 'machine' = 'machine'
    let cleanupEffect: (() => void) | undefined
    const fakeCtx = {
      modules: { import: importDeferred },
      logger: { error: vi.fn() },
      fiber: { uid: 1, store: {} },
      theme: {
        getTheme: () => ({ active: { id: 'dark', colorScheme: 'dark' as const, tokens: {} } }),
        overrideTokens: vi.fn(),
        clearTokenOverrides: vi.fn(),
      },
      locale: { getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {} },
      settingsScope: {
        bind: () => ({
          getSnapshot: () => ({
            mode: 'host',
            status: 'ready',
            revision: 1,
            value: { ...DEFAULT_PRISM_SETTINGS, enabled: activeEnabled, thoughtTranslate: activeThoughtMode },
          }),
          subscribe: () => () => {},
          set: vi.fn(),
        }),
      },
      slots: {
        inject: (_name: string, fn: () => unknown) => { fn() },
        register: (opts: { id: string; inject: (...args: unknown[]) => unknown; store: { create: () => { actions: unknown } } }) => {
          slotsRegistered[opts.id] = opts
          return () => {}
        },
      },
      get: (name: string) => (name === 'theme' ? fakeCtx.theme : name === 'locale' ? fakeCtx.locale : undefined),
      on: () => () => {},
      effect: (fn: () => () => void) => { cleanupEffect = fn() },
      reflect: { provide: vi.fn() },
    }

    // 1. Without meta token -> hydrateThoughtFlagsIfNeeded returns early cleanly
    fetchSpy.mockClear()
    apply(fakeCtx as never)
    expect(fetchSpy).not.toHaveBeenCalledWith('/prism-api/thought/rpc', expect.anything())
    cleanupEffect?.()

    // 2. With meta token -> hydrates translateToolSummaries & translateTitles asynchronously
    const meta = document.createElement('meta')
    meta.name = 'dsh-prism-api-token'
    meta.content = 'tok-startup'
    document.head.appendChild(meta)

    apply(fakeCtx as never)
    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/prism-api/thought/rpc',
        expect.objectContaining({ method: 'POST' }),
      )
    })
    // Wait for .then() resolution -> triggers syncAll() with hydrated flags
    await new Promise(r => setTimeout(r, 15))
    cleanupEffect?.()

    // 3. With non-boolean/false response & rejected fetch -> safe error guards
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, translateToolSummaries: false, translateTitles: false }), { status: 200 }),
    )
    apply(fakeCtx as never)
    await new Promise(r => setTimeout(r, 15))
    cleanupEffect?.()

    fetchSpy.mockRejectedValueOnce(new Error('net down'))
    apply(fakeCtx as never)
    await new Promise(r => setTimeout(r, 15))
    cleanupEffect?.()

    // Disposed before fetch resolves -> hits `if (disposed || thoughtFlagsOverrideByEvent) return` cleanly
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, translateToolSummaries: false }), { status: 200 }),
    )
    apply(fakeCtx as never)
    cleanupEffect?.()
    await new Promise(r => setTimeout(r, 15))

    // Re-apply active context before exercising slot callbacks
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, translateToolSummaries: false }), { status: 200 }),
    )
    apply(fakeCtx as never)
    const secStore = slotsRegistered.prism!.store.create()
    const secFace = slotsRegistered.prism!.inject(secStore.actions) as {
      exportConfig: (thought?: unknown) => string
      setField: (key: string, value: unknown) => void
      applyPreset: (preset: 'eco') => void
    }
    expect(secFace.exportConfig({ profiles: [{ name: 'P1', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' }] })).toContain('P1')

    expect(slotsRegistered['prism-switcher']).toBeUndefined()
    secFace.setField('accentTone', 'iris')
    secFace.applyPreset('eco')
    expect(document.documentElement.getAttribute('data-ag-cs-motion')).toBe('off')

    activeEnabled = false
    activeThoughtMode = 'off'
    cleanupEffect?.()
    fetchSpy.mockRestore()
    meta.remove()
  })
})
