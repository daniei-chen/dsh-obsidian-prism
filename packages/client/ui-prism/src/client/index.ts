/**
 * Browser half of `@deepseek-ai/dsh-client-ui-prism`: binds `ui-prism` settings
 * scope, pushes `--dsw-*`/`--shiki-*` overrides via `ctx.theme.overrideTokens`,
 * stamps `html[data-ag-cs-*]` attributes, mounts Prism stylesheets, coordinates
 * runtime engines (fonts, ink stream, smooth caret, prism rim, workbench
 * enhancer, host localization, Deepy pixel whale mascot, Home Studio usage
 * collector, Home Matrix Ripple, and 32% Conversation Horizon Aura), and registers
 * `sidebar.brand.mark`, `conversation.hero.brand.mark`, `settings.section`,
 * `settings.general.item`, `sidebar.footer.action`, and `shell.overlay` slots.
 *
 * Export discipline (`packages/client/AGENTS.md`): exports ONLY `apply`, `inject`,
 * and types. Zero cross-plugin value imports (100% purity compliant).
 */

import type { BoundActions } from '@deepseek-ai/dsh-client-ui-slots'
import type { ConnectionHandle } from '@deepseek-ai/dsh-api-remotes/client'
import type { ClientContext, ISessions, IWorkspaces } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-connection/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-theme/client'
import { PRISM_SETTINGS_NAMESPACE, type PrismSettings } from '../shared/schema.ts'
import { translatePrism } from '../shared/i18n.ts'
import { createPrismStore, PrismSettingsController } from './store.ts'
import { installPrismStyles } from './styles.ts'
import {
  buildPrismTokenOverrides,
  clearPrismRootAttributes,
  resolveEffectiveMotionLevel,
  syncPrismRootAttributes,
} from './theme-tokens.ts'
import { clearCustomFontsStyle, queryLocalFontsSafe, syncCustomFontsStyle } from './runtime/font-customizer.ts'
import { InkStreamController } from './runtime/ink-stream.ts'
import { MotionChoreographyController } from './runtime/motion-choreography.ts'
import { syncSpringCssVars } from './runtime/motion-engine.ts'
import { callPrismApi, getPrismApiToken } from './runtime/prism-api.ts'
import { SmoothCaretController } from './runtime/smooth-caret.ts'
import { PrismRimCanvasController } from './runtime/prism-rim-canvas.ts'
import { WorkbenchEnhancer } from './runtime/workbench-enhancer.ts'
import { HostI18nRuntime } from './runtime/host-i18n.ts'
import { DeepyMascotController } from './runtime/deepy-mascot.ts'
import { UsageCollector } from './runtime/usage-collector.ts'
import { HomeRippleController } from './runtime/home-ripple-controller.ts'
import { ConvAuraController } from './runtime/conv-aura-controller.ts'
import { ModelGlyphController } from './runtime/model-glyphs.ts'
import { EffortSliderController } from './runtime/effort-slider.ts'
import { ContextMenuBtwController } from './runtime/context-menu-btw.ts'
import { InlineDiffController } from './runtime/inline-diff-client.ts'
import { OmniController } from './runtime/omni-client.ts'
import { ThoughtTranslatorController } from './runtime/thought-translator.ts'
import { GhostSuggesterController } from './runtime/prompt-suggester.ts'
import { WallpaperController } from './runtime/wallpaper-controller.ts'
import { SidebarStudioController } from './runtime/sidebar-studio.ts'
import { PrismBrandMark, type PrismBrandMarkComponentProps } from './ui/PrismBrandMark.tsx'
import { PrismGeneralRow, type PrismGeneralRowComponentProps, type PrismGeneralRowInjected } from './ui/PrismGeneralRow.tsx'
import { PrismFooterAction, type PrismFooterActionComponentProps, type PrismFooterActionInjected } from './ui/PrismFooterAction.tsx'
import { PrismOverlay, type PrismOverlayComponentProps, type PrismOverlayInjected } from './ui/PrismOverlay.tsx'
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
  PrismFooterActionComponentProps,
  PrismFooterActionInjected,
  PrismGeneralRowComponentProps,
  PrismGeneralRowInjected,
  PrismOverlayComponentProps,
  PrismOverlayInjected,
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
]

