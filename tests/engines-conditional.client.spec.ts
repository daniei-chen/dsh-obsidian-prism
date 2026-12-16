// @vitest-environment jsdom
import { createElement } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PrismEngines, type PrismBetaEngineState, type PrismEngineOptions } from '../src/theme/client/runtime/engines.ts'
import { ContextMenuBtwController } from '../src/theme/client/runtime/context-menu-btw.ts'
import { InlineDiffController } from '../src/theme/client/runtime/inline-diff-client.ts'
import { OmniController } from '../src/theme/client/runtime/omni-client.ts'
import { ThoughtTranslatorController } from '../src/theme/client/runtime/thought-translator.ts'
import { GhostSuggesterController } from '../src/theme/client/runtime/prompt-suggester.ts'
import { WallpaperController } from '../src/theme/client/runtime/wallpaper-controller.ts'
import { wallpaperVisualPreview } from '../src/theme/client/runtime/wallpaper-visual-preview.ts'
import { DEFAULT_PRISM_SETTINGS, type PrismSettings } from '../src/theme/shared/schema.ts'
import * as contextMenuFactory from '../src/theme/client/deferred/context-menu.ts'
import * as diffFactory from '../src/theme/client/deferred/inline-diff.ts'
import * as omniFactory from '../src/theme/client/deferred/omni.ts'
import * as thoughtFactory from '../src/theme/client/deferred/thought.ts'
import * as suggesterFactory from '../src/theme/client/deferred/suggester.ts'
import * as wallpaperFactory from '../src/theme/client/deferred/wallpaper.ts'
import * as omniPaneFactory from '../src/theme/client/deferred/omni-pane.ts'
import { DeferredPrismOverlay, type DeferredOverlayProps } from '../src/theme/client/deferred-overlay.tsx'
import { OmniPaneHandoff } from '../src/theme/client/runtime/omni-pane-handoff.ts'
import { createPrismStore } from '../src/theme/client/store.ts'

// Baseline optical engines are unrelated resource owners; optional controllers below run their real implementations.
const { Base, faults } = vi.hoisted(() => {
  const faults = { failAt: 0, count: 0, live: new Set<object>(), throwOnDestroy: false }
  class Base {
    constructor() {
      if (++faults.count === faults.failAt) throw new Error('injected engine construction failure')
      faults.live.add(this)
    }
    configure() {}
    attach() {}
    getPhase() { return 'idle' }
    destroy() {
      faults.live.delete(this)
      if (faults.throwOnDestroy) throw new Error('injected engine disposal failure')
    }
  }
  return { Base, faults }
})
vi.mock('../src/theme/client/runtime/ink-stream.ts', () => ({ InkStreamController: Base }))
vi.mock('../src/theme/client/runtime/motion-choreography.ts', () => ({ MotionChoreographyController: Base }))
vi.mock('../src/theme/client/runtime/smooth-caret.ts', () => ({ SmoothCaretController: Base }))
vi.mock('../src/theme/client/runtime/prism-rim-canvas.ts', () => ({ PrismRimCanvasController: Base }))
vi.mock('../src/theme/client/runtime/workbench-enhancer.ts', () => ({ WorkbenchEnhancer: Base }))
vi.mock('../src/theme/client/runtime/prompt-collapse.ts', () => ({ PromptCollapseController: Base }))
vi.mock('../src/theme/client/runtime/host-i18n.ts', () => ({ HostI18nRuntime: Base }))
vi.mock('../src/theme/client/runtime/deepy-mascot.ts', () => ({ DeepyMascotController: Base }))
vi.mock('../src/theme/client/runtime/home-ripple-controller.ts', () => ({ HomeRippleController: Base }))
vi.mock('../src/theme/client/runtime/conv-aura-controller.ts', () => ({ ConvAuraController: Base }))
vi.mock('../src/theme/client/runtime/model-glyphs.ts', () => ({ ModelGlyphController: Base }))
vi.mock('../src/theme/client/runtime/effort-slider.ts', () => ({ EffortSliderController: Base }))

