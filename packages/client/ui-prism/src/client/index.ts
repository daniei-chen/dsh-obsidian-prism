/**
 * Browser half of `@deepseek-ai/dsh-client-ui-prism`: binds `ui-prism` settings
 * scope, pushes `--dsw-*`/`--shiki-*` overrides via `ctx.theme.overrideTokens`,
 * stamps `html[data-ag-cs-*]` attributes, mounts Prism stylesheets, coordinates
 * runtime engines (fonts, ink stream, smooth caret, prism rim, workbench
 * enhancer, host localization, Deepy pixel whale mascot, Home Studio usage
 * collector, Home Matrix Ripple, and 32% Conversation Horizon Aura), and registers
 * `sidebar.brand.mark`, `conversation.hero.brand.mark`, `settings.section`,
 * `settings.general.item`, `conversation.hero.widget`, and `shell.overlay` slots.
 *
 * Export discipline (`packages/client/AGENTS.md`): exports ONLY `apply`, `inject`,
 * and types. Zero cross-plugin value imports (100% purity compliant).
 */

import type { BoundActions, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type { ConnectionHandle } from '@deepseek-ai/dsh-api-remotes/client'
import type { ClientContext, ISessions, IWorkspaces } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-connection/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-modules/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-theme/client'
import { PRISM_SETTINGS_NAMESPACE, type PrismSettings } from '../shared/schema.ts'
import { translatePrism } from '../shared/i18n.ts'
import { createPrismStore, PrismSettingsController } from './store.ts'
import { createPrismSettingsMutationLane } from './runtime/settings-mutation-lane.ts'
import {
  createPrismSettingsWindowSync, type PrismServiceArea, type PrismSettingsWindowSync,
} from './runtime/settings-window-sync.ts'
import { installPrismStyles } from './styles.ts'
import {
  buildPrismTokenOverrides,
  clearPrismRootAttributes,
  resolveEffectiveMotionLevel,
  syncPrismRootAttributes,
} from './theme-tokens.ts'
import { clearCustomFontsStyle, queryLocalFontsSafe, syncCustomFontsStyle } from './runtime/font-customizer.ts'
import { clearSpringCssVars, syncSpringCssVars } from './runtime/motion-engine.ts'
import { callPrismApi, getPrismApiToken, getPrismBootFlags } from './runtime/prism-api.ts'
import { UsageCollector, type UsageCollectorSnapshot } from './runtime/usage-collector.ts'
import { PrismEngines, type PrismBetaEngineState } from './runtime/engines.ts'
import { PrismBrandMark, type PrismBrandMarkComponentProps } from './ui/PrismBrandMark.tsx'
import { PrismGeneralRow, type PrismGeneralRowComponentProps, type PrismGeneralRowInjected } from './ui/PrismGeneralRow.tsx'
import { PrismPluginTab } from './ui/PrismPluginTab.tsx'
import type { PrismOverlayComponentProps } from './ui/PrismOverlay.tsx'
import { DeferredPrismOverlay } from './deferred-overlay.tsx'
import { OmniPaneHandoff } from './runtime/omni-pane-handoff.ts'
import { PrismHomeWidget, type PrismHomeInjected } from './ui/PrismHomeWidget.tsx'
import {
  PrismTelemetryBar,
  type PrismTelemetryBarProps,
  type PrismTelemetryInjected,
} from './ui/PrismTelemetryBar.tsx'
import {
  PrismSettingsSection,
  type PrismSettingsInjected,
  type PrismSettingsSectionComponentProps,
} from './ui/PrismSettingsSection.tsx'

export type {
  PrismBrandMarkComponentProps,
  PrismGeneralRowComponentProps,
  PrismGeneralRowInjected,
  PrismOverlayComponentProps,
  PrismSettingsInjected,
  PrismSettingsSectionComponentProps,
  PrismTelemetryBarProps,
  PrismTelemetryInjected,
}
export type { PrismStoreState } from './store.ts'

/** Cordis services required by the browser half of `ui-prism`. */
export const inject = [
  'slots',
  'theme',
  'locale',
  'connection',
  'remote',
  'settingsScope',
  'sessions',
  'workspaces',
  'modules',
]

const OVERRIDE_SOURCE = 'prism'
const BRAND_SLOT_PRIORITY = -10

/**
 * Activate Prism optical theme, runtime engines, and settings slots in the browser.
 * @param ctx - Client Cordis context.
 */
export function apply(ctx: ClientContext): void {
  const { theme, locale, settingsScope, slots } = ctx
  const modules = ctx.modules
  const loadModule = (id: string): Promise<unknown> => modules.import(id, '', {})
  const onModuleError = (error: unknown): void => {
    ctx.logger.error('ui-prism: deferred module activation failed')
    ctx.logger.error(error)
  }
  installPrismStyles(ctx)

  const scope = settingsScope.bind<PrismSettings>({ namespace: PRISM_SETTINGS_NAMESPACE })
  const describeFace = typeof settingsScope.describe === 'function' ? settingsScope.describe() : undefined
  const controller = new PrismSettingsController(
    scope,
    () => ctx.get('connection') as ConnectionHandle | undefined,
    undefined,
    describeFace !== undefined ? (view, origin) => { describeFace.acceptView(view, origin) } : undefined,
    () => settingsScope.refresh(),
  )

  const store = createPrismStore()
  let windowSync: PrismSettingsWindowSync | undefined
  const settingsMutations = createPrismSettingsMutationLane((areas) => { windowSync?.publish(areas) })
  const telemetryStore = createPrismStore()
  let bound: BoundActions<typeof store> | undefined
  let telemetryBound: BoundActions<typeof telemetryStore> | undefined
  let disposed = false
  const syncState = { active: false, pending: false }
  let syncingTheme = false
  let lastOverridesKey = ''

  /* v8 ignore start -- SSR fallback guards when running outside browser DOM */
  const doc = typeof document === 'undefined' ? undefined : document
  const win = typeof window === 'undefined' ? undefined : window
  const reducedMotionQuery = typeof matchMedia === 'undefined'
    ? undefined
    : matchMedia('(prefers-reduced-motion: reduce)')
  /* v8 ignore stop */

  const omniPane = new OmniPaneHandoff(win)
  const onOpenOmniPane = (detail: Parameters<OmniPaneHandoff['open']>[0]): void => { omniPane.open(detail) }
  const onOmniReady = (ready: boolean): void => { omniPane.setReady(ready) }

  const isContextActive = (): boolean => {
    if (disposed) return false
    const fiber = (ctx as { fiber?: { uid?: number | null; store?: unknown } }).fiber
    if (fiber !== undefined && (fiber.uid === null || fiber.store === undefined)) return false
    return ctx.get('theme') !== undefined && ctx.get('locale') !== undefined
  }

  const getSessions = (): ISessions | undefined => ctx.get('sessions')
  const getWorkspaces = (): IWorkspaces | undefined => ctx.get('workspaces')
  const getConnection = (): ConnectionHandle | undefined => ctx.get('connection') as ConnectionHandle | undefined

  const usageCollector = new UsageCollector({
    getConnection,
    getSessions,
    getWorkspaces,
  })
  ctx.on('connection/reset', () => { usageCollector.resetHistory() })
  const usageSource: HostObservable<UsageCollectorSnapshot> = {
    getSnapshot: () => usageCollector.getSnapshot(),
    subscribe: listener => usageCollector.subscribe(listener),
  }
  let engines: PrismEngines | undefined
  const betaState: PrismBetaEngineState = {}
  const hasActiveSession = (): boolean => Boolean(getSessions()?.list.getSnapshot().current)
  const getWorkspaceRoot = (): string | undefined => usageCollector.getSnapshot().activeCwd || undefined
  const isStreamingActive = (): boolean => Boolean(
    doc?.querySelector('[data-state="running"], [data-composer-stop], [data-testid="stop-button"]'),
  )
  let thoughtToolSummariesFlag = false
  let thoughtTitlesFlag = false
  let thoughtFlagsHydrated = false
  let thoughtFlagsOverrideByEvent = false
  let thoughtFlagsRequest: AbortController | undefined

  const hydrateThoughtFlagsIfNeeded = (): void => {
    const s = controller.getSettings()
    if (!s.enabled || s.thoughtTranslate === 'off') {
      thoughtFlagsRequest?.abort()
      thoughtFlagsRequest = undefined
      thoughtFlagsHydrated = false
      return
    }
    if (thoughtFlagsHydrated || doc === undefined) return
    if (getPrismApiToken(doc) === '') return
    thoughtFlagsHydrated = true
    const request = new AbortController()
    thoughtFlagsRequest = request
    void callPrismApi<{
      translateToolSummaries?: boolean
      translateTitles?: boolean
    }>('/prism-api/thought/rpc', {
      method: 'POST',
      body: { action: 'get-config' },
      signal: request.signal,
      doc,
    }).then((res) => {
      if (disposed || request.signal.aborted || thoughtFlagsOverrideByEvent) return
      let changed = false
      if (typeof res.translateToolSummaries === 'boolean' && res.translateToolSummaries !== thoughtToolSummariesFlag) {
        thoughtToolSummariesFlag = res.translateToolSummaries
        changed = true
      }
      if (typeof res.translateTitles === 'boolean' && res.translateTitles !== thoughtTitlesFlag) {
        thoughtTitlesFlag = res.translateTitles
        changed = true
      }
      if (changed) syncAll()
    }).catch(() => {
      if (thoughtFlagsRequest === request) thoughtFlagsHydrated = false
    }).finally(() => {
      if (thoughtFlagsRequest === request) thoughtFlagsRequest = undefined
    })
  }

  const applySyncPass = (): void => {
    // Schema defaults must not activate effects before durable opt-outs arrive.
    if (scope.getSnapshot().status === 'loading') return
    const settings = controller.getSettings()
    const themeSnapshot = theme.getTheme()
    const colorScheme = themeSnapshot.active.colorScheme
    const hostLocale = locale.getSnapshot().active
    const localeCode = controller.resolveLocale(hostLocale)
    const osReduced = reducedMotionQuery?.matches === true
    const effectiveMotion = resolveEffectiveMotionLevel(settings, osReduced)
    usageCollector.setEnabled(settings.enabled)
    omniPane.configure(settings.enabled && settings.omniModule === 'on')

    const overrides = buildPrismTokenOverrides(settings)
    const nextOverridesKey = JSON.stringify(overrides)
    if (nextOverridesKey !== lastOverridesKey) {
      lastOverridesKey = nextOverridesKey
      syncingTheme = true
      try {
        if (Object.keys(overrides).length > 0) {
          theme.overrideTokens(OVERRIDE_SOURCE, overrides)
        } else {
          theme.clearTokenOverrides(OVERRIDE_SOURCE)
        }
      } finally {
        syncingTheme = false
      }
    }

    /* v8 ignore next 4 -- SSR guard when document is absent */
    if (doc !== undefined) {
      syncPrismRootAttributes(doc.documentElement, settings, colorScheme, osReduced)
      syncCustomFontsStyle(doc, settings)
      if (settings.enabled && effectiveMotion !== 'off') syncSpringCssVars(doc.documentElement)
      else clearSpringCssVars(doc.documentElement)
    }

    const motionOn = settings.enabled && effectiveMotion !== 'off'
    const stdOrUltra = motionOn && (effectiveMotion === 'standard' || effectiveMotion === 'ultra')
    const ambientMul = Number(settings.ambientIntensity) / 100

    if (!settings.enabled) {
      thoughtFlagsRequest?.abort()
      thoughtFlagsRequest = undefined
      thoughtFlagsHydrated = false
      engines?.destroy()
      engines = undefined
    } else {
      const needsAttach = engines === undefined
      engines ??= new PrismEngines({
        loadModule, onModuleError, onOpenOmniPane,
        doc, win, settings, localeCode, getSessions, getWorkspaceRoot, hasActiveSession, isStreamingActive, betaState,
      })
      const {
        inkStream, motionChoreography, smoothCaret, rimCanvas, workbench, hostI18n, deepyMascot,
        homeRipple, convAura, modelGlyphs, effortSlider,
      } = engines
      motionChoreography.configure({
        enabled: settings.enabled,
        effectiveMotion,
        performanceMode: settings.performanceMode,
        composerRestyle: settings.composerRestyle,
      })
      inkStream.setEnabled(stdOrUltra)
      smoothCaret.setEnabled(settings.composerRestyle && settings.smoothCaret && effectiveMotion !== 'off')
      rimCanvas.configure({
        enabled: settings.composerRestyle && stdOrUltra && settings.performanceMode !== 'performance',
        palette: settings.palette,
        accent: settings.accentTone,
        colorScheme,
        ambientMul,
      })
      workbench.update(settings, localeCode)
      hostI18n.configure(settings.hostLocalization, hostLocale)
      deepyMascot.configure({
        enabled: settings.enabled,
        mascot: settings.mascot,
        habitat: settings.mascotHabitat,
        motionLevel: effectiveMotion,
        osReducedMotion: osReduced,
      })
      homeRipple.configure({
        enabled: settings.enabled,
        homeRipple: settings.homeRipple,
        homeGlow: settings.homeGlow,
        targetFps: settings.targetFps,
        motionLevel: settings.motionLevel,
        osReducedMotion: osReduced && !settings.ignoreReducedMotion,
        colorScheme,
        palette: settings.palette,
        accentTone: settings.accentTone,
        ambientMul,
        convRipple: settings.convRipple,
      })
      convAura.configure({
        enabled: settings.enabled,
        convRipple: settings.convRipple,
        targetFps: settings.targetFps,
        darkAuraStyle: settings.darkAuraStyle,
        darkAura: settings.darkAura,
        motionLevel: settings.motionLevel,
        osReducedMotion: osReduced && !settings.ignoreReducedMotion,
        colorScheme,
        palette: settings.palette,
        accentTone: settings.accentTone,
        ambientMul,
      })
      modelGlyphs.configure({
        enabled: settings.enabled,
        composerRestyle: settings.composerRestyle,
        accentTone: settings.accentTone,
        reduceMotion: effectiveMotion === 'off',
      })
      effortSlider.configure({
        enabled: settings.enabled,
        targetFps: settings.targetFps,
        effortSliderModule: settings.effortSliderModule,
        effortSliderMaterial: settings.effortSliderMaterial,
        effortMemory: settings.effortMemory,
        localeCode,
        isDark: colorScheme === 'dark',
        accentTone: settings.accentTone,
        palette: settings.palette,
        ambientIntensity: ambientMul,
        reduceMotion: effectiveMotion === 'off',
      })
      engines.configureOptional(settings, localeCode, {
        toolSummaries: thoughtToolSummariesFlag, titles: thoughtTitlesFlag,
      })
      hydrateThoughtFlagsIfNeeded()
      if (needsAttach) engines.attach()
    }

    bound?.syncSettings(settings, controller.getMode(), controller.getRevision())
    bound?.syncEnvironment(localeCode, colorScheme, osReduced)
    telemetryBound?.syncSettings(settings, controller.getMode(), controller.getRevision())
    telemetryBound?.syncEnvironment(localeCode, colorScheme, osReduced)
  }

  const hasPendingSync = (): boolean => syncState.pending

  const syncAll = (): void => {
    if (!isContextActive()) return
    if (syncState.active) {
      syncState.pending = true
      return
    }
    syncState.active = true
    try {
      let passes = 0
      do {
        syncState.pending = false
        applySyncPass()
        passes += 1
      } while (hasPendingSync() && passes < 2 && isContextActive())
    } finally {
      syncState.active = false
      syncState.pending = false
    }
  }

  ctx.effect(() => {
    const refreshes = new Map<PrismServiceArea, AbortController>()
    const retireRefresh = (area: PrismServiceArea): void => {
      refreshes.get(area)?.abort()
      refreshes.delete(area)
    }
    const onThoughtConfig = (ev: Event): void => {
      const detail = (ev as CustomEvent<{
        translateToolSummaries?: boolean
        translateTitles?: boolean
        clearCache?: boolean
      } | undefined>).detail
      if (!detail) return
      retireRefresh('thought')
      if (typeof detail.translateToolSummaries === 'boolean') {
        thoughtFlagsOverrideByEvent = true
        thoughtToolSummariesFlag = detail.translateToolSummaries
      }
      if (typeof detail.translateTitles === 'boolean') {
        thoughtFlagsOverrideByEvent = true
        thoughtTitlesFlag = detail.translateTitles
      }
      if (detail.clearCache) {
        engines?.clearThoughtCache()
      }
      syncAll()
    }
    const onSuggesterConfig = (ev: Event): void => {
      const detail = (ev as CustomEvent<{
        enabled?: boolean
        ttlMinutes?: number
        clearCache?: boolean
      } | undefined>).detail
      if (!detail) return
      retireRefresh('suggester')
      if (detail.clearCache) engines?.clearSuggesterCache()
      const update: { enabled?: boolean; ttlMinutes?: number } = {}
      if (typeof detail.enabled === 'boolean') update.enabled = detail.enabled
      if (typeof detail.ttlMinutes === 'number') update.ttlMinutes = detail.ttlMinutes
      Object.assign(betaState.suggester ??= {}, update)
      if (controller.getSettings().enabled) {
        engines?.configureSuggester(update)
      }
    }
    const onWallpaperConfig = (ev: Event): void => {
      const detail = (ev as CustomEvent<{
        enabled?: boolean
        mediaPath?: string
        mediaKind?: 'image' | 'video'
        opacity?: number
        blurPx?: number
        dimOpacity?: number
        fit?: 'cover' | 'contain'
        pauseOnBlur?: boolean
      } | undefined>).detail
      if (!detail) return
      retireRefresh('wallpaper')
      Object.assign(betaState.wallpaper ??= {}, detail)
      if (controller.getSettings().enabled) {
        engines?.configureWallpaper(detail)
      }
    }
    win?.addEventListener('dsh:prism:thought-config', onThoughtConfig)
    win?.addEventListener('dsh:prism:suggester-config', onSuggesterConfig)
    win?.addEventListener('dsh:prism:wallpaper-config', onWallpaperConfig)

    const invalidateServices = (areas: readonly PrismServiceArea[] | undefined): void => {
      bound?.invalidateServices()
      if (doc === undefined || win === undefined) return
      const boot = getPrismBootFlags(doc)
      const active: PrismServiceArea[] = []
      if (controller.getSettings().enabled) {
        if (controller.getSettings().thoughtTranslate !== 'off') active.push('thought')
        if (betaState.suggester?.enabled ?? boot.suggesterEnabled) active.push('suggester')
        if (betaState.wallpaper?.enabled ?? boot.wallpaperEnabled) active.push('wallpaper')
      }
      for (const area of areas ?? active) {
        retireRefresh(area)
        const request = new AbortController()
        refreshes.set(area, request)
        void callPrismApi<Record<string, unknown>>(`/prism-api/${area}/rpc`, {
          body: { action: 'get-config' }, signal: request.signal, doc,
        }).then((state) => {
          if (disposed || request.signal.aborted || refreshes.get(area) !== request || state.ok !== true) return
          const detail = area === 'wallpaper' ? {
            ...state, dimOpacity: state.dimOverlay, mediaKind: state.mediaType,
          } : state
          win.dispatchEvent(new CustomEvent(`dsh:prism:${area}-config`, { detail }))
        }).catch(() => {
          // A failed refresh retains the last confirmed engine configuration; later invalidation retries.
        }).finally(() => {
          if (refreshes.get(area) === request) refreshes.delete(area)
        })
      }
    }
    windowSync = createPrismSettingsWindowSync(win, invalidateServices)
    const offReconnect = ctx.on('connection/reset', () => { invalidateServices(undefined) })

    const offController = controller.subscribe(syncAll)
    const offScope = scope.subscribe(() => {
      if (!isContextActive()) return
      if (!controller.adoptFromScope()) syncAll()
    })
    const offTheme = ctx.on('theme/change', () => {
      if (!syncingTheme) syncAll()
    })
    const offLocale = locale.subscribe(() => {
      syncAll()
    })
    const onReducedChange = (): void => {
      syncAll()
    }
    reducedMotionQuery?.addEventListener('change', onReducedChange)

    return () => {
      disposed = true
      settingsMutations.dispose()
      windowSync?.dispose()
      windowSync = undefined
      offReconnect()
      for (const request of refreshes.values()) request.abort()
      refreshes.clear()
      omniPane.destroy()
      offController()
      offScope()
      offTheme()
      offLocale()
      reducedMotionQuery?.removeEventListener('change', onReducedChange)
      win?.removeEventListener('dsh:prism:thought-config', onThoughtConfig)
      win?.removeEventListener('dsh:prism:suggester-config', onSuggesterConfig)
      win?.removeEventListener('dsh:prism:wallpaper-config', onWallpaperConfig)
      engines?.destroy()
      engines = undefined
      thoughtFlagsRequest?.abort()
      thoughtFlagsRequest = undefined
      usageCollector.destroy()
      if (ctx.get('theme') !== undefined) {
        theme.clearTokenOverrides(OVERRIDE_SOURCE)
      }
      /* v8 ignore next 4 -- SSR guard when document is absent */
      if (doc !== undefined) {
        clearPrismRootAttributes(doc.documentElement)
        clearSpringCssVars(doc.documentElement)
        clearCustomFontsStyle(doc)
      }
    }
  }, 'ui-prism: runtime synchronization and cleanup')

  syncAll()

  const syncBound = (actions: BoundActions<typeof store>): void => {
    bound = actions
    if (scope.getSnapshot().status === 'loading') return
    actions.syncSettings(controller.getSettings(), controller.getMode(), controller.getRevision())
    actions.syncEnvironment(
      controller.resolveLocale(locale.getSnapshot().active),
      theme.getTheme().active.colorScheme,
      reducedMotionQuery?.matches === true,
    )
  }

  slots.inject('sidebar.brand.mark', () => slots.register({
    name: 'sidebar.brand.mark',
    priority: BRAND_SLOT_PRIORITY,
    store,
  }, PrismBrandMark))

  slots.inject('conversation.hero.brand.mark', () => slots.register({
    name: 'conversation.hero.brand.mark',
    priority: BRAND_SLOT_PRIORITY,
    store,
  }, PrismBrandMark))

  slots.inject('conversation.hero.widget', () => slots.register({
    name: 'conversation.hero.widget',
    id: 'prism-home',
    order: 0,
    store,
    inject: (actions): PrismHomeInjected => {
      syncBound(actions)
      return {
        hooks: { usage: usageSource },
        refreshQuotas: () => usageCollector.refreshQuotas(),
        closeDashboard: () => controller.setField('homeLayout', 'classic'),
      }
    },
  }, PrismHomeWidget))

  slots.inject('settings.section', () => slots.register({
    name: 'settings.section',
    id: 'prism',
    order: 20,
    label: () => translatePrism(controller.resolveLocale(locale.getSnapshot().active), 'navTitle'),
    store,
    inject: (actions): PrismSettingsInjected => {
      syncBound(actions)
      return {
        runSettingsOperation: settingsMutations.run,
        ...settingsMutations.revisions,
        setField: (key, val) => controller.setField(key, val),
        applyPreset: preset => controller.applyScenePreset(preset),
        exportConfig: thought => controller.exportConfigJson(thought),
        importConfig: jsonText => controller.importConfigJson(jsonText),
        resetDefaults: () => controller.resetToDefaults(),
        loadLocalFonts: () => queryLocalFontsSafe(win as { queryLocalFonts?: () => Promise<readonly { family?: string }[]> } | undefined),
      }
    },
  }, PrismSettingsSection))

  slots.inject('settings.plugins.tab', () => slots.register({
    name: 'settings.plugins.tab',
    id: 'prism-updates',
    order: 20,
    label: () => 'Obsidian Prism',
    store,
    inject: (actions) => { syncBound(actions); return {} },
  }, PrismPluginTab))

  slots.inject('settings.general.item', () => slots.register({
    name: 'settings.general.item',
    id: 'prism-quick',
    order: 15,
    store,
    inject: (actions): PrismGeneralRowInjected => {
      syncBound(actions)
      return {
        setEnabled: enabled => controller.setField('enabled', enabled),
        applyPreset: preset => controller.applyScenePreset(preset),
      }
    },
  }, PrismGeneralRow))

  slots.inject('shell.overlay', () => slots.register({
    name: 'shell.overlay',
    id: 'prism-overlay',
    order: 10,
    store,
    inject: (actions) => {
      syncBound(actions)
      return { loadModule, onModuleError, onOmniReady }
    },
  }, DeferredPrismOverlay))

  const syncTelemetryBound = (actions: BoundActions<typeof telemetryStore>): void => {
    telemetryBound = actions
    if (scope.getSnapshot().status === 'loading') return
    actions.syncSettings(controller.getSettings(), controller.getMode(), controller.getRevision())
    actions.syncEnvironment(
      controller.resolveLocale(locale.getSnapshot().active),
      theme.getTheme().active.colorScheme,
      reducedMotionQuery?.matches === true,
    )
  }

  slots.inject('conversation.input.context', () => {
    let removeMeter: (() => void) | undefined
    const reconcileMeter = (): void => {
      const settings = controller.getSettings()
      if (scope.getSnapshot().status === 'loading' || !settings.enabled || settings.telemetryModule === 'off') {
        removeMeter?.()
        removeMeter = undefined
        telemetryBound = undefined
        return
      }
      removeMeter ??= slots.register({
        name: 'conversation.input.context',
        store: telemetryStore,
        inject: (_sessionId, actions): PrismTelemetryInjected => {
          syncTelemetryBound(actions)
          return { hooks: { usage: usageSource } }
        },
      }, PrismTelemetryBar)
    }
    const unsubscribe = controller.subscribe(reconcileMeter)
    const unsubscribeScope = scope.subscribe(reconcileMeter)
    reconcileMeter()
    return () => {
      unsubscribe()
      unsubscribeScope()
      removeMeter?.()
      telemetryBound = undefined
    }
  })
}
