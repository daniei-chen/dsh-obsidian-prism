import { DEFAULT_THEME_PROFILES } from './wallpaper-upstream/optics-color.cjs'
import { resolveThemeProfile } from './wallpaper-upstream/wallpaper-procedural.cjs'

export interface WallpaperThemeProfile {
  key: string
  isLight: boolean
  isWarm: boolean
  baseBg?: string
  scrimRgb: number[]
  sidebarRgb: number[]
  fgRgb: number[]
  accentRgb: number[]
  slab?: readonly string[]
  stops?: readonly string[]
}

type BaseProfile = Omit<WallpaperThemeProfile, 'key'>

/**
 * Native equivalent of runtime-curator detectHostThemeMeta/getThemeProfile.
 * The upstream resolver owns palette and accent selection; this adapter only
 * reads the host-owned attributes and applies their warm-profile aliases.
 */
export function resolveWallpaperThemeProfile(doc: Document): WallpaperThemeProfile {
  const html = doc.documentElement
  const body = doc.body
  let theme = html.getAttribute('data-ag-cs-theme') || ''
  if (theme !== 'light' && theme !== 'dark') {
    const dataTheme = String(
      html.getAttribute('data-theme') || body?.getAttribute('data-theme') || '',
    ).trim().toLowerCase()
    const lightClass = [html.classList, body?.classList].some(classes => classes
      && (classes.contains('theme-light') || classes.contains('light-theme') || classes.contains('light')))
    theme = dataTheme === 'light' || lightClass ? 'light' : 'dark'
  }

  const palette = html.getAttribute('data-ag-cs-palette') || 'obsidian'
  const lightPreset = html.getAttribute('data-ag-cs-light-preset') || 'crystal'
  const accentKey = html.getAttribute('data-ag-cs-accent') || ''
  const resolved = resolveThemeProfile(theme, palette, lightPreset, accentKey) as BaseProfile & { key: string }
  if (resolved) {
    return {
      ...resolved,
      key: String(resolved.key),
      isLight: Boolean(resolved.isLight),
      isWarm: Boolean(
        resolved.isWarm || resolved.key === 'warm-dark' || resolved.key === 'alabaster-light'
        || palette === 'warm' || lightPreset === 'alabaster',
      ),
      scrimRgb: [...resolved.scrimRgb],
      sidebarRgb: [...resolved.sidebarRgb],
      fgRgb: [...resolved.fgRgb],
      accentRgb: [...resolved.accentRgb],
    }
  }

  const key = theme === 'light'
    ? lightPreset === 'alabaster' || palette === 'warm' ? 'alabaster-light' : 'crystal-light'
    : palette === 'warm' ? 'warm-dark' : 'obsidian-dark'
  const profiles = DEFAULT_THEME_PROFILES as Record<string, Omit<BaseProfile, 'key'>>
  const base = profiles[key] ?? profiles['obsidian-dark']
  return {
    key,
    isLight: Boolean(base.isLight),
    isWarm: Boolean(base.isWarm),
    scrimRgb: [...base.scrimRgb],
    sidebarRgb: [...base.sidebarRgb],
    fgRgb: [...base.fgRgb],
    accentRgb: [...base.accentRgb],
  }
}