const offSettings: PrismSettings = { ...DEFAULT_PRISM_SETTINGS, contextMenu: false, inlineDiff: 'off', omniModule: 'off', thoughtTranslate: 'off', effortSliderModule: 'off' }
const active = new Set<PrismEngines>()
const modules: Record<string, unknown> = {
  'context-menu': contextMenuFactory, 'inline-diff': diffFactory, omni: omniFactory,
  thought: thoughtFactory, suggester: suggesterFactory, wallpaper: wallpaperFactory,
}
const moduleErrors: unknown[] = []
afterEach(() => {
  for (const engines of active) engines.destroy()
  active.clear()
  faults.failAt = 0; faults.count = 0; faults.live.clear(); faults.throwOnDestroy = false
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.querySelector('meta[name="dsh-prism-boot-flags"]')?.remove()
  expect(moduleErrors.splice(0)).toEqual([])
})

function makeEngines(betaState: PrismBetaEngineState = {}, options: Partial<PrismEngineOptions> = {}) {
  const engines = new PrismEngines({
    loadModule: async id => modules[id.slice(id.lastIndexOf('/') + 1)],
    onModuleError: (error) => { moduleErrors.push(error) },
    onOpenOmniPane: vi.fn(),
    doc: document, win: window, localeCode: 'en', settings: offSettings, betaState,
    getSessions: () => undefined, getWorkspaceRoot: () => undefined,
    hasActiveSession: () => false, isStreamingActive: () => false,
    ...options,
  })
  active.add(engines)
  engines.configureOptional(offSettings, 'en', {
    toolSummaries: betaState.thought?.toolSummaries ?? false, titles: betaState.thought?.titles ?? false,
  })
  return engines
}

function bootFlags(suggester: boolean, wallpaper: boolean): void {
  const meta = document.createElement('meta')
  meta.name = 'dsh-prism-boot-flags'
  meta.content = JSON.stringify({ suggesterEnabled: suggester, wallpaperEnabled: wallpaper })
  document.head.append(meta)
}

function pendingFetch() {
  const pending: Array<{ route: string; signal: AbortSignal | undefined; resolve: (body: Record<string, unknown>) => void }> = []
  const fetch = vi.fn((_url: string, options?: RequestInit) => new Promise<Response>((resolve) => {
    pending.push({ route: _url, signal: options?.signal ?? undefined, resolve: (body) => { resolve(new Response(JSON.stringify(body))) } })
  }))
  vi.stubGlobal('fetch', fetch)
  return { fetch, pending }
}

