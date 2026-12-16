// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi / Obsidian Prism beta.10, wallpaper-settings-ui.js:295–309.
// Studio previews affect only the current renderer, never the service revision or the HUD.
import type { WallpaperControllerConfig } from './wallpaper-controller.ts'
import { WALLPAPER_RECIPE_DEFAULTS, WALLPAPER_SMART_PRESET } from '../../shared/wallpaper-recipes.ts'

const rendererKeys = { opacity: 'opacity', blurPx: 'blurPx', dimOverlay: 'dimOpacity', convOverlay: 'convOverlay' } as const
export type WallpaperVisualField = keyof typeof rendererKeys
export type WallpaperVisualPatch = Partial<Pick<WallpaperControllerConfig, typeof rendererKeys[WallpaperVisualField]>>
type State = Partial<WallpaperControllerConfig>

function artwork(state: State): string {
  return JSON.stringify([state.source, state.source === 'builtin' ? state.builtinId : state.mediaPath,
    state.steamSceneId || state.steamArtworkId || '', state.liveScene?.workshopId,
    state.liveScene?.id, state.liveScene?.switchSeq ?? 0])
}

/** A pending commit must not clear a newer gesture or replay its values over a different artwork. */
export function wallpaperVisualPreview(read: () => State | undefined, paint: (patch: WallpaperVisualPatch) => void) {
  const owners = new Map<WallpaperVisualField, { artwork: string; value: number }>()
  return {
    preview(field: WallpaperVisualField, value: number) {
      const state = read()
      if (!state?.enabled) return
      const owner = { artwork: artwork(state), value }
      owners.set(field, owner)
      const key = rendererKeys[field]
      paint({ [key]: value })
      return () => {
        if (owners.get(field) !== owner) return
        owners.delete(field)
        const current = read()
        if (!current?.enabled || artwork(current) !== owner.artwork) return
        const defaults = { opacity: WALLPAPER_RECIPE_DEFAULTS.opacity, blurPx: WALLPAPER_RECIPE_DEFAULTS.blurPx,
          dimOpacity: WALLPAPER_SMART_PRESET.dimOverlay, convOverlay: null }
        paint({ [key]: current[key] ?? defaults[key] })
      }
    },
    reapply(next: State) {
      if (!owners.size) return
      const identity = artwork(next)
      const patch: WallpaperVisualPatch = {}
      for (const [field, owner] of owners) {
        if (!next.enabled || identity !== owner.artwork) owners.delete(field)
        else patch[rendererKeys[field]] = owner.value
      }
      if (owners.size) paint(patch)
    },
  }
}
