/** Native configuration/lifetime bridge for the original beta.10 Fresnel HUD. */
import { createWallpaperHud } from './wallpaper-upstream/wallpaper-hud.cjs'
import { normalizeWallpaperOptics, WALLPAPER_OPTICS_DEFAULTS } from '../../shared/wallpaper-optics.ts'
import { computeWallpaperMediaKey, isWallpaperRecipeKey } from '../../shared/wallpaper-recipes.ts'
import { callPrismApi } from './prism-api.ts'
import type { PrismSettingsMutationLane } from './settings-mutation-lane.ts'
import { WALLPAPER_COMPARE_CLOSE, WALLPAPER_COMPARE_STATE, WALLPAPER_COMPARE_TOGGLE } from './wallpaper-comparison.ts'
import { wallpaperOpticalPresetPatch } from '../../shared/wallpaper-optical-presets.ts'

type Config = Record<string, unknown>
type WallpaperCommand = { command?: string; preset?: string; index?: number }
const THEME_EDIT_PREPARE_MS = 15_000
export interface WallpaperHudOptions {
  doc: Document
  win: Window
  lane: PrismSettingsMutationLane
  initial?: Config
  confirm: (state: Config) => void
  preview: (state: Config) => void
  errorText: () => string
  locale?: string
  openStudio?: () => void | Promise<void>
}

/** Accepted writes survive closing the toolbar; plugin disposal owns cancellation. */
export class WallpaperHudController {
  private confirmed: Config
  private preview: Config
  private destroyed = false
  private readonly lifetime = new AbortController()
  private editSequence = 0
  private pending = new Map<number, Config>()
  private peek = false
  private listeners = new Set<(state: Config) => void>()
  private readonly hud: ReturnType<typeof createWallpaperHud>

  constructor(private readonly options: WallpaperHudOptions) {
    this.confirmed = { ...options.initial }
    this.preview = { ...this.confirmed }
    this.hud = createWallpaperHud({ window: options.win, document: options.doc,
      locale: options.locale, openStudio: options.openStudio, errorText: options.errorText,
      supportedFeatures: ['brandResonance', 'ambilight', 'homePlaque', 'depthSandwich'], client: {
      getState: () => this.getState(),
      subscribe: (listener: (state: Config) => void) => { this.listeners.add(listener); return () => this.listeners.delete(listener) },
      previewVisualVars: (slot: Config) => this.previewPatch(this.translate({ slots: { dark: slot } })),
      previewEnabled: (enabled: boolean) => this.previewPatch({ enabled }),
      applyConfig: () => this.notify(),
      setPeek: (active: boolean) => this.setPeek(active),
      toggleCompare: (label: string) => options.win.dispatchEvent(new CustomEvent(WALLPAPER_COMPARE_TOGGLE, { detail: label })),
      closeCompare: () => options.win.dispatchEvent(new CustomEvent(WALLPAPER_COMPARE_CLOSE)),
      handleCommand: (command: WallpaperCommand) => this.handleCommand(command),
      bridge: { isOnline: () => !this.destroyed, setConfig: (payload: Config) => {
        const patch = this.translate(payload)
        if (!Object.hasOwn(payload, 'resetRecipeKey')) return this.persist(patch)
        if (!isWallpaperRecipeKey(payload.resetRecipeKey)) return Promise.resolve({ ok: false, error: options.errorText() })
        this.previewPatch(patch)
        return this.persist(patch, undefined, undefined, payload.resetRecipeKey)
      } },
    } })
    options.win.addEventListener('dsh:prism:wallpaper-curator', this.telemetry)
    options.win.addEventListener(WALLPAPER_COMPARE_STATE, this.telemetry)
  }

