/** Deferred wallpaper factory, owned by the Prism plugin lifetime. */
import { WallpaperController, type WallpaperControllerConfig } from '../runtime/wallpaper-controller.ts'
import { WallpaperHudController, type WallpaperHudOptions } from '../runtime/wallpaper-hud.ts'

/**
 * Create the enabled wallpaper after module arrival.
 * @param config - Confirmed host settings and selected media.
 * @returns The controller owned by the requesting engine group.
 */
export function create(config: WallpaperControllerConfig): WallpaperController {
  return new WallpaperController(config)
}

/** The toolbar shares the wallpaper chunk and outlives wallpaper power changes. */
export function createHud(options: WallpaperHudOptions): WallpaperHudController { return new WallpaperHudController(options) }
