/** External Prism entry for the native Harness 0.2 configuration, session and plugin-manager services. */
import { createElement, Fragment, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { version } from '../package.json'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/types'
import type {} from '@deepseek-ai/dsh-commands/remote'
import type {} from '@deepseek-ai/dsh-plugin-manager/remote'
import { createPrismStore, type PrismHostSnapshot } from './theme/client/store.ts'
import { PrismSettingsSection } from './theme/client/ui/PrismSettingsSection.tsx'
import { PrismPluginTab, PrismReleaseCard } from './theme/client/ui/PrismPluginTab.tsx'
import { PrismGeneralRow } from './theme/client/ui/PrismGeneralRow.tsx'
import { PrismWhaleEmblem } from './theme/client/ui/PrismWhaleEmblem.tsx'
import { PrismTelemetryView } from './theme/client/ui/PrismTelemetryBar.tsx'
import type { SaveTelemetryField } from './theme/client/ui/TelemetrySettings.tsx'
import { PrismHomeWidget } from './theme/client/ui/PrismHomeWidget.tsx'
import { DeferredPrismOverlay } from './theme/client/deferred-overlay.tsx'
import { PrismResourceScope } from './theme/client/runtime/resource-scope.ts'
import { PrismEngines, type PrismBetaEngineState } from './theme/client/runtime/engines.ts'
import { installPrismStyles } from './theme/client/styles.ts'
import { buildPrismTokenOverrides, clearPrismRootAttributes, resolveEffectiveMotionLevel, syncPrismRootAttributes } from './theme/client/theme-tokens.ts'
import { createFontPreview, queryLocalFontFamilies } from './theme/client/runtime/font-customizer.ts'
import { applyNativeAppearance, sanitizeNativeAppearance } from './theme/shared/native-appearance.ts'
import { TerminalFontGlyphStyle } from './theme/client/runtime/terminal-font.ts'
import { clearSpringCssVars, syncSpringCssVars } from './theme/client/runtime/motion-engine.ts'
import { createPrismSettingsMutationLane } from './theme/client/runtime/settings-mutation-lane.ts'
import { createPrismSettingsWindowSync } from './theme/client/runtime/settings-window-sync.ts'
import { createPrismServiceRuntimeSync } from './theme/client/runtime/service-runtime-sync.ts'
import { createPrismAutoUpdater } from './theme/client/runtime/auto-updater.ts'
import { callPrismApi } from './theme/client/runtime/prism-api.ts'
import { resolvePrismLocale, translatePrism } from './theme/shared/i18n.ts'
import { createNativeReleaseActions } from './native-release.ts'
import { OmniPaneHandoff } from './theme/client/runtime/omni-pane-handoff.ts'
import { NativeHomeUsageCache } from './theme/client/runtime/native-home-cache.ts'
import { PrismWindowVisibility } from './theme/client/runtime/window-visibility.ts'
import { createNativeRateSource } from './theme/client/runtime/native-rate-source.ts'
import { NativePrismSettings } from './settings.ts'
import { createAppearanceGroups } from './theme/client/runtime/appearance-groups.ts'
import { loadDeferredFactory } from './deferred.ts'
import { normalizeWallpaperOptics } from './theme/shared/wallpaper-optics.ts'
import { readWallpaperLiveScene, wallpaperRuntimeVersion } from './theme/shared/wallpaper-live-scene.ts'
import type { WallpaperHudController } from './theme/client/runtime/wallpaper-hud.ts'
import { NativeHomeFrame } from './native-home.tsx'
import { NativePrismLayout } from './native-layout.ts'
import { NativeChromeCopy } from './native-copy.ts'
import { openNativeWebLink } from './native-links.ts'
import { NativeGuide } from './native-guide.tsx'
import { createNativeSidebarBridge, nativeSidebarStatusSource, NativeSidebar, type NativeTerminalTitleSource } from './native-sidebar.tsx'
import type { NativeSidebarPreferences } from './theme/shared/native-sidebar.ts'
import { NativeModelOptions } from './theme/client/ui/NativeModelOptions.tsx'
import { NativeSessionActivity } from './theme/client/ui/NativeSessionActivity.tsx'
import { NativeThemeToggle } from './theme/client/ui/NativeThemeToggle.tsx'
import { NativeThemeTransition } from './theme/client/runtime/native-theme-transition.ts'
import { WallpaperThemePause } from './theme/client/runtime/wallpaper-theme-pause.ts'
import { wallpaperVisualPreview } from './theme/client/runtime/wallpaper-visual-preview.ts'
import { NativeSettingsReadiness } from './theme/client/runtime/native-settings-readiness.ts'
import { WALLPAPER_THEME_COPY } from './theme/shared/wallpaper-theme-copy.ts'
import './theme/client/styles/wallpaper-theme-pause.css'
import { NativeOrganization, createNativeOrganizationStore } from './native-organization.tsx'
import { assertChatPermissionCommandSucceeded, assertChatPermissionsInitialized, PRISM_CHAT_PERMISSION_COMMAND } from './theme/shared/organization.ts'
import { createNativeCommandAvailability } from './native-command-availability.ts'
import upstreamBattery from './theme/client/runtime/upstream-battery-power.cjs'
import { CustomCssController } from './theme/client/runtime/custom-css.ts'
import type { NativeAdaptation, NativeDraftContext } from './theme/client/runtime/native-adaptation.ts'
import { ComposerDraftsController } from './theme/client/runtime/composer-drafts.ts'
import { readContextPressure } from './theme/client/runtime/telemetry-core.ts'
import './native-layout.css'

const VERSION = `v${version}`
const PACKAGE = 'dsh-obsidian-prism'
const NO_TRANSCRIPT_SAMPLES = Object.freeze([])

/** Installed core providers; no replacement runtime or model provider is a dependency. */
export const inject = ['slots', 'theme', 'locale', 'configForms', 'modules', 'sessions', 'uiSession', 'contextMenus', 'remote', 'remote.pluginManager', 'remote.commands']

/** Keep changing draft text out of the telemetry render subscription. */
function NativeDraftPublisher(props) {
  const running = props.useSession(state => state.running)
  const input = props.useInput(state => state)
  const pressure = props.useProjection('contextPressure')
  const inbox = props.useProjection('inbox')
  const awaitingInput = Boolean(inbox?.['next-step']?.some(message => message?.source?.kind === 'user'))
  const release = useRef<(() => void) | undefined>()
  useLayoutEffect(() => {
    release.current = props.publishDraftContext({ sessionId: props.sessionId, running, input, inputActions: props.inputActions, pressure, awaitingInput })
  }, [props.sessionId, running, input, pressure, awaitingInput, props.inputActions, props.publishDraftContext])
  useLayoutEffect(() => () => release.current?.(), [props.sessionId, props.publishDraftContext])
  return null
}

/** Read native telemetry projections and mount transcript sampling only while its feature is active. */
function NativeTelemetry(props) {
  const running = props.useSession(state => state.running)
  const sampleConversation = props.useStore(state => state.settings.enabled && state.settings.telemetryModule !== 'off')
  const blank = props.useSession(state => state.blank && !state.promptAttempted)
  const emptyComposer = props.useInput(state => state.phase === 'plain' && state.draft === '' && state.attachmentIds.length === 0)
  const mode = props.useChatPreference(snapshot => snapshot.value?.performanceUsage ?? 'detailed')
  const viewProps = { ...props, running, composerPhase: blank ? 'blank' : 'active', emptyComposer, illustratedContext: false }
  const telemetry = sampleConversation && !blank
    ? createElement(NativeTelemetrySamples, { ...viewProps })
    : createElement(PrismTelemetryView, { ...viewProps, nodes: NO_TRANSCRIPT_SAMPLES })
  return createElement(Fragment, null, createElement(NativeDraftPublisher, props), createElement('div', { 'data-prism-usage-mode': mode }, telemetry))
}

function NativeTelemetrySamples(props) {
  const source = props.nativeRateSource
  const nodes = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot)
  return createElement(PrismTelemetryView, { ...props, nodes })
}