  private getState(): Config {
    const optics = normalizeWallpaperOptics(this.preview)
    let palette: number[][] = []
    let curator: Config = {}
    try { palette = JSON.parse(this.options.doc.querySelector<HTMLElement>('#ag-prism-wallpaper-root')?.dataset.prismWallpaperPalette ?? '[]') } catch {}
    try { curator = JSON.parse(this.options.doc.querySelector<HTMLElement>('#ag-prism-wallpaper-root')?.dataset.prismWallpaperCurator ?? '{}') } catch {}
    const slot = { source: { kind: optics.source, builtinId: optics.builtinId, path: this.preview.mediaPath },
      stage: optics.stage, directorMood: optics.directorMood, preset: optics.preset, exposure: this.preview.opacity ?? 0.28, blurPx: this.preview.blurPx ?? 4,
      advanced: { focalMode: optics.focalMode, selectedSwatchIndex: optics.selectedSwatchIndex, brandResonance: optics.brandResonance,
        ambilight: optics.ambilight, homePlaque: optics.homePlaque, depthSandwich: optics.depthSandwich } }
    return { enabled: this.preview.enabled === true, activeSlotKey: 'dark', activeSlot: slot, slots: { dark: slot },
      swatches: palette.map(rgb => ({ rgb })), curator, peekActive: this.peek,
      compareReady: Boolean(this.options.doc.querySelector('#ag-prism-wallpaper-root[data-prism-wallpaper-compare-ready]')),
      compareActive: this.options.doc.documentElement.hasAttribute('data-ag-prism-wp-split') }
  }

  private translate(payload: Config): Config {
    const slots = payload.slots as Record<string, Config> | undefined
    const slot = payload.nativeSlotPatch as Config | undefined ?? slots?.dark ?? slots?.light ?? {}
    const advanced = slot.advanced as Config | undefined
    return {
      ...(typeof payload.enabled === 'boolean' ? { enabled: payload.enabled } : {}),
      ...(slot.stage !== undefined ? { stage: slot.stage } : {}),
      ...(slot.directorMood !== undefined ? { directorMood: slot.directorMood } : {}),
      ...(slot.preset !== undefined ? { preset: slot.preset } : {}),
      ...(slot.exposure !== undefined ? { opacity: slot.exposure } : {}),
      ...(slot.blurPx !== undefined ? { blurPx: slot.blurPx } : {}),
      ...(advanced?.focalMode !== undefined ? { focalMode: advanced.focalMode } : {}),
      ...(advanced?.selectedSwatchIndex !== undefined ? { selectedSwatchIndex: advanced.selectedSwatchIndex } : {}),
      ...(typeof advanced?.brandResonance === 'boolean' ? { brandResonance: advanced.brandResonance } : {}),
      ...(typeof advanced?.ambilight === 'boolean' ? { ambilight: advanced.ambilight } : {}),
      ...(typeof advanced?.homePlaque === 'boolean' ? { homePlaque: advanced.homePlaque } : {}),
      ...(advanced?.depthSandwich === 'off' || advanced?.depthSandwich === 'auto' ? { depthSandwich: advanced.depthSandwich } : {}),
    }
  }

  handleCommand(command: WallpaperCommand): Config | Promise<Config> {
    if (this.destroyed) return { ok: false }
    if (command.command === 'reset-curator') {
      const optics = normalizeWallpaperOptics(this.preview)
      const mediaPath = typeof this.preview.mediaPath === 'string' ? this.preview.mediaPath : undefined
      const steamSceneId = typeof this.preview.steamSceneId === 'string' ? this.preview.steamSceneId : undefined
      const steamArtworkId = typeof this.preview.steamArtworkId === 'string' ? this.preview.steamArtworkId : undefined
      const mediaKey = computeWallpaperMediaKey({ source: optics.source, builtinId: optics.builtinId, mediaPath, steamSceneId, steamArtworkId })
      const snapshot = this.getState().curator as Config
      const curator = snapshot.mediaKey === mediaKey ? snapshot : {}
      const stage = optics.source === 'builtin' ? 'melt' : curator.recommendedStage ?? 'melt'
      const exposure = curator.recommendedExposure ?? 0.28
      const focalMode = curator.recommendedFocal ?? 'auto'
      return { mediaKey, stage, exposure, focalMode }
    }
    if (command.command === 'select-swatch') {
      this.previewPatch({ selectedSwatchIndex: command.index })
      return { ok: true, index: command.index }
    }
    if (command.command === 'apply-preset') {
      if (typeof command.preset !== 'string' || !wallpaperOpticalPresetPatch(command.preset)) {
        return { ok: false, code: 'unknown-preset' }
      }
      return this.applyPreset(command.preset)
    }
    return { ok: false, code: 'unknown-command' }
  }

