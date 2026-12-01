/**
 * Reactive Prism client store (`defineStore`) and `SettingsScope` + memory-mode
 * persistence bridge. Native Host writes submit only the edited fields in one
 * mutation; optimistic edits remain separate from acknowledged Host state.
 */

import { defineStore, type EngineStoreHandle, type SettingsScope } from '@deepseek-ai/dsh-client-runtime/client'
import type { ConnectionHandle, SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import type { SettingsRegistrationId } from '@deepseek-ai/dsh-settings/types'
import {
  buildSanitizedConfigExport,
  DEFAULT_PRISM_SETTINGS,
  expandAliasPatch,
  normalizePrismSettings,
  PRISM_SETTINGS_NAMESPACE,
  SCENE_PRESETS,
  validateImportedConfigJson,
  type ConfigImportResult,
  type ExportedThoughtConfig,
  type PrismScenePresetId,
  type PrismSettings,
} from '../shared/schema.ts'
import { resolvePrismLocale, type PrismLocaleCode } from '../shared/i18n.ts'

/** Reactive state held by the Prism UI store. */
export interface PrismStoreState {
  /** Normalized supported Prism visual settings. */
  settings: PrismSettings
  /** Resolved concrete 9-language locale code. */
  localeCode: PrismLocaleCode
  /** Effective color scheme (`'light' | 'dark'`). */
  colorScheme: 'light' | 'dark'
  /** Whether OS `prefers-reduced-motion: reduce` is active. */
  osReducedMotion: boolean
  /** Persistence mode (`'host'` or `'memory'`). */
  mode: 'host' | 'memory'
  /** Monotonic sync revision. */
  revision: number
  /** Service invalidation counter; never persisted as a theme preference. */
  serviceRevision: number
}

type PrismStoreActions = {
  invalidateServices: (draft: PrismStoreState) => void
  syncSettings: (draft: PrismStoreState, settings: PrismSettings, mode: 'host' | 'memory', revision: number) => void
  syncEnvironment: (
    draft: PrismStoreState,
    localeCode: PrismLocaleCode,
    colorScheme: 'light' | 'dark',
    osReducedMotion?: boolean,
  ) => void
}

/**
 * Check whether current Prism settings match all keys of a Scene Preset (`ultra`, `focus`, `eco`).
 * @param settings - Current normalized Prism settings.
 * @param presetId - Scene preset identifier.
 * @returns `true` if every preset key matches `settings`.
 */
export function isScenePresetActive(settings: PrismSettings, presetId: PrismScenePresetId): boolean {
  const spec = SCENE_PRESETS[presetId]
  for (const [key, expected] of Object.entries(spec)) {
    if (settings[key as keyof PrismSettings] !== expected) return false
  }
  return true
}

/**
 * Create the Prism slot store factory consumed by `settings.section`,
 * `settings.general.item`, and `shell.overlay`. Stores remain inactive until
 * the apply owner synchronizes resolved settings or explicit local defaults.
 * @returns DSH engine store handle for inactive Prism UI state.
 */
export function createPrismStore(): EngineStoreHandle<PrismStoreState, PrismStoreActions> {
  return defineStore({
    init: (): PrismStoreState => ({
      // Slot mounting may precede the first Host settings response.
      settings: { ...DEFAULT_PRISM_SETTINGS, enabled: false },
      localeCode: 'en',
      colorScheme: 'dark',
      osReducedMotion: false,
      mode: 'memory',
      revision: 0,
      serviceRevision: 0,
    }),
    actions: {
      invalidateServices: (d) => { d.serviceRevision++ },
      syncSettings: (d, settings: PrismSettings, mode: 'host' | 'memory', revision: number) => {
        d.settings = settings
        d.mode = mode
        d.revision = revision
      },
      syncEnvironment: (d, localeCode: PrismLocaleCode, colorScheme: 'light' | 'dark', osReducedMotion = false) => {
        d.localeCode = localeCode
        d.colorScheme = colorScheme
        d.osReducedMotion = osReducedMotion
      },
    },
  })
}

/** Persistence and mutation controller shared across Prism client modules. */
export class PrismSettingsController {
  private current: PrismSettings = { ...DEFAULT_PRISM_SETTINGS }
  private confirmed: PrismSettings = this.current
  private mode: 'host' | 'memory'
  private revision = 0
  private writeTail: Promise<void> = Promise.resolve()
  private nextWrite = 0
  private readonly pending = new Map<number, {
    patch: Partial<PrismSettings>
    registrationId: SettingsRegistrationId | undefined
  }>()
  private pendingRevision: { registrationId: SettingsRegistrationId; revision: number } | undefined
  private readonly listeners = new Set<(settings: PrismSettings) => void>()

  /**
   * @param scope - Settings scope bound to `ui-prism` (optional in pure tests).
   * @param getConnection - Optional getter returning the live ConnectionHandle for atomic field mutations.
   * @param initial - Optional initial settings override.
   * @param onMutateSuccess - Optional callback invoked with a direct mutation view not superseded by the current scope.
   * @param refreshSettings - Optional shared-mirror refresh awaited after a failed or unconfirmed save, before queued edits resume.
   */
  constructor(
    private readonly scope: SettingsScope<PrismSettings> | undefined,
    private readonly getConnection?: () => ConnectionHandle | undefined,
    initial?: Partial<PrismSettings>,
    private readonly onMutateSuccess?: (view: SettingsNamespaceView, origin: SettingsRegistrationId) => void,
    private readonly refreshSettings?: () => Promise<void>,
  ) {
    this.mode = scope?.getSnapshot().mode ?? 'memory'
    if (initial !== undefined) {
      this.current = normalizePrismSettings(initial)
      this.confirmed = this.current
    }
    this.adoptFromScope()
  }

  /**
   * Read the current normalized Prism settings.
   * @returns Current normalized settings snapshot.
   */
  getSettings(): PrismSettings {
    return this.current
  }

  /**
   * Read the active persistence mode (`'host'` or `'memory'`).
   * @returns Active persistence mode.
   */
  getMode(): 'host' | 'memory' {
    return this.mode
  }

  /**
   * Read the monotonic controller revision.
   * @returns Current revision counter.
   */
  getRevision(): number {
    return this.revision
  }

  /**
   * Subscribe to local settings updates.
   * @param listener - Callback invoked on every settings change.
   * @returns Unsubscribe disposer.
   */
  subscribe(listener: (settings: PrismSettings) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /**
   * Adopt the latest snapshot from `SettingsScope` when host mode has a value.
   * @returns Whether the settings changed.
   */
  adoptFromScope(): boolean {
    if (this.scope === undefined) return false
    const snap = this.scope.getSnapshot()
    this.mode = snap.mode
    if (snap.status !== 'ready' || snap.value === undefined) return false
    if (this.pendingRevision !== undefined && this.pendingRevision.registrationId !== snap.registrationId) {
      this.pendingRevision = undefined
    }
    if (
      this.pendingRevision !== undefined
      && (snap.revision === undefined || snap.revision < this.pendingRevision.revision)
    ) {
      return false
    }
    if (
      this.pendingRevision !== undefined
      && snap.revision !== undefined
      && snap.revision >= this.pendingRevision.revision
    ) {
      this.pendingRevision = undefined
    }
    this.confirmed = normalizePrismSettings(snap.value)
    this.publishPending()
    return true
  }

  /**
   * Update a single key (expanding any alias pair) and persist to Host if available.
   * @param key - Setting key.
   * @param value - New value.
   * @returns Promise resolving after confirmation, rejecting on failed or unconfirmed Host persistence; memory mode settles locally.
   */
  setField<K extends keyof PrismSettings>(key: K, value: PrismSettings[K]): Promise<void> {
    const raw: Partial<PrismSettings> = {}
    raw[key] = value
    return this.applyPatch(expandAliasPatch(raw))
  }

  /**
   * Apply a multi-key patch, synchronizing aliases. Native Host connections persist
   * the edited fields atomically; scope-only callers verify each fallback write.
   * @param patch - Partial Prism settings update.
   * @returns Promise resolving after confirmation, rejecting on failed or unconfirmed Host persistence.
   */
  applyPatch(patch: Partial<PrismSettings>): Promise<void> {
    const expanded = expandAliasPatch(patch)
    const entries = Object.entries(expanded) as Array<[keyof PrismSettings, PrismSettings[keyof PrismSettings]]>
    if (entries.length === 0) return Promise.resolve()

    const scope = this.scope
    if (scope === undefined || scope.getSnapshot().mode === 'memory') {
      this.confirmed = normalizePrismSettings({ ...this.current, ...expanded })
      this.publishPending()
      return Promise.resolve()
    }

    const write = ++this.nextWrite
    const origin = scope.getSnapshot().registrationId
    this.pending.set(write, { patch: expanded, registrationId: origin })
    this.publishPending()
    const run = this.writeTail.then(async () => {
      try {
        await this.persistEntries(scope, entries, origin)
      } catch (error) {
        try { await this.refreshSettings?.() } catch {
          // Recovery cannot replace the save error or establish a successful write.
        }
        throw error
      } finally {
        this.pending.delete(write)
        if (!this.adoptFromScope()) this.publishPending()
      }
    })
    this.writeTail = run.catch(() => {})
    return run
  }

  private async persistEntries(
    scope: SettingsScope<PrismSettings>,
    entries: Array<[keyof PrismSettings, PrismSettings[keyof PrismSettings]]>,
    submittedRegistration: SettingsRegistrationId | undefined,
  ): Promise<void> {
    const snap = scope.getSnapshot()
    if (snap.mode !== 'host' || !snap.writable) throw new Error('Prism settings are not writable. Reload settings and retry.')
    const origin = submittedRegistration
    if (origin === undefined || snap.registrationId !== origin) {
      throw new Error('Prism settings registration changed. Reload settings and retry.')
    }
    const conn = this.getConnection?.()
    const scopeRevision = snap.revision
    const pendingAhead = this.pendingRevision !== undefined
      && this.pendingRevision.registrationId === origin
      && (scopeRevision === undefined || this.pendingRevision.revision > scopeRevision)
    const expectedRevision = pendingAhead ? this.pendingRevision?.revision : scopeRevision
    if (conn !== undefined) {
      const res = await conn.api.settings.mutate({
        ns: PRISM_SETTINGS_NAMESPACE,
        expectedRegistrationId: origin,
        ops: entries.map(([key, value]) => ({ op: 'set', path: [key], value })),
        ...(expectedRevision !== undefined ? { expectedRevision } : {}),
      })
      if (!res.result.ok) throw new Error(res.result.error.message)
      const view = res.result.value
      if (view.registrationId !== origin) {
        throw new Error('Prism settings response did not confirm the saved registration. Reload settings and retry.')
      }
      if (typeof view.value !== 'object' || view.value === null || Array.isArray(view.value)) {
        throw new Error('Prism settings response did not confirm the saved fields. Reload settings and retry.')
      }
      const acknowledged = normalizePrismSettings(view.value)
      if (entries.some(([key, value]) => acknowledged[key] !== value)) {
        throw new Error('Prism settings response did not confirm the saved fields. Reload settings and retry.')
      }
      const currentScope = scope.getSnapshot()
      const superseded = currentScope.registrationId !== origin
        || (currentScope.revision !== undefined && currentScope.revision > view.revision)
      if (!superseded) {
        this.confirmed = acknowledged
        this.pendingRevision = { registrationId: origin, revision: view.revision }
        this.onMutateSuccess?.(view, origin)
      }
      return
    }

    for (const [k, v] of entries) {
      await scope.set(k, v)
      const committed = scope.getSnapshot()
      if (committed.status !== 'ready' || committed.registrationId !== origin || committed.value?.[k] !== v) {
        throw new Error('Prism settings were not saved. Reload settings and retry.')
      }
      this.confirmed = normalizePrismSettings(committed.value)
    }
  }

  private publishPending(): void {
    let next = this.confirmed
    const registrationId = this.scope?.getSnapshot().registrationId
    for (const pending of this.pending.values()) {
      if (pending.registrationId === registrationId) next = { ...next, ...pending.patch }
    }
    this.current = normalizePrismSettings(next)
    this.revision += 1
    this.notify()
  }

  /**
   * Apply one of the 3 Scene Presets (`ultra`, `focus`, `eco`).
   * @param presetId - Scene preset identifier.
   * @returns Promise settled when persistence finishes.
   */
  applyScenePreset(presetId: PrismScenePresetId): Promise<void> {
    return this.applyPatch(SCENE_PRESETS[presetId])
  }

  /**
   * Reset all Prism settings back to defaults.
   * @returns Promise settled when persistence finishes.
   */
  resetToDefaults(): Promise<void> {
    return this.applyPatch({ ...DEFAULT_PRISM_SETTINGS })
  }

  /**
   * Validate and import a JSON config payload (sanitized & prototype-pollution guarded).
   * @param jsonText - Raw JSON payload.
   * @returns Validation result; persists accepted settings if `ok: true`.
   */
  async importConfigJson(jsonText: string): Promise<ConfigImportResult> {
    const result = validateImportedConfigJson(jsonText)
    if (!result.ok) return result
    await this.applyPatch(result.settings)
    return result
  }

  /**
   * Export current Prism settings as a sanitized JSON string with secrets redacted.
   * @param thought - Optional sanitized thought profiles block.
   * @returns Formatted JSON export string.
   */
  exportConfigJson(thought?: ExportedThoughtConfig): string {
    return JSON.stringify(
      buildSanitizedConfigExport(
        this.current,
        thought !== undefined ? { thought } : undefined,
      ),
      null,
      2,
    )
  }

  /**
   * Resolve the concrete 9-language Prism locale for current settings and host locale.
   * @param hostLocale - Host locale string (e.g. `'zh'` or `'en'`).
   * @returns Resolved Prism locale code.
   */
  resolveLocale(hostLocale?: string): PrismLocaleCode {
    return resolvePrismLocale(this.current.language, hostLocale)
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener(this.current)
    }
  }
}