const OVERRIDE_SOURCE = 'prism'
const BRAND_SLOT_PRIORITY = -10

/**
 * Activate Prism optical theme, runtime engines, and settings slots in the browser.
 * @param ctx - Client Cordis context.
 */
export function apply(ctx: ClientContext): void {
  const { theme, locale, settingsScope, slots } = ctx
  installPrismStyles(ctx)

  const scope = settingsScope.bind<PrismSettings>({ namespace: PRISM_SETTINGS_NAMESPACE })
  const describeFace = typeof settingsScope.describe === 'function' ? settingsScope.describe() : undefined
  const controller = new PrismSettingsController(
    scope,
    () => ctx.get('connection') as ConnectionHandle | undefined,
    undefined,
    describeFace !== undefined ? (view) => { describeFace.acceptView(view) } : undefined,
  )

  const store = createPrismStore()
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

  const isContextActive = (): boolean => {
    if (disposed) return false
    const fiber = (ctx as { fiber?: { uid?: number | null; store?: unknown } }).fiber
    if (fiber !== undefined && (fiber.uid === null || fiber.store === undefined)) return false
    return ctx.get('theme') !== undefined && ctx.get('locale') !== undefined
  }

  const getSessions = (): ISessions | undefined => ctx.get('sessions')
  const getWorkspaces = (): IWorkspaces | undefined => ctx.get('workspaces')
  const getConnection = (): ConnectionHandle | undefined => ctx.get('connection') as ConnectionHandle | undefined

  const inkStream = new InkStreamController(doc)
  const motionChoreography = new MotionChoreographyController(doc)
  const smoothCaret = new SmoothCaretController(doc)
  const rimCanvas = new PrismRimCanvasController(doc)
  const workbench = new WorkbenchEnhancer(
    controller.getSettings(),
    controller.resolveLocale(locale.getSnapshot().active),
    doc,
    win,
  )
  const hostI18n = new HostI18nRuntime(doc)
  const deepyMascot = new DeepyMascotController(doc, getSessions)
  const usageCollector = new UsageCollector({
    getConnection,
    getSessions,
    getWorkspaces,
  })
  const homeRipple = new HomeRippleController(doc)
  const convAura = new ConvAuraController(doc, getSessions)
  const modelGlyphs = new ModelGlyphController(doc)
  const effortSlider = new EffortSliderController(doc)
  const hasActiveSession = (): boolean => Boolean(getSessions()?.list.getSnapshot().current)
  const getWorkspaceRoot = (): string | undefined => usageCollector.getSnapshot().activeCwd || undefined
  const isStreamingActive = (): boolean => Boolean(
    doc?.querySelector('[data-state="running"], [data-composer-stop], [data-testid="stop-button"]'),
  )
  let thoughtToolSummariesFlag = false
  let thoughtTitlesFlag = false
  let thoughtFlagsHydrated = false
  let thoughtFlagsOverrideByEvent = false

  const hydrateThoughtFlagsIfNeeded = (): void => {
    const s = controller.getSettings()
    if (!s.enabled || s.thoughtTranslate === 'off' || thoughtFlagsHydrated || doc === undefined) return
    if (getPrismApiToken(doc) === '') return
    thoughtFlagsHydrated = true
    void callPrismApi<{
      translateToolSummaries?: boolean
      translateTitles?: boolean
    }>('/prism-api/thought/rpc', {
      method: 'POST',
      body: { action: 'get-config' },
      doc,
    }).then((res) => {
      if (disposed || thoughtFlagsOverrideByEvent) return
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
    }).catch(() => undefined)
  }

  const contextMenuBtw = new ContextMenuBtwController({
    enabled: false,
    localeCode: controller.resolveLocale(locale.getSnapshot().active),
    hasActiveSession,
    doc,
    win,
  })
  const inlineDiff = new InlineDiffController({
    enabled: false,
    localeCode: controller.resolveLocale(locale.getSnapshot().active),
    getWorkspaceRoot,
    doc,
    win,
  })
  const omniController = new OmniController({
    enabled: false,
    linkTarget: controller.getSettings().linkTarget,
    localeCode: controller.resolveLocale(locale.getSnapshot().active),
    getWorkspaceRoot,
    doc,
    win,
  })
  const thoughtTranslator = new ThoughtTranslatorController({
    mode: 'off',
    trigger: 'preload',
    view: 'immersive',
    translateToolSummaries: false,
    translateTitles: false,
    localeCode: controller.resolveLocale(locale.getSnapshot().active),
    doc,
    win,
  })
  const ghostSuggester = new GhostSuggesterController({
    enabled: false,
    localeCode: controller.resolveLocale(locale.getSnapshot().active),
    getSessionId: () => getSessions()?.list.getSnapshot().current,
    isStreaming: isStreamingActive,
    doc,
    win,
  })
  const wallpaperController = new WallpaperController({
    enabled: false,
    doc,
    win,
  })
  const sidebarStudio = new SidebarStudioController({
    enabled: false,
    localeCode: controller.resolveLocale(locale.getSnapshot().active),
    onNewChat: () => {
      const btn = doc?.querySelector<HTMLButtonElement>(
        '[data-sidebar-new-session], [data-testid="new-session-button"]',
      )
      btn?.click()
    },
    doc,
    win,
  })

  const applySyncPass = (): void => {
    const settings = controller.getSettings()
    const themeSnapshot = theme.getTheme()
    const colorScheme = themeSnapshot.active.colorScheme
    const hostLocale = locale.getSnapshot().active
    const localeCode = controller.resolveLocale(hostLocale)
    const osReduced = reducedMotionQuery?.matches === true
    const effectiveMotion = resolveEffectiveMotionLevel(settings, osReduced)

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
    }

    const motionOn = settings.enabled && effectiveMotion !== 'off'
    const stdOrUltra = motionOn && (effectiveMotion === 'standard' || effectiveMotion === 'ultra')
    const ambientMul = Number(settings.ambientIntensity) / 100

    motionChoreography.configure({
      enabled: settings.enabled,
      effectiveMotion,
      performanceMode: settings.performanceMode,
      composerRestyle: settings.composerRestyle,
    })
    inkStream.setEnabled(stdOrUltra)
    smoothCaret.setEnabled(settings.enabled && settings.composerRestyle && settings.smoothCaret && effectiveMotion !== 'off')
    rimCanvas.configure({
      enabled: settings.enabled && settings.composerRestyle && stdOrUltra && settings.performanceMode !== 'performance',
      palette: settings.palette,
      accent: settings.accentTone,
      colorScheme,
      ambientMul,
    })
    workbench.update(settings, localeCode)
    hostI18n.configure(settings.enabled ? settings.hostLocalization : 'off', hostLocale)
    deepyMascot.configure({
      enabled: settings.enabled,
      mascot: settings.mascot,
      motionLevel: effectiveMotion,
      osReducedMotion: osReduced,
    })
    homeRipple.configure({
      enabled: settings.enabled,
      homeRipple: settings.homeRipple,
      motionLevel: effectiveMotion,
      osReducedMotion: osReduced,
      colorScheme,
      palette: settings.palette,
      accentTone: settings.accentTone,
      ambientMul,
    })
    convAura.configure({
      enabled: settings.enabled,
      convRipple: settings.convRipple,
      darkAuraStyle: settings.darkAuraStyle,
      darkAura: settings.darkAura,
      motionLevel: effectiveMotion,
      osReducedMotion: osReduced,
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
      effortSliderModule: settings.effortSliderModule,
      effortMemory: settings.effortMemory,
      localeCode,
      isDark: colorScheme === 'dark',
      accentTone: settings.accentTone,
      palette: settings.palette,
      ambientIntensity: ambientMul,
      reduceMotion: effectiveMotion === 'off',
    })
    contextMenuBtw.configure({
      enabled: settings.enabled && settings.contextMenu,
      localeCode,
    })
    inlineDiff.configure({
      enabled: settings.enabled && settings.contextMenu,
      localeCode,
    })
    omniController.configure({
      enabled: settings.enabled && settings.omniModule === 'on',
      linkTarget: settings.linkTarget,
      localeCode,
    })
    thoughtTranslator.configure({
      mode: settings.enabled ? settings.thoughtTranslate : 'off',
      trigger: settings.thoughtTrigger,
      view: settings.thoughtView,
      translateToolSummaries: thoughtToolSummariesFlag,
      translateTitles: thoughtTitlesFlag,
      localeCode,
    })
    hydrateThoughtFlagsIfNeeded()
    if (!settings.enabled) {
      ghostSuggester.destroy()
      wallpaperController.destroy()
    }
    sidebarStudio.configure({
      enabled: settings.enabled && settings.sidebarStudio === 'on',
      localeCode,
    })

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
    inkStream.attach()
    motionChoreography.attach()
    smoothCaret.attach()
    rimCanvas.attach()
    workbench.attach()
    deepyMascot.attach()
    usageCollector.attach()
    homeRipple.attach()
    convAura.attach()
    modelGlyphs.attach()
    effortSlider.attach()
    if (controller.getSettings().enabled) {
      void ghostSuggester.syncFromHostIfBootFlagEnabled()
      void wallpaperController.syncFromHostIfBootFlagEnabled()
    }

    const onThoughtConfig = (ev: Event): void => {
      const detail = (ev as CustomEvent<{
        translateToolSummaries?: boolean
        translateTitles?: boolean
        clearCache?: boolean
      } | undefined>).detail
      if (!detail) return
      if (typeof detail.translateToolSummaries === 'boolean') {
        thoughtFlagsOverrideByEvent = true
        thoughtToolSummariesFlag = detail.translateToolSummaries
      }
      if (typeof detail.translateTitles === 'boolean') {
        thoughtFlagsOverrideByEvent = true
        thoughtTitlesFlag = detail.translateTitles
      }
      if (detail.clearCache) {
        thoughtTranslator.clearClientCache()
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
      if (detail.clearCache) ghostSuggester.clearCache()
      if (controller.getSettings().enabled) {
        const update: { enabled?: boolean; ttlMinutes?: number } = {}
        if (typeof detail.enabled === 'boolean') update.enabled = detail.enabled
        if (typeof detail.ttlMinutes === 'number') update.ttlMinutes = detail.ttlMinutes
        ghostSuggester.configure(update)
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
      if (controller.getSettings().enabled) {
        wallpaperController.configure(detail)
      }
    }
    win?.addEventListener('dsh:prism:thought-config', onThoughtConfig)
    win?.addEventListener('dsh:prism:suggester-config', onSuggesterConfig)
    win?.addEventListener('dsh:prism:wallpaper-config', onWallpaperConfig)

    const offController = controller.subscribe(syncAll)
    const offScope = scope.subscribe(() => {
      if (!isContextActive()) return
      controller.adoptFromScope()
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
      offController()
      offScope()
      offTheme()
      offLocale()
      reducedMotionQuery?.removeEventListener('change', onReducedChange)
      win?.removeEventListener('dsh:prism:thought-config', onThoughtConfig)
      win?.removeEventListener('dsh:prism:suggester-config', onSuggesterConfig)
      win?.removeEventListener('dsh:prism:wallpaper-config', onWallpaperConfig)
      inkStream.destroy()
      motionChoreography.destroy()
      smoothCaret.destroy()
      rimCanvas.destroy()
      workbench.destroy()
      hostI18n.destroy()
      deepyMascot.destroy()
      usageCollector.destroy()
      homeRipple.destroy()
      convAura.destroy()
      modelGlyphs.destroy()
      effortSlider.destroy()
      contextMenuBtw.destroy()
      inlineDiff.destroy()
      omniController.destroy()
      thoughtTranslator.destroy()
      ghostSuggester.destroy()
      wallpaperController.destroy()
      sidebarStudio.destroy()
      if (ctx.get('theme') !== undefined) {
        theme.clearTokenOverrides(OVERRIDE_SOURCE)
      }
      /* v8 ignore next 4 -- SSR guard when document is absent */
      if (doc !== undefined) {
        clearPrismRootAttributes(doc.documentElement)
        clearCustomFontsStyle(doc)
      }
    }
  }, 'ui-prism: runtime synchronization and cleanup')

  syncAll()

  const syncBound = (actions: BoundActions<typeof store>): void => {
    bound = actions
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

  slots.inject('settings.section', () => slots.register({
    name: 'settings.section',
    id: 'prism',
    order: 20,
    label: () => translatePrism(controller.resolveLocale(locale.getSnapshot().active), 'navTitle'),
    store,
    inject: (actions): PrismSettingsInjected => {
      syncBound(actions)
      return {
        setField: (key, val) => { void controller.setField(key, val) },
        applyPreset: (preset) => { void controller.applyScenePreset(preset) },
        exportConfig: thought => controller.exportConfigJson(thought),
        importConfig: jsonText => controller.importConfigJson(jsonText),
        resetDefaults: () => controller.resetToDefaults(),
        loadLocalFonts: () => queryLocalFontsSafe(win as { queryLocalFonts?: () => Promise<readonly { family?: string }[]> } | undefined),
      }
    },
  }, PrismSettingsSection))

  slots.inject('settings.general.item', () => slots.register({
    name: 'settings.general.item',
    id: 'prism-quick',
    order: 15,
    store,
    inject: (actions): PrismGeneralRowInjected => {
      syncBound(actions)
      return {
        setEnabled: (enabled) => { void controller.setField('enabled', enabled) },
        applyPreset: (preset) => { void controller.applyScenePreset(preset) },
      }
    },
  }, PrismGeneralRow))

  slots.inject('sidebar.footer.action', () => slots.register({
    name: 'sidebar.footer.action',
    id: 'prism-switcher',
    order: 10,
    store,
    inject: (actions): PrismFooterActionInjected => {
      syncBound(actions)
      return {
        cyclePalette: (next) => { void controller.setField('palette', next) },
        setField: (key, val) => { void controller.setField(key, val) },
        applyPreset: (preset) => { void controller.applyScenePreset(preset) },
      }
    },
  }, PrismFooterAction))

  slots.inject('shell.overlay', () => slots.register({
    name: 'shell.overlay',
    id: 'prism-overlay',
    order: 10,
    store,
    inject: (actions): PrismOverlayInjected => {
      syncBound(actions)
      return {
        collector: usageCollector,
      }
    },
  }, PrismOverlay))

  const syncTelemetryBound = (actions: BoundActions<typeof telemetryStore>): void => {
    telemetryBound = actions
    actions.syncSettings(controller.getSettings(), controller.getMode(), controller.getRevision())
    actions.syncEnvironment(
      controller.resolveLocale(locale.getSnapshot().active),
      theme.getTheme().active.colorScheme,
      reducedMotionQuery?.matches === true,
    )
  }

  slots.inject('conversation.input.right', () => slots.register({
    name: 'conversation.input.right',
    id: 'prism-telemetry',
    order: 5,
    store: telemetryStore,
    inject: (_sessionId, actions): PrismTelemetryInjected => {
      syncTelemetryBound(actions)
      return {
        collector: usageCollector,
      }
    },
  }, PrismTelemetryBar))
}
