/** Portable optical choices retained from upstream beta.10's Wallpaper Studio. */
export const WALLPAPER_OPTICS_DEFAULTS = Object.freeze({
  source: 'local' as 'local' | 'builtin',
  builtinId: 'obsidian-caustics' as 'obsidian-caustics' | 'daylight-blinds' | 'liquid-mica',
  stage: 'melt' as 'melt' | 'island' | 'aperture',
  directorMood: 'auto' as 'auto' | 'editorial' | 'focus' | 'immersive',
  preset: 'balanced' as 'focus' | 'balanced' | 'airy' | 'custom',
  // beta.10 apply-preset persists these advanced fields, but its vars-applier
  // does not consume them. Keep them for config/reload compatibility only.
  zonalReadingMask: 0.86 as number,
  zonalSidebarTrans: 0.64 as number,
  vibe: 'reactive' as 'static' | 'ambient' | 'reactive',
  focalMode: 'auto' as 'auto' | 'left' | 'center' | 'right',
  peekHotkey: 'Alt+Shift+P' as string,
  pauseOnLightTheme: false as boolean,
  adaptiveTint: true as boolean,
  brandResonance: true as boolean,
  mascotResonance: true as boolean,
  bottomAura: true as boolean,
  ambilight: true as boolean,
  homePlaque: true as boolean,
  depthSandwich: 'auto' as 'auto' | 'off',
  filmGrain: true as boolean,
  wcagLock: true as boolean,
  surfaceCohesion: 0.75 as number,
  selectedSwatchIndex: 0 as number,
})

export type WallpaperOptics = { -readonly [K in keyof typeof WALLPAPER_OPTICS_DEFAULTS]: typeof WALLPAPER_OPTICS_DEFAULTS[K] }
export const WALLPAPER_OPTICS_KEYS = Object.keys(WALLPAPER_OPTICS_DEFAULTS) as Array<keyof WallpaperOptics>

/** Partial edits retain the last confirmed values; legacy local media keeps its existing source. */
export function normalizeWallpaperOptics(raw: Record<string, unknown>, fallback: Readonly<WallpaperOptics> = WALLPAPER_OPTICS_DEFAULTS): WallpaperOptics {
  const next = { ...fallback }
  const choices = {
    source: ['local', 'builtin'], builtinId: ['obsidian-caustics', 'daylight-blinds', 'liquid-mica'],
    stage: ['melt', 'island', 'aperture'], directorMood: ['auto', 'editorial', 'focus', 'immersive'], preset: ['focus', 'balanced', 'airy', 'custom'], focalMode: ['auto', 'left', 'center', 'right'],
    depthSandwich: ['auto', 'off'], vibe: ['static', 'ambient', 'reactive'],
  }
  for (const key of Object.keys(choices) as Array<keyof typeof choices>) {
    const value = key === 'builtinId' && raw[key] === 'obsidian-facets' ? 'obsidian-caustics'
      : key === 'builtinId' && raw[key] === 'monolith-meridian' ? 'liquid-mica' : raw[key]
    if (typeof value === 'string' && choices[key].includes(value)) Object.assign(next, { [key]: value })
  }
  for (const key of ['adaptiveTint', 'brandResonance', 'mascotResonance', 'bottomAura', 'ambilight', 'homePlaque', 'filmGrain', 'wcagLock', 'pauseOnLightTheme'] as const) {
    if (typeof raw[key] === 'boolean') next[key] = raw[key]
  }
  if (typeof raw.peekHotkey === 'string' && /^[A-Za-z0-9+\-_ ]{1,32}$/.test(raw.peekHotkey.trim())) {
    next.peekHotkey = raw.peekHotkey.trim()
  }
  if (typeof raw.surfaceCohesion === 'number' && Number.isFinite(raw.surfaceCohesion)) {
    next.surfaceCohesion = Math.round(Math.min(1, Math.max(0, raw.surfaceCohesion)) * 100) / 100
  }
  for (const [key, min, max] of [
    ['zonalReadingMask', 0.35, 0.96], ['zonalSidebarTrans', 0.15, 0.95],
  ] as const) {
    const value = raw[key]
    if (typeof value === 'number' && Number.isFinite(value)) {
      next[key] = Math.round(Math.min(max, Math.max(min, value)) * 100) / 100
    }
  }
  if (typeof raw.selectedSwatchIndex === 'number' && Number.isFinite(raw.selectedSwatchIndex)) {
    next.selectedSwatchIndex = Math.round(Math.min(3, Math.max(0, raw.selectedSwatchIndex)))
  }
  return next
}
