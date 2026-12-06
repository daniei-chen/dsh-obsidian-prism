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
  /** Effective color scheme (`'light' | 'dark'`). */
  colorScheme: 'light' | 'dark'
  /** Whether OS `prefers-reduced-motion: reduce` is active. */
  osReducedMotion: boolean
  batterySaving: boolean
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
    batterySaving?: boolean,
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
      batterySaving: false,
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
      syncEnvironment: (d, localeCode: PrismLocaleCode, colorScheme: 'light' | 'dark', osReducedMotion = false, batterySaving = false) => {
        d.localeCode = localeCode
        d.colorScheme = colorScheme
        d.osReducedMotion = osReducedMotion
        d.batterySaving = batterySaving
      },
    },
  })
}