describe('Prism optional engine allocation', () => {
  it('rolls back previously acquired engines when a later constructor throws', () => {
    faults.count = 0; faults.failAt = 6
    expect(() => makeEngines()).toThrow('injected engine construction failure')
    expect(faults.live.size).toBe(0)
    faults.failAt = 0
    const recovered = makeEngines()
    expect(faults.live.size).toBeGreaterThan(0)
    recovered.destroy()
    expect(faults.live.size).toBe(0)
  })

  it('releases all peers even when one controller fails during disposal', () => {
    const errors: unknown[] = []
    const engines = makeEngines({}, { onModuleError: error => errors.push(error) })
    faults.throwOnDestroy = true
    engines.destroy()
    expect(errors.length).toBeGreaterThan(0)
    expect(faults.live.size).toBe(0)
    const count = errors.length
    engines.destroy()
    expect(errors).toHaveLength(count)
  })
  it('passes the live native session identity to suggestions when the retired session service is absent', async () => {
    const configure = vi.spyOn(GhostSuggesterController.prototype, 'configure')
    let session = 'native-a'
    const engines = makeEngines({}, { getActiveSessionId: () => session })
    engines.configureSuggester({ enabled: true })
    await vi.waitFor(() => { expect(configure).toHaveBeenCalled() })
    const callback = configure.mock.calls[0]?.[0].getSessionId
    expect(callback?.()).toBe('native-a')
    session = 'native-b'
    expect(callback?.()).toBe('native-b')
  })

  it('keeps confirmed translation flags across visual changes and native theme recreation', async () => {
    const configure = vi.spyOn(ThoughtTranslatorController.prototype, 'configure')
    const shared: PrismBetaEngineState = { thought: { toolSummaries: true, titles: true } }
    const engines = makeEngines(shared)
    const settings = { ...offSettings, thoughtTranslate: 'machine' as const }
    engines.configureOptional(settings, 'en', { toolSummaries: true, titles: true })
    await vi.waitFor(() => { expect(configure).toHaveBeenCalled() })
    engines.configureOptional({ ...settings, accentTone: 'iris' }, 'en')
    expect(configure.mock.lastCall?.[0]).toMatchObject({ translateToolSummaries: true, translateTitles: true })
    engines.destroy()
    const next = makeEngines(shared)
    next.configureOptional(settings, 'en')
    await vi.waitFor(() => { expect(new Set(configure.mock.contexts).size).toBe(2) })
    expect(configure.mock.lastCall?.[0]).toMatchObject({ translateToolSummaries: true, translateTitles: true })
  })

  it('reads persisted translation flags without opening settings and rejects an older read after a live change', async () => {
    const { pending } = pendingFetch()
    const configure = vi.spyOn(ThoughtTranslatorController.prototype, 'configure')
    const engines = makeEngines()
    const settings = { ...offSettings, thoughtTranslate: 'machine' as const }
    // makeEngines establishes explicit false flags for legacy-fixture tests.
    const shared: PrismBetaEngineState = {}
    const native = makeEngines(shared)
    delete shared.thought
    native.configureOptional(settings, 'en')
    expect(pending).toHaveLength(1)
    native.configureOptional(settings, 'en', { toolSummaries: true, titles: false })
    pending[0]?.resolve({ ok: true, translateToolSummaries: false, translateTitles: true })
    await vi.waitFor(() => { expect(configure).toHaveBeenCalled() })
    await Promise.resolve()
    expect(shared.thought).toEqual({ toolSummaries: true, titles: false })
    engines.destroy()
  })
  it('creates no optional controller, observer or request when all opt-ins are off', () => {
    const constructors = [ContextMenuBtwController, InlineDiffController, OmniController,
      ThoughtTranslatorController, GhostSuggesterController, WallpaperController]
    const configure = constructors.map(controller => vi.spyOn(controller.prototype, 'configure'))
    const observe = vi.spyOn(MutationObserver.prototype, 'observe')
    const { fetch } = pendingFetch()
    bootFlags(false, false)
    const engines = makeEngines()
    engines.attach()
    engines.attach()
    engines.clearSuggesterCache()
    engines.clearThoughtCache()
    for (const spy of configure) expect(spy).not.toHaveBeenCalled()
    expect(observe).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
    engines.destroy()
    engines.destroy()
  })

  it.each([
    { settings: { contextMenu: true }, controller: ContextMenuBtwController },
    { settings: { inlineDiff: 'on' }, controller: InlineDiffController },
    { settings: { omniModule: 'on' }, controller: OmniController },
    { settings: { thoughtTranslate: 'ai' }, controller: ThoughtTranslatorController },
  ] as const)('allocates and disposes $controller.name once per setting lifetime', async ({ settings, controller }) => {
    const configure = vi.spyOn(controller.prototype, 'configure')
    const destroy = vi.spyOn(controller.prototype, 'destroy')
    const engines = makeEngines()
    const enable = (): void => { engines.configureOptional({ ...offSettings, ...settings }, 'en', { toolSummaries: false, titles: false }) }
    enable()
    enable()
    await vi.waitFor(() => { expect(new Set(configure.mock.contexts).size).toBe(1) })
    expect(new Set(configure.mock.contexts).size).toBe(1)
    engines.configureOptional(offSettings, 'en', { toolSummaries: false, titles: false })
    expect(destroy).toHaveBeenCalledOnce()
    enable()
    expect(new Set(configure.mock.contexts).size).toBe(2)
    engines.destroy()
    engines.destroy()
    expect(destroy).toHaveBeenCalledTimes(2)
  })

  it.each(['suggester', 'wallpaper'] as const)('does not construct %s while boot is pending and rejects a response after disable', async (feature) => {
    bootFlags(feature === 'suggester', feature === 'wallpaper')
    const { fetch, pending } = pendingFetch()
    const configure = vi.spyOn(feature === 'suggester' ? GhostSuggesterController.prototype : WallpaperController.prototype, 'configure')
    const destroy = vi.spyOn(feature === 'suggester' ? GhostSuggesterController.prototype : WallpaperController.prototype, 'destroy')
    const observe = vi.spyOn(MutationObserver.prototype, 'observe')
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect')
    const engines = makeEngines()
    engines.attach()
    engines.attach()
    expect(fetch).toHaveBeenCalledOnce()
    expect(configure).not.toHaveBeenCalled()
    expect(observe).not.toHaveBeenCalled()
    if (feature === 'suggester') engines.configureSuggester({ enabled: false })
    else engines.configureWallpaper({ enabled: false })
    expect(pending[0]?.signal?.aborted).toBe(true)
    pending[0]?.resolve({ ok: true, enabled: true, mediaPath: 'late.png' })
    await vi.waitFor(() => { expect(fetch).toHaveResolved() })
    await Promise.resolve()
    expect(configure).not.toHaveBeenCalled()
    expect(observe).not.toHaveBeenCalled()
    const enable = (): void => {
      if (feature === 'suggester') engines.configureSuggester({ enabled: true })
      else engines.configureWallpaper({ enabled: true, mediaPath: 'current.png' })
    }
    enable()
    enable()
    await vi.waitFor(() => { expect(new Set(configure.mock.contexts).size).toBe(1) })
    expect(new Set(configure.mock.contexts).size).toBe(1)
    if (feature === 'suggester') engines.configureSuggester({ enabled: false })
    else engines.configureWallpaper({ enabled: false })
    expect(destroy).toHaveBeenCalledOnce()
    for (const observer of observe.mock.contexts) expect(disconnect.mock.contexts).toContain(observer)
    for (const request of pending.filter(request => request.route.includes('/media?'))) expect(request.signal?.aborted).toBe(true)
    engines.destroy()
    expect(destroy).toHaveBeenCalledOnce()
  })

  it.each(['suggester', 'wallpaper'] as const)('does not activate %s after owner unmount or revive it from stale boot flags', async (feature) => {
    bootFlags(feature === 'suggester', feature === 'wallpaper')
    const { fetch, pending } = pendingFetch()
    const configure = vi.spyOn(feature === 'suggester' ? GhostSuggesterController.prototype : WallpaperController.prototype, 'configure')
    const shared: PrismBetaEngineState = {}
    const engines = makeEngines(shared)
    engines.attach()
    engines.destroy()
    pending[0]?.resolve({ enabled: true, mediaPath: 'late.png' })
    await vi.waitFor(() => { expect(fetch).toHaveResolved() })
    await Promise.resolve()
    expect(configure).not.toHaveBeenCalled()
    if (feature === 'suggester') shared.suggester = { enabled: false }
    else shared.wallpaper = { enabled: false }
    const next = makeEngines(shared)
    next.attach()
    expect(fetch).toHaveBeenCalledOnce()
    expect(configure).not.toHaveBeenCalled()
  })

  it('merges newer partial settings into boot responses and restores one controller after theme re-enable', async () => {
    bootFlags(true, true)
    const { fetch, pending } = pendingFetch()
    const suggester = vi.spyOn(GhostSuggesterController.prototype, 'configure')
    const wallpaper = vi.spyOn(WallpaperController.prototype, 'configure')
    const destroySuggester = vi.spyOn(GhostSuggesterController.prototype, 'destroy')
    const destroyWallpaper = vi.spyOn(WallpaperController.prototype, 'destroy')
    const shared: PrismBetaEngineState = {}
    const engines = makeEngines(shared)
    engines.attach()
    engines.configureSuggester({ ttlMinutes: 25 })
    engines.configureWallpaper({ opacity: 0.6 })
    pending[0]?.resolve({ ok: true, enabled: true, ttlMinutes: 5 })
    pending[1]?.resolve({ ok: true, enabled: true, mediaPath: 'ready.png', mediaType: 'image', opacity: 0.2, dimOverlay: 0.3 })
    await vi.waitFor(() => {
      expect(suggester).toHaveBeenCalledOnce()
      expect(wallpaper).toHaveBeenCalledOnce()
    })
    expect(suggester.mock.calls[0]?.[0]).toMatchObject({ enabled: true, ttlMinutes: 25 })
    expect(wallpaper.mock.calls[0]?.[0]).toMatchObject({ enabled: true, opacity: 0.6, mediaKind: 'image', dimOpacity: 0.3 })
    engines.destroy()
    expect(destroySuggester).toHaveBeenCalledOnce()
    expect(destroyWallpaper).toHaveBeenCalledOnce()
    const next = makeEngines(shared)
    next.attach()
    next.attach()
    await vi.waitFor(() => {
      expect(new Set(suggester.mock.contexts).size).toBe(2)
      expect(new Set(wallpaper.mock.contexts).size).toBe(2)
    })
    expect(fetch.mock.calls.filter(([route]) => route.endsWith('/rpc'))).toHaveLength(2)
    expect(new Set(suggester.mock.contexts).size).toBe(2)
    expect(new Set(wallpaper.mock.contexts).size).toBe(2)
    next.destroy()
    expect(destroySuggester).toHaveBeenCalledTimes(2)
    expect(destroyWallpaper).toHaveBeenCalledTimes(2)
  })

  it.each([{ enabled: false }, { enabled: 'true' }, {}, { enabled: true, ok: false }])('rejects inactive or invalid boot state %j', async (state) => {
    bootFlags(true, true)
    const { fetch, pending } = pendingFetch()
    const suggester = vi.spyOn(GhostSuggesterController.prototype, 'configure')
    const wallpaper = vi.spyOn(WallpaperController.prototype, 'configure')
    makeEngines().attach()
    for (const response of pending) response.resolve({ ...state, mediaPath: 'ready.png' })
    await vi.waitFor(() => { expect(fetch).toHaveResolvedTimes(2) })
    await Promise.resolve()
    expect(suggester).not.toHaveBeenCalled()
    expect(wallpaper).not.toHaveBeenCalled()
  })

  it('waits for a media path before constructing an enabled wallpaper controller', async () => {
    const { fetch } = pendingFetch()
    const configure = vi.spyOn(WallpaperController.prototype, 'configure')
    const destroy = vi.spyOn(WallpaperController.prototype, 'destroy')
    const engines = makeEngines()
    engines.attach()
    engines.configureWallpaper({ enabled: true })
    expect(configure).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
    engines.configureWallpaper({ mediaPath: 'ready.png' })
    await vi.waitFor(() => { expect(configure).toHaveBeenCalledOnce() })
    expect(configure).toHaveBeenCalledOnce()
    engines.configureWallpaper({ enabled: false })
    engines.destroy()
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('replays an active studio preview when the deferred wallpaper controller becomes ready', async () => {
    const configure = vi.spyOn(WallpaperController.prototype, 'configure')
    const betaState: PrismBetaEngineState = {
      wallpaper: { enabled: true, source: 'builtin', builtinId: 'obsidian-caustics', opacity: 0.55 },
    }
    let engines: PrismEngines | undefined
    let ready!: () => void
    const announced = new Promise<void>(resolve => { ready = resolve })
    const studio = wallpaperVisualPreview(() => betaState.wallpaper, patch => engines?.previewWallpaperVisual(patch))
    engines = makeEngines(betaState, {
      onWallpaperControllerReady: () => {
        if (betaState.wallpaper) studio.reapply(betaState.wallpaper)
        ready()
      },
    })
    studio.preview('opacity', 0.32)
    engines.configureWallpaper(betaState.wallpaper!)
    expect(configure).not.toHaveBeenCalled()
    await announced
    await vi.waitFor(() => expect(configure).toHaveBeenLastCalledWith({ opacity: 0.32 }))
    expect(configure.mock.calls[0]?.[0]).toMatchObject({ enabled: true, opacity: 0.55 })
    engines.destroy()
  })

  it.each(['disable', 'unmount'] as const)('does not restore a translated overlay from a late response after %s', async (action) => {
    const { fetch, pending } = pendingFetch()
    const destroy = vi.spyOn(ThoughtTranslatorController.prototype, 'destroy')
    const block = document.createElement('div')
    block.dataset['variant'] = 'think'
    const body = document.createElement('div')
    body.setAttribute('data-reasoning-content', '')
    body.textContent = 'Original reasoning'
    block.append(body)
    document.body.append(block)
    try {
      const engines = makeEngines()
      engines.configureOptional({ ...offSettings, thoughtTranslate: 'ai' }, 'en', { toolSummaries: false, titles: false })
      await vi.waitFor(() => { expect(fetch).toHaveBeenCalledOnce() })
      expect(fetch).toHaveBeenCalledOnce()
      if (action === 'unmount') engines.destroy()
      else engines.configureOptional(offSettings, 'en', { toolSummaries: false, titles: false })
      pending[0]?.resolve({ ok: true, translatedText: 'Late translation' })
      await vi.waitFor(() => { expect(fetch).toHaveResolved() })
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(block.querySelector('[data-testid="prism-thought-translated"]')).toBeNull()
      expect(body.textContent).toBe('Original reasoning')
      engines.destroy()
      expect(destroy).toHaveBeenCalledOnce()
    } finally { block.remove() }
  })
})

describe.each(['diff', 'thought'] as const)('%s button opens through the deferred Omni pane', (feature) => {
  it.each(['enabled', 'off', 'disable-before-ready'] as const)('preserves first-click delivery and %s eligibility', async (eligibility) => {
    const diffConfigure = feature === 'diff' ? vi.spyOn(InlineDiffController.prototype, 'configure') : undefined
    let workspaceRoot = eligibility === 'enabled' ? '/workspace/original' : '/workspace/current'
    const target = feature === 'diff' ? 'src/open.ts' : 'file:///workspace/from-thought.ts'
    const source = document.createElement('div')
    source.innerHTML = feature === 'diff'
      ? '<div data-variant="edit" data-file-path="src/open.ts"><button data-testid="diff-line-count">+1 -0</button></div>'
      : '<div data-variant="think"><div data-reasoning-content>Original reasoning</div></div>'
    document.body.append(source)
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const route = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
      const body = route.includes('/inline-diff')
        ? { ok: true, filePath: target, mode: 'git-diff', lines: [] }
        : route.includes('/thought/rpc')
          ? { ok: true, translatedText: `Read ${target}` }
          : { ok: true, kind: 'text', text: 'preview', resolvedPath: target, size: 7 }
      return new Response(JSON.stringify(body))
    })
    const handoff = new OmniPaneHandoff(window)
    const onOpen = vi.fn((detail: Parameters<OmniPaneHandoff['open']>[0]) => { handoff.open(detail) })
    const engines = makeEngines({}, { onOpenOmniPane: onOpen, getWorkspaceRoot: () => workspaceRoot })
    const store = createPrismStore().create()
    let settings: PrismSettings = {
      ...offSettings, omniModule: eligibility === 'off' ? 'off' : 'on',
      contextMenu: false, inlineDiff: feature === 'diff' ? 'on' : 'off', thoughtTranslate: feature === 'thought' ? 'machine' : 'off',
      thoughtTrigger: 'preload',
    }
    const sync = (): void => {
      handoff.configure(settings.enabled && settings.omniModule === 'on')
      store.actions.syncSettings(settings, 'memory', store.store.getSnapshot().revision + 1)
      engines.configureOptional(settings, 'en', { toolSummaries: false, titles: false })
    }
    let resolvePane!: (module: typeof omniPaneFactory) => void
    const arrival = new Promise<typeof omniPaneFactory>((resolve) => { resolvePane = resolve })
    const loadModule = vi.fn(async (_id: string) => arrival)
    const props: DeferredOverlayProps = {
      useStore: selector => selector(store.store.getSnapshot()), actions: store.actions,
      useSessions: (() => undefined) as never, useWorkspaces: (() => undefined) as never,
      loadModule, onModuleError: error => moduleErrors.push(error),
      onOmniReady: (ready) => { handoff.setReady(ready) },
    }
    sync()
    const view = render(createElement(DeferredPrismOverlay, props))
    try {
      let card: HTMLElement | undefined
      if (feature === 'diff') {
        await vi.waitFor(() => { expect(diffConfigure).toHaveBeenCalledWith(expect.objectContaining({ enabled: true })) })
        fireEvent.click(source.querySelector('[data-testid="diff-line-count"]')!)
        card = await screen.findByTestId('prism-inline-diff-card')
        workspaceRoot = '/workspace/current'
      } else {
        await vi.waitFor(() => { expect(source.querySelector('[data-file-uri]')).not.toBeNull() })
      }
      const action = (): HTMLElement | null => feature === 'diff'
        ? within(card!).queryByRole('button', { name: 'Open in Sidebar' })
        : source.querySelector('button[data-file-uri]')
      const assertUnavailable = (): void => {
        expect(action()).toBeNull()
        if (feature === 'thought') {
          const token = source.querySelector<HTMLElement>('[data-file-uri]')!
          expect(token.tagName).toBe('SPAN')
          expect(token.tabIndex).toBe(-1)
          expect(token.classList.contains('ag-prism-file-pill')).toBe(false)
          fireEvent.click(token)
        }
      }
      const events = vi.fn()
      window.addEventListener('dsh:prism:omni-open', events)
      try {
        if (eligibility === 'off') {
          assertUnavailable()
          expect(onOpen).not.toHaveBeenCalled()
          expect(loadModule).not.toHaveBeenCalled()
          settings = { ...settings, omniModule: 'on' }
          sync()
          view.rerender(createElement(DeferredPrismOverlay, props))
        } else {
          const button = action()!
          fireEvent.click(button)
          expect(onOpen).toHaveBeenCalledExactlyOnceWith(feature === 'diff'
            ? { target, workspaceRoot: '/workspace/current' } : { target })
          expect(loadModule).toHaveBeenCalledExactlyOnceWith('@deepseek-ai/dsh-client-ui-prism/deferred/omni-pane')
          if (eligibility === 'disable-before-ready') {
            settings = { ...settings, omniModule: 'off' }
            sync()
            view.rerender(createElement(DeferredPrismOverlay, props))
            assertUnavailable()
            fireEvent.click(button)
            expect(onOpen).toHaveBeenCalledOnce()
          }
        }
        expect(events).not.toHaveBeenCalled()
        expect(screen.queryByTestId('prism-omni-side-pane')).toBeNull()
        await act(async () => { resolvePane(omniPaneFactory) })
        if (eligibility === 'disable-before-ready') {
          expect(screen.queryByTestId('prism-omni-side-pane')).toBeNull()
          expect(events).not.toHaveBeenCalled()
          settings = { ...settings, omniModule: 'on' }
          sync()
          await act(async () => { view.rerender(createElement(DeferredPrismOverlay, props)) })
        }
        if (eligibility !== 'enabled') {
          expect(screen.queryByTestId('prism-omni-side-pane')).toBeNull()
          expect(events).not.toHaveBeenCalled()
          fireEvent.click(action()!)
        }
        expect(screen.getByTestId('prism-omni-side-pane').getAttribute('aria-label')).toBe(target)
        await vi.waitFor(() => {
          const preview = feature === 'diff' ? '/workspace/current/src/open.ts' : target
          expect(fetch).toHaveBeenCalledWith(`/prism-api/omni/meta?path=${encodeURIComponent(preview)}`, expect.anything())
        })
        expect(events).toHaveBeenCalledOnce()
        expect(fetch.mock.calls.filter(([url]) => typeof url === 'string'
          && (url.includes('/inline-diff') || url.includes('/thought/rpc')))).toHaveLength(1)
        if (feature === 'diff') expect(screen.getByTestId('prism-inline-diff-card')).toBe(card)
      } finally {
        window.removeEventListener('dsh:prism:omni-open', events)
      }
    } finally {
      handoff.destroy()
      engines.destroy()
      view.unmount()
      source.remove()
    }
  })
})
