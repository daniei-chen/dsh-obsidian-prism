/** Portable optical choices retained from upstream beta.10's Wallpaper Studio. */
export const WALLPAPER_OPTICS_DEFAULTS = Object.freeze({
  source: 'local' as 'local' | 'builtin',
  builtinId: 'obsidian-caustics' as 'obsidian-caustics' | 'daylight-blinds' | 'liquid-mica',
  stage: 'melt' as 'melt' | 'island' | 'aperture',
  directorMood: 'auto' as 'auto' | 'editorial' | 'focus' | 'immersive',
  focalMode: 'auto' as 'auto' | 'left' | 'center' | 'right',
  adaptiveTint: true as boolean,
  bottomAura: true as boolean,
  filmGrain: true as boolean,
  wcagLock: true as boolean,
  surfaceCohesion: 0.75 as number,
})

export type WallpaperOptics = { -readonly [K in keyof typeof WALLPAPER_OPTICS_DEFAULTS]: typeof WALLPAPER_OPTICS_DEFAULTS[K] }
export const WALLPAPER_OPTICS_KEYS = Object.keys(WALLPAPER_OPTICS_DEFAULTS) as Array<keyof WallpaperOptics>

/** Partial edits retain the last confirmed values; legacy local media keeps its existing source. */
export function normalizeWallpaperOptics(raw: Record<string, unknown>, fallback: Readonly<WallpaperOptics> = WALLPAPER_OPTICS_DEFAULTS): WallpaperOptics {
  const next = { ...fallback }
  const choices = {
    source: ['local', 'builtin'], builtinId: ['obsidian-caustics', 'daylight-blinds', 'liquid-mica'],
    stage: ['melt', 'island', 'aperture'], directorMood: ['auto', 'editorial', 'focus', 'immersive'], focalMode: ['auto', 'left', 'center', 'right'],
  }
  for (const key of Object.keys(choices) as Array<keyof typeof choices>) {
    const value = key === 'builtinId' && raw[key] === 'obsidian-facets' ? 'obsidian-caustics'
      : key === 'builtinId' && raw[key] === 'monolith-meridian' ? 'liquid-mica' : raw[key]
    if (typeof value === 'string' && choices[key].includes(value)) Object.assign(next, { [key]: value })
  }
  for (const key of ['adaptiveTint', 'bottomAura', 'filmGrain', 'wcagLock'] as const) {
    if (typeof raw[key] === 'boolean') next[key] = raw[key]
  }
  if (typeof raw.surfaceCohesion === 'number' && Number.isFinite(raw.surfaceCohesion)) {
    next.surfaceCohesion = Math.round(Math.min(1, Math.max(0, raw.surfaceCohesion)) * 100) / 100
  }
  return next
}