/** The native dock is session-scoped; show the opt-in dashboard only on its blank home state. */
function NativeHome(props) {
  const blank = props.useSession(state => state.blank && !state.promptAttempted)
  return blank ? createElement(PrismHomeWidget, props) : null
}

function NativeBrand({ size, className, useStore }) {
  const settings = useStore(state => state.settings)
  return createElement(PrismWhaleEmblem, { size, className, logoInk: settings.logoInk, accentTone: settings.accentTone })
}

/** The native detail owner passes the package subject; other packages receive no contribution. */
function NativeReleaseDetails({ subject, useStore, releaseActions }) {
  const language = useStore(state => state.localeCode)
  if ((subject.kind !== 'bundle' && subject.kind !== 'row') || subject.pkg.name !== PACKAGE) return null
  const installedVersion = subject.pkg.version ? `v${subject.pkg.version}` : VERSION
  return createElement(PrismReleaseCard, { locale: language, version: installedVersion, releaseActions, autoCheck: true })
}

/** Keep the native configuration section above the README without moving its React-owned nodes. */
function NativeBundleRelease({ useStore, releaseActions }) {
  const root = useRef<HTMLDivElement>(null)
  const language = useStore(state => state.localeCode)
  useLayoutEffect(() => {
    const section = root.current?.closest('[data-plugin-config]')
    const sections = section?.parentElement
    if (!section || !sections) return
    const originalSection = section.getAttribute('data-prism-release-first')
    const originalSections = sections.getAttribute('data-prism-release-sections')
    section.setAttribute('data-prism-release-first', '')
    sections.setAttribute('data-prism-release-sections', '')
    return () => {
      if (originalSection === null) section.removeAttribute('data-prism-release-first')
      else section.setAttribute('data-prism-release-first', originalSection)
      if (originalSections === null) sections.removeAttribute('data-prism-release-sections')
      else sections.setAttribute('data-prism-release-sections', originalSections)
    }
  }, [])
  return createElement('div', { ref: root, 'data-prism-native-release': '' }, createElement(PrismReleaseCard, {
    locale: language, version: VERSION, releaseActions, autoCheck: true, detailed: true,
  }))
}

/** Activate against the already-running application's services and release every contribution on unload. */
export function apply(ctx: Context): void {
  const startup = new PrismResourceScope(error => ctx.logger.error(error))
  ctx.effect(() => () => startup.dispose(), 'Prism startup ownership')
  try { applyOwned(ctx, startup) }
  catch (error) { startup.dispose(); throw error }
}

