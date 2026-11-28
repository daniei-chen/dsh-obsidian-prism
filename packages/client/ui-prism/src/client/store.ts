/**
 * Reactive Prism client store (`defineStore`) and `SettingsScope` + memory-mode
 * persistence bridge. Ensures immediate reactivity (<10ms) and atomic batch
 * writes for Scene Presets, JSON import, and reset.
 */

import { defineStore, type EngineStoreHandle, type SettingsScope } from '@deepseek-ai/dsh-client-runtime/client'
import type { ConnectionHandle, SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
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
  /** Normalized 54-key Prism settings + `enabled`. */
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
}

type PrismStoreActions = {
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
 * `settings.general.item`, `sidebar.footer.action`, and `shell.overlay`.
 * @returns DSH engine store handle for Prism UI state.
 */
export function createPrismStore(): EngineStoreHandle<PrismStoreState, PrismStoreActions> {
  return defineStore({
    init: (): PrismStoreState => ({
      settings: { ...DEFAULT_PRISM_SETTINGS },
      localeCode: 'en',
      colorScheme: 'dark',
      osReducedMotion: false,
      mode: 'memory',
      revision: 0,
    }),
    actions: {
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
  private mode: 'host' | 'memory'
  private revision = 0
  private writeTail: Promise<void> = Promise.resolve()
  private pendingWrites = 0
  private pendingRevision: number | undefined
  private readonly listeners = new Set<(settings: PrismSettings) => void>()

  /**
   * @param scope - Settings scope bound to `ui-prism` (optional in pure tests).
   * @param getConnection - Optional getter returning the live ConnectionHandle for batch writes.
   * @param initial - Optional initial settings override.
   * @param onMutateSuccess - Optional callback invoked with host view after direct `settings.mutate`.
   */
  constructor(
    private readonly scope: SettingsScope<PrismSettings> | undefined,
    private readonly getConnection?: () => ConnectionHandle | undefined,
    initial?: Partial<PrismSettings>,
    private readonly onMutateSuccess?: (view: SettingsNamespaceView) => void,
  ) {
    this.mode = scope?.getSnapshot().mode ?? 'memory'
    if (initial !== undefined) {
      this.current = normalizePrismSettings(initial)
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
    if (this.pendingWrites > 0) return false
    if (snap.status !== 'ready' || snap.value === undefined) return false
    if (
      this.pendingRevision !== undefined
      && snap.revision !== undefined
      && snap.revision < this.pendingRevision
    ) {
      return false
    }
    if (
      this.pendingRevision !== undefined
      && snap.revision !== undefined
      && snap.revision >= this.pendingRevision
    ) {
      this.pendingRevision = undefined
    }
    const next = normalizePrismSettings(snap.value)
    this.current = next
    this.revision += 1
    this.notify()
    return true
  }

  /**
   * Update a single key (expanding any alias pair) and persist to Host if available.
   * @param key - Setting key.
   * @param value - New value.
   * @returns Promise settled once persistence completes (or immediately in memory mode).
   */
  setField<K extends keyof PrismSettings>(key: K, value: PrismSettings[K]): Promise<void> {
    const raw: Partial<PrismSettings> = {}
    raw[key] = value
    return this.applyPatch(expandAliasPatch(raw))
  }

  /**
   * Apply a multi-key patch (synchronizing aliases) and persist via serialized `settings.mutate` or `scope.set`.
   * @param patch - Partial Prism settings update.
   * @returns Promise settled when persistence finishes.
   */
  applyPatch(patch: Partial<PrismSettings>): Promise<void> {
    const expanded = expandAliasPatch(patch)
    const entries = Object.entries(expanded) as Array<[keyof PrismSettings, PrismSettings[keyof PrismSettings]]>
    if (entries.length === 0) return Promise.resolve()

    const next = normalizePrismSettings({ ...this.current, ...expanded })
    this.current = next
    this.revision += 1
    this.notify()

    const scope = this.scope
    if (scope === undefined) return Promise.resolve()
    const initialSnap = scope.getSnapshot()
    if (initialSnap.mode !== 'host' || !initialSnap.writable) return Promise.resolve()

    this.pendingWrites += 1
    const run = this.writeTail.then(async () => {
      try {
        await this.persistEntries(scope, entries, next)
      } finally {
        this.pendingWrites -= 1
      }
    })
    this.writeTail = run.catch(() => {})
    return run
  }

  private async persistEntries(
    scope: SettingsScope<PrismSettings>,
    entries: Array<[keyof PrismSettings, PrismSettings[keyof PrismSettings]]>,
    next: PrismSettings,
  ): Promise<void> {
    const snap = scope.getSnapshot()
    if (snap.mode !== 'host' || !snap.writable) {
      return
    }
    const conn = this.getConnection?.()
    const scopeRevision = snap.revision
    const pendingAhead = this.pendingRevision !== undefined
      && (scopeRevision === undefined || this.pendingRevision > scopeRevision)
    const expectedRevision = pendingAhead ? this.pendingRevision : scopeRevision
    const useMutate = (entries.length > 1 || pendingAhead) && conn !== undefined && expectedRevision !== undefined

    if (useMutate) {
      try {
        const res = await conn.api.settings.mutate({
          ns: PRISM_SETTINGS_NAMESPACE,
          ops: [{ op: 'set', path: [], value: next }],
          expectedRevision,
        })
        if (res.result.ok) {
          const view = (res.result as { value?: SettingsNamespaceView }).value
          if (view !== undefined && typeof view.revision === 'number') {
            this.pendingRevision = view.revision
            this.onMutateSuccess?.(view)
          }
          return
        }
      } catch {
        // Fall back to serialized scope.set writes on conflict or RPC mismatch.
      }
      this.pendingRevision = undefined
    }

    for (const [k, v] of entries) {
      await scope.set(k, v)
    }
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
