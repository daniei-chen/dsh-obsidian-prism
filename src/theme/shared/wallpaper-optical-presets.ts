// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi / Obsidian Prism 1.0.9-beta.10, commit
// 6a8919dd41ee5db907692d79cbf7094f18787456, vendor/wallpaper/optics-color.js.
// Native projection of wallpaper-runtime.js apply-preset: exposure -> opacity.
// Keep the small data table separate from the deferred optical math. These are
// runtime tuples, not recipe-store.mjs PRESET_PROFILES. Persist the upstream
// zonal values for config compatibility; beta.10's vars-applier has no active
// consumer for them, so they are not advertised as visual controls.
export const WALLPAPER_OPTICAL_PRESETS = Object.freeze({
  focus: Object.freeze({ preset: 'focus', opacity: 0.22, blurPx: 0, dimOverlay: 0.56, zonalReadingMask: 0.94, zonalSidebarTrans: 0.44 }),
  balanced: Object.freeze({ preset: 'balanced', opacity: 0.40, blurPx: 0, dimOverlay: 0.42, zonalReadingMask: 0.90, zonalSidebarTrans: 0.64 }),
  airy: Object.freeze({ preset: 'airy', opacity: 0.62, blurPx: 0, dimOverlay: 0.26, zonalReadingMask: 0.86, zonalSidebarTrans: 0.78 }),
})

export type WallpaperOpticalPreset = keyof typeof WALLPAPER_OPTICAL_PRESETS
export type WallpaperOpticalVisual = { opacity: number; blurPx: number; dimOverlay: number }

export function matchingWallpaperOpticalPreset(visual: WallpaperOpticalVisual): WallpaperOpticalPreset | undefined {
  return (Object.keys(WALLPAPER_OPTICAL_PRESETS) as WallpaperOpticalPreset[]).find(key => {
    const preset = WALLPAPER_OPTICAL_PRESETS[key]
    return visual.opacity === preset.opacity && visual.blurPx === preset.blurPx && visual.dimOverlay === preset.dimOverlay
  })
}

export function wallpaperOpticalPresetPatch(preset: string) {
  return Object.hasOwn(WALLPAPER_OPTICAL_PRESETS, preset)
    ? { ...WALLPAPER_OPTICAL_PRESETS[preset as WallpaperOpticalPreset] }
    : undefined
}