function applyOwned(ctx: Context, startup: PrismResourceScope): void {
  const { slots, theme, locale } = ctx
  const readHostLocale = () => locale.getSnapshot().active || document.documentElement.lang.trim() || navigator.language
  const resolvePluginLocale = (language: string) => resolvePrismLocale(language, readHostLocale())
  const resolveHostLocale = () => resolvePrismLocale('auto', readHostLocale())
  const form = ctx.configForms.get('ui-prism')
  const settingsReadiness = startup.own(new NativeSettingsReadiness(form, ctx.configForms.describe(), 'ui-prism'))
  const isSettingsReady = () => settingsReadiness.getSnapshot().status === 'ready'
  const assertSettingsWritable = () => {
    if (!settingsReadiness.getSnapshot().writable) throw new Error('Prism settings are not ready or writable.')
  }
  function requireSettingsWrite<T>(operation: () => T | Promise<T>): Promise<T> {
    assertSettingsWritable()
    return Promise.resolve().then(operation)
  }
  const initialHostLocale = resolveHostLocale()
  const settings = new NativePrismSettings(form, () => settingsReadiness.getSnapshot().writable)
  const applyAppearanceGroup = createAppearanceGroups(settings, theme)
  const guardedApplyAppearanceGroup: typeof applyAppearanceGroup = change =>
    requireSettingsWrite(() => applyAppearanceGroup(change))
  const customCss = startup.own(new CustomCssController(document))
  const layout = new NativePrismLayout(document, () => {
    ctx.get('pluginNavigation')?.openBundle('@deepseek-ai/dsh-experimental-auto-review')
  })
  startup.add(() => layout.destroy())
  const chromeCopy = startup.own(new NativeChromeCopy(document))
  const chatPreference = ctx.configForms.get('ui-chat')
  const releaseActions = createNativeReleaseActions({ currentVersion: VERSION, manager: ctx.remote.pluginManager })
  const nativeTheme = {
    getSnapshot: () => theme.getTheme(),
    subscribe: listener => ctx.on('theme/change', () => listener()),
  }
  const createViewStore = () => createPrismStore({ hostLocaleCode: initialHostLocale })
  const store = createViewStore()
  const themeToggleStore = createViewStore()
  const telemetryStore = createViewStore()
  const nativeRateSources = new WeakMap()
  const rateSourceFor = sessionId => {
    const feed = ctx.sessions.binding(sessionId).eventSource
    let source = nativeRateSources.get(feed)
    if (!source) { source = createNativeRateSource(feed); nativeRateSources.set(feed, source) }
    return source
  }
  const homeStore = createViewStore()
  const modelStore = createViewStore()
  const current = ctx.uiSession.adapter.current
  const currentId = () => current.getSnapshot().key
  const commandAvailability = createNativeCommandAvailability(async sessionId => {
    const result = await ctx.remote.commands.list(sessionId)
    if (!result.ok) throw new Error(`Native command catalog unavailable: ${result.error.code}`)
    return result.value
  })
  startup.add(() => commandAvailability.dispose())
  const autoUpdater = createPrismAutoUpdater({ actions: releaseActions,
    canInstall: () => !Object.values(ctx.sessions.list.getSnapshot().byId).some(row => row.running),
    onError: error => ctx.logger.warn('Prism automatic update failed; diagnostic details are available in the update card.', error),
  })
  startup.add(() => autoUpdater.dispose())
  const workspace = () => ctx.sessions.list.getSnapshot().byId[currentId()]?.cwd
  const loadModule = loadDeferredFactory
  const reportError = error => { ctx.logger.error('Prism optional module failed'); ctx.logger.error(error) }
  const handoff = startup.own(new OmniPaneHandoff(window))
  const betaState: PrismBetaEngineState = {}
  let engines: PrismEngines | undefined
  const motionVisibility = startup.own(new PrismWindowVisibility(document))
  const fontPreview = startup.own(createFontPreview(document, () => settings.getSettings()))
  const terminalGlyphs = startup.own(new TerminalFontGlyphStyle(document))
  let wallpaperHud: WallpaperHudController | undefined
  let wallpaperConfirmed: Record<string, unknown> = {}
  const studioPreview = wallpaperVisualPreview(() => disposed ? undefined : betaState.wallpaper,
    patch => engines?.previewWallpaperVisual(patch))
  const applyWallpaperRuntime = (state: Record<string, unknown>, confirmed = true) => {
    const next: NonNullable<PrismBetaEngineState['wallpaper']> = { ...normalizeWallpaperOptics(state), enabled: state.enabled === true,
      mediaPath: typeof state.mediaPath === 'string' ? state.mediaPath : '', mediaRecipes: state.mediaRecipes,
      steamSceneId: typeof state.steamSceneId === 'string' ? state.steamSceneId : '',
      steamArtworkId: typeof state.steamArtworkId === 'string' ? state.steamArtworkId : '',
      liveScene: readWallpaperLiveScene(state.liveScene), restoreLiveScene: state.restoreLiveScene === true }
    for (const key of ['opacity', 'blurPx'] as const) if (typeof state[key] === 'number' && Number.isFinite(state[key])) next[key] = state[key]
    const dim = state.dimOverlay ?? state.dimOpacity
    if (typeof dim === 'number' && Number.isFinite(dim)) next.dimOpacity = dim
    if (state.convOverlay === null || typeof state.convOverlay === 'number' && Number.isFinite(state.convOverlay)) next.convOverlay = state.convOverlay
    if (state.fit === 'cover' || state.fit === 'contain') next.fit = state.fit
    if (typeof state.pauseOnBlur === 'boolean') next.pauseOnBlur = state.pauseOnBlur
    const mediaKind = state.mediaType ?? state.mediaKind
    if (mediaKind === 'image' || mediaKind === 'video') next.mediaKind = mediaKind
    if (confirmed) {
      wallpaperConfirmed = { ...wallpaperConfirmed, ...state }
      betaState.wallpaper = next
    }
    engines?.configureWallpaper(next)
    studioPreview.reapply(next)
    if (confirmed) wallpaperHud?.configure(wallpaperConfirmed)
  }
  const serviceRuntime = createPrismServiceRuntimeSync<Record<string, unknown>>({
    read: (area, signal) => callPrismApi(`/prism-api/${area}/rpc`, { body: { action: 'get-config' }, signal }),
    version: (state, area) => state.ok === true ? area === 'wallpaper' ? wallpaperRuntimeVersion(state.revision, state.liveScene) : state.revision : undefined,
    apply: (area, state) => {
      if (state.ok !== true) return
      if (area === 'thought') {
        betaState.thought = { toolSummaries: state.translateToolSummaries === true, titles: state.translateTitles === true,
          revision: typeof state.revision === 'string' ? state.revision : undefined }
        engines?.configureOptional(settings.getSettings(), resolvePluginLocale(settings.getSettings().language))
      } else if (area === 'suggester') {
        const next = { enabled: state.enabled === true,
          ...(typeof state.ttlMinutes === 'number' && Number.isFinite(state.ttlMinutes) ? { ttlMinutes: state.ttlMinutes } : {}) }
        betaState.suggester = next
        engines?.clearSuggesterCache()
        engines?.configureSuggester(next)
      } else {
        applyWallpaperRuntime(state)
      }
    },
  })
  startup.add(() => serviceRuntime.dispose())
  let windowSync
  const mutations = createPrismSettingsMutationLane(areas => windowSync?.publish(areas))
  startup.add(() => mutations.dispose())
  // Harness rc.1 registers its singleton settings shell as the sidebar.settings
  // store. Only request the registered Prism section; its tabs belong to us.
  let studioReturn: { resolve: () => void; reject: () => void } | undefined
  const openWallpaperStudio = () => new Promise<void>((resolve, reject) => {
    if (disposed || !settings.getSettings().enabled || studioReturn) { reject(); return }
    const shell = slots.entries('sidebar.settings')[0]?.store
    const actions = shell?.create?.()?.actions
    if (typeof actions?.openSection !== 'function') { reject(); return }
    const timer = window.setTimeout(() => request.reject(), 4000)
    const finish = () => { window.clearTimeout(timer); studioReturn = undefined }
    const request = studioReturn = {
      resolve: () => { finish(); resolve() }, reject: () => { finish(); reject() },
    }
    try { actions.openSection('prism') } catch { request.reject() }
  })
  startup.add(() => studioReturn?.reject())
  let wallpaperHudLoading: Promise<void> | undefined
  const ensureWallpaperHud = async () => {
    const factory = await loadModule('wallpaper') as typeof import('./theme/client/deferred/wallpaper.ts')
    if (disposed || !settings.getSettings().enabled) return
    wallpaperHud ??= factory.createHud({ doc: document, win: window, lane: mutations, initial: wallpaperConfirmed,
      locale: resolvePluginLocale(settings.getSettings().language),
      openStudio: slots.entries('sidebar.settings')[0]?.store?.create ? openWallpaperStudio : undefined,
      preview: state => applyWallpaperRuntime(state, false),
      confirm: state => { serviceRuntime.confirmed('wallpaper', wallpaperRuntimeVersion(state.revision, state.liveScene)); applyWallpaperRuntime(state) },
      errorText: () => translatePrism(resolvePluginLocale(settings.getSettings().language), 'operationError'),
    })
    return wallpaperHud
  }
  const openWallpaperHud = () => wallpaperHudLoading ??= (async () => {
    await (await ensureWallpaperHud())?.open()
  })().finally(() => { wallpaperHudLoading = undefined })
  const media = window.matchMedia('(prefers-reduced-motion: reduce)')
  const actionRefs = new Set<WeakRef<{ syncHost: (snapshot: PrismHostSnapshot) => void; invalidateServices?: Function }>>()
  const knownActions = new WeakSet<object>()
  let removeTokens: (() => void) | undefined
  let tokenKey = ''
  let syncing = false
  let syncQueued = false
  let disposed = false
  let nativeDraft: NativeDraftContext | undefined
  let nativeAdaptation: NativeAdaptation | undefined
  let adaptationLoading = false
  const publishDraftContext = (value: NativeDraftContext) => {
    const structural = !nativeDraft || nativeDraft.sessionId !== value.sessionId || nativeDraft.running !== value.running
    const pressureChanged = structural || nativeDraft?.pressure !== value.pressure
    nativeDraft = value; nativeAdaptation?.refresh(structural)
    if (structural) engines?.bumpBusy()
    if (pressureChanged) engines?.syncWallpaperAgentSignals()
    return () => {
      if (nativeDraft !== value) return
      nativeDraft = undefined
      engines?.syncWallpaperAgentSignals()
    }
  }
  const readDraftContext = () => nativeDraft?.sessionId === currentId() ? nativeDraft : undefined
  const draftCleanup = startup.own(new ComposerDraftsController(document, readDraftContext))
  let revision = 0
  const battery = upstreamBattery.mountBatteryPowerGuard({ doc: document, win: window, enabled: false, onStateChange: () => sync() })
  startup.add(() => battery.destroy())
  const themeTransition = new NativeThemeTransition({
    doc: document, win: window, read: () => theme.getTheme(), write: preference => theme.setTheme(preference),
    onCommit: (target, previous) => wallpaperThemePause.onThemeCommit(target, previous),
    animate: () => {
      const values = settings.getSettings()
      return values.enabled && !battery.isSaving() && values.performanceMode !== 'performance'
        && ['standard', 'ultra'].includes(resolveEffectiveMotionLevel(values, media.matches))
    },
  })
  startup.add(() => themeTransition.dispose())
  const wallpaperThemePause = new WallpaperThemePause({
    doc: document,
    enabled: () => !disposed && settings.getSettings().enabled,
    isLightPreference: () => theme.getTheme().preference === 'light',
    edit: async (build, stillWanted) => (await ensureWallpaperHud())?.editIf(build, stillWanted),
    restoreTheme: preference => themeTransition.set(preference),
    copy: () => {
      const [, paused, restore] = WALLPAPER_THEME_COPY[resolvePluginLocale(settings.getSettings().language)]
      return { paused, restore }
    },
    error: reportError,
  })
  startup.add(() => wallpaperThemePause.clear())
  const usage = new NativeHomeUsageCache({ getList: () => ctx.sessions.list.getSnapshot(), getActiveCwd: workspace,
    getScopeKey: () => workspace() ?? '',
    isCacheEnabled: () => isSettingsReady() && settings.getSettings().enabled && settings.getSettings().homeLayout === 'studio' })
  startup.add(() => usage.dispose())

  // Slots can remount while the shared settings mirror is reconnecting.
  let lastConfirmed: PrismHostSnapshot['settings']
  const readHostSnapshot = (): PrismHostSnapshot => {
    const { status, writable, retryable } = settingsReadiness.getSnapshot()
    if (status === 'ready') lastConfirmed = settings.getSettings()
    return {
      status, writable, retryable, revision, settings: lastConfirmed, hostLocaleCode: resolveHostLocale(),
      colorScheme: theme.getTheme().active.colorScheme, osReducedMotion: media.matches, batterySaving: battery.isSaving(),
    }
  }
  const syncActions = actions => {
    if (actions && !knownActions.has(actions)) {
      knownActions.add(actions)
      actionRefs.add(new WeakRef(actions))
    }
    actions?.syncHost(readHostSnapshot())
  }
  const syncUsage = usage.sync

  const sync = () => {
    if (disposed) return
    if (syncing) { syncQueued = true; return }
    syncing = true
    try {
      const snapshot = readHostSnapshot()
      if (snapshot.status === 'ready') snapshot.revision = ++revision
      for (const reference of actionRefs) {
        const actions = reference.deref()
        if (actions) actions.syncHost(snapshot)
        else actionRefs.delete(reference)
      }
      if (snapshot.status !== 'ready' || !snapshot.settings) return
      const preferences = snapshot.settings
      draftCleanup.setEnabled(preferences.enabled)
      usage.sync()
      customCss.configure(preferences.enabled && preferences.customCss === 'on', preferences.pollIntervalMs)
      battery.updateBaseline(preferences)
      battery.setEnabled(preferences.enabled && preferences.batterySaver === 'on')
      const values = battery.isSaving() ? { ...preferences, motionLevel: 'off', performanceMode: 'performance' } : preferences
      if (!values.enabled || values.performanceMode === 'performance' || ['off', 'subtle'].includes(resolveEffectiveMotionLevel(values, media.matches))) themeTransition.cancel()
      if (!values.enabled || theme.getTheme().preference !== 'light') wallpaperThemePause.clear()
      if (releaseActions.getChannel() !== values.updateChannel) autoUpdater.configure(false)
      releaseActions.configure({ channel: values.updateChannel })
      autoUpdater.configure(values.enabled && values.autoUpdate === 'on')
      const hostLocale = readHostLocale()
      const language = resolvePluginLocale(values.language)
      wallpaperHud?.setLocale(language)
      terminalGlyphs.configure(values.enabled, theme.getTheme().fontFamilies?.terminal)
      const needsAdaptation = values.enabled && [values.promptEnhancer, values.contextGuard, values.strictInputFocus, values.hostPerf].includes('on')
      if (!needsAdaptation) { nativeAdaptation?.destroy(); nativeAdaptation = undefined }
      else if (nativeAdaptation) nativeAdaptation.configure(values, language)
      else if (!adaptationLoading) {
        adaptationLoading = true
        void loadDeferredFactory('adaptation').then((factory: { create: (options: unknown) => NativeAdaptation }) => {
          if (disposed) return
          const latest = settings.getSettings()
          if (!latest.enabled || ![latest.promptEnhancer, latest.contextGuard, latest.strictInputFocus, latest.hostPerf].includes('on')) return
          nativeAdaptation = factory.create({ doc: document, win: window, read: readDraftContext, settings: latest,
            hasCommand: (name: string) => commandAvailability.has(currentId(), name),
            onError: reportError,
            locale: resolvePluginLocale(latest.language),
            restart: (prompt: string) => ctx.get('uiWorkspace')?.startSession(undefined, { prompt, whenDraftExists: 'keep' }),
          })
        }).catch(reportError).finally(() => { adaptationLoading = false })
      }
      const colorScheme = theme.getTheme().active.colorScheme
      const motion = resolveEffectiveMotionLevel(values, media.matches)
      const overrides = buildPrismTokenOverrides(values)
      const nextTokens = JSON.stringify(overrides)
      if (nextTokens !== tokenKey) {
        tokenKey = nextTokens
        if (Object.keys(overrides).length) removeTokens = theme.overrideTokens(PACKAGE, overrides)
        else { removeTokens?.(); removeTokens = undefined }
      }
      syncPrismRootAttributes(document.documentElement, values, colorScheme, media.matches)
      motionVisibility.configure(values.enabled && 'dshDesktop' in window)
      layout.configure(values.enabled, [...slots.entries('conversation.view')].length, hostLocale, values.permissionIconTone,
        values.sidePanelVerticalTabs === 'on' && (motion === 'standard' || motion === 'ultra'))
      chromeCopy.configure(values.enabled && hostLocale.toLowerCase().startsWith('zh'))
      fontPreview.sync(values)
      if (values.enabled && motion !== 'off') syncSpringCssVars(document.documentElement)
      else clearSpringCssVars(document.documentElement)
      handoff.configure(values.enabled && values.omniModule === 'on')
      if (!values.enabled) { studioReturn?.reject(); wallpaperHud?.destroy(); wallpaperHud = undefined; engines?.destroy(); engines = undefined }
      else {
        const attach = engines === undefined
        engines ??= new PrismEngines({
          doc: document, win: window, settings: values, localeCode: language, loadModule, onModuleError: reportError,
          onOpenOmniPane: detail => handoff.open(detail), betaState,
          onOpenWeb: (url, destination) => openNativeWebLink(url, {
            preference: () => chatPreference.getSnapshot().value?.linkOpening,
            browserAvailable: () => ctx.get('sidebarRightTabs')?.get('browser') !== undefined && ctx.get('sidebarRight')?.mounted.getSnapshot() !== undefined,
            openSidebar: url => { ctx.get('sidebarRight').openTab('browser', { params: { url } }) },
            openExternal: url => window.open(url, '_blank', 'noopener,noreferrer'),
          }, destination),
          // Native 0.2 does not expose the retired 0.1 session/provide API. The engines' DOM signals remain available.
          getSessions: () => undefined, getWorkspaceRoot: workspace, hasActiveSession: () => currentId() !== undefined,
          getActiveSessionId: currentId,
          hasCommand: name => commandAvailability.has(currentId(), name),
          nativeHost: true,
          isStreamingActive: () => ctx.sessions.list.getSnapshot().byId[currentId()]?.running === true,
          readWallpaperContextFill: () => {
            const { usedTokens, maxTokens } = readContextPressure(readDraftContext()?.pressure)
            return usedTokens === null || maxTokens === null ? 0 : Math.min(1, usedTokens / maxTokens)
          },
          onWallpaperEdit: patch => {
            void ensureWallpaperHud().then(hud => hud?.edit(patch)).catch(reportError)
          },
          onWallpaperControllerReady: () => {
            if (betaState.wallpaper) studioPreview.reapply(betaState.wallpaper)
          },
        })
        const active = engines
        const animated = motion === 'standard' || motion === 'ultra'
        const ambientMul = Number(values.ambientIntensity) / 100
        active.motionChoreography.configure({ enabled: true, effectiveMotion: motion, performanceMode: values.performanceMode, composerRestyle: values.composerRestyle })
        active.inkStream.setEnabled(animated)
        active.smoothCaret.setEnabled(values.composerRestyle && values.smoothCaret && motion !== 'off')
        active.rimCanvas.configure({ enabled: values.composerRestyle && animated && values.performanceMode !== 'performance',
          palette: values.palette, accent: values.accentTone, colorScheme, ambientMul, targetFps: values.targetFps })
        active.workbench.update(values, language)
        active.hostI18n.configure(values.hostLocalization, hostLocale)
        active.deepyMascot.configure({ enabled: true, mascot: values.mascot, habitat: values.mascotHabitat, seasonalTouches: values.seasonalTouches, motionLevel: motion, osReducedMotion: media.matches && !values.ignoreReducedMotion })
        active.seasonalSnow.configure({ enabled: values.seasonalTouches,
          reducedMotion: motion === 'off' || motion === 'subtle' || values.performanceMode === 'performance', dark: colorScheme === 'dark' })
        // Harness keeps its hero mounted when the Prism home layout is Off.
        // Gate only the home layers: conversation ripples share this controller.
        const homeActive = values.homeLayout !== 'off'
        active.homeRipple.configure({ enabled: true, homeRipple: homeActive && values.homeRipple,
          homeGlow: homeActive && values.homeGlow, convRipple: values.convRipple, targetFps: values.targetFps, motionLevel: values.motionLevel, osReducedMotion: media.matches && !values.ignoreReducedMotion, colorScheme, palette: values.palette, accentTone: values.accentTone, ambientMul })
        active.convAura.configure({ enabled: true, convRipple: values.convRipple, targetFps: values.targetFps, darkAuraStyle: values.darkAuraStyle, darkAura: values.darkAura, motionLevel: values.motionLevel, osReducedMotion: media.matches && !values.ignoreReducedMotion, colorScheme, ambientMul, palette: values.palette, accentTone: values.accentTone })
        active.modelGlyphs.configure({ enabled: true, composerRestyle: values.composerRestyle, accentTone: values.accentTone, reduceMotion: motion === 'off' })
        active.effortSlider.configure({ enabled: true, targetFps: values.targetFps, effortSliderModule: values.effortSliderModule, effortSliderMaterial: values.effortSliderMaterial, effortMemory: values.effortMemory, localeCode: language, isDark: colorScheme === 'dark', accentTone: values.accentTone, palette: values.palette, ambientIntensity: ambientMul, reduceMotion: motion === 'off' })
        active.configureOptional(values, language)
        if (attach) active.attach()
      }
    } catch (error) {
      engines?.destroy(); engines = undefined
      reportError(error)
    } finally {
      syncing = false
      if (syncQueued) {
        syncQueued = false
        queueMicrotask(sync)
      }
    }
  }

  installPrismStyles(ctx)
  ctx.effect(() => {
    const syncCommands = () => {
      const values = settings.getSettings()
      const active = isSettingsReady() && values.enabled && (values.contextMenu || values.contextGuard === 'on')
      commandAvailability.setSession(active ? currentId() : undefined)
    }
    const lifetime = new PrismResourceScope(reportError)

    const refreshSettings = () => {
      for (const reference of actionRefs) reference.deref()?.invalidateServices?.()
    }
    const invalidate = areas => {
      refreshSettings()
      serviceRuntime.refresh(areas)
    }

    const thought = event => {
      const update = event.detail ?? {}
      const previousRevision = betaState.thought?.revision
      const flags = {
        ...(typeof update.revision === 'string' ? { revision: update.revision } : {}),
        ...(typeof update.translateToolSummaries === 'boolean' ? { toolSummaries: update.translateToolSummaries } : {}),
        ...(typeof update.translateTitles === 'boolean' ? { titles: update.translateTitles } : {}),
      }
      if (Object.keys(flags).length) {
        serviceRuntime.confirmed('thought', flags.revision)
        betaState.thought = { ...betaState.thought, ...flags }
        engines?.configureOptional(settings.getSettings(), resolvePluginLocale(settings.getSettings().language))
      }
      // A new revision already cancels requests and refreshes all three caches in place.
      if (update.clearCache && previousRevision === betaState.thought?.revision) engines?.clearThoughtCache()
      if (update.clearCache && update.revision === undefined) windowSync?.publish(['thought-cache'])
    }
    const suggester = event => {
      const changed = serviceRuntime.confirmed('suggester', event.detail?.revision)
      if (event.detail?.clearCache) {
        engines?.clearSuggesterCache()
        windowSync?.publish(['suggester-cache'])
        return
      }
      if (changed) engines?.clearSuggesterCache()
      const { revision: _revision, ...update } = event.detail ?? {}
      Object.assign(betaState.suggester ??= {}, update)
      engines?.configureSuggester(update)
    }
    const wallpaper = event => {
      serviceRuntime.confirmed('wallpaper', wallpaperRuntimeVersion(event.detail?.revision, event.detail?.liveScene))
      const { revision: _revision, ...update } = event.detail ?? {}
      applyWallpaperRuntime({ ...wallpaperConfirmed, ...update,
        ...(update.dimOpacity !== undefined ? { dimOverlay: update.dimOpacity } : {}),
        ...(update.mediaKind !== undefined ? { mediaType: update.mediaKind } : {}),
      })
    }
    let cleaned = false
    const cleanup = () => {
      if (cleaned) return
      cleaned = true
      disposed = true
      lifetime.add(() => { media.removeEventListener('change', sync) })
      lifetime.add(() => { window.removeEventListener('dsh:prism:thought-config', thought) })
      lifetime.add(() => { window.removeEventListener('dsh:prism:suggester-config', suggester) })
      lifetime.add(() => { window.removeEventListener('dsh:prism:wallpaper-config', wallpaper) })
      lifetime.add(() => { startup.dispose() })
      lifetime.add(() => { windowSync?.dispose() })
      lifetime.add(() => { engines?.destroy() })
      lifetime.add(() => { removeTokens?.() })
      lifetime.add(() => { wallpaperHud?.destroy(); wallpaperHud = undefined })
      lifetime.add(() => { nativeAdaptation?.destroy() })
      lifetime.add(() => { clearPrismRootAttributes(document.documentElement) })
      lifetime.add(() => { clearSpringCssVars(document.documentElement) })
      lifetime.add(() => { actionRefs.clear() })
      lifetime.dispose()
    }
    startup.add(cleanup)
    try {
      lifetime.add(form.subscribe(() => { sync(); syncUsage(); syncCommands() }))
      lifetime.add(settingsReadiness.subscribe(() => {
        sync()
        syncUsage()
        syncCommands()
      }))
      lifetime.add(locale.subscribe(sync))
      lifetime.add(ctx.on('theme/change', sync))
      lifetime.add(current.subscribe(() => {
        engines?.convAura.syncActiveSession()
        syncUsage(); syncCommands(); engines?.bumpBusy(); engines?.syncWallpaperAgentSignals()
      }))
      lifetime.add(ctx.sessions.list.subscribe(syncUsage))
      lifetime.add(ctx.remote.$on('commands/change', () => commandAvailability.invalidate()))
      lifetime.add(ctx.remote.$on('agent-preset/selected', sessionId => commandAvailability.invalidate(sessionId)))
      lifetime.add(ctx.on('connection/reset', () => { commandAvailability.invalidate(); usage.reset() }))
      lifetime.add(ctx.on('slots/changed', key => { if (key === 'conversation.view') sync() }))
      windowSync = createPrismSettingsWindowSync(window, invalidate, refreshSettings, area => {
        // A cache clear leaves the service revision unchanged. Retire the local
        // entries directly, without echoing a new clear to the originating tab.
        if (area === 'thought') engines?.clearThoughtCache()
        else engines?.clearSuggesterCache()
      })
      window.addEventListener('dsh:prism:thought-config', thought)
      window.addEventListener('dsh:prism:suggester-config', suggester)
      window.addEventListener('dsh:prism:wallpaper-config', wallpaper)
      media.addEventListener('change', sync)
      settingsReadiness.start()
      sync(); syncUsage(); syncCommands()

    } catch (error) { cleanup(); throw error }
    return cleanup
  }, 'prism: native application lifetime')

  slots.inject('settings.section', () => slots.register({
    name: 'settings.section', id: 'prism', order: 20, store,
    label: () => translatePrism(resolvePluginLocale(settings.getSettings().language), 'navTitle'),
    inject: actions => {
      syncActions(actions)
      return {
        runSettingsOperation: mutations.run, ...mutations.revisions,
        applyAppearanceGroup: guardedApplyAppearanceGroup,
        retrySettings: () => settingsReadiness.retry(),
        setField: (key, value) => requireSettingsWrite(() => settings.setField(key, value)),
        applyPreset: preset => requireSettingsWrite(() => settings.applyPreset(preset)),
        exportConfig: thought => JSON.stringify({ ...JSON.parse(settings.exportConfig(thought)), nativeAppearance: sanitizeNativeAppearance(theme.getTheme()) }, null, 2),
        importConfig: text => requireSettingsWrite(async () => {
          const result = await settings.importConfig(text)
          if (result.ok && result.nativeAppearance) applyNativeAppearance(theme, result.nativeAppearance)
          return result
        }),
        resetDefaults: signal => requireSettingsWrite(async () => {
          const current = settings.getSettings()
          const snapshot = await callPrismApi<{ ok?: boolean }>('/prism-api/config-snapshots/rpc', {
            body: { action: 'create', params: { settings: current, reason: 'before-reset' } }, signal,
          })
          signal?.throwIfAborted()
          if (!snapshot.ok || JSON.stringify(current) !== JSON.stringify(settings.getSettings())) {
            throw new Error(translatePrism(resolvePluginLocale(current.language), 'operationError'))
          }
          await settings.resetDefaults()
        }),
        loadLocalFonts: () => queryLocalFontFamilies(window), previewFont: fontPreview.preview, pluginVersion: VERSION,
        nativeHost: true,
        openWallpaperHud,
        loadMascotCodex: async dependencies => {
          const module = await loadModule('mascot-codex') as typeof import('./theme/client/deferred/mascot-codex.ts')
          return module.create(dependencies)
        },
        loadMascotStage: async () => {
          const module = await loadModule('mascot-stage') as typeof import('./theme/client/deferred/mascot-stage.ts')
          return module.create()
        },
        hooks: { nativeTheme },
        setHostTheme: preference => requireSettingsWrite(() => {
          const anchor = document.activeElement
          const rect = anchor && anchor !== document.body ? anchor.getBoundingClientRect() : undefined
          return themeTransition.set(preference, rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : undefined)
        }),
        nativeTypography: {
          setFamily: (role, family) => {
            assertSettingsWritable()
            return theme.setFontFamily(role, family)
          },
          setSize: (role, size) => {
            assertSettingsWritable()
            theme.setFontSize(role, size)
          },
        },
      }
    },
  }, props => createElement(PrismSettingsSection, {
    ...props,
    wallpaperReturn: studioReturn?.resolve,
    previewWallpaperVisual: studioPreview.preview,
    hostThemePreference: props.useNativeTheme(snapshot => snapshot.preference),
    nativeAppearance: props.useNativeTheme(snapshot => snapshot),
    pluginUpdates: releaseActions,
  })))
  slots.inject('settings.plugins.tab', () => slots.register({
    name: 'settings.plugins.tab',
    id: 'prism-updates',
    order: 20,
    label: () => translatePrism(resolvePluginLocale(settings.getSettings().language), 'navTitle'),
    store,
    inject: actions => { syncActions(actions); return { releaseActions } },
  }, PrismPluginTab))
  slots.inject('plugins.bundle.config', () => slots.register({
    name: 'plugins.bundle.config', key: PACKAGE, store,
    inject: actions => { syncActions(actions); return { releaseActions } },
  }, NativeBundleRelease))
  slots.inject('plugins.detail.section', () => slots.register({
    name: 'plugins.detail.section', id: 'prism-row-updates', store,
    inject: actions => { syncActions(actions); return { releaseActions } },
  }, props => props.subject.kind === 'row' ? createElement(NativeReleaseDetails, props) : null))
  slots.inject('settings.general.item', () => slots.register({ name: 'settings.general.item', id: 'prism-quick', order: 15, store,
    inject: actions => { syncActions(actions); return {
      setEnabled: enabled => requireSettingsWrite(() => settings.setField('enabled', enabled)),
      applyPreset: preset => requireSettingsWrite(() => settings.applyPreset(preset)),
      retrySettings: () => settingsReadiness.retry(),
    } },
  }, PrismGeneralRow))
  slots.inject('conversation.session.header.utilities', () => slots.register({
    name: 'conversation.session.header.utilities', id: 'prism-theme-toggle', order: 75, store: themeToggleStore,
    inject: (_sessionId, actions) => { syncActions(actions); return { hooks: { nativeTheme }, transition: themeTransition } },
  }, NativeThemeToggle))
  const saveTelemetryField: SaveTelemetryField = (key, value, previous) => mutations.run(async () => {
    assertSettingsWritable()
    const current = settings.getSettings()
    if (current[key] === value) return
    if (current[key] !== previous) throw new Error('Telemetry preference changed in another view')
    await settings.setField(key, value)
  })
  slots.inject('conversation.input.right', () => slots.register({ name: 'conversation.input.right', id: 'prism-context', order: 90, store: telemetryStore,
    inject: (sessionId, actions) => { syncActions(actions); return { hooks: { usage, chatPreference }, publishDraftContext, nativeRateSource: rateSourceFor(sessionId), saveTelemetryField } },
  }, NativeTelemetry))
  slots.inject('sidebar.session.row.trailing', () => slots.register({ name: 'sidebar.session.row.trailing', id: 'prism-session-activity', order: 90, store,
    inject: actions => { syncActions(actions); return { hooks: { sessionList: ctx.sessions.list } } },
  }, NativeSessionActivity))
  slots.inject('conversation.hero.frame', () => slots.register({ name: 'conversation.hero.frame', id: 'prism-home-layout', order: 20, store,
    inject: actions => { syncActions(actions); return {} },
  }, NativeHomeFrame))
  ctx.inject(['workspaces', 'uiWorkspace'], scope => {
    const organization = createNativeOrganizationStore(settings)
    const observe = source => ({ getSnapshot: () => source.getSnapshot(), subscribe: listener => source.subscribe(listener) })
    const confirmChat = async sessionId => {
      const permissions = organization.getSnapshot().sessionInstructions[sessionId]?.permissions
      if (!permissions) throw new Error('The frozen Chat sandbox policy is missing.')
      await ctx.sessions.using(sessionId, { source: 'prism-chat' }, async reference => {
        await reference.ready
        const result = await ctx.remote.commands.execute(sessionId, PRISM_CHAT_PERMISSION_COMMAND, [])
        assertChatPermissionCommandSucceeded(result)
        const status = await callPrismApi(`/prism-api/chat-permissions?sessionId=${encodeURIComponent(sessionId)}`)
        assertChatPermissionsInitialized(status, sessionId, permissions)
      })
    }
    const organizationStatus = nativeSidebarStatusSource()
    scope.inject(['uiSession.sessionStatus'], native => {
      native.effect(() => organizationStatus.attach(native.uiSession.sessionStatus), 'Prism native partition status')
    })
    const organizationActions = {
      sessionStatus: organizationStatus,
      workspaces: observe(scope.workspaces.list), sessions: observe(ctx.sessions.list), current: observe(current),
      open: id => scope.uiWorkspace.openSession(id), start: id => scope.uiWorkspace.startSession(id),
      menu: (target, event) => {
        const keyboard = !(event.clientX || event.clientY)
        const anchor = keyboard && event.currentTarget?.getBoundingClientRect()
        return ctx.contextMenus.open(target, anchor
          ? { x: Math.round(anchor.left + anchor.width / 2), y: Math.round(anchor.bottom) }
          : { x: event.clientX, y: event.clientY })
      },
      confirm: confirmChat,
      async create(workspaceId, requestedId) {
        if (!organization.getSnapshot().sessionInstructions[requestedId]?.permissions) throw new Error('The frozen Chat sandbox policy is missing.')
        const capability = await callPrismApi<{ available?: boolean; error?: string }>(`/prism-api/chat-permissions?sessionId=${encodeURIComponent(requestedId)}`)
        if (capability.available !== true) throw new Error(capability.error || 'Prism Chat permission initializer is unavailable.')
        const sessionId = await ctx.sessions.create({ workspaceId, sessionId: requestedId })
        if (sessionId !== requestedId) throw new Error('The host returned a different Chat session identity.')
        await confirmChat(sessionId)
        return sessionId
      },
    }
    scope.effect(() => () => organization.dispose(), 'Prism native organization settings')
    scope.slots.inject('sidebar.session.action', () => scope.slots.register({
      name: 'sidebar.session.action', id: 'prism-chat-and-partitions', order: 50, store,
      inject: actions => { syncActions(actions); return { actions: organizationActions, organization } },
    }, NativeOrganization))
  })
  let sidebarPreferenceCache: NativeSidebarPreferences | undefined
  const sidebarPreferences = {
    subscribe: listener => {
      const offForm = form.subscribe(listener)
      const offReadiness = settingsReadiness.subscribe(listener)
      return () => { offForm(); offReadiness() }
    },
    getSnapshot: () => {
      const values = settings.getSettings(), state = settingsReadiness.getSnapshot()
      const next: NativeSidebarPreferences = { sidePanelVerticalTabs: values.sidePanelVerticalTabs, hiddenDockTabs: values.hiddenDockTabs,
        sidePanelHoverExpand: values.sidePanelHoverExpand,
        writable: state.status === 'ready' && state.writable }
      const previous = sidebarPreferenceCache
      if (!previous || previous.sidePanelVerticalTabs !== next.sidePanelVerticalTabs || previous.hiddenDockTabs !== next.hiddenDockTabs
        || previous.sidePanelHoverExpand !== next.sidePanelHoverExpand || previous.writable !== next.writable) sidebarPreferenceCache = next
      return sidebarPreferenceCache!
    },
  }
  const sidebarLanguage = {
    getSnapshot: () => resolvePluginLocale(settings.getSettings().language),
    subscribe: listener => { const offForm = form.subscribe(listener), offLocale = locale.subscribe(listener); return () => { offForm(); offLocale() } },
  }
  ctx.inject(['sidebarRight'], scope => {
    const bridge = createNativeSidebarBridge(scope.sidebarRight)
    const sessionStatus = nativeSidebarStatusSource()
    scope.inject(['uiSession.sessionStatus'], native => {
      native.effect(() => sessionStatus.attach(native.uiSession.sessionStatus), 'Prism native tab status')
    })
    const navActions = { ...bridge.actions, sessionStatus,
      setHoverExpand: (value: 'on' | 'off') => requireSettingsWrite(() => settings.setField('sidePanelHoverExpand', value)),
      sessionList: {
        subscribe: (listener: () => void) => ctx.sessions.list.subscribe(listener),
        getSnapshot: () => ctx.sessions.list.getSnapshot(),
      },
    }
    scope.effect(() => () => bridge.dispose(), 'Prism native tab navigation')
    scope.inject(['webTerminals', 'connection'], native => {
      const connection = native.get('connection') as { generation: NativeTerminalTitleSource<string>['generation'] }
      bridge.setTerminalSource({ webTerminals: native.webTerminals, generation: connection.generation })
      native.effect(() => () => bridge.setTerminalSource(undefined), 'Prism native terminal titles')
    })
    return scope.slots.inject('conversation.session.header.utilities', () => {
      let remove: (() => void) | undefined
      const reconcile = () => {
        if (isSettingsReady() && settings.getSettings().enabled) remove ??= scope.slots.register({
          name: 'conversation.session.header.utilities', id: 'prism-native-tab-navigation', order: 80,
          inject: () => ({ hooks: { nativeSidebar: bridge.source, sidebarPreferences, language: sidebarLanguage }, actions: navActions }),
        }, NativeSidebar)
        else { remove?.(); remove = undefined }
      }
      const off = form.subscribe(reconcile)
      const offReadiness = settingsReadiness.subscribe(reconcile)
      reconcile()
      return () => { off(); offReadiness(); remove?.() }
    })
  })
  ctx.inject(['sidebarRight', 'sidebarRightTabs'], scope => scope.slots.inject('sidebar.right.tab.guide', () => {
    const getWebTerminals = () => scope.get('webTerminals')
    const shortcuts = scope.get('shortcuts')?.catalog
    let remove
    const reconcile = () => {
      // The guide is a native chain. Withdrawing our entry restores the owner's
      // provider cards, pin store and plugin actions without remounting the dock.
      const current = settings.getSettings()
      if (isSettingsReady() && current.enabled && current.nativeSidebarGuide !== 'on') remove ??= scope.slots.register({
        name: 'sidebar.right.tab.guide', id: 'prism-browser-start', select: () => ({}), locale: 'sidebarTerminal',
        inject: sessionId => ({
          sessionId, getWebTerminals,
          hooks: {
            guideEntries: { getSnapshot: () => scope.sidebarRightTabs.guide(), subscribe: listener => scope.sidebarRightTabs.subscribe(listener) },
            ...(shortcuts ? { shortcuts } : {}),
            language: sidebarLanguage,
            sidebarPreferences,
          },
          setHiddenDockTabs: value => requireSettingsWrite(() => settings.setField('hiddenDockTabs', value)),
          canBrowse: () => scope.sidebarRightTabs.get('browser') !== undefined,
          openExternal: url => window.open(url, '_blank', 'noopener,noreferrer'),
        }),
      }, NativeGuide)
      else { remove?.(); remove = undefined }
    }
    const off = form.subscribe(reconcile)
    const offReadiness = settingsReadiness.subscribe(reconcile)
    reconcile()
    return () => { off(); offReadiness(); remove?.() }
  }))
  ctx.inject(['modelDirectories'], scope => scope.slots.inject('conversation.input.model.options', () => scope.slots.register({
    name: 'conversation.input.model.options', id: 'prism-model-catalog', order: -100, store: modelStore,
    inject: (sessionId, actions) => {
      syncActions(actions)
      const directory = scope.modelDirectories.directoryFor(sessionId)
      return {
        hooks: { directory: directory.store },
        load: () => directory.load().catch(error => reportError(error)),
          select: selection => directory.select(selection),
      }
    },
  }, NativeModelOptions)))
  ctx.inject(['modelDirectories'], scope => {
    let picker: { open(): unknown; destroy(): void } | undefined
    let loading: Promise<void> | undefined
    let epoch = 0
    let pointerTimer: ReturnType<typeof setTimeout> | undefined
    let pointer: { x: number; y: number; target: HTMLElement } | undefined
    let suppressed: HTMLElement | undefined
    let alive = true
    const stop = () => { epoch++; picker?.destroy(); picker = undefined; clearTimeout(pointerTimer); pointer = undefined }
    const open = () => {
      const values = settings.getSettings()
      const sessionId = currentId()
      if (!alive || !values.enabled || values.periodicModelPicker === 'off' || !sessionId || ctx.sessions.subagentAddress(sessionId)) return
      if (picker) { picker.open(); return }
      if (loading) return
      const ticket = epoch
      const mode = values.periodicModelPicker
      const directory = scope.modelDirectories.directoryFor(sessionId)
      loading = Promise.all([directory.load(), loadModule(`@deepseek-ai/dsh-client-ui-prism/deferred/${mode === 'standard' ? 'periodic-2d' : 'periodic'}`)]).then(([, module]) => {
        if (!alive || epoch !== ticket || currentId() !== sessionId || !settings.getSettings().enabled || settings.getSettings().periodicModelPicker !== mode) return
        picker = module.create({ doc: document, win: window, sessionId,
          getLocale: () => resolvePluginLocale(settings.getSettings().language),
          getState: () => directory.store.getSnapshot(),
          select: selection => currentId() === sessionId ? directory.select(selection) : Promise.resolve({ ok: false, error: { message: 'The active session changed.' } }),
          onError: error => { reportError(error); ctx.contextMenus.notify(error instanceof Error ? error.message : String(error)) },
        })
        picker.open()
      }).catch(reportError).finally(() => { loading = undefined })
    }
    const cancelPointer = () => { clearTimeout(pointerTimer); pointer = undefined }
    const onPointerDown = event => {
      if (event.button !== 0 || settings.getSettings().periodicModelPicker === 'off') return
      const button = event.target.closest?.('[data-composer-card] button[aria-haspopup="menu"]')
      if (!button || button.disabled || !/选择模型|Select model/i.test(button.getAttribute('aria-label') ?? '')) return
      pointer = { x: event.clientX, y: event.clientY, target: button }
      pointerTimer = setTimeout(() => {
        if (!pointer || !pointer.target.isConnected) return
        suppressed = pointer.target
        pointer.target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
        open(); cancelPointer()
      }, 420)
    }
    const move = event => { if (pointer && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 12) cancelPointer() }
    const click = event => {
      if (suppressed && (event.target === suppressed || suppressed.contains(event.target))) { event.preventDefault(); event.stopImmediatePropagation() }
      suppressed = undefined
    }
    let pickerMode = settings.getSettings().periodicModelPicker
    const reconcile = () => {
      const values = settings.getSettings()
      if (!values.enabled || values.periodicModelPicker === 'off' || values.periodicModelPicker !== pickerMode) stop()
      pickerMode = values.periodicModelPicker
    }
    let routeSession = currentId()
    const offForm = form.subscribe(reconcile), offRoute = current.subscribe(() => {
      const next = currentId()
      // The native current store also emits model/effort changes within this chat.
      // Only navigation should tear down the open keyboard and its effort controls.
      if (next !== routeSession) { routeSession = next; stop() }
    })
    document.addEventListener('dsh:prism:open-periodic', open)
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('pointermove', move, true)
    document.addEventListener('pointerup', cancelPointer, true)
    document.addEventListener('pointercancel', cancelPointer, true)
    document.addEventListener('click', click, true)
    scope.effect(() => () => {
      alive = false; stop(); offForm(); offRoute()
      document.removeEventListener('dsh:prism:open-periodic', open)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('pointermove', move, true)
      document.removeEventListener('pointerup', cancelPointer, true)
      document.removeEventListener('pointercancel', cancelPointer, true)
      document.removeEventListener('click', click, true)
    }, 'Prism on-demand upstream model keyboard')
  })
  ctx.effect(() => ctx.contextMenus.register({
    id: 'prism.native-views', target: 'sessionHeader', order: 10,
    resolve: ({ sessionId }) => {
      if (!settings.getSettings().enabled || currentId() !== sessionId) return []
      return [...document.querySelectorAll('header [data-conversation-tabs] [role="tab"]')].map((tab, index) => ({
        id: `prism-view-${index}`, label: tab.textContent.trim(), separatorBefore: index === 0,
        run: () => { if (tab.isConnected && currentId() === sessionId) tab.click() },
      }))
    },
  }), 'Prism views in native session menu')
  slots.inject('conversation.input.dock', () => slots.register({ name: 'conversation.input.dock', id: 'prism-home', order: 0, store: homeStore,
    inject: (_sessionId, actions) => { syncActions(actions); return { hooks: { usage }, closeDashboard: () => requireSettingsWrite(() => settings.setField('homeLayout', 'classic')) } },
  }, NativeHome))
  slots.inject('shell.overlay', () => slots.register({ name: 'shell.overlay', id: 'prism-overlay', order: 10, store,
    inject: actions => { syncActions(actions); return { loadModule, onModuleError: reportError, onOmniReady: ready => handoff.setReady(ready) } },
  }, DeferredPrismOverlay))
  for (const seat of ['sidebar.brand.mark', 'conversation.hero.brand.mark']) slots.inject(seat, () => {
    let remove
    const reconcile = () => {
      if (isSettingsReady() && settings.getSettings().enabled) remove ??= slots.register({ name: seat, priority: -10, store,
        inject: actions => { syncActions(actions); return {} },
      }, NativeBrand)
      else { remove?.(); remove = undefined }
    }
    const off = form.subscribe(reconcile)
    const offReadiness = settingsReadiness.subscribe(reconcile)
    reconcile()
    return () => { off(); offReadiness(); remove?.() }
  })
}