  private previewPatch(patch: Config): void {
    if (this.destroyed) return
    this.preview = { ...this.preview, ...patch }
    this.options.preview(this.preview)
    this.notify()
  }

  configure(state: Config): void {
    if (this.destroyed) return
    this.confirmed = { ...this.confirmed, ...state }
    this.preview = { ...this.confirmed }
    for (const patch of this.pending.values()) Object.assign(this.preview, patch)
    if (this.pending.size) this.options.preview(this.preview)
    this.notify()
  }

  private notify(): void { for (const listener of this.listeners) listener(this.getState()) }

  private async persist(patch: Config, expectedRevision?: string, beginWrite = () => true, resetRecipeKey?: string): Promise<Config> {
    const { lane, doc } = this.options
    const baseline = lane.revisions.captureServiceRevision('wallpaper')
    const edit = ++this.editSequence
    if (expectedRevision === undefined) this.pending.set(edit, patch)
    const mutationId = this.options.win.crypto.randomUUID()
    let result: Config = { ok: false }
    let conflict = false
    try {
      await lane.run(async signal => {
        if (!beginWrite()) return
        const rebased = lane.revisions.beginServiceWrite('wallpaper', baseline)
        const response = await callPrismApi<Config>('/prism-api/wallpaper/rpc', { doc, signal,
          body: { action: 'set-config', params: { ...patch, mutationId, expectedRevision: expectedRevision ?? rebased,
            ...(resetRecipeKey === undefined ? {} : { resetRecipeKey, resetSlotValues: patch }) } } })
        if (signal.aborted) return
        if (response.ok !== true) {
          if (response.code === 'settings-conflict') {
            conflict = true
            lane.revisions.conflictServiceWrite('wallpaper', response.revision as string)
            this.configure(response); this.options.confirm(response)
          }
          throw new Error(this.options.errorText())
        }
        lane.revisions.commitServiceWrite('wallpaper', response.revision as string)
        this.pending.delete(edit)
        this.configure(response)
        this.options.confirm(response)
        result = { ok: true, config: this.getState(), revision: response.revision }
      }, ['wallpaper'])
    } catch (error) {
      this.pending.delete(edit)
      // The conflict response already supplied the current state. A guarded
      // theme edit has no optimistic preview to roll back or retry.
      if (expectedRevision !== undefined && conflict) return result
      // A lost response may follow a durable write. Re-read before restoring the visible state.
      await lane.run(async signal => {
        try {
          const read = lane.revisions.beginServiceRead('wallpaper')
          const state = await callPrismApi<Config>('/prism-api/wallpaper/rpc', { doc, signal, body: { action: 'get-config' } })
          if (signal.aborted || state.ok !== true) return
          const owned = state.lastMutationId === mutationId
          if (lane.revisions.acceptServiceRead('wallpaper', read, state.revision as string, owned)) {
            this.configure(state); this.options.confirm(state)
            if (owned) result = { ok: true, config: this.getState(), revision: state.revision }
          }
        } catch { /* The last confirmed state remains available for rollback. */ }
      })
      if (result.ok !== true && !this.destroyed) {
        this.preview = { ...this.confirmed }
        for (const pending of this.pending.values()) Object.assign(this.preview, pending)
        this.options.preview(this.preview)
        this.notify()
        if (expectedRevision !== undefined) throw error
        result = { ok: false, error: this.options.errorText() }
      }
    }
    this.pending.delete(edit)
    return result
  }

