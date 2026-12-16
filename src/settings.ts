/** Prism edits use the installed Harness configuration form and its revision-fenced mutation queue. */
import {
  buildSanitizedConfigExport, DEFAULT_PRISM_SETTINGS, expandAliasPatch, normalizePrismSettings,
  SCENE_PRESETS, validateImportedConfigJson,
  type ExportedThoughtConfig, type PrismSettings, type PrismScenePresetId,
} from './theme/shared/schema.ts'

/** The native form operations consumed by the theme; persistence remains entirely Host-owned. */
export interface NativeForm {
  getSnapshot(): { status: 'loading' | 'ready' | 'unavailable'; value: unknown; writable: boolean; revision?: number }
  subscribe(listener: () => void): () => void
  mutate(ops: readonly { op: 'set'; path: string[]; value: unknown }[]): Promise<boolean>
}

/** Keep edits atomic and report Host refusals to the existing Prism controls. */
export class NativePrismSettings {
  constructor(readonly form: NativeForm, private readonly canWrite: () => boolean = () => true) {}

  getSettings(): PrismSettings {
    const value = this.form.getSnapshot().value
    return normalizePrismSettings(value !== null && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : undefined)
  }

  async patch(patch: Partial<PrismSettings>): Promise<void> {
    const snapshot = this.form.getSnapshot()
    if (snapshot.status !== 'ready' || !snapshot.writable || !this.canWrite()) {
      throw new Error('Prism settings are not writable in this Harness profile.')
    }
    const ops = Object.entries(expandAliasPatch(patch)).map(([key, value]) => ({ op: 'set' as const, path: [key], value }))
    if (!ops.length) return
    if (!await this.form.mutate(ops)) throw new Error('Harness did not accept the Prism settings change. Reload and retry.')
  }

  setField<K extends keyof PrismSettings>(key: K, value: PrismSettings[K]): Promise<void> {
    return this.patch({ [key]: value })
  }

  applyPreset(preset: PrismScenePresetId): Promise<void> { return this.patch(SCENE_PRESETS[preset]) }
  resetDefaults(): Promise<void> { return this.patch({ ...DEFAULT_PRISM_SETTINGS }) }

  exportConfig(thought?: ExportedThoughtConfig): string {
    return JSON.stringify(buildSanitizedConfigExport(this.getSettings(), thought ? { thought } : undefined), null, 2)
  }

  async importConfig(text: string) {
    const result = validateImportedConfigJson(text)
    if (result.ok) await this.patch(result.settings)
    return result
  }
}
