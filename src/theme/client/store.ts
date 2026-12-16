/**
 * Native Prism UI state. Configuration persistence belongs to NativePrismSettings
 * and the existing Harness profile.
 */

import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-store'
import {
  DEFAULT_PRISM_SETTINGS,
  SCENE_PRESETS,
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
  /** Current Harness language, independent of a Prism-specific language override. */
  hostLocaleCode: PrismLocaleCode
  /** Effective color scheme (`'light' | 'dark'`). */
  colorScheme: 'light' | 'dark'
  /** Whether OS `prefers-reduced-motion: reduce` is active. */
  osReducedMotion: boolean
  batterySaving: boolean
  /** Persistence mode (`'host'` or `'memory'`). */
  mode: 'host' | 'memory'
  /** Readiness of the Host-owned settings namespace. Memory defaults are not user settings. */
  settingsStatus: 'loading' | 'ready' | 'unavailable' | 'error' | 'invalid'
  /** Whether Host writes are currently allowed for the confirmed settings snapshot. */
  settingsWritable: boolean
  /** Keep the distinction between initial loading and a failed refresh after a valid read. */
  settingsHasConfirmedValue: boolean
  /** Whether the readiness observer has a safe read path to retry now. */
  settingsRetryable: boolean
  /** Monotonic sync revision. */
  revision: number
  /** Service invalidation counter; never persisted as a theme preference. */
  serviceRevision: number
}

export interface PrismHostSnapshot {
  settings?: PrismSettings
  status: PrismStoreState['settingsStatus']
  writable: boolean
  retryable?: boolean
  revision: number
  hostLocaleCode: PrismLocaleCode
  colorScheme: 'light' | 'dark'
  osReducedMotion: boolean
  batterySaving: boolean
}

type PrismStoreActions = {
  syncHost: (draft: PrismStoreState, snapshot: PrismHostSnapshot) => void
  invalidateServices: (draft: PrismStoreState) => void
  syncSettings: (draft: PrismStoreState, settings: PrismSettings, mode: 'host' | 'memory', revision: number) => void
  syncSettingsStatus: (draft: PrismStoreState, status: PrismStoreState['settingsStatus'], writable: boolean, hasConfirmedValue: boolean, retryable?: boolean) => void
  syncEnvironment: (
    draft: PrismStoreState,
    localeCode: PrismLocaleCode,
    colorScheme: 'light' | 'dark',
    osReducedMotion?: boolean,
    batterySaving?: boolean,
    hostLocaleCode?: PrismLocaleCode,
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
export function createPrismStore(options: { settingsStatus?: PrismStoreState['settingsStatus']; hostLocaleCode?: PrismLocaleCode } = {}): EngineStoreHandle<PrismStoreState, PrismStoreActions> {
  return defineStore({
    init: (): PrismStoreState => ({
      // Slot mounting may precede the first Host settings response.
      settings: { ...DEFAULT_PRISM_SETTINGS, enabled: false },
      localeCode: options.hostLocaleCode ?? 'en',
      hostLocaleCode: options.hostLocaleCode ?? 'en',
      colorScheme: 'dark',
      osReducedMotion: false,
      batterySaving: false,
      mode: 'memory',
      settingsStatus: options.settingsStatus ?? 'loading',
      settingsWritable: false,
      settingsHasConfirmedValue: options.settingsStatus === 'ready',
      settingsRetryable: false,
      revision: 0,
      serviceRevision: 0,
    }),
    actions: {
      // A ready store must never expose the initial disabled placeholder.
      syncHost: (d, snapshot) => {
        const { settings, status, writable, hostLocaleCode } = snapshot
        d.settingsStatus = status
        d.settingsHasConfirmedValue = settings !== undefined
        d.settingsWritable = status === 'ready' && writable && settings !== undefined
        d.settingsRetryable = snapshot.retryable === true
        if (settings) {
          d.settings = settings
          d.mode = 'host'
        }
        d.revision = snapshot.revision
        d.hostLocaleCode = hostLocaleCode
        d.localeCode = resolvePrismLocale(settings?.language ?? 'auto', hostLocaleCode)
        d.colorScheme = snapshot.colorScheme
        d.osReducedMotion = snapshot.osReducedMotion
        d.batterySaving = snapshot.batterySaving
      },
      invalidateServices: (d) => { d.serviceRevision++ },
      syncSettings: (d, settings: PrismSettings, mode: 'host' | 'memory', revision: number) => {
        d.settings = settings
        d.mode = mode
        if (mode === 'host') d.settingsStatus = 'ready'
        d.revision = revision
      },
      syncSettingsStatus: (d, status, writable, hasConfirmedValue, retryable = status === 'error' || status === 'invalid') => {
        d.settingsStatus = status
        d.settingsWritable = status === 'ready' && writable
        d.settingsHasConfirmedValue = hasConfirmedValue
        d.settingsRetryable = retryable
      },
      syncEnvironment: (d, localeCode: PrismLocaleCode, colorScheme: 'light' | 'dark', osReducedMotion = false, batterySaving = false, hostLocaleCode = localeCode) => {
        d.localeCode = localeCode
        d.hostLocaleCode = hostLocaleCode
        d.colorScheme = colorScheme
        d.osReducedMotion = osReducedMotion
        d.batterySaving = batterySaving
      },
    },
  })
}