  private async refresh(preparation?: AbortSignal): Promise<void> {
    const { lane, doc } = this.options
    await lane.run(async lifetime => {
      const signal = preparation ? AbortSignal.any([lifetime, preparation]) : lifetime
      if (signal.aborted) return
      const read = lane.revisions.beginServiceRead('wallpaper')
      const state = await callPrismApi<Config>('/prism-api/wallpaper/rpc', { doc, signal, body: { action: 'get-config' } })
      if (this.destroyed || signal.aborted) return
      if (state.ok !== true) throw new Error(this.options.errorText())
      if (lane.revisions.acceptServiceRead('wallpaper', read, state.revision as string)) {
        this.configure({ ...WALLPAPER_OPTICS_DEFAULTS, ...state })
        this.options.confirm(state)
      }
    })
  }

  async open(): Promise<void> { await this.refresh(); if (!this.destroyed) this.hud.open() }

  setLocale(locale: string): void { this.hud.setLocale(locale) }

  /** Plaque actions use the same revision lane and recovery as visible HUD controls. */
  async edit(patch: Config): Promise<Config> {
    await this.refresh()
    if (this.destroyed) return { ok: false }
    this.previewPatch(patch)
    return this.persist(patch)
  }

  /** Apply the original runtime preset tuple through the guarded native write.
   * This is separate from recipe-store presets, which only seed artwork edits. */
  async applyPreset(preset: string): Promise<Config> {
    const patch = wallpaperOpticalPresetPatch(preset)
    if (!patch) return { ok: false, code: 'unknown-preset' }
    return await this.edit(patch)
  }

  /** Theme actions apply only to the exact wallpaper state that authorized them. */
  async editIf(build: (state: Config) => Config | undefined, stillWanted: () => boolean): Promise<string | undefined> {
    if (this.destroyed || !stillWanted()) return undefined
    // Bound both queue waits and the read. Once dispatched, a write may already
    // be durable, so it must keep its original receipt and reconciliation path.
    const deadline = new AbortController()
    const signal = AbortSignal.any([this.lifetime.signal, deadline.signal])
    const stop = Promise.withResolvers<never>()
    const cancelDeadline = () => stop.reject(deadline.signal.reason)
    const cancelLifetime = () => stop.reject(this.lifetime.signal.reason)
    deadline.signal.addEventListener('abort', cancelDeadline, { once: true })
    this.lifetime.signal.addEventListener('abort', cancelLifetime, { once: true })
    const timer = setTimeout(() => deadline.abort(new DOMException(this.options.errorText(), 'TimeoutError')), THEME_EDIT_PREPARE_MS)
    const beginWrite = () => {
      clearTimeout(timer)
      deadline.signal.removeEventListener('abort', cancelDeadline)
      return !signal.aborted && stillWanted()
    }
    try {
      await Promise.race([this.refresh(signal), stop.promise])
      if (signal.aborted || !stillWanted()) return undefined
      const revision = this.confirmed.revision
      const patch = build(this.confirmed)
      if (typeof revision !== 'string' || !revision || !patch) return undefined
      const result = await Promise.race([this.persist(patch, revision, beginWrite), stop.promise])
      return result.ok === true && typeof result.revision === 'string' ? result.revision : undefined
    } catch (error) {
      if (this.lifetime.signal.aborted) return undefined
      throw error
    } finally {
      clearTimeout(timer)
      deadline.signal.removeEventListener('abort', cancelDeadline)
      this.lifetime.signal.removeEventListener('abort', cancelLifetime)
    }
  }

  private readonly telemetry = (): void => this.notify()
  private setPeek(active: boolean): void {
    if (this.peek === (active && !this.destroyed)) return
    this.peek = active && !this.destroyed
    this.options.win.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-peek', { detail: this.peek }))
    this.notify()
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.lifetime.abort()
    this.hud.destroy()
    this.setPeek(false)
    this.options.win.removeEventListener('dsh:prism:wallpaper-curator', this.telemetry)
    this.options.win.removeEventListener(WALLPAPER_COMPARE_STATE, this.telemetry)
    this.listeners.clear()
  }
}
